# OneKhusa bulk payout implementation plan

Review date: 2026-12-09. This is a separate future workstream; no bulk payout endpoint or provider request is enabled by this document.

## Provider contract found

OneKhusa's current public docs describe batch disbursement using XLSX/CSV upload or JSON, asynchronous validation, status inquiry, and separate authorization actions. The authorization path depends on the account's 2-, 4-, or 6-eye setup. Transfer/approval moves money and cannot be undone. Per-item success, failure, and reversal callbacks arrive in chunks (up to ten transactions per webhook); a batch-level accepted/received response is not evidence of beneficiary settlement. The file documentation lists sandbox caps of 500 entries and a 10 MB file size, but these must be checked with the merchant's current account and API spec before they become runtime limits.

## Proposed GiantPay phases

1. **Contract confirmation.** Obtain provider-approved sandbox access and current API schemas for JSON and file uploads, batch status, review, transfer/approval, webhook signatures/retries, item fees, row-level validation reports, duplicate handling and rate limits. Confirm whether provider idempotency is honored for every mutating endpoint. Do not infer these from the existing single-payout adapter.
2. **Data model.** Add immutable batch intent, item intent, batch event, item event and webhook receipt tables. Store item source references and request fingerprints under unique constraints. Encrypt beneficiary account details; retain only masked values in views and audit metadata. Track batch and each item separately because a batch may partially succeed.
3. **Merchant preview.** Parse bounded CSV/XLSX/JSON with strict schemas; reject formulas, malformed rows, duplicate references, unsupported connectors, invalid amounts, currency mismatches and totals over configured limits. Produce a preview with per-item beneficiary, amount, merchant fee, provider fee estimate, aggregate debit and validation errors. Require an explicit second-user approval of the immutable preview hash.
4. **Reservation and authorization.** Reserve the aggregate principal and approved merchant fees atomically. Require independent maker/checker identities, then enforce the confirmed OneKhusa 2/4/6-eye sequence. Persist a durable operation key before every provider mutation. Once a request outcome is unknown, freeze its reservation and query the existing batch; never upload or transfer again until provider state proves the prior action was not accepted.
5. **Provider adapter.** Add distinct methods for batch upload, batch status, reviewer action, transfer/approval and any documented correction flow. Validate provider account, batch number, currency, totals and row count. Keep these methods isolated from the single-payout adapter and use the sandbox base URL only.
6. **Webhook and reconciliation.** Verify exact raw-body signatures and event-specific secrets. Deduplicate batch and item events; validate source references, item amounts, connectors, beneficiaries, transaction references and account IDs. Post one balanced ledger outcome per item, release only definitively failed item reservations, and hold ambiguous or unmatched items for review. Provide read-only batch/item inquiry and reconciliation; do not retry transfer calls automatically.
7. **Controls and rollout.** Add platform and merchant permissions, rate/amount/count limits, audit records, outbox events, dashboard statuses, cancellation only where the provider explicitly confirms it is still safe, alerts for stale batches and an operator runbook. Keep production hard-disabled until account approval, legal/finance/security review and a complete provider sandbox acceptance matrix pass.

## Required acceptance tests

- Preview arithmetic, duplicate rows, repeated upload keys, concurrent submits, tenant isolation, masked/encrypted beneficiary data, and maker-checker separation.
- Provider timeout after upload, timeout after approval/transfer, delayed/duplicate/out-of-order callbacks, per-item mismatch, partial success, batch validation failure and replay.
- No item pays twice under repeated API requests or webhook delivery; each ledger journal balances and is idempotent.
- Provider status inquiry can resolve batch and item outcomes without issuing another transfer.
- Real sandbox acceptance records actual provider references and signed callback payload evidence for success, failure, reversal and a partial batch. Synthetic fixtures do not count as this evidence.
