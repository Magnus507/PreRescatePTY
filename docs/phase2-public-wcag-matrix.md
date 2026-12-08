# Phase 2 — complementary public WCAG browser matrix

This candidate adds a separate, fail-on-violation audit. The existing mandatory Browser E2E test configuration and assertions remain unchanged; the owner added the separate audit step to the existing workflow. This is not a replacement or a full accessibility certification.

## Execution in the existing isolated Browser E2E job

After the application's npm ci, install the pinned runner and audit adapter together. Use the existing disposable PostgreSQL service, migration prerequisites, seed and test-only environment. Do not use production database credentials or a production base URL.

```sh
npm install --no-save --package-lock=false @playwright/test@1.65.2 @axe-core/playwright@4.14.1
npx playwright install --with-deps chromium firefox webkit
```

Preserve the existing `npx playwright test` step without any changes to its assertions, then add a separate step:

```sh
npx playwright test --config=playwright.public-audit.config.mjs
```

Before enabling this step, review the resolved audit dependency tree, audit it for vulnerabilities, and confirm sufficient runner time. Extend the workflow artifact paths to include `playwright-public-audit-report/` (the audit's test-results are already under test-results/). Maintain existing artifact retention and permissions. The owner authorized and applied the workflow changes in c4fe785. The workflow installs the pinned tools and audits an isolated dependency lock before running both suites. The application lockfile remains unchanged. Ordinary CI alone does not prove that this new audit passed.

## Coverage and evidence

- Seven anonymous marketing routes, plus cookie consent, expanded FAQ and open mobile navigation.
- Chromium desktop/mobile, Firefox desktop, WebKit desktop/mobile emulation. Planned: 47 applicable scans and three desktop-only exclusions of the mobile-menu state.
- WCAG 2.0, 2.1 and 2.2 A/AA tags, no disabled rules, no excluded DOM selectors. Missing engine, browser, applicable rules, or navigation failure is a test failure.
- Each scan records rule IDs, impacts, counts and DOM targets for violations and incomplete results, together with engine version and browser. No contact submission, account login, production visitor data or emergency profile. No video, trace or screenshot capture in this separate configuration.
- Incomplete checks require human review; empty violations alone do not establish WCAG 2.2 AA conformance. Desktop/mobile emulation is not physical-device testing or a screen-reader test.

First audit (run 47940560151): 25 passed, 22 failed, 3 expected skips. Seventeen WebKit target-size test failures and five missing-consent test failures. Explicit target dimensions and a public necessary-only cookie notice have been added. Optional analytics remains disabled; no provider or new telemetry is mounted. The cookie policy text describes this actual implementation, not legal approval.

Second audit (run 47951034018): 27 passed, 20 failed, 3 expected skips. All Chromium scenarios passed. Firefox contact crashed during axe analysis; WebKit stopped before axe because the consent region was not found. The notice now has an explicit region role, server-visible initial state and a hydration readiness indicator. The tests require readiness and record only non-sensitive error classes and DOM state on failure. WebKit target-size remediation is not yet verified.

Third audit (run 47954216683): 28 passed, 19 failed, 3 expected skips. Chromium and Firefox passed all applicable scenarios; WebKit rendered server HTML but never hydrated the cookie notice (ready=false). A plausible cause is the WebKit loopback HTTP behavior with upgrade-insecure-requests (WebKit bug 250776). The separate audit now starts Next on loopback HTTPS using an ephemeral one-day certificate, retains the CSP directive, and accepts the local certificate in the audit browser and readiness probe only. The original HTTP E2E suite is unchanged. No production CSP or deployment change. OpenSSL must be available on the test runner. The next execution must validate this hypothesis, not assume it.

Fourth audit (run 47957211062): 44 passed, 3 failed, 3 expected skips. Both WebKit projects and Firefox passed all applicable scans over HTTPS. Remaining target-size failures occurred on Chromium desktop home and purchase, and Chromium mobile purchase. Shared controls pass on other routes. The next audit checks settled real layout/scroll position, independently measures visible navigation/footer/FAQ targets against 24 CSS px, and preserves the full axe scan without exclusions. The cause of the remaining Chromium findings is not yet proven; this is a testable hypothesis, not a waiver.

Fifth audit (run 47959121127): 44 passed, 3 failed, 3 expected skips. Independent geometry assertions confirmed default inline link styling (17px height, zero CSS minimums) in the same three Chromium scenarios. The development server delivered unstyled controls; the precise CSS delivery failure remains unknown. The audit now removes the disposable .next output, builds the candidate with the existing build gates, and serves the compiled Next application using a loopback-only HTTPS test server and ephemeral certificate. It verifies stylesheet presence and responsive navigation style before the full axe scan. Original E2E, production CSP, application logic and database schema remain unchanged. Build time is bounded by the existing workflow and a 10-minute server readiness timeout.

Sixth audit (run 47963023412): 42 passed, 5 failed, 3 expected skips. The production build resolved all previous Chromium target-size failures. Only /proyecto failed in every configuration: main content remained hidden. The route was static by default while middleware selected request nonce CSP, a likely incompatibility with Next static bootstrap. The page now explicitly uses dynamic rendering, is listed as nonce-required, and has regression assertions for matching Next script nonces and strict policy. No policy directive has been relaxed. The next run must confirm visible content, hydration and full axe coverage. No production certification is claimed.

Remaining: execute against the integrated candidate (including contrast PR #175), remediate remaining findings, verify screen readers, keyboard order/obstruction, 200%/400% zoom, dynamic states and real-device behavior. Field CWV and legal/commercial release gates are separate. Do not report this audit as successful before collecting actual run evidence.
