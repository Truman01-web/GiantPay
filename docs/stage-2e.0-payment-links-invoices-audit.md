# Stage 2E.0 — Payment Links and Digital Invoices Existing Feature Audit

**Audit date:** 2026-12-06
**Scope:** Read-only repository inspection. No tests, builds, migrations, provider calls, or production actions were run.

## 1. Verified repository baseline

| Check | Result |
|---|---|
| Repository root / Git metadata | `C:\Users\GMT\Downloads\GiantPay-backend\.publish-giantpay`; candidate-local `.git` directory |
| Branch | `release-candidate/2026-12-05` — PASS |
| HEAD | `9d2980b1113667c2f9f10a30880f78ca88b374c0` — PASS |
| Committed tree | `b56588f158f4027499967cabc884055a364d28fb` — PASS |
| Git status at baseline | 32 modified tracked paths, 22 untracked paths; no staged paths. All pre-existing changes preserved. |
| Supplied sibling checkout | `C:\Users\GMT\Downloads\GiantPay-backend.publish-giantpay` did not exist. Its identity cannot be compared. Candidate identity is independently established. |
| Stage 2D.1 report | `docs/stage-2d.1-verification-report.md`; SHA-256 `A06BB183A510BB8696C6216A46BC7BC43785B276E29B8AEA89624F6171E3418E` |
| Stage 2C.3 report/evidence | `docs/client-readiness-audit-2026-12-05.md`; SHA-256 `FA7BEEE4CF169ACFBB09BB8CDB8F4ABCC33230C2BFBD586C7818D08DE3B974D0` |
| Stage 2D report | `docs/stage-2d-kyc-kyb-implementation-report.md`; SHA-256 `90912676CB8F2267AE0D8867AE3FE980AFD2ED0F7847D2FDAB15D66ECC56A6C9` |
| Existing build outputs | Root `dist` and `server/dist` exist. Preserved baseline manifests: 184 and 64 files; hashes `832B635176B8627F806B2D6A7C9003C6BBD34F5E6862FB6F8B964E46EB3E6C0B` and `1CA49371F3A978F410B2D34E04337B95AF276053BF99C012D1539DCF1D9B65F7`. No build was run during this audit. |

Baseline result: **PASS**. The working tree already contains Stage 2C.3/2D/2D.1 work, including onboarding, encrypted KYC/KYB evidence and audit-trigger changes, tests and reports. These paths were not altered. The complete baseline path list is captured by `git status --short` in the candidate. The sibling-path discrepancy is recorded rather than silently substituting another checkout.

## 2. Summary

- **Payment Links:** A merchant-scoped fixed-amount workflow exists. It creates an unpredictable public token, supports one-time/reusable capacity, displays public checkout, and calls existing payment-intent, provider, webhook, payment-event and ledger services. Merchant users can list, inspect and disable links. Gaps include provider currency validation at creation, consistent expired/exhausted status, atomic payload-bound create idempotency, and link-specific payment history.
- **Digital Invoices:** No invoice entity, migration, invoice API, invoice UI, numbering, line items, public invoice view, PDF workflow or invoice lifecycle was found. Payment customer JSON and free-form customer reference are not an invoice system.
- **Financial safety:** Reuse `initiateCheckout`, verified provider status/webhook processing, `postSuccessfulPayment`, payment events, recovery and outbox. Do not introduce another payment or ledger engine. Invoice paid state must follow the existing verified-success and ledger transaction path.
- **Provider methods:** Code exposes provider-dependent methods (Flutterwave CARD, OneKhusa MOBILE_MONEY, and sandbox options). No evidence supports Apple Pay, Google Pay, PayPal, BLIK or production bank transfer. Production accounts and configuration were not checked.

## 3. Payment Links evidence table

