# GiantPay client-readiness audit — 2026-12-05

Reviewed checkout: `fix/password-reset-email-delivery`, HEAD `9658f1b` (2026-11-25). The outer `GiantPay-backend` directory has a broken Git worktree pointer; this audit uses the valid `.publish-giantpay` checkout. No source code or service configuration was changed and no tests were run for this documentation audit.

## Decision

This checkout has substantial merchant, developer, staff, and administrative UI and backend work. It is a sandbox implementation, not evidence of a client-ready production service. The launch blockers are provider/account acceptance and a safe production deployment, not missing admin or developer page shells. Several older frontend documents still describe stubs that the current router and pages have since replaced.

## File-by-file status

| Files | Status | Evidence and remaining work |
|---|---|---|
| `src/app/router/router.tsx`, `src/app/router/staffRouter.tsx`, `src/app/router/navigation.ts` | Implemented | Merchant and staff routes cover onboarding, money operations, reports, developer tools, team, support, merchant review, refund approvals, provider operations, audit, incidents, security, health and settings. Route presence does not establish deployed API behavior or role acceptance. |
| `src/pages/OnboardingPage.tsx`, `src/features/onboarding/GranularOnboardingForm.tsx`, `src/services/api/merchants.ts`, `server/src/onboarding/routes.ts` | Sandbox workflow implemented | Business profile, ownership, addresses, questionnaire, submission, resubmission, evidence metadata and internal review exist. Production activation remains false; screening, account verification and partner approval are external. |
| `server/src/evidence/routes.ts`, `server/src/evidence/service.ts`, `server/src/evidence/repository.ts`, `server/src/config.ts`, `docs/secure-evidence-foundation.md` | Code foundation present; deployment blocked | Upload/download require configured private object-store and malware-scanner adapters. If absent, upload fails closed with 503. The code defaults evidence mode to `secure_binary`; sandbox metadata mode is explicit and sandbox-only. Verify the adapters, encryption keys, retention policy, malware response and restore procedure in the target deployment. |
| `src/pages/MerchantApplicationsListPage.tsx`, `src/pages/MerchantApplicationDetailPage.tsx`, `src/features/admin/MerchantApplicationDetail.tsx`, `server/src/onboarding/routes.ts` | Internal approval workflow implemented | Staff can review, request information, approve or reject with controlled transitions and maker-checker. Approval is internal sandbox approval, not partner/regulatory activation. Exercise with provisioned staff accounts and real operational procedures. |
| `src/pages/LoginPage.tsx`, `src/pages/RegisterPage.tsx`, `src/pages/ForgotPasswordPage.tsx`, `src/pages/ResetPasswordPage.tsx`, `src/pages/VerifyEmailPage.tsx`, `server/src/auth/`, `server/src/notifications/` | UI and contracts present; delivery external | Email/SMS delivery is controlled by external-delivery and provider configuration and defaults off. Prove mailbox delivery, OTP/recovery expiry, bounce handling, templates, sender-domain setup and alerting in the deployment. See `server/docs/registration-otp-email-delivery.md`. |
| `src/pages/CheckoutPage.tsx`, `src/pages/PaymentStatusPage.tsx`, `server/src/providers/index.ts`, `server/src/providers/flutterwaveProvider.ts`, `server/src/providers/oneKhusaProvider.ts`, `server/src/payments/flutterwaveRoutes.ts`, `server/src/payments/oneKhusaRoutes.ts`, `server/src/config.ts` | Provider adapters present; live acceptance blocked | Sandbox is the configured baseline. Flutterwave factory rejects live keys; OneKhusa's production environment is rejected by config. OneKhusa has separate Airtel Money and TNM Mpamba connector configuration; code presence does not establish provider credentials, account permissions, callbacks, settlement or successful real-money acceptance. Bank transfer support is not evidenced as active. |
| `src/features/payment-links/CreatePaymentLinkForm.tsx`, `server/src/paymentLinks/` | Fixed-amount workflow implemented | Customer-entered amount remains explicitly planned in the UI and unsupported by the backend contract. |
| `src/pages/RefundsPage.tsx`, `src/pages/RefundDetailPage.tsx`, `src/pages/PendingRefundApprovalsPage.tsx`, `src/features/admin/PendingRefundApprovals.tsx`, `server/src/refundDecision.ts`, `server/src/providers/flutterwaveProvider.ts` | Request and internal approval implemented; provider refund incomplete | Maker-checker approval exists. Flutterwave refund execution is explicitly unimplemented; prove provider-side refund semantics and ledger/reversal behavior before launch. |
| `src/pages/SettlementsPage.tsx`, `src/pages/SettlementDetailPage.tsx`, `src/features/settlements/`, `server/src/reconciliation/routes.ts`, `server/docs/reconciliation-settlement.md` | Internal sandbox lifecycle implemented | Create, submit, independent approval, cancel and CSV export exist. Export is not a payout; `externalTransferExecuted` stays false. Bank/provider transfer and proof of settlement remain absent. |
| `src/pages/ReconciliationPage.tsx`, `src/pages/ReconciliationRunDetailPage.tsx`, `src/pages/admin/AdminReconciliationPage.tsx`, `server/src/reconciliation/` | Internal workflow implemented; live source feeds absent | Matching, exception handling, adjustments and maker-checker controls exist for internal sandbox records. Provider/bank statement acquisition and production reconciliation acceptance remain external. |
| `src/pages/ReportsPage.tsx`, `src/features/reports/`, `src/services/api/reports.ts`, `server/src/reporting/` | Merchant report/export UI and API implemented | Validate report definitions, date/currency boundaries, exported totals and authorization against real ledger records before operational use. |
| `src/pages/DeveloperApiKeysPage.tsx`, `src/pages/DeveloperWebhooksPage.tsx`, `src/pages/DeveloperWebhookDetailPage.tsx`, `src/pages/DeveloperDocumentationPage.tsx`, `src/services/api/developers.ts`, `server/src/developer/` | Merchant self-service UI and backend implemented | API-key scope is constrained; webhook delivery has security and retry code. Validate hosted endpoint delivery, secret rotation, alerting, retention and incident handling. No live merchant receiver was exercised in this audit. |
| `src/pages/TeamPage.tsx`, `src/pages/RolesPage.tsx`, `src/services/api/team.ts`, `server/src/team/` | UI and backend implemented | Permissioned team and role flows exist. Invitations depend on external delivery; verify role boundaries and invitation lifecycle with deployed identities. |
| `src/pages/SupportPage.tsx`, `src/pages/SupportDetailPage.tsx`, `src/pages/admin/AdminSupportPage.tsx`, `src/pages/admin/AdminSupportDetailPage.tsx`, `src/services/api/support.ts`, `server/src/app.ts` | Merchant and staff support screens implemented | Case workflows exist. Assign a staffed service process, escalation targets and operating hours; no real support operation is evidenced by code. |
| `src/pages/admin/PlatformResourcePages.tsx`, `src/pages/admin/AdminSupportPage.tsx`, `src/pages/AdminHomePage.tsx`, `src/app/router/staffRouter.tsx`, `server/src/platform/`, `server/src/operations/` | Broad operational portal implemented | Review merchant, payment, refund, settlement, reconciliation, provider, user, role, audit, incident, security, metrics and health pages. Hosted alert delivery, staff ownership, runbooks and access reviews still need operational acceptance. |
| `server/src/ledger/`, `server/src/payments/webhookProcessor.ts`, `server/src/payments/initiateCheckout.ts`, `server/src/reconciliation/` | Financial controls implemented in code; production evidence absent | Code includes durable payment/ledger and reconciliation controls. Validate migrations, concurrency, duplicate callbacks, reversals, fees, refunds, payout entries, provider records and bank statements against the production accounting model. Do not infer production correctness from a sandbox contract. |
| `server/src/developer/webhookWorker.ts`, `server/src/notifications/`, `server/src/config.ts` | Delivery infrastructure present; activation and operations external | Worker flags default off, retries and delivery records exist, and external email is disabled by default. Configure and test workers, queue monitoring, retries, idempotency, dead-letter handling and alert ownership. |
| `server/docs/backup-restore-runbook.md`, `server/docs/incident-response-runbook.md`, `server/docs/operations-recovery-runbook.md`, `docs/staff-portal.md` | Procedures documented; hosted drills unverified | Name owners and prove backup restoration, incident response, staff MFA recovery, credential rotation and audit monitoring in the actual environment. |
| `README.md`, `HANDOVER.md`, `docs/frontend-architecture.md`, `docs/frontend-routes.md`, `docs/frontend-api-map.md`, `server/docs/phase12-frontend-backend-contract-matrix.md`, `docs/page-route-completeness-matrix.md` | Documentation inconsistent | `HANDOVER.md` and the older frontend architecture/API maps still claim no backend contract and describe admin/team/support/developer routes as stubs. The newer page-route matrix and current source show those screens exist. The Phase 12 contract matrix also says some team/support/admin UI is unavailable, although current pages/router provide it. Reconcile these docs against the current branch before using them as a launch checklist. |

