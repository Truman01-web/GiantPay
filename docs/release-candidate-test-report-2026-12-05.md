# GiantPay Release Candidate Test Report — 2026-12-05

## 1. Candidate identity

| Item | Verified value |
|---|---|
| Repository | `Truman01-web/GiantPay` |
| Branch | `release-candidate/2026-12-05` |
| HEAD | `9d2980b1113667c2f9f10a30880f78ca88b374c0` |
| Baseline | `c5bf112680a1b3789c5cc8a21300449b8e7b9baa` |
| Tree | `b56588f158f4027499967cabc884055a364d28fb` |
| Initial working-tree item | Preserved untracked `docs/client-readiness-audit-2026-12-05.md` |

All candidate identity values matched before testing. The readiness audit was not edited; its SHA-256 was `FA7BEEE4CF169ACFBB09BB8CDB8F4ABCC33230C2BFBD586C7818D08DE3B974D0` before and after the checks.

## 2. Environment and safety boundary

- Node.js `v22.19.0`; pnpm `10.17.1`; dependencies were already installed locally.
- Builds and the browser run used a disposable source copy made from `git archive HEAD` under the local temporary directory. Its output directories and Playwright artifacts were outside the repository.
- Docker was unavailable: the Docker daemon could not be reached, and Docker Desktop was not present at the checked locations. Standalone `initdb`, `pg_ctl`, `postgres`, and `redis-server` commands were unavailable on `PATH`.
- A Windows PostgreSQL service was visible on port 5432, but it was not contacted because its purpose and data ownership were not established. No production/staging database or Redis connection was attempted.
- No database migrations, real emails, payments, refunds, payouts, or settlements were run. No secrets or customer records were used.
- This was local candidate evidence only. No deployed version, provider account, SMTP service, or production workflow was verified.

## 3. Test and build results

| Check | Status | Command and evidence |
|---|---|---|
| Frontend TypeScript | **PASS** | `pnpm.cmd run typecheck` — exit 0. |
| Frontend ESLint | **PASS** | `pnpm.cmd run lint` — exit 0; 3 React Hook Form compiler warnings, 0 errors. |
| Frontend unit tests | **PASS with initial flake** | `pnpm.cmd run test` first reported 222 passed / 1 timed out (`Support.test.tsx`, duplicate-submit case) while four checks ran concurrently. A subsequent complete run passed 223/223 tests in 83 seconds. |
| Frontend production build | **PASS** | `pnpm.cmd --dir <temporary-candidate-copy> run build` — exit 0; TypeScript, Vite build and public-page generation completed. |
| Backend TypeScript | **PASS** | `pnpm.cmd run typecheck` from `server/` — exit 0. |
| Backend unit/integration suite | **PASS, with integration coverage skipped** | `pnpm.cmd run test` from `server/` — exit 0; 28 files passed, 25 skipped; 206 tests passed, 270 skipped. The skipped suites require PostgreSQL and/or Redis. |
| Backend production build | **PASS** | `pnpm.cmd --dir <temporary-candidate-copy>/server run build` — exit 0. The build’s `prebuild` cleanup affected only the disposable copy. |
| Backend distribution check | **PASS** | `pnpm.cmd --dir <temporary-candidate-copy>/server run check:dist` — exit 0; no compiled tests found. |
| OpenAPI validation | **PASS** | `pnpm.cmd --dir <temporary-candidate-copy>/server run openapi:validate` — exit 0; OpenAPI 3.1.0, 183 paths and 202 operations. |
| Mock-backed Playwright browser suite | **BLOCKED** | `pnpm.cmd --dir <temporary-candidate-copy> run e2e --reporter=line` started 18 tests, but browser launch failed because the configured Playwright Chromium executable is not installed. Eight cases began and failed before their test bodies; the run was stopped. No application failure can be inferred from those launch errors. |
| API Playwright suite | **BLOCKED** | `playwright.api.config.ts` requires `TEST_DATABASE_URL` and `TEST_REDIS_URL`; neither was configured, and no isolated services were available. The suite was not started. |
| Backend `test:ci` | **BLOCKED** | Requires a safe test-only PostgreSQL URL and Redis plus zero skipped integration tests. No isolated services were available. |
| Migration verification/application | **BLOCKED** | Migration manifest and ordering were checked by the passing `migrationRunner.test.ts`; `025_staff_email_mfa.sql` is registered. Applying migrations and checking the resulting PostgreSQL schema were not possible without a disposable database. |
| Production acceptance | **NOT RUN** | Explicitly outside this local-only stage; no production systems were contacted. |