| Feature | Current status | Evidence (file, function, route or migration) | Gap | Recommendation |
|---|---|---|---|---|
| Create a payment link | PARTIALLY IMPLEMENTED | `server/src/app.ts`: `createLinkSchema`, `POST /v1/payment-links`; `src/features/payment-links/CreatePaymentLinkForm.tsx` | Fixed amount only; validation incomplete. | Keep fixed amount for MVP; validate provider currency and invariants server-side. |
| One-time/reusable links | IMPLEMENTED | `server/migrations/001_initial.sql`: `payment_links.reusable/max_successful_payments`; `server/src/payments/initiateCheckout.ts` | Effective status is not consistently derived from capacity. | Preserve reservation locks; report exhausted state consistently. |
| Merchant ownership/isolation | IMPLEMENTED | `server/src/app.ts`: list/detail/disable SQL predicates on `merchant_id`; `requirePermission('payments.links:manage')`; `server/src/security.ts` | New child resources must retain tenant predicate. | Add cross-merchant tests for each added route. |
| Unique unpredictable public identifiers | IMPLEMENTED | `server/src/security.ts`: `newToken()`; `server/migrations/001_initial.sql`: unique `payment_links.token` | Token is a bearer capability. | Preserve cryptographic token; keep it out of logs and analytics. |
| Configurable amounts/currencies | PARTIALLY IMPLEMENTED | `createLinkSchema` in `server/src/app.ts`; provider guards on checkout submit | Fixed amount only; link creation checks three-letter syntax, not supported provider currency. | Validate minor-unit bounds and active provider/currency compatibility. |
| Customer reference/description | IMPLEMENTED | `payment_links.customer_reference/description`; create and checkout routes in `server/src/app.ts` | Reference is plain text, not an invoice relation. | Keep as metadata; add explicit invoice FK later. |
| Expiration | PARTIALLY IMPLEMENTED | `server/src/app.ts`: create schema and `GET /v1/checkout/:token`; `src/features/payment-links/schemas.ts` | API accepts past expiry. `link()` serializer reports stored status, so expired may remain ACTIVE in merchant UI. | Validate future UTC expiry and derive effective state consistently. |
| Activation/deactivation/cancellation | PARTIALLY IMPLEMENTED | `PATCH /v1/payment-links/:id` in `server/src/app.ts`, accepts only DISABLED | No edit/reactivation/cancellation reason or lifecycle history. | Define explicit state machine and audit every transition. |
| Payment status tracking | PARTIALLY IMPLEMENTED | `GET /v1/payment-status/:reference`, `GET /v1/payments`, payment events in `server/src/app.ts` | Generic status exists but not link-scoped. | Add merchant-scoped link payment history over existing records. |
| Multiple attempts without duplicate success | IMPLEMENTED | `server/src/payments/initiateCheckout.ts` transactional capacity reservation; `server/src/payments/webhookProcessor.ts` increments count only on newly created ledger posting | Keep concurrency and recovery semantics covered. | Preserve locks and idempotent ledger service; test concurrent submissions and duplicate events. |
| Link-create idempotency | PARTIALLY IMPLEMENTED | `POST /v1/payment-links`; `idempotency_keys` in `server/migrations/001_initial.sql` | Replay does not compare payload fingerprint; link insert and key insert are separate calls, so same-key concurrent requests can race. | Make writes atomic, use a canonical request fingerprint and reject changed-payload key reuse. |
| Secure public checkout | PARTIALLY IMPLEMENTED | `GET/POST /v1/checkout/:token`, `GET /v1/payment-status/:reference`; `src/features/checkout/CheckoutFlow.tsx`; global limiter in `server/src/app.ts` | GET can say READY when capacity is exhausted; status response includes merchantReference; no dedicated token/IP abuse budget beyond general limiter. | Unify public state calculation, minimize response and add dedicated limits. |
| Verified provider confirmation | IMPLEMENTED | `server/src/flutterwaveRoutes.ts`; `server/src/payments/webhookProcessor.ts`; `server/src/ledger/ledgerService.ts` | Production configuration/account approval not verified. | Treat provider acceptance as pending; require verified status and existing recovery. |
| Merchant notifications | PARTIALLY IMPLEMENTED | `server/src/developer/routes.ts` webhook events; ledger outbox; `server/src/notifications/routes.ts` | No demonstrated link-specific customer receipt or merchant in-app payment event; external delivery reports unavailable. | Reuse outbox/notification service once delivery is configured. |
| Analytics/history | PARTIALLY IMPLEMENTED | `successful_payments_count`; `GET /v1/payments`; `src/features/payment-links/PaymentLinkDetail.tsx` | Count only; no link attempts/history, collected totals or link analytics. | First expose paginated link payments and totals derived from persisted records. |

