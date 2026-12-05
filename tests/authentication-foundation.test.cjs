const assert = require("node:assert/strict");
const argon2 = require("argon2");
const { test } = require("node:test");
const {
  normalizeEmailIdentifier,
} = require("../dist/auth/authentication.js");
const {
  PrismaAuthenticationRepository,
} = require("../dist/auth/authenticationRepository.js");
const {
  Argon2idPasswordVerifier,
  UnsupportedPasswordHashError,
} = require("../dist/auth/passwordVerifier.js");
const {
  HmacRateLimitKeyFactory,
} = require("../dist/auth/rateLimiter.js");

test("email identifiers are trimmed and lowercased without provider-specific rewriting", () => {
  assert.equal(normalizeEmailIdentifier("  Alice.Example+tag@Example.COM  "), "alice.example+tag@example.com");
});

test("Prisma authentication repository selects only auth fields and preserves stored roles", async () => {
  const account = {
    id: "client-id",
    fullName: "Example Client",
    email: "client@example.com",
    passwordHash: "$argon2id$stored-hash",
    role: "PSYCHOLOGIST",
    status: "INACTIVE",
    emailVerifiedAt: null,
  };
  let query;
  const repository = new PrismaAuthenticationRepository({
    user: {
      findUnique: async input => {
        query = input;
        return account;
      },
    },
  });

  const result = await repository.findByEmail("  CLIENT@Example.COM ");

  assert.deepEqual(query, {
    where: { email: "client@example.com" },
    select: {
      id: true,
      fullName: true,
      email: true,
      passwordHash: true,
      role: true,
      status: true,
      emailVerifiedAt: true,
    },
  });
  assert.equal(result, account);
  assert.equal(result.role, "PSYCHOLOGIST");
  assert.equal(result.status, "INACTIVE");
});

test("Prisma authentication repository returns null for an unknown account", async () => {
  const repository = new PrismaAuthenticationRepository({
    user: { findUnique: async () => null },
  });

  assert.equal(await repository.findByEmail("missing@example.com"), null);
});

test("Argon2id verifier accepts valid hashes and rejects incorrect passwords", async () => {
  const password = "test-only-password";
  const hash = await argon2.hash(password, {
    type: argon2.argon2id,
    memoryCost: 8192,
    timeCost: 1,
    parallelism: 1,
  });
  const verifier = new Argon2idPasswordVerifier();

  assert.equal(await verifier.verify(hash, password), true);
  assert.equal(await verifier.verify(hash, "incorrect-password"), false);
});

test("Argon2id verifier rejects unrecognized hash formats explicitly", async () => {
  const verifier = new Argon2idPasswordVerifier();

  for (const hash of ["$2b$not-an-argon-hash", "$argon2id$malformed"]) {
    await assert.rejects(
      verifier.verify(hash, "password"),
      UnsupportedPasswordHashError,
    );
  }
});

test("rate-limit HMAC keys are scoped and never expose the source identifier", async () => {
  const keyFactory = new HmacRateLimitKeyFactory(Buffer.alloc(32, 7));
  const email = "client@example.com";
  const accountKey = keyFactory.create("account", email);
  const normalizedAccountKey = keyFactory.create("account", " CLIENT@EXAMPLE.COM ");
  const ipKey = keyFactory.create("client-ip", email);
  const calls = [];
  const store = {
    consume: async (key, budget) => {
      calls.push({ key, budget });
      return { allowed: true };
    },
  };

  assert.notEqual(accountKey, ipKey);
  assert.equal(accountKey, normalizedAccountKey);
  assert.equal(accountKey.includes(email), false);
  assert.deepEqual(
    await store.consume(accountKey, { maxAttempts: 4, windowMs: 60_000 }),
    { allowed: true },
  );
  assert.deepEqual(calls, [{
    key: accountKey,
    budget: { maxAttempts: 4, windowMs: 60_000 },
  }]);
});

test("rate-limit key factory requires a sufficiently strong injected key", () => {
  assert.throws(
    () => new HmacRateLimitKeyFactory(Buffer.alloc(31)),
    RangeError,
  );
});