## 4. Subsystem integration status

“Implemented” below means code exists in this candidate. “Configured” and “Connected” refer to the tested environment, not a presumed deployment. No subsystem reached production-verified status in this run.

| Subsystem | Implemented | Configured | Connected | Tested | Production verified |
|---|---|---|---|---|---|
| Password-reset request and SMTP outbox | Yes: reset route, hashed/expiring reset record, encrypted outbox payload, publisher and worker code exist. | External delivery defaults off; no live SMTP settings were supplied. | Not to an SMTP server. | Route/outbox database paths were among the skipped integration coverage. No dedicated password-reset publisher test was found. | No |
| SMTP transport | Yes. | Only test fixtures/injected sender were used; real delivery was not configured. | Mock sender only; no SMTP host contacted. | SMTP registration sender unit tests passed, covering message construction, deduplication, normalized rejection and timeout. This does not prove password-reset or staff MFA email delivery. | No |
| Staff email MFA | Yes: login challenge, HMAC OTP storage, expiry, one-time consumption, attempt limits, session issuance, migration 025 and runner registration. | No staff email provider or database was configured. | Not connected to PostgreSQL or SMTP. | Relevant staff/MFA integration tests were skipped with the database-dependent suite. Static migration manifest test passed. | No |
| Expired-session CSRF recovery | Yes: frontend recovery and backend session behavior are present. | Local test harness only. | Exercised through app tests with a synthetic database adapter, not PostgreSQL. | Backend CSRF recovery/security tests and frontend tests passed in the suites. | No |
| PostgreSQL schema and migrations | Migration code exists; migration 025 is registered in lexical order. | No disposable PostgreSQL test database. | Not connected. | Manifest/order test passed; schema application and consistency checks not run. | No |
| Redis-backed rate limiting / integration support | Code and test setup exist. | No disposable Redis. | Not connected. | Redis-dependent suites skipped. | No |
| Customer browser workflows | Frontend and Playwright tests exist. | E2E build used the repository’s mock configuration. | Local mock server build was created; browser execution could not start. | Browser run blocked by missing Chromium executable. | No |
| Payment providers, refunds and payouts | Not assessed by these change-focused tests. Repository configuration defaults to sandbox; real payouts are constrained off. | No provider credentials or live configuration were used. | No provider or bank was contacted. | No financial test was run. | No |

## 5. Focused coverage and security review

- The passing backend suite includes `securityHardening.test.ts`, including the expired merchant-session cookie/CSRF restoration test, origin checks, cookie CSRF checks and request throttling checks. Those tests use an in-memory/synthetic database adapter.
- `migrationRunner.test.ts` confirms the migration files match the registered manifest exactly once and in lexical order. It does not prove that migration 025 applies successfully to PostgreSQL or is compatible with a deployed schema.
- SMTP registration tests inject a sender function, so they do not send email. Staff email MFA and password-reset flows that depend on persisted challenges, users, sessions or outbox rows need the blocked PostgreSQL integration run.
- Source inspection found OTPs stored as HMACs, challenge expiry and attempt checks, rate limiting, one-time challenge use, and generic failure responses. This is a code review observation, not deployed security verification.
- The outbox worker retries with increasing delay and marks exhausted work failed. Since SMTP delivery is inherently external and the worker can retry after an uncertain send outcome, duplicate reset emails remain possible; the reset link is designed to be single-use and expiry-checked. No live SMTP delivery or crash/retry scenario was tested.
- The frontend/browser suite could not exercise staff sign-in, MFA entry, reset completion, logout/session invalidation or checkout flows because the Playwright browser binary was missing. These remain unverified in a real browser.
- No credential scan or external security assessment was performed. No secret values were included in this report.

## 6. Failed, skipped, blocked and unrun checks

- **Initial frontend run:** one test timed out under concurrent CPU-heavy checks. The subsequent complete frontend run passed all 223 tests; record this as a transient test flake, not as an unobserved failure.
- **Backend integration:** 270 tests skipped because disposable PostgreSQL/Redis were unavailable. Database-dependent reset, staff MFA, session, authorization and transaction flows therefore remain unverified.
- **Playwright UI:** blocked by the absent Chromium executable; the run was stopped after the setup failure repeated. Browser tests were not completed.
- **API Playwright, `test:ci`, migration application:** blocked by unavailable disposable PostgreSQL and Redis.
- **Live SMTP, payment providers, refunds, payouts, settlements and production acceptance:** not run by design.

