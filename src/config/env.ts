export interface AppConfig {
  port: number;
  allowedOrigins: string[];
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

  return { port, allowedOrigins };
}
