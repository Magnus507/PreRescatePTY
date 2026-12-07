import { test, expect } from "@playwright/test";

test("admin wallet verifies account and serializes a real credit grant", async ({ page }, testInfo) => {
  const email = "block4-e2e-customer@example.test";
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
  await page.waitForURL(/\/admin(?:$|\?)/, { timeout: 45000 });
  await page.goto("/admin?tab=drops");
  const account = page.getByLabel("Correo de la cuenta del cliente");
  const search = page.getByRole("button", { name: "Buscar", exact: true });
  const grant = page.getByRole("button", { name: "Otorgar Bonus Credit", exact: true });
  const pattern = "**/api/admin/drops/wallet?*";
  const failRead = route => route.fulfill({ status: 503, json: { error: "Synthetic read failure" } });
  await page.route(pattern, failRead);
  await account.fill(email);
  await search.click();
  await expect(page.getByText("Cuenta o saldo no verificado. Vuelve a buscar antes de asignar.")).toBeVisible();
  await expect(grant).toHaveCount(0);
  await page.unroute(pattern, failRead);
  await search.click();
  await expect(page.getByText("Cuenta seleccionada: " + email, { exact: true })).toBeVisible();
  await expect(grant).toBeEnabled();
  const balance = page.getByTestId("admin-bonus-credit-balance");
  const before = Number(await balance.innerText());
  expect(Number.isSafeInteger(before)).toBe(true);
  await page.getByLabel("Cantidad de pases o créditos").fill("1");
  await page.getByLabel("Motivo de la corrección").fill("E2E wallet grant " + testInfo.project.name);
  let requests = 0;
  let release;
  const held = new Promise(resolve => { release = resolve; });
  // The actual mutation is executed by the isolated CI backend, once.
  await page.route("**/api/admin/drops/wallet", async route => {
    if (route.request().method() !== "POST") return route.continue();
    requests += 1;
    await held;
    await route.continue();
  });
  try {
    await grant.evaluate(button => { button.click(); button.click(); });
    await expect.poll(() => requests).toBe(1);
    await expect(grant).toBeDisabled();
    await expect(account).toBeDisabled();
    await expect(page.getByRole("button", { name: "Crear misión", exact: true })).toBeDisabled();
    await expect(page.getByRole("button", { name: "Crear borrador", exact: true })).toBeDisabled();
  } finally {
    release();
  }
  await expect(balance).toHaveText(String(before + 1));
  await expect(grant).toBeEnabled();
  const verified = await page.request.get("/api/admin/drops/wallet?email=" + encodeURIComponent(email));
  expect(verified.ok()).toBe(true);
  expect((await verified.json()).user.bonusCreditBalance).toBe(before + 1);
  expect(requests).toBe(1);
  await page.reload();
  await account.fill(email);
  await search.click();
  await expect(balance).toHaveText(String(before + 1));
  await page.screenshot({ path: testInfo.outputPath("admin-wallet-verified.png"), fullPage: true });
});
