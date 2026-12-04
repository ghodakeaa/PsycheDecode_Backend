# PsycheDecode — Task 2.2: Final Authentication Architecture and Schema Design

**Document type:** Design specification with a scoped Phase 1 implementation amendment
**Repository reviewed:** `E:\Amol\PsycheDecode\PsycheDecode_Backend`  
**Organization boundary:** One organization per separate installation and database; no shared Release 1 organization/practice table  
**Database safety:** The Task 2.2 design audit made no MySQL connection or Prisma/database operation. The separately authorized Phase 1 implementation ran Prisma Client generation and an offline schema-to-schema diff only; it did not connect to MySQL or apply a migration.

## Status key

- **CONFIRMED** — directly required by the approved D03/D04 decisions.
- **EXISTING** — verified in the current repository or previous review baseline.
- **PROPOSED** — recommended technical design, not yet implemented.
- **PENDING** — requires human, operational, security, privacy, or qualified clinical approval.

No PENDING item below should be treated as approved merely because this document recommends an option.

## 1. Executive summary

**CONFIRMED:** Release 1 authenticates registered users with email and password only. Passwords must use Argon2id; staff/privileged account roles require TOTP MFA; sessions expire after 30 minutes idle and have a maximum seven-day remember-me lifetime on trusted devices. Password reset is generic, single-use, and expires after 15 minutes. D04 requires controlled privileged provisioning, independent approval where specified, no self-escalation, disabled break-glass, audit, and scheduled access reviews.

**EXISTING:** The backend is an Express 5 / TypeScript / Prisma / MySQL service. Phase 1 adds Client-only registration and email verification to the minimal `User` model. Opaque sessions, login, MFA, password reset, authorization middleware, and durable security audit remain unimplemented.

**PROPOSED for later phases:** Use opaque server-side sessions with high-entropy random tokens whose SHA-256 hashes are stored in MySQL; short-lived, purpose-bound MFA challenges; authenticated encryption for TOTP secrets; one-time hashed recovery/reset tokens; deny-by-default role-to-permission policy plus service-level object checks; explicit provisioning/approval records; and durable append-only audit events. Use a shared rate-limit backend for multi-instance production only after its availability and provider are approved.

**PENDING:** Argon2id production benchmark parameters; TOTP package; production email-delivery operations; encryption/KMS provider and key operations; shared rate-limit store; trusted-device semantics and whether device trust can ever suppress MFA (recommendation: no); re-authentication window; blocklist/compromised-password sources; detailed clinical/privacy permissions and guardian authority; access-review evidence/retention; exact numeric rate limits; and production migration approval. Phase 1 resolved email verification as a login prerequisite and implemented a 24-hour token lifetime. A Resend adapter is now available for development only.

This design deliberately avoids JWT as an assumed solution and does not assign clinical permissions from account roles. The Phase 1 user instruction separately authorized only the registration/verification implementation and an unapplied migration draft; this document does not authorize deployment, migration application, or database access.

## 2. Existing architecture baseline

The following is verified from the current backend and prior Task 1 reports; recommendations in those reports were not assumed to be implemented unless present in the current source.

- `package.json` uses Express 5, TypeScript, Prisma, MySQL, Zod, Helmet, CORS, `express-rate-limit`, Argon2id, Resend, bcrypt, `jsonwebtoken`, and `cookie-parser`. Argon2id is used for Phase 1 password hashing; Resend is wired only for explicitly configured development runs. No TOTP or shared rate-limit provider is configured.
- `src/app.ts` applies Helmet, credentialed CORS, JSON parsing, and a process-memory global limiter configured at 200 requests per 15 minutes. Phase 1 registration/verification routes also have endpoint-specific process-memory limits. Login/session routes remain absent.
- CORS allows requests without an `Origin` and uses an exact configured-origin list for requests with one. CORS is not a CSRF defense.
- `src/server.ts` imports `dotenv/config`, creates the app, listens on `0.0.0.0` by default, and handles shutdown. Tests can therefore load a developer `.env` unless the test process is isolated before module import.
- `src/config/env.ts` validates `PORT`, `DATABASE_URL`, `FRONTEND_URL`, and optional `EMAIL_VERIFICATION_URL`; production origins and configured verification URLs must use HTTPS. The Prisma schema also declares `SHADOW_DATABASE_URL`. This document did not inspect `.env` values.
- `src/config/database.ts` constructs a shared `PrismaClient`. Phase 1 adds a registration repository/service; login/session repositories remain absent.
- `src/middleware/errorHandler.ts` maps known codes to fixed public messages and sanitizes unexpected errors. This is not a durable security audit facility.
- The current Prisma schema has `User` identity/credential/role/status fields plus nullable `emailVerifiedAt`, and a one-to-one `EmailVerificationToken` model. `email` is unique; `role` and `status` are indexed. Current roles are `SUPER_ADMIN`, `ADMIN`, `PSYCHOLOGIST`, `COUNSELLOR`, `INTERN`, and `CLIENT`; statuses are `ACTIVE`, `INACTIVE`, and `SUSPENDED`.
- The existing initial migration still defines only the `users` baseline. Phase 1's additive SQL draft is outside `prisma/migrations` and has not been applied. There are no session/MFA/password-reset or role/permission relations.
- Existing tests cover app health/errors, environment parsing, startup/shutdown with a fake database client, migration-target validation, and registration/verification using mocked persistence and local-only email delivery. Login/session and authorization remain untested because they are not implemented.
- Task 1.3 previously documented database identity/isolation as unverified. It is not evidence that the present configuration is safe for migration. The current task's stated tunnel configuration was not inspected or tested.

## 3. Confirmed D03 and D04 decisions

### D03 authentication — CONFIRMED

- Email and password login only in initial release; no Google or mobile login.
- Password minimum 12 characters; support upper/lowercase, numbers, and special characters; block common and compromised passwords; no forced periodic change absent a security reason; Argon2id; never persist plaintext.
- 30-minute inactivity timeout; remember-me no longer than seven days on trusted devices; re-authenticate before sensitive operations; logout immediately invalidates the current session; users may revoke all sessions.
- Password changes, account deactivation, role changes, and permission changes revoke affected sessions.
- TOTP MFA is mandatory for `SUPER_ADMIN`, `ADMIN`, `PROFESSIONAL`, and `RECEPTIONIST_COORDINATOR`; optional for `CLIENT` and `GUARDIAN`. Secrets are encrypted; provide recovery codes and secure recovery; rate-limit and prevent TOTP reuse.
- Reset through registered email; secure one-use link, 15-minute expiry, generic public response, revoke sessions after success; mandatory-MFA roles require separate secure MFA recovery.

### D04 privileged access — CONFIRMED

- One-time controlled initial `SUPER_ADMIN`; no public super-admin self-registration.
- Subsequent `SUPER_ADMIN` creation requires approval by an existing `SUPER_ADMIN`.
- `SUPER_ADMIN` assigns `ADMIN`.
- `SUPER_ADMIN` or an authorized `ADMIN` may assign `PROFESSIONAL` after credential approval, or assign `RECEPTIONIST_COORDINATOR`.
- `CLIENT` may use the approved Phase 1 public registration flow; `GUARDIAN` provisioning uses a separately approved process.
- No self-escalation or self-approval; break-glass remains disabled.
- Privileged operations are audited.
- Monthly `SUPER_ADMIN`/`ADMIN` access reviews; quarterly `PROFESSIONAL`/`RECEPTIONIST_COORDINATOR` reviews; immediate review after employment/responsibility change or suspected compromise.

### Organization and role boundary — CONFIRMED

Each installation/database represents one organization. Release 1 must not add a shared multi-organization Practice model. Account role is separate from professional category, qualifications, credentials, credential verification, clinical scope, guardian relationships, consent, assignments, and service permissions. Role alone never grants clinical or clinical-record access.

### Phase 1 Client registration amendment — CONFIRMED

- Public self-registration is permitted only for Client / Patient (`CLIENT`) accounts.
- The backend assigns `CLIENT` and an unverified `INACTIVE` state. Public requests cannot assign role, status, permissions, or organization identifiers.
- A Client account becomes `ACTIVE` and email-verified only after a valid, unexpired, unused email-verification token is consumed.
- Email verification does not create an authenticated session; login and session issuance remain a separate phase.
- Professional and `SUPER_ADMIN` accounts remain invitation/approval or operator-provisioned only; there is no public registration path for them.
- Registration stores only name, normalized email, and an Argon2id password hash. Confirmation fields remain client-side; Country and Postal Code are not persisted.
- Email verification is required by this amendment. It supersedes the earlier open question about whether verification gates login.

## 4. Authentication architecture

### 4.1 Proposed components

1. **Express security boundary:** exact origin checks, CSRF validation, request-size limits, cookie parsing, endpoint-specific rate limits, and generic error responses.
2. **Route/controller layer:** validate request schemas and translate service outcomes to stable HTTP contracts; do not contain credential or permission business rules.
3. **Authentication service:** normalize identifiers, throttle, verify account state/password/MFA, issue/revoke sessions, and write security events.
4. **Authorization service:** resolve account role and approved permission grants, then perform object/relationship/scope checks in the service that reads or mutates a protected resource.
5. **Persistence layer:** Prisma repositories for `User`, session, MFA, reset, challenge, provisioning, and audit records. Consume one-use challenges/tokens and apply related changes transactionally.
6. **Security integrations:** Argon2id, TOTP, email, encryption/key management, and shared rate limiting behind narrow interfaces. Provider choices remain pending.

```mermaid
flowchart LR
    Browser[Browser client] -->|HTTPS, cookie, CSRF header| Edge[Trusted proxy / TLS termination]
    Edge --> Express[Express security middleware]
    Express --> Routes[Validated auth and protected routes]
    Routes --> Auth[Authentication service]
    Routes --> Authz[Authorization and object-scope service]
    Auth --> Throttle[Shared rate-limit interface]
    Auth --> Crypto[Password / TOTP / token interfaces]
    Auth --> Repo[Prisma repositories]
    Authz --> Repo
    Repo --> MySQL[(Single-installation MySQL)]
    Auth --> Mail[Email delivery interface]
    Auth --> KeyStore[Encryption key provider interface]
    Auth --> Audit[Security audit writer]
    Audit --> MySQL
```

The diagram shows interfaces, not selected infrastructure providers. Multi-organization data partitioning is not part of this design.

### 4.2 Session strategy

**PROPOSED:** Use opaque server-side sessions. Do not introduce JWT merely because `jsonwebtoken` is in the manifest. A database-backed opaque session provides immediate revocation, supports session listing, and avoids long-lived self-contained claims becoming stale after role/status changes. It adds a database lookup/touch or trusted shared-cache requirement to protected requests; this operational cost must be measured.

#### Session creation

1. Validate credentials and complete required MFA.
2. Generate at least 32 cryptographically random bytes; encode as base64url for the cookie.
3. Compute a one-way SHA-256 hash of the token and store only its fixed-length hex digest (`tokenHash`).
4. Create `AuthSession` with `createdAt`, `lastSeenAt`, `idleExpiresAt`, `absoluteExpiresAt`, user `authVersion`, optional approved `trustedDeviceId`, and a fresh CSRF-token hash.
5. Send the raw session token only in the cookie over HTTPS. Never return it in JSON, logs, URLs, audit metadata, analytics, or database fields.

#### Lookup and validation

For each authenticated request, hash the presented cookie and locate the session by unique token hash. Reject if missing, revoked, idle-expired, absolutely expired, associated user is not `ACTIVE`, user `authVersion` differs, or current account/role policy disallows the action. Authorization must use current database state or a cache with explicit invalidation; do not trust a stale role in browser state.

Use the stored `lastSeenAt`/`idleExpiresAt` to enforce 30 minutes of inactivity. Record activity in a way that cannot extend beyond the absolute expiry. Updating on every request is the simplest correct model but may create write load; batching/touch interval or a shared session cache requires performance measurement and must not extend sessions beyond 30 minutes from the last qualifying activity.

#### Rotation, revocation, and concurrency

