# GiantPay Platform Completion Checklist

**Baseline reviewed:** 2026-12-09
**Repository baseline:** `origin/main` at `3c2662423dae1a3aefc109fb561c5fffec13df7e`
**Purpose:** Track the complete payment-platform proposal using repository evidence. A route or screen alone does not count as a verified integration.

## Status key

- [x] Implemented in the repository and covered by automated checks.
- [~] Partially implemented, sandbox-only, or awaiting production configuration/acceptance.
- [ ] Not implemented in the current baseline.
- [?] Requires provider, commercial, operational, or production evidence.

## 1. Architecture and provider inventory

- [x] React/TypeScript merchant and staff frontends, Fastify/TypeScript API, PostgreSQL persistence, Redis-backed production rate limits, versioned migrations, and OpenAPI contract are present.
- [x] Pay-in provider contract and provider selection exist for the internal sandbox, Flutterwave, and OneKhusa.
- [~] Provider selection is a deployment-wide setting. There is no merchant-level provider/channel registry, routing policy, configuration dashboard, or failover health-routing system.
- [~] Credentials are environment or mounted secrets; provider health/availability is observable operationally, but merchant-managed provider configuration is not implemented.
- [x] A payout provider interface/adapter is separate from the collection adapter. It is OneKhusa-only and intentionally sandbox-only; there is not yet a general provider registry.
- [ ] Provider selection across multiple live pay-in providers by currency, channel, limits, and availability.

## 2. Pay-in and checkout

- [x] Payment links, hosted checkout, payment intent persistence, idempotency, payment status, QR scan-to-pay, payment events, provider webhook verification, and merchant payment history exist.
- [x] Successful verified payments post through the shared immutable double-entry ledger; payment recovery uses a leased worker and does not blindly create a second charge.
- [~] OneKhusa pay-in is mobile-money push only; real production OneKhusa collections are rejected by configuration.
- [~] Flutterwave integration is present, but provider selection rejects live credentials. Production collection readiness is therefore not established.
- [~] Sandbox pay-in supports synthetic channels. Sandbox coverage does not establish bank, card-network, or mobile-network production access.
- [ ] Direct bank transfer collection adapter and separately verified provider-specific channel support.
- [ ] PayPal adapter; no PayPal integration or account evidence found.
- [ ] Documented customer-facing digital invoice workflow and invoice-to-payment lifecycle.
- [~] Payment-link dashboard now shows link-scoped payment history, status, amount, method, and dates; fixed-amount links remain the implemented mode.

## 3. OneKhusa payout capability and integration

- [x] Official documentation describes single disbursements to bank accounts and mobile wallets at `POST /disbursements/single/add`, with bearer authentication and `X-Idempotency-Key`.
- [x] Official documentation describes single payout status inquiry, and `payout.success`, `payout.failed`, and `payout.reversed` webhook events signed with event-specific HMAC-SHA512 secrets.
- [x] Official documentation describes batch disbursements, a separate approval/transfer lifecycle, and chunked payout webhooks.
- [~] OneKhusa single-payout adapter, persistence, merchant API/history, finance investigation views, and signed webhook processing are implemented. Bulk payout and OneKhusa account acceptance remain outstanding.
- [~] Payout-specific credentials, sandbox-only endpoint selection, event-specific webhook secrets, connector allowlist, platform fee expense treatment, and explicit limits are implemented. No merchant fee tariff is configured.
- [~] Beneficiary account numbers are encrypted at rest and masked in API/UI views. Reusable beneficiary management and offline validation by connector institution are not implemented.
- [~] Payout reservation, available-balance checks, failure release, successful settlement, and reversal postings are implemented; new database-backed ledger tests require CI because the local test DB/Docker service is unavailable.
- [~] Merchant maker/checker permissions are separated. OneKhusa's 2/4/6-eye workflows are modeled separately; exact account workflow and operator identities need provider confirmation.
- [~] An uncertain payout can be status-checked by source/provider reference; refresh never resubmits. Automated recovery worker and production operational runbook are still missing.
- [ ] Single payout sandbox acceptance using the merchant's actual sandbox account, configured connector IDs, and signed callback capture.
- [ ] Bulk payouts. Keep separate from single payouts because the provider documents a staged, potentially irreversible transfer process.
- [?] OneKhusa sandbox and production account access, settlement bank account, connector IDs, limits, fee schedule, authorization-eye workflow, webhook registration, KYC, and live payout activation.

