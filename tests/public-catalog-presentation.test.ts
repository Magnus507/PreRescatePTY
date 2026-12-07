import { describe, expect, it } from "vitest";
import { formatPublishedPrice, readPublishedCatalog } from "@/lib/public/catalog-presentation";

describe("public catalog presentation", () => {
  it("displays the exact published USD amount, including intentional zero", () => {
    expect(formatPublishedPrice("25.00")).toBe("$25");
    expect(formatPublishedPrice("25.50")).toBe("$25.5");
    expect(formatPublishedPrice("0.00")).toBe("$0");
  });
  it("never converts unknown or invalid prices into a free product", () => {
    for (const value of [null, undefined, "", " ", "bad", "-1", "Infinity", NaN, Infinity, {}, true, "0x10"]) {
      expect(formatPublishedPrice(value)).toBeNull();
    }
  });
  it("distinguishes an empty catalog from a failed read", async () => {
    expect(await readPublishedCatalog(async () => [])).toEqual({ status: "ready", products: [] });
    expect(await readPublishedCatalog(async () => { throw new Error("unavailable"); })).toEqual({ status: "unavailable", products: [] });
    expect(await readPublishedCatalog(async () => [{ price: "25.00" }])).toEqual({ status: "ready", products: [{ price: "25.00" }] });
  });
});
