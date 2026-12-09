import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { randomUUID } from "node:crypto";
import { assertIntegrationDatabaseReady, createIntegrationPrismaClient, prepareIntegrationEnvironment } from "./integration-db";

const mocks = vi.hoisted(() => ({
  auth: vi.fn(), download: vi.fn(), sign: vi.fn(),
}));
vi.mock("@/lib/rbac", () => ({ requireActiveAccountSession: mocks.auth }));
vi.mock("@/lib/rateLimit", () => ({ rateLimit: async () => ({ allowed: true }) }));
vi.mock("@supabase/supabase-js", () => ({ createClient: () => ({ storage: { from: () => ({ download: mocks.download, createSignedUploadUrl: mocks.sign }) } }) }));

const db = createIntegrationPrismaClient();
const run = randomUUID();
const ids = { account: "corp-account-" + run, user: "corp-user-" + run, org: "corp-org-" + run };
let direct: typeof import("@/app/api/organizations/corporate-orders/route").POST;
let fromRequests: typeof import("@/app/api/organizations/corporate-orders/from-requests/route").POST;
let sign: typeof import("@/app/api/organizations/corporate-orders/proof-upload-url/route").POST;
let proofUrl: typeof import("@/lib/corporate-payment-proof").corporateProofUrl;
let productId: string;
let finishedGoodId: string;