## 4. Other provider capability matrix

| Provider | Pay-in | Pay-out | Verified in code | Current readiness / evidence needed |
|---|---|---|---|---|
| GiantPay sandbox | Synthetic channels | None | Deterministic test provider and CI fixtures | Test-only; never evidence of provider settlement |
| OneKhusa | Mobile-money push; sandbox configuration only | Public docs describe single and batch bank/MNO disbursements | Collection adapter plus sandbox-only single-payout adapter | Obtain sandbox credentials, active settlement account, exact connector IDs, fee/limits and workflow settings; production approval remains external |
| Flutterwave | Card collection adapter | Not implemented | Live key rejected by provider registry | Verify contracted account, production credentials, supported country/currency, settlement and any separate disbursement product before implementing |
| TNM Mpamba | Via configured OneKhusa collection connector | Via OneKhusa only if account/connector is approved | Existing collection connector mapping; no independent TNM adapter | Confirm account-specific IDs and payout availability with OneKhusa/MNO |
| Airtel Money | Via configured OneKhusa collection connector | Via OneKhusa only if account/connector is approved | Existing collection connector mapping; no independent Airtel adapter | Confirm account-specific IDs and payout availability with OneKhusa/MNO |
| Banks / card networks | Sandbox channels and provider-dependent collection code | No direct bank payout adapter; OneKhusa docs describe bank disbursement connectors | No bank account validation or direct bank rail adapter | Verify exact institution/connector, account formats, payout access, limits and settlement rules |
| PayPal / other gateways | Not implemented | Not implemented | No adapter or credentials found | Do not advertise or route until provider-specific documentation, approval and tests exist |

## 5. Merchant wallet, ledger, settlement, and reconciliation

- [x] Immutable journal entries and postings enforce balanced double-entry accounting; verified pay-ins and provider reversals use centralized ledger services.
- [x] Merchant ledger entry and balance reads exist, and reports/settlement/reconciliation records are available.
- [~] Payout reservation and pending liability account now exist; the general settlement summary still needs a reconciled withdrawable wallet presentation.
- [~] Dashboard settlement summary currently reports `available: 0`; it does not expose a reconciled withdrawable wallet balance.
- [~] Settlement and reconciliation workflows are explicitly sandbox-oriented and use sandbox provider records; external bank/provider source ingestion and live settlement are not established.
- [~] Payout holds, provider fee expense accounting, failed payout release, and payout reversal postings are implemented.
- [~] Ledger integration tests cover reservation, settlement, fee, release, and reversal, but have not yet run locally against PostgreSQL; CI must establish pass status.

## 6. Refunds, disputes, and transaction lifecycle

- [x] Refund request and approval workflow, payment reversal handling, disputes/chargeback review, and audit history exist.
- [~] Flutterwave and OneKhusa provider refund execution methods explicitly throw “not implemented”; an internal refund decision must not be represented as a completed provider refund.
- [ ] Provider-confirmed refund execution and refund status reconciliation for each provider that contractually supports it.
- [~] Payouts use a separate persisted state model for internal approval, provider review/approval, processing, uncertain outcomes, success, failure, rejection, and reversal; retry/recovery automation remains incomplete.

## 7. Merchant dashboard and developer API

- [x] Merchant dashboard, payment transaction history, payment links, QR scan-to-pay, API-key management, webhook management, reports, reconciliation, and team/role controls exist.
- [x] Payment-link details include paginated payments as of the current development work.
- [~] Public disbursement documentation still needs a consistency pass; backend OpenAPI and a OneKhusa payout setup guide now describe implemented routes.
- [~] Merchant payout request, status/history, available-balance reservation and masked beneficiary details are integrated; saved beneficiary management remains missing.
- [~] Provider fees are returned only after successful confirmation; no fee quote or merchant tariff exists, so the UI does not invent a pre-confirmation estimate.
- [~] Admin payout monitoring and investigation are integrated read-only. Central provider configuration and payout operations controls remain missing.

