# GiantPay API

Fastify/PostgreSQL backend foundation for the GiantPay frontend. It is a
sandbox system, not a licensed payment gateway.

```powershell
Copy-Item server/.env.example server/.env
docker compose -f server/docker-compose.yml up -d postgres
pnpm --filter giantpay-api db:migrate
pnpm --filter giantpay-api db:seed
pnpm --filter giantpay-api dev
```

Run these commands from the repository root after `pnpm install`. The
frontend must use `VITE_USE_MOCK_API=false` and `VITE_API_URL=http://localhost:4000`
to send requests to this API. Registration email delivery is disabled unless
approved SMTP settings are configured; see
[`docs/registration-otp-email-delivery.md`](docs/registration-otp-email-delivery.md).

Real-money execution, reconciliation, settlement, MFA and regulatory reporting
remain production stop conditions.

Security, Redis, trusted-proxy, CSRF, cookie, and browser integration requirements are
documented in [docs/security-hardening.md](docs/security-hardening.md). Production uses
Redis as the distributed rate-limit authority and will not fall back to process memory.

Sandbox reconciliation, ledger-integrity checks, exception review, compensating
adjustments, and maker-checker settlement exports are documented in
[docs/reconciliation-settlement.md](docs/reconciliation-settlement.md). Exports never
execute or represent an external payout.

Tenant-isolated merchant summaries, immutable operational CSV exports, and redacted
audit evidence are documented in [docs/reporting-operations.md](docs/reporting-operations.md).
They are sandbox operational records, not bank, provider, tax, or regulatory statements.

Merchant teams, database-backed roles, invitations, authenticator-app MFA, recovery,
and session controls are documented in [docs/team-access-security.md](docs/team-access-security.md).

Production-readiness foundations, operational controls, private metrics,
incident procedures, recovery runbooks, and the Phase 10 acceptance matrix are
documented in [docs/production-readiness.md](docs/production-readiness.md) and
[docs/production-readiness-test-matrix.md](docs/production-readiness-test-matrix.md).
Operational outage, backlog, worker, emergency-control, credential-compromise,
disaster-recovery, observability, and hosting procedures are in
[docs/operations-recovery-runbook.md](docs/operations-recovery-runbook.md).

## Toolchain and verification

Use Node 22.19.0 and pnpm 10.17.1. The supported Node range is 22.12+ on 22.x, 24.x, or 26+; the updated test tooling no longer supports Node 20. The root
`pnpm-lock.yaml` is authoritative for both frontend and server; install from the
repository root with `pnpm install --frozen-lockfile`. Docker Desktop with WSL 2
or another working virtualization backend is required on Windows.

Start the disposable database from `server/`:

```powershell
docker compose -f docker-compose.test.yml up -d --wait
$env:TEST_DATABASE_URL='postgresql://giantpay_test:giantpay_test_password@127.0.0.1:55432/giantpay_test'
$env:DATABASE_URL=$env:TEST_DATABASE_URL
pnpm run db:verify-migrations
pnpm run test:ci
pnpm run openapi:validate
pnpm run typecheck
pnpm run build
node scripts/check-dist.mjs
docker compose -f docker-compose.test.yml down -v
```

The test guard refuses malformed URLs, databases not ending in `_test`, known
development/production names, and remote hosts unless
`ALLOW_REMOTE_TEST_DATABASE=true` is explicitly set. It never prints passwords.
CI performs the same migration, test, OpenAPI, build, compiled-test and secret
checks using isolated test-only credentials.

If Docker health checks fail on Windows, confirm Docker Desktop is running,
WSL 2 virtualization is enabled, and port 55432 is free. Do not substitute the
development database. `pnpm audit --prod` is reviewed without force upgrades;
non-breaking remediations are preferred and breaking upgrades are separately
planned and tested.

