# GiantPay Stage 2D.1 Verification Report

Verification resumed 2026-12-06 in the preserved candidate checkout. This report records the current checkout state and replaces the earlier summary where its working-tree counts and download/log findings no longer matched the current candidate files.

## Verification result

| Check | Status | Evidence |
|---|---|---|
| Candidate identity and preservation | PASS | Branch, HEAD, committed tree, and all pre-existing Stage 2C.3/2D work retained. Nothing staged, committed, pushed, reset, cleaned, or stashed. |
| Backend CI suite | PASS after fixture correction | 497 passed, 0 failed, 0 skipped; 55 test files passed. Exact command: `pnpm.cmd run test:ci`. Exit code 0. |
| Initial CI failure diagnosis | PASS | The initial CI command exited 1 because a hand-built team-access test schema ran migration 027 without migration 026. The setup error was captured by Vitest as a failed suite, not a failed assertion. |
| Test-only correction | PASS | The team-access fixture now applies migrations 026 and 027 after migration 021 in dependency order. Focused rerun: 15/15 passed, no skips. No application or security-control code was changed during this resumption. |
| Audit fixture review | PASS | The five requested fixtures do not disable or bypass append-only protections and do not truncate, update, or delete audit history. |
| KYC/KYB, onboarding, audit, migration, Stage 2C.3 regression | PASS | Included in the complete 55-file backend suite; the migration 027 append-only assertions and KYC/KYB evidence/onboarding cases passed. |
| Disposable services | PASS | Only the disposable test PostgreSQL and Redis containers were used. Both were stopped and removed after testing; no matching test containers remain. |
| Existing candidate build directories | PASS | Candidate root `dist` and `server/dist` were not built or modified during this resumption. The prior report records builds in an isolated copy; current directory timestamps and manifests are recorded below. |
| Readiness for production | NEEDS MANUAL REVIEW | Local tests do not establish production scanner/storage integration, production secret custody, filesystem controls, audit-role separation/retention, or the outstanding compliance-policy decisions. Stage 2D is not declared production-ready. |
| Production actions | PASS | No production service, production database, real merchant data, payment, payout, deployment, push, or hosted mutation was used. |

## Candidate identity and working-tree inventory

- Repository: `C:\Users\GMT\Downloads\GiantPay-backend\.publish-giantpay`
- Branch: `release-candidate/2026-12-05`
- HEAD: `9d2980b1113667c2f9f10a30880f78ca88b374c0`
- Committed tree: `b56588f158f4027499967cabc884055a364d28fb`
- Staged changes: none.
- Unstaged tracked paths: 32 modified.
- Untracked paths: 22.
- The existing uncommitted Stage 2C.3 and Stage 2D work was preserved. The only code edit made during this resumption was a test-fixture correction in `server/test/teamAccess.integration.test.ts`; the verification report itself was updated as requested.
- The earlier report stated 22 modified tracked paths and 17 untracked paths before its report was added. Resumption inspection found 32 modified tracked paths and 22 untracked paths before this report update. The checkout has no per-stage commit boundary, so the current full inventory is recorded below without claiming that every path originated in Stage 2D.1.

### Unstaged tracked paths

```text
e2e/api-status.spec.ts
e2e/auth-and-dashboard.spec.ts
e2e/payment-link-creation.spec.ts
e2e/refund-request.spec.ts
playwright.api.config.ts
playwright.config.ts
playwright.local-sandbox.config.ts
playwright.status.config.ts
server/openapi/giantpay-v1.yaml
server/package.json
server/src/config.ts
server/src/evidence/encryptedFileStore.ts
server/src/evidence/repository.ts
server/src/evidence/routes.ts
server/src/evidence/service.ts
server/src/index.ts
server/src/migrationRunner.ts
server/src/onboarding/routes.ts
server/test/browserAcceptanceServer.ts
server/test/checkoutSafety.integration.test.ts
server/test/developerPlatform.integration.test.ts
server/test/encryptedEvidenceStore.test.ts
server/test/evidence.test.ts
server/test/evidenceRepository.integration.test.ts
server/test/ledger.integration.test.ts
server/test/onboarding.integration.test.ts
server/test/onboardingEvidencePolicy.test.ts
server/test/operations.integration.test.ts
server/test/paymentRecovery.integration.test.ts
server/test/reporting.integration.test.ts
server/test/teamAccess.integration.test.ts
server/test/webhookProcessor.integration.test.ts
```

