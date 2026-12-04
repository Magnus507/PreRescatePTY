import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const mocks = vi.hoisted(() => ({
  role: vi.fn(), user: vi.fn(), drops: vi.fn(), passes: vi.fn(),
  count: vi.fn(), aggregate: vi.fn(), ledger: vi.fn(), transaction: vi.fn(),
}));
vi.mock("@/lib/rbac", () => ({ GENERAL_ADMIN_ROLES: ["admin"], requireRole: mocks.role }));
vi.mock("@/lib/prisma", () => ({ prisma: {
  user: { findUnique: mocks.user }, drop: { findMany: mocks.drops },
  dropPass: { findMany: mocks.passes, count: mocks.count },
  rewardCreditLedger: { aggregate: mocks.aggregate, findMany: mocks.ledger },
  $transaction: mocks.transaction,
}}));
vi.mock("@/lib/audit", () => ({ getAuditRequestId: () => "test-request", writeAuditLog: vi.fn() }));
vi.mock("@/lib/drops/service", () => ({ assignDropPassToDrop: vi.fn() }));
vi.mock("@/lib/rewards/service", () => ({ spendRewardCredit: vi.fn() }));

import { GET, POST } from "@/app/api/admin/drops/wallet/route";

describe("admin Drops wallet accuracy and selected identity", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.role.mockResolvedValue({ authorized: true, session: { user: { id: "admin" } } });
    mocks.user.mockResolvedValue({ id: "customer-1", email: "customer@example.test", accountId: "account-1" });
    mocks.drops.mockResolvedValue([]);
    mocks.passes.mockResolvedValue(Array.from({ length: 50 }, () => ({ status: "available" })));
    mocks.count.mockResolvedValue(83);
    mocks.aggregate.mockResolvedValue({ _sum: { amount: 2 } });
    mocks.ledger.mockResolvedValue([]);
  });

  it("returns the exact available balance independently of the limited history", async () => {
    const response = await GET(new NextRequest("http://localhost/api/admin/drops/wallet?email=customer@example.test"));
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.user.availablePassCount).toBe(83);
    expect(body.passes).toHaveLength(50);
    expect(mocks.count).toHaveBeenCalledWith({ where: { userId: "customer-1", status: "available", dropId: null } });
  });

  it("rejects a stale selected identity before a wallet mutation", async () => {
    const response = await POST(new NextRequest("http://localhost/api/admin/drops/wallet", {
      method: "POST",
      body: JSON.stringify({ action: "grant_pass", email: "customer@example.test", expectedUserId: "different-user", count: 1 }),
    }));
    expect(response.status).toBe(409);
    expect(mocks.transaction).not.toHaveBeenCalled();
  });

  it("retains authorization before retrieving wallet data", async () => {
    mocks.role.mockResolvedValue({ authorized: false, response: new Response(null, { status: 401 }) });
    const response = await GET(new NextRequest("http://localhost/api/admin/drops/wallet?email=customer@example.test"));
    expect(response.status).toBe(401);
    expect(mocks.user).not.toHaveBeenCalled();
    expect(mocks.count).not.toHaveBeenCalled();
  });
});
