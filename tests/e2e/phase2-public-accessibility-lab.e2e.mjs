import { test, expect } from "@playwright/test";

async function dismissConsent(page) {
  const consent = page.getByRole("region", { name: /Consentimiento de cookies/i });
  if (await consent.isVisible().catch(() => false)) {
    await consent.getByRole("button", { name: /Solo necesarias/i }).click();
    await expect(consent).toBeHidden();
  }
}

test("public pages provide a keyboard-focusable content landmark and a single visible heading", async ({ page }) => {
  test.setTimeout(180_000);
  for (const path of ["/", "/comprar", "/como-funciona", "/para-quien-es", "/faq", "/contacto", "/proyecto"]) {
    const response = await page.goto(path);
    expect(response?.ok(), path).toBe(true);
    await dismissConsent(page);
    await expect(page.locator("html")).toHaveAttribute("lang", "es");
    const main = page.locator("#main-content");
    await expect(main).toHaveCount(1);
    await expect(main).toBeVisible();
    await expect(main).toHaveAttribute("tabindex", "-1");
    await expect(main.getByRole("heading", { level: 1 })).toHaveCount(1);
    const skip = page.getByRole("link", { name: "Ir al contenido principal", exact: true });
    await skip.focus();
    await expect(skip).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(main).toBeFocused();
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
  }
  await page.goto("/faq");
  await dismissConsent(page);
  const question = page.locator("#main-content details summary").first();
  await question.focus();
  await page.keyboard.press("Enter");
  await expect(question.locator("..")).toHaveAttribute("open", "");
  await page.keyboard.press("Space");
  await expect(question.locator("..")).not.toHaveAttribute("open", "");
});

test("capture synthetic public-page browser timing evidence without collecting visitor data", async ({ page }, testInfo) => {
  await page.addInitScript(() => {
    const sample = { lcpMs: null, observedUnexpectedShiftSum: null, observers: [] };
    for (const type of ["largest-contentful-paint", "layout-shift"]) {
      if (!PerformanceObserver.supportedEntryTypes.includes(type)) continue;
      if (type === "layout-shift") sample.observedUnexpectedShiftSum = 0;
      const update = entries => {
        for (const entry of entries) {
          if (type === "largest-contentful-paint") sample.lcpMs = entry.startTime;
          else if (!entry.hadRecentInput) sample.observedUnexpectedShiftSum += entry.value;
        }
      };
      const observer = new PerformanceObserver(list => update(list.getEntries()));
      observer.observe({ type, buffered: true });
      sample.observers.push({ observer, update });
    }
    window.__phase2Lab = sample;
  });
  const response = await page.goto("/", { waitUntil: "load" });
  expect(response?.ok()).toBe(true);
  await expect(page.locator("#main-content h1")).toBeVisible();
  const result = await page.evaluate(async () => {
    await document.fonts.ready;
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    const state = window.__phase2Lab;
    for (const { observer, update } of state.observers) {
      update(observer.takeRecords());
      observer.disconnect();
    }
    const nav = performance.getEntriesByType("navigation")[0];
    const resources = performance.getEntriesByType("resource");
    const sameOrigin = resources.filter(entry => new URL(entry.name).origin === location.origin);
    return {
      environment: "isolated CI Next.js development server; synthetic, not field CWV",
      viewport: { width: innerWidth, height: innerHeight },
      navigation: { ttfbMs: nav.responseStart, domContentLoadedMs: nav.domContentLoadedEventEnd, loadMs: nav.loadEventEnd, transferBytes: nav.transferSize },
      lcpObservedMs: state.lcpMs,
      unexpectedLayoutShiftSumObserved: state.observedUnexpectedShiftSum,
      sameOriginResourceCount: sameOrigin.length,
      sameOriginResourceTransferBytes: sameOrigin.reduce((total, entry) => total + entry.transferSize, 0),
      observationEndMs: performance.now(),
    };
  });
  expect(Number.isFinite(result.navigation.ttfbMs)).toBe(true);
  expect(result.navigation.ttfbMs).toBeGreaterThanOrEqual(0);
  expect(result.navigation.loadMs).toBeGreaterThan(0);
  expect(result.sameOriginResourceCount).toBeGreaterThan(0);
  // No timing threshold on a variable, cold-compiling dev server.
  // This is not INP or a finalized CWV session-window CLS value.
  await testInfo.attach("public-lab-timing.json", { body: JSON.stringify(result, null, 2), contentType: "application/json" });
  console.log("PHASE2_PUBLIC_LAB " + JSON.stringify(result));
});