### Untracked paths

```text
browser-acceptance/password-reset.spec.ts
docs/client-readiness-audit-2026-12-05.md
docs/release-candidate-test-report-2026-12-05.md
docs/stage-2d-kyc-kyb-implementation-report.md
docs/stage-2d.1-verification-report.md
playwright.password-reset.config.ts
scripts/playwrightApiAcceptanceSetup.mjs
scripts/playwrightLocalSandboxSetup.mjs
scripts/playwrightMainSetup.mjs
scripts/playwrightPasswordResetSetup.mjs
scripts/playwrightServices.mjs
scripts/playwrightStatusSetup.mjs
server/migrations/026_kyc_kyb_evidence_review.sql
server/migrations/027_append_only_audit_truncate.sql
server/src/evidence/httpMalwareScanner.ts
server/src/evidence/keyring.ts
server/src/evidence/rotateKeys.ts
server/src/evidence/runtime.ts
server/src/evidence/testScanner.ts
server/test/evidenceKeyring.test.ts
server/test/evidenceRuntime.test.ts
server/test/passwordResetAcceptanceServer.ts
```

## Backend CI investigation and reruns

The repository CI entry point is `pnpm run test:ci` in `server/package.json`. It runs Vitest serially with JSON reporting and requires `TEST_DATABASE_URL`; this run also supplied `TEST_REDIS_URL` for the disposable Redis service. Values were set only in the test process and are omitted here.

1. Initial complete CI attempt: exact command `pnpm.cmd run test:ci`; exit code 1. The repository wrapper printed “No failed assertion details were present in the JSON report.” That result was treated as a failure, not a pass.
2. Diagnostic complete run: `pnpm.cmd exec vitest run --reporter verbose --reporter json --outputFile.json <OS temp path> --maxWorkers=1`; exit code 1. Vitest reported 54 files passed, 1 suite failed; 482 tests passed, 0 assertion failures, and 15 skipped because the failed suite could not initialize. The suite error was `42P01: relation "onboarding_evidence_review_events" does not exist` while applying migration 027 in `teamAccess.integration.test.ts`.
3. Cause: that test builds a hand-ordered schema and excluded migration 026, which creates `onboarding_evidence_review_events`, while allowing migration 027 to run. This was a disposable test-schema ordering error, not an application failure.
4. Smallest test-only correction: exclude 027 from the earlier migration loop, then apply 026 and 027 after migration 021. This keeps the append-only triggers active in the fixture and changes no application code or security controls.
5. Focused rerun: `pnpm.cmd exec vitest run --reporter verbose --maxWorkers=1 test/teamAccess.integration.test.ts`; exit code 0, 15 passed, 0 failed, 0 skipped.
6. Final full CI rerun: exact command `pnpm.cmd run test:ci`; exit code 0, 497 passed with zero skips. All 55 test files passed. No other assertion, setup, teardown, timeout, or infrastructure failure was reported.

The verbose diagnostic JSON was written to the OS temporary directory, not the repository. The CI wrapper's temporary report was also outside the checkout and was removed by its own cleanup.

## Review of audit fixtures

The five requested files were inspected in full diff and their setup/cleanup paths reviewed:

- `checkoutSafety.integration.test.ts`: resets checkout/payment/ledger/webhook fixture tables; keeps its synthetic merchant and owner to preserve foreign-keyed audit history. It still covers checkout idempotency, concurrent QR capacity, authoritative amounts, and callback/ledger behavior.
- `ledger.integration.test.ts`: resets mutable ledger/payment/outbox data but retains synthetic merchants. It still asserts ledger immutability, balanced posting, reversals, and outbox behavior.
- `paymentRecovery.integration.test.ts`: resets payment/recovery data but retains audit rows; a per-test `clock_timestamp()` cutoff scopes audit assertions to events generated by that test. Recovery, lease, retry, and cross-tenant cases remain covered.
- `webhookProcessor.integration.test.ts`: resets payment/webhook/ledger/outbox data but retains audit rows and scopes assertions to the current test's timestamp. Its temporary `reject_audit` trigger is an additional failure-injection trigger used to test transactional rollback; it does not disable or replace append-only guards.
- `developerPlatform.integration.test.ts`: resets endpoint, API-key, delivery, and outbox fixture data but does not truncate or mutate audit events. Synthetic merchants/users are retained only inside its randomized test schema.

