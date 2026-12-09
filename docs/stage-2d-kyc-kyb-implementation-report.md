# Stage 2D — KYC/KYB Evidence Storage and Review

## Baseline and architecture findings

Implementation was performed in the preserved `.publish-giantpay` checkout. It matched branch `release-candidate/2026-12-05`, HEAD `9d2980b1113667c2f9f10a30880f78ca88b374c0`, and tree `b56588f158f4027499967cabc884055a364d28fb`. The parent `GiantPay-backend` worktree pointer was broken, so the nested preserved checkout was used.

Existing functionality reused:

- PostgreSQL merchant/onboarding models, KYC-related principals, business profile and onboarding status history.
- Compliance staff roles, permission checks, staff-session MFA, maker-checker application approval and append-only audit events.
- `onboarding_evidence`, migration 020 scan states, upload idempotency, AES-GCM encrypted local storage, file-signature checks and the scanner interface.
- Fastify authentication, CSRF, rate limiting, PostgreSQL transactions and the migration checksum runner.

Before this stage, binary upload and merchant download existed, but there was no KYC/KYB selector, document review state/history, staff evidence list/review/download API, or configured scanner/storage runtime. Evidence state only represented scanning; application review existed separately.

## Changes

- Added migration `026_kyc_kyb_evidence_review.sql` and registered it in the migration runner. It adds KYC/KYB classification, individual identity/address categories, scan start/completion timestamps, review state, review initiation metadata, scoped foreign keys, indexes, state constraints and append-only review events. Existing clean evidence is queued for review.
- Extended the existing evidence repository and service for scoped metadata, scan and review status, review history, duplicate-content rejection, staff decisions, information requests and audit events.
- Added staff review/list/download/history endpoints and merchant metadata/list/verification status/history endpoints. Merchant access is tenant-scoped. Staff routes use existing MFA-enforced compliance permissions.
- Added a pre-upload KYC/KYB selector. Secure submission requires clean KYC identity and address documents, or clean KYB business registration and tax documents.
- Added `HttpMalwareScanner`, a generic configured HTTP scanner contract, and a test-only synthetic scanner. The application remains unavailable for binary uploads unless storage and scanner configuration are complete.
- Hardened encrypted local storage permissions, no-follow reads, exclusive creation, quota and integrity checks. Storage continues to use the `EvidenceStore` interface so an object-storage implementation can be added without changing route logic.
- Updated OpenAPI and added evidence, runtime, workflow, migration and policy tests. No admin dashboard redesign or payment/settlement code changes were made.

Changed files:

- `server/migrations/026_kyc_kyb_evidence_review.sql`
- `server/src/config.ts`, `server/src/index.ts`, `server/src/migrationRunner.ts`, `server/src/onboarding/routes.ts`
- `server/src/evidence/encryptedFileStore.ts`, `httpMalwareScanner.ts`, `repository.ts`, `routes.ts`, `runtime.ts`, `service.ts`, `testScanner.ts`
- `server/openapi/giantpay-v1.yaml`
- `server/test/evidence.test.ts`, `evidenceRepository.integration.test.ts`, `evidenceRuntime.test.ts`, `onboardingEvidencePolicy.test.ts`, `teamAccess.integration.test.ts`
- `docs/stage-2d-kyc-kyb-implementation-report.md`

## Storage and scanner configuration

`EncryptedFileStore` keeps AES-256-GCM encrypted objects in a configured private directory outside the served `public` and `dist` directories. Object IDs use the existing cryptographically secure UUID-based ID generator; filenames are validated metadata and never form a storage path. Files are limited to 10 MiB and PDF/JPEG/PNG only, with extension, MIME and signature checks. Exclusive file creation prevents overwrites.

The API runtime requires all of these settings: `EVIDENCE_STORAGE_ROOT`, `EVIDENCE_ENCRYPTION_KEY` (base64 encoding of exactly 32 random bytes), `MALWARE_SCANNER_URL`, and `MALWARE_SCANNER_TOKEN`. The generic scanner sends document bytes to the configured endpoint over HTTPS except on loopback development, rejects redirects and accepts only a bounded JSON `CLEAN` or `INFECTED` verdict. Scanner errors, invalid responses and timeouts fail closed. When no adapters are configured, upload returns 503.

The scanner interface and HTTP adapter are implemented, but no external malware scanner is configured or connected here. `SyntheticTestScanner` only recognizes a synthetic marker and is guarded to test mode; it provides no malware protection. A clean scan confirms only that the configured scanner returned clean, not that a document is authentic.

## API and workflow

Merchant endpoints:

- `PATCH /v1/merchants/onboarding/verification/type`
- `POST /v1/merchants/onboarding/evidence/upload`
- `GET /v1/merchants/onboarding/evidence` and `GET /v1/merchants/onboarding/evidence/:id`
- `GET /v1/merchants/onboarding/evidence/:id/download`
- `GET /v1/merchants/onboarding/verification/status` and `/verification/history`

