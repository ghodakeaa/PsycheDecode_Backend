const assert = require("node:assert/strict");
const { test } = require("node:test");
const { validateMigrationTarget } = require("../scripts/validate-prisma-migration-target.cjs");

const approvedDevelopmentEnvironment = {
  NODE_ENV: "development",
  DATABASE_URL: "mysql://synthetic-user:synthetic-password@dev-db.example:3307/psychedecode_dev",
  PRISMA_MIGRATION_ALLOWED_TARGETS: "mysql://dev-db.example:3307/psychedecode_dev",
};

test("migration target accepts only an exact approved development host, port, and database", () => {
  assert.equal(
    validateMigrationTarget(approvedDevelopmentEnvironment),
    "dev-db.example:3307/psychedecode_dev",
  );
});

test("migration target normalizes host, default port, and database name consistently", () => {
  assert.equal(
    validateMigrationTarget({
      NODE_ENV: "development",
      DATABASE_URL:
        "mysql://synthetic-user:synthetic-password@DEV-DB.EXAMPLE/PsycheDecode_Dev",
      PRISMA_MIGRATION_ALLOWED_TARGETS:
        "mysql://dev-db.example:3306/psychedecode_dev",
    }),
    "dev-db.example:3306/psychedecode_dev",
  );
});

test("migration target rejects the protected Hostinger database before allowlist checks", () => {
  const protectedEnvironment = {
    NODE_ENV: "development",
    DATABASE_URL:
      "mysql://synthetic-user:synthetic-password@psychedecode-o75kex/PsycheDecode",
  };

  assert.throws(
    () => validateMigrationTarget(protectedEnvironment),
    { message: "Protected database migration target is not permitted." },
  );
  assert.throws(
    () => validateMigrationTarget({
      ...protectedEnvironment,
      PRISMA_MIGRATION_ALLOWED_TARGETS:
        "mysql://psychedecode-o75kex:3306/psychedecode",
    }),
    { message: "Protected database migration target is not permitted." },
  );
  assert.throws(
    () => validateMigrationTarget({
      ...protectedEnvironment,
      DATABASE_URL:
        "mysql://synthetic-user:synthetic-password@psychedecode-o75kex:3406/PsycheDecode",
      PRISMA_MIGRATION_ALLOWED_TARGETS:
        "mysql://psychedecode-o75kex:3406/psychedecode",
    }),
    { message: "Protected database migration target is not permitted." },
  );
});

test("protected target matching normalizes host and database case and explicit default port", () => {
  assert.throws(
    () => validateMigrationTarget({
      NODE_ENV: "development",
      DATABASE_URL:
        "mysql://synthetic-user:synthetic-password@PSYCHEDECODE-O75KEX.:03306/PSYCHEDECODE",
      PRISMA_MIGRATION_ALLOWED_TARGETS:
        "mysql://psychedecode-o75kex:3306/PsycheDecode",
    }),
    { message: "Protected database migration target is not permitted." },
  );
});

test("migration target rejects missing database configuration and allowlist", () => {
  assert.throws(
    () => validateMigrationTarget({ NODE_ENV: "development" }),
    { message: "Migration target configuration is required." },
  );
  assert.throws(
    () => validateMigrationTarget({
      NODE_ENV: "development",
      DATABASE_URL: approvedDevelopmentEnvironment.DATABASE_URL,
    }),
    { message: "No approved development migration targets are configured." },
  );
});

test("migration target rejects production and staging runtime environments", () => {
  for (const NODE_ENV of ["production", "staging", "test"]) {
    assert.throws(
      () => validateMigrationTarget({
        ...approvedDevelopmentEnvironment,
        NODE_ENV,
      }),
      /only for an explicitly allowlisted development target/,
    );
  }
});

test("migration target rejects unapproved host, port, or database names", () => {
  for (const DATABASE_URL of [
    "mysql://synthetic-user:synthetic-password@other-db.example:3307/psychedecode_dev",
    "mysql://synthetic-user:synthetic-password@dev-db.example:3306/psychedecode_dev",
    "mysql://synthetic-user:synthetic-password@dev-db.example:3307/other_database",
  ]) {
    assert.throws(
      () => validateMigrationTarget({
        ...approvedDevelopmentEnvironment,
        DATABASE_URL,
      }),
      { message: "The configured database is not an approved development migration target." },
    );
  }
});

test("migration target rejects production or staging target labels", () => {
  for (const target of [
    "mysql://prod-db.example:3307/psychedecode_dev",
    "mysql://dev-db.example:3307/psychedecode_staging",
  ]) {
    assert.throws(
      () => validateMigrationTarget({
        ...approvedDevelopmentEnvironment,
        DATABASE_URL: target,
        PRISMA_MIGRATION_ALLOWED_TARGETS: target,
      }),
      { message: "Only an explicitly allowlisted development database target is permitted." },
    );
  }
});

test("migration target rejects malformed URLs and credential-bearing allowlist entries", () => {
  assert.throws(
    () => validateMigrationTarget({
      ...approvedDevelopmentEnvironment,
      DATABASE_URL: "not-a-database-url",
    }),
    { message: "Migration target configuration is invalid." },
  );
  assert.throws(
    () => validateMigrationTarget({
      ...approvedDevelopmentEnvironment,
      PRISMA_MIGRATION_ALLOWED_TARGETS:
        "mysql://synthetic-user:synthetic-password@dev-db.example:3307/psychedecode_dev",
    }),
    { message: "Migration target configuration is invalid." },
  );
});