## Deployed-server checks still required

1. Verify the intended deployed build, database migrations, TLS, CORS/CSRF origins, secure cookies, Redis, secrets and separate merchant/staff origins.
2. Exercise onboarding upload with configured private storage and malware scanning, then verify rejection, download authorization, audit events, retention and recovery.
3. Use approved provider sandbox accounts to exercise Airtel Money/TNM Mpamba and any bank rail through initiation, webhook verification, duplicate/replay, timeout, reversal and reconciliation. Keep live keys and real payments disabled until specifically authorized and accepted.
4. Verify refund requests, approval, provider execution, failure/retry, ledger effects and customer communication. Verify that settlement export is clearly distinct from actual payout; test payout only after an authorized bank/provider integration exists.
5. Compare provider and bank statements to ledger/reconciliation output, including fees, partial refunds, reversals, duplicates, unknown outcomes and period boundaries.
6. Verify email/SMS, merchant invitation, password recovery, MFA, webhook retry and merchant endpoint visibility using approved test accounts.
7. Complete security review, role/access review, backup restore, incident exercise, monitoring/alert ownership, load and end-to-end acceptance on the deployed server.

## Readiness summary

| Area | Assessment |
|---|---|
| Merchant, developer, team, support and staff/admin interfaces | Substantially implemented in this checkout; deployed acceptance remains outstanding. |
| Onboarding binary evidence | Service foundation present; usable only when private storage and scanner adapters are configured and accepted. |
| TNM Mpamba/Airtel Money | OneKhusa adapter and separate connectors exist; account/provider acceptance is not established, and production config is blocked. |
| Banks and payouts | No enabled bank payout path is evidenced; settlement CSV export is internal only. |
| Refunds | Internal request/approval exists; provider execution remains incomplete. |
| Ledger and reconciliation | Internal sandbox mechanisms exist; live provider/bank inputs and accounting acceptance remain outstanding. |
| Email/SMS, webhooks, monitoring, recovery | Infrastructure and procedures exist in part; deployment configuration, owners and drills remain outstanding. |

## Additional capabilities from the expanded product vision

Status labels: **Implemented** means code and routes are present; it does not mean production service acceptance. **Partial** means a limited workflow exists. **Planned/absent** means no corresponding production capability was found in this checkout.

| Capability | Current status | Relevant files and evidence | Remaining work |
|---|---|---|---|
| Recurring billing and subscriptions | Planned/absent | No subscription, billing-cycle, mandate or renewal service/routes were found in `src/` or `server/src/`. | Design authorization/consent, schedule, retries/dunning, cancellation, proration, idempotency and ledger model; verify provider support. |
| E-commerce plugins | Planned/absent | No WooCommerce, Shopify or WHMCS plugin packages were found. `src/pages/developers/` provides API documentation, not packaged plugins. | Build and publish separately versioned plugins with sandbox setup, webhook verification and support lifecycle. |
| Merchant QR | Implemented in sandbox | `src/pages/ScanToPayPage.tsx`, `src/features/scan-to-pay/`, `server/src/payments/scanToPayRoutes.ts`; supports fixed and bounded customer-entered amounts, expiry/usage bounds and checkout. | Provider acceptance, physical device and merchant operational acceptance. This is QR checkout, not card-terminal POS. |
| Split payments / marketplace routing | Planned/absent | No allocation, seller balance or split-settlement workflow found. | Define submerchant onboarding, allocation, fees, reversals, reserves, disputes and settlement accounting. |
| Multi-currency | Partial | Reporting accepts `MWK` and `USD` in `server/src/reporting/reporting.ts`; ledger stores currency-specific accounts in `server/docs/database.md`, but conversion is explicitly unsupported. Provider adapters and deployment configuration impose further limits. | Establish legal/provider coverage, per-currency settlement accounts, FX policy, rounding and reconciliation before offering regional currencies. |
| Customer receipts and payment lookup | Partial | `src/pages/PaymentStatusPage.tsx` and checkout result views provide reference-based status lookup. | Receipt download/share, stable customer-facing transaction history and customer identity/profile features were not found. Confirm safe reference lookup and PII/privacy requirements. |
| Customer complaints and disputes | Partial | `server/src/disputes/routes.ts`, `server/docs/disputes-chargebacks.md`, merchant support pages and staff support pages provide sandbox case workflows. Dispute evidence is metadata-only and no provider/network chargeback integration or financial posting is enabled. | Connect verified provider events, secure evidence storage, deadlines/notifications and approved accounting effects; operationalize complaint handling. |
| Mobile-first/low-data and USSD | Partial / external | Responsive web checkout and QR checkout exist. No USSD session, menu, callback or low-data provider service was found. | Measure on target devices/networks; implement USSD only through an approved operator/provider integration. |
| Fraud/risk scoring, velocity, device/IP risk, watchlists | Planned/absent as a risk product | Authentication, endpoint rate limits, idempotency, replay controls and operational pause controls exist, but no transaction risk scoring/watchlist/merchant-customer velocity engine was found. | Define risk signals, explainable decisions, review queue, false-positive handling, privacy retention and account freeze procedure. |
| Invoicing and reminders | Planned/absent | Payment-link customer reference can hold an invoice number, but no invoice entity, invoice PDF/email, due state or reminder scheduler was found. | Build invoice lifecycle and reminder consent/delivery, and connect outstanding invoices to safe payment links. |
| Bulk payments, payroll and scheduled payouts | Planned/absent | `REAL_PAYOUTS_ENABLED` is fixed to false in `server/src/config.ts`; settlement export does not execute transfers. | Requires approved bank/provider disbursement product, beneficiary controls, approval policies, screening, limits and execution/recovery ledger flows. |
| Customer management and branch/multi-business accounts | Planned/absent | No standalone customer CRM, branch hierarchy or multi-business organization model was found. Team/roles operate within existing merchant boundaries. | Model organization/branch tenancy and consolidated permissions, audit and reporting without weakening merchant isolation. |
| Export formats and analytics | Partial | `src/features/reports/ReportsView.tsx` and `server/src/reporting/` support bounded CSV reports and operational summary analytics. | Excel/PDF formats, scheduled delivery and any broader financial analytics require product and data-quality decisions. |
| Sandbox and API compatibility | Partial | `src/pages/developers/SandboxPage.tsx`, `src/pages/developers/ApiDocumentationPage.tsx`, OpenAPI and sandbox API flows exist. The developer page is informational; no separate tenant-isolated sandbox service is evidenced here. | Establish isolated test/live environments, versioning/deprecation policy, contract checks and migration guidance. |
| SDKs and Postman collection | Planned/absent as deliverables | `src/pages/developers/SdksPage.tsx` is a public-feature page; no published SDK packages or Postman collection were found. | Publish maintained SDKs/collection with generated types, examples, compatibility policy and release process. |
| Webhook replay and usage analytics | Partial | `server/src/developer/` includes webhook delivery, retry and attempt records; merchant webhook pages are present. | A merchant-triggered replay workflow and API usage/rate-limit analytics screens were not identified. Add guarded replay windows, duplicate semantics and audit trails if required. |
| IP allowlisting | Planned/absent as merchant control | Network and request security controls exist, but no per-merchant API key IP allowlist configuration was found. | Add only with trusted proxy/network semantics, safe lockout recovery, audit and clear scope (API keys vs dashboard sessions). |
| Provider management and failover | Partial / absent | `src/pages/admin/` exposes provider operational status/configuration views; `server/src/providers/index.ts` selects one configured provider. No automatic cross-provider failover/router was found. | Provider dashboard does not itself activate integrations. Failover needs eligibility/routing policy, health thresholds and a design that never retries uncertain payments through another provider. |
| Configurable fees and commissions | Partial | Checkout/provider code calculates fees and reports platform fee totals; `server/src/reporting/` exports fee data. No merchant/provider/channel/transaction-type fee and commission administration workflow was found. | Add versioned fee schedules, effective dates, merchant disclosure, maker-checker and accounting tests. |
| Ledger exports and accounting integration | Partial | `server/src/ledger/ledgerService.ts`, reconciliation and reports provide internal ledger data/CSV exports. No external accounting connector was found. | Validate chart of accounts and posting semantics with finance; add approved export mappings or connectors and period close controls. |
| Status and incident management | Implemented foundation | `src/pages/StatusPage.tsx`, admin health/incidents pages and `server/src/operations/` provide status/incident records and health metrics. | Connect hosted monitoring, alert delivery, service-component status, on-call ownership and public incident communications. |
| Backups and disaster recovery | Documented / hosted proof outstanding | `server/docs/backup-restore-runbook.md` and operational runbooks exist. | Configure protected backup storage and retention, assign an owner, and demonstrate restore and recovery objectives in the target environment. |
| Regulatory reporting | Planned/absent as a jurisdiction-ready product | Compliance onboarding and operational reports exist, but they are not regulator-approved reporting or external AML/KYC verification. | Establish applicable Malawi requirements with qualified legal/compliance owners, reporting definitions, evidence retention and regulator/provider acceptance. |