- Do not carry a pre-auth identifier into an authenticated session. After MFA success, consume the challenge and create a fresh session.
- Rotate session token after re-authentication if session risk warrants it; after privilege elevation always invalidate target's old sessions and require fresh authentication/MFA.
- Logout transactionally revokes only the current session, then clears its cookie.
- Logout-all revokes all active sessions and increments `authVersion`.
- Password reset/change, account deactivation, role/permission changes revoke the affected user's sessions; recommended interpretation is revoke all sessions for that user and require login again. This realizes D03's invalidation requirement without ambiguity.
- A user may have multiple concurrent sessions. No maximum session count is specified; **PENDING** whether to cap concurrency. Recommended initial behavior: allow multiple and let the user list/revoke them; alert on unusual patterns rather than silently evicting valid sessions.
- Session listing returns safe metadata only (created/last-active time, label, trusted status, current-session indicator); never return a token hash or raw token.
- Device/session revocation must be ownership checked. Revocation of an unknown/other user's session returns a generic not-found response.

#### Re-authentication

Before sensitive changes, verify current password and mandatory MFA as applicable, then set `reauthenticatedAt` on the current session. A proposed five-minute freshness window is **PENDING** approval; recommend five minutes for password/MFA changes and privileged role operations, with shorter or transaction-specific proof for especially sensitive actions. A re-authentication timestamp is not a permanent authorization grant.

### 4.3 Login lifecycle and flow

```mermaid
sequenceDiagram
    actor U as User
    participant B as Browser
    participant E as Express/API
    participant R as Rate limiter
    participant A as Auth service
    participant D as Prisma/MySQL
    participant H as Argon2id/TOTP
    participant M as Email/audit adapters

    U->>B: Submit email and password
    B->>E: POST /api/auth/login + CSRF/origin proof
    E->>R: Consume IP and pseudonymous-account budget
    R-->>E: Allow or generic 429
    E->>A: Validated credentials
    A->>A: Normalize email; never log raw password
    A->>D: Lookup account by canonical email
    A->>H: Verify Argon2id or recognized legacy hash
    A->>D: Check status, auth version, MFA policy
    alt Unknown account, bad password, or ineligible status
        A->>M: Record minimized failed-login event
        A-->>E: Generic credential failure
        E-->>B: 401 generic error
    else Required MFA not enrolled
        A->>M: Audit setup-required state
        A-->>E: No authenticated session
        E-->>B: Generic next-step response; no privileged access
    else Mandatory or optional MFA enabled
        A->>D: Create short-lived hashed MFA challenge
        A-->>E: Challenge token only
        E-->>B: 202/200 MFA challenge response
        U->>B: Enter TOTP
        B->>E: POST /api/auth/mfa/challenge
        E->>R: Consume MFA attempt budget
        E->>A: Verify challenge and code
        A->>H: Verify TOTP and accepted time step
        A->>D: Atomically consume challenge and persist replay counter
        A->>D: Create session and audit successful login
        E-->>B: Set secure session cookie
    else MFA not enabled for optional role
        A->>D: Create session and audit successful login
        E-->>B: Set secure session cookie
    end
```

#### Failure behavior

- Unknown email, wrong password, and non-active account return the same public `401` body. Do not say “email not found,” “wrong password,” “account suspended,” or reveal password similarity.
- Do not skip password verification just because a user is missing. To reduce timing differences, use a fixed dummy Argon2id hash for missing accounts and keep work factors comparable.
- Mandatory-MFA accounts without an active MFA setup receive no authenticated session or privileged access. A controlled enrollment/recovery path may be offered only after identity proof; the exact public response and enrollment process are **PENDING**.
- Rate limit before expensive hashing; ensure account lookup paths do not leak existence through materially different rate-limit responses.
- Internal exceptions are sanitized. Audit records record outcome codes, not passwords, codes, raw tokens, or arbitrary request bodies.
- Return `429` with generic text and `Retry-After` when safe. Provider/store outage behavior is discussed under rate limiting.

## 5. Password security specification

### 5.1 Hashing interface and parameters

**CONFIRMED:** Argon2id is required; bcrypt alone is not compliant for newly set passwords.

**PROPOSED interface:** `hashPassword(plaintext) -> encodedArgon2idHash`, `verifyPassword(plaintext, storedHash) -> verified + needsRehash`, and `validatePassword(plaintext) -> policy result`. Keep the library behind an adapter so tests inject it and later parameter changes are manageable. The library must provide Argon2id, safe random salt generation, encoded parameter metadata, async operation, maintained native/prebuilt support for the deployment runtime, and no silent fallback to a weaker algorithm.

Use a unique library-generated salt per password. Store the standard encoded Argon2id representation in the existing `passwordHash` column; no separate salt column is needed. The current 255-character column is likely sufficient for a conventional encoded Argon2id hash, but verify the chosen format's maximum length before relying on it.

Memory, iterations, and parallelism must be selected by benchmark on production-equivalent hardware under concurrent login/reset load. A candidate baseline (for benchmarking only) is 64 MiB memory, three iterations, one lane; this value is **PENDING** security/performance approval, not a finalized policy. Require a documented minimum cost, capacity limits, and monitoring to prevent login-based resource exhaustion.

### 5.2 Password policy

- Enforce at least 12 Unicode characters; do not require a fixed uppercase/lowercase/number/symbol mix.
- Permit spaces and supported Unicode characters; do not silently trim or truncate passwords.
- Define and test a maximum input size before hashing to bound CPU/memory abuse. A 1,024-byte UTF-8 limit is a proposed starting ceiling, **PENDING** approval; reject oversize input, never truncate.
- Reject common passwords locally using a maintained blocklist and reject passwords found in a reviewed compromised-password corpus/check. Never send the raw password to a third party. A privacy-preserving range query or locally maintained list is preferable; provider and refresh policy remain **PENDING**.
- Do not force periodic changes absent a security reason. Require change/reset after suspected compromise or a verified credential incident.
- Never store plaintext, reversible-encrypted password, or raw password in logs, audit, analytics, crash reports, query tags, URLs, test snapshots, or database records.

### 5.3 Legacy hash transition

The current `passwordHash` field is non-null, but stored algorithms and values have not been verified. Do not assume they are bcrypt.

1. Before enabling login, inventory format metadata in an approved, credential-protective process; do not export/print hash strings.
2. Recognize only explicitly verified hash formats. Unknown/unrecognized values must fail closed with the same generic public login response.
3. For an identified, approved legacy format, use a temporary verifier only for that exact format. On successful verification, immediately create an Argon2id hash and compare-and-swap it into `passwordHash` inside a transaction before issuing the session.
4. If the hash is unknown, malformed, or too weak to verify safely, do not guess, bulk rewrite, or accept it. Offer account-by-account verified email reset/support. Reset email ownership and mandatory MFA recovery remain independent controls.
5. Never perform bulk hash migration or bulk reset. Do not keep plaintext between verify and rehash; process only in memory and clear references where feasible.
6. If rehash persistence fails, do not silently grant a login based on an un-upgraded legacy hash unless a separately approved temporary compatibility policy explicitly allows it.

### 5.4 Password change and reset interaction

Password change requires current password, current session, recent MFA for mandatory-MFA roles, and common/compromised-password screening. Recommended behavior is to revoke all sessions (including the current one), increment `authVersion`, audit the change, clear cookies, and require a fresh login. Password reset follows the same invalidation rule and never counts as MFA recovery.

## 6. Session and cookie specification

| Property | Proposed behavior |
|---|---|
| Identifier | 32 random bytes or more from the platform CSPRNG; base64url; unique per issuance. |
| Database storage | SHA-256 digest in `AuthSession.tokenHash` only; no raw bearer token. |
| Cookie name | Production candidate: `__Host-psychedecode.sid`; local HTTP candidate: `psychedecode.sid`. Final name is **PENDING** deployment/domain review. |
| `HttpOnly` | `true` for the session cookie. |
| `Secure` | Always `true` in production. For local development, use HTTPS if possible; allow `false` only for isolated loopback development, never production. |
| `SameSite` | `Lax` recommended. If frontend/API are truly cross-site, `None; Secure` may be necessary and requires stronger CSRF controls; deployment topology and choice are **PENDING**. |
| `Path` / `Domain` | `Path=/`; omit `Domain` (host-only). Production `__Host-` cookie requires Secure, Path `/`, and no Domain. |
| Expiration | Non-remember session uses a browser session cookie; server enforces idle expiry. Remember-me cookie max age must not exceed the session's absolute expiry (seven days maximum). |
| Rotation | New token after login/MFA; rotate at defined security boundaries. Never expose token in JSON or URL. |
| Clear | Logout sends matching cookie attributes with expired value and revokes server record. |
| Trusted device | Separate revocable device registration is proposed. Device trust is explicitly established after strong authentication; do not trust IP or user-agent fingerprint alone. |
| MFA bypass | **PENDING policy. Recommendation: trusted-device status must not bypass mandatory MFA in Release 1.** Remember-me extends session persistence only, never authorization. |

### CSRF, origin, and CORS

Cookie authentication is automatically attached by browsers, so unsafe methods (`POST`, `PUT`, `PATCH`, `DELETE`) require a CSRF defense. **PROPOSED:** per-session synchronizer token stored as a hash (`csrfTokenHash` on `AuthSession`), returned through a same-origin bootstrap/response channel, and required in `X-CSRF-Token`; rotate with session. For pre-login mutations (login and reset request), use an origin-bound pre-auth CSRF mechanism plus strict origin validation. Exact pre-auth token mechanics need implementation review.

- Validate `Origin` against exact configured origins for unsafe browser requests. Use `Referer` only as a fallback when policy permits; parse and compare origin, never substring-match.
- Requests without `Origin`: allow only explicitly defined non-browser/service cases or safe methods; for browser-cookie mutations, reject unless a validated CSRF token and approved policy justify it. This is **PENDING** final client integration behavior.
- `cors({ credentials: true })` only controls browser cross-origin response access; it does not prevent CSRF, authenticate a caller, or authorize a resource.
- Do not use wildcard origins with credentials. Ensure production origin configuration remains HTTPS.
- Set a restrictive `Referrer-Policy` (recommend `no-referrer` on password-reset pages) and avoid third-party scripts/analytics on credential/recovery screens.

### Device and concurrent-session rules

**PROPOSED:** A `TrustedDevice` record is user-approved after password+MFA, bound to a separate random device token whose hash is stored server-side. It is revocable, expires no later than seven days for remember-me purposes, and is not a fingerprint or MFA bypass. Session cookie remains a separate credential. Device token is HttpOnly/Secure, host-only, and never logged. If this distinction is too complex for Release 1, pending recommendation is to disable remember-me until a safe device policy exists rather than mark every browser trusted.

Provide session and device listing/revocation. Device labels are user-supplied, bounded, and sanitized; do not collect invasive fingerprints. Account-wide revoke, password reset/change, account deactivation, role changes, or permission changes revoke relevant device trust as well as sessions. Concurrent-session cap and treatment of shared/public computers are **PENDING**.

## 7. MFA and account recovery

### 7.1 TOTP enrollment and challenge

1. Authenticated user requests enrollment and passes recent password and, if already configured, current MFA verification.
2. Generate a cryptographically random TOTP secret using the selected TOTP library. Persist only authenticated-encrypted secret material and key-version metadata in `MfaConfiguration` with `PENDING` status.
3. Return the secret/otpauth URI once over HTTPS for manual entry/QR display. Do not log it, include it in analytics, or store it in frontend persistent storage.
4. Require a valid TOTP confirmation before activating. Enrollment is not complete until `confirmedAt` is set and status becomes `ACTIVE`.
5. Issue a batch of high-entropy recovery codes once; show them once and persist only hashes.
6. On login, verify password first. If MFA is enabled/mandatory, create a short-lived high-entropy `AuthChallenge` with purpose `LOGIN_MFA`, store only challenge hash, and return no session cookie.
7. Verify a TOTP code against an approved clock-skew window. Persist the accepted time step and consume the challenge atomically. Reject any time step less than or equal to `lastAcceptedTimeStep` to prevent reuse.
8. Only after successful MFA issue the authenticated session cookie.

Challenge lifetime and skew window are **PENDING**; recommended starting points are a five-minute challenge and narrow TOTP window (current step ±1), with attempt caps. The server clock must be monitored and synchronized.

### 7.2 Mandatory versus optional roles

Resolve MFA requirement from the account's current role on every login and protected request, not from a frontend setting or stale session claim:

- Mandatory: `SUPER_ADMIN`, `ADMIN`, `PROFESSIONAL`, `RECEPTIONIST_COORDINATOR`.
- Optional: `CLIENT`, `GUARDIAN`.

