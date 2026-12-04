# PsycheDecode — Task 2.1: Authentication Architecture and Existing User Model Review

**Review type:** Read-only architecture review  
**Scope:** Backend repository only; no database connection or database operation was made.  
**Decision basis:** D03 authentication requirements and D04 privileged-access decisions supplied for this task.  
**Status:** Findings below describe the checked-in/current working-tree implementation separately from proposed work. No authentication feature or schema change is implemented here.

## 1. Existing backend architecture

### Application structure

- `package.json` defines an Express 5 / TypeScript 6 application. `npm test` builds and then invokes Node's test runner; `npm run build` invokes `prisma generate` and TypeScript compilation. The explicit `prisma:deploy` script runs a migration-target validator before `prisma migrate deploy`. No command was run during this review.
- `src/server.ts` creates the Express application and starts listening on `0.0.0.0` by default. It registers SIGTERM/SIGINT shutdown handling and disconnects Prisma on shutdown.
- `src/app.ts` applies Helmet, credentialed CORS, JSON parsing, and one process-memory `express-rate-limit` limiter (200 requests per 15 minutes). It exposes service and database health routes, then a 404 and centralized error handler. There are no authentication routes or route/controller/service modules in the inspected source tree.
- `src/config/env.ts` validates `PORT`, `DATABASE_URL`, and comma-separated `FRONTEND_URL` origins; production origins must use HTTPS. The Prisma schema also references `SHADOW_DATABASE_URL`. The `.env.example` variable names are `DATABASE_URL`, `FRONTEND_URL`, `NODE_ENV`, `PORT`, and `PRISMA_MIGRATION_ALLOWED_TARGETS`. **Values were not read or reported.**
- `src/config/database.ts` constructs a `PrismaClient`; it does not itself run a query. The database health handler can run `SELECT 1` when invoked, but no health endpoint or database operation was invoked in this review.
- `src/middleware/errorHandler.ts` sanitizes public errors and avoids logging exception contents. This is request error handling, not a security audit trail.
- The only inspected Prisma migration is the initial `users` table migration. No authentication tables or models are present.
- No separate test database configuration was identified. Existing tests use fake database objects or synthetic configuration values, but `src/server.ts` imports `dotenv/config`; future tests must explicitly prevent a developer/production `.env` from supplying production credentials.

### Existing tests

The current tests cover app health/error behavior, configuration parsing, startup/shutdown with a fake database client, and migration-target validation. They do not test authentication, authorization, password handling, sessions, MFA, reset flows, lockout, or audit events. The tests were inspected but **not run** to avoid building/generating Prisma artifacts or risking inherited database credentials.

### Environment and database restrictions

No `.env` values or credentials were read. No MySQL connection, SQL statement, Prisma command, database write, migration, seed, or schema push was run.

The project context provided for this review notes a local SSH tunnel on port `13308` and an earlier backend database configuration referencing `13307`. Neither configuration was changed or tested. The actual `DATABASE_URL` value was not inspected. A future authentication migration must be reviewed and explicitly authorized before deployment; the production database is not an implicit migration target.

## 2. Current User model assessment

The current Prisma `User` model maps to `users` and contains:

| Field | Current definition | Assessment |
|---|---|---|
| `id` | UUID string, `CHAR(36)`, primary key | Suitable stable identifier. |
| `fullName` | Required `VARCHAR(150)` | Profile field; not authentication proof. |
| `email` | Required, unique `VARCHAR(191)` | Login identifier. Normalize consistently and validate existing case/whitespace variants before relying on uniqueness semantics. |
| `passwordHash` | Required `VARCHAR(255)` | A hash is represented, but neither algorithm nor current stored values are known. Presence does not establish that authentication or safe hashing exists. |
| `role` | `UserRole`, defaults to `CLIENT` | Role category only; the schema does not define permissions, clinical scope, or approval evidence. |
| `status` | `AccountStatus`, defaults to `ACTIVE` | Basic active/inactive/suspended status. No pending-review or lockout state exists. |
| `createdAt`, `updatedAt` | Timestamps | General lifecycle timestamps, not security-event history. |

Indexes exist for `email` (unique), `role`, and `status`. The schema has no authentication-specific relations or other user security fields. `passwordHash` is non-null, so an account without a password credential is not representable without a schema adjustment or a distinct credential model.