Each integration suite creates a randomized schema and drops that disposable schema at suite teardown. No fixture issues `DISABLE TRIGGER`, drops an append-only trigger, or performs direct `UPDATE`, `DELETE`, or `TRUNCATE` against audit history. Migration 009's update/delete guards and migration 027's truncate guards remain enabled wherever their schemas are applied. The complete suite passed after the migration-order correction.

## Current evidence lifecycle checks

The earlier report's local FAIL statements for rejected-document downloads and path-bearing storage logs no longer describe the current candidate tree. Current code gates rejected downloads, limits re-upload-required evidence to authorized reviewers, converts storage read errors to safe errors, and logs only whitelisted diagnostics. The complete suite passed the corresponding tests:

- `blocks rejected evidence for merchants and reviewers and reupload evidence for ordinary workflows`
- `converts path-bearing store failures to a generic safe storage error`
- `logs only whitelisted storage diagnostics`

These are local code/test results only. The scanner and external/private storage are not configured or production-connected. Key custody and rotation operations, target filesystem permissions, database-role separation and privileged audit retention, policy for exceptional application approval, and redaction guidance for free-text review reasons still require manual verification.

## Preserved report hashes

Final SHA-256 values match the previously recorded values:

- Stage 2C.3 readiness audit, `docs/client-readiness-audit-2026-12-05.md`: `FA7BEEE4CF169ACFBB09BB8CDB8F4ABCC33230C2BFBD586C7818D08DE3B974D0`
- Stage 2C.3 test report, `docs/release-candidate-test-report-2026-12-05.md`: `2EE427B0958E1BEEFF61C52728B76F56755A2172A119B1C79191F2341B3E4EC3`
- Stage 2D implementation report, `docs/stage-2d-kyc-kyb-implementation-report.md`: `90912676CB8F2267AE0D8867AE3FE980AFD2ED0F7847D2FDAB15D66ECC56A6C9`

## Existing build directories

The previous verification built from an isolated source copy because the backend prebuild removes its output directory. The candidate's existing directories were not build targets. Their timestamps predate that isolated build, and no build was run in the candidate checkout during this resumption.

| Directory | Files | Current manifest SHA-256 | Directory last-write UTC |
|---|---:|---|---|
| `dist` | 184 | `832B635176B8627F806B2D6A7C9003C6BBD34F5E6862FB6F8B964E46EB3E6C0B` | 2026-12-06 07:07:35 |
| `server/dist` | 64 | `1CA49371F3A978F410B2D34E04337B95AF276053BF99C012D1539DCF1D9B65F7` | 2026-12-06 07:08:43 |

## Final integrity and cleanup

- Branch remains `release-candidate/2026-12-05`; HEAD remains `9d2980b1113667c2f9f10a30880f78ca88b374c0`; committed tree remains `b56588f158f4027499967cabc884055a364d28fb`.
- Stage 2C.3 readiness audit, Stage 2C.3 test report, and Stage 2D implementation report hashes match their prior values above.
- Both existing candidate dist directories retain the recorded manifests and timestamps.
- No changes are staged. No commit, push, reset, clean, stash, or deployment occurred.
- `git diff --check` passed. Git emitted only existing line-ending advisories and a permission warning for a user-level ignore file outside the checkout.
- Disposable PostgreSQL and Redis test containers were stopped and removed. No test containers remain running.
- No production actions occurred.

## Readiness decision

**Stage 2D is not declared production-ready.** The backend suite and local evidence lifecycle checks pass, but local verification does not prove production scanner/storage connectivity, secret custody, filesystem permissions, database-role separation, audit retention, or the remaining KYC/KYB policy controls. No Stage 2E work was started.