An account assigned a mandatory-MFA role must not receive administrative/service access until MFA is enrolled and confirmed. Role elevation should be a two-phase process: role approval recorded, target remains blocked from privileged actions, then MFA enrollment, then activation. Role change revokes old sessions and requires reauthentication.

### 7.3 Secret encryption and key management

Use authenticated encryption (for example AES-GCM) or approved envelope encryption. Store ciphertext, nonce/IV, authentication tag, algorithm/key version, and any non-secret envelope metadata. Never store key material in MySQL, `.env.example`, source control, audit data, or session tables. Keep encryption keys in a managed secret/KMS facility, with least-privilege access, rotation, backup/recovery, and key-version migration procedures.

KMS provider, encryption library, key rotation cadence, operator separation, and recovery behavior are **PENDING** human/security approval. Decryption should be limited to the MFA verification service; do not expose stored secrets through admin APIs.

### 7.4 Recovery codes and secure MFA recovery

- Generate multiple independent high-entropy codes; display once after MFA enrollment/rotation.
- Store only a strong hash (or approved keyed hash); enforce unique `(userId, codeHash)`; use constant-time comparison where applicable.
- Consume one code exactly once in a transaction. Mark `usedAt`; never return it again.
- Rotation requires recent password+MFA and invalidates all unused codes from the previous batch in one transaction.
- A lost factor for mandatory-MFA staff cannot be repaired by password reset alone. Use a separately approved identity-verification and approver workflow; require an independent reviewer, expire temporary recovery authorization, invalidate sessions/devices, re-enroll MFA, issue new recovery codes, and audit every step.
- Client/guardian recovery may use verified email plus additional checks as approved. Email ownership alone must not silently bypass a mandatory factor.

### 7.5 MFA disabling

Disabling MFA requires current password and a fresh TOTP/recovery proof. It must be rejected for accounts retaining a mandatory-MFA role. For optional roles, require a recent re-authentication and audit the action; whether additional delay/notification is required is **PENDING**.

## 8. Password reset and email delivery

### Reset flow

1. `POST /api/auth/password-reset/request` accepts an email, applies IP/account rate limits, and returns identical `202` response for every syntactically valid request whether or not an eligible account exists.
2. For an eligible registered account, generate a random token with at least 32 bytes entropy, hash it, invalidate previous unused tokens, and store a new token record with 15-minute expiry. Send the raw token only in the intended email link.
3. Use a fixed, approved frontend reset URL allowlist; never accept arbitrary redirect/host input. Prefer a URL fragment carrying the token so it is not sent in HTTP referrers or server request paths. The frontend must read it only to submit the completion request, remove it from browser history immediately, avoid analytics/third-party scripts, and use `Referrer-Policy: no-referrer`.
4. `POST /api/auth/password-reset/complete` accepts token and new password. Hash the presented token and find a record that is unused, not invalidated, and unexpired. Enforce password policy and compromised/common-password checks.
5. In one transaction mark token used; invalidate other outstanding reset tokens; update the Argon2id hash and `passwordChangedAt`; increment `authVersion`; revoke all sessions and trusted devices; add audit event. Send a confirmation notification without including secret material.
6. Return a generic success/failure response. Do not reveal whether the account existed, token was previously valid, or email delivery succeeded to the reset-request caller.

### Email integration

The development backend now has an opt-in Resend adapter. The developer reports that `psychedecode.com` is verified and has a development-only restricted API key; those external account/DNS facts were not independently inspected. **PENDING:** production provider operations, managed credential storage, data residency, delivery retries, bounce handling, and retention.

Define an adapter such as `sendPasswordReset({ verifiedRecipient, fixedUrl, expiry })`; callers provide only an approved destination and URL, never arbitrary host/redirect. Provider credentials remain in an approved secret manager and must not be added to repository files. A mail outage must not turn a generic API response into an account-existence signal; alert internally through redacted operational telemetry.

### Mandatory-MFA reset recovery

Password reset changes only the password. It does not reset, remove, or bypass MFA. Users who have lost a mandatory factor follow the separately controlled identity-verification/approval recovery flow. No general public endpoint may deactivate staff MFA based only on a reset email.

## 9. Proposed Prisma authentication schema

**PROPOSED design only:** no schema or migration file was changed. The schema excerpt below is illustrative and must be validated against the repository's Prisma version and MySQL deployment before implementation. Existing `User` fields remain; the account-role enum is expanded only in a future approved migration. Legacy enum values remain during staged migration.

### 9.1 Candidate Prisma schema excerpt

```prisma
enum UserRole {
  SUPER_ADMIN
  ADMIN
  PROFESSIONAL
  RECEPTIONIST_COORDINATOR
  CLIENT
  GUARDIAN
  PSYCHOLOGIST
  COUNSELLOR
  INTERN
}

enum AccountStatus {
  ACTIVE
  INACTIVE
  SUSPENDED
}

enum MfaEnrollmentStatus {
  PENDING
  ACTIVE
}

enum AuthChallengePurpose {
  LOGIN_MFA
}

enum RoleChangeStatus {
  REQUESTED
  APPROVED
  REJECTED
  COMPLETED
  CANCELLED
}

model User {
  id                    String        @id @default(uuid()) @db.Char(36)
  fullName              String        @db.VarChar(150)
  email                 String        @unique @db.VarChar(191)
  passwordHash          String        @db.VarChar(255)
  role                  UserRole      @default(CLIENT)
  status                AccountStatus @default(ACTIVE)
  emailVerifiedAt       DateTime?     @db.DateTime(3)
  passwordChangedAt     DateTime?     @db.DateTime(3)
  authVersion           Int           @default(0)
  createdAt             DateTime      @default(now()) @db.DateTime(3)
  updatedAt             DateTime      @updatedAt @db.DateTime(3)

  sessions              AuthSession[]
  emailVerificationToken EmailVerificationToken?
  trustedDevices        TrustedDevice[]
  mfaConfiguration      MfaConfiguration?
  recoveryCodes         RecoveryCode[]
  passwordResetTokens   PasswordResetToken[]
  authChallenges        AuthChallenge[]
  auditEventsAsActor    SecurityAuditEvent[] @relation("AuditActor")
  auditEventsAsSubject  SecurityAuditEvent[] @relation("AuditSubject")
  roleRequestsMade      RoleChangeRequest[] @relation("RoleRequester")
  roleRequestsFor       RoleChangeRequest[] @relation("RoleTarget")
  roleRequestsApproved  RoleChangeRequest[] @relation("RoleApprover")
  capabilityGrants      AdminCapabilityGrant[] @relation("GrantRecipient")
  capabilitiesGranted   AdminCapabilityGrant[] @relation("GrantIssuer")
  credentialReviews    ProfessionalCredentialReview[] @relation("CredentialSubject")
  credentialsReviewed  ProfessionalCredentialReview[] @relation("CredentialReviewer")

  @@index([role])
  @@index([status])
  @@map("users")
}

model EmailVerificationToken {
  id         String    @id @default(uuid()) @db.Char(36)
  userId     String    @unique @db.Char(36)
  tokenHash  String    @unique @db.Char(64)
  expiresAt  DateTime  @db.DateTime(3)
  consumedAt DateTime? @db.DateTime(3)
  createdAt  DateTime  @default(now()) @db.DateTime(3)

  user User @relation(fields: [userId], references: [id], onDelete: Cascade, onUpdate: Cascade)

  @@index([expiresAt])
  @@map("email_verification_tokens")
}

model AuthSession {
  id                String         @id @default(uuid()) @db.Char(36)
  userId            String         @db.Char(36)
  tokenHash         String         @unique @db.Char(64)
  csrfTokenHash     String         @db.Char(64)
  authVersion       Int
  createdAt         DateTime       @default(now()) @db.DateTime(3)
  lastSeenAt        DateTime       @db.DateTime(3)
  idleExpiresAt     DateTime       @db.DateTime(3)
  absoluteExpiresAt DateTime       @db.DateTime(3)
  revokedAt         DateTime?      @db.DateTime(3)
  rememberMe        Boolean        @default(false)
  trustedDeviceId   String?        @db.Char(36)
  reauthenticatedAt DateTime?      @db.DateTime(3)
  deviceLabel       String?        @db.VarChar(80)

  user              User           @relation(fields: [userId], references: [id], onDelete: Cascade)
  trustedDevice     TrustedDevice? @relation(fields: [trustedDeviceId], references: [id], onDelete: SetNull)

  @@index([userId, revokedAt])
  @@index([userId, lastSeenAt])
  @@index([absoluteExpiresAt])
  @@index([idleExpiresAt])
}

model TrustedDevice {
  id          String        @id @default(uuid()) @db.Char(36)
  userId      String        @db.Char(36)
  tokenHash   String        @unique @db.Char(64)
  label       String?       @db.VarChar(80)
  createdAt   DateTime      @default(now()) @db.DateTime(3)
  approvedAt  DateTime      @db.DateTime(3)
  lastUsedAt  DateTime?     @db.DateTime(3)
  expiresAt   DateTime      @db.DateTime(3)
  revokedAt   DateTime?     @db.DateTime(3)

  user        User          @relation(fields: [userId], references: [id], onDelete: Cascade)
  sessions    AuthSession[]

  @@index([userId, revokedAt])
  @@index([expiresAt])
}

model MfaConfiguration {
  id                    String              @id @default(uuid()) @db.Char(36)
  userId                String              @unique @db.Char(36)
  encryptedSecret       Bytes               @db.VarBinary(512)
  nonce                 Bytes               @db.VarBinary(32)
  authenticationTag     Bytes               @db.VarBinary(32)
  keyVersion            String              @db.VarChar(64)
  enrollmentStatus      MfaEnrollmentStatus @default(PENDING)
  lastAcceptedTimeStep  BigInt?
  createdAt             DateTime            @default(now()) @db.DateTime(3)
  confirmedAt           DateTime?           @db.DateTime(3)
  updatedAt             DateTime            @updatedAt @db.DateTime(3)

  user                  User                @relation(fields: [userId], references: [id], onDelete: Cascade)
}

model RecoveryCode {
  id         String    @id @default(uuid()) @db.Char(36)
  userId     String    @db.Char(36)
  codeHash   String    @db.Char(64)
  batchId    String    @db.Char(36)
  createdAt  DateTime  @default(now()) @db.DateTime(3)
  usedAt     DateTime? @db.DateTime(3)

  user       User      @relation(fields: [userId], references: [id], onDelete: Cascade)

  @@unique([userId, codeHash])
  @@index([userId, batchId, usedAt])
}

model PasswordResetToken {
  id            String    @id @default(uuid()) @db.Char(36)
  userId        String    @db.Char(36)
  tokenHash     String    @unique @db.Char(64)
  createdAt     DateTime  @default(now()) @db.DateTime(3)
  expiresAt     DateTime  @db.DateTime(3)
  usedAt        DateTime? @db.DateTime(3)
  invalidatedAt DateTime? @db.DateTime(3)

  user          User      @relation(fields: [userId], references: [id], onDelete: Cascade)

  @@index([userId, expiresAt])
  @@index([expiresAt])
}

model AuthChallenge {
  id            String               @id @default(uuid()) @db.Char(36)
  userId        String               @db.Char(36)
  tokenHash     String               @unique @db.Char(64)
  purpose       AuthChallengePurpose
  rememberMe    Boolean              @default(false)
  attemptCount  Int                  @default(0)
  createdAt     DateTime             @default(now()) @db.DateTime(3)
  expiresAt     DateTime             @db.DateTime(3)
  consumedAt    DateTime?            @db.DateTime(3)

  user          User                 @relation(fields: [userId], references: [id], onDelete: Cascade)

  @@index([userId, expiresAt])
  @@index([expiresAt])
}

model SecurityAuditEvent {
  id               String    @id @default(uuid()) @db.Char(36)
  occurredAt       DateTime  @default(now()) @db.DateTime(3)
  eventType        String    @db.VarChar(64)
  outcome          String    @db.VarChar(24)
  actorUserId      String?   @db.Char(36)
  subjectUserId    String?   @db.Char(36)
  reasonCode       String?   @db.VarChar(64)
  approvalReference String?  @db.VarChar(64)
  requestId        String?   @db.VarChar(64)
  metadata         Json?

  actor            User?     @relation("AuditActor", fields: [actorUserId], references: [id], onDelete: SetNull)
  subject          User?     @relation("AuditSubject", fields: [subjectUserId], references: [id], onDelete: SetNull)

  @@index([subjectUserId, occurredAt])
  @@index([actorUserId, occurredAt])
  @@index([eventType, occurredAt])
  @@index([occurredAt])
}

model RoleChangeRequest {
  id                String           @id @default(uuid()) @db.Char(36)
  targetUserId      String           @db.Char(36)
  requesterUserId   String           @db.Char(36)
  approverUserId    String?          @db.Char(36)
  requestedRole     UserRole
  status            RoleChangeStatus @default(REQUESTED)
  reasonCode        String           @db.VarChar(64)
  approvalReference String?          @db.VarChar(64)
  createdAt         DateTime         @default(now()) @db.DateTime(3)
  decidedAt         DateTime?        @db.DateTime(3)
  completedAt       DateTime?        @db.DateTime(3)

  target            User             @relation("RoleTarget", fields: [targetUserId], references: [id], onDelete: Restrict)
  requester         User             @relation("RoleRequester", fields: [requesterUserId], references: [id], onDelete: Restrict)
  approver          User?            @relation("RoleApprover", fields: [approverUserId], references: [id], onDelete: Restrict)

  @@index([targetUserId, status])
  @@index([requesterUserId, createdAt])
  @@index([approverUserId, decidedAt])
  @@index([status, createdAt])
}

model AdminCapabilityGrant {
  id               String    @id @default(uuid()) @db.Char(36)
  userId           String    @db.Char(36)
  capabilityCode  String    @db.VarChar(64)
  grantedByUserId  String    @db.Char(36)
  createdAt        DateTime  @default(now()) @db.DateTime(3)
  expiresAt        DateTime? @db.DateTime(3)
  revokedAt        DateTime? @db.DateTime(3)

  user             User      @relation("GrantRecipient", fields: [userId], references: [id], onDelete: Restrict)
  grantedBy        User      @relation("GrantIssuer", fields: [grantedByUserId], references: [id], onDelete: Restrict)

  @@unique([userId, capabilityCode])
  @@index([userId, revokedAt, expiresAt])
}

model ProfessionalCredentialReview {
  id                String    @id @default(uuid()) @db.Char(36)
  userId            String    @db.Char(36)
  reviewerUserId    String?   @db.Char(36)
  credentialType    String    @db.VarChar(64)
  status            String    @db.VarChar(24)
  evidenceReference String?   @db.VarChar(255)
  submittedAt       DateTime  @default(now()) @db.DateTime(3)
  verifiedAt        DateTime? @db.DateTime(3)
  expiresAt         DateTime? @db.DateTime(3)
  reviewedAt        DateTime? @db.DateTime(3)

  subject           User      @relation("CredentialSubject", fields: [userId], references: [id], onDelete: Restrict)
  reviewer          User?     @relation("CredentialReviewer", fields: [reviewerUserId], references: [id], onDelete: Restrict)

  @@index([userId, status])
  @@index([reviewerUserId, status])
  @@index([expiresAt])
}
```