## 3. Existing role and account-status assessment

The current `UserRole` enum contains `SUPER_ADMIN`, `ADMIN`, `PSYCHOLOGIST`, `COUNSELLOR`, `INTERN`, and `CLIENT`. It does **not** contain `PROFESSIONAL`, `RECEPTIONIST_COORDINATOR`, or `GUARDIAN`. `AccountStatus` contains only `ACTIVE`, `INACTIVE`, and `SUSPENDED`.

There is no backend role/permission middleware. A role value in this enum is not an authorization policy. Any frontend role gating would be presentation only and cannot secure backend endpoints. Authorization must be enforced server-side on each protected operation using the authenticated account's current status and approved privileges.

### Legacy mapping assessment (no records changed)

| Existing role / requested category | Approved handling | Review notes |
|---|---|---|
| `SUPER_ADMIN` | Retain category subject to validation | Validate each existing account and its provenance; do not treat a role value alone as proof of approval or grant additional scope. |
| `ADMIN` | Retain category subject to validation | Confirm authorized assignment and least-privilege scope. |
| `CLIENT` | Retain category subject to validation | Validate account identity/status; no credential or clinical-record access is implied by the role mapping. |
| `PSYCHOLOGIST` | Individually review before mapping to `PROFESSIONAL` | Verify credentials and approval before activation; keep evidence and decision in the approved workflow. |
| `COUNSELLOR` | Individually review before mapping to `PROFESSIONAL` | Same individual review and credential verification; do not bulk-map. |
| `INTERN` | Inactive/pending until reviewed | The current status enum has no `PENDING`; an interim policy/status representation must be decided before migration. No clinical scope by default. |
| `RECEPTIONIST_COORDINATOR` | Provision only through approved processes | This role is absent from the enum; no automatic role conversion or credential issuance. |
| `GUARDIAN` | Provision only through approved processes | This role is absent from the enum; determine relationship/consent model separately. |

Role mapping must not automatically grant credentials, clinical scope, or clinical-record access. Existing `passwordHash` values and account status require individual validation; do not assume the legacy hash algorithm, password quality, identity verification, or current account owner.

## 4. Authentication implementation status and D03 gap analysis

**Observed:** Authentication is not implemented. The source search found only the Prisma `UserRole` and `passwordHash` references for auth-related terms. Dependencies for bcrypt, JWT, cookies, and general rate limiting appear in the manifest, but their presence is not evidence that authentication is implemented. No sessions, MFA, password reset, authorization middleware, account lockout, or durable security audit logging were found.

| D03 requirement | Current state | Required implementation |
|---|---|---|
| Email/password login only for initial release | No login endpoint | Add account lookup, generic failure responses, credential verification, status checks, and session issue; do not add Google or mobile sign-in. |
| Minimum 12-character password; broad character support; no routine forced rotation | No password policy or password update flow | Validate minimum length at set/change/reset time; support upper/lower/number/special characters without arbitrary composition restrictions. Do not force periodic changes absent a security reason. |
| Block common and compromised passwords | Not present | Use an offline/common-password blocklist and an approved privacy-preserving compromised-password check; never transmit raw passwords to an external service. |
| Argon2id; never store plaintext | No hash/verify code found; `bcrypt` is listed | Add an Argon2id implementation, hash on password creation/change, verify safely, and support controlled rehash on successful authentication. Never log or persist raw passwords. Establish treatment of existing hashes before enabling login. |
| 30-minute inactivity; remember-me up to 7 days on trusted devices | No sessions or trusted-device model | Store server-side sessions with last-activity and absolute expiry. A remember-me choice must not itself silently establish device trust. Set a hard maximum of seven days only for an explicitly trusted device/session. |
| Re-authentication for sensitive operations; logout and revoke-all | No session or re-authentication flow | Require recent password/MFA verification for sensitive actions. Revoke the current session on logout and support revocation of all user sessions on request. |
| Mandatory TOTP MFA for privileged/staff roles; optional for client/guardian | No MFA | Add enrollment/confirmation/challenge, encrypted secret storage, recovery codes, replay protection, and role-aware enforcement. |
| Password reset | No reset endpoint or token model | Add generic request responses, single-use 15-minute reset tokens, safe email delivery, session revocation after completion, and separate secure recovery for mandatory-MFA accounts. |

## 5. D04 privileged-access implementation gap analysis