### Product sequencing suggested by the evidence

Prioritize merchant collection reliability and deployment acceptance first; then customer receipts/support and invoicing; then developer distribution (SDKs/plugins); then subscriptions, marketplaces and disbursements after provider and accounting approval. Treat fraud scoring, multi-currency and regulatory reporting as governance-led capabilities with explicit policy and evidence, not just additional UI.

## Deployed surface: read-only probe on 2026-12-05

Public HTTPS GET requests only; no login, payment, refund, webhook, email, or other mutation was attempted.

| Probe | Observed result | What it establishes / does not establish |
|---|---|---|
| `https://giantpay.mw/` | HTTP 200, HTML | Public frontend host responds. It does not prove that browser assets load or that user workflows reach the backend. |
| `https://giantpay.mw/login` and `/checkout/test-reference` | HTTP 200, same-sized HTML response | SPA/static fallback serves these paths. The test reference was not looked up against a customer transaction; HTTP 200 is not evidence of a valid checkout. |
| `https://api.giantpay.mw/v1/health` | HTTP 200, `{"status":"ok"}` | API health route responds. |
| `https://api.giantpay.mw/v1/health/live` and `/health/live` | HTTP 200, `{"status":"alive"}` | Process liveness route responds. |
| `https://api.giantpay.mw/v1/health/ready` and `/health/ready` | HTTP 200, `{"status":"ready"}` | Application readiness probe reports ready. This does not show which dependencies were checked or verify database contents, payment processing or ledger correctness. |
| API root `/`, `/health` | HTTP 404 | No root or unversioned health route at these exact paths; versioned health routes work. |
| `/v1/openapi.json`, `/openapi.json`, `/documentation/json` | HTTP 404 | These guessed documentation URLs are not published at these paths. The repository OpenAPI file is not evidence that the deployed API publishes or matches it. |

These probes establish only public route reachability on the observation date. They do not verify frontend-to-API configuration, deployed build identity, database/Redis identity, production secrets, authentication, email, evidence storage, payment provider mode, real transaction state, webhooks, financial postings, refunds, settlements, or notifications. Capture a deployment/build identifier and the deployment's approved non-secret configuration before attributing local source behavior to the live service.

## End-to-end integration test register

Status is **Not verified** unless the exact deployed end-to-end path was exercised and its evidence retained. A code path, health response, page load, unit test, or sandbox fixture alone is not E2E acceptance.

| Integration path | Status | Acceptance evidence required |
|---|---|---|
| Frontend ↔ backend | Not verified | Browser network trace for deployed login, merchant dashboard, payment creation and checkout; identify API origin/build and correlate request IDs. |
| Backend ↔ PostgreSQL | Not verified | Deployed migration/version inventory plus a controlled test transaction correlated to committed payment, audit and ledger rows. Health readiness alone is insufficient. |
| Checkout ↔ payment service | Not verified | Controlled provider-sandbox checkout from creation through trusted final status, including refresh and delayed status cases. |
| Payment service ↔ Airtel Money/TNM Mpamba/banks | Not verified | Provider-approved sandbox credentials and documented account/channel acceptance; initiation, status enquiry, webhook and reversal evidence per rail. |
| Provider webhooks ↔ transaction state | Not verified | Signed provider fixtures/deliveries, invalid signature rejection, duplicate replay, out-of-order/conflicting events and persisted event/transaction correlation. |
| Transaction ↔ financial ledger | Not verified | Database assertions for balanced postings, duplicate callback idempotency, refunds/reversals and immutable audit linkage. |
| Refund request ↔ approval ↔ provider | Not verified | Independent maker/checker workflow, provider refund result, idempotent retries, customer/merchant state and ledger evidence. |
| Settlement ↔ reconciliation ↔ payout | Not verified | Provider/bank statement import and matching, exception handling, approved batch totals and a separately authorized payout result; CSV export alone does not qualify. |
| Payment events ↔ email/SMS | Not verified | Test inbox/phone evidence for OTP, receipt, failure, refund and settlement messages, plus retry/bounce logs and consent/sender configuration. |
| Merchant API ↔ external integration | Not verified | Test-key request from a separate client, scope denial, rate-limit behavior, idempotency replay and customer payment lifecycle. |
| Outbound webhooks ↔ merchant receiver | Not verified | Signed payload verification at a controlled receiver, delivery-attempt history, timeout/retry, manual retry/replay semantics and duplicate handling. |
| Staff/admin ↔ operational services | Not verified | Deployed staff MFA, role-denial and maker-checker scenarios with audit-event IDs and authorized disposable accounts. |
| Reports ↔ ledger/database | Not verified | Exported report totals reconciled to authoritative payment/refund/ledger rows for fixed test periods and currencies. |
| Backup/monitoring/recovery | Not verified | Recent protected backup metadata, successful restore drill, measured recovery objectives, alert delivery and named on-call owner. |

