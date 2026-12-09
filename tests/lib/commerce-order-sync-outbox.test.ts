import { describe, it, expect, beforeEach, vi } from "vitest";
import { mockPrisma, resetMockPrisma } from "../helpers/mock-prisma";
import { resetAllMocks } from "../helpers/reset-mocks";

const mockSyncRealOrderToOperations = vi.hoisted(() => vi.fn());

vi.mock("@/lib/operations/sync-real-order-to-operations", () => ({
  syncRealOrderToOperations: mockSyncRealOrderToOperations,
}));

import {
  enqueueCommerceOrderSyncOutbox,
  loadStoredCommerceOrderSyncInput,
  enqueueStoredCommerceOrderSyncOutbox,
  processCommerceOrderSyncOutboxBatch,
  recoverStaleCommerceOrderSyncLeases,
} from "@/lib/operations/commerce-order-sync-outbox";

describe("commerce-order-sync-outbox", () => {
  beforeEach(() => {
    resetAllMocks();
    resetMockPrisma();
    mockSyncRealOrderToOperations.mockReset();
    mockPrisma.order.findUnique.mockReset();
    mockPrisma.$transaction.mockImplementation(async (fn: (tx: typeof mockPrisma) => Promise<unknown>) => fn(mockPrisma));
  });

  it("enqueues a durable outbox event with a privacy-minimal v2 payload", async () => {
    mockPrisma.commerceOrderSyncOutbox.create.mockResolvedValue({
      id: "outbox-1",
      deduplicationKey: "commerce.order.sync_requested:checkout:order-1:v2",
    } as never);

    const row = (await enqueueCommerceOrderSyncOutbox(mockPrisma as never, {
      sourceType: "checkout",
      sourceId: "order-1",
      sourceCode: "ORD-001",
      orderType: "customer",
      customerName: "Cliente Sentinel",
      contactEmail: "sentinel@example.com",
      paymentStatus: "pending",
      currency: "USD",
      items: [
        {
          productId: "product-1",
          productCode: "PRD-1",
          productName: "Producto Sentinel",
          quantity: 1,
          unitPrice: 25,
          unit: "unit",
          finishedGoodId: "fg-1",
          operationalMappingId: "map-1",
          operationalProductCode: "PRD-1",
          operationalProductName: "Producto Sentinel",
          operationalFinishedGoodId: "fg-1",
        },
      ],
    })) as { id: string };

    expect(mockPrisma.commerceOrderSyncOutbox.create).toHaveBeenCalledTimes(1);
    const createArg = mockPrisma.commerceOrderSyncOutbox.create.mock.calls[0]?.[0] as {
      data: { deduplicationKey: string; payloadVersion: number; payloadJson: string; sourceType: string; sourceId: string; eventType: string; status: string };
    };
    expect(createArg.data).toEqual(expect.objectContaining({
      eventType: "commerce.order.sync_requested",
      sourceType: "checkout",
      sourceId: "order-1",
      deduplicationKey: "commerce.order.sync_requested:checkout:order-1:v2",
      payloadVersion: 2,
      status: "pending",
    }));
    expect(JSON.parse(createArg.data.payloadJson)).toEqual({
      version: 2,
      sourceType: "checkout",
      sourceId: "order-1",
    });
    expect(createArg.data.payloadJson).not.toContain("Cliente Sentinel");
    expect(createArg.data.payloadJson).not.toContain("sentinel@example.com");
    expect(createArg.data.payloadJson).not.toContain("Producto Sentinel");
    expect(row.id).toBe("outbox-1");
  });

  it("allows legacy package items to be resynced without copying customer or product snapshots", async () => {
    mockPrisma.order.findUnique.mockResolvedValue({
      id: "order-package",
      orderNumber: "PR-2026-000101",
      orderType: "manual",
      customerName: "Cliente Sentinel",
      customerEmail: "sentinel@example.com",
      customerPhone: "61234567",
      customerDocument: null,
      providerReference: null,
      paymentStatus: "paid",
      manualPaymentReference: null,
      paymentProofUrl: null,
      currency: "USD",
      amount: 49.99,
      organizationId: null,
      items: [{
        productId: null,
        productType: "Plan Basico Sentinel",
        productName: null,
        productCode: null,
        quantity: 1,
        unitPrice: 49.99,
        operationalMappingId: null,
        operationalMappingStatus: null,
        operationalFinishedGoodId: null,
        operationalProductCode: null,
        operationalProductName: null,
      }],
    } as never);
    mockPrisma.commerceOrderSyncOutbox.create.mockResolvedValue({ id: "outbox-package" } as never);

    await enqueueStoredCommerceOrderSyncOutbox(mockPrisma as never, {
      orderId: "order-package",
      sourceType: "customer_request",
      deduplicationSuffix: "payment-event-1",
    });

    expect(mockPrisma.commerceOrderSyncOutbox.create).toHaveBeenCalledTimes(1);
    const createArg = mockPrisma.commerceOrderSyncOutbox.create.mock.calls[0]?.[0] as {
      data: { deduplicationKey: string; payloadVersion: number; payloadJson: string; sourceType: string; sourceId: string };
    };
    expect(createArg.data).toEqual(expect.objectContaining({
      sourceType: "customer_request",
      sourceId: "order-package",
      deduplicationKey: "commerce.order.sync_requested:customer_request:order-package:v2:payment-event-1",
      payloadVersion: 2,
    }));
    expect(JSON.parse(createArg.data.payloadJson)).toEqual({
      version: 2,
      sourceType: "customer_request",
      sourceId: "order-package",
    });
    expect(createArg.data.payloadJson).not.toContain("Cliente Sentinel");
    expect(createArg.data.payloadJson).not.toContain("sentinel@example.com");
    expect(createArg.data.payloadJson).not.toContain("61234567");
    expect(createArg.data.payloadJson).not.toContain("Plan Basico Sentinel");
  });

  it("processes a claimed legacy v1 event and marks it processed", async () => {
    mockPrisma.commerceOrderSyncOutbox.findMany.mockResolvedValue([
      {
        id: "outbox-1",
        eventType: "commerce.order.sync_requested",
        sourceType: "checkout",
        sourceId: "order-1",
        deduplicationKey: "commerce.order.sync_requested:checkout:order-1:v1",
        payloadVersion: 1,
        payloadJson: JSON.stringify({
          version: 1,
          syncInput: {
            sourceType: "checkout",
            sourceId: "order-1",
            sourceCode: "ORD-001",
            orderType: "customer",
            customerName: "Cliente",
            contactEmail: "cliente@example.com",
            paymentStatus: "pending",
            currency: "USD",
            items: [
              {
                productId: "product-1",
                productCode: "PRD-1",
                productName: "Producto 1",
                quantity: 1,
                unitPrice: 25,
                unit: "unit",
                finishedGoodId: "fg-1",
                operationalMappingId: "map-1",
                operationalProductCode: "PRD-1",
                operationalProductName: "Producto 1",
                operationalFinishedGoodId: "fg-1",
              },
            ],
          },
        }),
        status: "pending",
        attempts: 0,
        availableAt: new Date(),
        lockedAt: null,
        lockedBy: null,
        processedAt: null,
        lastErrorCode: null,
        lastErrorMessage: null,
        createdAt: new Date(),
        updatedAt: new Date(),
      },
    ] as never);
    mockPrisma.order.findUnique.mockResolvedValue({
      id: "order-1",
      orderNumber: "ORD-001",
      orderType: "customer",
      customerName: "Cliente",
      customerEmail: "cliente@example.com",
      customerPhone: null,
      customerDocument: null,
      providerReference: null,
      paymentStatus: "pending",
      manualPaymentReference: null,
      paymentProofUrl: null,
      currency: "USD",
      amount: 25,
      organizationId: null,
      items: [
        {
          productId: "product-1",
          productType: "PRD-1",
          productName: "Producto 1",
          productCode: "PRD-1",
          quantity: 1,
          unitPrice: 25,
          operationalMappingId: "map-1",
          operationalMappingStatus: "mapped",
          operationalFinishedGoodId: "fg-1",
          operationalProductCode: "PRD-1",
          operationalProductName: "Producto 1",
        },
      ],
    } as never);
    mockPrisma.commerceOrderSyncOutbox.updateMany.mockResolvedValue({ count: 1 } as never);
    mockPrisma.commerceOrderSyncOutbox.update.mockResolvedValue({ id: "outbox-1" } as never);
    mockSyncRealOrderToOperations.mockResolvedValue({
      order: { id: "op-1" },
      created: true,
      sourceKey: "checkout:order-1",
    });

    const result = await processCommerceOrderSyncOutboxBatch(mockPrisma as never, {
      limit: 10,
      workerId: "worker-1",
    });

    expect(result.claimed).toBe(1);
    expect(result.processed).toBe(1);
    expect(result.retrying).toBe(0);
    expect(result.failed).toBe(0);
    expect(mockSyncRealOrderToOperations).toHaveBeenCalledTimes(1);
    expect(mockPrisma.commerceOrderSyncOutbox.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          id: "outbox-1",
          status: "processing",
          lockedBy: "worker-1",
        }),
        data: expect.objectContaining({
          status: "processed",
          lockedBy: null,
        }),
      })
    );
  });

  it("rehydrates corporate employee items without reading receipt URLs", async () => {
    mockPrisma.order.findUnique.mockResolvedValue({
      id: "corp-order", orderNumber: "CORP-001", orderType: "corporate_employee_purchase",
      amount: 50, currency: "USD", organizationId: "org-1", paymentStatus: "under_review",
      manualPaymentReference: null, paymentProofUrl: "/api/image-proxy?bucket=payment-proofs&path=private",
      items: [],
      corporateEmployeeItems: [{
        productId: "product-1", quantity: 2, unitPrice: 25,
        product: { name: "Sticker", productType: "chip", operationalMapping: {
          id: "map-1", productCode: "FG-1", finishedGoodId: "fg-1",
          finishedGood: { code: "FG-1", name: "Sticker FG", status: "active" },
        } },
      }],
    } as never);
    const input = await loadStoredCommerceOrderSyncInput(mockPrisma as never, "corp-order", "organization_order");
    expect(input.items).toHaveLength(1);
    expect(input.items[0]).toMatchObject({ quantity: 2, productId: "product-1", operationalFinishedGoodId: "fg-1", operationalProductCode: "FG-1" });
    expect(input.paymentReference).toBeNull();
    expect(JSON.stringify(input)).not.toContain("payment-proofs");
    expect(mockPrisma.order.findUnique.mock.calls[0][0].select).not.toHaveProperty("paymentProofUrl");
  });

  it.each([{ corporateEmployeeItems: [] }, { corporateEmployeeItems: [{ productId: "product-1", quantity: 1, unitPrice: 25, product: { name: "Sticker", productType: "chip", operationalMapping: null } }] }])("fails closed for empty or unmapped corporate orders", async ({ corporateEmployeeItems }) => {
    mockPrisma.order.findUnique.mockResolvedValue({
      id: "corp-order", orderType: "corporate_employee_purchase", items: [], corporateEmployeeItems,
    } as never);
    await expect(loadStoredCommerceOrderSyncInput(mockPrisma as never, "corp-order", "organization_order")).rejects.toThrow(/CORPORATE_ORDER_ITEM/);
  });

  it("marks a temporary failure as retrying with backoff", async () => {
    mockPrisma.commerceOrderSyncOutbox.findMany.mockResolvedValue([
      {
        id: "outbox-2",
        eventType: "commerce.order.sync_requested",
        sourceType: "checkout",
        sourceId: "order-2",
        deduplicationKey: "commerce.order.sync_requested:checkout:order-2:v1",
        payloadVersion: 1,
        payloadJson: JSON.stringify({
          version: 1,
          syncInput: {
            sourceType: "checkout",
            sourceId: "order-2",
            orderType: "customer",
            customerName: "Cliente",
            contactEmail: "cliente@example.com",
            paymentStatus: "pending",
            currency: "USD",
            items: [],
          },
        }),
        status: "pending",
        attempts: 1,
        availableAt: new Date(),
        lockedAt: null,
        lockedBy: null,
        processedAt: null,
        lastErrorCode: null,
        lastErrorMessage: null,
        createdAt: new Date(),
        updatedAt: new Date(),
      },
    ] as never);
    mockPrisma.order.findUnique.mockResolvedValue({
      id: "order-2",
      orderNumber: "ORD-002",
      orderType: "customer",
      customerName: "Cliente",
      customerEmail: "cliente@example.com",
      customerPhone: null,
      customerDocument: null,
      providerReference: null,
      paymentStatus: "pending",
      manualPaymentReference: null,
      paymentProofUrl: null,
      currency: "USD",
      amount: 25,
      organizationId: null,
      items: [
        {
          productId: "product-2",
          productType: "PRD-2",
          productName: "Producto 2",
          productCode: "PRD-2",
          quantity: 1,
          unitPrice: 25,
          operationalMappingId: "map-2",
          operationalMappingStatus: "mapped",
          operationalFinishedGoodId: "fg-2",
          operationalProductCode: "PRD-2",
          operationalProductName: "Producto 2",
        },
      ],
    } as never);
    mockPrisma.commerceOrderSyncOutbox.updateMany.mockResolvedValue({ count: 1 } as never);
    mockPrisma.commerceOrderSyncOutbox.update.mockResolvedValue({ id: "outbox-2" } as never);
    mockSyncRealOrderToOperations.mockRejectedValue(new Error("DB timeout"));

    const result = await processCommerceOrderSyncOutboxBatch(mockPrisma as never, {
      limit: 10,
      workerId: "worker-1",
    });

    expect(result.claimed).toBe(1);
    expect(result.processed).toBe(0);
    expect(result.retrying).toBe(1);
    expect(result.failed).toBe(0);
    expect(mockPrisma.commerceOrderSyncOutbox.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          id: "outbox-2",
          status: "processing",
          lockedBy: "worker-1",
        }),
        data: expect.objectContaining({
          status: "retrying",
          lastErrorCode: "RETRYABLE_SYNC_ERROR",
        }),
      })
    );
  });

  it("recovers stale processing leases and dead-letters exhausted rows", async () => {
    const lockedAt = new Date("2026-09-04T00:00:00Z");
    mockPrisma.commerceOrderSyncOutbox.findMany.mockResolvedValue([
      {
        id: "outbox-retry",
        attempts: 2,
        status: "processing",
        lockedAt,
        lockedBy: "dead-worker-a",
        createdAt: lockedAt,
      },
      {
        id: "outbox-dead",
        attempts: 8,
        status: "processing",
        lockedAt,
        lockedBy: "dead-worker-b",
        createdAt: lockedAt,
      },
    ] as never);
    mockPrisma.commerceOrderSyncOutbox.updateMany.mockResolvedValue({ count: 1 } as never);

    const result = await recoverStaleCommerceOrderSyncLeases(mockPrisma as never, {
      now: new Date("2026-09-04T00:30:00Z"),
      leaseMs: 60_000,
    });

    expect(result).toEqual({ recovered: 1, deadLettered: 1 });
    expect(mockPrisma.commerceOrderSyncOutbox.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ status: "retrying" }) })
    );
    expect(mockPrisma.commerceOrderSyncOutbox.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          status: "failed",
          lastErrorCode: "LEASE_EXPIRED_MAX_ATTEMPTS",
        }),
      })
    );
  });
});
