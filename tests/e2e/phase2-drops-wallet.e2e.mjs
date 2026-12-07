import { test, expect } from "@playwright/test";

test("Drops distinguishes unavailable wallet from zero and blocks unsafe actions", async ({ page }, testInfo) => {
  await page.goto("/login");
  const consent = page.getByRole("region", { name: /Consentimiento de cookies/i });
  if (await consent.isVisible().catch(() => false)) {
    await consent.getByRole("button", { name: /Solo necesarias/i }).click();
    await expect(consent).toBeHidden();
  }
  await expect(page.locator("form")).toHaveAttribute("data-hydrated", "true");
  await page.getByLabel(/Correo electrónico/i).fill("block4-e2e-customer@example.test");
  await page.getByLabel("Contraseña", { exact: true }).fill("Block4-E2E-Only-Password-2026!");
  await page.getByRole("button", { name: /Iniciar sesión seguro/i }).click();
  await page.waitForURL(/\/dashboard(?:$|\?)/, { timeout: 45_000 });
  const pattern = "**/api/drops?*";
  const fail = route => route.fulfill({ status: 503, json: { error: "Synthetic read failure" } });
  await page.route(pattern, fail);
  await page.goto("/dashboard/drops");
  await expect(page.getByText("Saldo no verificado. Actualiza antes de reclamar o asignar.")).toBeVisible();
  if (testInfo.project.name === "chromium-mobile") {
    await page.getByRole("navigation", { name: "Secciones de Drops" }).getByRole("button", { name: "Rewards", exact: true }).click();
  }
  const pass = page.getByLabel("Código Drop Pass", { exact: true });
  const credit = page.getByLabel("Código Bonus Credit", { exact: true });
  await expect(pass).toBeDisabled();
  await expect(credit).toBeDisabled();
  await page.unroute(pattern, fail);
  await page.getByRole("button", { name: "Actualizar saldos" }).click();
  await expect(pass).toBeEnabled();
  await expect(credit).toBeEnabled();
  await expect(page.getByText("Saldo no verificado. Actualiza antes de reclamar o asignar.")).toHaveCount(0);
  await page.screenshot({ path: testInfo.outputPath("drops-wallet-recovered.png"), fullPage: true });
});
