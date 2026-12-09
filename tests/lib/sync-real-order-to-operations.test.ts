import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  mapCommercialItemToOperationalRequirement: vi.fn(),
  findFirstMock: vi.fn(),
  createMock: vi.fn(),
  updateMock: vi.fn(),
}));

vi.mock("@/lib/operations/commercial-product-mapping", () => ({
  mapCommercialItemToOperationalRequirement: mocks.mapCommercialItemToOperationalRequirement,
}));

vi.mock("@/lib/prisma", () => ({
  prisma: {
    operationCommercialOrder: {
      findFirst: mocks.findFirstMock,
      create: mocks.createMock,
      update: mocks.updateMock,
    },
  },
}));

import { getOperationCustomerReference, syncRealOrderToOperations } from "@/lib/operations/sync-real-order-to-operations";

describe("syncRealOrderToOperations", () => {
  beforeEach(() => {
    mocks.mapCommercialItemToOperationalRequirement.mockReset();
    mocks.findFirstMock.mockReset();
    mocks.createMock.mockReset();
    mocks.updateMock.mockReset();
    mocks.findFirstMock.mockResolvedValue(null);
    mocks.createMock.mockResolvedValue({ id: "co-1" });
    mocks.updateMock.mockResolvedValue({ id: "co-1" });
  });

  it("preserves direct operational mapping data for store items", async () => {
    await syncRealOrderToOperations(
      {
        operationCommercialOrder: {
          findFirst: mocks.findFirstMock,
          create: mocks.createMock,
          update: mocks.updateMock,
        },
      } as never,
      {
        sourceType: "checkout",
        sourceId: "order-1",
        orderType: "customer",
        customerName: "Cliente",
        items: [
          {
            productId: "product-1",
            productCode: "PRP-FG-001",
            productName: "Producto Premium",
            quantity: 2,
            unitPrice: 25,
            unit: "unit",
            finishedGoodId: "fg-1",
            operationalMappingId: "mapping-1",
            operationalProductCode: "PRP-FG-001",
            operationalProductName: "Producto Premium Operativo",
            operationalFinishedGoodId: "fg-1",
          },
        ],
      }
    );

    expect(mocks.mapCommercialItemToOperationalRequirement).not.toHaveBeenCalled();
    expect(mocks.createMock).toHaveBeenCalledTimes(1);

    const createArg = mocks.createMock.mock.calls[0]?.[0];
    expect(createArg.data.items.create).toEqual([
      {
        finishedGoodId: "fg-1",
        productCode: "PRP-FG-001",
        productName: "Producto Premium Operativo",
        quantity: 2,
        unitPrice: 25,
        totalPrice: 50,
        unit: "unit",
        notes: "[operationalMappingId:mapping-1]",
      },
    ]);
  });
  it.each([
    "/api/image-proxy?bucket=payment-proofs&path=payments%2Fu%2Fo%2Freceipt.png",
    "https://storage.test/storage/v1/object/public/payment-proofs/payments/u/o/receipt.png",
    "%2Fapi%2Fimage-proxy%3Fbucket%3Dpayment%252Dproofs%26path%3Dpayments%252Fu",
  ])("excludes payment evidence from operational references and notes", async receipt => {
    await syncRealOrderToOperations({ operationCommercialOrder: { findFirst: mocks.findFirstMock, create: mocks.createMock } } as never, {
      sourceType: "checkout", sourceId: "order-1", sourceCode: "ORD-1", orderType: "customer",
      customerReference: receipt, paymentReference: receipt,
      notes: "Keep warehouse note\npaymentReference:" + receipt, items: [],
    });
    const data = mocks.createMock.mock.calls[0][0].data;
    expect(data.customerReference).toBeNull();
    expect(data.notes).toBe("Keep warehouse note");
    expect(getOperationCustomerReference({ sourceId: "order-1", sourceCode: "ORD-1", paymentReference: receipt })).toBe("ORD-1");
  });

  it("preserves ordinary non-evidence references", async () => {
    await syncRealOrderToOperations({ operationCommercialOrder: { findFirst: mocks.findFirstMock, create: mocks.createMock } } as never, {
      sourceType: "checkout", sourceId: "order-1", orderType: "customer",
      customerReference: "REF-123", paymentReference: "PAY-456", notes: "Keep warehouse note", items: [],
    });
    expect(mocks.createMock.mock.calls[0][0].data).toMatchObject({ customerReference: "REF-123", notes: "Keep warehouse note\npaymentReference:PAY-456" });
  });

  it("NEW-13: replay preserves operational status and item identities", async () => {
    mocks.findFirstMock.mockResolvedValue({ id: "co-1" });
    await syncRealOrderToOperations({ operationCommercialOrder: { findFirst: mocks.findFirstMock, update: mocks.updateMock } } as never,
      { sourceType: "checkout", sourceId: "order-1", orderType: "customer", paymentStatus: "paid", items: [] });
    const data = mocks.updateMock.mock.calls[0][0].data;
    expect(data.status).toBeUndefined();
    expect(data.fulfillmentStatus).toBeUndefined();
    expect(data.items).toBeUndefined();
    expect(data.paymentStatus).toBe("paid");
  });

});
