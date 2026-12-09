import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Prisma } from "@prisma/client";
const mocks = vi.hoisted(() => ({ download: vi.fn(), sign: vi.fn(), from: vi.fn(), lock: vi.fn(), existing: vi.fn(), consume: vi.fn(), register: vi.fn() }));
vi.mock("@supabase/supabase-js", () => ({ createClient: () => ({ storage: { from: mocks.from } }) }));
import { assertCorporateProofUnused, corporateProofPath, corporateProofUrl, ownedCorporateProofPath, verifyCorporateProof, createCorporateProofUpload, registerCorporateProofStaging, CORPORATE_PROOF_STAGING_MS } from "@/lib/corporate-payment-proof";

describe("corporate payment proof scope and validation", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://synthetic.supabase.co");
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "synthetic-test");
    mocks.from.mockReturnValue({ download: mocks.download, createSignedUploadUrl: mocks.sign });
    mocks.download.mockResolvedValue({ data: new Blob([new Uint8Array([0xff,0xd8,0xff,0,0,0,0,0,0,0,0,0])]), error: null });
    mocks.sign.mockResolvedValue({ data: { signedUrl: "https://synthetic.supabase.co/upload" }, error: null });
    mocks.lock.mockResolvedValue([{ locked: 1 }]);
    mocks.existing.mockResolvedValue(null);
    mocks.consume.mockResolvedValue({ count: 1 });
    mocks.register.mockResolvedValue({ id: "stage-1" });
  });

  it("issues unique private paths scoped to user and organization, without upsert", async () => {
    const path = corporateProofPath("user-1", "org-1", "image/jpeg")!;
    expect(path).not.toBe(corporateProofPath("user-1", "org-1", "image/jpeg"));
    expect(path).toMatch(/^payments\/user-1\/corporate-draft\/org-1\//);
    expect(await createCorporateProofUpload(path)).toBe("https://synthetic.supabase.co/upload");
    expect(mocks.from).toHaveBeenCalledWith("payment-proofs");
    expect(mocks.sign).toHaveBeenCalledWith(path, { upsert: false });
  });

  it.each(["image/svg+xml", "constructor", "image/gif"])("rejects unsupported MIME %s", mime => {
    expect(corporateProofPath("user-1", "org-1", mime)).toBeNull();
  });

  it("rejects unsafe scope IDs", () => {
    expect(corporateProofPath("../user", "org-1", "image/png")).toBeNull();
  });

  it("rejects foreign owners and organizations, external URLs and legacy arbitrary paths before storage", async () => {
    const path = corporateProofPath("user-1", "org-1", "image/jpeg")!;
    const url = corporateProofUrl(path);
    for (const value of [corporateProofUrl(path.replace("user-1", "user-2")), corporateProofUrl(path.replace("org-1", "org-2")), "https://external.invalid" + url, corporateProofUrl("payments/user-1/other-order/proof.jpg"), url + "&bucket=general"]) {
      expect(await verifyCorporateProof(value, "user-1", "org-1")).toMatchObject({ ok: false, status: 400 });
    }
    expect(mocks.download).not.toHaveBeenCalled();
  });

  it("validates bytes and returns the canonical URL for an owned proof", async () => {
    const path = corporateProofPath("user-1", "org-1", "image/jpeg")!;
    const url = corporateProofUrl(path);
    expect(ownedCorporateProofPath(url, "user-1", "org-1")).toBe(path);
    expect(await verifyCorporateProof(url, "user-1", "org-1")).toEqual({ ok: true, url });
    expect(mocks.download).toHaveBeenCalledWith(path);
  });

  it("rejects missing or invalid bytes", async () => {
    const url = corporateProofUrl(corporateProofPath("user-1", "org-1", "image/jpeg")!);
    mocks.download.mockResolvedValueOnce({ data: null, error: { message: "missing" } });
    expect(await verifyCorporateProof(url, "user-1", "org-1")).toMatchObject({ ok: false, status: 400 });
    mocks.download.mockResolvedValueOnce({ data: new Blob(["not an image"]), error: null });
    expect(await verifyCorporateProof(url, "user-1", "org-1")).toMatchObject({ ok: false, status: 400 });
  });

  it("locks before checking existing order references and rejects reuse", async () => {
    const tx = { $queryRaw: mocks.lock, order: { findFirst: mocks.existing }, storageCleanupOutbox: { deleteMany: mocks.consume } } as unknown as Prisma.TransactionClient;
    const url = corporateProofUrl(corporateProofPath("user-1", "org-1", "image/jpeg")!);
    await assertCorporateProofUnused(tx, url);
    expect(mocks.lock.mock.invocationCallOrder[0]).toBeLessThan(mocks.existing.mock.invocationCallOrder[0]);
    expect(mocks.existing).toHaveBeenCalledWith({ where: { paymentProofUrl: url }, select: { id: true } });
    expect(mocks.consume).toHaveBeenCalledWith({ where: expect.objectContaining({
      status: "pending", attempts: 0, availableAt: { gt: expect.any(Date) },
    }) });
    mocks.existing.mockResolvedValueOnce({ id: "order-1" });
    await expect(assertCorporateProofUnused(tx, url)).rejects.toThrow("corporate_proof_already_used");
    mocks.consume.mockResolvedValueOnce({ count: 0 });
    await expect(assertCorporateProofUnused(tx, url)).rejects.toThrow("corporate_proof_already_used");
  });

  it("registers durable cleanup only for canonical corporate draft paths", async () => {
    const db = { storageCleanupOutbox: { create: mocks.register } } as unknown as Prisma.TransactionClient;
    const now = new Date("2026-12-08T00:00:00Z");
    const path = corporateProofPath("user-1", "org-1", "image/png")!;
    await registerCorporateProofStaging(db, path, now);
    expect(mocks.register).toHaveBeenCalledWith({ data: {
      objectKey: `payment-proofs:${path}`, bucket: "payment-proofs", path, status: "pending",
      availableAt: new Date(now.getTime() + CORPORATE_PROOF_STAGING_MS), actorUserId: null, accountId: null,
    } });
    await expect(registerCorporateProofStaging(db, "payments/user/legacy.png", now)).rejects.toThrow("invalid_corporate_staging_path");
    expect(mocks.register).toHaveBeenCalledTimes(1);
  });
});
