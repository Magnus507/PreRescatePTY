import { test, expect } from "@playwright/test";

async function dismissConsent(page) {
  const consent = page.getByRole("region", { name: /Consentimiento de cookies/i });
  if (await consent.isVisible().catch(() => false)) {
    await consent.getByRole("button", { name: /Solo necesarias/i }).click();
    await expect(consent).toBeHidden();
  }
}

// WCAG relative luminance for opaque computed sRGB colors only.
// Reject unsupported or translucent colors rather than silently assuming white.
function luminance(color) {
  const match = /^rgba?\(\s*(\d+(?:\.\d+)?),\s*(\d+(?:\.\d+)?),\s*(\d+(?:\.\d+)?)(?:,\s*(1(?:\.0+)?))?\s*\)$/.exec(color);
  if (!match) throw new Error("Expected opaque computed sRGB color: " + color);
  const channels = match.slice(1, 4).map(Number);
  if (channels.some(value => value < 0 || value > 255)) throw new Error("Invalid sRGB color");
  const linear = channels.map(value => {
    const c = value / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return linear[0] * 0.2126 + linear[1] * 0.7152 + linear[2] * 0.0722;
}

function contrast(a, b) {
  const values = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (values[0] + 0.05) / (values[1] + 0.05);
}

test("contact fields have readable placeholders, distinguishable boundaries and visible keyboard focus", async ({ page }) => {
  expect((await page.goto("/contacto"))?.ok()).toBe(true);
  await dismissConsent(page);
  const form = page.getByRole("form", { name: "Formulario de contacto" });
  for (const name of ["Nombre", "Correo", "WhatsApp", "Mensaje"]) {
    const field = form.getByRole("textbox", { name, exact: true });
    await expect(field).toBeVisible();
    const colors = await field.evaluate(el => {
      const style = getComputedStyle(el);
      const placeholder = getComputedStyle(el, "::placeholder");
      return { background: style.backgroundColor, border: style.borderTopColor,
        borderWidth: parseFloat(style.borderTopWidth), text: style.color,
        placeholder: placeholder.color, placeholderOpacity: Number(placeholder.opacity) };
    });
    expect(colors.borderWidth, name).toBeGreaterThanOrEqual(1);
    expect(contrast(colors.border, colors.background), name + " boundary").toBeGreaterThanOrEqual(3);
    expect(contrast(colors.text, colors.background), name + " text").toBeGreaterThanOrEqual(4.5);
    expect(colors.placeholderOpacity, name).toBe(1);
    expect(contrast(colors.placeholder, colors.background), name + " placeholder").toBeGreaterThanOrEqual(4.5);
  }
  const name = form.getByRole("textbox", { name: "Nombre", exact: true });
  await page.keyboard.press("Tab");
  await name.focus();
  await page.keyboard.press("Tab");
  const email = form.getByRole("textbox", { name: "Correo", exact: true });
  await expect(email).toBeFocused();
  await expect(email).toHaveCSS("outline-style", "solid");
  await expect(email).toHaveCSS("outline-width", "2px");
  const focus = await email.evaluate(el => ({ outline: getComputedStyle(el).outlineColor, background: getComputedStyle(el).backgroundColor }));
  expect(contrast(focus.outline, focus.background)).toBeGreaterThanOrEqual(3);
});

test("public navigation purchase CTA retains text contrast and explicit keyboard focus", async ({ page }) => {
  expect((await page.goto("/"))?.ok()).toBe(true);
  await dismissConsent(page);
  const nav = page.getByRole("navigation", { name: "Navegación principal" });
  const desktop = nav.getByRole("link", { name: "Obtener ID", exact: true });
  const isDesktop = await desktop.isVisible();
  if (!isDesktop) await nav.locator("summary").click();
  const cta = isDesktop ? desktop : nav.getByRole("link", { name: "Obtener PreRescue ID", exact: true });
  await expect(cta).toBeVisible();
  const ratio = async () => {
    const colors = await cta.evaluate(el => ({ text: getComputedStyle(el).color, background: getComputedStyle(el).backgroundColor }));
    return contrast(colors.text, colors.background);
  };
  expect(await ratio()).toBeGreaterThanOrEqual(4.5);
  if (isDesktop) {
    await cta.hover();
    await expect(cta).toHaveCSS("background-color", "rgb(179, 19, 26)");
    expect(await ratio()).toBeGreaterThanOrEqual(4.5);
  }
  await page.keyboard.press("Tab");
  await cta.focus();
  await expect(cta).toBeFocused();
  await expect(cta).toHaveCSS("outline-style", "solid");
  await expect(cta).toHaveCSS("outline-width", "2px");
});
