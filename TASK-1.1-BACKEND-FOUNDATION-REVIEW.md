# PsycheDecode — Task 1.1 Backend Foundation Code Review

**Review date:** 28 November 2026  
**Mode:** Read-only technical review  
**Repository:** `E:\Amol\PsycheDecode\PsycheDecode_Backend`

## Executive summary

The foundation changes separate normal startup from migrations, validate the core runtime configuration, use an injectable Express app, avoid returning raw database exceptions, and provide database-mocked tests using Node's built-in test runner. The review found no Critical or High-severity defect in the reviewed scope.

Several Medium/Low findings should be resolved or explicitly accepted before exposing authentication endpoints: `/api/health/db` reveals database availability; the error handler returns any `ApiError.message` directly; allowed HTTP origins are not restricted by environment; the global rate limiter is not a substitute for the role- and endpoint-specific controls required by D03; and the explicit migration script has no environment/approval guard.

No MySQL connection was made. This report does not authorize implementation, migration, or deployment.

## Scope and baseline

Reviewed the requested package, example configuration, server/app/configuration/database/error-handler source, tests, and the Stage 0 security/health requirements plus the confirmed D03 and D04 register entries. The working tree already contained backend foundation changes from Task 1. The backend baseline was branch `main`, commit `e223aefc94f5592d21351bf5f107e4b259274f30`; this review did not alter those files.

No tests, builds, Prisma commands, database commands, migrations, seeds, or deployment operations were run. No secret-bearing `.env` file was read. The decision references are the actual [Stage 1 decision register](../PsycheDecode_Frontend/STAGE-1-DECISION-REGISTER.md), [Stage 0 architecture proposal](../PsycheDecode_Frontend/STAGE-0-ARCHITECTURE-DESIGN.md), and D03/D04 policy entries in the register.

## Findings

### Medium

#### M-01 — Database health endpoint reveals dependency status

