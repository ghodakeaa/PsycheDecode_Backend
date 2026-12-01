# PsycheDecode — Task 1.3 Database Environment Verification Report

**Date:** 28 November 2026  
**Repository:** `E:\Amol\PsycheDecode\PsycheDecode_Backend`  
**Mode:** Read-only inspection

## 1. Scope and safety

Inspected the backend's sanitized environment configuration, Prisma/client configuration, migration-target guard, package scripts, tests, and repository-local database/deployment file names. The local `.env` was parsed in memory only to extract non-secret metadata. No username, password, complete URL, token, or secret value was displayed or copied into this report.

The configured MySQL endpoint was not contacted. Its identity and isolation could not be established from the available evidence, and no local listener was present at the configured port. Per the task restrictions, database connectivity work stopped at that point.

## 2. Sanitized database configuration

| Item | Observation | Status |
|---|---|---|
| `DATABASE_URL` | Configured in the backend `.env` file. | **Verified** |
| Protocol | `mysql` | **Verified** |
| Configured host | `127.0.0.1` | **Verified** |
| Configured port | `13307` | **Verified** |
| Configured database/schema | `PsycheDecode` | **Verified** |
| Explicit TLS URL option | None detected in the parsed URL. This does not establish whether TLS is otherwise negotiated or provided by a tunnel. | **Partially verified** |
| `SHADOW_DATABASE_URL` | Configured as MySQL at `127.0.0.1:13307`, schema `PsycheDecode_shadow`; no explicit TLS URL option detected. This target was not contacted. | **Partially verified** |
| `PRISMA_MIGRATION_ALLOWED_TARGETS` | Empty/unset in the local configuration. | **Verified** |
| Configured primary target matches allowlist | No; the allowlist is empty. | **Verified** |
| Production/staging-named database variables | No explicitly production/staging-named DB variable was found in the inspected process environment or root `.env` files. Generic URL values could still refer to an unintended target; naming alone is not evidence. | **Partially verified** |

Only `.env` and `.env.example` were found among root environment files. The example uses placeholder credentials and leaves the migration allowlist empty. No repository-local Docker, Compose, MySQL, Dokploy, or other database service configuration file was found by the filename inspection.

## 3. Actual server identity and database existence

**Status: Unverified.**

The endpoint configured in `.env` is loopback, but `Get-NetTCPConnection` found **zero listening sockets** on port `13307`. The repository contains no local container/service definition that identifies the owner of the endpoint. A loopback hostname, non-standard port, and database name do not establish which server would answer if a listener later appears.

The configured schema names are `PsycheDecode` and `PsycheDecode_shadow`; neither database's existence was checked. No MySQL identity or metadata query was run. In particular, `VERSION()`, `DATABASE()`, `CURRENT_USER()`, `USER()`, `@@hostname`, `@@port`, `@@read_only`, and `@@super_read_only` remain unverified.

## 4. Account identity and privileges

**Status: Unverified.**

No database connection was made, so the active MySQL account, grants, and administrative/global privileges are unknown. No grants were queried or changed. The username and credentials were not displayed.

Least-privilege expectations for a future, independently approved setup:

- **Runtime account:** only required application DML, ordinarily scoped `SELECT`, `INSERT`, `UPDATE`, and `DELETE`; no routine schema-changing or administrative privileges.
- **Migration account:** separate identity, used only in an explicitly approved migration operation, with only the DDL privileges required for reviewed migrations. It should not have `GRANT OPTION` or unrelated global administration privileges.
- **Neither account:** should have unnecessary global administration, user/grant management, or access to unrelated databases.

These are recommendations, not verified properties of the current account.

## 5. Environment isolation assessment

**Status: Unverified.**

- The configured primary host is loopback, but the actual server is not identified and no listener is present on the configured port.
- No local Docker/Compose database definition was found in the backend repository. Whether a tunnel, proxy, external service, or separately managed local service is involved is unknown.
- The database name `PsycheDecode` is not environment-specific evidence and does not prove separation from production or staging.
- No evidence establishes that this is a dedicated PsycheDecode database instance, that it shares no host/instance with other environments, or that its backups/network are isolated.
- The generic `DATABASE_URL` and `SHADOW_DATABASE_URL` settings do not identify their account owners. No separately named production/staging database variables or environment files were found, but generic URL settings cannot prove the absence of production/staging credentials.

The database must not be classified as development-safe based on the available evidence.

## 6. Runtime and migration account separation

**Status: Partially verified.**

The application Prisma client uses `DATABASE_URL` ([`src/config/database.ts`](src/config/database.ts)); the explicit `prisma migrate deploy` command also receives the environment's `DATABASE_URL`. No separate migration credential variable or runtime/migration account separation mechanism is configured in the inspected package scripts. `SHADOW_DATABASE_URL` is a separately configured schema URL, not evidence of a separate account.

