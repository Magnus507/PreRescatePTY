import { test, expect } from "@playwright/test";

test("operations navigation preserves route and distinguishes unavailable counts", async ({ page }, testInfo) => {
  await page.goto("/login");
  const consent = page.getByRole("region", { name: /Consentimiento de cookies/i });
  if (await consent.isVisible().catch(() => false)) {
    await consent.getByRole("button", { name: /Solo necesarias/i }).click();
    await expect(consent).toBeHidden();
  }
  await expect(page.locator("form")).toHaveAttribute("data-hydrated", "true");
  await page.getByLabel(/Correo electrónico/i).fill("block4-e2e-admin@example.test");
  await page.getByLabel("Contraseña", { exact: true }).fill("Block4-E2E-Only-Password-2026!");
  await page.getByRole("button", { name: /Iniciar sesión seguro/i }).click();
  await page.waitForURL(/\/admin(?:$|\?)/, { timeout: 45_000 });
  // Only the read-only summary is fault-injected. Business endpoints remain real.
  const pattern = "**/api/admin/operations/dashboard?*";
  await page.route(pattern, route => route.fulfill({ status: 503, json: { error: "Synthetic summary failure" } }));
  await page.goto("/admin?tab=inventory&op=commercial");
  const nav = page.getByRole("navigation", { name: "Módulos del Centro de Operaciones" });
  await expect(nav).toBeVisible();
  await expect(nav.getByRole("button", { name: "Pedidos", exact: true })).toHaveAttribute("aria-current", "page");
  await expect(page.getByText("Resumen no disponible. Puedes volver a intentar la consulta.")).toBeVisible();
  await expect(nav.getByRole("button", { name: "Inventario", exact: true })).toContainText("—");
  await page.unroute(pattern);
  const refresh = page.getByRole("button", { name: "Actualizar resumen de operaciones" });
  await expect(refresh).toBeEnabled();
  await refresh.click();
  await expect(page.getByText("Resumen no disponible. Puedes volver a intentar la consulta.")).toHaveCount(0);
  await expect(nav.getByRole("button", { name: "Inventario", exact: true })).not.toContainText("—");
  await nav.getByRole("button", { name: "Inventario", exact: true }).click();
  await expect(page).toHaveURL(/op=inventory/);
  await expect(nav.getByRole("button", { name: "Inventario", exact: true })).toHaveAttribute("aria-current", "page");
  await page.screenshot({ path: testInfo.outputPath("operations-navigation.png"), fullPage: true });
});
