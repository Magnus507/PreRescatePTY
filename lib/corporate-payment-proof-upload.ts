const MAX_BYTES = 5 * 1024 * 1024;
const MIME = new Set(["image/jpeg", "image/png", "image/webp"]);

export async function uploadCorporatePaymentProof(file: File): Promise<string> {
  if (!MIME.has(file.type) || file.size <= 0 || file.size > MAX_BYTES) throw new Error("Solo se permiten imágenes JPG, PNG o WebP de hasta 5MB.");
  const bytes = await file.arrayBuffer();
  if (bytes.byteLength !== file.size) throw new Error("No se pudo leer el comprobante.");
  const signed = await fetch("/api/organizations/corporate-orders/proof-upload-url", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ mimeType: file.type, size: file.size }),
  });
  const data = await signed.json().catch(() => null);
  if (!signed.ok || typeof data?.path !== "string" || typeof data?.signedUrl !== "string") throw new Error(data?.error || "No se pudo preparar la carga privada.");
  const uploaded = await fetch(data.signedUrl, { method: "PUT", headers: { "Content-Type": file.type }, body: bytes });
  if (!uploaded.ok) throw new Error("No se pudo subir el comprobante.");
  return `/api/image-proxy?${new URLSearchParams({ bucket: "payment-proofs", path: data.path }).toString()}`;
}