The excerpt does not define clinical scope, guardian authority, consent, service assignments, email delivery, encryption keys, or throttling buckets. Those must not be inferred from `User.role`.

### 9.2 Field and model assessment

#### `User` (existing model with proposed extensions)

- **Purpose:** Account identity, credential hash, role/status, email verification marker, password lifecycle, and a monotonic session invalidation version.
- **Fields/types/nullability:** Existing `id/fullName/email/passwordHash/role/status/createdAt/updatedAt`; Phase 1 adds nullable `emailVerifiedAt`. Nullable `passwordChangedAt` and non-null integer `authVersion` default 0 remain proposed.
- **Primary/foreign keys:** `id CHAR(36)` primary key; no foreign keys.
- **Unique/indexes:** Unique email; existing role/status indexes. Keep email width 191 for current MySQL utf8mb4 indexing; normalize and preflight duplicates before relying on it.
- **Delete behavior:** Define account deactivation/retention rather than physical deletion; cascade only ephemeral auth records if an account is eventually deleted under an approved retention process.
- **Sensitive data:** `passwordHash` is a credential verifier and must be restricted/redacted. Email is personal data.
- **Retention/transactions:** `authVersion` increments in the same transaction as password/status/role/permission changes and session revocation.
- **Migration:** The Prisma schema includes Phase 1's nullable `emailVerifiedAt`; its additive draft exists at `prisma/migration-drafts/phase1_client_email_verification.sql` and remains unapplied. `passwordChangedAt`, `authVersion`, and role-enum changes require later review and authorization.

#### `EmailVerificationToken` (Phase 1)

- **Purpose:** One outstanding, single-use verification token per user.
- **Fields/types:** UUID `id`; unique `userId`; unique SHA-256 hex `tokenHash`; required `expiresAt`; nullable `consumedAt`; `createdAt`.
- **Relationship/deletion:** One-to-one with `User`; `onDelete:Cascade`, `onUpdate:Cascade`. Deleting a user removes its verification token.
- **Indexes:** Unique `userId` and `tokenHash`; index on `expiresAt` for cleanup.
- **Security/transaction:** Generate 32 cryptographically random bytes; persist only the SHA-256 token hash. Consume the token and set `User.emailVerifiedAt` / `status=ACTIVE` in one transaction. Keep consumed rows until expiry cleanup so replay is rejected.
- **Lifetime:** 24 hours in this implementation.
- **Migration:** Add nullable `User.emailVerifiedAt` and the token table. The unapplied review draft is `prisma/migration-drafts/phase1_client_email_verification.sql`.

#### `AuthSession`

- **Purpose:** Revokeable authenticated browser sessions, idle/absolute timeout, session list, re-authentication time, and CSRF binding.
- **Fields:** UUID `id`; required `userId`; unique fixed-size `tokenHash`; required `csrfTokenHash`; `authVersion`; `createdAt`, `lastSeenAt`, `idleExpiresAt`, `absoluteExpiresAt`; nullable `revokedAt`, `trustedDeviceId`, `reauthenticatedAt`, and bounded `deviceLabel`; required `rememberMe`.
- **Keys/relationships:** Primary `id`; FK to `User`; optional FK to `TrustedDevice`. `onDelete:Cascade` for session rows when deleting a user; session deletion is operational, not audit retention.
- **Unique/indexes:** Unique `tokenHash`; `(userId, revokedAt)` for active-session lookup; `(userId,lastSeenAt)` for session management; expiry indexes for cleanup.
- **Sensitive/retention:** Token and CSRF digests are sensitive; never log them. Delete/revoke expired rows according to a retention schedule that does not erase audit events.
- **Transactions:** Create after MFA; revoke current/all sessions atomically with version increments; touch/expiry updates must be consistent across replicas.
- **Migration:** New table; no production migration is authorized.

#### `TrustedDevice`

- **Purpose:** Explicit user-approved, revocable device marker for the remember-me policy; not a fingerprint and not an MFA bypass.
- **Fields:** UUID ID, `userId`, unique device-token digest, bounded label, created/approved/last-used/expiry/revocation timestamps.
- **Keys/relationships:** FK to user; sessions optionally reference it; cascade ephemeral device record on account deletion.
- **Unique/indexes:** Unique device `tokenHash`; `(userId,revokedAt)` and expiry indexes.
- **Sensitive/retention:** Device token hash is bearer-equivalent metadata; never expose or log. Remove expired records by policy.
- **Transactions:** Device approval after strong authentication; revocation invalidates associated active sessions or prevents subsequent remember-me use.
- **Migration:** New table. Seven-day maximum is confirmed, but exact device enrollment UX and whether any existing login can skip MFA are **PENDING**; recommendation is no MFA bypass.

#### `MfaConfiguration`

- **Purpose:** One active/pending TOTP enrollment per account, including replay counter and encryption metadata.
- **Fields:** UUID ID; unique `userId`; ciphertext bytes; nonce/IV; authentication tag; key version; `PENDING|ACTIVE`; nullable last accepted TOTP time step; created/confirmed/updated timestamps.
- **Keys/relationships:** One-to-one FK to `User`; cascade on user deletion only under approved account deletion.
- **Unique/indexes:** Unique `userId`; no index on ciphertext or time-step is needed.
- **Sensitive/retention:** Ciphertext and encryption metadata are highly sensitive. Do not store plaintext secret, otpauth URI, or QR image. Key version is non-secret but operationally sensitive.
- **Transactions:** Enrollment confirmation, MFA state activation, replay counter update, and challenge consumption must be atomic. Secret rotation uses a versioned key migration procedure.
- **Migration:** New table; encryption provider, cipher, KMS, key version lifecycle, and backup/recovery remain **PENDING**.

#### `RecoveryCode`

- **Purpose:** Single-use fallback factor codes issued in a bounded batch.
- **Fields:** UUID ID, `userId`, fixed-size code hash, random `batchId`, created/used timestamps.
- **Keys/relationships:** FK to `User`; cascade on account deletion subject to retention policy.
- **Unique/indexes:** Unique `(userId,codeHash)`; `(userId,batchId,usedAt)` for one-batch validation/rotation.
- **Sensitive/retention:** Hash is sensitive verification material; raw codes displayed only once and never logged. Do not use a fast unsalted hash for low-entropy codes; generated codes should have sufficient entropy and may use a keyed hash.
- **Transactions:** Compare and mark one code used in one transaction; rotating batch marks all prior unused codes unavailable.
- **Migration:** New table.

#### `PasswordResetToken`

- **Purpose:** Single-use 15-minute reset capability.
- **Fields:** UUID ID, `userId`, unique token hash, created/expiry, nullable used and invalidated timestamps. `invalidatedAt` is added to represent prior-token replacement distinctly from successful use.
- **Keys/relationships:** FK to `User`; cascade on account deletion (no reusable token remains).
- **Unique/indexes:** Unique token hash; `(userId,expiresAt)` for prior-token invalidation; expiry index for cleanup.
- **Sensitive/retention:** Raw token exists only at issuance and in the intended email/browser flow. Hash only in DB; never log URL/token. Expired/consumed row retention is **PENDING**.
- **Transactions:** Invalidate prior tokens and create new token transactionally; completion checks expiry/unused/not-invalidated and updates token, password, `authVersion`, sessions, devices, and audit in one transaction.
- **Migration:** New table.

#### `AuthChallenge`

- **Purpose:** Short-lived, limited-purpose proof that password authentication succeeded and TOTP is still required; not a session.
- **Fields:** UUID ID, `userId`, unique challenge-token hash, purpose enum (`LOGIN_MFA` in this proposal), remember flag, attempt count, created/expiry/consumed timestamps.
- **Keys/relationships:** FK to `User`; cascade on account deletion.
- **Unique/indexes:** Unique challenge hash; `(userId,expiresAt)` and expiry indexes.
- **Sensitive/retention:** Raw challenge token is a temporary bearer proof, stored only by client in memory and never logged. It cannot authorize normal APIs.
- **Transactions:** Increment attempt count and consume challenge atomically; successful TOTP and session creation share a transaction to prevent replay/racing requests.
- **Migration:** New table. Suggested five-minute expiry is **PENDING**.

#### `SecurityAuditEvent`

- **Purpose:** Durable accountability for auth/security and privileged actions.
- **Fields:** UUID ID, timestamp, bounded event type/outcome, nullable actor/subject IDs, reason code, approval reference, request ID, optional minimized JSON metadata.
- **Keys/relationships:** Primary ID; optional actor and subject FKs to `User`. `onDelete:SetNull` preserves event while avoiding destructive cascade; account-retention rules must preserve a pseudonymous subject reference where legally approved.
- **Unique/indexes:** No global uniqueness for event type; indexes on `(subjectUserId,occurredAt)`, `(actorUserId,occurredAt)`, `(eventType,occurredAt)`, and `occurredAt`. Do not index JSON.
- **Sensitive/retention:** Metadata allowlist only; never include passwords/hashes, session/reset/device tokens, TOTP/recovery codes, MFA secrets, full request bodies, or DB credentials. IP/user-agent collection must be minimized and retention-reviewed.
- **Transactions:** Record security-critical state changes in the same DB transaction where possible. Failed external email delivery is a separate outcome event correlated by request ID.
- **Delete/retention:** Application policy is append-only. Runtime identity should not update/delete events; retention/deletion requires a controlled separate process and integrity evidence. Exact retention duration is **PENDING** privacy/legal approval.
- **Migration:** New table; establish grants, retention, access, and integrity protection before production use.