### Stage 1 outcome

The deployed frontend and health/readiness routes were reachable. Stage 1 is **partially complete**: deployment identity, API/frontend binding, non-secret runtime configuration, migrations and provider activation state still need authorized deployment access or an operator-provided deployment record. Stages 2–7 remain unverified. No further live actions are implied by this read-only probe.

## Stage 1B — comprehensive integration audit

### Deployment/release evidence

- Preserved checkout is clean except for this untracked audit file: branch `fix/password-reset-email-delivery`, local HEAD `9658f1b58bcd82ea2184b3dcfb5ec95e9596760d` (2026-11-25). The public GitHub branch head matches this SHA.
- GitHub default branch `main` is `c5bf112680a1b3789c5cc8a21300449b8e7b9baa` (2026-11-24), which is not the audited checkout. GitHub returned no latest release and no tags. Therefore there is no published tagged release to compare against.
- The deployed frontend/API expose no build SHA/version in the probed public responses. No hosting-panel deployment record or release artifact was available in the checkout. **Deployed version and source-to-deployment match: unknown.** The fact that public paths respond does not identify which branch or build is serving them.
- No backend `.env` is present locally; only `server/.env.example` exists. The checkout has no `DATABASE_URL` in its process environment, so no local database connection was attempted. `.env.e2e` is test-mode configuration, not production deployment evidence. No credential values were read or printed.
- Local frontend config is environment-driven (`VITE_API_URL`, `VITE_USE_MOCK_API`, `VITE_APP_ENV`); deployed frontend-to-API binding was not observable from the public health probes. API root returns 404; `/v1/health*` responds. The repository OpenAPI YAML and Fastify routes are local code only. The tested likely documentation paths returned 404; this does not enumerate all deployed routes.

**Status:** Public frontend reachable; API health/liveness/readiness reachable; deployed release identity, runtime configuration and route-contract match unverified. Readiness reports `ready`, but no database identity or migration version is included in that public response.

### Integration architecture overview

```text
Merchant browser / external API client
  -> frontend API client or authenticated Fastify route
  -> auth, tenant/permission, validation, rate-limit and idempotency boundaries
  -> PostgreSQL transaction: payment intent / event / audit / outbox
  -> selected PaymentProvider adapter
  -> provider-hosted authorization or mobile-money push
  -> provider callback (signature checked) and/or status verification/recovery
  -> PostgreSQL payment transition + webhook receipt + ledger postings
  -> merchant transactions/dashboard + checkout status + in-app/outbox notifications
```

The source tree contains these boundaries, but deployed network connections among them were not proved. The current production config guards prevent the checked-in provider factory from enabling real collections: Flutterwave factory requires a `FLWSECK_TEST-` secret, OneKhusa is rejected for production, and sandbox provider is rejected for production. `REAL_PAYOUTS_ENABLED` is a literal false. A release manifest generated by the checked-in script is explicitly sandbox-only with payments set to sandbox and payouts/email/SMS false.

### Subsystem status matrix

Status axes are separate. “Implemented” describes source; “Configured/Connected/Tested/Production verified” requires corresponding evidence. **Unknown** is not treated as complete.

| Subsystem | Implemented | Configured | Connected | Tested | Production verified | Evidence / remaining gap |
|---|---|---|---|---|---|---|
| Frontend deployment | Yes | Unknown | Reachable by HTTPS | Page requests only | No | `giantpay.mw/`, `/login`, and a checkout-shaped path returned HTML 200. Browser runtime/API calls and build SHA not verified. |
| Backend/API deployment | Yes | Unknown | Health routes reachable | GET probes only | No | `/v1/health` ok, `/v1/health/live` alive, `/v1/health/ready` ready. This does not prove business-route integration. |
| Frontend ↔ API binding | Yes in source | Unknown on deployed build | Unknown | No deployed flow | No | API client is environment-configured; deployed JS/API base URL and real authenticated request were not inspected. |
| PostgreSQL | Yes in source | No local connection configuration available | Unknown; readiness only is indirect | Migration/test code exists; no DB test run | No | Cannot verify live connectivity, identity, schema, migration history, indexes or row-level state without authorized DB read access. |
| Redis/rate limiting | Yes in source | Unknown | Unknown; readiness only is indirect | Integration test files exist; none run here | No | No deployed dependency identity or rate-limit behavior evidence. |
| Payment provider adapters | Yes (sandbox, Flutterwave, OneKhusa) | Unknown | Unknown on deployment | Unit/integration fixtures exist, not executed in this audit | No | Checked-in config prohibits production collection modes. Public health cannot prove provider credentials or calls. |
| Webhook intake | Yes | Secrets/config unknown | Unknown | Integration tests exist; not run | No | Route code has provider-specific signature verification and receipt/idempotency handling. No hosted callback was sent or inspected. |
| Payment ledger | Yes | Database schema/runtime unknown | Unknown | Ledger tests exist; not run | No | PostgreSQL posting/reversal code and constraints exist in migrations; no deployed posting was queried. |
| Refunds | Request/approval: yes; provider execution: no | Unknown | No provider execution established | Tests exist; not run | No | Internal maker-checker; both provider adapters throw for refund execution. |
| Settlements/reconciliation | Internal sandbox: yes | Unknown | No bank/provider statement source established | Tests exist; not run | No | Settlement CSV export explicitly records no external transfer. Matching uses internal sandbox records. |
| SMTP/notifications | In-app/outbox/SMTP implementation: yes | Unknown; local actual secrets absent | Unknown | Tests exist; not run | No | External delivery defaults off; SMS provider is not configured in source. No message was sent. |
| Developer keys/webhooks | Yes | Unknown | API routes exist in source; deployed reachability unknown | Tests exist; not run | No | API keys and merchant webhook management/delivery code exist; test/live credential separation and production use not proved. |
| Merchant/staff auth | Yes | Unknown | Public login HTML reachable; API session not tested | Tests exist; not run | No | Session/CSRF, MFA, OTP, permission and staff-portal code present. No account login was attempted. |
| Evidence storage/scanning | Yes as adapter boundary | Not established | Unavailable unless private store + scanner injected/configured | Tests exist; not run | No | Upload route fails closed when adapters are absent; hosted adapters and malware service are not verified. |
| Reports/exports | Yes | Unknown | Source API present; deployed auth/routes unknown | Tests exist; not run | No | CSV and summary logic present; no production ledger comparison performed. |
| Monitoring/backup/recovery | Code/runbooks: partial | Unknown | Unknown | Runbook/test artifacts exist; no hosted drill | No | No monitoring account, backup record, restore result, alert receipt or named operator was available. |

### PostgreSQL integration and schema

