import { test, expect } from "@playwright/test";

const E2E_ADMIN_EMAIL = "block4-e2e-admin@example.test";
const E2E_ADMIN_PASSWORD = "Block4-E2E-Only-Password-2026!";
const E2E_CUSTOMER_EMAIL = "block4-e2e-customer@example.test";

async function dismissCookieConsent(page) {
  const consent = page.getByRole("region", { name: /Consentimiento de cookies/i });
  if (await consent.isVisible().catch(() => false)) {
    await consent.getByRole("button", { name: /Solo necesarias/i }).click();
    await expect(consent).toBeHidden();
  }
}

test.describe("Block 4 browser foundation", () => {
  test("public emergency profile renders through the real rescue flow", async ({ page }, testInfo) => {
    await page.goto("/e/DEMO-ADMIN-VIP");
    await dismissCookieConsent(page);

    // The public route intentionally starts at the responder role selector and
    // does not expose patient identity until the responder chooses a view.
    await expect(page.getByRole("heading", { name: /PRE RESCUE ID/i })).toBeVisible();
    await page.getByRole("button", { name: /Soy ciudadano/i }).click();

    await expect(page.getByRole("heading", { name: /Carlos/i }).first()).toBeVisible();
    await expect(page.getByText(/Ficha de Emergencia/i).first()).toBeVisible();

    await page.screenshot({
      path: testInfo.outputPath("public-emergency-profile.png"),
      fullPage: true,
    });
  });

  test("emergency profile works without JavaScript or a client profile fetch", async ({ browser }, testInfo) => {
    const context = await browser.newContext({ javaScriptEnabled: false, baseURL: testInfo.project.use.baseURL, viewport: testInfo.project.use.viewport });
    try {
      const page = await context.newPage();
      const response = await page.goto("/e/DEMO-ADMIN-VIP?source=nfc");
      expect(response.status()).toBe(200);
      expect(response.headers()["cache-control"]).toContain("no-store");
      expect(response.headers()["x-robots-tag"]).toContain("noindex");
      await expect(page.getByRole("heading", { name: /PRE RESCUE ID/i })).toBeVisible();
      await page.getByRole("button", { name: /Soy ciudadano/i }).click();
      await expect(page).toHaveURL(/view=citizen/);
      await expect(page.getByRole("heading", { name: /Carlos/i }).first()).toBeVisible();
      await expect(page.locator('a[data-manual-contact="whatsapp"]').first()).toHaveAttribute("href", /wa\.me\/\d+\?text=/);
      await expect(page.getByRole("button", { name: /Avisar a contactos/i })).toHaveCount(0);
      const invalid = await page.goto("/e/ZZZ-SYNTHETIC-NONEXISTENT");
      expect(invalid.headers()["cache-control"]).toContain("no-store");
      await expect(page.getByRole("heading", { name: /Vínculo Inválido/i })).toBeVisible();
      await expect(page.getByRole("heading", { name: /Carlos/i })).toHaveCount(0);
    } finally {
      await context.close();
    }
  });

  test("unauthenticated admin access is redirected to login", async ({ page }) => {
    await page.goto("/admin");
    await expect(page).toHaveURL(/\/login/);
    await dismissCookieConsent(page);
    await expect(page.getByLabel(/Correo electrónico/i)).toBeVisible();
    await page.goto("/admin/security/mfa");
    await expect(page).toHaveURL(/\/login/);
  });

  test("mobile Drops page is organized into touch-friendly sections", async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== "chromium-mobile", "Mobile-only Drops layout check.");

    await page.goto("/login");
    await dismissCookieConsent(page);
    await expect(page.locator("form")).toHaveAttribute("data-hydrated", "true");
    await page.getByLabel(/Correo electrónico/i).fill(E2E_CUSTOMER_EMAIL);
    await page.getByLabel("Contraseña", { exact: true }).fill(E2E_ADMIN_PASSWORD);
    await page.getByRole("button", { name: /Iniciar sesión seguro/i }).click();
    await page.waitForURL(/\/dashboard(?:$|\?)/, { timeout: 45_000 });

    await page.goto("/dashboard/drops");
    await expect(page.getByText("Pre-Rescate Drops").first()).toBeVisible();

    const sectionNav = page.getByRole("navigation", { name: "Secciones de Drops" });
    await expect(sectionNav).toBeVisible();
    await expect(sectionNav.getByRole("button", { name: "Drops" })).toBeVisible();
    await expect(sectionNav.getByRole("button", { name: "Rewards" })).toBeVisible();
    await expect(sectionNav.getByRole("button", { name: "Actividad" })).toBeVisible();

    await sectionNav.getByRole("button", { name: "Rewards" }).click();
    await expect(page.getByRole("heading", { name: /Tu progreso dentro de la comunidad/i })).toBeVisible();

    await sectionNav.getByRole("button", { name: "Actividad" }).click();
    await expect(page.getByRole("heading", { name: /Historial de Drop Passes/i })).toBeVisible();
    await expect(page.getByRole("heading", { name: /Bonus Entries/i })).toBeVisible();

    await page.screenshot({
      path: testInfo.outputPath("mobile-drops-organized.png"),
      fullPage: true,
    });
  });

  test("seeded superadmin signs in through the UI and reaches admin dashboard", async ({ page }, testInfo) => {
    await page.goto("/login");
    await dismissCookieConsent(page);
    await expect(page.locator("form")).toHaveAttribute("data-hydrated", "true");
    await page.getByLabel(/Correo electrónico/i).fill(E2E_ADMIN_EMAIL);
    await page.getByLabel("Contraseña", { exact: true }).fill(E2E_ADMIN_PASSWORD);
    await page.getByRole("button", { name: /Iniciar sesión seguro/i }).click();

    const success = page.getByText(/Autenticación exitosa/i);
    const authError = page.locator("form").getByText(/Credenciales inválidas|No pudimos iniciar sesión|servidor tardó demasiado|MFA/i);

    await Promise.race([
      page.waitForURL(/\/admin(?:$|\?)/, { timeout: 45_000 }),
      success.waitFor({ state: "visible", timeout: 20_000 }),
      authError.waitFor({ state: "visible", timeout: 20_000 }),
    ]).catch(() => {});

    if (await authError.isVisible().catch(() => false)) {
      throw new Error(`Admin UI authentication failed: ${await authError.innerText()}`);
    }

    if (!/\/admin(?:$|\?)/.test(page.url())) {
      await page.waitForURL(/\/admin(?:$|\?)/, { timeout: 30_000 });
    }

    await expect(page.getByRole("heading", { name: "Dashboard" })).toBeVisible();
    const main = page.getByRole("main");
    await expect(main.getByRole("button", { name: /Chips disponibles/ })).toBeVisible();
    await expect(main.getByLabel("Buscar en Dashboard")).toBeVisible();
    await expect(main.getByRole("button", { name: "Actualizar", exact: true })).toBeEnabled();
    await expect(main.getByText("Operativo", { exact: true })).toHaveCount(0);

    if (testInfo.project.name === "chromium-mobile") {
      const trigger = page.getByRole("button", { name: "Abrir menú de administración" });
      const drawer = page.locator("#admin-mobile-navigation");
      await expect(drawer).toHaveAttribute("inert", "");
      await trigger.click();
      await expect(drawer).not.toHaveAttribute("inert", "");
      await expect(drawer.getByRole("button", { name: "Cerrar menú de administración" })).toBeFocused();
      await expect(drawer.getByRole("link", { name: "Dashboard", exact: true })).toHaveAttribute("aria-current", "page");
      await page.keyboard.press("Escape");
      await expect(trigger).toBeFocused();
      await expect(drawer).toHaveAttribute("inert", "");
      for (const width of [320, 390]) {
        await page.setViewportSize({ width, height: 844 });
        await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
        const bounds = await main.getByRole("button", { name: /Chips disponibles/ }).boundingBox();
        expect(bounds).not.toBeNull();
        expect(bounds.x).toBeGreaterThanOrEqual(0);
        expect(bounds.x + bounds.width).toBeLessThanOrEqual(width + 1);
      }
    } else {
      await page.setViewportSize({ width: 2560, height: 1440 });
      const bounds = await main.boundingBox();
      expect(bounds.width).toBeGreaterThan(2100);
      await expect(main.getByRole("button", { name: /Chips disponibles/ })).toBeVisible();
    }

    await page.screenshot({
      path: testInfo.outputPath("admin-dashboard.png"),
      fullPage: true,
    });

    // MFA enrollment must be discoverable from the normal admin navigation.
    if (testInfo.project.name === "chromium-mobile") {
      await page.getByRole("button", { name: "Abrir menú de administración" }).click();
      await page.locator("#admin-mobile-navigation").getByRole("link", { name: "Seguridad MFA" }).click();
    } else {
      await page.getByRole("link", { name: "Seguridad MFA" }).click();
    }
    await expect(page).toHaveURL(/\/admin\/security\/mfa$/);
    await expect(page.getByRole("heading", { name: "Seguridad MFA" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Configurar autenticador" })).toBeVisible();
    if (testInfo.project.name === "chromium-mobile") {
      await page.getByRole("button", { name: "Abrir menú de administración" }).click();
      await expect(page.locator("#admin-mobile-navigation").getByRole("link", { name: "Seguridad MFA" })).toHaveAttribute("aria-current", "page");
    } else {
      await expect(page.getByRole("link", { name: "Seguridad MFA" })).toHaveAttribute("aria-current", "page");
    }
  });
});