### 9.3 D04 support models proposed for review

`RoleChangeRequest` supports request/approval/completion tracking with separate requester, target, and optional approver; state/reason/approval reference; restrictive user deletion; and indexes by target/status, requester/time, approver/time, and status/time. Enforce requester ≠ approver in the service and transaction; database constraints alone are not sufficient for this policy.

`AdminCapabilityGrant` represents explicit, SUPER_ADMIN-issued `ADMIN` capability (for example the ability to assign professionals after credential approval or coordinators). Unique `(userId,capabilityCode)` permits one current grant row; revocation updates it and audit preserves history. Check `revokedAt IS NULL` and `expiresAt > now`; deny if grant is missing. The final capability codes and whether grants can expire are **PENDING**.

`ProfessionalCredentialReview` separates credential evidence from account role. Store only a protected evidence reference, credential type, review status, reviewer, verification and expiry timestamps; do not store credential scans or unrestricted notes in auth tables. Access to evidence requires a separate privacy/security design. Credential types, reviewer qualifications, expiry rules, and clinical-scope data are **PENDING qualified approval**.

Guardian authority and clinical assignments should be separate domain models, not columns on `User`. A future `GuardianRelationship` should represent guardian, client, verified relationship/authority, scope, validity period, consent basis, and verifier; a future professional assignment/scope model should represent approved client/service scope and validity. Both require qualified privacy/clinical/legal review before schema approval.

### 9.4 MySQL and index notes

- Fixed-width `CHAR(36)` IDs and `CHAR(64)` hex digests keep common indexes bounded. `VARCHAR(191)` email is retained for compatibility with the current utf8mb4 unique index sizing.
- Avoid composite indexes on long `VARCHAR`/JSON fields. Keep event metadata JSON unindexed and bounded.
- Unique constraints involving nullable fields can allow multiple `NULL` values in MySQL; do not use nullable columns as a substitute for active-row uniqueness.
- MySQL has no general partial unique index for “one active row where revokedAt is null.” Enforce active role-grant/session/token rules with transactions and service checks, plus unique fixed identifiers. Do not assume a Prisma `@@unique` on `(userId, revokedAt)` enforces one active row.
- A normalized email collision check is mandatory before any case/whitespace normalization. Current migration collation is case-insensitive; do not assume future collation or Unicode normalization behaves identically.
- `Json` metadata is supported by MySQL/Prisma but is not a substitute for typed, indexed query fields. Validate JSON shape and redact it before insertion.
- Keep role enum legacy values until all records are safely reviewed; MySQL enum changes require reviewed DDL and deployment compatibility. Never remove an enum value while rows still use it.

### 9.5 Entity relationship diagram

```mermaid
erDiagram
    USER ||--o{ AUTH_SESSION : owns
    USER ||--o{ TRUSTED_DEVICE : approves
    TRUSTED_DEVICE o|--o{ AUTH_SESSION : associates
    USER ||--o| MFA_CONFIGURATION : configures
    USER ||--o{ RECOVERY_CODE : receives
    USER ||--o{ PASSWORD_RESET_TOKEN : requests
    USER ||--o{ AUTH_CHALLENGE : challenges
    USER o|--o{ SECURITY_AUDIT_EVENT : actor
    USER o|--o{ SECURITY_AUDIT_EVENT : subject
    USER ||--o{ ROLE_CHANGE_REQUEST : target
    USER ||--o{ ROLE_CHANGE_REQUEST : requester
    USER o|--o{ ROLE_CHANGE_REQUEST : approver
    USER ||--o{ ADMIN_CAPABILITY_GRANT : recipient
    USER ||--o{ ADMIN_CAPABILITY_GRANT : issuer
    USER ||--o{ PROFESSIONAL_CREDENTIAL_REVIEW : professional
    USER o|--o{ PROFESSIONAL_CREDENTIAL_REVIEW : reviewer
    USER ||--o{ GUARDIAN_RELATIONSHIP : guardian_or_client
    USER ||--o{ PROFESSIONAL_ASSIGNMENT : professional_or_client
```

`GUARDIAN_RELATIONSHIP` and `PROFESSIONAL_ASSIGNMENT` are conceptual domain relations only; their models are not defined or approved by this authentication schema design.

## 10. Role and authorization architecture

### 10.1 Concepts that remain distinct

- **Account role:** one of the approved account categories.
- **Permission:** an explicit backend capability, such as `account.role.assign.professional`.
- **Resource ownership:** which user's own profile/booking/resource is being requested.
- **Professional category/credential:** verified qualification and validity; not inferred from `PROFESSIONAL`.
- **Clinical scope:** reviewed service/record boundary, independently represented.
- **Guardian relationship/authority:** verified, current, scope-limited relationship with consent basis.
- **Assignment:** current authorized professional/client/service relationship.
- **Account status:** `ACTIVE` is a prerequisite, not a permission.

### 10.2 Policy implementation

**PROPOSED:**

1. Deny by default; every route declares authentication and permission requirements.
2. Middleware verifies session, account status, auth version, and required MFA; it produces a typed principal containing user ID and current account role, not an unrestricted `req.user` blob from the browser.
3. A central policy module maps account roles to broad administrative capabilities. `ADMIN` provisioning capabilities require an explicit active `AdminCapabilityGrant`, not simply role `ADMIN`.
4. Service-layer checks enforce resource ownership and relationships after retrieving the resource under an authorized query. Avoid “fetch by ID then trust role” patterns.
5. Permission/role changes increment target `authVersion` and revoke affected sessions/devices; effective access is recalculated on the next request.
6. High-risk privilege APIs require fresh re-authentication and TOTP. Record actor, target, action, approval reference, result, and reason.
7. Do not implement generic “super-admin bypass” around object-level checks. `SUPER_ADMIN` administration does not imply access to clinical notes.

Permission naming proposal: `<domain>.<resource>.<action>` with optional scope enforced separately, for example `account.role.assign`, `account.session.revoke`, `credential.review`, `booking.read`, `clinical_note.read`. This naming and complete permission set are recommendations, not an approved permission catalog.

### 10.3 Representative authorization outcomes

| Principal | Proposed check |
|---|---|
| `CLIENT` | May access only their own permitted profile and bookings after ownership checks. Clinical record access is not implied; exact client rights are **PENDING** qualified privacy/clinical review. |
| `GUARDIAN` | May access only a child/client with a verified, current relationship granting the specific operation and consent basis. No relationship means deny. Exact authority/consent model is **PENDING** legal/privacy review. |
| `PROFESSIONAL` | Must have active verified credential and current assignment/scope for that client and service. Role alone grants no client list, notes, or record access. Clinical permissions are **PENDING** qualified review. |
| `RECEPTIONIST_COORDINATOR` | May receive explicitly approved operational capabilities (e.g. limited booking administration); no automatic clinical-note or clinical-record access. Final operations list is **PENDING**. |
| `ADMIN` | May perform only explicitly granted administrative actions. An authorized Admin may provision Professional/Coordinator only where the corresponding active capability grant and credential approval exist. No implied clinical access. |
| `SUPER_ADMIN` | May perform controlled privileged account administration and access reviews. Does not automatically receive unrestricted clinical access or bypass object-level rules. |

## 11. D04 privileged provisioning workflows

### 11.1 Initial `SUPER_ADMIN`

**PROPOSED workflow:** `NOT_STARTED -> BOOTSTRAP_AUTHORIZED -> ACCOUNT_CREATED -> MFA_ENROLLMENT_REQUIRED -> ACTIVE -> BOOTSTRAP_DISABLED`.

- Run through a one-time operator-controlled channel, not public registration.
- Establish credential through an approved secure enrollment path; do not use shared/default credentials.
- Require verified identity, password setup, and confirmed TOTP before any administrative API can be used.
- Write bootstrap start/completion and account activation audit events.
- Persist a completion marker/one-time state and permanently disable the bootstrap entry point after completion; repeat execution fails closed.
- Bootstrap channel, operator identity proof, marker storage, and recovery if first setup fails are **PENDING**. Recommendation: offline/private operator-run process with reviewed logs, not a publicly reachable endpoint.

### 11.2 Subsequent `SUPER_ADMIN`

States: `REQUESTED -> APPROVED|REJECTED -> ACTIVATED` (or `CANCELLED`).

- Requester submits target and reason; requester cannot approve own request.
- Existing active `SUPER_ADMIN` re-authenticates with password+TOTP and independently approves/rejects.
- Write request, decision, actor, target, reason code, approval reference, and outcome to audit.
- On approval, assign role and increment/revoke target sessions; target must complete mandatory MFA before privileged access.
- No public self-registration; no break-glass bypass.

### 11.3 `ADMIN`

- Active `SUPER_ADMIN` assigns/revokes `ADMIN`.
- Any `ADMIN` operational sub-capability is explicitly granted by `SUPER_ADMIN` and audited.
- Requester cannot target self for elevation or approve own elevation.
- Re-authenticate with TOTP; revoke target sessions and update `authVersion`; new Admin must have active MFA before use.

### 11.4 `PROFESSIONAL`

States: `INVITED/REQUESTED -> EVIDENCE_SUBMITTED -> UNDER_REVIEW -> VERIFIED|REJECTED -> ASSIGNED_SCOPE -> MFA_READY -> ACTIVE -> SUSPENDED/EXPIRED`.

- Capture credential evidence through an approved protected process; store a restricted evidence reference rather than a document in authentication tables.
- Credential review must be performed by an authorized, qualified reviewer. The D04 statement permits SUPER_ADMIN or authorized ADMIN to assign only **after credential approval**; it does not define the verifier's qualifications or evidence acceptance criteria. These are **PENDING** qualified review.
- An authorized `SUPER_ADMIN` or explicitly granted `ADMIN` may request/complete role assignment after verification.
- Clinical scope is assigned separately and cannot be inferred from role or credential status.
- Expired credentials or employment/responsibility changes trigger immediate access review and, where appropriate, suspension/session revocation.
- Log submission, review, approval/rejection, activation, scope assignment, and expiry.

### 11.5 `RECEPTIONIST_COORDINATOR`

- `SUPER_ADMIN` or explicitly authorized `ADMIN` provisions the account through an approved process.
- Grant only reviewed operational permissions, require TOTP MFA before activation, and audit role/grant changes.
- No clinical-record access by default.

### 11.6 `CLIENT` and `GUARDIAN`

- Provision through approved onboarding; no arbitrary public role field.
- Verify email/account owner and, for guardians, relationship and legal authority as separately defined.
- Keep guardian relationship, consent, and scope as separate records with validity/review dates.
- No automatic access to another person's clinical records.

### 11.7 Break-glass and access reviews

Break-glass remains disabled. No emergency shared password, hidden bypass, or unsupervised privilege path is designed.

- Monthly review: all `SUPER_ADMIN` and `ADMIN` accounts, current status, permission grants, MFA state, sessions/devices, and justification.
- Quarterly review: `PROFESSIONAL` and `RECEPTIONIST_COORDINATOR` accounts, credential/assignment validity, role and permission appropriateness.
- Immediate review after employment/responsibility changes or suspected compromise; revoke sessions/permissions promptly.
- Record reviewer, date, scope, evidence reference, findings, exceptions, remediation owner, and completion in auditable records.
- Access-review retention, independent reviewer requirements, attestation workflow, and evidence storage are **PENDING**.

## 12. Legacy account migration strategy

No record inventory or database access was performed for this design.

### Staged process