## 7. Safe next tests

1. Start only the repository’s test-only PostgreSQL/Redis services after confirming they bind to loopback and use disposable storage; do not reuse port 5432 or any unknown service.
2. Create a fresh database whose name satisfies `server/src/testDatabase.ts` safety checks. Run the migration verifier and migration runner there, verify migrations 001–025 are applied once, and confirm migration 025 from the expected preceding schema.
3. Run `pnpm.cmd --dir server run test:ci` with only that disposable `TEST_DATABASE_URL` and test Redis URL. Require zero skips. This exercises the skipped reset/outbox and staff MFA integration cases with synthetic users.
4. Install/use the repository-compatible Playwright browser in the isolated environment, then rerun the mock-backed UI suite and API Playwright suite. Keep the API suite’s database and Redis URLs test-only.
5. Add or run focused password-reset publisher/outbox delivery tests with an injected SMTP transport, including expiry, one-time use, account-enumeration behavior, retry, failure and duplicate-send boundaries. No real recipient should be used.
6. Only after sandbox integration evidence is complete, plan a separately authorized production acceptance procedure. Local test success alone is not production verification.

## 8. Release-readiness assessment and implementation order

The candidate passes TypeScript checks, lint, both application builds, OpenAPI validation, 223 frontend unit tests, and 206 backend tests. It is **not fully end-to-end integrated or production-ready based on this evidence**.

The blocking gaps are concrete: there is no isolated PostgreSQL/Redis test infrastructure, so 270 backend integration tests, migration application and API acceptance were skipped; Playwright cannot launch without its Chromium binary; the reset/MFA email paths have no verified live SMTP delivery; and no deployed SHA or production workflow was inspected. Payment provider movement, refunds, payouts and settlement flows were deliberately not exercised.

Recommended order: establish isolated PostgreSQL/Redis; apply and verify migrations on a fresh test database; run backend `test:ci` with zero skips and inspect failures; install the compatible browser and complete UI/API Playwright; close any reset/outbox/MFA coverage gaps; then conduct sandbox provider acceptance. Production verification remains a separate, explicitly controlled milestone.

**Conclusion:** local static and unit checks provide useful candidate confidence, but the release remains blocked from an end-to-end or production-ready designation by unverified database-backed workflows, unavailable browser execution, and absent provider/email/deployed-environment evidence.

## Stage 2C.1 addendum — 2026-12-06

### Checkout and report location

The report is in the preserved release-candidate checkout:
`C:\Users\GMT\Downloads\GiantPay-backend\.publish-giantpay\docs\release-candidate-test-report-2026-12-05.md`.
That checkout is on `release-candidate/2026-12-05` at the expected HEAD and tree. The sibling `C:\Users\GMT\Downloads\GiantPay-backend` directory has a broken `.git` worktree pointer, so Git status cannot be read there; it was left untouched. The report was not created in that sibling directory.

### Isolated infrastructure and reruns

- Docker 29.8.0 became available. The repository's `.local-sandbox-compose.yml` started only its PostgreSQL 17 and Redis 8 services, bound to `127.0.0.1:55432` and `127.0.0.1:56379`, with temporary storage and test-only configuration. A newly created `_test` database passed the repository's database safety guard. The unrelated PostgreSQL service on port 5432 was not used.
- Playwright Chromium 153.0.8010.12 was installed in the user browser cache. No browser dependency was added to the repository.
- After testing, `docker compose -f .local-sandbox-compose.yml down` removed those two containers and their network. The temporary PostgreSQL/Redis state is gone.

