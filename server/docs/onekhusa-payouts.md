# OneKhusa single payout integration

## Implemented scope

GiantPay exposes single payout requests through `POST /v1/payouts`. Requests reserve the merchant's available `MWK` ledger balance and wait for a separate merchant approver. OneKhusa execution is behind `ONEKHUSA_PAYOUTS_ENABLED`, defaults off, and is restricted by configuration to its documented sandbox base URL. Production execution is rejected by configuration.

The adapter implements the documented OneKhusa routes:

- `POST /account/getAccessToken`
- `POST /disbursements/single/add`
- `POST /disbursements/single/getTransaction`
- `POST /disbursements/single/getTransactions` for source-reference recovery
- `PUT /disbursements/single/review`
- `PUT /disbursements/single/approve`

OneKhusa calls the workflows 2-eye (initiator), 4-eye (initiator and approver), or 6-eye (initiator, reviewer, approver), but its API `levelNumber` values are **1**, **2**, and **3** respectively. GiantPay configures the numeric API value, not the eye-count label. GiantPay always requires its own independent merchant approval before it submits a payout. For OneKhusa level 2, that approver performs the provider approval too. For level 3, the first approver reviews and a separate merchant user performs OneKhusa's final approval. A verified provider callback or status response, rather than API acceptance, establishes a final payout result.

## Configuration

Copy values from the merchant's approved OneKhusa sandbox account into environment variables or mounted secrets. Do not copy example credentials into production.

| Variable | Purpose |
|---|---|
| `ONEKHUSA_PAYOUTS_ENABLED` | Explicit opt-in; defaults to `false` |
| `ONEKHUSA_PAYOUT_RECOVERY_ENABLED` | Enable the reconciliation worker's inquiry-only recovery; defaults to `false` and requires payout sandbox configuration |
| `ONEKHUSA_PAYOUT_BASE_URL` | Must be `https://api.onekhusa.com/sandbox/v1` |
| `ONEKHUSA_API_KEY`, `ONEKHUSA_API_SECRET` | OneKhusa sandbox credentials |
| `ONEKHUSA_ORGANISATION_ID`, `ONEKHUSA_MERCHANT_ACCOUNT_NUMBER` | Approved organisation and merchant account |
| `ONEKHUSA_PAYOUT_AUTH_LEVEL` | OneKhusa API `levelNumber`: `1` (initiator only), `2` (initiator and approver), or `3` (initiator, reviewer, approver) |
| `ONEKHUSA_PAYOUT_FEE_DEDUCTION_RULE` | Confirmed OneKhusa account-level disbursement fee rule: `CC` or `CM` |
| `ONEKHUSA_PAYOUT_CONNECTORS_JSON` | Explicitly approved connector allowlist, for example `[ {"id":123,"label":"Sandbox wallet","type":"MOBILE_MONEY"} ]` |
| `ONEKHUSA_PAYOUT_MAX_AMOUNT_MINOR`, `ONEKHUSA_PAYOUT_DAILY_LIMIT_MINOR` | Local risk limits in integer tambala |
| `PAYOUT_BENEFICIARY_ENCRYPTION_KEY` | Application encryption material for beneficiary account numbers |
| `ONEKHUSA_PAYOUT_WEBHOOK_SECRET_SUCCESS`, `..._FAILED`, `..._REVERSED` | Separate event secrets from the OneKhusa webhook configuration |

All listed fields other than the false-by-default flag are required before enabling the sandbox feature. Configure the source collection credentials separately if OneKhusa collections are also used. Never reuse collection connector IDs as payout connector IDs without checking the payout account's connector list.

For the hosted sandbox Compose deployment, keep the base simulator unchanged
unless an approved OneKhusa sandbox account is being tested. In that case, add
`deploy/compose.onekhusa-payouts-sandbox.yml` after `deploy/compose.sandbox.yml`.
The overlay enables only the OneKhusa sandbox payout routes, leaves automated
recovery off, and requires all limits, fees, connector allowlists, and mounted
secrets before the API starts. Never use production credentials or beneficiary
details with this overlay.

## GiantPay API

