import { test, expect } from "@playwright/test";

test("public navigation fits narrow and wide screens and preserves published prices", async ({ page }, testInfo) => {
  await page.goto("/");
  const consent = page.getByRole("region", { name: /Consentimiento de cookies/i });
  if (await consent.isVisible().catch(() => false)) await consent.getByRole("button", { name: /Solo necesarias/i }).click();
  const nav = page.getByRole("navigation", { name: "Navegación principal" });
  await expect(nav).toBeVisible();
  for (const width of testInfo.project.name === "chromium-mobile" ? [320, 390, 768] : [1024, 1440, 2560]) {
    await page.setViewportSize({ width, height: 900 });
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
    const bounds = await nav.boundingBox();
    expect(bounds.x).toBeGreaterThanOrEqual(0);
    expect(bounds.x + bounds.width).toBeLessThanOrEqual(width + 1);
  }
  await page.setViewportSize({ width: 390, height: 844 });
  const menu = nav.getByLabel("Menú principal");
  await menu.click();
  await expect(nav.getByRole("link", { name: "Productos", exact: true })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(menu).toBeFocused();
  await expect(nav.getByRole("link", { name: "Productos", exact: true })).toBeHidden();
  await menu.click();
  await nav.getByRole("link", { name: "Productos", exact: true }).click();
  await expect(page).toHaveURL(/\/comprar$/);
  await expect(page.getByRole("heading", { name: "Productos y precios vigentes." })).toBeVisible();
  await expect(nav.getByRole("link", { name: "Productos", exact: true })).toBeHidden();
  const api = await page.request.get("/api/products");
  expect(api.ok()).toBe(true);
  const { products } = await api.json();
  const cards = page.getByTestId("public-product-card");
  await expect(cards).toHaveCount(products.length);
  for (const product of products) {
    const card = page.locator('[data-product-id="' + product.id + '"]');
    await expect(card).toContainText(new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", minimumFractionDigits: 0, maximumFractionDigits: 2 }).format(Number(product.price)));
  }
  await page.screenshot({ path: testInfo.outputPath("public-catalog.png"), fullPage: true });
});
