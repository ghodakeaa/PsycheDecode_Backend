const assert = require("node:assert/strict");
const { createHash } = require("node:crypto");
const { once } = require("node:events");
const { test } = require("node:test");
const argon2 = require("argon2");
const { createApp } = require("../dist/app.js");
const { ClientRegistrationService } = require("../dist/auth/clientRegistration.js");

const verificationUrlBase = "https://psychedecode.example/verify-email";
const password = "A-Strong-Password-123";
const baseRegistration = {
  fullName: "Example Client",
  email: "client@example.com",
  password,
};

class MemoryRegistrationRepository {
  constructor() {
    this.users = new Map();
    this.tokens = new Map();
    this.nextId = 1;
  }

  async createPendingClientRegistration(input) {
    if (this.users.has(input.email)) return null;

    const user = {
      id: `user-${this.nextId++}`,
      fullName: input.fullName,
      email: input.email,
      passwordHash: input.passwordHash,
      role: "CLIENT",
      status: "INACTIVE",
      emailVerifiedAt: null,
    };
    const token = {
      userId: user.id,
      tokenHash: input.tokenHash,
      expiresAt: input.expiresAt,
      consumedAt: null,
    };
    this.users.set(user.email, user);
    this.tokens.set(token.tokenHash, token);
    return { id: user.id };
  }

  async discardPendingClientRegistration({ userId, tokenHash }) {
    const token = this.tokens.get(tokenHash);
    if (token && token.userId === userId && !token.consumedAt) {
      this.tokens.delete(tokenHash);
    }

    for (const [email, user] of this.users) {
      if (
        user.id === userId
        && user.role === "CLIENT"
        && user.status === "INACTIVE"
        && user.emailVerifiedAt === null
      ) {
        this.users.delete(email);
      }
    }
  }

  async verifyEmailToken(tokenHash, now) {
    const token = this.tokens.get(tokenHash);
    if (!token || token.consumedAt || token.expiresAt <= now) return false;

    const user = [...this.users.values()].find(candidate => candidate.id === token.userId);
    if (
      !user
      || user.role !== "CLIENT"
      || user.status !== "INACTIVE"
      || user.emailVerifiedAt !== null
    ) {
      return false;
    }

    token.consumedAt = now;
    user.emailVerifiedAt = now;
    user.status = "ACTIVE";
    return true;
  }
}

class LocalEmailAdapter {
  constructor() {
    this.messages = [];
    this.failure = null;
  }

  isConfigured() {
    return true;
  }

  async sendVerificationEmail(message) {
    if (this.failure) throw this.failure;
    this.messages.push(message);
  }
}

function createTestApp({
  repository = new MemoryRegistrationRepository(),
  emailDelivery = new LocalEmailAdapter(),
  verificationUrl = verificationUrlBase,
  now,
  registrationLimit,
  verificationLimit,
} = {}) {
  const service = new ClientRegistrationService(
    repository,
    emailDelivery,
    verificationUrl,
    now,
  );
  const app = createApp(
    { $queryRaw: async () => [] },
    [],
    { registrationService: service, registrationLimit, verificationLimit },
  );
  return { app, repository, emailDelivery };
}

async function withServer(app, action) {
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();

  try {
    await action(`http://127.0.0.1:${address.port}`);
  } finally {
    await new Promise((resolve, reject) => {
      server.close(error => error ? reject(error) : resolve());
    });
  }
}

