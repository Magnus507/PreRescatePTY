import { test, expect } from "@playwright/test";

test("customer dashboard recovers from unavailable reads without inventing protection status", async ({ page }, testInfo) => {
  await page.goto("/login");
  const consent = page.getByRole("region", { name: /Consentimiento de cookies/i });
  if (await consent.isVisible().catch(() => false)) {
    await consent.getByRole("button", { name: /Solo necesarias/i }).click();
    await expect(consent).toBeHidden();
  }
  await expect(page.locator("form")).toHaveAttribute("data-hydrated", "true");
  await page.getByLabel(/Correo electrónico/i).fill("block4-e2e-customer@example.test");
  await page.getByLabel("Contraseña", { exact: true }).fill("Block4-E2E-Only-Password-2026!");
  const profiles = "**/api/users/perfiles-medicos";
  const notifications = "**/api/users/notifications";
  const failRead = route => route.fulfill({ status: 503, json: { error: "Synthetic failure" } });
  await page.route(profiles, failRead);
  await page.route(notifications, failRead);
  await page.getByRole("button", { name: /Iniciar sesión seguro/i }).click();
  await page.waitForURL(/\/dashboard(?:$|\?)/, { timeout: 45_000 });
  await expect(page.getByRole("heading", { name: "Error de Sincronización" })).toBeVisible();
  await page.unroute(profiles, failRead);
  await page.getByRole("button", { name: "Reintentar ahora" }).click();
  await expect(page.getByRole("heading", { name: /Activa tu protección|Gestiona tu protección/ })).toBeVisible();
  await expect(page.getByText("Notificaciones no disponibles. Puedes actualizar el panel.")).toBeVisible();
  await page.unroute(notifications, failRead);
  await page.getByRole("button", { name: "Actualizar panel" }).click();
  await expect(page.getByText("Notificaciones no disponibles. Puedes actualizar el panel.")).toHaveCount(0);
  await page.screenshot({ path: testInfo.outputPath("customer-dashboard-recovered.png"), fullPage: true });
});
