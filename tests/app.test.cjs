const assert = require("node:assert/strict");
const { once } = require("node:events");
const { test } = require("node:test");
const { createApp } = require("../dist/app.js");
const { ApiError, errorHandler } = require("../dist/middleware/errorHandler.js");

async function withServer(app, action) {
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();

  try {
    await action(`http://127.0.0.1:${address.port}`);
  } finally {
    await new Promise((resolve, reject) => {
      server.close((error) => error ? reject(error) : resolve());
    });
  }
}

test("health endpoint returns a successful service response", async () => {
  const app = createApp({ $queryRaw: async () => [] }, []);

  await withServer(app, async (baseUrl) => {
    const response = await fetch(`${baseUrl}/api/health`);
    const body = await response.json();

    assert.equal(response.status, 200);
    assert.equal(body.success, true);
    assert.equal(body.service, "PsycheDecode API");
    assert.equal(body.status, "running");
    assert.equal(Number.isNaN(Date.parse(body.timestamp)), false);
  });
});

test("database health success returns generic readiness without database details", async () => {
  const app = createApp({ $queryRaw: async () => [] }, []);

  await withServer(app, async (baseUrl) => {
    const response = await fetch(`${baseUrl}/api/health/db`);
    const body = await response.json();

    assert.equal(response.status, 200);
    assert.deepEqual(body, { success: true, status: "ready" });
    assert.equal(JSON.stringify(body).includes("database"), false);
  });
});

test("database health failure returns a generic sanitized 503 response", async () => {
  const secretSentinel = "do-not-log-this-database-secret";
  const app = createApp({
    $queryRaw: async () => {
      throw new Error(secretSentinel);
    },
  }, []);
  const logged = [];
  const originalError = console.error;
  console.error = (...values) => logged.push(values.join(" "));

  try {
    await withServer(app, async (baseUrl) => {
      const response = await fetch(`${baseUrl}/api/health/db`);
      const body = await response.json();

      assert.equal(response.status, 503);
      assert.deepEqual(body, {
        success: false,
        error: {
          code: "SERVICE_UNAVAILABLE",
          message: "Service temporarily unavailable.",
        },
      });
      assert.equal(JSON.stringify(body).includes(secretSentinel), false);
    });
  } finally {
    console.error = originalError;
  }

  assert.equal(logged.some((entry) => entry.includes(secretSentinel)), false);
});

test("malformed JSON returns a fixed 400 response without echoing the request", async () => {
  const app = createApp({ $queryRaw: async () => [] }, []);
  const secretSentinel = "token=synthetic-secret";

  await withServer(app, async (baseUrl) => {
    const response = await fetch(`${baseUrl}/api/health`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: `{"broken":"${secretSentinel}"`,
    });
    const body = await response.json();

    assert.equal(response.status, 400);
    assert.deepEqual(body, {
      success: false,
      error: {
        code: "INVALID_JSON",
        message: "Request body must be valid JSON.",
      },
    });
    assert.equal(JSON.stringify(body).includes(secretSentinel), false);
  });
});

test("unknown routes return a fixed not-found response", async () => {
  const app = createApp({ $queryRaw: async () => [] }, []);

  await withServer(app, async (baseUrl) => {
    const response = await fetch(`${baseUrl}/unknown`);
    const body = await response.json();

    assert.equal(response.status, 404);
    assert.deepEqual(body, {
      success: false,
      error: {
        code: "NOT_FOUND",
        message: "Route not found.",
      },
    });
  });
});

test("central error handling returns a safe response for a rejected origin", async () => {
  const app = createApp({ $queryRaw: async () => [] }, ["https://allowed.example"]);

  await withServer(app, async (baseUrl) => {
    const response = await fetch(`${baseUrl}/api/health`, {
      headers: { Origin: "https://blocked.example" },
    });
    const body = await response.json();

    assert.equal(response.status, 403);
    assert.deepEqual(body, {
      success: false,
      error: {
        code: "ORIGIN_NOT_ALLOWED",
        message: "Origin is not allowed.",
      },
    });
  });
});

function invokeErrorHandler(error) {
  const result = {};
  const response = {
    headersSent: false,
    status(status) {
      result.status = status;
      return this;
    },
    json(body) {
      result.body = body;
      return this;
    },
  };

  errorHandler(error, {}, response, (nextError) => {
    result.nextError = nextError;
  });
  return result;
}

test("known application errors never return arbitrary error messages", () => {
  const secretSentinel = "token=synthetic-secret";
  const result = invokeErrorHandler(
    new ApiError(403, "ORIGIN_NOT_ALLOWED", secretSentinel),
  );

  assert.equal(result.status, 403);
  assert.deepEqual(result.body, {
    success: false,
    error: {
      code: "ORIGIN_NOT_ALLOWED",
      message: "Origin is not allowed.",
    },
  });
  assert.equal(JSON.stringify(result.body).includes(secretSentinel), false);
});

test("unexpected errors return generic responses and do not log exception contents", () => {
  const secretSentinel = "password=synthetic-secret";
  const logged = [];
  const originalError = console.error;
  console.error = (...values) => logged.push(values.join(" "));

  try {
    const result = invokeErrorHandler(new Error(secretSentinel));
    assert.equal(result.status, 500);
    assert.deepEqual(result.body, {
      success: false,
      error: {
        code: "INTERNAL_SERVER_ERROR",
        message: "An unexpected error occurred.",
      },
    });
  } finally {
    console.error = originalError;
  }

  assert.equal(JSON.stringify(logged).includes(secretSentinel), false);
});

test("normal start invokes the server only; migrations remain guarded and explicit", () => {
  const { scripts } = require("../package.json");

  assert.equal(scripts.start, "node dist/server.js");
  assert.match(scripts["prisma:deploy"], /validate-prisma-migration-target\.cjs/);
  assert.match(scripts["prisma:deploy"], /prisma migrate deploy/);
});

test("normal start remains migration-free", () => {
  const { scripts } = require("../package.json");

  assert.equal(scripts.start, "node dist/server.js");
  assert.notEqual(scripts.start.includes("migrate"), true);
});
