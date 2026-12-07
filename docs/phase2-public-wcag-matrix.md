# Phase 2 — complementary public WCAG browser matrix

This candidate adds a separate, fail-on-violation audit. The existing mandatory Browser E2E configuration and workflow remain unchanged. This is not a replacement or a full accessibility certification.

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

Before enabling this step, review the resolved audit dependency tree, audit it for vulnerabilities, and confirm sufficient runner time. Extend the workflow artifact paths to include `playwright-public-audit-report/` (the audit's test-results are already under test-results/). Maintain existing artifact retention and permissions. No workflow or lockfile changes are included in this candidate. The opt-in dependencies must be installed before running it; the ordinary CI does not prove this new audit passed.

## Coverage and evidence

- Seven anonymous marketing routes, plus cookie consent, expanded FAQ and open mobile navigation.
- Chromium desktop/mobile, Firefox desktop, WebKit desktop/mobile emulation. Planned: 47 applicable scans and three desktop-only exclusions of the mobile-menu state.
- WCAG 2.0, 2.1 and 2.2 A/AA tags, no disabled rules, no excluded DOM selectors. Missing engine, browser, applicable rules, or navigation failure is a test failure.
- Each scan records rule IDs, impacts, counts and DOM targets for violations and incomplete results, together with engine version and browser. No contact submission, account login, production visitor data or emergency profile. No video, trace or screenshot capture in this separate configuration.
- Incomplete checks require human review; empty violations alone do not establish WCAG 2.2 AA conformance. Desktop/mobile emulation is not physical-device testing or a screen-reader test.

Remaining: execute against the integrated candidate (including contrast PR #175), remediate findings, verify screen readers, keyboard order/obstruction, 200%/400% zoom, dynamic states and real-device behavior. Field CWV and legal/commercial release gates are separate. Do not report this audit as successful before collecting actual run evidence.
