# Phase 2 — public accessibility and timing evidence

Scope: anonymous marketing pages only. No authenticated, medical, QR/NFC, activation, payment, or customer identifiers are collected by this test.

The existing browser CI runs Chromium desktop and mobile with an isolated seeded database and a Next.js development server. The additional tests check focusable main landmarks, skip-link keyboard operation, Spanish document language, visible heading count, horizontal overflow, and native FAQ keyboard interaction. Existing navigation and contact tests remain unchanged.

The lab test records navigation timing, observed LCP, observed unexpected layout-shift sum, and aggregate same-origin resource bytes/count. No resource URLs or visitor data are attached. The JSON attachment and PHASE2_PUBLIC_LAB log are evidence from a synthetic development-server run, not a production benchmark; cold compilation, network and device emulation affect measurements. The layout-shift sum is not finalized CWV CLS; no INP is claimed. Missing observations are represented as null, not zero. Timing is not a release threshold in this environment.

Remaining certification limits: production field p75 LCP/INP/CLS, production lab under controlled conditions, complete WCAG 2.2 AA review (including contrast, screen readers, zoom, cross-browser), and hosted telemetry privacy/retention review. Do not infer those from a successful CI run. Keep production visitor instrumentation disabled unless its data-minimization and route restrictions are verified.

## Compiled production lab — complementary candidate

The production audit configuration now also measures seven marketing routes in Chromium desktop/mobile using a fresh browser context per route. It uses the existing isolated compiled Next HTTPS server, not production traffic. A fixed 2.5-second observation after load, hydration and fonts records observed LCP, session-window layout shift (not finalized lifecycle CLS), navigation TTFB/load and same-origin aggregate transfer bytes. No artificial network/CPU throttling, no actual visitor telemetry, no INP claim. Missing required Chromium observations fail the evidence check; timing values themselves are not release thresholds. Other engines explicitly skip timing cases; existing 47 WCAG scans remain mandatory and unchanged. Report lab results separately from WCAG counts. Production hosting/CDN and real p75 remain unmeasured. New tests are pending certification.