### Payment Links workflow trace

1. Merchant routes require session/API-key authentication and `payments.links:manage`; create also uses payment-creation operational control.
2. Creation stores the link and returns a frontend URL containing the random token. Link/idempotency writes are currently not one transaction.
3. Public checkout reads amount, currency and description from the database. Submit accepts no amount and passes the persisted values to `initiateCheckout`.
4. `initiateCheckout` persists payment, attempt, event and idempotency response before provider I/O, reserves limited capacity and avoids blind retries after uncertain outcomes.
5. Verified provider processing updates payment state/events, calls the trusted ledger poster, and increments link success count only when a new ledger posting is created.
6. Merchant UI lists and disables links but lacks link-specific payment history and complete lifecycle controls.

## 4. Digital Invoices evidence table

| Feature | Current status | Evidence (file, function, route or migration) | Gap | Recommendation |
|---|---|---|---|---|
| Invoice entity/migrations | NOT IMPLEMENTED | No invoice table/migration in `server/migrations`; no invoice service in `server/src` | No invoice aggregate or line-item persistence. | Add forward-only migrations after current sequence. |
| Invoice numbering | NOT IMPLEMENTED | No number generator, uniqueness constraint or invoice API found | No merchant-scoped numbering. | Allocate transactionally; unique `(merchant_id, invoice_number)`. |
| Merchant create/edit/issue | NOT IMPLEMENTED | No invoice route/service/page; no invoice paths in `server/openapi/giantpay-v1.yaml` | No workflow. | Add draft/edit/issue/cancel with validated transitions. |
| Customer/billing details | PARTIALLY IMPLEMENTED | Checkout `customerSchema`, payment `customer jsonb`; optional link customer reference | No invoice recipient snapshot, address or immutable issued record. | Store validated recipient snapshot on invoice. |
| Line items | NOT IMPLEMENTED | No item table/schema/UI | No description, quantity, unit amount or line total. | Persist bounded quantities and unit minor amounts; compute on server. |
| Quantity, fees, totals | PARTIALLY IMPLEMENTED | Payment fields `gross_minor`, `fee_minor`, `tax_minor`; `money()` | Payment amounts are not invoice calculations. | Recompute line/subtotal/total in integer minor units; separate processor fees. |
| Currency | PARTIALLY IMPLEMENTED | Currency columns on links/payments; provider checks on submit | No invoice/provider currency policy; link-create validation is syntactic. | Validate supported currency and preserve issued currency. |
| Tax support | NOT IMPLEMENTED | No invoice tax model/rules found | No basis for safe calculation or compliance claims. | Exclude tax calculation/compliance from MVP. |
| Due dates | NOT IMPLEMENTED | No invoice due date; link expiry is unrelated | No overdue logic. | Add due timestamp; derive overdue for issued/unpaid invoices. |
| Draft/issued/paid/overdue/cancelled | NOT IMPLEMENTED | No invoice state machine; payment states are separate | No invoice transitions/history. | Define states and append-only invoice events. |
| Invoice/payment-link relation | NOT IMPLEMENTED | `payments.payment_link_id` relates only to `payment_links` | No invoice FK or provenance. | Explicit invoice-link relation and retain payment provenance. |
| Public invoice page | NOT IMPLEMENTED | Checkout token route only; no invoice route | No safe invoice view. | Separate random public token and minimal issued fields. |
| PDF | NOT IMPLEMENTED | No invoice PDF service/template/route found | No generated document. | Start with printable HTML; decide PDF retention/storage later. |
| Email/SMTP | PARTIALLY IMPLEMENTED | Generic outbox/notification modules and migrations; notification preferences report external delivery unavailable | No invoice template, recipient send workflow or verified SMTP delivery. | Add via outbox only after sender and delivery configuration are verified. |
| Reminders | NOT IMPLEMENTED | No invoice scheduler/template/job found | No due-date reminder behavior. | Defer beyond MVP. |
| Payment reconciliation | PARTIALLY IMPLEMENTED | Verified payments, recovery, events and ledger exist; no invoice update | No invoice paid/partial state. | Update invoice only with verified successful payment and ledger posting in the trusted transaction. |
| Invoice history/reporting | NOT IMPLEMENTED | No invoice list/report/history; generic payment reporting only | No invoice aging or lifecycle history. | Add merchant-scoped list and event history; defer aging/export. |

