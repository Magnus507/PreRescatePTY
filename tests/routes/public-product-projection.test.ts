import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ products: vi.fn(), stock: vi.fn() }));
vi.mock("@/lib/prisma", () => ({ prisma: { product: { findMany: mocks.products } } }));
vi.mock("@/lib/operations/inventory-stock", () => ({ loadInventoryStockRows: mocks.stock }));
vi.mock("@/lib/operations/sync-operations-product-to-store", () => ({ extractOperationsProductCode: () => null }));

import { GET } from "@/app/api/products/route";

const product = {
  id: "public-product", name: "Synthetic sticker", description: "Public description\n[operationsProductCode:STICKER]",
  price: 25, category: "personal", image: null, isActive: true, productType: "sticker",
  estimatedProductionTime: "2 semanas", requiresPersonalization: false,
  operationalMapping: {
    id: "PRIVATE_MAPPING", productId: "public-product", finishedGoodId: "PRIVATE_FINISHED_GOOD",
    productCode: "STICKER", deviceType: "personal", storeSection: "personal_devices",
    purchaseFlow: "direct_purchase", activationFlow: "personal",
    isPublished: true, requiresCompanyContext: false, requiresApproval: false,
    requiresPersonalization: false, sortOrder: 1, badgeLabel: "Nuevo", badgeColor: null,
    finishedGood: { id: "PRIVATE_FINISHED_GOOD", code: "PRIVATE_CODE", name: "PRIVATE_NAME", productType: "sticker", status: "active" },
  },
};

describe("public product projection", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.products.mockResolvedValue([product]);
    mocks.stock.mockResolvedValue([{ productCode: "STICKER", availableCount: 3, reservedCount: 2 }]);
  });

  it("preserves commercial data while omitting internal production identifiers", async () => {
    const res = await GET();
    expect(res.status).toBe(200);
    const { products } = await res.json();
    expect(products).toHaveLength(1);
    expect(products[0]).toMatchObject({
      id: "public-product", name: "Synthetic sticker", description: "Public description",
      availableStock: 3, stock: 3, operationsProductCode: "STICKER",
      operationalMapping: { storeSection: "personal_devices", isPublished: true, badgeLabel: "Nuevo" },
    });
    expect(Number(products[0].price)).toBe(25);
    expect(products[0].operationalMapping).not.toHaveProperty("id");
    expect(products[0].operationalMapping).not.toHaveProperty("productId");
    expect(products[0].operationalMapping).not.toHaveProperty("finishedGoodId");
    expect(products[0].operationalMapping).not.toHaveProperty("finishedGood");
    expect(JSON.stringify(products)).not.toContain("PRIVATE_");
    expect(mocks.products).toHaveBeenCalledWith(expect.objectContaining({
      include: { operationalMapping: { include: { finishedGood: { select: { status: true } } } } },
    }));
  });

  it.each([
    { isPublished: false },
    { finishedGoodId: null },
    { productCode: null },
    { finishedGood: null },
    { finishedGood: { status: "inactive" } },
    { storeSection: "invalid" },
  ])("keeps ineligible products unpublished (%j)", async mapping => {
    mocks.products.mockResolvedValue([{ ...product, operationalMapping: { ...product.operationalMapping, ...mapping } }]);
    expect(await (await GET()).json()).toEqual({ products: [] });
  });
});