None of the following controls currently exists in the inspected backend:

- **Initial `SUPER_ADMIN`:** No controlled bootstrap path. Design a one-time operator-controlled setup process that cannot be triggered by public self-registration; disable or make it unavailable after initial provisioning.
- **Subsequent `SUPER_ADMIN` creation:** Require explicit approval by an existing `SUPER_ADMIN`, with a recorded actor, approver, target, reason, and outcome. Do not provide public self-promotion.
- **`ADMIN` / `PROFESSIONAL` assignment:** Restrict assignment to the approved privileged workflow, validate target and actor permissions server-side, and prevent self-assignment or self-escalation.
- **Professional activation:** Require credential verification and recorded approval before `PROFESSIONAL` activation. A legacy `PSYCHOLOGIST`/`COUNSELLOR` role alone is not credential verification.
- **Break-glass:** Keep disabled; do not add an undocumented bypass, shared emergency credential, or unaudited override.
- **Audit:** Record privileged role, account status, credential-review, and session/security actions in durable append-only audit events. Current sanitized console errors are not an audit log.
- **Access reviews:** No review workflow, evidence, or schedule exists. Define reviewer independence, scope, cadence, exception handling, and evidence retention before implementing automated reviews.

Authorization must be checked by the API for every privileged action. Reject attempts to change the caller's own privilege through ordinary user-edit endpoints. Role and account status should be re-read or reliably invalidated on privilege changes so stale sessions cannot preserve revoked access.

## 6. Proposed authentication data structures (not implemented)

These are logical proposals; exact names/types and retention must be reviewed before schema work. Foreign keys should reference `User.id`. Use transactions for single-use token/code consumption and related session revocation. None of the following models exists today.

| Model / purpose | Proposed fields and constraints | Relationships, sensitive data, indexes, security and migration |
|---|---|---|
| **`User` authentication extensions** — account verification, password lifecycle, and revocation state | Keep `passwordHash`; consider `emailVerifiedAt`, `passwordChangedAt`, and an integer `authVersion` for broad credential/session invalidation. If lockout counters are selected, fields might include `failedLoginCount` and `lockedUntil`, with careful reset rules. | No new unique key beyond normalized email. Existing email uniqueness/collation and duplicate variants must be checked before normalization. Hash is sensitive credential material; no plaintext. Add only fields justified by finalized flows. **Schema migration likely required** for new fields and any pending status or role changes. |
| **`AuthSession`** — server-side session and revocation | Random opaque session token represented by a one-way `tokenHash` (unique); `userId`; `createdAt`, `lastSeenAt`, `idleExpiresAt`, `absoluteExpiresAt`, `revokedAt`; optional `rememberMe`, `trustedAt`, `reauthenticatedAt`, and a non-secret device label. | Many-to-one `User`. Index `(userId, revokedAt)`, `absoluteExpiresAt`, and potentially `(userId, lastSeenAt)` for management/cleanup. Raw bearer token is highly sensitive and must never be stored/logged; hash at rest and compare safely. Revoke atomically; enforce 30-minute idle and 7-day maximum as applicable. **New table/migration required.** |
| **`MfaConfiguration`** — TOTP enrollment and replay protection | Unique `userId`; encrypted secret/ciphertext, nonce/IV, authentication tag and key version (or equivalent envelope-encryption metadata); `pending/confirmed` state and timestamps; `lastAcceptedTimeStep` for replay defense. | One-to-one `User`; unique `userId`. Ciphertext and metadata are sensitive; encrypt using managed key/envelope encryption, separate key material from DB, support rotation, and never expose the secret after enrollment confirmation. Store/update accepted time step atomically. **New table/migration required.** |
| **`RecoveryCode`** — one-use MFA recovery | `id`, `userId`, unique per-user `codeHash`, `createdAt`, nullable `usedAt`; optionally generation/batch identifier for replacement. | Many-to-one `User`; unique `(userId, codeHash)` and index `(userId, usedAt)`. Show raw codes only once; store only a strong hash (or keyed hash for random high-entropy codes); consume exactly once in a transaction. Replacement invalidates the previous batch. **New table/migration required.** |
| **`PasswordResetToken`** — single-use, short-lived reset | `id`, `userId`, unique `tokenHash`, `createdAt`, `expiresAt`, nullable `usedAt`; optional non-secret request correlation ID. | Many-to-one `User`; index `(userId, expiresAt)` and expiry cleanup index. Store only token hash; enforce 15-minute expiry and one-time use atomically, avoid account enumeration, and revoke sessions after successful reset. **New table/migration required.** |
| **`SecurityAuditEvent`** — durable accountability | `id`, occurred timestamp, event type, outcome, nullable actor/subject user IDs, reason/approval reference, request/correlation ID, and carefully minimized source metadata. | Nullable relations to `User` as actor/subject, with a retention/deletion policy. Index `(subjectUserId, occurredAt)`, `(actorUserId, occurredAt)`, and `occurredAt`. Append-only by application policy; never capture passwords, raw tokens, TOTP secrets/codes, reset links, or full credential-bearing requests. Protect access and retention. **New table/migration required.** |
| **Rate limiting / lockout support** — protect login, reset, MFA, recovery | Prefer a shared, bounded TTL store for per-IP and per-account throttles, using keyed/pseudonymous normalized identifiers. If database persistence is selected instead, a bucket could hold unique `bucketKeyHash`, `windowStartedAt`, `attemptCount`, and `blockedUntil`. | A bucket need not relate directly to a user; its key is sensitive/pseudonymous and should not be a raw email/IP. Index/unique key on `bucketKeyHash`, plus expiry for cleanup. Avoid permanent account lockout that enables targeted denial of service; combine progressive delay, rate limits, monitoring, and recovery. **No Prisma model is inherently required if an approved shared rate-limit store is used; otherwise a new table/migration is required.** |