- **Database architecture is PostgreSQL.** `server/package.json` uses `pg`; migrations are `server/migrations/001_initial.sql` through `025_staff_email_mfa.sql` (25 migration files). No MySQL dependency or schema was introduced.
- Migrations define 81 table names, including `merchants`, `users`, `payments`, `payment_attempts`, `payment_events`, `refunds`, `settlement_batches`, `settlement_exports`, `api_keys`, `merchant_webhook_endpoints`, `webhook_deliveries`, `webhook_delivery_attempts`, `webhook_receipts`, `ledger_accounts`, `journal_entries`, `journal_postings`, `audit_events`, `outbox_events`, `reconciliation_runs`, and onboarding/team/support/notification/dispute/operations tables.
- There is **no dedicated `customers` table** in these migration files. Customer details are carried with payment records (e.g. the payment `customer` payload); whether a normalized customer registry is needed is a product/privacy decision.
- Source migrations include foreign keys, `CHECK` constraints, unique/idempotency keys, partial indexes and deferred ledger balance enforcement. Relevant evidence is in `server/migrations/001_initial.sql`, `004_provider_webhooks.sql`, `005_ledger_outbox.sql`, `006_developer_platform.sql`, `008_reconciliation_settlement.sql`, `011_merchant_onboarding_compliance.sql`, `013_disputes_chargebacks.sql`, `020_secure_onboarding_evidence.sql`, `022_flutterwave_scan_to_pay.sql`, and `023_payment_recovery.sql`.
- These are **expected schema definitions only**. No live or local database connection was made; applied migration history, actual constraint/index presence, PostgreSQL version, TLS settings and data integrity remain **unverified**. Do not describe the deployed schema as current based on migration files alone.

### Payment-provider integration matrix

| Provider | Adapter/authentication | Initiation / customer authorization | Status and callback | Refund / error behavior | Sandbox/production evidence and live proof needed |
|---|---|---|---|---|---|
| Sandbox | `SandboxPaymentProvider`; timestamped HMAC-SHA256 callback verification with constant-time comparison. | Synthetic provider response; no external customer authorization or money movement. | Synthetic status and signed webhook; duplicate receipt handling is in shared processor. | Refund intentionally throws/disabled. | Intended for tests/sandbox only; constructor rejects production. It cannot prove live provider integration. |
| Flutterwave | `RealFlutterwaveHttpClient`; Bearer secret to v3 endpoints; webhook `verif-hash` compared timing-safely (provider secret hash, not body HMAC). HTTP timeout is 20 seconds. | Creates hosted Flutterwave checkout; customer authorizes on provider page. | Transaction verify by ID checks transaction ID, amount, currency and reference before success; redirect query alone is not authoritative. Callback processing runs shared state/ledger logic. | `initiateRefund()` explicitly unimplemented. Provider/API failures/timeouts return uncertain processing behavior and require verification/recovery. | Factory in `server/src/providers/index.ts` rejects non-test Flutterwave secrets. No live activation is possible through this checked-in factory. Need approved test account callback/verification evidence, then separately approved live configuration and end-to-end reconciliation evidence. |
| OneKhusa (Airtel Money and TNM Mpamba connectors) | `RealOneKhusaHttpClient`; obtains access token at `/account/getAccessToken`, sends Bearer token for payment/status calls; per-event HMAC-SHA512 over raw webhook body with timing-safe comparison. HTTP timeout is 20 seconds. | Push payment initiation chooses configured connector from MSISDN prefix; customer authorizes on handset/provider prompt. | Status inquiry by provider source reference; signed `pushpayment.success/failed/reversed` webhooks. Status inquiry errors remain PROCESSING rather than falsely failed. Shared processor handles verified events. | Refund explicitly unimplemented. Initiation timeouts are ambiguous; keep processing and recover by provider inquiry/callback. | Client base URL is OneKhusa sandbox. Config rejects OneKhusa in production. Connector IDs/credentials are not available locally and must not be inferred from comments. Need approved sandbox credentials and end-to-end event evidence per connector; production endpoint/account/legal acceptance is outstanding. |
| Banks / other providers | No separate bank adapter was found; Flutterwave bank channel is explicitly blocked where Malawi support is unconfirmed. | None evidenced for bank transfer initiation. | No bank webhook/status adapter evidenced. | No bank refund/payout adapter evidenced. | No bank integration can be claimed. Require bank/provider contract, API/callback details, controlled sandbox, statement format and settlement acceptance. |

### End-to-end workflow map and breaks

```text
Merchant creates fixed payment link or QR (UI/API)
  -> Fastify validates merchant scope, amount/currency/source and idempotency
  -> PostgreSQL commits PROCESSING payment + payment attempt + event + idempotency row
  -> adapter initiates provider request
       -> on timeout/error, durable PROCESSING intent/reference is retained
       -> customer follows hosted checkout or mobile-money push and authorizes externally
  -> provider callback is authenticated, or a bounded status/recovery inquiry verifies state
  -> shared processor locks payment, checks provider/reference/status and event receipt
  -> PostgreSQL transaction updates payment/event/attempt, ledger posting/reversal,
     webhook receipt, audit/outbox records
  -> merchant transaction/dashboard and customer status endpoint read persisted state
  -> notification/webhook workers deliver events only when configured/enabled
```

Source path: `server/src/payments/initiateCheckout.ts`, provider adapters in `server/src/providers/`, provider callback handlers in `server/src/payments/{flutterwaveRoutes,oneKhusaRoutes}.ts`, `server/src/payments/webhookProcessor.ts`, `server/src/payments/paymentState.ts`, `server/src/ledger/ledgerService.ts`, then frontend services/pages in `src/services/api/` and `src/pages/`. A callback/webhook or trusted provider verification—not the customer’s click or checkout-creation response—must authorize success.

**Unproven links:** deployed frontend-to-API request; deployed Postgres identity and committed row; any provider call/callback; ledger posting; dashboard freshness; customer receipt/notification; production webhook receiver. Public route checks did not traverse this chain.

### Webhooks, state machine and financial operations

- Inbound: sandbox HMAC-SHA256 with timestamp; OneKhusa HMAC-SHA512 on raw body with per-event secret; Flutterwave `verif-hash` timing-safe secret comparison followed by authoritative provider transaction verification. Shared processing uses a unique `(provider,event_id)` receipt, payload hash conflict detection, payment row locks, provider ownership checks and explicit transition decisions.
- Duplicate events are detected; conflicting payload reuse is marked suspicious. Out-of-order or invalid transitions are not supposed to post a second success; provider reversal paths call ledger reversal logic. This is source-level evidence, not deployed database verification.
- Merchant outbound webhook code stores endpoints/deliveries/attempts, signs deliveries, retries retryable failures with bounded backoff, tracks terminal failures and exposes manual retry for failed deliveries. Provider callbacks and merchant outbound webhooks are separate flows; one does not prove the other.
- Payment submission commits intent before network I/O and uses idempotency keys/fingerprints. Lost provider responses remain PROCESSING; they are not automatically retried as a fresh charge. Provider recovery worker is disabled by default (`PAYMENT_RECOVERY_ENABLED=false`) and requires separately managed activation. The configured worker/lease/monitoring behavior was not inspected live.
- Refund request and approval is internal. Both real-provider adapters reject refund execution. No provider refund settlement is connected to the ledger.
- Reconciliation and settlement operate on internal sandbox payment records. `externalTransferExecuted=false`; no statement-feed connection or bank transfer is implemented. Ledger tables/code exist, but no production data, balances or duplicate-posting guarantees were queried in the deployed DB.

### Merchant, staff, evidence, and notification flow