## 8. Security, permissions, and external integrations

- [x] Merchant/staff session boundaries, permissions, MFA for staff, CSRF/origin controls, rate limits, idempotency, webhook signature checks, tenant scoping, audit events, and outbound webhook SSRF controls exist.
- [~] Secure KYC/KYB storage and scanner interfaces fail closed when unconfigured; production storage, encryption-key lifecycle, scanner, retention, and restore are not connected/verified.
- [~] Email delivery is disabled by default; SMTP configuration and real delivery acceptance are outstanding. SMS provider is not configured.
- [~] Payout-specific read/request/approve/review permissions, maker/checker approvals, limits, audit events, and masked finance reporting are implemented. Step-up authentication, suspicious-activity controls, and beneficiary management remain outstanding.
- [?] Production secrets, callback URLs, TLS/DNS, backups and restores, monitoring alerts, incident drills, legal/commercial activation, and regulatory obligations.

## 9. Tests, release gates, and evidence

- [x] GitHub frontend and backend CI run audit, typecheck/lint/tests/build; backend CI uses PostgreSQL/Redis and API browser acceptance.
- [x] The current main commit has passing pull-request checks and passing merge-commit CI.
- [~] Provider adapter tests are synthetic/injected. No real OneKhusa payout sandbox transaction or provider callback capture is evidenced.
- [~] Added provider adapter, exact-body signature, and payout ledger tests. Database-backed ledger and full API/browser acceptance still require CI confirmation; real provider sandbox acceptance remains external.
- [ ] Sandbox release evidence: record provider sandbox account and settlement account, approved connector IDs and beneficiary format, fees and limits, 2/4/6-eye workflow, event-specific webhook secrets and callback capture, source/provider reference mapping, status inquiry result, and payout receipt. Attach redacted evidence and keep production configuration disabled.
- [x] No deployment or live collection/payout activation is part of this checklist; production use requires confirmed provider activation and separate authorization.

## 10. Implementation sequence

1. [x] Audit the existing architecture and record verified boundaries in this checklist.
2. [x] Add a dedicated OneKhusa single-payout provider adapter and strict sandbox-only configuration; production payout execution stays disabled.
3. [x] Add payout request/reservation schema, append-only event and webhook receipts, audit history, and balanced payout hold/settlement/release/reversal ledger entries.
4. [x] Add merchant payout APIs with role permissions, independent approval, idempotency, explicit limits, and no resubmission after uncertain outcomes.
5. [x] Add signature-verified OneKhusa payout webhook processing and duplicate receipt protection.
6. [~] Add manual status inquiry/reconciliation that resolves provider references and never resubmits; automated recovery worker remains future work.
7. [x] Add merchant and finance views, history, notifications, developer webhooks, audit evidence, and OpenAPI documentation.
8. [~] Local backend/frontend typechecks and mocked provider tests have passed; migration/integration CI and provider-account sandbox acceptance remain required before claiming completion.
9. [x] Keep bulk payouts, other providers, production activation, deployment, and live transactions as separate gated milestones.

## Official OneKhusa references reviewed

- [Single disbursement create](https://docs.onekhusa.com/api-reference/disbursements/single-add)
- [Single disbursement status inquiry](https://docs.onekhusa.com/api-reference/disbursements/single-getTransaction)
- [OneKhusa transaction status codes](https://dev.docs.onekhusa.com/api-reference/get-started/transaction-statuses)
- [Single disbursement webhooks](https://docs.onekhusa.com/api-reference/webhooks/single-disbursement-webhook-payout)
- [Webhook signature verification](https://dev.docs.onekhusa.com/api-reference/webhooks/verify-webhook)
- [Batch disbursement workflow](https://dev.docs.onekhusa.com/api-reference/disbursements/introduction)
- [Sandbox and production environments](https://dev.docs.onekhusa.com/api-reference/get-started/introduction)