| Check | Stage 2C.1 result | Evidence |
|---|---|---|
| PostgreSQL migration verification | **PASS** | `pnpm.cmd --dir server run db:verify-migrations` applied 25 migrations on its first pass and 0 on its repeat pass in the disposable database. This exercised the ordered path through migration 025, including its immediately preceding schema state. |
| Backend CI tests with database/Redis | **PASS** | `pnpm.cmd --dir server run test:ci` — 476 passed, zero skipped; exit 0. It used only the disposable loopback PostgreSQL/Redis URLs. |
| API Playwright acceptance | **PASS** | `pnpm.cmd run e2e:api` — 7 passed; exit 0. It exercised merchant QR checkout in synthetic browser sessions, signed synthetic sandbox success/failure callbacks, staff email MFA, session recovery/logout, and public checkout cases. The test mail sender captured OTPs in process; no email or real payment was sent. |
| Dedicated API-status Playwright tests | **PASS after isolated rerun** | `playwright.status.config.ts` passed both status tests in the mobile Chrome project. The first two-worker run had a port 4499 collision between desktop and mobile copies of the same test. Rerunning desktop serially passed both desktop cases; no application change was made. |
| Default Chromium UI E2E | **FAIL: 2 passed, 7 failed** | With `VITE_USE_MOCK_API=true`, `VITE_APP_ENV=test`, and a loopback API URL, `pnpm.cmd run e2e --project=chromium` completed 9 tests. The two hosted-checkout trusted-status cases passed. Two status cases and the local-sandbox case ended in `Unknown — Unable to verify` rather than `Operational`; the local-sandbox test expects a separate API on port 4018 that the default UI runner does not start. Four sign-in/payment-link/refund cases timed out on the existing exact `getByLabel(/^password$/i)` locator even though the password textbox was present in the captured page snapshot. These cases did not reach their intended login assertions. |
| Browser password-reset journey | **NOT VERIFIED** | The automated browser suites contain no forgot-password/reset-password scenario. Backend integration tests passed reset completion, session revocation and outstanding-challenge invalidation, but a browser-driven request-to-email-to-reset journey was not exercised. |

### Revised assessment

The previously skipped PostgreSQL/Redis integration layer is now verified locally: all 476 backend tests ran with zero skips, and all 25 migrations applied idempotently. API browser acceptance also passed all 7 cases, including merchant checkout through a synthetic signed callback and staff email MFA. These results are sandbox/local evidence only.

Stage 2C.1 is **partially complete**. The release still has browser-suite failures that need triage, and the browser-driven password-reset/email journey plus the password-reset outbox publisher's delivery/retry behavior remain unverified. The default Playwright browser suite should be corrected or its fixtures/configuration reconciled in a separate authorized implementation step; no source or test files were changed during this stage. Production verification remains **NOT RUN**.

## Stage 2C.2 addendum — 2026-12-06

### Candidate and preserved artifacts

- Candidate identity was rechecked before diagnostics: branch `release-candidate/2026-12-05`, HEAD `9d2980b1113667c2f9f10a30880f78ca88b374c0`, tree `b56588f158f4027499967cabc884055a364d28fb`.
- The readiness audit SHA256 remained `FA7BEEE4CF169ACFBB09BB8CDB8F4ABCC33230C2BFBD586C7818D08DE3B974D0` before this addendum. Existing browser result contexts were retained from the isolated Stage 2C test copy under `%TEMP%\giantpay-rc-2c-20261205\playwright-report\data`; this checkout's prior `test-results` were not overwritten.
- No screenshot or trace artifacts were present with the seven failure contexts. The available artifacts are Playwright Markdown error contexts with locator, expected/received values, timeout and test location.

### Chromium failures and root-cause assessment

The seven previously recorded Chromium failures were reproduced across two default UI-suite runs and a focused auth rerun. The failures prevented the named workflows from reaching their intended assertions.

