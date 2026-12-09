import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { uploadCorporatePaymentProof } from "@/lib/corporate-payment-proof-upload";

const request = vi.fn();
const ok = (data = {}) => new Response(JSON.stringify(data), { status: 200 });
const path = "payments/user-1/corporate-draft/org-1/00000000-0000-4000-8000-000000000001.png";
describe("corporate browser upload client", () => {
  beforeEach(() => { request.mockReset(); vi.stubGlobal("fetch", request); });
  afterEach(() => vi.unstubAllGlobals());

  it.each(["image/jpeg", "image/png", "image/webp"])("uploads %s raw bytes without sending a client-selected owner or organization", async type => {
    const file = new File(["synthetic"], "proof", { type });
    request.mockResolvedValueOnce(ok({ path, signedUrl: "https://storage.test/signed" })).mockResolvedValueOnce(ok());
    const url = await uploadCorporatePaymentProof(file);
    expect(request.mock.calls[0][0]).toBe("/api/organizations/corporate-orders/proof-upload-url");
    expect(JSON.parse(request.mock.calls[0][1].body)).toEqual({ mimeType: type, size: file.size });
    expect(request.mock.calls[1][1].body).toBeInstanceOf(ArrayBuffer);
    expect(request.mock.calls[1][1].method).toBe("PUT");
    expect(url).toBe(`/api/image-proxy?${new URLSearchParams({ bucket: "payment-proofs", path }).toString()}`);
    expect(request).toHaveBeenCalledTimes(2);
  });

  it.each(["application/pdf", "text/html", "image/svg+xml"])("rejects unsupported %s before network", async type => {
    await expect(uploadCorporatePaymentProof(new File(["bytes"], "proof", { type }))).rejects.toThrow(/JPG/);
    expect(request).not.toHaveBeenCalled();
  });

  it.each([0, 5242881])("rejects invalid size %s", async size => {
    await expect(uploadCorporatePaymentProof({ size, type: "image/png" } as File)).rejects.toThrow(/5MB/);
    expect(request).not.toHaveBeenCalled();
  });

  it("does not return an attachment URL if the upload fails", async () => {
    request.mockResolvedValueOnce(ok({ path, signedUrl: "https://storage.test/signed" })).mockResolvedValueOnce(new Response("", { status: 403 }));
    await expect(uploadCorporatePaymentProof(new File(["bytes"], "proof", { type: "image/png" }))).rejects.toThrow(/subir/);
    expect(request).toHaveBeenCalledTimes(2);
  });

  it("does not send bytes when private signing is denied", async () => {
    request.mockResolvedValueOnce(new Response(JSON.stringify({ error: "Acceso denegado" }), { status: 403 }));
    await expect(uploadCorporatePaymentProof(new File(["bytes"], "proof", { type: "image/png" }))).rejects.toThrow(/denegado/);
    expect(request).toHaveBeenCalledTimes(1);
  });
});