1. **Inventory in an authorized future task:** Count records by role/status and inspect only approved metadata; never print/export hashes or secrets. Identify duplicate/case-variant emails, null/invalid identities, and possible shared accounts.
2. **Normalize identity assessment:** Decide canonical email rules (recommend trim and case-insensitive canonical comparison, no provider-specific dot/plus rewriting). Check for collisions under current MySQL collation before enforcing any normalization. Resolve each collision manually; do not merge accounts automatically.
3. **Credential assessment:** Identify hash algorithms from formats using protected tooling. Do not assume bcrypt. Mark unknown formats for account-specific recovery. Never bulk reset or bulk rewrite hashes.
4. **Role/status review:** Retain `SUPER_ADMIN`, `ADMIN`, and `CLIENT` categories subject to validation. Individually review `PSYCHOLOGIST` and `COUNSELLOR` before role conversion to `PROFESSIONAL`; require credential approval. Keep `INTERN` inactive until reviewed. Provision Coordinator and Guardian only through approved processes.
5. **Prepare compatible schema:** Add new approved enum values while retaining legacy values; add auth tables/nullable extensions. Do not remove legacy role enums until no rows use them and rollback window is closed.
6. **Deploy compatibility stage:** Application reads both legacy and approved new role values but grants no professional privilege based solely on legacy category. Account-specific review state controls activation.
7. **Per-account transition:** After approval, update one account under an audited operation; set status and role according to review; require MFA enrollment for mandatory roles; upgrade only known legacy hashes on successful authentication or verified reset.
8. **Reconcile:** Compare reviewed accounts to migration outcomes; verify no unapproved clinical privilege, account status, credential evidence, MFA readiness, session revocation, and audit evidence.
9. **Rollback/recovery:** Preserve a pre-migration backup/recovery plan and record mapping changes. If a batch fails, stop and investigate; do not roll forward with guessed role/hash values. Rollback must preserve audited decisions and avoid reactivating revoked credentials.

### Enum and deployment compatibility

The existing MySQL `UserRole` enum lacks `PROFESSIONAL`, `RECEPTIONIST_COORDINATOR`, and `GUARDIAN`. Add values via a reviewed Prisma migration only after application compatibility is prepared. Retain `PSYCHOLOGIST`, `COUNSELLOR`, and `INTERN` during staged conversion. Never map all legacy clinicians in one bulk operation. `AccountStatus` currently has no `PENDING`; proposed workflow state belongs in approval/review records, while unreviewed Intern accounts remain `INACTIVE` under the confirmed handling unless a later decision approves a new status.

No migration file should be created as part of this task. Existing permission to perform controlled dummy-record DML does not authorize schema migration.

## 13. API contract design

All payloads use JSON, Zod-like strict validation, bounded lengths, and the existing public envelope `{ success: true, data: ... }` / `{ success: false, error: { code, message } }`. Unknown keys should be rejected or stripped consistently; never echo passwords, tokens, or submitted MFA codes. All unsafe cookie-authenticated requests require CSRF proof and exact origin policy. Numeric limits below are candidate values, **PENDING** threat-model and operational approval; they are not established D03 limits.

| Method / route | Authentication / authorization | Request and success response | Validation, rate limit, audit, errors |
|---|---|---|---|
| `GET /api/auth/csrf` *(proposed)* | Anonymous bootstrap | No body; returns short-lived CSRF token and sets pre-auth context as designed. | Exact origin; rate-limited by IP. No account data. Mechanics **PENDING**. |
| `POST /api/auth/register` *(Phase 1)* | Anonymous; public Client registration only | `{ fullName, email, password }`; `202 { success: true, data: { message } }`. Backend assigns `CLIENT` and `INACTIVE`. | Strict schema; normalize email; minimum 12 characters; Argon2id; duplicate-safe generic response; 10 requests/IP/15 min; no session. Email adapter must be configured or the endpoint returns generic `503` before creating records. |
| `POST /api/auth/verify-email` *(Phase 1)* | Anonymous; one-time token possession | `{ token }`; `200 { success: true, data: { verified: true } }`. | SHA-256 token lookup; 24-hour expiry; one-use transactional consume and activation; 20 requests/IP/15 min; generic invalid/expired/reused response; no session. |
| `POST /api/auth/login` | Anonymous; valid pre-auth CSRF/origin | `{ email, password, rememberMe? }`; returns `{ challengeRequired: true, challengeToken }` or `{ authenticated: true, user, csrfToken }` with session cookie as allowed by role/MFA. | Normalize email; required strings; password bounded; generic `401 INVALID_CREDENTIALS`; candidate 10/account/15m and 20/IP/15m. Audit success/failure with pseudonymous account key; never include password. |
| `POST /api/auth/mfa/challenge` | Anonymous, possession of short-lived challenge | `{ challengeToken, code }`; returns authenticated minimal user/CSRF response and sets session cookie. | TOTP format only; one-time challenge, expiry, attempt cap; candidate 5 attempts/challenge and 10/IP/5m. Audit challenge success/failure/replay; generic `401 MFA_FAILED`, `429`. |
| `POST /api/auth/logout` | Current session | Empty body; `{ loggedOut: true }`; clears cookie. | CSRF+Origin; revoke current session immediately. Audit `SESSION_REVOKED`. Idempotent generic success for absent/expired session. |
| `POST /api/auth/logout-all` | Session + recent auth; mandatory MFA roles require TOTP | Optional current password/MFA proof; `{ revokedCount }` (or generic `{ revoked: true }`). | Candidate 5/hour/account. Revoke all sessions/devices and increment version transactionally. Audit `SESSIONS_REVOKED_ALL`; `401/403` generic. |
| `GET /api/auth/me` | Current session | No body; minimal `{ id, fullName, email, role, status, mfaEnabled }`. | Revalidate account/status/version. No secrets/hash/clinical scope. Audit generally unnecessary for every read; operational access logs must be minimized. |
| `GET /api/auth/sessions` | Current session | No body; safe list with session ID, created/last-active, bounded label, trusted flag, current flag. | Own account only. Do not reveal token hash/IP unless later approved. |
| `DELETE /api/auth/sessions/:id` | Current session; own-session check; recent auth may be required | Empty body; `{ revoked: true }`. | Validate UUID; candidate 10/hour/account. Other user's/unknown ID returns generic `404`. Audit `SESSION_REVOKED`. |
| `GET /api/auth/devices` *(proposed)* | Current session | Safe list of device ID/label/approval/last-used/expiry. | Own account only; no token hashes. |
| `DELETE /api/auth/devices/:id` *(proposed)* | Current session + recent auth | Empty body; `{ revoked: true }`. | Ownership check, candidate 5/hour/account; revoke associated remembered sessions. Audit `TRUSTED_DEVICE_REVOKED`. |
| `POST /api/auth/reauthenticate` | Current session | `{ password, code? }`; response `{ reauthenticated: true, validUntil }`; updates server timestamp. | Password/required MFA verification; candidate 5/15m/account. Generic failure; audit outcome without secrets. Freshness duration **PENDING** (recommend five minutes for sensitive actions). |
| `POST /api/auth/password/change` | Current session + re-auth proof | `{ currentPassword, newPassword, code? }`; `{ changed: true }`; clears cookie. | Validate policy/blocklist; candidate 5/15m/account; revoke all user sessions/devices and update version; audit `PASSWORD_CHANGED`; generic credential failure. |
| `POST /api/auth/password-reset/request` | Anonymous + pre-auth CSRF/origin | `{ email }`; always `202 { message: "If the account is eligible, reset instructions will be sent." }`. | Normalize; candidate 5/account/hour and 20/IP/hour. Same body/status for unknown/known/disabled accounts; audit minimized request and delivery result. |
| `POST /api/auth/password-reset/complete` | Anonymous possession of reset token + CSRF/origin | `{ token, newPassword }`; `{ reset: true }`. | Enforce 15-minute one-use; candidate 10/IP/hour and per-token attempts. Generic invalid/expired response; on success reset hash, revoke sessions/devices and prior tokens transactionally. Audit `PASSWORD_RESET_COMPLETED`. |
| `POST /api/auth/mfa/enrollment/start` | Current session + recent password/MFA | Empty body; one-time `{ setupUri or secret, expiresAt }` over HTTPS. | Candidate 3/hour/user; secret returned only for pending setup and never logged. Audit `MFA_ENROLLMENT_STARTED`. |
| `POST /api/auth/mfa/enrollment/confirm` | Current session + pending enrollment | `{ code }`; `{ enabled: true, recoveryCodes: [...] }` once. | Candidate 5/5m/user. Confirm only valid TOTP; activate and persist hashes transactionally. Audit `MFA_ENABLED`; no later secret retrieval. |
| `POST /api/auth/mfa/disable` | Current session + recent password and MFA | `{ password, code }`; `{ disabled: true }`. | Reject mandatory role (`403 MFA_REQUIRED` after authenticated user context); candidate 3/hour/user. Audit `MFA_DISABLED`; revoke affected sessions. |
| `POST /api/auth/mfa/recovery-codes/rotate` | Current session + recent password and MFA | `{ password, code }`; returns new raw codes once. | Candidate 3/hour/user; old unused batch invalidated atomically. Audit `MFA_RECOVERY_CODES_ROTATED`. |
| `POST /api/auth/mfa/recovery` | No normal session; controlled identity/approval recovery | `{ email, recoveryRequest }` minimal request; generic `202 { requestReceived: true }`. | Candidate 3/day/account, 10/day/IP. Must not directly disable MFA based on email. Separate staff verification/approval process; audit all request/review/decision events. Exact workflow **PENDING**. |

### API errors and validation

- `400 INVALID_REQUEST`: malformed/invalid body, fixed safe details only.
- `401 INVALID_CREDENTIALS` / `MFA_FAILED`: generic authentication failure.
- `401 SESSION_INVALID`: missing/expired/revoked session; no distinction usable for account enumeration.
- `403 FORBIDDEN`: authenticated but action not permitted; avoid revealing hidden-resource existence.
- `404 NOT_FOUND`: missing/other-user session/device/resource uses same public result.
- `409 STATE_CONFLICT`: a valid authenticated operation conflicts with current state (for example already-used challenge); message is fixed.
- `429 TOO_MANY_REQUESTS`: generic response and `Retry-After`.
- `503 SERVICE_UNAVAILABLE`: generic when required security store/crypto/email dependency is unavailable; never silently skip MFA or throttling.

The existing centralized error handler already uses fixed public messages for known codes. New auth handlers must continue that pattern and add no raw provider or database exception text.

### Operator-only provisioning API boundary

Public registration is limited to `CLIENT` by the Phase 1 amendment. No public professional or `SUPER_ADMIN` registration endpoint is allowed. Internal candidate routes (paths are **PROPOSED**, not approved) are:

- `POST /api/admin/role-change-requests` — authenticated authorized operator; request `{ targetUserId, role, reasonCode, evidenceReference? }`; returns request ID/state.
- `POST /api/admin/role-change-requests/:id/approve` and `/reject` — authorized approver distinct from requester, recent password+TOTP; decision/reason reference; audit all outcomes.
- `POST /api/admin/role-change-requests/:id/complete` — performs the approved change, rechecks credential/MFA requirements, increments target auth version and revokes target sessions.
- `POST /api/admin/professional-credential-reviews` / `.../:id/decision` — qualified reviewer only; credential evidence handled through approved secure store.
- `POST /api/admin/access-reviews` / `.../:id/complete` — reviewer-scoped access review evidence.

Initial bootstrap is not an API reachable from the public router. These administrative route shapes and reviewer qualification checks require approval and are not implemented here.

## 14. Rate-limiting architecture

### 14.1 Store and keying

The current 200/15-minute process-memory limiter is useful as a coarse supplemental control only. It is not shared across instances, not account-aware, and cannot reliably protect login/MFA/reset. A Redis-backed store is a possible option, **not assumed available or approved**. Compare managed Redis, another approved shared TTL store, or a carefully designed database limiter for availability, latency, privacy, operations, backup, and failure behavior before selection.

Use multiple dimensions:

- **IP key:** canonical client IP only after configuring trusted proxy ranges. Never trust arbitrary `X-Forwarded-For`; proxy trust must match the Dokploy/network topology and be reviewed.
- **Account key:** HMAC of normalized email using a server-side rate-limit key, not raw email in limiter keys/logs. Rotate key with a migration/grace plan.
- **Challenge/token key:** keyed digest of challenge/reset token or stable record ID, never raw values.
- **Privileged actor key:** user ID plus action class and IP for high-risk changes.

### 14.2 Candidate thresholds — PENDING approval

The following are proposed starting values for threat-model testing, not confirmed policy:

| Operation | Candidate limit | Additional behavior |
|---|---|---|
| Login | 10/account/15 min; 20/IP/15 min | Progressive delay; include unknown-account HMAC keys; do not create permanent account lockout. |
| Password reset request | 5/account/hour; 20/IP/hour | Generic response; suppress excessive email delivery. |
| MFA challenge | 5 per challenge; 10/account/5 min; 20/IP/5 min | Challenge consumption after repeated failures; separate TOTP replay rejection. |
| MFA enrollment/confirmation | 3 starts/hour; 5 code attempts/5 min/account | Re-authenticate before start; alert on repeated errors. |
| Recovery code | 5/account/15 min; 10/IP/15 min | Consume once; progressive delay; never reveal remaining codes to unauthenticated callers. |
| MFA recovery | 3/account/day; 10/IP/day | Human review; no automatic MFA disable. |
| Password change | 5/account/15 min | Current password and MFA; consider session risk notification. |
| Privileged role changes | 10/actor/hour plus per-target controls | Recent auth, approval, no self-approval, audit; unusual volume alert. |

Do not hard-lock an account indefinitely based solely on attacker-controlled attempts; this enables denial-of-service. Use bounded windows, progressive delays, challenge expiration, alerting, and verified support recovery. If a shared limiter is unavailable, security-sensitive endpoints should not silently run without throttling. Proposed behavior is generic `503` for unavailable critical rate-limiter operations; fail-open/fail-closed availability policy is **PENDING**.

## 15. Security audit architecture and event catalog

### 15.1 Controls

- Write structured `SecurityAuditEvent` records using an allowlisted schema, not arbitrary request/exception serialization.
- Enforce append-only application behavior; give the runtime database identity insert-only audit privileges where feasible. Restrict reads to authorized audit/review roles. Retention/deletion must be a separately controlled process.
- Correlate with request ID, actor, subject, event code, outcome, reason code, and minimal source metadata. Use fixed event codes, not free-form secret-bearing messages.
- Integrity protection may include immutable external log export or periodic signed checkpoints; mechanism/provider is **PENDING**. No audit record alone is a cryptographic proof unless its storage/integrity controls are approved.
- Never log passwords, password hashes, raw session/device/reset/challenge tokens, MFA secrets, TOTP codes, recovery codes, cookies/authorization headers, DB credentials, or complete credential-bearing request bodies.
- IP address/user-agent are personal/pseudonymous data; minimize, restrict, and approve retention.

### 15.2 Event catalog

| Event code | When recorded | Minimum fields |
|---|---|---|
| `AUTH_LOGIN_SUCCEEDED` | Session issued | actor/subject ID, request ID, role/status snapshot, outcome, minimized source |
| `AUTH_LOGIN_FAILED` | Unknown, invalid, or ineligible login | keyed account reference (not raw email), outcome reason category, request ID, minimized source |
| `AUTH_MFA_CHALLENGE_ISSUED` | Password accepted, TOTP pending | subject ID, challenge ID/reference, expiry, request ID |
| `AUTH_MFA_SUCCEEDED` / `AUTH_MFA_FAILED` / `AUTH_MFA_REPLAY_REJECTED` | Challenge verification | subject, outcome, reason code, request ID; no code |
| `SESSION_CREATED` / `SESSION_REVOKED` / `SESSIONS_REVOKED_ALL` | Session lifecycle | actor/subject, session record ID, reason, request ID |
| `TRUSTED_DEVICE_APPROVED` / `TRUSTED_DEVICE_REVOKED` | Device lifecycle | actor/subject, device record ID, outcome |
| `PASSWORD_CHANGED` / `PASSWORD_RESET_REQUESTED` / `PASSWORD_RESET_COMPLETED` | Password operations | subject or keyed unknown-account reference, outcome; never hash/token |
| `MFA_ENROLLMENT_STARTED` / `MFA_ENABLED` / `MFA_DISABLED` | MFA configuration | actor/subject, outcome, reason; no secret/URI/code |
| `MFA_RECOVERY_CODE_BATCH_ROTATED` / `MFA_RECOVERY_USED` | Recovery code operation | subject, batch ID, remaining-code count if approved; no code |
| `MFA_RECOVERY_REQUESTED` / `MFA_RECOVERY_APPROVED` / `MFA_RECOVERY_REJECTED` | MFA recovery | requester, approver, subject, approval reference and outcome |
| `ROLE_CHANGE_REQUESTED` / `ROLE_CHANGE_APPROVED` / `ROLE_CHANGE_REJECTED` / `ROLE_CHANGED` | D04 role workflow | requester, approver, target, old/new role, reason/approval reference |
| `ADMIN_CAPABILITY_GRANTED` / `ADMIN_CAPABILITY_REVOKED` | Admin-scoped permission changes | actor/subject, capability code, expiry/reason |
| `PROFESSIONAL_CREDENTIAL_SUBMITTED` / `...VERIFIED` / `...REJECTED` / `...EXPIRED` | Credential workflow | subject, reviewer, credential type/status, evidence reference only |
| `ACCESS_REVIEW_STARTED` / `ACCESS_REVIEW_COMPLETED` / `ACCESS_REVIEW_EXCEPTION` | Monthly/quarterly or triggered review | reviewer, scope, period, finding codes, remediation reference |
| `BOOTSTRAP_STARTED` / `BOOTSTRAP_COMPLETED` / `BOOTSTRAP_REJECTED` | One-time setup | operator, target account, state, outcome; no bootstrap secret |

Audit event retention, legal hold, privacy deletion behavior, immutable export, and reviewer roles remain **PENDING**.

## 16. Dependency and external-service assessment

Phase 1 added `argon2` 0.45.2. No other dependency was installed, removed, or updated for the Phase 1 implementation.

| Capability | Current presence/use | Proposed selection criteria and security/operations impact | Approval |
|---|---|---|---|
| Argon2id | Phase 1 uses `argon2` 0.45.2 with Argon2id for public Client registration; legacy `bcrypt` remains present but unused by this flow. | Verify native/prebuilt compatibility on supported deployment runtimes, benchmark memory/CPU parameters, and define legacy credential handling before login is implemented. | Package/version implemented for Phase 1; production-equivalent benchmark and legacy policy remain **PENDING**. |
| TOTP | No TOTP dependency found. | Maintained implementation with configurable period/digits/clock window, secret provisioning, replay-counter support; verify testability and no secret logging. | **PENDING** package and TOTP parameters. |
| Secure cookies | `cookie-parser` exists but is not mounted; no auth cookies. | Express cookie serialization/parsing with HttpOnly/Secure/SameSite/host-only attributes; secure behind TLS proxy; no raw token logs. | Cookie policy proposed; framework usage approval at implementation review. |
| CSRF | No CSRF middleware/package found. | Synchronizer token or reviewed signed double-submit with origin validation; login/reset pre-auth coverage; strict tests. Avoid selecting library without testing Express 5 behavior. | **PENDING** mechanism/package. |
| Email | Resend SDK and adapter are configured for local development only; API key and sender are loaded from development environment variables. | Keep production unconfigured until separately approved; add operational handling for retries, bounces, managed credentials, and data residency before production use. | Development adapter implemented; production operations remain **PENDING**. |
| Shared rate limit | `express-rate-limit` exists, current configuration process-local. | Shared TTL backend for replicas; atomic counters, bounded storage, privacy-preserving keys, outage behavior and monitoring. Redis is an option only if approved/available. | **PENDING** backend/provider and thresholds. |
| Secret encryption/KMS | No KMS/field-encryption integration identified. | Authenticated encryption/envelope encryption, key versioning/rotation, least-privilege service access, backup/recovery, key separation from DB. | **PENDING** KMS provider, cipher implementation, lifecycle. |
| Password blocklist/breach checks | No implementation identified. | Local curated list or privacy-preserving breach check; never send raw password. Define refresh, outage, normalization, false-positive support. | **PENDING** source/provider and policy. |
| Prisma/MySQL | Prisma Client and MySQL schema exist. | Transaction support for single-use tokens, replay counters, session revocation, and role changes; test against isolated disposable DB only if authorized. | Schema and migration separately approved. |
| Zod | Present and used by Phase 1 registration/verification routes with strict schemas and bounded inputs. | Preserve strict request schemas and stable generic errors; never include input secrets in validation error output. | Phase 1 use implemented; future auth schemas remain to be reviewed. |
| JWT | `jsonwebtoken` exists, unused in inspected source. | Not needed for opaque sessions; if future choice changes, define revocation, claim freshness, key rotation, audience/issuer, and storage/CSRF model. | Recommendation: do not introduce for Release 1. |

## 17. Testing and environment isolation

### Test architecture

- **Unit tests:** Inject fake repositories, clock, random generator, hash/TOTP adapters, mailer, encryption provider, and limiter. Never instantiate real Prisma or external provider by default.
- **HTTP tests:** Use local loopback ephemeral servers, synthetic accounts, fake cookies/CSRF, and assert fixed response bodies, flags, and redaction.
- **Database integration tests:** Only when explicitly authorized, against a disposable isolated test database with a unique test identity and explicit target allowlist. No test auto-creates, resets, migrates, seeds, or writes to Dokploy production.
- **Property/concurrency tests:** Race two uses of one reset/MFA/recovery token and assert exactly one succeeds; race role changes/session validation and assert revoked privilege does not survive.
- **No production credentials:** Set a sanitized `NODE_ENV=test` and synthetic unusable `DATABASE_URL` before importing server modules; do not load a developer `.env` during tests. Prefer separating app creation from dotenv loading so unit tests import no environment side effects. CI should not inject production DB credentials into test jobs.
- **No implicit Prisma generation/migration in test:** The present `npm test` invokes build/Prisma generation before Node tests. Future test scripts should make environment boundaries explicit and must not run migrate/seed/db push/reset. Generation itself is not a database write but should still be separated from credential-bearing runtime configuration.

Phase 1 tests cover registration validation, normalization, role-escalation rejection, Argon2id/token hashing, duplicate handling, verification success/expiry/replay, no session creation, email-delivery failure, and both endpoint-specific rate limits using mocked persistence and a local-only email adapter.

### Required coverage

1. Password minimum, Unicode, length cap, blocklist/compromise behavior, Argon2id hash/verify/rehash, and secret redaction.
2. Login success/failure, unknown account, wrong password, every non-active status, generic response equality, dummy-hash timing path, account rate limits.
3. Legacy hash known/unknown path, successful compare-and-swap Argon2id rehash, failure on storage conflict, no bulk transition.
4. MFA-required roles, optional MFA, enrollment/confirmation, invalid/replayed code, challenge expiry/attempt race, encrypted secret/key version, no post-confirm secret response.
5. Session creation/rotation/idle expiry/absolute expiry/seven-day cap/logout/logout-all/session listing/device revocation/current auth version after account/role/password change.
6. Cookie HttpOnly/Secure/SameSite/Path/Domain/expiry; CSRF for unsafe requests, login/reset, origin and referer, no-origin behavior, credentialed CORS behavior.
7. Password reset generic status/body, invalid/expired/reused/invalidated token, one-winner concurrency, URL allowlist/open redirect prevention, secret absent from logs/referrers, reset revokes sessions.
8. Authorization deny-by-default; owner-only client resources; verified guardian relationship and expiry; professional assignment/scope; no coordinator clinical-note access; admin grants; no Super Admin clinical bypass.
9. D04 self-escalation/self-approval denial, independent Super Admin approval, authorized Admin grant, credential-required Professional activation, mandatory MFA before activation, disabled bootstrap replay, break-glass absent.
10. Rate-limit distributed/shared behavior, pseudonymous keys, proxy spoof resistance, store outage; no permanent attacker-induced lockout.
11. Audit event coverage, append-only controls, actor/subject correctness, redaction of all secrets, access-review evidence and retention hooks.
12. Environment-isolation tests that fail closed when production-like credentials or a non-test database target are present; tests use injected fake persistence by default.

## 18. Migration and release strategy

This is a proposal only. The existing migration-target guard protects an explicitly invoked migration command, but it does not prove a target is development-safe and does not authorize schema changes.