| Test | Exact failure | Assessment |
|---|---|---|
| `api-status.spec.ts` — “footer, keyboard refresh, announcements and responsive layout” (`e2e/api-status.spec.ts:4`) | `toContainText` timed out after 5s; expected `Operational`, received `API Status (Unable to verify)`. | **Environment/configuration mismatch.** The test intercepts health requests to `127.0.0.1:4499`; the default UI runner builds/serves the app on 4173 and starts no API. The separate status configuration points to its dedicated local health fixture. The same status tests passed in that dedicated configuration; desktop/mobile parallel execution previously collided on shared port 4499, while serial reruns passed. |
| `api-status.spec.ts` — “CORS and network failures cannot establish an outage; refresh recovers” (`e2e/api-status.spec.ts:29`) | `toHaveText` timed out after 5s; expected `Operational`, received `Unknown — Unable to verify`. | **Environment/test setup mismatch.** The page remains on the unhealthy/unreachable state because its recovery request does not reach the test server as configured in the default UI project. No product outage was demonstrated. Dedicated status tests passed when run with their own setup. |
| `local-sandbox.spec.ts` — “synthetic merchant QR and sandbox callbacks through local API” (`e2e/local-sandbox.spec.ts:5`) | `toHaveText` timed out after 20s; expected `Operational`, received `Unknown — Unable to verify`. | **Runner infrastructure/configuration.** `playwright.local-sandbox.config.ts` selects the test and sets base URL 4189, but declares no `webServer` or global setup. The test expects a local API health service and later posts to API port 4018. The API acceptance config instead starts API 4017 and frontends 4187/4188. Thus the local-sandbox config does not start the services it expects. |
| `auth-and-dashboard.spec.ts` — “an approved merchant signs in (with MFA) and views the dashboard” (`e2e/auth-and-dashboard.spec.ts:4`) | 30s test timeout at `locator.fill`, waiting for `getByLabel(/^password$/i)`. | **Selector/accessibility expectation.** The captured page snapshot contained a password textbox named “Password”, but the exact label locator did not resolve. The test never reached authentication. This is reproducible; evidence does not establish a backend auth failure. |
| `auth-and-dashboard.spec.ts` — “an unknown role/permission is blocked at the route level, not just hidden from nav” (`e2e/auth-and-dashboard.spec.ts:24`) | Same 30s timeout at `getByLabel(/^password$/i)`. | **Selector/accessibility expectation**, same evidence and non-reachability as the preceding case. |
| `payment-link-creation.spec.ts` — “merchant creates a fixed-amount payment link” (`e2e/payment-link-creation.spec.ts:14`) | Same 30s timeout at `getByLabel(/^password$/i)`. | **Selector/accessibility expectation.** Test stopped before login or payment-link creation; payment-link behavior was not exercised. |
| `refund-request.spec.ts` — “an authorized user requests a refund within the backend-confirmed refundable balance” (`e2e/refund-request.spec.ts:14`) | Same 30s timeout at `getByLabel(/^password$/i)`. | **Selector/accessibility expectation.** Test stopped before login or refund request; refund behavior was not exercised. |

The exact exception/locator messages and source locations are retained in the seven Playwright error-context Markdown files. No screenshot/trace was available to add a deeper visual diagnosis. The label case remains unresolved between the selector expectation and the rendered accessible-name behavior; no selector or UI change was made.

### Infrastructure and workflow wiring

- The default `playwright.config.ts` builds an `e2e` frontend bundle and serves port 4173. It has no API `webServer` or health-check setup, yet its `testDir` includes all `e2e` specs, including API-status and local-sandbox tests.
- `playwright.local-sandbox.config.ts` uses port 4189 but does not start the frontend or backend and does not await an API health check. Its spec expects the callback API at 4018.
- `playwright.api.config.ts` is the configured isolated API acceptance runner: it requires test-only `TEST_DATABASE_URL` and `TEST_REDIS_URL`, starts API 4017 and frontends 4187/4188, and waits for the API live-health URL. This runner passed 7/7 in Stage 2C.1.
- `playwright.status.config.ts` starts its dedicated Vite fixture on 4178 with a health stub at 4499. The status tests create a local server on shared port 4499, so the two-project parallel run can collide; serial desktop reruns and mobile runs passed.
- PostgreSQL 17 and Redis 8 were started for this diagnostic using the repository compose file. Both were healthy and bound only to `127.0.0.1:55432` and `127.0.0.1:56379`; storage was tmpfs and the environment was test-only. `pnpm.cmd --dir server run db:verify-migrations` passed: 25 migrations applied on first pass, 0 on repeat. The reset harness also applied all 25 migrations in a unique disposable schema and dropped that schema on exit.

### Password reset and SMTP outbox verification

**Backend HTTP and worker diagnostic: PASS** using a synthetic user, a unique PostgreSQL schema, `MemoryRateLimitStore`, sandbox provider configuration, and an injected in-process SMTP test transport. The SMTP host was a reserved `.invalid` hostname and was never contacted. The diagnostic confirmed:

- Existing-account and unknown-account forgot-password requests both returned the same generic HTTP 202 response.
- One active reset request and one outbox event were created for the synthetic user. The event payload held encrypted token data; the plaintext token was absent from the API responses and stored outbox payload.
- The outbox worker passed the message to the injected transport, and the event became `PUBLISHED` with one attempt. The link token was held in process memory only and was not printed.
- Reset completion succeeded; the same token was rejected on reuse, and a deliberately expired token was rejected. Login with the replacement password succeeded while login with the previous password failed.
- A synthetic transport failure was reduced to the generic `PASSWORD_RESET_EMAIL_DELIVERY_FAILED` error in outbox state and left the event retryable. After making it due in the disposable schema, a successful second attempt published it with attempt count 2.