- Registration has OTP challenge/outbox logic and an SMTP adapter; external delivery is disabled by default. Registration is not usable as verified mailbox delivery unless external delivery and SMTP are configured and accepted.
- Login/session code uses password verification, cookie sessions, CSRF tokens, expiry/revocation and TOTP challenge flows. Staff identities use distinct staff context and email MFA. Role and permission checks exist in route guards and database-backed authorization. No deployed login or role test was run.
- KYC/KYB forms and metadata workflows exist; binary evidence routes require a private object store and scanner. Without injected/configured adapters, upload returns service unavailable. The audit cannot confirm hosted storage exists.
- In-app notifications and an outbox/delivery worker exist. Email and SMS channel records/attempts exist, but external delivery defaults off; SMTP is the only email provider in config and no SMS provider adapter/configuration was found. Delivery is not verified. Do not send test messages to customer addresses; later verify with an approved internal inbox/phone and explicit test tenant.
- Staff approval, refund maker-checker, audit event routes and operations UI exist in source; hosted staff account provisioning, MFA email, permission scopes and audit retention remain unverified.

### Test inventory and safe next runs

Source inventory found **102 test/spec files**: 40 frontend `src` tests, 53 backend `server/test` files (25 named integration tests), and 9 Playwright/API/browser/build-acceptance specs. Test presence is not a pass result; no test was run during this audit.

Safe candidate order, only after verifying the test target:

1. Run pure frontend unit/component tests (`pnpm test`) and typecheck/lint; keep `VITE_USE_MOCK_API=true`/test config and ensure they do not use production endpoints.
2. Run backend non-database unit tests separately from integration tests.
3. Run backend integration tests only with disposable PostgreSQL and Redis. `server/src/testDatabase.ts` requires a PostgreSQL database ending `_test`, rejects known production/development names, and defaults to loopback hosts. Set `TEST_DATABASE_URL` and `TEST_REDIS_URL` only in the process environment; verify the DB name/host and Redis identity first. Never point these at deployment credentials or a shared business database.
4. Frontend `pnpm e2e` is configured for a locally built MSW mock bundle, not a provider or production E2E test. It is appropriate for browser regression on the test build but cannot prove real backend connectivity.
5. `pnpm e2e:api` uses the real local API with disposable PostgreSQL/Redis and separate merchant/staff origins. It is a candidate for controlled integration acceptance after its test DB and browser are confirmed; do not reuse the public deployment.
6. Provider adapter tests should use injected transports/synthetic signed fixtures. Never use live credentials or call payment initiation during this stage.

Safety restriction: some existing integration/browser tests create merchants, payments, refunds, webhook rows or other state in their target test DB. They are not safe against production or an unidentified database. No tests were executed here.

### Missing connections and security/reliability risks

1. **No deployment provenance:** deployed SHA, build artifact, deployment environment, frontend API URL and release manifest are unknown; local feature branch differs from GitHub `main`.
2. **No database evidence:** cannot confirm connectivity, actual migration version, required indexes/constraints, ledger balance or production data consistency. Health-ready is not a database audit.
3. **Production collection guardrails:** checked-in provider factory/config are sandbox-only for both Flutterwave and OneKhusa; live provider integration cannot be inferred from provider adapters or documentation.
4. **Provider coverage:** no bank adapter; OneKhusa and Flutterwave refunds are unimplemented; no provider statement ingestion or payout path.
5. **Configuration evidence:** actual external delivery, worker, evidence store/scanner, Redis, SMTP and provider settings are unavailable. Their absence from this local checkout does not prove deployed absence, but they remain unverified.
6. **Uncertain outcomes:** safe PROCESSING retention avoids duplicate charges, but recovery worker is off by default; without an operator/provider inquiry procedure, unresolved payments can remain pending and capacity-reserved.
7. **Customer confirmation:** payment status lookup exists, but no proved receipt delivery or customer account/history; notification delivery is disabled by default in source config.
8. **Testing boundary:** public probes cannot validate auth-protected routes. API docs guesses returned 404; do not fuzz or mutate production endpoints to discover them.
9. **Configuration publication:** keep secrets outside `public_html`; Vite `VITE_*` values are public build-time configuration and must never contain credentials. Backend secrets should be mounted/injected only server-side.

### Production acceptance criteria

Do not mark production-ready until each criterion has retained, dated evidence tied to a deployment SHA and approved test accounts:

- Frontend and backend release SHAs/build artifacts match an approved release; public frontend uses the intended API origin and mock transport is off.
- PostgreSQL and Redis endpoint identities/TLS are verified without exposing credentials; migration history equals the release manifest; schema constraints/indexes are introspected read-only; backup restore passes an isolated recovery drill.
- Each provider has an approved production contract/account, enabled channel/currency, secret-management record and provider-side sandbox acceptance evidence. Controlled real-money canary requires separate explicit business approval and reconciliation before/after.
- Successful, declined, cancelled, timeout, delayed, duplicate, replay, out-of-order and reversal journeys pass in provider sandbox. Success is only recorded after authenticated callback or authoritative status verification.
- Database assertions prove one payment/ledger effect per unique provider event, balanced postings, immutable history and safe compensation/reversal under retry/concurrency.
- Refund initiation/approval/provider execution and settlement/payout are separately integrated, authorized, idempotent and reconciled; until then keep these capabilities disabled and mark incomplete.
- Merchant/staff login, MFA, OTP delivery, least-privilege roles, approval separation, evidence storage/scanning, audit events and session expiry pass deployed acceptance.
- SMTP/SMS/webhook delivery is exercised only with approved internal recipients/endpoints; retries, bounces, terminal failures, manual retry and alert ownership are evidenced.
- Monitoring, incident escalation, key rotation, access review, rate limits, load, restore/recovery objectives and merchant/customer support ownership are accepted by named operators.

### Prioritized implementation and evidence plan

1. Obtain hosting/deployment record: deployed frontend/backend SHA, API origin, environment name, release manifest, route/rewrite configuration and non-secret feature/worker flags. Do not request or print secrets.
2. Obtain authorized read-only database access or an operator-run evidence bundle containing PostgreSQL version, current database identity masked as needed, migration ledger, table/index/constraint inventory and ledger-integrity result. Use a read-only transaction; no migrations or customer-row queries.
3. Establish dedicated disposable PostgreSQL/Redis and approved provider sandbox accounts; run existing unit/integration/browser suites against only these isolated targets and retain reports.
4. Fix release/config gaps before feature work: release provenance, API/frontend binding, provider mode, evidence adapters, external delivery and worker activation ownership.
5. Build complete provider sandbox acceptance per supported rail; implement provider refunds and bank statement/payout integrations only after provider APIs and accounting semantics are approved.
6. Run merchant, staff, developer, payment, refund, ledger, reconciliation, notification and recovery E2E journeys with correlated payment/event/journal/request IDs.
7. Conduct security, operational and controlled production acceptance with rollback, restore and incident evidence. Keep unsupported features unavailable and disclosed.

### Stage 1B executive result

GiantPay is not proven end-to-end integrated or production-ready. Public frontend and API health routes respond, but deployment SHA, runtime configuration, database schema/state, provider activity, ledger postings, notifications, and real merchant/admin journeys remain unverified. Checked-in configuration blocks production collections and payouts; provider refunds are absent; settlement and reconciliation are sandbox workflows. Deployment provenance, authorized read-only database evidence, and isolated provider-sandbox acceptance are the immediate blockers.

## Stage 2 — core integration completion plan

Planning only. No source-code, Git, database, or production configuration changes were made for this plan.

### 1. Release identity decision

Public GitHub comparison at planning time:

