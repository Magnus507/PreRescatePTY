import { defineConfig, devices } from "@playwright/test";
import base from "./playwright.config.mjs";

// Complementary audit, never replaces the default Browser E2E gate.
// Separate loopback HTTPS Next server; production CSP remains enforced.
const origin = "https://127.0.0.1:3000";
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
    baseURL: origin,
    // Only this disposable audit context accepts the locally generated certificate.
    ignoreHTTPSErrors: true,
    trace: "off",
    screenshot: "off",
    video: "off",
  },
  webServer: {
    ...base.webServer,
    command: "set -eu; umask 077; certdir=$(mktemp -d); trap 'rm -rf \"$certdir\"' EXIT; openssl req -x509 -newkey rsa:2048 -sha256 -nodes -days 1 -subj /CN=127.0.0.1 -addext subjectAltName=IP:127.0.0.1 -keyout \"$certdir/key.pem\" -out \"$certdir/cert.pem\"; npm run dev -- --hostname 127.0.0.1 --port 3000 --experimental-https --experimental-https-key \"$certdir/key.pem\" --experimental-https-cert \"$certdir/cert.pem\"",
    url: origin + "/login",
    ignoreHTTPSErrors: true,
    reuseExistingServer: false,
    env: {
      NEXTAUTH_URL: origin,
      NEXT_PUBLIC_SITE_URL: origin,
      NEXT_PUBLIC_APP_URL: origin,
    },
  },
  projects: [
    { name: "audit-chromium-desktop", use: { ...devices["Desktop Chrome"] } },
    { name: "audit-chromium-mobile", use: { ...devices["Pixel 5"] } },
    { name: "audit-firefox-desktop", use: { ...devices["Desktop Firefox"] } },
    { name: "audit-webkit-desktop", use: { ...devices["Desktop Safari"] } },
    { name: "audit-webkit-mobile", use: { ...devices["iPhone 13"] } },
  ],
});
