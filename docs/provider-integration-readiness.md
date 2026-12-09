# Provider integration readiness

## Current boundary

OneKhusa is integrated as a sandbox-only mobile-money push provider alongside the deterministic sandbox adapter. OneKhusa production collections remain rejected by configuration. Live provider contracts, credentials, settlement setup, certification, and payout API access are not configured. No live endpoint or production behavior is inferred while commercial access remains pending.

The OneKhusa callback implementation checks signed raw-body HMACs, compares the callback amount with the durable intent, resolves both published reference fields, records provider reversals in the ledger, and acknowledges successful callbacks with HTTP 200. A real signed sandbox capture is still required to confirm which reference field contains the submitted reference. Synthetic signed fixtures do not satisfy that acceptance requirement.

Automatic inquiry recovery is available for OneKhusa when `PAYMENT_RECOVERY_ENABLED=true` and the reconciliation worker is running. It only applies an inquiry result after matching the submitted reference, amount, and currency. Provider initiated refunds remain disabled: the public OneKhusa documentation located for this integration only describes a sandbox reversal simulator, not an approved production refund endpoint or its operational requirements.

Confirmed public pricing is 3% per successful Airtel Money, TNM Mpamba, or card collection and 2% per successful bank-transfer collection. Account setup and monthly platform fees are free. Failed payments create no fee revenue. Provider commercial costs and tax treatment remain separate confirmations.

## Activation prerequisites

- Approved provider contracts and authoritative API specifications.
- Separate sandbox and production credentials held outside source control.
- Authenticated callback/signature and replay-protection requirements.
- Provider-specific status, retry, timeout, reversal, refund, and reconciliation semantics.
- OneKhusa provider approval, production credentials and endpoint confirmation, settlement setup, and a verified signed sandbox callback capture covering success, failure, reversal, reference mapping, and amount mapping.
- A documented and approved live OneKhusa refund/reversal endpoint before enabling provider refund execution; the sandbox simulator must not be used for live funds.
- Operational ownership, monitoring, incident response, and certification evidence.
- Regulatory and legal approval for the intended service and customer data.

Until every applicable prerequisite is verified, `PAYMENT_PROVIDER=sandbox` and `REAL_PAYOUTS_ENABLED=false` remain mandatory.

## Payout capability evidence (reviewed 2026-12-09)

