# PsycheDecode — Task 1.2 Security Hardening Report

**Date:** 28 November 2026  
**Repository:** `E:\Amol\PsycheDecode\PsycheDecode_Backend`  
**Scope:** Backend security hardening only; authentication remains out of scope.

## 1. Summary

- Database health responses no longer identify the database; a failed check returns a generic service-unavailable response.
- Error responses use a fixed public message catalog. Arbitrary `ApiError` text and unknown exception messages are not returned or logged.
- Production configuration rejects HTTP browser origins; development/test may still use localhost HTTP.
- The explicit Prisma migration command now fails closed unless the current MySQL host, port, and database exactly match a credential-free approved-target allowlist, and `NODE_ENV` is `development`.
- Malformed JSON returns a fixed 400 response. Startup tests bind their ephemeral listener to `127.0.0.1`.
- Regression tests cover health behavior, error redaction, configuration validation, migration-target acceptance/rejection, and startup behavior.

The migration allowlist is intentionally blank in `.env.example`. It must remain unset until the development instance is independently identified and approved. This change does not establish that the configured database is safe.

## 2. Files changed for Task 1.2

### Modified

- `.env.example` — documents `PRISMA_MIGRATION_ALLOWED_TARGETS`; default remains empty.
- `package.json` — adds the guard before the explicitly invoked migration command; `start` remains unchanged and migration-free.
- `src/app.ts` — generic database readiness/failure responses.
- `src/config/env.ts` — requires HTTPS origins in production.
- `src/middleware/errorHandler.ts` — fixed public error mapping and malformed-JSON handling.
- `src/server.ts` — accepts an optional bind host, defaulting to the existing `0.0.0.0`; tests pass loopback.
- `tests/app.test.cjs` — health, malformed JSON, unknown route, and error-redaction regressions.
- `tests/config.test.cjs` — missing/invalid configuration and environment-specific origin tests.
- `tests/startup.test.cjs` — loopback binding assertion.

### Created

- `scripts/validate-prisma-migration-target.cjs` — standalone fail-closed migration target validator.
- `tests/migration-target.test.cjs` — synthetic-URL allowlist tests; does not execute Prisma.
- `TASK-1.2-SECURITY-HARDENING-REPORT.md` — this report.

The initial Task 1.2 Git status already contained backend foundation changes from Task 1, including modifications to `.env.example`, `package.json`, and `src/server.ts`, plus untracked foundation files/tests and the Task 1.1 review report. Those changes were preserved. `src/config/database.ts` remains modified from Task 1 but was not changed in Task 1.2.

## 3. Review findings addressed

### M-01 — Public database health information

`GET /api/health/db` keeps its readiness check but no longer returns a `database` field or database-specific error code/message. Success reports generic readiness; failure returns HTTP 503 with `SERVICE_UNAVAILABLE` and a fixed message. Mock-backed tests cover success and a thrown fake database error and assert that its sentinel does not appear in the response or logs.

**Status:** Addressed for API response disclosure. The endpoint remains public and its HTTP status still reveals generic service readiness; no health-check authentication mechanism was added.

### M-02 — Public error messages

The error handler maps known codes to fixed status/message pairs. A mismatched or unknown `ApiError` and any unexpected exception receive a generic 500 response. Parser errors are mapped to a fixed 400. Raw exception messages, stack traces, and request bodies are not emitted. Server logs contain only fixed classifications or known safe error codes, not arbitrary exception detail.

Tests pass an `ApiError` containing a synthetic token and an unexpected error containing a synthetic password, then verify neither response nor logs contain those values.

**Status:** Addressed for current error handling. Detailed exception diagnostics are deliberately not logged because arbitrary errors may contain secrets; this limits diagnostic detail and is a remaining observability trade-off.

### M-03 — Production HTTPS origins

`parseAppConfig` rejects HTTP origins when `NODE_ENV=production` and preserves HTTPS production origins and localhost HTTP in development. Tests also cover malformed origin formats.

**Status:** Addressed for the configuration path. CORS remains an origin policy, not authentication or authorization.

### M-04 — Explicit Prisma migration safeguards

`npm run prisma:deploy` invokes `scripts/validate-prisma-migration-target.cjs` before `prisma migrate deploy`. The guard requires:

1. `NODE_ENV=development`;
2. `DATABASE_URL`;
3. a non-empty `PRISMA_MIGRATION_ALLOWED_TARGETS`; and
4. an exact match of host, port, and database against a comma-separated allowlist of MySQL target URLs without credentials.

Obvious `prod`, `production`, `stage`, and `staging` labels are rejected in target host/database names. Validation errors are fixed messages and do not print URLs or credentials. The guard loads environment configuration using the existing dotenv dependency.

Configure an allowlist entry only after independent verification and approval, in the form `mysql://<verified-development-host>:<port>/<database>` with no username, password, query, or fragment. Keep the actual credential-bearing connection string in the existing secret mechanism. Never use `NODE_ENV` alone as evidence of target identity.

Unit tests use synthetic URLs to cover valid exact matches, missing configuration, wrong runtime environment, unapproved host/port/database, production/staging labels, malformed URLs, and credential-bearing allowlist entries. The migration command itself was **not run**.