Search matches such as “invoice number” in customer-reference help text, demo labels, scan-to-pay examples and marketing copy are not an invoice workflow.

## 5. Reusable infrastructure and constraints

| Area | Evidence | Reuse/constraint |
|---|---|---|
| Authentication/authorization | `server/src/security.ts`, `requirePermission`, merchant-bound actor, API-key scopes, CSRF/origin checks | Scope all merchant and child-resource reads/writes; use dedicated permissions. |
| PostgreSQL/migrations | `server/src/migrationRunner.ts`, ordered SQL migrations/checksums | Add forward-only numbered migrations; do not rewrite applied history. |
| Checkout | `/v1/checkout/:token`; `src/features/checkout/CheckoutFlow.tsx` | Keep one checkout path and bind amount/currency to stored server values. |
| Payment intent/attempt | `server/src/payments/initiateCheckout.ts`; payment, attempt and event tables | Reuse durable intent, capacity reservation and idempotency. |
| Providers | `server/src/providers/*`, provider-specific routes and status enquiry | Derive supported methods from configured provider. Flutterwave code documents Malawi MWK CARD and MOBILE_MONEY subject to account approval; OneKhusa code is MWK mobile money. Sandbox options do not prove production availability. |
| Webhooks/recovery | `server/src/payments/webhookProcessor.ts`, provider routes and recovery workers | Maintain verified, deduplicated transitions; redirects/acceptance are not success. |
| Ledger | `server/src/ledger/ledgerService.ts`, `postSuccessfulPayment` | Use the single trusted poster; do not duplicate ledger behavior. |
| Audit | `server/migrations/009_reporting_operations.sql`, `027_append_only_audit_truncate.sql`; payment transition audit events | Inspected link create/disable route has no corresponding lifecycle audit event. Add transactional audit events; never alter/delete history. |
| Notifications | `server/src/notifications/*`, notification/outbox migrations, developer webhooks | Infrastructure exists; external delivery is unavailable in current preference response. |
| Frontend | `src/app/router/router.tsx`, `src/app/router/navigation.ts`, payment-link pages/forms/API/query hooks | Reuse route guards, shared dashboard components, API client, query invalidation and copy/share patterns. |
| OpenAPI | `server/openapi/giantpay-v1.yaml` | Add all Stage 2E routes, schemas and error/state contracts. |
| Rate limiting | Global IP limit in `server/src/app.ts`; per-merchant mutation limit in `server/src/security.ts`; production requires distributed store | Public endpoints mainly share global IP budget. Add dedicated token/IP policy and remain fail-closed if limiter storage fails. |

Core payment-link routes currently live inline in the large Fastify `server/src/app.ts`, while newer areas use route modules. Stage 2E.1 may extract focused routes if it preserves current contracts and security behavior.

## 6. Security and financial risks