Potential role/status enum additions (including `PROFESSIONAL`, `RECEPTIONIST_COORDINATOR`, `GUARDIAN`, and a pending/review state if approved) are also schema changes. Enum migration compatibility, existing values, rollback, and deployment sequencing require review. There is no authorization model in the current schema; a future permission/grant model may be preferable to expanding role conditionals, but its scope should be decided before implementing role-specific APIs.

## 7. Proposed API endpoint inventory (not implemented)

All responses and error details must avoid revealing whether an email/account exists, whether a password was close/correct, or whether a privileged target exists. Apply schema validation, throttling, audit events where appropriate, and server-side authorization.

| Endpoint | Purpose and controls |
|---|---|
| `POST /api/auth/login` | Email/password authentication; generic failures; rate-limited; if MFA is enabled, return a short-lived, narrowly scoped MFA challenge rather than a full session until verified. |
| `POST /api/auth/mfa/challenge` | Verify TOTP for the pending login, apply rate limits and replay checks, then issue session. |
| `POST /api/auth/logout` | Revoke only the current server-side session immediately and clear the cookie. |
| `POST /api/auth/logout-all` | Revoke all active sessions for the authenticated user; require re-authentication/MFA confirmation. |
| `GET /api/auth/me` | Return minimal authenticated account identity, current status, role, and MFA state; never return secrets or hashes. |
| `GET /api/auth/sessions`, `DELETE /api/auth/sessions/:id` | List/revoke the user's own sessions; do not expose bearer tokens; re-authenticate sensitive revocation as policy requires. |
| `POST /api/auth/reauthenticate` | Verify password and required MFA, mark a short recent-authentication interval for sensitive actions. Do not return or rotate credentials unnecessarily. |
| `POST /api/auth/password/change` | Require current password and MFA where applicable; enforce new-password policy; revoke other sessions or all sessions according to approved policy. |
| `POST /api/auth/password-reset/request` | Always return the same public response; rate-limit by source and normalized account; send a single-use link only for eligible accounts. |
| `POST /api/auth/password-reset/complete` | Validate hashed token, expiry and one-use semantics; set Argon2id hash; revoke all sessions; audit outcome without storing the token. |
| `POST /api/auth/mfa/enrollment/start`, `POST /api/auth/mfa/enrollment/confirm` | Authenticated/recently re-authenticated setup; secret returned only at start over HTTPS; confirm TOTP before enabling; persist encrypted secret and issue one-time recovery codes. |
| `POST /api/auth/mfa/disable`, `POST /api/auth/mfa/recovery-codes/rotate` | Require recent password/MFA verification. Do not allow disabling mandatory MFA while the account retains a mandatory-MFA role. Rotation invalidates old codes. |
| `POST /api/auth/mfa/recovery` | Separate secure recovery flow, especially for mandatory-MFA roles; requires controlled identity/approval checks and audit. Do not treat password reset as MFA recovery. |
| Internal/operator-only bootstrap and privileged account/role operations | No public `SUPER_ADMIN` registration endpoint. Use a one-time controlled initial setup and explicitly approved subsequent `SUPER_ADMIN` creation. Restrict `ADMIN`/`PROFESSIONAL` assignment and activation to an approved workflow, with credential verification for professionals. Endpoint shape and operators must be decided before implementation. |

