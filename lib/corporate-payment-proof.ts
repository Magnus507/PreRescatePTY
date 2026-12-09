import { createClient } from "@supabase/supabase-js";
import type { Prisma } from "@prisma/client";
import { randomUUID } from "node:crypto";

export const MAX_CORPORATE_PROOF_BYTES = 5 * 1024 * 1024;
// Staging window only; this is not a legal retention period for attached proofs.
// Supabase signed upload URLs are valid for two hours. A 24h window provides
// margin for upload completion and ordinary checkout retries.
export const CORPORATE_PROOF_STAGING_MS = 24 * 60 * 60_000;
const EXTENSIONS: Readonly<Record<string, string>> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" };
const SAFE_ID = /^[A-Za-z0-9_-]{1,80}$/;
const FILENAME = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|png|webp)$/i;

export function corporateProofPath(userId: string, organizationId: string, mime: string): string | null {
  const extension = EXTENSIONS[mime];
  if (!Object.hasOwn(EXTENSIONS, mime) || !extension || !SAFE_ID.test(userId) || !SAFE_ID.test(organizationId)) return null;
  return `payments/${userId}/corporate-draft/${organizationId}/${randomUUID()}.${extension}`;
}

export function corporateProofUrl(path: string) {
  return `/api/image-proxy?${new URLSearchParams({ bucket: "payment-proofs", path }).toString()}`;
}

export function ownedCorporateProofPath(value: unknown, userId: string, organizationId: string): string | null {
  if (typeof value !== "string" || value.length > 500 || !value.startsWith("/api/image-proxy?") || !SAFE_ID.test(userId) || !SAFE_ID.test(organizationId)) return null;
  try {
    const url = new URL(value, "https://corporate-proof.invalid");
    if (url.pathname !== "/api/image-proxy" || url.hash || url.searchParams.getAll("bucket").length !== 1 || url.searchParams.get("bucket") !== "payment-proofs" || url.searchParams.getAll("path").length !== 1 || [...url.searchParams.keys()].length !== 2) return null;
    const path = url.searchParams.get("path") || "";
    const prefix = `payments/${userId}/corporate-draft/${organizationId}/`;
    if (!path.startsWith(prefix) || !FILENAME.test(path.slice(prefix.length))) return null;
    return path;
  } catch { return null; }
}

export function isCorporateDraftPath(path: string) {
  const parts = path.split("/");
  return parts.length === 5 && parts[0] === "payments" && SAFE_ID.test(parts[1]) &&
    parts[2] === "corporate-draft" && SAFE_ID.test(parts[3]) && FILENAME.test(parts[4]);
}

export async function registerCorporateProofStaging(db: Pick<Prisma.TransactionClient, "storageCleanupOutbox">, path: string, now = new Date()) {
  if (!isCorporateDraftPath(path)) throw new Error("invalid_corporate_staging_path");
  return db.storageCleanupOutbox.create({ data: {
    objectKey: `payment-proofs:${path}`,
    bucket: "payment-proofs",
    path,
    status: "pending",
    availableAt: new Date(now.getTime() + CORPORATE_PROOF_STAGING_MS),
    actorUserId: null,
    accountId: null,
  } });
}

function storageClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error("corporate_proof_storage_unavailable");
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}

export async function createCorporateProofUpload(path: string) {
  const { data, error } = await storageClient().storage.from("payment-proofs").createSignedUploadUrl(path, { upsert: false });
  if (error || !data?.signedUrl) throw new Error("corporate_proof_sign_failed");
  return data.signedUrl;
}

function matchesMagic(bytes: Buffer, path: string) {
  if (bytes.length < 12) return false;
  if (path.endsWith(".jpg")) return bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  if (path.endsWith(".png")) return bytes.subarray(0, 8).equals(Buffer.from([0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a]));
  if (path.endsWith(".webp")) return bytes.subarray(0,4).toString("ascii") === "RIFF" && bytes.subarray(8,12).toString("ascii") === "WEBP";
  return false;
}

export async function verifyCorporateProof(value: unknown, userId: string, organizationId: string) {
  const path = ownedCorporateProofPath(value, userId, organizationId);
  if (!path) return { ok: false as const, status: 400, error: "El comprobante no pertenece a esta organización o usuario." };
  try {
    const { data, error } = await storageClient().storage.from("payment-proofs").download(path);
    if (error || !data) return { ok: false as const, status: 400, error: "No se encontró el comprobante. Vuelve a subirlo." };
    if (data.size <= 0 || data.size > MAX_CORPORATE_PROOF_BYTES || !matchesMagic(Buffer.from(await data.arrayBuffer()), path)) {
      return { ok: false as const, status: 400, error: "El comprobante debe ser una imagen JPG, PNG o WebP válida de hasta 5MB." };
    }
    return { ok: true as const, url: corporateProofUrl(path) };
  } catch {
    return { ok: false as const, status: 503, error: "No se pudo verificar el comprobante. Intenta nuevamente." };
  }
}

export class CorporateOrderConflictError extends Error {
  constructor() { super("corporate_order_conflict"); }
}

export async function lockCorporateOrderCreation(tx: Prisma.TransactionClient, organizationId: string) {
  await tx.$queryRaw`SELECT 1::integer AS locked FROM pg_advisory_xact_lock(hashtextextended(${"corporate-order:" + organizationId}, 0))`;
}

export class CorporateProofAlreadyUsedError extends Error {
  constructor() { super("corporate_proof_already_used"); }
}

// Serialize competing claims for the canonical path in the same order transaction.
// No production DDL or unique-index change is needed for these two creation paths.
export async function assertCorporateProofUnused(tx: Prisma.TransactionClient, url: string, now?: Date) {
  await tx.$queryRaw`SELECT 1::integer AS locked FROM pg_advisory_xact_lock(hashtextextended(${url}, 0))`;
  const existing = await tx.order.findFirst({ where: { paymentProofUrl: url }, select: { id: true } });
  if (existing) throw new CorporateProofAlreadyUsedError();
  const path = new URL(url, "https://corporate-proof.invalid").searchParams.get("path") || "";
  if (!isCorporateDraftPath(path) || corporateProofUrl(path) !== url) throw new CorporateProofAlreadyUsedError();
  // Consumption and order creation share the transaction. A worker that has
  // leased the expired row cannot race a successful claim; a rollback restores it.
  const consumed = await tx.storageCleanupOutbox.deleteMany({ where: {
    objectKey: `payment-proofs:${path}`,
    bucket: "payment-proofs",
    path,
    status: "pending",
    attempts: 0,
    availableAt: { gt: now ?? new Date() },
  } });
  if (consumed.count !== 1) throw new CorporateProofAlreadyUsedError();
}