1. **Create idempotency:** no fingerprint and separate writes allow key reuse with different payload and a same-key race. Resolve before expanding link mutations or invoice issuance.
2. **Effective status:** public GET may say READY after capacity exhaustion; merchant output may say ACTIVE after expiry/consumption. One state calculation should govern list, detail, view and submit.
3. **Provider compatibility:** a three-letter currency is not proof of provider support. Do not show static methods unsupported by configured production provider.
4. **Public response minimization:** status is reference-addressed but includes merchantReference. Expose only fields needed for payer confirmation.
5. **Public abuse:** strong token entropy and global IP limiting exist; add dedicated token/IP budgets and abuse telemetry.
6. **Amount integrity:** current checkout binds amount/currency to DB. Keep browser totals informational; calculate invoice totals server-side.
7. **Uncertain outcomes:** preserve durable PROCESSING/PENDING states, authoritative enquiry, recovery and idempotent ledger posting; never treat provider acceptance alone as success.
8. **Invoice races:** define partial/overpayment policy and lock invoice capacity to prevent multiple successful charges.
9. **Tenant isolation:** merchant endpoints, child history and PDF access need tenant checks. Public tokens should reveal only issued public fields.
10. **Lifecycle audit:** record actor, time and reason for material changes; retain append-only audit/payment history.
11. **Future documents:** PDFs/attachments need private storage, expiring access, retention controls and safe document handling.
12. **Production unknowns:** provider credentials/account approval, SMTP, DNS/TLS and deployment configuration were neither inspected nor contacted.

No application or security-control changes were made.

## 7. Proposed Stage 2E architecture

### Payment Links backend

- Preserve `payment_links` and existing checkout contracts where feasible.
- Validate future expiry, amount bounds, provider-supported currency, reusable capacity, redirect URL policy and transitions.
- Make link/idempotency creation atomic and payload-bound with canonical fingerprint and merchant-scoped key.
- Define ACTIVE, DISABLED, EXPIRED and EXHAUSTED effective states consistently.
- Add merchant-scoped link history from existing `payments`/`payment_events`.
- Write lifecycle audit events in the same transaction as state changes.
- Keep initiation, provider verification, recovery and ledger posting in existing services.

### Digital Invoices backend

Add migrations for invoice, line items and append-only invoice events. Suggested invoice fields: ID, merchant ID, merchant-scoped number, state, currency, recipient snapshot, issue/due timestamps, subtotal/tax/total minor amounts, linked payment-link ID, version and timestamps. Line items should store position, description, bounded quantity, unit minor amount and server-computed total. Add tenant-safe foreign keys, unique `(merchant_id, invoice_number)`, positive quantity/nonnegative total checks and explicit state constraints.

Assign/lock invoice number on issue. Draft edits use version checks; issued data is an immutable snapshot. Do not silently edit an issued invoice; define cancellation/credit behavior explicitly. MVP excludes tax calculation and tax-compliance claims.

Suggested merchant API: `POST/GET /v1/invoices`; `GET/PATCH /v1/invoices/:id` (draft only, version checked); `POST /v1/invoices/:id/issue`; `POST /v1/invoices/:id/cancel`; and a paginated invoice payment/history view. Suggested public API: `GET /v1/public/invoices/:token`, exposing minimal issued fields. Issue should associate exactly one fixed-amount link; payment uses existing checkout. Mark paid only with verified successful payment and ledger posting. Partial payment is out of MVP unless separately designed.

## 8. Proposed frontend architecture and UX

### Payment Links

- List with search, status filters, amount/currency, expiry, success count and pagination.
- Fixed-amount creation with description, optional reference/expiry and one-time/reusable choice.
- Detail with effective status, copy/share/open checkout, disable and payment-attempt history.
- Public checkout keeps amount read-only and shows only backend-supported methods.
- Reuse current route guards, API service, TanStack Query hooks, checkout and shared dashboard components.

### Digital Invoices

- Invoice list with Draft, Issued, Paid, Overdue and Cancelled filters.
- Draft form for customer details, line items, currency and due date; show server-calculated totals.
- Preview/issue review with immutable number, amount and due date.
- Detail with public share link, payment action, state/history and linked payment records.
- Public invoice view renders only safe issued data and sends payment to existing checkout.
- Start with responsive printable HTML. PDF, email attachments, reminders, exports and tax workflows follow only after requirements/configuration are verified.

Supplied screenshots are visual references only and do not establish repository functionality or provider integrations.

## 9. Recommended implementation sequence