1. Finalize and human-approve the schema, role/status semantics, provider choices, encryption/key lifecycle, retention, and API contracts.
2. In a separate authorized data-review task, assess current accounts, normalized-email collisions, hash formats, roles/statuses, professional evidence, and data compatibility without exposing hashes.
3. Prepare migration files only in a later authorized task; retain legacy role enum values for phased conversion and include tested rollback/recovery.
4. Review generated SQL for MySQL enum alterations, FK actions, index sizes, lock duration, defaults, and compatibility with currently deployed code.
5. Confirm an independently identified isolated target, migration identity/privileges, target allowlist, backup/recovery plan, and release owner. Do not infer safety from `NODE_ENV`, loopback, database name, or a tunnel.
6. Obtain separate, explicit authorization for each production schema migration. Prior authorization for controlled dummy-record DML does not authorize DDL.
7. Apply only the specifically approved migration through the guarded release process; do not run migrations at application startup.
8. Verify schema compatibility and account-transition outcomes through approved means, with no credential/hash disclosure.
9. Enable authentication routes in a controlled release, first for an approved cohort, with monitoring for rate limits, login failures, MFA enrollment, email delivery, and session revocation.
10. Keep a rollback/recovery path that can disable auth endpoints safely without reactivating revoked accounts/sessions or reversing approved audit history.

No schema edits, migration files, migration commands, database connections, SQL, or data modifications were made in Task 2.2.

## 19. Security risks and mitigations

| Risk | Mitigation / remaining decision |
|---|---|
| Legacy hash algorithm unknown | Fail closed for unknown hashes; identify formats through approved protected inventory; per-account verified migration/reset only. |
| Email normalization collision or account takeover | Preflight case/Unicode/whitespace collisions; resolve manually; never merge automatically. |
| TOTP secret theft from DB/backups | Authenticated encryption, external key management, least privilege, key rotation, encrypted backups; provider remains pending. |
| TOTP/recovery replay or brute force | Atomic time-step check, one-use hashes, per-challenge attempts and shared limits, alerting. |
| Stale privilege in active session | Re-read current account status/role/grants; increment authVersion and revoke sessions/devices on changes. |
| CSRF or permissive origin assumptions | HttpOnly session cookie, synchronizer token, strict Origin/Referer policy, exact CORS allowlist, explicit no-Origin behavior. |
| Cross-site frontend deployment forces `SameSite=None` | Confirm domain topology before release; require Secure and rigorous CSRF tests; configuration is pending. |
| Process-local limits bypassed across replicas | Shared atomic limiter; trusted proxy allowlist; no silent fail-open for critical auth controls. |
| Account lockout denial of service | Avoid indefinite account lock; throttle by pseudonymous account/IP, progressive delay, monitored recovery. |
| Reset-token leakage via logs/referrer/analytics | Token hash at rest; fragment link; no-referrer reset page; remove fragment promptly; no analytics/third-party scripts. |
| Admin overreach into clinical data | Separate role, permission, ownership, assignment, clinical scope, consent; default deny; qualified privacy/clinical decisions pending. |
| Privileged workflow bypass/self-approval | Independent approver checks in service and transaction; no public bootstrap; audit and session revocation. |
| Audit table altered or over-collects data | Insert-only runtime access where feasible, minimal event schema, external integrity control, reviewed retention and restricted reads. |
| Test process inherits production credentials | No dotenv load in tests; sanitize env before import; inject fakes; disposable DB only under explicit allowlist/authorization. |
| Production migration mistaken as allowed by DML authority | Separate written DDL authorization, verified target, reviewed SQL, backup/recovery, explicit operator release. |
| Device trust becomes MFA bypass | Keep trust for remember-me only; require MFA on each new privileged authentication unless a later explicit policy approves otherwise. |
| Credential evidence exposes sensitive personal data | Store restricted references only; separate evidence service/permissions/retention; qualified review pending. |

## 20. Outstanding decisions requiring human approval

1. **Password implementation:** Production benchmark target/work factor, blocklist source, compromised-password service, and legacy verifier enablement. Phase 1 uses `argon2` 0.45.2 with Argon2id, 64 MiB memory, three iterations, one lane, and a 1,024-byte input ceiling; production-equivalent benchmarking remains required.
2. **Email verification:** The login gate and 24-hour token lifetime are confirmed/implemented for Phase 1. Email provider, sender domain, delivery retries, credentials, data residency, and verification-page deployment remain pending.
3. **Email delivery:** Production provider operations, retry/bounce behavior, managed credentials, and data residency; development Resend integration is implemented.
4. **MFA implementation:** TOTP library, digits/period/skew, challenge lifetime, enrollment grace, optional-role default, and exact lost-factor identity verification.
5. **Trusted device:** Enrollment UX, device-token lifetime/rotation, treatment on shared/public devices, session concurrency cap, and whether trusted device can ever skip mandatory MFA. Recommend no skip.
6. **Re-authentication:** Freshness duration and exact sensitive-action list. Recommend five-minute proof for high-risk actions, but this is not approved.
7. **Cookie/client topology:** Actual frontend/API site relationship; `SameSite=Lax` versus `None`; local HTTPS strategy; pre-auth CSRF mechanics; allowed missing-Origin cases.
8. **Encryption/key management:** KMS provider, authenticated cipher implementation, key ownership, rotation, backup/recovery, emergency key compromise response.
9. **Rate limiting:** Shared store provider, candidate thresholds, trusted proxy ranges, limiter outage behavior, account lockout/recovery and alert thresholds.
10. **Authorization matrix:** Final operational `ADMIN` grants, complete permission catalog, `RECEPTIONIST_COORDINATOR` operations, and role multiplicity (current schema supports one role per account).
11. **Clinical/privacy boundaries:** Qualified definition of client record access, professional scope/assignment, guardian authority/consent, and whether any administrator may inspect clinical content. No final clinical permission is proposed here.
12. **Professional credentials:** Reviewer qualifications, accepted credential sources, expiry/renewal, evidence retention, and separation of credential approval from role assignment.
13. **Bootstrap:** Operator identity proof, private execution channel, one-time marker, recovery after partial bootstrap, and independent verification.
14. **Audit:** Retention durations, privacy minimization, immutable export/checkpoint provider, reader permissions, deletion/legal-hold policy, and access-review evidence.
15. **Schema:** Approval of proposed User extensions and additional `AuthChallenge`, `TrustedDevice`, role-grant/request and credential-review models; physical delete/retention policy; enum migration sequencing.
16. **Migration/release:** Exact migration owner, runtime/migration account separation, database target verification, backup/recovery evidence, outage window, and separate production DDL authorization.

## 21. Implementation task sequence for Tasks 2.3 onward

Remaining tasks are subject to their own approval. The Phase 1 user instruction authorized only Client registration/email verification and an unapplied migration draft; it does not authorize the later phases below.

1. **Task 2.3 — Decisions and auth foundation:** Close pending architecture/security decisions; approve model/API contracts; establish sanitized test configuration; choose provider interfaces and session middleware boundaries.
2. **Task 2.4 — Login/session core:** In a separately authorized implementation task, prepare/review session schema; implement login, opaque sessions, cookies, CSRF/origin, session management, verification gating, and tests. Do not execute production migration absent separate approval.
3. **Task 2.5 — MFA and recovery:** Implement encrypted TOTP enrollment/challenge/replay protection, recovery codes, trusted devices, role-based MFA enforcement, and secure mandatory-MFA recovery.
4. **Task 2.6 — Password reset and authorization:** Add email adapter, reset flows, password changes, service-level role/permission and object authorization, client/guardian/professional relationship checks, and related tests.
5. **Task 2.7 — D04 provisioning and audit:** Implement one-time bootstrap, role-change approval, authorized Admin capability grants, professional credential approval, coordinator/client/guardian provisioning, access reviews, and append-only audit controls.
6. **Task 2.8 — Legacy migration and staged release:** Execute individually approved account review/mapping, validate migration/recovery, stage cohort rollout, monitor security events, and complete post-release access review.

Task numbering above is a proposed continuation; confirm against the project task register before creating work items.

## 22. Git status before and after

Before inspection, `git status --short --branch` showed these pre-existing changes:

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

After creating this design report, the expected status is the same pre-existing set plus only the requested report:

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
?? TASK-2.2-FINAL-AUTHENTICATION-ARCHITECTURE-AND-SCHEMA-DESIGN.md
?? scripts/
?? src/app.ts
?? src/config/env.ts
?? src/middleware/
?? tests/
```

No pre-existing changes were reverted or overwritten.

## 23. Task 2.2 design-task verification and stop condition

- Only the requested Markdown design report was added.
- No application source, Prisma schema, Prisma migration, test, environment, frontend, package manifest/lockfile, script, or deployment file was modified.
- Prisma schema/migration directories are unchanged.
- No `.env` file or secret value was read or changed for this task.
- No database connection, SQL, Prisma command, record read/write, seed, migration, `db push`, or reset occurred.
- No dependency was installed or updated.
- No service was restarted or redeployed; no Git commit or push was made.
- Tests and builds were not run for this documentation-only task.

**Stop here:** this design is ready for human review and approval. Authentication implementation and all schema/database operations remain out of scope until separately authorized.

## 24. Phase 1 Client registration and email verification implementation

This section records the separately authorized Phase 1 implementation. It supersedes earlier statements in this document that public registration was prohibited or that the email-verification login gate was undecided. All other approved authentication, session, MFA, professional approval, and authorization decisions remain unchanged.

- **Registration:** `POST /api/auth/register` strictly accepts `fullName`, `email`, and `password`. Email is trimmed/lowercased; name is trimmed; passwords require at least 12 Unicode code points and are capped at 1,024 UTF-8 bytes.
- **Account state:** The server assigns role `CLIENT`, status `INACTIVE`, and `emailVerifiedAt=NULL`. Request-supplied role/status/permissions/organization fields are rejected. Country and Postal Code are not accepted or persisted.
- **Password storage:** `argon2` 0.45.2 Argon2id with `memoryCost=65536`, `timeCost=3`, and `parallelism=1`. These initial parameters require load/security benchmarking before production use.
- **Verification:** A 32-byte cryptographically random token is encoded base64url; only its SHA-256 hash is stored. One token per user expires after 24 hours. The token is placed in the verification URL fragment and is consumed transactionally with account activation.
- **Session boundary:** Registration and verification issue no cookie/session. Login remains a separate future phase and must check `emailVerifiedAt` and account status.
- **Duplicate handling:** New and duplicate addresses receive the same generic `202` response. Duplicate attempts do not change credentials or issue a new token.
- **Rate limits:** 10 registration requests/IP/15 minutes and 20 verification attempts/IP/15 minutes, in addition to the existing global process-local limit. Shared-store and trusted-proxy configuration remain deployment prerequisites for multi-instance/reverse-proxy use.
- **Email delivery at Phase 1:** No provider or existing adapter was present at that point. A narrow `EmailDeliveryService` interface and unconfigured implementation were added. The later development-only Resend integration is recorded in section 25.
- **Verification URL:** `EMAIL_VERIFICATION_URL` must be a full URL on an origin listed in `FRONTEND_URL`, without query or fragment; production requires HTTPS.
- **Schema/migration:** `User.emailVerifiedAt` and a one-to-one `EmailVerificationToken` model were added. Its token hash and user ID are unique; expiry is indexed; deleting a user cascades to its token. An offline schema-to-schema diff created `prisma/migration-drafts/phase1_client_email_verification.sql`, outside the deployable migrations directory. It has not been applied.
- **Existing accounts:** No account records were read or changed. Existing users receive no verification timestamp from this schema change; the future login phase needs an approved legacy-account verification/activation plan before enforcing the verification gate.
- **Verification boundary:** No database was connected, no SQL was run, no migration was applied, and no users were created. Backend tests use mocked persistence and local in-memory email delivery.

## 25. Development-only Resend email delivery

- The official `resend` Node.js SDK is installed and wrapped by `ResendEmailDeliveryService`, which preserves the existing `EmailDeliveryService` contract and sends the existing verification URL in plain-text and HTML messages.
- `RESEND_API_KEY` and `EMAIL_FROM` are optional as a pair, and are accepted only when `NODE_ENV=development`. Partial configuration, a different sender, or either setting in another environment fails configuration without echoing values. The configured sender is `PsycheDecode <no-reply@psychedecode.com>`.
- `server.ts` selects the Resend adapter only when the parsed development configuration contains both values; otherwise it retains `UnconfiguredEmailDeliveryService`. Production remains unconfigured by design.
- API error responses and thrown transport errors are replaced with a fixed sanitized delivery error; provider details, API keys, and verification URLs are not logged.
- `.env.example` contains empty placeholders. `.env` is ignored by Git. Never commit the local key.
- Adapter tests inject a mocked Resend client. No Resend request or real email was sent during implementation. Domain verification and API-key permissions are based on developer-provided context and were not checked against the Resend account.