| Provider / rail | What official sources establish | Local implementation and actual test evidence | Remaining evidence needed |
|---|---|---|---|
| OneKhusa single payout | Official [single disbursement](https://docs.onekhusa.com/api-reference/disbursements/single-add), [authorization overview](https://docs.onekhusa.com/api-reference/disbursements/overview), [fee calculation](https://docs.onekhusa.com/api-reference/merchants/fee-calculation) and [payout webhook](https://docs.onekhusa.com/api-reference/webhooks/single-disbursement-webhook-payout) docs describe bank/mobile-wallet payouts, 2/4/6-eye approvals, status inquiry and signed payout events. The fee calculator is display-only and warns not to add calculated fees to the submitted payout amount. The current changelog replaces `channelType` with `transactionCode` (`MBA`/`MMW`). | Sandbox-only adapter, inquiry-only scheduled recovery, manual status refresh, webhook HMAC and ledger lifecycle exist. Merchant fee preview, saved encrypted beneficiaries and ledger reservation reconciliation are implemented in this branch. Provider calls are still mocked in automated tests; no authenticated sandbox transaction has been executed. | Approved sandbox credentials/account, connector IDs and authorization setup, registered webhook URL/secrets, funded active merchant account and a provider-observed lifecycle. Confirm the account-level fee deduction rule and the fee quote values against the account dashboard. |
| OneKhusa bulk payout | Official [batch upload](https://docs.onekhusa.com/api-reference/disbursements/batch-addFile), [batch lifecycle](https://dev.docs.onekhusa.com/api-reference/disbursements/introduction) and [batch payout webhooks](https://docs.onekhusa.com/api-reference/webhooks/disbursement-webhook-batch-transfer) describe XLSX/CSV and JSON uploads, asynchronous validation, separate transfer/approval paths, 2/4/6-eye flows, item callbacks in chunks and no undo once funds transfer. | Not implemented or tested. See the separate design plan at `server/docs/onekhusa-bulk-payout-plan.md`. | Sandbox access, authoritative JSON schema/limits, exact review/transfer/status endpoints and idempotency behavior, webhook delivery contract, per-item fee and reversal semantics. |
| Direct Airtel Money Malawi | [Airtel Africa's developer portal](https://developers.airtel.africa/) publishes Airtel Money APIs, but public evidence reviewed here does not establish a Malawi outbound-disbursement product, its eligibility, or current API contract. | No direct Airtel connector. An Airtel connector exposed by OneKhusa remains a OneKhusa integration. | Airtel Malawi confirmation of outbound merchant API availability, onboarding/contract, current API docs, sandbox credentials, limits, fees and callback signature contract. |
| Direct TNM Mpamba | No official public developer payout specification or sandbox documentation was found on [TNM Malawi's public site](https://www.tnm.co.mw/) during this review. | No direct TNM connector. A TNM connector exposed by OneKhusa remains a OneKhusa integration. | Written TNM confirmation of direct payout API availability, onboarding/contract, API docs, sandbox credentials, limits, fees and callback contract. |
| Direct Malawi banks | No direct bank integration is present; availability and API access vary by bank and payment network. OneKhusa's bank connectors do not establish direct bank API access. | No direct bank adapter or provider-level test. | Identify target banks and obtain each bank/network's merchant transfer API, sandbox, settlement/reconciliation, security and commercial requirements. |
| Flutterwave transfers | Official [transfer API](https://developer.flutterwave.com/api/transfers/create-a-transfer), [bank payout countries](https://developer.flutterwave.com/docs/payout-outflow/bank-account-transfer) and [payout overview](https://developer.flutterwave.com/docs/payout-outflow/introduction) include MWK bank transfers for Malawi. Payout enablement, IP allowlisting, funding, recipient/bank codes and transfer API permissions are account-level prerequisites. Flutterwave's country payout table marks Malawi mobile-money payouts unavailable. | This branch has no Flutterwave payout adapter or payout test. Existing Flutterwave payment/recovery support is not proof of transfer capability. | Confirm the GiantPay account's Malawi/MWK transfer access, sandbox/live permissions, fees, limits, funding wallet, callback verification, reconciliation and exact available bank routes. Do not claim Malawi mobile-money payout support. |
| PayPal Payouts | Official [PayPal Payouts API](https://developer.paypal.com/api/payouts) requires a sandbox and funded verified business account, OAuth access token, unique `sender_batch_id`/`PayPal-Request-Id`, status tracking/webhooks and country/currency review. PayPal Payouts targets PayPal/Venmo recipients. | No PayPal integration or API calls in GiantPay. | Confirm PayPal business availability and payouts access for GiantPay's legal entity, supported source/destination currencies and recipient locations (including Malawi), fees, limits, compliance and live approval. |

Actual provider test results at this review: **none**. Mocked adapter and signed-fixture tests are software verification only and are not provider acceptance evidence.

## Onboarding evidence storage design

No approved binary evidence store or malware-scanning service is configured. The development foundation now has authenticated upload/download routes, persistent quarantine state, an injectable private store, and a mandatory scanner interface. In `secure_binary` mode the upload route returns `503 EVIDENCE_SERVICE_UNAVAILABLE` unless both adapters are supplied and never downgrades. `sandbox_metadata` is restricted to sandbox deployments and records only client-computed metadata as `HISTORICAL_METADATA`; it may support internal sandbox review but cannot activate production or imply that a document was uploaded, stored, scanned, authentic, or verified.

Activation must provide and verify:

1. Tenant-scoped authorization before upload initiation, completion, or download.
2. Private encrypted object storage outside every public document root, using opaque references rather than user-controlled paths.
3. Server-side allowlisted media-type, extension, size, magic-byte, digest, and filename validation (PDF/JPEG/PNG, maximum 10 MiB under the current contract).
4. Quarantine on receipt and an approved malware scanner; evidence cannot become usable until a clean result is recorded.
5. Short-lived, audience-bound access or server-streamed downloads with no permanent public URL.
6. Retention, deletion, legal-hold, residency, backup, recovery, and audit policies approved before activation.
7. Idempotent completion, digest verification, orphan cleanup, bounded retry, and safe failure states.
8. Separate least-privilege service credentials supplied through private configuration, never logs, frontend variables, source control, or API responses.

Required configuration names should be finalized only with the selected provider. At minimum the runtime will need a private endpoint/region, bucket or container identifier, upload/download signing identity, encryption-key reference, scanner/quarantine integration, maximum size, allowed content types, access TTL, and retention policy identifier. Selecting or purchasing that service is outside this milestone.
