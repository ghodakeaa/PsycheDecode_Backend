const assert = require("node:assert/strict");
const { test } = require("node:test");
const { parseAppConfig } = require("../dist/config/env.js");

const validEnvironment = {
  DATABASE_URL: "mysql://synthetic:synthetic@127.0.0.1:1/isolated_test",
};

test("configuration applies the documented port and parses allowed origins", () => {
  assert.deepEqual(parseAppConfig({
    ...validEnvironment,
    FRONTEND_URL: "http://localhost:3000,https://psychedecode.example",
  }), {
    port: 8000,
    allowedOrigins: ["http://localhost:3000", "https://psychedecode.example"],
  });
});

test("production accepts HTTPS browser origins", () => {
  assert.deepEqual(parseAppConfig({
    ...validEnvironment,
    NODE_ENV: "production",
    FRONTEND_URL: "https://psychedecode.example",
  }).allowedOrigins, ["https://psychedecode.example"]);
});

test("production rejects HTTP browser origins", () => {
  assert.throws(
    () => parseAppConfig({
      ...validEnvironment,
      NODE_ENV: "production",
      FRONTEND_URL: "http://psychedecode.example",
    }),
    { message: "FRONTEND_URL must use HTTPS in production." },
  );
});

test("development accepts localhost HTTP origins", () => {
  assert.deepEqual(parseAppConfig({
    ...validEnvironment,
    NODE_ENV: "development",
    FRONTEND_URL: "http://localhost:3000",
  }).allowedOrigins, ["http://localhost:3000"]);
});

test("configuration rejects invalid origin formats", () => {
  assert.throws(
    () => parseAppConfig({
      ...validEnvironment,
      FRONTEND_URL: "https://psychedecode.example/path",
    }),
    { message: "FRONTEND_URL must contain valid HTTP or HTTPS origins." },
  );
});

test("configuration rejects missing database URL", () => {
  assert.throws(
    () => parseAppConfig({}),
    { message: "DATABASE_URL is required." },
  );
});

test("configuration rejects invalid ports without echoing environment values", () => {
  assert.throws(
    () => parseAppConfig({
      ...validEnvironment,
      PORT: "not-a-port",
    }),
    {
      message: "PORT must be an integer between 1 and 65535.",
    },
  );
});

test("configuration rejects invalid database URLs without echoing credentials", () => {
  const secretUrl = "mysql://private-user:private-password@invalid host/db";

  assert.throws(
    () => parseAppConfig({
      DATABASE_URL: secretUrl,
    }),
    (error) => {
      assert.equal(error.message, "DATABASE_URL must be a valid MySQL connection URL.");
      assert.equal(error.message.includes(secretUrl), false);
      return true;
    },
  );
});
