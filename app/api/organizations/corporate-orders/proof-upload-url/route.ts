import { NextRequest, NextResponse } from "next/server";
import { requireActiveAccountSession } from "@/lib/rbac";
import { prisma } from "@/lib/prisma";
import { rateLimit } from "@/lib/rateLimit";
import { corporateProofPath, createCorporateProofUpload, MAX_CORPORATE_PROOF_BYTES, registerCorporateProofStaging } from "@/lib/corporate-payment-proof";

export async function POST(req: NextRequest) {
  const auth = await requireActiveAccountSession();
  if (!auth.authorized) return auth.response;
  if (auth.current.role !== "owner") return NextResponse.json({ error: "Acceso denegado" }, { status: 403 });
  const userId = auth.current.id;
  const limit = await rateLimit("corporate-proof-upload", userId, { limit: 10, windowMs: 15 * 60_000 });
  if (!limit.allowed) return NextResponse.json({ error: "Demasiadas cargas" }, { status: 429 });
  const organization = await prisma.organization.findFirst({ where: { accountId: auth.current.accountId }, select: { id: true, status: true } });
  if (!organization || organization.status !== "active") return NextResponse.json({ error: "Organización no disponible" }, { status: 403 });
  const body = await req.json().catch(() => null) as { mimeType?: unknown; size?: unknown } | null;
  const size = body?.size;
  const mime = body?.mimeType;
  const path = typeof mime === "string" ? corporateProofPath(userId, organization.id, mime) : null;
  if (!path || typeof size !== "number" || !Number.isSafeInteger(size) || size <= 0 || size > MAX_CORPORATE_PROOF_BYTES) {
    return NextResponse.json({ error: "Solo se permiten imágenes JPG, PNG o WebP de hasta 5MB" }, { status: 400 });
  }
  try {
    // Persist cleanup before a usable upload URL is returned to the browser.
    await registerCorporateProofStaging(prisma, path);
    const signedUrl = await createCorporateProofUpload(path);
    return NextResponse.json({ path, signedUrl, maxBytes: MAX_CORPORATE_PROOF_BYTES }, { headers: { "Cache-Control": "private, no-store" } });
  } catch {
    return NextResponse.json({ error: "No se pudo preparar la carga privada" }, { status: 503 });
  }
}