1. **Stage 2E.0 — Audit:** this report.
2. **Stage 2E.1 — Payment Links backend:** lifecycle/status correctness, idempotency, currency/expiry validation, audit events, history API, public-state/rate-limit hardening, OpenAPI and isolated integration coverage.
3. **Stage 2E.2 — Merchant dashboard:** create/list/detail, copy/share, disable, effective status and per-link payment history.
4. **Stage 2E.3 — Digital Invoices:** schema/state model, server-calculated totals, issue-to-fixed-link association, public view, dashboard and verified payment reconciliation.
5. **Stage 2E.4 — Testing/release verification:** disposable PostgreSQL/Redis migrations; unit/integration/API/browser tests; tenant/security/race/idempotency/webhook/ledger regression; isolated builds and release evidence.

Do not add subscriptions, automatic payouts or tax-compliance claims to MVP.

## 10. Testing strategy

No tests were run for this read-only audit. Stage 2E.4 should use disposable PostgreSQL and Redis only and cover:

- Migration from candidate baseline, constraints and migration checksum/order.
- Merchant A/B isolation for all routes and public tokens.
- Amount/currency/expiry/line quantity/total/number/state validation.
- Same-key same-payload replay, changed-payload conflict and concurrent create/issue races.
- One-time/reusable concurrency with pending, failed, timeout, recovery and success states.
- Disabled/expired/exhausted behavior, safe public response and per-IP/token limits.
- Browser amount tampering ignored and invoice totals recomputed.
- Duplicate/invalid webhooks, provider status enquiry, uncertain recovery, single ledger posting, invoice paid transition and outbox consistency.
- Draft version conflict, issue immutability, cancel and append-only audit behavior.
- Mocked UI tests plus API-backed integration/browser tests; mocks alone do not prove provider or ledger behavior.
- OpenAPI contract validation and isolated front/backend builds.

## 11. Production integration dependencies

Separately verify before release: provider account/currency/channel approval, callback/webhook configuration and secrets; production PostgreSQL migration/backup plan and Redis distributed limiter; public domain/TLS/trusted proxies/origins/redirect policy; verified SMTP sender and delivery monitoring if email is enabled; private document storage/retention if PDFs are enabled; refund/dispute/reconciliation and invoice cancellation semantics; merchant permissions, audit retention and customer-data privacy requirements. None were contacted or verified in this audit.

## 12. MVP acceptance criteria

### Payment Links

- Merchant creates fixed one-time/reusable links with optional description, reference and future expiry.
- Backend validates supported currency/provider, amount/capacity and transitions.
- Create is atomic and payload-fingerprint idempotent.
- Tenant ownership enforced across all merchant/history endpoints.
- Public checkout uses stored amount/currency and consistently rejects disabled, expired or exhausted links.
- Success requires authoritative verification and is posted once through existing ledger flow.
- Merchant copies/shares links and inspects effective state and payment history.
- Lifecycle is audited/rate-limited; OpenAPI and isolated tests cover behavior.

### Digital Invoices

- Merchant creates/edits drafts with customer and line items; backend calculates minor-unit totals.
- Numbers are unique per merchant and allocated safely at issue; issued data is immutable.
- Due date/currency validated; MVP makes no tax-compliance claim.
- Issue creates/associates one fixed-amount link and public invoice token.
- Payer views the issued invoice and pays through existing checkout.
- Invoice becomes Paid only after authoritative verification and idempotent ledger posting; duplicate callbacks do not duplicate records.
- Merchant sees state, payment and audit history; cross-merchant access is denied.
- Public view excludes private data; email/PDF is claimed only after delivery is implemented and verified.

## 13. Final audit disposition

**Audit result: PASS for read-only discovery and architecture recommendation.** Payment Links can be extended on existing checkout/financial controls. Digital Invoices require a new model and workflow. Link-create idempotency and inconsistent state display are confirmed gaps to resolve before broadening use. Production provider capability, external delivery and deployment readiness remain **NEEDS MANUAL REVIEW**.

Next stage in the supplied sequence is **Stage 2E.1 — Payment Links backend**, only after approval. This report does not begin that work.