async function postJson(baseUrl, path, body) {
  return fetch(`${baseUrl}${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

function tokenFromMessage(emailDelivery) {
  const message = emailDelivery.messages[0];
  assert.ok(message);
  return new URLSearchParams(new URL(message.verificationUrl).hash.slice(1)).get("token");
}

test("valid registration normalizes email, hashes password and token, and creates no session", async () => {
  const now = new Date("2026-12-03T12:00:00.000Z");
  const { app, repository, emailDelivery } = createTestApp({
    now: () => now,
  });

  await withServer(app, async baseUrl => {
    const response = await postJson(baseUrl, "/api/auth/register", {
      ...baseRegistration,
      fullName: "  Example Client  ",
      email: "  CLIENT@Example.COM ",
    });
    const body = await response.json();

    assert.equal(response.status, 202);
    assert.deepEqual(body, {
      success: true,
      data: {
        message: "If registration is eligible, verification instructions will be sent.",
      },
    });
    assert.equal(response.headers.get("set-cookie"), null);
    assert.equal(repository.users.size, 1);
    assert.equal(emailDelivery.messages.length, 1);

    const user = repository.users.get("client@example.com");
    assert.equal(user.fullName, "Example Client");
    assert.equal(user.role, "CLIENT");
    assert.equal(user.status, "INACTIVE");
    assert.equal(user.emailVerifiedAt, null);
    assert.notEqual(user.passwordHash, password);
    assert.equal(user.passwordHash.startsWith("$argon2id$"), true);
    assert.equal(await argon2.verify(user.passwordHash, password), true);

    const token = tokenFromMessage(emailDelivery);
    const expectedHash = createHash("sha256").update(token, "utf8").digest("hex");
    assert.equal(repository.tokens.has(expectedHash), true);
    assert.equal(repository.tokens.has(token), false);
    assert.equal(repository.tokens.get(expectedHash).expiresAt.getTime() - now.getTime(), 86400000);
    assert.equal(JSON.stringify(body).includes(token), false);
  });
});

test("registration rejects missing required fields", async () => {
  const { app } = createTestApp();

  await withServer(app, async baseUrl => {
    const response = await postJson(baseUrl, "/api/auth/register", {});
    assert.equal(response.status, 400);
    assert.equal((await response.json()).error.code, "INVALID_REQUEST");
  });
});

test("registration rejects an invalid email", async () => {
  const { app, repository } = createTestApp();

  await withServer(app, async baseUrl => {
    const response = await postJson(baseUrl, "/api/auth/register", {
      ...baseRegistration,
      email: "not-an-email",
    });
    assert.equal(response.status, 400);
    assert.equal(repository.users.size, 0);
  });
});

test("registration rejects passwords shorter than twelve characters", async () => {
  const { app, repository } = createTestApp();

  await withServer(app, async baseUrl => {
    const response = await postJson(baseUrl, "/api/auth/register", {
      ...baseRegistration,
      password: "short-pass1",
    });
    assert.equal(response.status, 400);
    assert.equal(repository.users.size, 0);
  });
});

test("registration rejects role and privilege assignment fields", async () => {
  const { app, repository } = createTestApp();

  await withServer(app, async baseUrl => {
    const escalationFields = [
      { role: "SUPER_ADMIN" },
      { status: "ACTIVE" },
      { permissions: ["admin"] },
      { organizationId: "another-organization" },
    ];
    for (let index = 0; index < escalationFields.length; index += 1) {
      const extra = escalationFields[index];
      const response = await postJson(baseUrl, "/api/auth/register", {
        ...baseRegistration,
        email: `client-${index}@example.com`,
        ...extra,
      });
      assert.equal(response.status, 400);
    }
    assert.equal(repository.users.size, 0);
  });
});

test("duplicate registration returns the same generic response without resending email", async () => {
  const { app, emailDelivery } = createTestApp();

  await withServer(app, async baseUrl => {
    const first = await postJson(baseUrl, "/api/auth/register", baseRegistration);
    const firstBody = await first.json();
    const duplicate = await postJson(baseUrl, "/api/auth/register", {
      ...baseRegistration,
      email: "CLIENT@EXAMPLE.COM",
    });
    const duplicateBody = await duplicate.json();

    assert.equal(first.status, 202);
    assert.equal(duplicate.status, 202);
    assert.deepEqual(duplicateBody, firstBody);
    assert.equal(emailDelivery.messages.length, 1);
  });
});

test("verification activates the client once and never creates a session", async () => {
  const { app, repository, emailDelivery } = createTestApp();

  await withServer(app, async baseUrl => {
    await postJson(baseUrl, "/api/auth/register", baseRegistration);
    const token = tokenFromMessage(emailDelivery);
    const response = await postJson(baseUrl, "/api/auth/verify-email", { token });
    const body = await response.json();

    assert.equal(response.status, 200);
    assert.deepEqual(body, { success: true, data: { verified: true } });
    assert.equal(response.headers.get("set-cookie"), null);

    const user = repository.users.get(baseRegistration.email);
    assert.equal(user.status, "ACTIVE");
    assert.ok(user.emailVerifiedAt instanceof Date);
    assert.ok([...repository.tokens.values()][0].consumedAt instanceof Date);
  });
});

test("verification rejects invalid, expired, and reused tokens", async () => {
  const now = new Date("2026-12-03T12:00:00.000Z");
  const { app, repository, emailDelivery } = createTestApp({ now: () => now });

  await withServer(app, async baseUrl => {
    const invalid = await postJson(baseUrl, "/api/auth/verify-email", {
      token: "A".repeat(43),
    });
    assert.equal(invalid.status, 400);

    await postJson(baseUrl, "/api/auth/register", baseRegistration);
    const token = tokenFromMessage(emailDelivery);

    const expiredApp = createTestApp({
      repository,
      now: () => new Date(now.getTime() + 86400001),
    });
    await withServer(expiredApp.app, async expiredBaseUrl => {
      const expiredResponse = await postJson(
        expiredBaseUrl,
        "/api/auth/verify-email",
        { token },
      );
      assert.equal(expiredResponse.status, 400);
    });

    const firstVerification = await postJson(baseUrl, "/api/auth/verify-email", { token });
    const reusedVerification = await postJson(baseUrl, "/api/auth/verify-email", { token });
    assert.equal(firstVerification.status, 200);
    assert.equal(reusedVerification.status, 400);
  });
});

test("email delivery failure removes the unverified registration and returns 503", async () => {
  const emailDelivery = new LocalEmailAdapter();
  emailDelivery.failure = new Error("provider failure sentinel");
  const { app, repository } = createTestApp({ emailDelivery });

  await withServer(app, async baseUrl => {
    const response = await postJson(baseUrl, "/api/auth/register", baseRegistration);
    const body = await response.json();

    assert.equal(response.status, 503);
    assert.equal(body.error.code, "EMAIL_DELIVERY_UNAVAILABLE");
    assert.equal(JSON.stringify(body).includes("provider failure sentinel"), false);
    assert.equal(repository.users.size, 0);
    assert.equal(repository.tokens.size, 0);
  });
});

test("unconfigured email delivery fails before creating a user or token", async () => {
  const repository = new MemoryRegistrationRepository();
  const emailDelivery = {
    isConfigured: () => false,
    sendVerificationEmail: async () => {
      throw new Error("must not be called");
    },
  };
  const { app } = createTestApp({ repository, emailDelivery });

  await withServer(app, async baseUrl => {
    const response = await postJson(baseUrl, "/api/auth/register", baseRegistration);
    assert.equal(response.status, 503);
    assert.equal(repository.users.size, 0);
    assert.equal(repository.tokens.size, 0);
  });
});

test("registration has an endpoint-specific rate limit", async () => {
  const { app } = createTestApp({ registrationLimit: 2 });

  await withServer(app, async baseUrl => {
    const responses = [];
    for (let index = 0; index < 3; index += 1) {
      responses.push(await postJson(baseUrl, "/api/auth/register", {
        ...baseRegistration,
        email: `client-${index}@example.com`,
      }));
    }
    assert.equal(responses[0].status, 202);
    assert.equal(responses[1].status, 202);
    assert.equal(responses[2].status, 429);
    assert.equal((await responses[2].json()).error.code, "TOO_MANY_REQUESTS");
  });
});

test("email verification has an endpoint-specific rate limit", async () => {
  const { app } = createTestApp({ verificationLimit: 2 });

  await withServer(app, async baseUrl => {
    const responses = [];
    for (let index = 0; index < 3; index += 1) {
      responses.push(await postJson(baseUrl, "/api/auth/verify-email", {
        token: "A".repeat(43),
      }));
    }
    assert.equal(responses[0].status, 400);
    assert.equal(responses[1].status, 400);
    assert.equal(responses[2].status, 429);
    assert.equal((await responses[2].json()).error.code, "TOO_MANY_REQUESTS");
  });
});
