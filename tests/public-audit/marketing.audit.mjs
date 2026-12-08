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
  const csp = (await response.headerValue("content-security-policy")) ?? "";
  expect(csp).toContain("upgrade-insecure-requests");
  if (path === "/proyecto") {
    const scriptPolicy = csp.split(";").find(part => part.trim().startsWith("script-src ")) ?? "";
    const nonce = scriptPolicy.match(/'nonce-([^']+)'/)?.[1];
    expect(nonce, "Project page must retain request nonce CSP").toBeTruthy();
    expect(scriptPolicy).toContain("'strict-dynamic'");
    expect(scriptPolicy).not.toContain("'unsafe-inline'");
    expect(scriptPolicy).not.toContain("'unsafe-eval'");
    const scripts = await page.evaluate(() => Array.from(document.querySelectorAll("script[src]"))
      .filter(script => new URL(script.src).origin === location.origin && new URL(script.src).pathname.startsWith("/_next/"))
      .map(script => script.nonce));
    expect(scripts.length, "Next bootstrap scripts must exist").toBeGreaterThan(0);
    expect(scripts.every(value => value === nonce), "Next scripts must carry the response nonce").toBe(true);
  }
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

// Wait for real layout and scrolling to settle after the consent interaction.
// No CSS overrides, disabled animations, forced clicks or axe exclusions.
async function stableLayout(page) {
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  let previous = "";
  let stable = 0;
  await expect.poll(async () => {
    const signature = await page.evaluate(() => JSON.stringify({
      scrollX, scrollY,
      width: document.documentElement.scrollWidth,
      height: document.documentElement.scrollHeight,
      targets: Array.from(document.querySelectorAll("header[data-public-navigation] a, header[data-public-navigation] summary, footer a, footer button, #main-content details summary")).map(el => {
        const r = el.getBoundingClientRect();
        return [r.x, r.y, r.width, r.height].map(v => Math.round(v * 10) / 10);
      }),
    }));
    stable = signature === previous ? stable + 1 : 0;
    previous = signature;
    return stable;
  }, { timeout: 10000, intervals: [100, 100, 100, 100, 100], message: "Public control geometry must settle before scanning" }).toBeGreaterThanOrEqual(5);
}

async function audit(page, info, state) {
  if (state === "page") {
    // Return to the ordinary entry viewport after acknowledging the footer notice.
    await page.evaluate(() => window.scrollTo({ top: 0, left: 0, behavior: "instant" }));
  }
  await stableLayout(page);
  // Assert the actual responsive styling is present, not merely server HTML.
  const styles = await page.evaluate(() => ({
    navDisplay: getComputedStyle(document.querySelector("header[data-public-navigation] nav")).display,
    loadedSheets: Array.from(document.querySelectorAll('link[rel="stylesheet"]')).map(link => ({
      path: new URL(link.href).pathname,
      loaded: Boolean(link.sheet),
    })),
  }));
  expect(styles.navDisplay, JSON.stringify(styles)).toBe("flex");
  expect(styles.loadedSheets.length, "Compiled CSS must be linked").toBeGreaterThan(0);
  expect(styles.loadedSheets.filter(sheet => !sheet.loaded), JSON.stringify(styles)).toEqual([]);
  const result = await new AxeBuilder({ page }).withTags(tags).analyze();
  const summary = rules => rules.map(rule => ({
    id: rule.id, impact: rule.impact, nodeCount: rule.nodes.length,
    targets: rule.nodes.map(node => node.target),
    ...(rule.id === "target-size" ? { details: rule.nodes.map(node => ({ target: node.target, failure: node.failureSummary?.slice(0, 800) })) } : {}),
  }));
  const layout = await page.evaluate(() => ({
    viewport: { width: innerWidth, height: innerHeight, documentWidth: document.documentElement.clientWidth, scrollX, scrollY },
    targets: Array.from(document.querySelectorAll("header[data-public-navigation] a, header[data-public-navigation] summary, footer a, footer button, #main-content details summary")).filter(el => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(el).visibility === "visible"; }).map(el => {
      const rect = el.getBoundingClientRect();
      const style = getComputedStyle(el);
      return { tag: el.tagName, href: el.getAttribute("href"), width: Math.round(rect.width * 100) / 100, height: Math.round(rect.height * 100) / 100, x: Math.round(rect.x), y: Math.round(rect.y), display: style.display, minHeight: style.minHeight, minWidth: style.minWidth };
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
  // Independently verify the 24 CSS px minimum for these non-inline controls.
  // Keep the complete axe scan authoritative, including spacing and other targets.
  const undersized = layout.targets.filter(target => target.width < 24 || target.height < 24);
  expect(undersized, JSON.stringify(undersized)).toEqual([]);
  expect(evidence.violations, JSON.stringify({ violations: evidence.violations, layout })).toEqual([]);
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