function req(body: unknown) {
  return new NextRequest("http://localhost/api/organizations/corporate-orders", {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
  });
}
async function member() {
  const profile = await db.profile.create({ data: { accountId: ids.account, firstName: "Synthetic", lastName: "Employee", bloodType: "O+" } });
  return db.organizationMember.create({ data: { organizationId: ids.org, profileId: profile.id, corporateStatus: "approved_unpaid" } });
}
async function stage() {
  const response = await sign(req({ mimeType: "image/png", size: 68 }));
  expect(response.status).toBe(200);
  const data = await response.json();
  return { path: data.path as string, url: proofUrl(data.path) };
}
async function assertOrder(url: string, quantity: number) {
  const order = await db.order.findFirstOrThrow({ where: { paymentProofUrl: url }, include: { corporateEmployeeItems: true } });
  expect(order).toMatchObject({ userId: ids.user, organizationId: ids.org, paymentStatus: "under_review", adminReviewStatus: "pending", orderType: "corporate_employee_purchase" });
  expect(order.amount.toFixed(2)).toBe((25 * quantity).toFixed(2));
  expect(order.corporateEmployeeItems).toHaveLength(1);
  expect(order.corporateEmployeeItems[0].quantity).toBe(quantity);
  const outbox = await db.commerceOrderSyncOutbox.findFirstOrThrow({ where: { sourceId: order.id, sourceType: "organization_order" } });
  expect(JSON.parse(outbox.payloadJson)).toEqual({ version: 2, sourceType: "organization_order", sourceId: order.id });
  // Use the same authoritative loader as the queue worker. Exercise the real
  // projection writer on this suite's own order, without leasing unrelated rows.
  const { loadStoredCommerceOrderSyncInput } = await import("@/lib/operations/commerce-order-sync-outbox");
  const { syncRealOrderToOperations } = await import("@/lib/operations/sync-real-order-to-operations");
  const input = await loadStoredCommerceOrderSyncInput(db, order.id, "organization_order");
  expect(input.items).toHaveLength(1);
  expect(input.items[0]).toMatchObject({ productId, quantity, operationalFinishedGoodId: finishedGoodId });
  expect(JSON.stringify(input)).not.toContain("payment-proofs");
  await db.$transaction(tx => syncRealOrderToOperations(tx, input));
  const projected = await db.operationCommercialOrder.findFirstOrThrow({ where: { sourceType: "organization_order", sourceId: order.id }, include: { items: true } });
  expect(projected.items).toHaveLength(1);
  expect(projected.items[0]).toMatchObject({ finishedGoodId, quantity });
  expect(projected.items[0].totalPrice.toFixed(2)).toBe((25 * quantity).toFixed(2));
  expect(projected.totalAmount.toFixed(2)).toBe((25 * quantity).toFixed(2));
  expect(JSON.stringify(projected)).not.toContain("payment-proofs");
  return order;
}
describe("corporate order routes with PostgreSQL and simulated private Storage", () => {
  beforeAll(async () => {
    prepareIntegrationEnvironment();
    await assertIntegrationDatabaseReady(db);
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://synthetic.invalid");
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "synthetic-only");
    mocks.auth.mockResolvedValue({ authorized: true, session: { user: { id: ids.user, accountId: ids.account, role: "owner" } }, current: { id: ids.user, accountId: ids.account, role: "owner" } });
    mocks.sign.mockResolvedValue({ data: { signedUrl: "https://synthetic.invalid/upload" }, error: null });
    mocks.download.mockResolvedValue({ data: new Blob([Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=", "base64")], { type: "image/png" }), error: null });
    await db.account.create({ data: { id: ids.account, accountType: "organization" } });
    await db.user.create({ data: { id: ids.user, accountId: ids.account, email: ids.user + "@test.local", passwordHash: "synthetic-only" } });
    await db.account.update({ where: { id: ids.account }, data: { ownerUserId: ids.user } });
    await db.organization.create({ data: { id: ids.org, accountId: ids.account, legalName: "Synthetic organization", status: "active" } });
    const fg = await db.operationFinishedGood.create({ data: { code: "CORP-" + run, name: "Synthetic finished good", productType: "chip" } });
    finishedGoodId = fg.id;
    const product = await db.product.create({ data: { name: "Synthetic corporate product", price: "25.00", isActive: true, productType: "chip", operationalMapping: { create: {
      finishedGoodId: fg.id, productCode: fg.code, deviceType: "chip", storeSection: "corporate", purchaseFlow: "corporate", activationFlow: "corporate",
    } } } });
    productId = product.id;
    ({ POST: direct } = await import("@/app/api/organizations/corporate-orders/route"));
    ({ POST: fromRequests } = await import("@/app/api/organizations/corporate-orders/from-requests/route"));
    ({ POST: sign } = await import("@/app/api/organizations/corporate-orders/proof-upload-url/route"));
    ({ corporateProofUrl: proofUrl } = await import("@/lib/corporate-payment-proof"));
  });
  afterAll(async () => {
    try {
      // This suite shares the disposable CI database with the other integration
      // suites. Remove only our run-specific fixtures, including pending outbox
      // rows, so unrelated worker tests do not pick them up.
      const removedOrderIds = await db.$transaction(async tx => {
        const orders = await tx.order.findMany({ where: { organizationId: ids.org }, select: { id: true } });
        const orderIds = orders.map(order => order.id);
        await tx.commerceOrderSyncOutbox.deleteMany({ where: { sourceType: "organization_order", sourceId: { in: orderIds } } });
        await tx.operationCommercialOrder.deleteMany({ where: { sourceType: "organization_order", sourceId: { in: orderIds } } });
        await tx.storageCleanupOutbox.deleteMany({ where: { bucket: "payment-proofs", path: { startsWith: `payments/${ids.user}/corporate-draft/${ids.org}/` } } });
        await tx.auditLog.deleteMany({ where: { actorUserId: ids.user, entityType: "Order", entityId: { in: orderIds } } });
        await tx.corporateProductRequest.deleteMany({ where: { organizationId: ids.org } });
        await tx.order.deleteMany({ where: { organizationId: ids.org } });
        await tx.organizationMember.deleteMany({ where: { organizationId: ids.org } });
        await tx.profile.deleteMany({ where: { accountId: ids.account } });
        await tx.organization.deleteMany({ where: { id: ids.org } });
        await tx.user.deleteMany({ where: { id: ids.user } });
        await tx.account.deleteMany({ where: { id: ids.account } });
        if (productId) await tx.product.deleteMany({ where: { id: productId } });
        if (finishedGoodId) await tx.operationFinishedGood.deleteMany({ where: { id: finishedGoodId } });
        return orderIds;
      });
      expect(await db.commerceOrderSyncOutbox.count({ where: { sourceType: "organization_order", sourceId: { in: removedOrderIds } } })).toBe(0);
      expect(await db.storageCleanupOutbox.count({ where: { bucket: "payment-proofs", path: { startsWith: `payments/${ids.user}/corporate-draft/${ids.org}/` } } })).toBe(0);
    } finally {
      vi.unstubAllEnvs();
      await db.$disconnect();
    }
  });

  it("creates a direct corporate order and consumes its staging atomically", async () => {
    const m = await member();
    const p = await stage();
    const response = await direct(req({ paymentProofUrl: p.url, members: [{ organizationMemberId: m.id, products: [{ productId, quantity: 2 }] }] }));
    expect(response.status).toBe(201);
    await assertOrder(p.url, 2);
    expect(await db.storageCleanupOutbox.count({ where: { objectKey: "payment-proofs:" + p.path } })).toBe(0);
    const another = await stage();
    const repeat = await direct(req({ paymentProofUrl: another.url, members: [{ organizationMemberId: m.id, products: [{ productId, quantity: 1 }] }] }));
    expect(repeat.status).toBe(409);
    expect(await db.storageCleanupOutbox.count({ where: { objectKey: "payment-proofs:" + another.path } })).toBe(1);
  });

  it("creates an order from approved requests and links them atomically", async () => {
    const m = await member();
    const request = await db.corporateProductRequest.create({ data: { organizationId: ids.org, organizationMemberId: m.id, requestedByUserId: ids.user, status: "approved_pending_payment", items: { create: [{ productId, quantity: 3, unitPrice: "25.00", subtotal: "75.00" }] } } });
    const p = await stage();
    const response = await fromRequests(req({ requestIds: [request.id], paymentProofUrl: p.url }));
    expect(response.status).toBe(201);
    const order = await assertOrder(p.url, 3);
    expect(await db.corporateProductRequest.findUnique({ where: { id: request.id } })).toMatchObject({ orderId: order.id, status: "payment_under_review" });
    expect(await db.storageCleanupOutbox.count({ where: { objectKey: "payment-proofs:" + p.path } })).toBe(0);
  });

  it("rejects missing bytes and foreign paths without creating an order or consuming staging", async () => {
    const m = await member();
    const p = await stage();
    const before = await db.order.count({ where: { organizationId: ids.org } });
    mocks.download.mockResolvedValueOnce({ data: null, error: { message: "missing" } });
    const body = { paymentProofUrl: p.url, members: [{ organizationMemberId: m.id, products: [{ productId, quantity: 1 }] }] };
    expect((await direct(req(body))).status).toBe(400);
    expect((await direct(req({ ...body, paymentProofUrl: proofUrl(p.path.replace(ids.org, "foreign-org")) }))).status).toBe(400);
    expect(await db.order.count({ where: { organizationId: ids.org } })).toBe(before);
    expect(await db.storageCleanupOutbox.count({ where: { objectKey: "payment-proofs:" + p.path } })).toBe(1);
  });

  it("allows only one order for concurrent approved-request submissions with different proofs", async () => {
    const m = await member();
    const request = await db.corporateProductRequest.create({ data: { organizationId: ids.org, organizationMemberId: m.id, requestedByUserId: ids.user, status: "approved_pending_payment", items: { create: [{ productId, quantity: 1, unitPrice: "25.00", subtotal: "25.00" }] } } });
    const a = await stage(), b = await stage();
    const before = await db.order.count({ where: { organizationId: ids.org } });
    const results = await Promise.all([a, b].map(p => fromRequests(req({ requestIds: [request.id], paymentProofUrl: p.url }))));
    expect(results.filter(r => r.status === 201)).toHaveLength(1);
    expect(results.filter(r => [400, 409].includes(r.status))).toHaveLength(1);
    expect(await db.order.count({ where: { organizationId: ids.org } })).toBe(before + 1);
    expect(await db.storageCleanupOutbox.count({ where: { objectKey: { in: [a, b].map(p => "payment-proofs:" + p.path) } } })).toBe(1);
  });
});
