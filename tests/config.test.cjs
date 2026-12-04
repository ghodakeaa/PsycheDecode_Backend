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

test("configuration accepts a verification URL on an allowed frontend origin", () => {
  assert.deepEqual(parseAppConfig({
    ...validEnvironment,
    FRONTEND_URL: "https://psychedecode.example",
    EMAIL_VERIFICATION_URL: "https://psychedecode.example/verify-email",
  }), {
    port: 8000,
    allowedOrigins: ["https://psychedecode.example"],
    emailVerificationUrl: "https://psychedecode.example/verify-email",
  });
});

test("production rejects non-HTTPS or non-allowlisted verification URLs", () => {
  for (const EMAIL_VERIFICATION_URL of [
    "http://psychedecode.example/verify-email",
    "https://unapproved.example/verify-email",
    "https://psychedecode.example/verify-email?next=https://attacker.example",
  ]) {
    assert.throws(
      () => parseAppConfig({
        ...validEnvironment,
        NODE_ENV: "production",
        FRONTEND_URL: "https://psychedecode.example",
        RESEND_API_KEY: "re_development_test_key",
        EMAIL_FROM: "PsycheDecode <no-reply@psychedecode.com>",
        EMAIL_VERIFICATION_URL,
      }),
    );
  }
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

test("development accepts the complete Resend configuration", () => {
  assert.deepEqual(parseAppConfig({
    ...validEnvironment,
    NODE_ENV: "development",
    FRONTEND_URL: "http://localhost:3000",
    EMAIL_VERIFICATION_URL: "http://localhost:3000/verify-email",
    RESEND_API_KEY: "re_development_test_key",
    EMAIL_FROM: "PsycheDecode <no-reply@psychedecode.com>",
  }), {
    port: 8000,
    allowedOrigins: ["http://localhost:3000"],
    emailVerificationUrl: "http://localhost:3000/verify-email",
    resendApiKey: "re_development_test_key",
    emailFrom: "PsycheDecode <no-reply@psychedecode.com>",
  });
});

test("production accepts the complete Resend configuration", () => {
  assert.deepEqual(parseAppConfig({
    ...validEnvironment,
    NODE_ENV: "production",
    FRONTEND_URL: "https://psychedecode.com",
    EMAIL_VERIFICATION_URL: "https://psychedecode.com/verify-email",
    RESEND_API_KEY: "re_production_test_key",
    EMAIL_FROM: "PsycheDecode <no-reply@psychedecode.com>",
  }), {
    port: 8000,
    allowedOrigins: ["https://psychedecode.com"],
    emailVerificationUrl: "https://psychedecode.com/verify-email",
    resendApiKey: "re_production_test_key",
    emailFrom: "PsycheDecode <no-reply@psychedecode.com>",
  });
});

test("development and production reject incomplete Resend configuration without echoing keys", () => {
  const secretKey = "re_do_not_echo_this_key";

  for (const NODE_ENV of ["development", "production"]) {
    for (const partialConfiguration of [
      { RESEND_API_KEY: secretKey },
      { EMAIL_FROM: "PsycheDecode <no-reply@psychedecode.com>" },
    ]) {
      assert.throws(
        () => parseAppConfig({
          ...validEnvironment,
          NODE_ENV,
          FRONTEND_URL: NODE_ENV === "production"
            ? "https://psychedecode.com"
            : "http://localhost:3000",
          EMAIL_VERIFICATION_URL: NODE_ENV === "production"
            ? "https://psychedecode.com/verify-email"
            : "http://localhost:3000/verify-email",
          ...partialConfiguration,
        }),
        (error) => {
          assert.equal(error.message, "RESEND_API_KEY and EMAIL_FROM must both be configured.");
          assert.equal(error.message.includes(secretKey), false);
          return true;
        },
      );
    }
  }
});

test("development and production reject an incorrect Resend sender", () => {
  for (const NODE_ENV of ["development", "production"]) {
    assert.throws(
      () => parseAppConfig({
        ...validEnvironment,
        NODE_ENV,
        FRONTEND_URL: NODE_ENV === "production"
          ? "https://psychedecode.com"
          : "http://localhost:3000",
        EMAIL_VERIFICATION_URL: NODE_ENV === "production"
          ? "https://psychedecode.com/verify-email"
          : "http://localhost:3000/verify-email",
        RESEND_API_KEY: "re_do_not_echo_this_key",
        EMAIL_FROM: "PsycheDecode <no-reply@wrong.example>",
      }),
      (error) => {
        assert.equal(error.message, "EMAIL_FROM must match the verified PsycheDecode sender.");
        assert.equal(error.message.includes("re_do_not_echo_this_key"), false);
        return true;
      },
    );
  }
});

test("Resend configuration requires a verification URL", () => {
  assert.throws(
    () => parseAppConfig({
      ...validEnvironment,
      NODE_ENV: "production",
      FRONTEND_URL: "https://psychedecode.com",
      RESEND_API_KEY: "re_test_key",
      EMAIL_FROM: "PsycheDecode <no-reply@psychedecode.com>",
    }),
    { message: "EMAIL_VERIFICATION_URL is required when Resend is configured." },
  );
});

test("unsupported environments reject Resend configuration without echoing keys", () => {
  const secretKey = "re_do_not_echo_this_key";

  for (const NODE_ENV of ["test", "staging", undefined]) {
    assert.throws(
      () => parseAppConfig({
        ...validEnvironment,
        ...(NODE_ENV ? { NODE_ENV } : {}),
        RESEND_API_KEY: secretKey,
        EMAIL_FROM: "PsycheDecode <no-reply@psychedecode.com>",
        EMAIL_VERIFICATION_URL: "https://psychedecode.com/verify-email",
        FRONTEND_URL: "https://psychedecode.com",
      }),
      (error) => {
        assert.equal(
          error.message,
          "Resend email delivery is not supported in this environment.",
        );
        assert.equal(error.message.includes(secretKey), false);
        return true;
      },
    );
  }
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
