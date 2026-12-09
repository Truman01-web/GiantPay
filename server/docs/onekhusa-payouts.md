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

OneKhusa describes payout authorization as 2-eye (initiator), 4-eye (initiator and approver), or 6-eye (initiator, reviewer, approver). GiantPay always requires its own independent merchant approval before it submits a payout. For OneKhusa 4-eye, that approver performs the provider approval too. For 6-eye, the first approver reviews and a third merchant user performs OneKhusa's final approval. A verified provider callback or status response, rather than API acceptance, establishes a final payout result.

## Configuration

Copy values from the merchant's approved OneKhusa sandbox account into environment variables or mounted secrets. Do not copy example credentials into production.

| Variable | Purpose |
|---|---|
| `ONEKHUSA_PAYOUTS_ENABLED` | Explicit opt-in; defaults to `false` |
| `ONEKHUSA_PAYOUT_BASE_URL` | Must be `https://api.onekhusa.com/sandbox/v1` |
| `ONEKHUSA_API_KEY`, `ONEKHUSA_API_SECRET` | OneKhusa sandbox credentials |
| `ONEKHUSA_ORGANISATION_ID`, `ONEKHUSA_MERCHANT_ACCOUNT_NUMBER` | Approved organisation and merchant account |
| `ONEKHUSA_PAYOUT_AUTH_LEVEL` | Account workflow: `2`, `4`, or `6` |
| `ONEKHUSA_PAYOUT_CONNECTORS_JSON` | Explicitly approved connector allowlist, for example `[ {"id":123,"label":"Sandbox wallet","type":"MOBILE_MONEY"} ]` |
| `ONEKHUSA_PAYOUT_MAX_AMOUNT_MINOR`, `ONEKHUSA_PAYOUT_DAILY_LIMIT_MINOR` | Local risk limits in integer tambala |
| `PAYOUT_BENEFICIARY_ENCRYPTION_KEY` | Application encryption material for beneficiary account numbers |
| `ONEKHUSA_PAYOUT_WEBHOOK_SECRET_SUCCESS`, `..._FAILED`, `..._REVERSED` | Separate event secrets from the OneKhusa webhook configuration |

All listed fields other than the false-by-default flag are required before enabling the sandbox feature. Configure the source collection credentials separately if OneKhusa collections are also used. Never reuse collection connector IDs as payout connector IDs without checking the payout account's connector list.

## GiantPay API

- `GET /v1/payouts/capabilities`
- `POST /v1/payouts` with `Idempotency-Key`
- `GET /v1/payouts?page=1&pageSize=20`
- `GET /v1/payouts/{id}`
- `POST /v1/payouts/{id}/approve` with `Idempotency-Key`
- `POST /v1/payouts/{id}/reject` with a reason and `Idempotency-Key`
- `POST /v1/payouts/{id}/provider-approve` for the last, separate 6-eye user only
- `POST /v1/payouts/{id}/refresh` with `Idempotency-Key`; this queries status and never resubmits
- `POST /v1/webhooks/providers/onekhusa/payouts`
- `GET /v1/platform/payouts` and `GET /v1/platform/payouts/{id}` for authorized finance staff

The account number is encrypted at rest and only the last four digits are returned. Provider fee is `null` until a successful provider result supplies it. The current ledger books the provider fee as a platform expense; no merchant-facing fee tariff has been configured. Insufficient balance, connector, per-transaction, and daily-limit validation occurs before funds are reserved.

## Uncertain outcomes

Provider timeouts, invalid acknowledgements, approval errors, or mismatched account references leave the payout in an investigation state with the ledger reservation held. `refresh` uses the provider transaction reference when available or the source reference otherwise. No operation automatically retries a payout submission. Resolve an existing provider transaction before any manual replay.

Only a correctly HMAC-SHA512-verified OneKhusa payout event can settle or reverse a payout asynchronously. The handler verifies the exact raw request body against the event-specific secret, checks amount, currency, connector, beneficiary, source account when supplied, and provider reference, then deduplicates receipts and ledger postings transactionally.

## Verification and activation

The adapter unit tests use mocked HTTP responses and synthetic webhook signatures. They do not prove sandbox account activation, connector validity, fee behavior, webhook delivery, or real disbursement. A real sandbox acceptance requires OneKhusa credentials, a funded active sandbox merchant account, an active settlement account, confirmed connectors and limits, configured 2/4/6-eye users, and registered payout webhooks. Production payout access, production endpoint details, KYC/approval, and transfer terms remain unverified and unavailable in this build.

Bulk payouts are not implemented. OneKhusa documents a separate staged bulk workflow with distinct review, approval and transfer operations; it must be separately audited and tested before implementation.
