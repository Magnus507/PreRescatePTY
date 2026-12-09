# Corporate payment proof candidate — launch blocker
The existing enterprise forms called a generic upload endpoint that rejects payment-proofs. The candidate introduces a private signed staging path bound to current owner and organization, verifies the stored bytes before either order creation path, and serializes claims on the canonical path in PostgreSQL. No new production schema or ACL change is included.

## Mandatory before merge
- Real browser E2E for both corporate purchase paths in an isolated environment; exercise valid upload, foreign owner/org, invalid and missing bytes, expired URL and concurrent submission.
- Staging lifecycle: implement a durable reconciliation/cleanup policy for unclaimed objects, distinguishing a temporary upload from an order-linked legally retained receipt. Do not delete objects by age alone without proving they are unclaimed and preventing concurrent claims.
- Determine retention/hold metadata per approved commercial/legal rules. Do not assume a statutory blanket period.
- Verify order/account deletion and restoration against staged and attached objects; confirm operations/outbox projections do not expose proof paths unnecessarily.
- Existing owner/organization workflow only. Existing personal payment-proof route is unchanged. Older browser bundles must refresh before submitting new corporate purchases.
- The advisory lock addresses simultaneous claims through these two routes, not duplicate contents under distinct paths or reuse after a reference is removed. This is not a payment authenticity check.
- Do not merge/deploy until the above blockers and CI/E2E are satisfied.