Staff endpoints under `/v1/compliance/applications/:id/evidence` list and retrieve metadata, download clean documents, start review, approve, reject, request re-upload, and read append-only review history. Reads require `compliance:read`, review actions require `compliance:review`, and approval requires `compliance:approve`; existing staff authentication enforces MFA. Approval also requires a different staff member from the review initiator.

Upload begins in quarantine. Only a clean scanner transition moves it to `PENDING_REVIEW`; database triggers prevent manual transitions around scanning and review. A staff re-upload request records its reason and actor, creates the existing merchant information request, and moves an `UNDER_REVIEW` application to `INFORMATION_REQUIRED`. Document approval does not activate the merchant or grant payment permissions.

## Audit and migration rollback

Upload, scan transitions/failures, review initiation/decisions, re-upload requests, downloads and KYC/KYB type changes write audit events. Evidence review history is append-only; existing `audit_events` append-only protection is reused. Audit data excludes document bytes and full identity numbers.

Migration 026 is additive and forward-only, consistent with this repository’s migration runner. Roll back application code while retaining the added schema and history; do not drop review tables or metadata during rollback. The migration runner’s checksum prevents editing an already applied migration. Production migration was not run.

## Tests and results

Synthetic PDF/signature fixtures only; no customer or merchant documents were used. The integration run used the repository’s disposable `server/docker-compose.test.yml` PostgreSQL/Redis services and a database named `giantpay_test`.

- `npm.cmd run typecheck` — passed.
- `npm.cmd run openapi:validate` — passed: OpenAPI 3.1.0, 194 paths, 215 operations.
- `npm.cmd test -- --run` with `REQUIRE_INTEGRATION_TESTS=true` and the disposable test database/services — passed: 54 files, 486 tests.
- Focused evidence and onboarding run (`evidence.test.ts`, `evidenceRuntime.test.ts`, `evidenceRepository.integration.test.ts`, `onboardingEvidencePolicy.test.ts`, `onboarding.integration.test.ts`) — passed: 5 files, 41 tests.

The normal `build` script was not run because its `prebuild` step deletes the existing `server/dist` directory. TypeScript typechecking and all requested test suites are run without deleting that pre-existing artifact.

## Security review and limitations

- Merchant evidence queries include the authenticated merchant ID; staff queries bind evidence IDs to the requested application. Downloads pass through authorization and return generated attachment names, `nosniff`, and `no-store, private` headers. No public document URL or filesystem path is returned.
- Upload validation rejects traversal names, unsupported extensions/types, signature mismatch, oversized files and duplicate content. Storage is encrypted at rest, outside web roots, exclusive-create and integrity-checked on retrieval.
- Clean scan and review transitions are checked in the service, repository and PostgreSQL. Row locks serialize decisions. Staff approvals are maker-checker protected. Review and audit history are append-only.
- Local security tests do not establish production security, compliance certification, scanner efficacy, identity authenticity, or operational readiness. A production scanner, private storage location, encryption-key lifecycle, backups, retention and monitoring still need deployment configuration and verification.
- Existing draft evidence removal is a soft delete; physical object retention/purge policy is not part of this stage. KYC/KYB are evidence classifications and workflow states; no external identity verification provider or individual-profile redesign was added.
- No database outside the disposable test container was contacted. Payments, ledgers, settlements and payouts were not changed.

## Deployment requirements and readiness

Before any later deployment, operations must provision a private encrypted storage location, supply a separately managed 32-byte encryption key and trusted HTTPS malware-scanner endpoint/credential, configure scanner timeout/availability monitoring, and define document retention, backup and restore procedures. Review permissions and staff MFA must remain enabled. Apply migration 026 through the approved PostgreSQL release migration process only after separate authorization.

Implemented: backend storage abstraction, encrypted local adapter, review workflow, KYC/KYB metadata, authenticated endpoints, audit trail, generic scanner adapter, and tests. Configured: disposable local test services only. Connected: no production scanner or object-storage service. Production-verified: nothing; no deployment or production migration occurred.

## Git and preserved files

- Branch, HEAD and committed tree remain the requested candidate identity; no commit, push or deployment was performed.
- `docs/client-readiness-audit-2026-12-05.md` SHA-256: `FA7BEEE4CF169ACFBB09BB8CDB8F4ABCC33230C2BFBD586C7818D08DE3B974D0`.
- `docs/release-candidate-test-report-2026-12-05.md` SHA-256: `2EE427B0958E1BEEFF61C52728B76F56755A2172A119B1C79191F2341B3E4EC3`.
- Stage 2C.3 test-only changes remain uncommitted and were not edited by this implementation.
- Final Git identity and diff summary are recorded with the final Stage 2D response after the last safety check.
