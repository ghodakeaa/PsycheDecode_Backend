const assert = require("node:assert/strict");
const { test } = require("node:test");
const {
  createEmailDeliveryService,
  ResendEmailDeliveryService,
  UnconfiguredEmailDeliveryService,
} = require("../dist/auth/emailDelivery.js");

const apiKey = "re_mock_secret_key";
const from = "PsycheDecode <no-reply@psychedecode.com>";
const email = {
  to: "client@example.com",
  verificationUrl: "https://psychedecode.example/verify-email#token=opaque-token",
};

function mockResend(send) {
  return { emails: { send } };
}

test("Resend adapter sends the verification message through the injected client", async () => {
  let sentMessage;
  const service = new ResendEmailDeliveryService(
    apiKey,
    from,
    mockResend(async (message) => {
      sentMessage = message;
      return { data: { id: "email-id" }, error: null, headers: null };
    }),
  );

  assert.equal(service.isConfigured(), true);
  await service.sendVerificationEmail(email);

  assert.equal(sentMessage.from, from);
  assert.deepEqual(sentMessage.to, [email.to]);
  assert.equal(sentMessage.subject, "Verify your PsycheDecode account");
  assert.match(sentMessage.text, /https:\/\/psychedecode\.example\/verify-email#token=opaque-token/);
  assert.match(sentMessage.html, /href="https:\/\/psychedecode\.example\/verify-email#token=opaque-token"/);
  assert.match(sentMessage.text, /expires in 24 hours/);
});

test("Resend API errors are replaced with a sanitized delivery error", async () => {
  const service = new ResendEmailDeliveryService(
    apiKey,
    from,
    mockResend(async () => ({
      data: null,
      error: {
        message: `provider rejected ${apiKey}`,
        name: "invalid_api_key",
        statusCode: 401,
      },
      headers: null,
    })),
  );

  await assert.rejects(
    service.sendVerificationEmail(email),
    (error) => {
      assert.equal(error.message, "Resend email delivery failed.");
      assert.equal(error.message.includes(apiKey), false);
      assert.equal(error.message.includes("provider rejected"), false);
      return true;
    },
  );
});

test("Resend transport exceptions are replaced with a sanitized delivery error", async () => {
  const service = new ResendEmailDeliveryService(
    apiKey,
    from,
    mockResend(async () => {
      throw new Error(`request failed using ${apiKey}`);
    }),
  );

  await assert.rejects(
    service.sendVerificationEmail(email),
    (error) => {
      assert.equal(error.message, "Resend email delivery failed.");
      assert.equal(error.message.includes(apiKey), false);
      return true;
    },
  );
});

test("missing Resend configuration keeps the provider unconfigured", async () => {
  const service = createEmailDeliveryService({});

  assert.ok(service instanceof UnconfiguredEmailDeliveryService);
  assert.equal(service.isConfigured(), false);
  await assert.rejects(
    service.sendVerificationEmail(email),
    { message: "Email delivery is not configured." },
  );
});

test("complete Resend configuration selects the Resend adapter", () => {
  const service = createEmailDeliveryService({
    resendApiKey: apiKey,
    emailFrom: from,
  });

  assert.ok(service instanceof ResendEmailDeliveryService);
  assert.equal(service.isConfigured(), true);
});
