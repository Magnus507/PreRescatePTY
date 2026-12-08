import { test, expect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

const tags = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22a", "wcag22aa"];
const routes = ["/", "/comprar", "/como-funciona", "/para-quien-es", "/faq", "/contacto", "/proyecto"];

async function open(page, path) {
  const errors = [];
  const failedAssets = [];
  page.on("requestfailed", request => {
    const url = new URL(request.url());
    if (url.hostname === "127.0.0.1" && url.pathname.startsWith("/_next/")) {
      failedAssets.push({ protocol: url.protocol, type: request.resourceType() });
    }
  });
  await page.addInitScript(() => {
    window.__auditCspDirectives = [];
    document.addEventListener("securitypolicyviolation", event => {
      window.__auditCspDirectives.push(event.effectiveDirective);
    });
  });
  page.on("pageerror", error => errors.push(error.name));
  page.on("crash", () => errors.push("PageCrash"));
  const response = await page.goto(path);
  expect(response?.ok(), path).toBe(true);
  expect(new URL(page.url()).origin).toBe("https://127.0.0.1:3000");
  expect((await response.headerValue("content-security-policy")) ?? "").toContain("upgrade-insecure-requests");
  expect(new URL(page.url()).pathname).toBe(path);
  await expect(page.locator("#main-content")).toBeVisible();
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  try {
    await expect(page.locator("[data-cookie-notice-ready]")).toHaveAttribute("data-cookie-notice-ready", "true");
  } catch (error) {
    const state = await page.evaluate(() => ({
      readyState: document.readyState,
      notice: !!document.getElementById("public-cookie-notice"),
      component: document.querySelector("[data-cookie-notice-ready]")?.getAttribute("data-cookie-notice-ready") ?? null,
      scripts: document.scripts.length,
      secureContext: window.isSecureContext,
      cspDirectives: window.__auditCspDirectives ?? [],
    })).catch(() => null);
    throw new Error("Cookie notice hydration failed: " + JSON.stringify({ state, errors, failedAssets }), { cause: error });
  }
}

async function dismissConsent(page) {
  const consent = page.getByRole("region", { name: /Consentimiento de cookies/i });
  await expect(consent).toBeVisible();
  await consent.getByRole("button", { name: /Solo necesarias/i }).click();
  await expect(consent).toBeHidden();
}

async function audit(page, info, state) {
  const result = await new AxeBuilder({ page }).withTags(tags).analyze();
  const summary = rules => rules.map(rule => ({
    id: rule.id, impact: rule.impact, nodeCount: rule.nodes.length,
    targets: rule.nodes.map(node => node.target),
  }));
  const layout = await page.evaluate(() => ({
    viewport: { width: innerWidth, height: innerHeight, documentWidth: document.documentElement.clientWidth },
    targets: Array.from(document.querySelectorAll("header[data-public-navigation] a, header[data-public-navigation] summary, footer a, #main-content details summary")).filter(el => el.getClientRects().length > 0).map(el => {
      const rect = el.getBoundingClientRect();
      const style = getComputedStyle(el);
      return { tag: el.tagName, width: Math.round(rect.width), height: Math.round(rect.height), display: style.display, minHeight: style.minHeight, minWidth: style.minWidth };
    }),
  }));
  const evidence = {
    layout,
    state, browser: info.project.name, path: new URL(page.url()).pathname,
    engine: result.testEngine, tags,
    passes: result.passes.map(rule => rule.id),
    violations: summary(result.violations),
    incomplete: summary(result.incomplete),
    inapplicable: result.inapplicable.map(rule => rule.id),
  };
  await info.attach("axe-summary.json", { body: JSON.stringify(evidence, null, 2), contentType: "application/json" });
  expect(result.passes.length, "axe must actually evaluate applicable rules").toBeGreaterThan(0);
  expect(evidence.violations, JSON.stringify(evidence.violations)).toEqual([]);
}

for (const path of routes) {
  test("WCAG automated public page " + path, async ({ page }, info) => {
    await open(page, path);
    await dismissConsent(page);
    await audit(page, info, "page");
  });
}

test("WCAG cookie consent initial state", async ({ page }, info) => {
  await open(page, "/");
  await expect(page.getByRole("region", { name: /Consentimiento de cookies/i })).toBeVisible();
  await audit(page, info, "consent-visible");
  await dismissConsent(page);
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem("prerescue_cookie_preferences") || "null"));
  expect(saved).toMatchObject({ version: "1.1", necessary: true, analytics: false });
  await page.reload();
  await expect(page.locator("[data-cookie-notice-ready]")).toHaveAttribute("data-cookie-notice-ready", "true");
  const preferences = page.getByRole("button", { name: "Preferencias de cookies", exact: true });
  await expect(preferences).toHaveAttribute("aria-expanded", "false");
  await preferences.click();
  await expect(page.getByRole("region", { name: /Consentimiento de cookies/i })).toBeVisible();
  await dismissConsent(page);
});

test("WCAG expanded FAQ", async ({ page }, info) => {
  await open(page, "/faq");
  await dismissConsent(page);
  const summary = page.locator("#main-content details summary").first();
  await summary.click();
  await expect(summary.locator("..")).toHaveAttribute("open", "");
  await audit(page, info, "faq-expanded");
});

test("WCAG open mobile navigation", async ({ page }, info) => {
  test.skip(!info.project.name.endsWith("-mobile"), "Mobile navigation state is not exposed by desktop layout");
  await open(page, "/");
  await dismissConsent(page);
  const menu = page.getByRole("navigation", { name: "Navegación principal" }).locator("details");
  await menu.locator("summary").click();
  await expect(menu).toHaveAttribute("open", "");
  await audit(page, info, "mobile-menu-open");
});