As of 2026-09-12, `pnpm audit --prod` reports no production dependency
advisories. The full audit reports two entries for the same moderate Vitest
development-server file-read issue (`vitest` and its `@vitest/mocker`
dependency). The fix requires moving from Vitest 3 to at least 4.1.11, a major
upgrade, so it is deferred for an isolated compatibility change. CI never
starts or exposes the Vitest development server.

## Payment provider boundary

`src/providers/types.ts` defines the provider-neutral interface. The default
provider is the deterministic local sandbox simulator. Hosted sandbox
deployments can opt into OneKhusa sandbox collections with
`deploy/compose.onekhusa-sandbox.yml`; the standard deployment remains on the
simulator. OneKhusa production collections are disabled, and real payouts stay
disabled. Checkout records a payment attempt, but only a verified provider
webhook may advance its backend-confirmed status. See
[`docs/sandbox-deployment-release.md`](docs/sandbox-deployment-release.md).

## Sandbox webhook

See `docs/sandbox-webhooks.md`. Set `SANDBOX_WEBHOOK_SECRET` to a development
secret of at least 32 characters and keep the default five-minute replay
window unless a test specifically requires otherwise.

For database integration tests, set `TEST_DATABASE_URL` to a non-production
PostgreSQL database. The suite creates and drops an isolated schema.

## Ledger and outbox

Verified `SUCCEEDED` webhooks atomically create an immutable, balanced journal
entry and a deduplicated outbox event. Amounts remain integer minor units.
Merchant ledger reads require `ledger:read` and never expose platform-owned
accounts. See `docs/database.md` and `docs/operations.md`.

The internal outbox publisher is deliberately not an external broker. Enable
it locally with `OUTBOX_WORKER_ENABLED=true`; production must supply an
approved publisher implementation before enabling delivery.

## Sandbox developer platform

Merchant owners with `developer.apiKeys:manage` can create, list, inspect and
revoke sandbox keys under `/v1/developer/api-keys`. Creation is the only
response containing the complete `gp_test_...` bearer credential. The database
contains a keyed HMAC verifier and masked fingerprint, never the credential.
Send it as `Authorization: Bearer gp_test_...`; its explicit scopes are checked
by the same route permission guards without inheriting browser-session access.

Outbound endpoints and delivery history are under `/v1/developer/webhooks`.
See [docs/merchant-webhook-verification.md](docs/merchant-webhook-verification.md).
This remains a sandbox foundation: it does not execute real payments or refunds
and is not production ready.

## Merchant onboarding and compliance

Phase 6 replaces the legacy mutable onboarding JSON workflow with normalized,
tenant-scoped applications, encrypted sensitive fields, metadata-only evidence,
immutable submissions, and platform-admin review. All decisions remain internal
sandbox decisions and enable no payments, payouts, provider access, or regulatory
submission. See [docs/merchant-onboarding-compliance.md](docs/merchant-onboarding-compliance.md).

## Platform administration and support

Phase 7 provides database-backed platform permissions, tenant-scoped merchant
support cases, separate public replies and internal notes, append-only histories,
redacted administrative read models, transactional audit/outbox evidence, and
Redis-backed protection. It remains sandbox-only and performs no payout or
external support delivery. See [docs/platform-administration-support.md](docs/platform-administration-support.md).

## Disputes and chargebacks

Phase 8 adds tenant-isolated sandbox disputes, metadata-only evidence, private
investigation notes, independently reviewed decisions, durable idempotency,
append-only history, and pending-only financial-effect instructions. It performs
no provider communication, real chargeback, payout, or fund movement. See
[docs/disputes-chargebacks.md](docs/disputes-chargebacks.md).
[The Phase 8 test matrix](docs/disputes-test-matrix.md) maps all 80 acceptance scenarios.

## Notifications and operational communications

Phase 9 adds user-isolated in-app notifications, policy-aware preferences,
versioned templates, durable event deduplication, and lease-based delivery jobs.
Email and SMS providers remain disabled and can never report delivery success.
See [docs/notifications-communications.md](docs/notifications-communications.md) and
[the Phase 9 test matrix](docs/notifications-test-matrix.md).