**Status:** Addressed in the explicit command path. Actual database identity/isolation remains unverified, and the example allowlist remains empty.

### L-01 — Malformed JSON

Recognized Express JSON parser syntax errors return HTTP 400 with `INVALID_JSON` and a fixed message. The submitted body and parser message are not returned. A request-body sentinel regression test passes.

**Status:** Addressed and tested.

### L-02 — Test listener binding

`startServer` accepts an optional bind host and preserves `0.0.0.0` as its default. The startup test passes `127.0.0.1` with port `0`, asserts the bound address, then awaits shutdown and verifies the injected database mock was not queried and was disconnected.

**Status:** Addressed and tested.

### L-04 — Regression coverage

Added coverage for missing database configuration, malformed database URL, invalid port, valid HTTPS production origin, rejected HTTP production origin, localhost HTTP development origin, invalid origin format, malformed JSON, unknown route, safe application errors, unexpected errors, secret/message redaction, health success/failure, migration guard acceptance/rejection, migration-free normal start, and startup shutdown with a mocked database.

**Status:** Addressed for the cases listed in this task; no real database is used by these tests.

## 4. Deferred findings

### L-03 — Shutdown drain deadline

Deferred. No deployment termination grace period or long-lived request/WebSocket behavior is established in the reviewed backend configuration. Choosing and enforcing a timeout without those operational requirements could interrupt valid requests or conflict with the hosting platform. The existing graceful `server.close` path and Prisma disconnect remain unchanged; the isolated startup test confirms that ordinary shutdown completes.

### L-05 — Node runtime floor

Deferred. No supported deployment/CI Node version was established in the reviewed repository configuration. No `engines` requirement was added. The built-in test runner and global `fetch` are used as before; document/set a runtime floor when deployment assumptions are confirmed.

## 5. Tests and verification

Executed from `E:\Amol\PsycheDecode\PsycheDecode_Backend`:

| Command | Result |
|---|---|
| `npm test` | Passed. Build completed; **25 tests passed, 0 failed**. |
| `npm run typecheck` | Passed (`tsc --noEmit`). |
| `npm run build` | Passed (`prisma generate && tsc`). |
| `git diff --check` | Passed. Git emitted non-fatal line-ending warnings for already modified files. |

Before running these commands, the scripts were inspected. `npm test` and `npm run build` execute `prisma generate` and TypeScript compilation; `npm run typecheck` runs only TypeScript. None invokes `prisma:deploy`, `prisma migrate`, a seed, or a database query. The Prisma generator loaded local environment configuration but did not connect to MySQL.

The migration-guard unit tests call only the validator with synthetic values. They do not execute the CLI migration command or connect to a database.

## 6. Database, migration, and scope confirmations

- No MySQL or other live database connection was made.
- No migration, seed, `db push`, reset, or database write was executed.
- `npm start` remains `node dist/server.js` and is migration-free.
- `npm run prisma:deploy` was not executed.
- No Prisma schema, migration, or package-lock file was modified.
- No frontend source/configuration, Docker, Dokploy, hosting, or deployment configuration was changed.
- No dependency was added.
- No credential or actual secret was added to source control. The new tests use synthetic sentinels only; `.env.example` contains placeholders and an empty migration allowlist.
- Existing Task 1 working-tree changes were preserved.

## 7. Remaining risks and recommendations

1. The target database is still unverified. Do not populate `PRISMA_MIGRATION_ALLOWED_TARGETS` or run migrations until independent development-instance and account-isolation evidence is reviewed.
2. The allowlist is a positive configuration control, not proof by itself. Protect its configuration from unauthorized changes and review every entry.
3. The generic public readiness status still signals service availability at the HTTP status level. Restrict the endpoint at the network edge if that disclosure is unacceptable.
4. Safe error logging intentionally omits raw exception details. Add structured diagnostics only with a reviewed redaction policy.
5. Authentication, authorization, secure session behavior, and auth-specific rate limiting remain unimplemented and untested.
6. Confirm hosting shutdown grace period and supported Node runtime before addressing L-03/L-05.

## 8. Final Git status summary

After the changes and report, the backend worktree contains:

```text
 M .env.example
 M package.json
 M src/config/database.ts
 M src/server.ts
?? TASK-1.1-BACKEND-FOUNDATION-REVIEW.md
?? TASK-1.2-SECURITY-HARDENING-REPORT.md
?? scripts/validate-prisma-migration-target.cjs
?? src/app.ts
?? src/config/env.ts
?? src/middleware/errorHandler.ts
?? tests/app.test.cjs
?? tests/config.test.cjs
?? tests/migration-target.test.cjs
?? tests/startup.test.cjs
```

`src/config/database.ts`, `TASK-1.1-BACKEND-FOUNDATION-REVIEW.md`, and the previously untracked foundation files were present in the initial Task 1.2 status. No schema/migration/lockfile, frontend, or deployment file appears in the final changes.

## 9. Completion status

The requested hardening and tests completed successfully. The only intentional operational restriction is that migration execution remains blocked until an independently verified development target is explicitly allowlisted. No issue prevented safe completion of this bounded code-and-test task. Task 2/authentication has not been started.