At the time of this review, there was no public registration endpoint in the initial D03 scope. This historical statement is superseded by the confirmed Phase 1 decision recorded in `TASK-2.2-FINAL-AUTHENTICATION-ARCHITECTURE-AND-SCHEMA-DESIGN.md`: public registration is now permitted only for `CLIENT`, with backend-assigned role and mandatory email verification. Public professional, `SUPER_ADMIN`, and `GUARDIAN` registration remain prohibited; request-supplied role fields must never grant privilege.

## 8. Session, token, and request security recommendations

- **Session identifiers:** Generate opaque identifiers with a cryptographically secure random generator (at least 256 bits of entropy). Send the raw value only to the client once; store a cryptographic hash in the session table. Rotate after authentication, MFA completion, privilege changes, and other session-fixation boundaries.
- **Session lifecycle:** Enforce 30 minutes from last qualifying activity, with server-side sliding idle expiry and an absolute expiry. Remember-me is at most 7 days and only on a device meeting the approved trust policy. Maintain revocation state and reject revoked/expired sessions at the API. Logout revocation must take effect immediately; account-wide revoke must invalidate all sessions.
- **Cookies:** Prefer an opaque `HttpOnly`, `Secure`, appropriately `SameSite` cookie with narrow `Path`, no broad `Domain`, and an expiry consistent with the server session. Production must use HTTPS. Do not put bearer tokens in local storage, URLs, logs, or frontend state as a security boundary. Current code has CORS but does not mount `cookie-parser` or set auth cookies.
- **CSRF and origins:** Credentialed CORS is not CSRF protection. For cookie-authenticated state-changing requests, use a deliberate CSRF defense (e.g. synchronizer token or appropriately designed double-submit token), validate `Origin`/`Referer` against the configured allowlist, and reject unexpected/missing browser origins where policy requires. CORS currently accepts requests with no `Origin`; that behavior is not a CSRF check.
- **Origin validation:** Keep exact scheme/host/port allowlisting; do not use substring or wildcard matching for credentialed access. Test production HTTPS-only behavior. CORS preflight and API mutation origin rules should be separately explicit.
- **Rate limiting:** Existing single global in-memory 200/15-minute limiter is not sufficient for login, reset, MFA, or multi-instance deployments. Add endpoint-specific limits by IP and a keyed normalized account identifier; use a shared store for multiple replicas and trusted-proxy configuration appropriate to deployment. Avoid leaking which dimension caused rejection. Use progressive delays/monitoring rather than easy-to-abuse permanent account lockout.
- **Reset tokens:** Generate high-entropy single-use tokens, store only their hash, enforce 15-minute expiry atomically, invalidate previous tokens as policy requires, and avoid tokens in application logs/analytics/referrers. Generic request response and throttling prevent enumeration/abuse.
- **MFA and recovery:** Rate-limit challenges and recovery separately; prevent TOTP time-step reuse; compare codes in constant time where applicable; consume recovery codes exactly once; display codes once and store only hashes. Recovery for mandatory-MFA roles must include verified identity and controlled approval.
- **Encryption and key management:** Encrypt TOTP secrets with authenticated encryption/envelope encryption. Keep encryption keys in a managed secret/KMS facility separate from the MySQL database and source control; record key version for rotation. Do not reuse session/reset token hashes as encryption keys. No key-management dependency or configuration currently exists.
- **Logging and audit:** Add structured, durable security/privileged audit events with minimal metadata and defined access/retention. Redact passwords, cookies, authorization headers, reset URLs/tokens, MFA secrets/codes, and database connection strings. Operational request logs are not a substitute for auditable privilege-change records.
- **Frontend trust:** Treat browser role checks, route guards, hidden UI controls, and client-supplied role/session state as UX only. The backend must enforce identity, account status, authorization, re-authentication, and record-level scope.