| Reference | Commit | Relationship / evidence |
|---|---|---|
| Audited `fix/password-reset-email-delivery` | `9658f1b58bcd82ea2184b3dcfb5ec95e9596760d` | Matches public branch head; compared with current main, three commits ahead and one behind. |
| Current GitHub `main` | `c5bf112680a1b3789c5cc8a21300449b8e7b9baa` | Default branch head; the audited branch diverged from it. |
| Merge base | `3ee366972263400c2434b6e2f5a1865c62b77915` | Common ancestor reported by GitHub compare. |
| Latest published release/tag | None found | GitHub latest-release endpoint returned 404 and public tag list was empty. |
| Deployed frontend/backend SHA | Unknown | Public responses expose no build identity; hosting deployment records were not available. |

**Recommendation:** neither `9658f1b` nor `c5bf112` should be labelled the production release. Use current `main` (`c5bf112`) as the integration baseline, review the three feature-branch commits against it, and carry forward only the intended changes through a reviewed release candidate with a new immutable SHA. Then compare that candidate to the hosting deployment record. This is a planning decision only; no branch was changed, merged, fetched, or deployed. Even after source alignment, the current code's provider factory/release metadata is sandbox-oriented, so it is not production-payment-ready.

Release gate tasks:

1. Obtain the hosting provider's deployed frontend/backend commit or artifact digest, build timestamp, deployment environment and release manifest; record them without secrets.
2. Obtain a read-only DB evidence bundle from the authorized operator: PostgreSQL major version, schema/migration ledger, required table/index/constraint inventory and ledger-integrity summary. Do not query customer rows or print connection strings.
3. Compare deployed IDs to the candidate only after the release candidate is assembled and reviewed. Keep unknown provenance as a release blocker.

### 2. Prioritized implementation tasks and dependencies

The first rows are prerequisites. A task's “migration” column is a design requirement only; do not apply any migration until the actual deployed schema is inspected and an additive migration is reviewed.

| Order / task | Existing code and gap | Dependencies | Likely code/API/frontend work | PostgreSQL / migration requirement | Acceptance criteria |
|---|---|---|---|---|---|
| 0. Release and environment baseline | Branch and main diverged; deployment SHA/runtime settings and live DB schema unknown. | Authorized hosting/release and DB operator evidence. | Release metadata scripts `server/scripts/generate-release-metadata.mjs`, `verify-release.mjs`; deploy pipeline/hosting manifests to be located after access. No application changes yet. | Read-only inspect migration ledger and catalog; make no schema changes. | Candidate SHA, deployed frontend/backend artifact IDs, API base URL, environment mode and schema version are documented and match or have explicit drift plan. |
| 1. Secure KYC/KYB evidence | UI, `server/src/evidence/{routes,service,repository,encryptedFileStore}.ts`, migration `020_secure_onboarding_evidence.sql` and fail-closed adapter boundary exist; actual object store/scanner are not configured/verified. | Task 0; storage, KMS/key ownership, malware scanning, retention/residency decisions; onboarding authorization. | Wire approved encrypted private object storage and scanner adapters; private authenticated download; size/type/signature validation, quarantine, audit, deletion/retention and outage behavior. Frontend `src/features/onboarding/steps/DocumentsStep.tsx`, `GranularOnboardingForm.tsx`, `src/services/api/merchants.ts`; evidence routes contract. | Existing schema may suffice. Add a migration only for approved metadata needs such as key version, provider object version, retention/legal hold, or scan provenance; never store binary data in PostgreSQL. | Clean test evidence uploads, infected/timeout files rejected, metadata/object hash agrees, no public URL, tenant isolation, audited download/deletion, restore and retention tests pass in isolated staging. |
| 2. Merchant review and decision lifecycle | Onboarding state machine, immutable snapshots, information requests, review UI and maker-checker DB rules exist (`server/src/onboarding/routes.ts`, migration 011). Internal approval is not external KYC/provider activation. | Task 1 for real evidence; task 3 for provisioned staff/MFA; compliance policy and reviewer role owner. | Reconcile staff route/API policy, admin application pages and navigation; ensure approval produces explicit merchant capability state and rejection reason/customer notification without granting live processing. | Inspect onboarding status/decision constraints. Add migration only if approval outcome, evidence reference, policy/version or activation decision lacks durable fields. | Correct transitions, independent checker, reject/request-info/resubmit, permission denial, immutable audit and notifications verified using test staff and test merchant. |
| 3. Staff authentication/MFA and RBAC | Separate staff sessions/context, email OTP MFA, fixed profiles, routes and tests exist (`server/src/staff/`, `server/src/team/`, migration 021/025). Delivery is config-dependent. | Task 0; approved staff identity/provisioning, SMTP delivery, recovery/offboarding procedure. | Verify deployed staff origin/cookie/CSRF boundary, invitation/provisioning UX/process, MFA recovery and role map; do not broaden permissions to make screens work. | Existing users/sessions/challenges/staff profile schema; migration only for approved access-review/recovery metadata gaps. | Staff login requires independent MFA; wrong-origin/session tests deny; least-privilege profiles and maker-checker pass; suspension revokes sessions; every privileged action audited. |
| 4. Audit and administrative activity | `audit_events`, audit pages, safe metadata helpers and operational histories exist. Completeness/retention/monitoring not proved. | Tasks 2–3 and event catalog/retention policy. | `server/src/security.ts`, `server/src/app.ts`, domain routes, `src/pages/AuditLogsPage.tsx`, admin resource pages. Add missing events/correlation IDs and admin filters/exports only where justified. | Existing audit tables/indexes likely sufficient; consider additive partition/retention schema only after volume and legal policy. | Each approval, refund, config/key change, provider/reconciliation decision includes actor, target, outcome, request/correlation ID; sensitive payloads/secrets absent; append-only behavior and access policy verified. |
| 5. Provider payment execution and status verification | Flutterwave/OneKhusa adapters, checkout intent and verification code exist; checked-in config blocks live production use and deployment connection is unknown. | Task 0; provider contracts/approved account, isolated test environment and sandbox credentials stored outside repo. Coordinate the webhook and ledger interfaces with Tasks 6–7. | `server/src/providers/{index,flutterwaveProvider,oneKhusaProvider}.ts`, `server/src/config.ts`, payment routes, `initiateCheckout.ts`, recovery worker. Remove test-only/live guards only under a separate approved release/config change after tested provider capabilities and channel allowlists. | Existing payments/attempts/events/idempotency schema. Add fields/migration for provider request correlation, auth version, or uncertainty lifecycle only if current columns cannot preserve outcomes. | Each approved channel completes initiated→authorized→verified status in provider sandbox; amount/currency/reference match; declined/cancelled/delayed/timeout stay truthful; no success from redirect or initiation response; duplicate keys create one intent. |
| 6. Webhook security/reliability | Provider-specific signature verification, shared receipt deduplication, merchant delivery signing/retries and tests exist. Hosted provider settings and receiver acceptance unknown. | Tasks 0 and 5; provider callback contract and secrets management; stable event taxonomy. | Callback handlers, `webhookProcessor.ts`, `developer/webhook{Security,Transport,Worker}.ts`, merchant developer pages. Add explicit event ordering/late-reversal and replay policy where provider contract requires. | Existing `webhook_receipts`, `webhook_deliveries`, attempts and unique constraints; additive migration only for provider event sequence/version/retention data if needed. | Valid signatures process once; bad signatures reject; same event replay is harmless; conflicting payload is flagged; out-of-order/reversal transitions cannot create duplicate credits; outbound retries and terminal failures visible. |
| 7. Ledger consistency | `ledgerService.ts`, balanced-posting constraints, unique source event and reversals exist. No deployed balance proof; dispute effects currently pending-only. | Tasks 0, 5–6; finance-approved chart of accounts and fee/refund semantics. | `server/src/ledger/ledgerService.ts`, payment/refund/dispute/reconciliation handlers, report logic. Build read-only integrity checks and exception repair via append-only compensating entries, never update history. | Existing journal schema and deferred balance triggers. New account/effect types require additive migration and documented transition, with no editing prior ledger rows. | Every sandbox payment/refund/reversal posts balanced debit/credit exactly once per source event; concurrency/replay tests pass; ledger integrity/reconciliation matches source rows. |
| 8. Provider refund execution | Merchant request and independent approval exist; both provider `initiateRefund()` methods intentionally throw. | Tasks 0, 5–7; provider refund endpoint/eligibility/partial-refund semantics and finance approval. | Provider refund adapter methods, refund worker/status inquiry, `refundDecision.ts`, refund routes and merchant/admin refund screens. Submit only after approval and with stable idempotency key; ambiguous outcomes require inquiry, not retry-as-new. | Inspect existing refund states/columns. Likely additive migration for provider refund ID, request idempotency, submission/verification timestamps and uncertain/error state or a dedicated refund-attempt table with unique provider refund reference. | Approved refund makes one provider request; retries do not duplicate; pending/failed/unknown states reconcile by provider query; only verified refund posts one linked ledger reversal; customer/merchant state and audit agree. |
| 9. Provider statement ingestion and reconciliation | Matching, exception workflow and settlements are sandbox-only; migration 008 constrains provider/environment to sandbox. | Tasks 5–8; provider/bank statement formats, SFTP/API credentials, accounting policy, time/currency/reference rules. | Add statement import/adapters, schema validation, matching pipeline and admin exceptions. Keep ingest isolated, signed/checksummed, replay-safe; enhance reconciliation APIs/UI. | Add source file/import batch, row identity/hash, provider transaction identifiers and import idempotency; evolve sandbox-only checks via a reviewed additive migration with existing-row validation/backfill. Preserve PostgreSQL and immutable source evidence. | Re-import is idempotent; duplicate/missing/mismatched/late rows create exceptions; confirmed totals reconcile to payment/refund/ledger; source hash and decisions audited. |
| 10. Settlement and payout execution | Approval/export UI and settlement tables exist; `external_transfer_executed=false` is enforced. No bank/provider payout path. | Task 9; approved bank/provider payout contract, beneficiary controls, payout ledger model and maker-checker; payout security review. | Separate payout execution adapter/worker from settlement calculation/export; admin/merchant status UX and confirmations. Never let CSV export imply funds moved. | Add payout instruction/attempt/provider reference/status/idempotency tables and ledger link. Carefully migrate settlement invariants; keep old sandbox records immutable and distinguish exported vs transferred. | Approved batch pays once to validated destination; provider-confirmed status and bank statement reconcile; failures/unknown outcomes recover safely; ledger and merchant settlement status agree. |
| 11. Notification and external operations | OTP/email, in-app/outbox, webhook worker implemented; external delivery default off and SMS adapter absent. | Tasks 0, 2, 5, 8–10; approved sender/SMS provider, consent, templates and on-call owner. | SMTP worker and event mapping; add SMS only with provider contract; admin delivery status/retry screens. Test only internal addresses/numbers. | Existing outbox/notification jobs/attempt tables; add event dedup keys/templates only if required, with additive migration. | Internal test recipients receive correct idempotent payment/refund/settlement/OTP events; retries, bounce/terminal states and monitoring work; no PII/secrets in logs. |
| 12. End-to-end release acceptance | 102 test/spec files exist in source; none were run in Stage 1B. Browser/API harnesses support isolated DB configuration. | All applicable tasks above; deployment candidate, disposable PostgreSQL/Redis and provider sandbox. | Run frontend unit, backend unit/integration, Fastify API and Playwright suites; add gaps for missing end-to-end payment/refund/payout paths. | Test DB name must end `_test`; use only disposable PostgreSQL/Redis; assert migrations in fresh DB and repeatability without touching deployed DB. | Retained reports identify exact code SHA, environment, providers simulated, DB migration version, failures and test-data teardown; no test secret or customer data in artifacts. |

