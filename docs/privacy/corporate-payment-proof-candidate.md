# Corporate payment proof candidate — launch blocker
The existing enterprise forms called a generic upload endpoint that rejects payment-proofs. The candidate introduces a private signed staging path bound to current owner and organization, verifies the stored bytes before either order creation path, and serializes claims on the canonical path in PostgreSQL. No new production schema or ACL change is included.

## Mandatory before merge
- Real browser E2E for both corporate purchase paths in an isolated environment; exercise valid upload, foreign owner/org, invalid and missing bytes, expired URL and concurrent submission.
- Staging lifecycle implemented in candidate: register a pending cleanup row before returning a signed URL; 24h operational TTL (signed URL lasts 2h per Supabase docs), consume only unexpired/unleased staging in the order transaction; worker refuses canonical order-linked proofs; personal registration rejects corporate draft paths. Certify real Storage uploads/expiry/cleanup and erasure/restore before merge. No production retention period is set for attached evidence.
- Determine retention/hold metadata per approved commercial/legal rules. Do not assume a statutory blanket period.
- Verify order/account deletion and restoration against staged and attached objects; confirm operations/outbox projections do not expose proof paths unnecessarily.
- Existing owner/organization workflow only. Existing personal payment-proof route is unchanged. Older browser bundles must refresh before submitting new corporate purchases.
- The advisory lock and single-use staging row address simultaneous claims and reuse of the same path even after an order reference is removed. Duplicate contents under distinct paths are not a payment authenticity check.
- Do not merge/deploy until the above blockers and CI/E2E are satisfied.

## Operations projection repair
The minimal v2 outbox formerly rehydrated only Order.items, but corporate checkout persists CorporateOrderEmployeeItem rows. This candidate loads the authoritative corporate relation, preserves purchased quantities and prices, requires an exact active finished-good mapping, rejects empty/unmapped corporate orders, and excludes paymentProofUrl from the loader and projected payment reference. The mapping is live, not a historical immutable purchase snapshot; a mapping change between purchase and projection remains an explicit certification concern. Existing empty historical projections require separate read-only inventory/reconciliation, not an automatic rewrite.