## 9. Required dependencies and integration choices

No dependency was installed or changed during this review.

- **Argon2id:** Current manifest has `bcrypt`, not an Argon2 implementation. Add and maintain a suitable Argon2id library after implementation approval; use the approved work factor based on deployment performance testing. Existing bcrypt dependency does not satisfy D03's Argon2id requirement.
- **TOTP:** No TOTP library is present. Select a maintained implementation and verify its algorithm/clock-window/replay behavior, or implement only with reviewed cryptographic primitives.
- **Email delivery:** No reset-link delivery integration was identified. Select an approved provider and ensure generic API responses, URL allowlisting, secret redaction, delivery retries, and privacy controls.
- **Shared rate-limit storage:** `express-rate-limit` already exists, but its current configuration is process-local. A shared store (for example an approved Redis-backed store) may be required for multi-instance deployment.
- **Encryption/key management:** No field-encryption or KMS integration was identified. Choose managed key storage/envelope encryption and rotation before MFA-secret persistence.
- **Existing `jsonwebtoken` and `cookie-parser`:** Both are listed, but unused by the inspected app. A database-backed opaque session is the simpler fit for immediate revocation; do not introduce JWTs solely because the package is present. If JWT is later selected, define revocation, key rotation, audience/issuer, expiry, and CSRF/storage behavior explicitly.
- **Common/compromised passwords:** Select a maintainable offline blocklist or privacy-preserving breach-check mechanism. No such dependency/service was identified. Raw passwords must never be sent to a third party.

Exact dependency versions, provider choices, and environment variable names for new secrets should be approved during design; no credentials or deployment configuration are proposed in this report.

## 10. Database schema changes that may be required

Authentication requires at least new session, MFA, recovery-code, reset-token, and durable audit structures, plus associated foreign keys, uniqueness, expiry/query indexes, and possibly user authentication fields. Role/status enum changes may also be required for the approved role map and pending review. Rate-limit persistence is optional if a shared external store is selected.

Before any migration: inventory and validate legacy users/hashes/statuses without exposing credentials; check normalized email uniqueness and enum compatibility; decide treatment of users without verified identity/approved role; define rollback and dual-version deployment; validate the migration target using the project's safety guard; and obtain human approval. The production database and port configurations are not approved or accessed by this review. A migration is a likely implementation requirement, not authorization to apply one.

## 11. Test strategy

Add focused tests in the existing Node test-runner style with injected fake persistence/mail/clock/crypto boundaries where practical:

1. Password minimum length, supported characters, common/compromised-password rejection, Argon2id hash/verify, and absence of plaintext in stored/logged data.
2. Login success/failure, generic response consistency, inactive/suspended/pending rejection, role-independent credential checks, MFA-required challenge, and per-account/IP throttling.
3. Session random-token hashing, idle timeout, 7-day absolute remember-me cap, current logout, revoke-all, session-list ownership, and stale-session denial after privilege changes.
4. TOTP enrollment confirmation, invalid/replayed code rejection, role-based MFA enforcement, recovery-code one-time use/rotation, and rate limits.
5. Reset requests with identical public responses, token hash/expiry/single-use behavior, session revocation after reset, and separate mandatory-MFA recovery.
6. Cookie flags, CSRF/origin enforcement for unsafe requests, CORS preflight, and generic sanitized errors.
7. Authorization denial for self-escalation and unapproved role assignment; approval/credential-verification/audit requirements for privileged operations; append-only audit content excludes secrets.
8. Prisma integration tests only against an explicitly isolated disposable test database, never the Dokploy production database. Otherwise use repository/service fakes for unit tests.

**Test isolation requirement:** Existing `dotenv/config` loading in the server entrypoint makes it especially important that CI/tests have an explicit test-only environment and cannot see production `.env` credentials. Sanitize database variables before test process startup or avoid loading developer dotenv files in tests. Use only a synthetic local/test URL; do not run database-backed tests against the working production database. No tests were run for this review.

## 12. Implementation sequence for Tasks 2.2–2.7

Proposed sequence, subject to human review and approval:

