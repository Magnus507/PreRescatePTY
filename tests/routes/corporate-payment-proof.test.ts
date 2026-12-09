import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const m = vi.hoisted(() => ({ auth: vi.fn(), org: vi.fn(), limit: vi.fn(), sign: vi.fn(), verify: vi.fn(), tx: vi.fn(), member: vi.fn(), request: vi.fn(), stage: vi.fn() }));
vi.mock("@/lib/rbac", () => ({ requireActiveAccountSession: m.auth }));
vi.mock("@/lib/rateLimit", () => ({ rateLimit: m.limit }));
vi.mock("@/lib/prisma", () => ({ prisma: { organization: { findFirst: m.org }, organizationMember: { findMany: m.member }, corporateProductRequest: { findMany: m.request }, storageCleanupOutbox: { create: m.stage }, $transaction: m.tx } }));
vi.mock("@/lib/operations/commerce-order-sync-outbox", () => ({ enqueueCommerceOrderSyncOutbox: vi.fn() }));
vi.mock("@/lib/order-number", () => ({ generateOrderNumber: vi.fn() }));
vi.mock("@/lib/corporate-payment-proof", async importOriginal => {
  const actual = await importOriginal<typeof import("@/lib/corporate-payment-proof")>();
  return { ...actual, createCorporateProofUpload: m.sign, verifyCorporateProof: m.verify };
});
import { POST as sign } from "@/app/api/organizations/corporate-orders/proof-upload-url/route";
import { POST as direct } from "@/app/api/organizations/corporate-orders/route";
import { POST as fromRequests } from "@/app/api/organizations/corporate-orders/from-requests/route";

function req(body: unknown) {
  return new NextRequest("https://example.test/api/organizations/corporate-orders", {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
  });
}
function owner(role = "owner") {
  m.auth.mockResolvedValue({ authorized: true, session: { user: { id: "owner-1", role } }, current: { id: "owner-1", role, accountId: "account-1" } });
}
describe("corporate proof authorization", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    owner();
    m.org.mockResolvedValue({ id: "org-1", status: "active" });
    m.limit.mockResolvedValue({ allowed: true });
    m.sign.mockResolvedValue("https://example.test/signed");
    m.stage.mockResolvedValue({ id: "stage-1" });
    m.verify.mockResolvedValue({ ok: false, status: 400, error: "invalid proof" });
  });
  it("denies anonymous signing before storage", async () => {
    m.auth.mockResolvedValue({ authorized: false, response: new Response(null, { status: 401 }) });
    expect((await sign(req({ mimeType: "image/jpeg", size: 20 }))).status).toBe(401);
    expect(m.sign).not.toHaveBeenCalled();
  });
  it("denies non-owner signing", async () => {
    owner("member");
    expect((await sign(req({ mimeType: "image/jpeg", size: 20 }))).status).toBe(403);
    expect(m.sign).not.toHaveBeenCalled();
  });
  it("denies inactive organization signing", async () => {
    m.org.mockResolvedValue({ id: "org-1", status: "inactive" });
    expect((await sign(req({ mimeType: "image/jpeg", size: 20 }))).status).toBe(403);
    expect(m.sign).not.toHaveBeenCalled();
  });
  it("issues an owner-scoped path and no-store response", async () => {
    const response = await sign(req({ mimeType: "image/png", size: 20 }));
    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toContain("no-store");
    const data = await response.json();
    expect(data.path).toMatch(/^payments\/owner-1\/corporate-draft\/org-1\//);
    expect(m.sign).toHaveBeenCalledWith(data.path);
    expect(m.stage.mock.invocationCallOrder[0]).toBeLessThan(m.sign.mock.invocationCallOrder[0]);
  });
  it("does not issue an upload token if durable staging cannot be registered", async () => {
    m.stage.mockRejectedValueOnce(new Error("database unavailable"));
    expect((await sign(req({ mimeType: "image/jpeg", size: 20 }))).status).toBe(503);
    expect(m.sign).not.toHaveBeenCalled();
  });
  it.each([null, { mimeType: "image/jpeg", size: 5242881 }, { mimeType: "text/plain", size: 20 }])("rejects invalid signing inputs %j", async body => {
    expect((await sign(req(body))).status).toBe(400);
    expect(m.sign).not.toHaveBeenCalled();
  });
  it.each([direct, fromRequests])("rejects invalid proof before creating a corporate order", async handler => {
    const response = await handler(req({ paymentProofUrl: "foreign-proof", requestIds: ["r1"], members: [{ organizationMemberId: "m1", products: [] }] }));
    expect(response.status).toBe(400);
    expect(m.verify).toHaveBeenCalledWith("foreign-proof", "owner-1", "org-1");
    expect(m.tx).not.toHaveBeenCalled();
  });
});