The actual account names and whether the two URLs use distinct MySQL users are unknown. No account or grant changes were made.

## 7. Automated-test isolation

**Status: Partially verified.**

The current tests inject mock `$queryRaw`/`$disconnect` implementations or use synthetic configuration values. They do not query application tables, use a disposable database, or contain database write operations. `npm test` runs `prisma generate` followed by `node --test`; Prisma generation uses the schema/client generator and is not a database query.

The test command does not establish a separate test database environment. The startup module loads `dotenv/config`, so the backend `.env` can be present in the test process; the current tests avoid the real client by injecting mocks. Future tests that use the default Prisma singleton or default server startup could therefore inherit the normal `DATABASE_URL`. Authentication/database integration tests need an explicit disposable-database boundary and must fail closed if that target is not independently verified.

No tests or build commands were run during this inspection.

## 8. Migration allowlist readiness

**Status: Partially verified; not ready for use.**

The inspected [`scripts/validate-prisma-migration-target.cjs`](scripts/validate-prisma-migration-target.cjs):

- requires `NODE_ENV=development`, `DATABASE_URL`, and a non-empty `PRISMA_MIGRATION_ALLOWED_TARGETS`;
- compares MySQL host, port, and database name to an exact allowlist entry;
- does not require credentials in allowlist entries;
- rejects a non-development `NODE_ENV` and obvious `prod`/`production`/`stage`/`staging` labels; and
- returns failure for the current configuration because the allowlist is empty.

Thus the target is **not allowlisted**, and the guard would fail closed with the current configuration. The label rejection is only a heuristic; it cannot identify an opaque production/staging host if an operator incorrectly adds that host to the allowlist. The allowlist must only be populated after independent environment verification. No allowlist entry was added and no migration was executed.

## 9. Missing evidence and unresolved risks

Before any database connection or migration is considered, obtain:

1. An authorized infrastructure/environment record identifying the MySQL instance and its owner.
2. Confirmation of the actual host/port mapping, including any container, tunnel, proxy, or port forward.
3. Independent evidence that this is a dedicated development instance separated from production and staging.
4. An approved read-only identity check and, only after identity/isolation are established, metadata results for the server and database.
5. Account identity and safe grant evidence for the runtime and migration users, without revealing credentials.
6. Confirmation whether the primary and shadow databases share an instance/account and whether either URL points to a non-development environment.
7. An explicit test strategy preventing test code from using the normal development database.
8. A verified, credential-free allowlist target before considering migration command use.

Until then, database identity, existence, privileges, TLS behavior, and isolation remain unverified.

## 10. Commands and queries executed

Read-only repository/local metadata commands included:

```powershell
git status --short --untracked-files=all
git branch --show-current
git ls-files | Select-String -Pattern '(^|/)(docker|compose|dokploy|mysql|database|prisma)([^/]*$|/)'
Get-ChildItem -Force -Recurse -File
Get-NetTCPConnection -State Listen -LocalPort 13307 -ErrorAction SilentlyContinue
```

PowerShell read `.env`/`.env.example` in memory to report only configured state, URL protocol, hostname, port, decoded schema name, presence of explicit TLS URL option, and allowlist match. A separate environment-file scan emitted variable **names only**, not values. No SQL statements were executed.

## 11. Git status

### Before inspection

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

### After inspection

The same pre-existing entries remain, with this report as the only addition:

```text
 M .env.example
 M package.json
 M src/config/database.ts
 M src/server.ts
?? TASK-1.1-BACKEND-FOUNDATION-REVIEW.md
?? TASK-1.2-SECURITY-HARDENING-REPORT.md
?? TASK-1.3-DATABASE-ENVIRONMENT-VERIFICATION-REPORT.md
?? scripts/validate-prisma-migration-target.cjs
?? src/app.ts
?? src/config/env.ts
?? src/middleware/errorHandler.ts
?? tests/app.test.cjs
?? tests/config.test.cjs
?? tests/migration-target.test.cjs
?? tests/startup.test.cjs
```

No pre-existing Git changes were reverted or overwritten.

## 12. Explicit safety confirmation

- **Database connection made:** No.
- **Database writes or metadata queries executed:** No.
- **Migrations, seeds, `db push`, reset, or schema changes executed:** No.
- **Users or grants changed:** No.
- **Environment files changed:** No.
- **Migration allowlist populated:** No.
- **Frontend, hosting, or deployment configuration changed:** No.
- **Production or staging database accessed:** No.

**Conclusion:** The existing database is **not verified as isolated development infrastructure**. Stop here pending human review and the missing identity/isolation evidence.
