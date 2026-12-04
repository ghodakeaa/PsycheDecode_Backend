export interface AppConfig {
  port: number;
  allowedOrigins: string[];
  emailVerificationUrl?: string;
  resendApiKey?: string;
  emailFrom?: string;
}

export function parseAppConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const portValue = env.PORT ?? "8000";
  if (!/^\d+$/.test(portValue)) {
    throw new Error("PORT must be an integer between 1 and 65535.");
  }

  const port = Number(portValue);
  if (!Number.isSafeInteger(port) || port < 1 || port > 65535) {
    throw new Error("PORT must be an integer between 1 and 65535.");
  }

  const databaseUrl = env.DATABASE_URL;
  if (!databaseUrl) {
    throw new Error("DATABASE_URL is required.");
  }

  let parsedDatabaseUrl: URL;
  try {
    parsedDatabaseUrl = new URL(databaseUrl);
  } catch {
    throw new Error("DATABASE_URL must be a valid MySQL connection URL.");
  }

  if (
    parsedDatabaseUrl.protocol !== "mysql:"
    || !parsedDatabaseUrl.hostname
    || parsedDatabaseUrl.pathname.length < 2
  ) {
    throw new Error("DATABASE_URL must be a valid MySQL connection URL.");
  }

  const allowedOrigins = (env.FRONTEND_URL ?? "")
    .split(",")
    .map((origin) => origin.trim())
    .filter(Boolean);

  for (const origin of allowedOrigins) {
    let parsedOrigin: URL;
    try {
      parsedOrigin = new URL(origin);
    } catch {
      throw new Error("FRONTEND_URL must contain valid HTTP or HTTPS origins.");
    }

    if (
      (parsedOrigin.protocol !== "http:" && parsedOrigin.protocol !== "https:")
      || parsedOrigin.origin !== origin
    ) {
      throw new Error("FRONTEND_URL must contain valid HTTP or HTTPS origins.");
    }

    if (env.NODE_ENV === "production" && parsedOrigin.protocol !== "https:") {
      throw new Error("FRONTEND_URL must use HTTPS in production.");
    }
  }

  const emailVerificationUrl = env.EMAIL_VERIFICATION_URL?.trim();
  if (emailVerificationUrl) {
    let parsedVerificationUrl: URL;
    try {
      parsedVerificationUrl = new URL(emailVerificationUrl);
    } catch {
      throw new Error("EMAIL_VERIFICATION_URL must be a valid frontend URL.");
    }

    if (
      (parsedVerificationUrl.protocol !== "http:" && parsedVerificationUrl.protocol !== "https:")
      || parsedVerificationUrl.username
      || parsedVerificationUrl.password
      || parsedVerificationUrl.search
      || parsedVerificationUrl.hash
      || !allowedOrigins.includes(parsedVerificationUrl.origin)
    ) {
      throw new Error("EMAIL_VERIFICATION_URL must be an allowlisted frontend URL without query or fragment.");
    }

    if (env.NODE_ENV === "production" && parsedVerificationUrl.protocol !== "https:") {
      throw new Error("EMAIL_VERIFICATION_URL must use HTTPS in production.");
    }
  }

  const resendApiKey = env.RESEND_API_KEY?.trim();
  const emailFrom = env.EMAIL_FROM?.trim();
  const hasResendApiKey = Boolean(resendApiKey);
  const hasEmailFrom = Boolean(emailFrom);

  if (hasResendApiKey !== hasEmailFrom) {
    throw new Error("RESEND_API_KEY and EMAIL_FROM must both be configured.");
  }
  if (hasEmailFrom) {
    if (emailFrom !== "PsycheDecode <no-reply@psychedecode.com>") {
      throw new Error("EMAIL_FROM must match the verified PsycheDecode sender.");
    }
    if (env.NODE_ENV !== "development" && env.NODE_ENV !== "production") {
      throw new Error("Resend email delivery is not supported in this environment.");
    }
    if (!emailVerificationUrl) {
      throw new Error("EMAIL_VERIFICATION_URL is required when Resend is configured.");
    }
  }

  return {
    port,
    allowedOrigins,
    ...(emailVerificationUrl ? { emailVerificationUrl } : {}),
    ...(hasResendApiKey && resendApiKey && emailFrom ? { resendApiKey, emailFrom } : {}),
  };
}