This verifies the endpoint, persistence, publisher and worker path locally with an injected test transport. **It does not verify an SMTP protocol server, real SMTP delivery, production logs under deployed configuration, external email receipt, or duplicate behavior after an ambiguous SMTP accept followed by a worker crash.** Outbox retry can resend in that uncertain-send window; the reset token remains single-use and expiry-checked.

**Browser-driven reset journey: NOT RUN.** The current Playwright suites contain no forgot/reset scenario. Their standard UI project uses the e2e mock API bundle; the API acceptance project starts real local API services but has no reset-email token capture flow. A browser test can be safely constructed with a loopback frontend/API, synthetic user, disposable database and injected transport, but that browser harness was not added or run in this read-only diagnostic. Consequently browser request, displayed generic confirmation, opening the delivered link, reset form submission and browser login remain unverified.

### Stage 2C.2 result register

| Check | Result |
|---|---|
| Candidate branch/HEAD/tree identity | **PASS** |
| Seven Chromium failure contexts and repeatability review | **PASS: diagnosed; failures remain** |
| Dedicated API status tests | **PASS in Stage 2C.1 isolated reruns; not rerun in this addendum** |
| PostgreSQL migration verification on disposable database/schema | **PASS** |
| Forgot-password HTTP response privacy and outbox event | **PASS** |
| Injected SMTP publisher and outbox success state | **PASS** |
| SMTP failure, generic error state and retry | **PASS** |
| Reset completion, expiry/reuse rejection and subsequent login | **PASS via local API injection** |
| Browser-driven password-reset journey | **NOT RUN** |
| Real SMTP delivery and production verification | **NOT RUN** |

### Remaining release gaps

The candidate is still **not production-ready**. Four UI tests are blocked by a reproducible password-label locator mismatch; two status tests use health-fixture assumptions incompatible with the default UI runner; and the local-sandbox runner does not start its required services or match the API ports expected by its spec. The browser password-reset journey is not covered or executed. The successful reset/outbox diagnostic is local synthetic evidence only. Production SMTP delivery, production database state, deployed release identity, provider transactions/refunds/payouts, and production security/recovery remain unverified.

No application source, test source, test configuration, database data outside disposable schemas, branch, commit, or deployment was changed. This addendum is the only intended repository file change.

## Stage 2C.3 addendum - 2026-12-06

### Starting state and isolation

- Checkout: `C:\Users\GMT\Downloads\GiantPay-backend\.publish-giantpay`.
- Branch: `release-candidate/2026-12-05`.
- HEAD: `9d2980b1113667c2f9f10a30880f78ca88b374c0` (matches approved candidate).
- Committed tree: `b56588f158f4027499967cabc884055a364d28fb` (matches expected tree before test-only working changes).
- The readiness audit SHA-256 was `FA7BEEE4CF169ACFBB09BB8CDB8F4ABCC33230C2BFBD586C7818D08DE3B974D0` at start and finish. It remains untracked and unchanged.
- The existing report SHA-256 at start was `8F011CC5F0B6D1FAE23C644435A32451BB3C198EB195D8B47BF6C78AFFF5D185`. This addendum was appended; prior report sections were preserved.
- PostgreSQL 17 and Redis 8 ran only in the repository's disposable compose services on loopback ports 55432 and 56379, with test-only credentials and temporary storage. Browser/API services used isolated loopback ports. Database fixtures created unique schemas and dropped them on shutdown.
- Browser SMTP was replaced by an injected in-memory sender. The reserved `.invalid` SMTP host was never contacted. Payments/callbacks in acceptance tests used synthetic sandbox data only.
- At cleanup, the disposable containers/network were removed and no test-service listeners remained on ports 4017, 4018, 4021, 4173, 4187, 4188, 4189, 4191, 4218, 4219, 55432 or 56379.

### Seven prior Chromium failures: resolution evidence

