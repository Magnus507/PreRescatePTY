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
    command: "set -eu; umask 077; certdir=$(mktemp -d); trap 'rm -rf \"$certdir\"' EXIT; openssl req -x509 -newkey rsa:2048 -sha256 -nodes -days 1 -subj /CN=127.0.0.1 -addext subjectAltName=IP:127.0.0.1 -keyout \"$certdir/key.pem\" -out \"$certdir/cert.pem\"; node -e 'const u=new URL(process.env.DATABASE_URL); if (![\"localhost\",\"127.0.0.1\"].includes(u.hostname)||u.pathname!==\"/prerescate_e2e\") process.exit(1)'; rm -rf .next; npm run build; NODE_ENV=production node tests/public-audit/serve-production.mjs \"$certdir/key.pem\" \"$certdir/cert.pem\"",
    timeout: 600_000,
    url: origin + "/login",
    ignoreHTTPSErrors: true,
    reuseExistingServer: false,
    env: {
      NEXTAUTH_URL: origin,
      CRON_SECRET: "ci-only-cron-secret-placeholder",
      UPSTASH_REDIS_REST_URL: "https://ci-rate-limit.upstash.io",
      UPSTASH_REDIS_REST_TOKEN: "ci-only-upstash-token",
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