1. **Task 2.2 — Auth foundation and schema design:** Confirm user/role/status policy, legacy account treatment, auth/session/MFA/audit models, key management, shared rate-limit store, migration plan, test isolation, and endpoint contracts. Implement only after architectural approval.
2. **Task 2.3 — Password and session authentication:** Add Argon2id password lifecycle, login, opaque server-side sessions, cookies, CSRF/origin enforcement, rate limiting, logout/revoke-all, and focused tests.
3. **Task 2.4 — MFA and recovery:** Add role-enforced TOTP enrollment/challenge, encrypted secret handling, replay prevention, one-time recovery codes, secure recovery, rate limiting, and tests.
4. **Task 2.5 — Password reset and sensitive-operation re-authentication:** Add generic reset request, single-use 15-minute tokens, email delivery, session revocation, password change, and re-authentication gates; test end-to-end using fakes.
5. **Task 2.6 — Authorization and privileged provisioning:** Add backend authorization policy/middleware and D04-controlled bootstrap/approval/credential-verification workflows. No public super-admin self-registration; add audit and anti-self-escalation tests.
6. **Task 2.7 — Legacy migration, access review, and release validation:** Perform approved per-account role/hash/status assessment and migration in a separately authorized task; complete access review controls, isolated test/build/security checks, deployment and rollback plan. Do not use production for automated tests.

Sequence may need adjustment if the reviewed schema or email/KMS/rate-limit integration choices require parallel infrastructure work. No task in this sequence is authorized by this report.

## 13. Unresolved decisions and risks

- What is the approved one-time initial `SUPER_ADMIN` bootstrap operator/process, and how is it permanently disabled afterward?
- Who may approve later `SUPER_ADMIN`, `ADMIN`, and `PROFESSIONAL` assignments; what evidence/reason is required; and how are approvals separated from requesters?
- What credential authority, evidence, reviewer, and expiry/re-verification rules apply to professionals?
- Which existing user records and password-hash formats are valid? What is the user-verification and legacy-hash transition strategy?
- How should pending/in-review states be represented, especially for `INTERN` and role migration? Should `AccountStatus` gain `PENDING`, or should provisioning state be separate?
- What constitutes a “trusted device” for the seven-day remember-me maximum, and how is trust established, revoked, and reviewed?
- Which email provider, link host/allowlist, delivery/retention policy, and account-recovery identity checks are approved?
- Which TOTP library, encryption/KMS service, key rotation process, and shared rate-limit store are approved?
- What are re-authentication freshness windows and session-revocation behavior after password/MFA/role changes?
- What are audit-event retention, access, integrity, privacy, and deletion rules? What access-review cadence and evidence retention are required?
- How will normalized email uniqueness be validated against existing data and MySQL collation behavior?
- Will authorization use a role-to-policy mapping or explicit permissions, and how will clinical record scope be modeled separately from account roles?
- The process-local global rate limiter and lack of an identified trusted-proxy configuration are risks behind a multi-instance/reverse-proxy deployment.
- Applying any schema migration to the working/production database is a separate, human-approved action. No connection or migration was attempted.

## 14. Git status before and after inspection

The initial status was recorded before inspection. Existing changes were preserved; no application, Prisma, migration, environment, frontend, test, or script file was edited.

**Before** (`git status --short --branch`):

```text
## main...origin/main
 M .env.example
 M package.json
 M src/config/database.ts
 M src/server.ts
?? TASK-1.1-BACKEND-FOUNDATION-REVIEW.md
?? TASK-1.2-SECURITY-HARDENING-REPORT.md
?? TASK-1.3-DATABASE-ENVIRONMENT-VERIFICATION-REPORT.md
?? scripts/
?? src/app.ts
?? src/config/env.ts
?? src/middleware/
?? tests/
```

**After** (`git status --short --branch`), the same pre-existing entries remained, with only this requested report added:

```text
## main...origin/main
 M .env.example
 M package.json
 M src/config/database.ts
 M src/server.ts
?? TASK-1.1-BACKEND-FOUNDATION-REVIEW.md
?? TASK-1.2-SECURITY-HARDENING-REPORT.md
?? TASK-1.3-DATABASE-ENVIRONMENT-VERIFICATION-REPORT.md
?? TASK-2.1-AUTHENTICATION-ARCHITECTURE-REVIEW.md
?? scripts/
?? src/app.ts
?? src/config/env.ts
?? src/middleware/
?? tests/
```

## Completion boundary

This report is the only requested deliverable. No authentication API, schema, migration, database record, environment file, dependency, frontend file, or Git history was modified. Work stops here pending human review of the proposed architecture.