| Previously failing case | Diagnosis | Stage 2C.3 result |
|---|---|---|
| Merchant sign-in and dashboard | The rendered accessible textbox name is `Password` (the visible label renders `Password*`); the exact `getByLabel(/^password$/i)` selector did not resolve. | Replaced with `getByRole('textbox', { name: /password/i })`. Covered by the full Chromium run; PASS. |
| Viewer permission route check | Same password selector mismatch. A full-page navigation also reset the deliberately in-memory MSW login fixture. | Role-based password locator and SPA history navigation preserve the synthetic session. Full Chromium run; PASS. |
| Payment-link creation | Same password selector mismatch; after login, a hard navigation restarted MSW and discarded the fixture session. | Role-based password selector and SPA navigation. DOM snapshot showed the amount textbox accessible name `Amount`, so the test now uses the role/name selector. Full Chromium run; PASS. |
| Refund request | Same password selector mismatch and MSW session loss on hard navigation. The rendered transaction items are buttons containing cells, not semantic `row` roles. | Role-based password selector, SPA navigation and an accessible button selector matching transaction references. Full Chromium run; PASS. |
| Status footer and responsive layout | Default mock bundle intentionally reports `Unable to verify`; the original status test expected a healthy API response without configuring its own health behavior. | Dedicated status config starts its own Vite fixture; test intercepts health and anonymous-session requests with matching CORS headers. Desktop and mobile cases; PASS. |
| Status refresh after CORS/network failure | The original default UI setup did not match the test's health/CORS fixture assumptions; route fulfillment did not reproduce browser CORS behavior. | Dedicated fixture uses an actual loopback HTTP server on port 4219, serial workers, explicit CORS failure/network close/healthy recovery modes. Desktop and mobile cases; PASS. |
| Local-sandbox QR workflow | Its configuration selected the test but did not start the API/frontend it required; the test API port also differed from API acceptance. | Added isolated global setup, test-only DB/Redis guards, API port 4018 and frontend port 4189 with health readiness. Synthetic owner fixture gained report read/export permissions required by the existing CSV journey. Full local-sandbox run; PASS. |

During the rerun, the same rendered DOM evidence exposed two stale selectors in the payment/refund tests: the amount textbox was discoverable by role/name and transaction entries were rendered as buttons containing cells. Updating those selectors did not change or weaken application behavior or assertions. All previously failing named workflows now reached and passed their intended assertions.

### Browser password-reset and SMTP outbox

**PASS** - `browser-acceptance/password-reset.spec.ts` completed in Chromium using a synthetic merchant in a unique disposable PostgreSQL schema, loopback Redis, and the injected in-memory SMTP transport. The browser submitted known and unknown reset requests and received the same generic response; the outbox worker placed the reset message in the test mailbox; the browser opened the captured link and completed reset; the replacement password logged in and the prior password failed; a reused token and a forced-expired token were rejected. No token or message was sent to a real mailbox or logged. The service fixture drops its schema and closes Redis/API resources on exit.

This is local synthetic evidence only. It does not verify a real SMTP server, external email receipt, production delivery configuration, or production account data.

### Test and build result register

