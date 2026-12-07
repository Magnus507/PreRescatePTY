import { defineConfig, devices } from "@playwright/test";
import base from "./playwright.config.mjs";

// Complementary audit, never replaces the default Browser E2E gate.
// Same isolated local Next server; no production URL or emergency warm-up.
export default defineConfig({
  ...base,
  testDir: "./tests/public-audit",
  testMatch: "**/*.audit.mjs",
  globalSetup: undefined,
  retries: 0,
  timeout: 90_000,
  reporter: [
    ["list"],
    ["html", { outputFolder: "playwright-public-audit-report", open: "never" }],
  ],
  outputDir: "test-results/public-audit",
  use: {
    ...base.use,
    baseURL: "http://127.0.0.1:3000",
    trace: "off",
    screenshot: "off",
    video: "off",
  },
  projects: [
    { name: "audit-chromium-desktop", use: { ...devices["Desktop Chrome"] } },
    { name: "audit-chromium-mobile", use: { ...devices["Pixel 5"] } },
    { name: "audit-firefox-desktop", use: { ...devices["Desktop Firefox"] } },
    { name: "audit-webkit-desktop", use: { ...devices["Desktop Safari"] } },
    { name: "audit-webkit-mobile", use: { ...devices["iPhone 13"] } },
  ],
});