- `GET /v1/payouts/capabilities`
- `POST /v1/payouts/quote` for an exact configured GiantPay tariff plus a current OneKhusa fee estimate; this call does not create a transfer
- `GET /v1/payouts/balance` for the read-only withdrawable ledger balance and payout-reservation reconciliation
- `GET|POST /v1/payouts/beneficiaries` and `DELETE /v1/payouts/beneficiaries/{id}` for session-only, tenant-scoped saved recipients
- `POST /v1/payouts` with `Idempotency-Key`
- `GET /v1/payouts?page=1&pageSize=20`
- `GET /v1/payouts/{id}`
- `POST /v1/payouts/{id}/approve` with `Idempotency-Key`
- `POST /v1/payouts/{id}/reject` with a reason and `Idempotency-Key`
- `POST /v1/payouts/{id}/provider-approve` for the separate final approver in level 2 or level 3 workflows
- `POST /v1/payouts/{id}/refresh` with `Idempotency-Key`; this queries status and never resubmits
- `POST /v1/webhooks/providers/onekhusa/payouts`
- `GET /v1/platform/payouts` and `GET /v1/platform/payouts/{id}` for authorized finance staff

The payout account number is encrypted at rest and only the last four digits are returned. Saved beneficiaries are also tenant-scoped, encrypted, soft-deleted and session-only; stable account fingerprints are HMACs, not raw account numbers. A quoted GiantPay merchant fee is captured on the payout and reserved with the principal. `PAYOUT_MERCHANT_FEE_BPS` and `PAYOUT_MERCHANT_FEE_FIXED_MINOR` must be explicitly configured before enabling sandbox payouts; an explicit zero means an approved waiver. The account-specific fee calculator separately supplies a current OneKhusa fee estimate. The confirmed `CC` rule deducts provider fees from the payout amount, reducing the beneficiary's expected receipt; the `CM` rule charges the provider merchant account separately and records the provider cost as a platform expense. The account rule is required configuration and must match the OneKhusa merchant dashboard. Provider fees returned after success are recorded from verified status/webhook evidence. The quote endpoint uses `transactionCode=MMW` for mobile wallets and `MBA` for bank accounts per current provider documentation. Insufficient balance, connector, per-transaction, and daily-limit validation occurs before funds are reserved.

`GET /v1/payouts/balance` compares the merchant's `MERCHANT_PAYOUT_PENDING` ledger balance with the sum of payout principal plus GiantPay fee for active payout states. It is an alert/read path and never repairs ledger entries. A mismatch requires finance investigation.

## Uncertain outcomes

Provider timeouts, invalid acknowledgements, approval errors, or mismatched account references leave the payout in an investigation state with the ledger reservation held. `refresh` uses the provider transaction reference when available or the source reference otherwise. The optional reconciliation worker uses the same inquiry-only approach with a durable lease and bounded backoff; it never calls add-single, review, or approve. Mismatches and ambiguous matches remain held for finance review. No operation automatically retries a payout submission. Resolve an existing provider transaction before any manual replay.

Only a correctly HMAC-SHA512-verified OneKhusa payout event can settle or reverse a payout asynchronously. The handler verifies the exact raw request body against the event-specific secret, checks amount, currency, connector, beneficiary, source account when supplied, and provider reference, then deduplicates receipts and ledger postings transactionally.

## Verification and activation

The adapter unit tests use mocked HTTP responses and synthetic webhook signatures. They do not prove sandbox account activation, connector validity, fee behavior, webhook delivery, or real disbursement. A real sandbox acceptance requires OneKhusa credentials, a funded active sandbox merchant account, an active settlement account, confirmed connectors and limits, configured 2/4/6-eye users (API levelNumber 1/2/3), registered payout webhooks and secrets, and the merchant-account fee deduction rule. It must record provider-generated references and actual signed callbacks for success, failure, reversal and recovery. At review time no payout credentials were present and no provider transaction was attempted. Production payout access, production endpoint details, KYC/approval, and transfer terms remain unverified and unavailable in this build.

Bulk payouts are not implemented. OneKhusa documents a separate staged bulk workflow with distinct review, approval and transfer operations; it must be separately audited and tested before implementation.