| Check | Result | Command / evidence |
|---|---|---|
| Candidate identity | **PASS** | `git branch --show-current`; `git rev-parse HEAD`; `git rev-parse 'HEAD^{tree}'` matched the approved branch, HEAD and committed tree above. |
| Full Chromium UI | **PASS** | `$env:PLAYWRIGHT_CHANNEL='chrome'; node node_modules/@playwright/test/cli.js test --project=chromium --reporter=list --output=$env:TEMP\gp-c23-main-final` - exit 0, 6 passed. |
| Status tests (desktop + mobile Chromium) | **PASS** | `node node_modules/@playwright/test/cli.js test --config=playwright.status.config.ts --reporter=list --output=$env:TEMP\gp-c23-status` - exit 0, 4 passed. |
| API browser acceptance | **PASS** | With disposable `TEST_DATABASE_URL` and `TEST_REDIS_URL`: `node node_modules/@playwright/test/cli.js test --config=playwright.api.config.ts --reporter=list --output=$env:TEMP\gp-c23-api-final` - exit 0, 7 passed. Covers synthetic QR callbacks, merchant/staff authentication and MFA, session/logout and public flows. |
| Local sandbox browser workflow | **PASS** | With disposable `TEST_DATABASE_URL` and `TEST_REDIS_URL`: `node node_modules/@playwright/test/cli.js test --config=playwright.local-sandbox.config.ts --reporter=list --output=$env:TEMP\gp-c23-local` - exit 0, 1 passed. Synthetic QR success/failure callbacks, listing and CSV export. |
| Browser password-reset journey | **PASS** | With disposable `TEST_DATABASE_URL` and `TEST_REDIS_URL`: `node node_modules/@playwright/test/cli.js test --config=playwright.password-reset.config.ts --reporter=list --output=$env:TEMP\gp-c23-reset` - exit 0, 1 passed. |
| Backend CI suite | **PASS** | With disposable `TEST_DATABASE_URL` and `TEST_REDIS_URL`: `pnpm.cmd --dir server run test:ci` - exit 0; 476 passed, zero skipped. |
| Frontend unit suite | **PASS** | `pnpm.cmd test` - exit 0; 40 files and 223 tests passed. |
| Frontend TypeScript | **PASS** | `pnpm.cmd run typecheck` - exit 0. |
| Backend TypeScript | **PASS** | `pnpm.cmd --dir server run typecheck` - exit 0. |
| ESLint | **PASS with existing warnings** | `pnpm.cmd run lint` - exit 0, 0 errors and 3 React Compiler warnings in existing app files. |
| Frontend production build | **PASS** | `pnpm.cmd run build` - exit 0; Vite build and generation of 31 public pages completed. Generated output is ignored build output. |
| Backend production build | **PASS** | `pnpm.cmd --dir server run build` - exit 0; server `dist` was rebuilt by the repository's build script. |
| OpenAPI validation | **PASS** | `pnpm.cmd --dir server run openapi:validate` - exit 0; OpenAPI 3.1.0, 183 paths and 202 operations. |
| API suite first discovery run | **FAIL, then corrected and retested** | The API config also selected the password-reset test, which requires its own port-4021 fixture; request to 127.0.0.1:4021 was refused while the general API runner used port 4017. Added a test-only `testIgnore` so the specialized reset case runs only in its dedicated config. Corrected API suite then passed 7/7. No application failure was indicated. |
| `git diff --check` | **PASS** | Exit 0. Git emitted only line-ending normalization warnings for edited test/config files. |
| Production acceptance / real SMTP / real payments | **NOT RUN** | No production or staging endpoint was contacted; no real money movement or email delivery occurred. |

### Test-only files changed

- Modified test specs: `e2e/api-status.spec.ts`, `e2e/auth-and-dashboard.spec.ts`, `e2e/payment-link-creation.spec.ts`, `e2e/refund-request.spec.ts`.
- Modified Playwright configs: `playwright.config.ts`, `playwright.status.config.ts`, `playwright.local-sandbox.config.ts`, `playwright.api.config.ts`; added `playwright.password-reset.config.ts`.
- Added test-runner setup/helpers: `scripts/playwrightMainSetup.mjs`, `scripts/playwrightStatusSetup.mjs`, `scripts/playwrightLocalSandboxSetup.mjs`, `scripts/playwrightApiAcceptanceSetup.mjs`, `scripts/playwrightPasswordResetSetup.mjs`, `scripts/playwrightServices.mjs`.
- Added synthetic browser journey and isolated fixture: `browser-acceptance/password-reset.spec.ts`, `server/test/passwordResetAcceptanceServer.ts`.
- Modified `server/test/browserAcceptanceServer.ts` only to allow test port/origin overrides and to give its synthetic merchant the report permissions needed by the existing local CSV acceptance flow.
- Updated this report only. The pre-existing readiness audit was not changed.
- No changes were made under application `src/`, `server/src/`, migrations, environment files, production/staging configuration or deployment files. No commit, branch operation, push or deployment occurred.

### Final working-tree state and release assessment

The candidate HEAD remains `9d2980b1113667c2f9f10a30880f78ca88b374c0`; committed tree remains `b56588f158f4027499967cabc884055a364d28fb`. Working changes are limited to the test specs/configuration/helpers listed above and this report. Both the readiness audit and report remain untracked as before; the report is still not committed. No existing branch or history was changed.

Stage 2C.3's local automated browser, backend CI, static, build and OpenAPI checks **PASS**. The prior seven Chromium failures have been resolved as test selector/fixture/runner mismatches, not application code defects. This does not establish production readiness: deployed commit identity, production PostgreSQL/migration state, live provider collection/refund/payout behavior, real email/SMS delivery, and production monitoring/recovery remain unverified. Do not treat local sandbox success as production verification.