### 3. Dependency order

```text
Deployment provenance + read-only DB evidence
  -> approved release candidate and isolated PostgreSQL/Redis test environment
  -> evidence storage + staff MFA/RBAC
  -> merchant review + complete audit coverage
  -> provider sandbox payment + webhook/recovery
  -> ledger and refund execution
  -> statement ingestion/reconciliation
  -> payout/settlement execution
  -> notifications and full deployed acceptance
```

Keep settlement calculation/export separate from payout execution. Keep provider adapters unable to accept live credentials until account, contracts, sandbox acceptance, operational ownership and release criteria are approved. Database migrations are additive and ordered after schema inspection; no MySQL or destructive rebuild.

### 4. Safe testing procedures

- **Unit:** pure frontend unit/component tests and backend status-transition, adapter mapping, signature verifier, fee/amount conversion, evidence validator, refund eligibility and reconciliation matcher tests. Inject transport and time; synthetic payloads only.
- **Integration:** Fastify route + PostgreSQL transaction tests for idempotency, permissions, event ordering, ledger balances, evidence metadata and migration constraints; run only against a disposable loopback PostgreSQL DB ending `_test` and disposable Redis.
- **API:** local API on test-only origins with generated credentials and fixture merchant; test auth, CSRF, scopes, pagination, rate limiting, signature rejection, duplicate webhooks and status polling. Do not point Playwright/API configs at `api.giantpay.mw`.
- **Database:** create fresh disposable DB, apply migrations in test harness, inspect expected constraints/indexes, run concurrent idempotency/reversal cases and verify ledger integrity. Never run migration runner against deployed DB for tests.
- **Browser:** `pnpm e2e` builds the mock/MSW bundle. Use it for UI regressions only; it does not validate real API/provider. `pnpm e2e:api` launches a local test API and requires disposable `TEST_DATABASE_URL` and `TEST_REDIS_URL`.
- **Playwright provider E2E:** use provider-approved sandbox accounts only after explicit sandbox credentials/configuration and isolated merchant accounts exist. Do not use real keys, customer addresses or production webhook URLs. If provider credentials are not available, use injected HTTP transports and signed synthetic callbacks and label the result as simulated.
- Verify config by presence/boolean allowlists without printing values. Test harness must fail closed if API origin is production, DB name is not `_test`, or payment provider is live.
- Preserve reports and logs only after checking they contain no cookies, tokens, customer PII, payment payloads or secrets.

### 5. First implementation task

After release provenance is recorded and a reviewed integration baseline is selected, start with **KYC/KYB private evidence storage and scanner adapter acceptance**. The merchant application/review workflow already exists, but cannot safely collect and inspect real evidence while upload fails closed without storage/scanning. This closes the dependency needed by compliance reviewers before live merchant approval. First deliver an isolated adapter proof (encrypted private object storage, malware scanner, tenant-scoped audited download/deletion and recovery tests) using synthetic documents; do not enable production uploads until retention, key management, operator access and restore criteria are approved. In parallel, acquire authorized read-only PostgreSQL schema evidence; do not begin a migration based on assumptions.
