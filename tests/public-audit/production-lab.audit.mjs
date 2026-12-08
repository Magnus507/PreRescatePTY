import { test, expect } from "@playwright/test";

// Synthetic, anonymous, loopback-only. Not field Core Web Vitals.
const routes = ["/", "/comprar", "/como-funciona", "/para-quien-es", "/faq", "/contacto", "/proyecto"];

for (const path of routes) {
  test("compiled production lab " + path, async ({ page }, info) => {
    // Chromium exposes LCP and layout-shift performance entries consistently.
    test.skip(!info.project.name.startsWith("audit-chromium"), "Chromium-only timing protocol; cross-browser WCAG unchanged");
    await page.addInitScript(() => {
      const observed = { lcp: null, shifts: [], supported: PerformanceObserver.supportedEntryTypes ?? [] };
      window.__productionLab = observed;
      if (observed.supported.includes("largest-contentful-paint")) {
        new PerformanceObserver(list => {
          for (const e of list.getEntries()) observed.lcp = e.startTime;
        }).observe({ type: "largest-contentful-paint", buffered: true });
      }
      if (observed.supported.includes("layout-shift")) {
        new PerformanceObserver(list => {
          for (const e of list.getEntries()) if (!e.hadRecentInput) observed.shifts.push({ t: e.startTime, v: e.value });
        }).observe({ type: "layout-shift", buffered: true });
      }
    });
    const response = await page.goto(path, { waitUntil: "load" });
    expect(response?.ok()).toBe(true);
    expect(new URL(page.url()).origin).toBe("https://127.0.0.1:3000");
    await expect(page.locator("#main-content")).toBeVisible();
    await expect(page.locator("[data-cookie-notice-ready]")).toHaveAttribute("data-cookie-notice-ready", "true");
    await page.evaluate(() => document.fonts.ready.then(() => undefined));
    // Fixed observation window, not a performance assertion or a field sample.
    await page.waitForTimeout(2500);
    const metrics = await page.evaluate(() => {
      const { lcp, shifts, supported } = window.__productionLab;
      const nav = performance.getEntriesByType("navigation")[0];
      let max = 0, value = 0, first = -1, last = -1;
      for (const s of shifts.slice().sort((a, b) => a.t - b.t)) {
        if (first < 0 || s.t - last >= 1000 || s.t - first >= 5000) {
          first = s.t;
          value = 0;
        }
        value += s.v;
        last = s.t;
        max = Math.max(max, value);
      }
      const resources = performance.getEntriesByType("resource").filter(r => new URL(r.name).origin === location.origin);
      return {
        lcpObservedMs: lcp,
        clsObservedWindow: supported.includes("layout-shift") ? max : null,
        ttfbMs: nav ? nav.responseStart - nav.startTime : null,
        loadMs: nav ? nav.loadEventEnd : null,
        sameOriginTransferBytes: resources.reduce((total, r) => total + r.transferSize, 0),
        resourceCount: resources.length,
        observedUntilMs: performance.now(),
        viewport: { width: innerWidth, height: innerHeight },
        inpMs: null,
      };
    });
    const evidence = { protocol: "compiled-local-https-no-network-throttle", path, browser: info.project.name, ...metrics };
    await info.attach("production-lab.json", { body: JSON.stringify(evidence, null, 2), contentType: "application/json" });
    console.log("PHASE2_PRODUCTION_LAB " + JSON.stringify(evidence));
    expect(metrics.ttfbMs, "Navigation timing must exist").not.toBeNull();
    expect(metrics.resourceCount).toBeGreaterThan(0);
    expect(metrics.lcpObservedMs, "Chromium must report a real LCP candidate").not.toBeNull();
    expect(metrics.clsObservedWindow, "Chromium must expose layout-shift observation").not.toBeNull();
  });
}