[`src/app.ts`](src/app.ts#L45) exposes `GET /api/health/db` without authentication or an internal-network check. Its response distinguishes `"connected"` from `"unavailable"`. [`src/server.ts`](src/server.ts#L16) binds the service to `0.0.0.0`; whether a public proxy exposes this endpoint is deployment-dependent and was not reviewed.

**Security implication:** If reachable externally, the endpoint gives unauthenticated callers database-availability and service-state information that can support infrastructure reconnaissance. It does not disclose the hostname, credentials, or raw database error.

**Recommendation:** Keep a minimal liveness response public if needed. Restrict dependency/readiness details to an internal health-check path/network, or return a generic readiness result that does not identify the database. This aligns with Stage 0's requirement that health responses not reveal database internals ([Stage 0, health/operations](../PsycheDecode_Frontend/STAGE-0-ARCHITECTURE-DESIGN.md#L1877)).

#### M-02 — `ApiError.message` is trusted as a public response

[`src/middleware/errorHandler.ts`](src/middleware/errorHandler.ts#L20) returns `error.message` for every `ApiError`. Current call sites in [`src/app.ts`](src/app.ts#L20) and [`src/app.ts`](src/app.ts#L53) use fixed, generic messages, and unknown errors are mapped to a generic 500 response. Thus the current database failure path does not expose the Prisma exception.

**Security implication:** A future handler could pass a raw validation, provider, or database error into `ApiError` and expose its message, including internal details. The current safety depends on all call sites remembering not to do so.

**Recommendation:** Map public error codes to fixed response messages (or distinguish public-safe message from internal cause) and constrain status codes to valid HTTP error statuses. Add a regression test that injects a secret-bearing internal error and verifies neither response nor logs contain it.

#### M-03 — Production configuration accepts insecure HTTP origins

[`src/config/env.ts`](src/config/env.ts#L37) validates that configured origins are HTTP or HTTPS, but does not read `NODE_ENV` or require HTTPS in production. The example's HTTP origin is appropriate for local development ([`.env.example`](.env.example#L4)), but the same scheme is accepted in a production configuration.

**Security implication:** This is not authentication bypass by itself; CORS is not an authorization boundary. It can undermine the browser security assumptions of the secure-cookie and CSRF controls required for D03 if an insecure production origin is later allowed.

**Recommendation:** Make production-origin validation environment-aware and require HTTPS for production browser origins. Preserve HTTP for local development/test. Enforce the eventual cookie and CSRF policy server-side independently of CORS.

#### M-04 — Explicit migration command is not environment-gated

[`package.json`](package.json#L10) makes `npm start` migration-free (`node dist/server.js`), and [`package.json`](package.json#L13) keeps `prisma migrate deploy` as a separately invoked command. The reviewed application startup code contains no migration call.

**Security/operations implication:** The explicit command still operates against whichever `DATABASE_URL` is active. The script itself does not verify the target environment, dedicated migration identity, approval, backup/recovery evidence, or target allowlist. A mistaken manual invocation could therefore target an unintended database.

**Recommendation:** Before any migration execution is authorized, use a separately controlled release operation with positive environment/host allowlisting, a dedicated migration identity, explicit per-environment approval, and a recorded recovery plan. Do not add a connection attempt to normal startup as a substitute for that gate.

### Low

#### L-01 — Malformed request-body errors are reported as internal errors

[`src/app.ts`](src/app.ts#L26) installs Express JSON parsing before the error handler. Parser errors that are not `ApiError` instances reach [`src/middleware/errorHandler.ts`](src/middleware/errorHandler.ts#L14) and are returned as `500 INTERNAL_SERVER_ERROR`, even when the input is malformed client JSON.

**Implication:** Clients receive an incorrect status and cannot distinguish malformed input from a server failure. The generic body avoids leaking parser internals.

**Recommendation:** Recognize only the body-parser malformed-JSON error shape and map it to a fixed `400 INVALID_JSON` response. Do not forward the parser message or request body. Add a test.

#### L-02 — Startup test binds its ephemeral listener on all interfaces

[`tests/startup.test.cjs`](tests/startup.test.cjs#L16) calls `startServer` with port `0`, while [`src/server.ts`](src/server.ts#L16) always listens on `0.0.0.0`. The test injects a mock database and stops the server, so it cannot query the real database; however, its short-lived health endpoints may be reachable on other local interfaces during the test.

**Recommendation:** Allow the host to be injected into `startServer` and bind the startup test to `127.0.0.1`. Keep the production binding explicit in deployment configuration.

#### L-03 — Graceful shutdown has no drain deadline

[`src/server.ts`](src/server.ts#L34) waits for `server.close` before disconnecting Prisma. This is orderly for ordinary short requests, but an indefinitely open request can prevent shutdown from completing.

**Recommendation:** Before adding long-lived requests or WebSockets, define a bounded shutdown deadline and a controlled forced-close path. Keep the current graceful close as the first step.

#### L-04 — Configuration and error-path test gaps

The current tests cover a healthy health response, a sanitized database failure, rejected CORS origin, startup/migration-script separation, valid configuration, invalid port, and malformed database URL ([`tests/app.test.cjs`](tests/app.test.cjs), [`tests/config.test.cjs`](tests/config.test.cjs), [`tests/startup.test.cjs`](tests/startup.test.cjs)).

They do not currently cover missing `DATABASE_URL`, invalid `FRONTEND_URL`, malformed JSON mapping, not-found behavior, or a generic unexpected exception response. The CommonJS tests are also excluded from the TypeScript compiler configuration.

**Recommendation:** Add focused tests for the listed input/error paths as their behavior is finalized. Keep database dependencies injected or mocked; if a future integration test is added, require an explicit disposable-database allowlist and fail closed for unknown targets.

#### L-05 — Test runner relies on local Node capabilities without a declared runtime floor

[`package.json`](package.json#L7) uses the built-in Node test runner and Node's global `fetch`, avoiding additional dependencies. The package does not declare a Node engine range.

**Implication:** These tests require a sufficiently recent Node runtime (the available test environment supports them), but the supported backend runtime/CI floor is not documented in this manifest.

**Recommendation:** Document or declare the supported Node version when the deployment/CI runtime is selected.

## Review objectives

### Startup and migrations

- **Pass:** The normal `start` script invokes only the compiled server. The server entrypoint has no migration import or command.
- **Pass:** `build` runs `prisma generate && tsc`; this does not execute migrations. `prisma:deploy` is explicit and is not referenced by `start`, `dev`, or application initialization.
- **Not verified by execution:** No scripts or application startup were run during this read-only review.
- **Operational caveat:** The explicit migration command still needs target and approval safeguards before anyone invokes it.

### Environment validation and configuration consistency

[`parseAppConfig`](src/config/env.ts#L6) rejects missing or malformed `DATABASE_URL`, invalid ports, and invalid/non-origin HTTP(S) `FRONTEND_URL` entries with fixed messages that do not echo the supplied values. `PORT` defaults to `8000`; [`.env.example`](.env.example#L2) uses `8000`. The example frontend origin on port `3000` matches the frontend Vite development script ([frontend `package.json`](../PsycheDecode_Frontend/package.json#L7)).

Validation is syntactic, not an environment identity or account-privilege check. `DATABASE_URL` validation does not establish that the database is development-only, that the account is least-privileged, or that transport is encrypted. Those facts require separate approved evidence. The configured connection's actual target was not inspected in this review.

### Logging and error handling

- Database query failures are caught in [`src/app.ts`](src/app.ts#L45) and converted to a generic `DATABASE_UNAVAILABLE` error.
- [`src/middleware/errorHandler.ts`](src/middleware/errorHandler.ts#L14) logs only a fixed message or error code for current errors; it does not print the raw exception.
- [`src/config/database.ts`](src/config/database.ts#L3) no longer enables Prisma's warning/error event logging.
- Current code does not return the connection string, password, SQL error, or Prisma exception to the health API response.
- Residual risk is M-02: arbitrary future `ApiError.message` values are sent to the client.

### Express 5 compatibility

`createApp` uses Express middleware/error-handler conventions. Express 5 forwards rejected promises from async route handlers to error middleware; the database health route explicitly catches its failure and calls `next` with a safe `ApiError`. The four-argument `ErrorRequestHandler` is registered after the routes. The `res.headersSent` branch delegates to Express as recommended. No Express 5 incompatibility was found in the reviewed paths.

### Prisma lifecycle and test isolation

[`src/config/database.ts`](src/config/database.ts#L3) constructs one shared Prisma client. There is no `$connect` or query in startup. `startServer` disconnects the injected/default client after the HTTP server closes ([`src/server.ts`](src/server.ts#L43)).

The tests inject a fake `$queryRaw` implementation into `createApp` and `startServer`; they do not call the singleton Prisma client's query method. The startup test asserts no query is made. `npm test` invokes a build, and the build's Prisma action is `prisma generate`, not a database connection. No test code reviewed contains migration, seed, or application-table access.

### Health disclosure

The health endpoint's database status is more detailed than Stage 0's proposed internal health response. See M-01. The current response does not disclose credentials, host, schema name, SQL, or exception messages.

## Stage 0 and D03/D04 alignment

| Requirement | Review result |
|---|---|
| Startup must not run migrations | Aligned: `start` is `node dist/server.js`; the only migration script is explicit. |
| Safe health responses | Partially aligned: errors are sanitized, but the public database-health response discloses dependency status (M-01). Stage 0 calls for no database internals ([Stage 0](../PsycheDecode_Frontend/STAGE-0-ARCHITECTURE-DESIGN.md#L1877)). |
| D03 password, session, MFA and recovery policies | Not implemented, as required for Task 1. This foundation does not claim or test those controls. |
| D03 Argon2id | The backend manifest still includes bcrypt and does not include Argon2id. No password hashing code exists, so this is not yet a runtime-policy violation; the authentication task must implement the confirmed Argon2id policy and must not select bcrypt merely because it is already installed. See [D03](../PsycheDecode_Frontend/STAGE-1-DECISION-REGISTER.md#L51). |
| D03 rate limiting | The app currently has one global 200-request/15-minute limiter ([`src/app.ts`](src/app.ts#L29)); it has no login or MFA endpoints. This does not yet satisfy D03's verification-attempt throttling requirement. Add identity/endpoint-aware controls before those flows ship. |
| D04 privileged provisioning, approval and audit | Not implemented, as required for Task 1. The foundation has no role-grant or break-glass behavior and does not claim D04 compliance. See [D04](../PsycheDecode_Frontend/STAGE-1-DECISION-REGISTER.md#L101). |
| Separate runtime and migration database identities | Not verifiable from code or example configuration. Stage 0 requires separate identities and least privilege; see the database checklist below. |

No architectural conflict was found in the limited foundation code beyond the health disclosure and the noted future D03 prerequisites. Authentication implementation remains a separate task.

## Test coverage gaps

1. Missing and malformed `FRONTEND_URL` cases; missing `DATABASE_URL` case.
2. Invalid JSON, 404, and generic unexpected-error responses.
3. Error-message redaction when a future handler constructs an error from a secret-bearing internal exception.
4. Production HTTPS-origin policy, if added.
5. Authentication-specific rate-limit behavior, once authentication exists.
6. Graceful shutdown deadline behavior, if long-lived requests are introduced.
7. Type checking of test files: the current tests are CommonJS and are not compiled by the application `tsconfig`.

The current tests do not test authentication, password hashing, session policy, MFA, RBAC, or authorization; no such feature is present in this foundation.

## Database verification checklist

**Do not connect until the target is positively identified as an isolated development database.** A local `.env`, `NODE_ENV=development`, a loopback host, or a database name alone is not sufficient proof.

- [ ] Obtain an authorized, current environment inventory identifying the intended development MySQL instance and its owner.
- [ ] Verify the actual host/port mapping and whether loopback resolves through a tunnel, proxy, container mapping, or remote forward.
- [ ] Confirm the target database is dedicated to development and separated from staging/production instances, credentials, networks, and backups.
- [ ] Confirm the intended database name using an independent environment record, without querying application tables.
- [ ] Obtain evidence that the application runtime account is least-privileged and distinct from a migration account. Do not reveal account passwords.
- [ ] After target and access approval, use read-only metadata statements only: `DATABASE()`, `@@hostname`, `@@port`, `@@read_only`, and `CURRENT_USER()`.
- [ ] Review grants only if safely authorized; verify runtime cannot perform DDL or access unrelated databases. Do not print connection strings or credentials.
- [ ] Record the evidence and reviewer conclusion; if any identity, isolation, or grant remains ambiguous, stop and do not connect.

No checklist item was performed against MySQL for this review.

## Readiness recommendation

**Conditionally ready for a bounded authentication implementation task in isolated development/test environments; not ready to expose authentication or client-data APIs publicly.**

Before any authentication endpoint is exposed, close or explicitly accept M-01 through M-04, add D03-specific login/MFA/reset/session throttling and secure-origin/cookie/CSRF requirements, and use Argon2id as confirmed. Preserve the existing migration-free startup and keep any future migration operation separately approved and environment-verified. D04 privileged provisioning, independent approval, monitoring, and audit requirements must be designed and tested before privileged account operations are enabled.

## Database review result

No MySQL connection was made. Database identity, isolation, read-only status, current user, and account grants remain **unverified**. No schema, migration, or data was modified.
