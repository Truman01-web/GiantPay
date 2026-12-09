# Payout integration verification report

Review date: 2026-12-09
Checkout: `feature/onekhusa-disbursements`
Production readiness: **NOT READY**

## Work completed

- Added an account-scoped OneKhusa fee quote using the current documented transaction-code contract (`MBA` for bank and `MMW` for mobile wallet). The quote separates the configured GiantPay tariff from OneKhusa's current provider fee estimate.
- Added explicit GiantPay payout pricing in basis points plus fixed tambala. Both values must be configured before sandbox payout execution; zero is accepted only as an explicit waived tariff. Payout creation checks the quoted fee against the configured tariff and atomically reserves principal plus GiantPay fee. Fee revenue is posted only on confirmed success and reversed with a provider reversal.
- Made OneKhusa's account-level fee deduction rule (`CC` or `CM`) required configuration. The UI displays the estimated beneficiary receipt, GiantPay charge, and total merchant ledger debit. Settlement books the actual OneKhusa fee as a platform expense for `CM`; for `CC` the fee reduces the beneficiary's received amount. The provider rule remains unconfirmed for this account.
- Added reusable beneficiary create/list/remove operations. Beneficiary data is tenant-scoped, account numbers are encrypted at rest, API responses expose masked numbers only, endpoints require a merchant session, and save/remove operations are audited. Payouts may reference a saved beneficiary while retaining encrypted payout snapshots.
- Added a read-only merchant balance view that compares the merchant payable amount with active payout reservations (principal plus GiantPay fee). It reports mismatches and does not repair the ledger.
- Added an opt-in reconciliation worker with durable row leases, fencing and capped backoff. It only calls OneKhusa status inquiry/search. It never adds, reviews or approves a payout. Ambiguous, mismatched or not-yet-visible records remain reserved.
- Added migration 029, OpenAPI paths, config and ledger tests, and the separate [OneKhusa bulk payout plan](onekhusa-bulk-payout-plan.md).

## Provider verification

No OneKhusa payout credential variables were present in the process environment or local payout environment files. No provider request was attempted; there are no provider-generated references, signed callback captures, status responses, success/failure results or reversal results to report.

The existing adapter and current tests cover mocked HTTP responses and synthetic signed webhook bytes. These checks verify code paths only; they do not verify OneKhusa sandbox acceptance, connector setup, account fee behavior, webhook delivery or a real sandbox disbursement.

## Provider dependencies required for the sandbox run

Provide these via a local secret store or environment injection; do not commit them or send them in chat:

1. Approved sandbox `ONEKHUSA_API_KEY`, `ONEKHUSA_API_SECRET`, `ONEKHUSA_ORGANISATION_ID` and the 8-digit `ONEKHUSA_MERCHANT_ACCOUNT_NUMBER`.
2. An active, funded sandbox account with an active settlement bank account; the sandbox destination wallet/bank test recipient details and expected simulator outcomes.
3. Provider-confirmed payout connector IDs, types, amount/daily limits, authorization level (2/4/6), operator identities, and the account-level fee rule (`CC` or `CM`). Confirm the current fee calculator response against the merchant dashboard.
4. Registered reachable payout webhook URL and the three event-specific secrets for `payout.success`, `payout.failed` and `payout.reversed`.
5. An approved GiantPay merchant tariff: `PAYOUT_MERCHANT_FEE_BPS` and `PAYOUT_MERCHANT_FEE_FIXED_MINOR`. Explicit zero means the service charge is waived.
6. A locally injected `PAYOUT_BENEFICIARY_ENCRYPTION_KEY` of at least 32 characters and confirmation that payout sandbox settings are present in the running API and reconciliation worker.

With these dependencies, the provider acceptance run must record the actual provider references and verify initiation, status inquiry, signed success/failure/reversal webhooks, fee mapping, duplicate-request behavior and inquiry-only uncertain recovery. No manual replay should be attempted while a provider result is unresolved.

## Capability findings

The current [provider capability matrix](../../docs/provider-integration-readiness.md) records source evidence and gaps. OneKhusa's public docs describe separate single and bulk disbursement products; OneKhusa connector availability does not establish direct Airtel, TNM or bank APIs. Flutterwave documents MWK bank transfers for Malawi but no Malawi mobile-money payout in its country table; account entitlement and sandbox acceptance are still needed. No PayPal integration exists; business-account approval, funding, recipient country/currency support and payout access remain to be confirmed.

## Verification results

| Check | Result |
|---|---|
| Front-end TypeScript typecheck | PASS |
| Back-end TypeScript typecheck | PASS |
| Front-end unit tests | 224 passed across 40 files |
| Back-end non-database tests | PASS: 230 passed across 33 files; 291 database-dependent tests skipped across 26 files |
| Back-end `test:ci` | BLOCKED before tests: `TEST_DATABASE_URL` is unset. Docker is unavailable and no local PostgreSQL executable was found. |
| OpenAPI validation | PASS: 209 paths, 232 operations |
| Database migration verification | NOT RUN: requires the missing disposable PostgreSQL database |
| Real OneKhusa sandbox payout | NOT RUN: approved sandbox credentials/account details are unavailable |

## Production decision

Do not enable production payouts. The code keeps `REAL_PAYOUTS_ENABLED` hard-disabled, restricts the OneKhusa payout client to the sandbox base URL, and rejects payout enablement in a production deployment. Production also requires provider approval, account/fee-rule confirmation, legal and security approval, and a successful signed sandbox lifecycle verification.
