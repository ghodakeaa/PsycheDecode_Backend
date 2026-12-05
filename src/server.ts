import type { Server } from "node:http";
import type { PrismaClient } from "@prisma/client";
import prisma from "./config/database";
import { parseAppConfig } from "./config/env";
import type { AppConfig } from "./config/env";
import { createApp } from "./app";
import {
  ClientRegistrationService,
  PrismaClientRegistrationRepository,
} from "./auth/clientRegistration";
import { createEmailDeliveryService } from "./auth/emailDelivery";

type ServerDatabase = PrismaClient;

export function startServer(
  config: AppConfig = parseAppConfig(),
  database: ServerDatabase = prisma,
  host = "0.0.0.0",
): { server: Server; shutdown: () => Promise<void> } {
  const registrationService = new ClientRegistrationService(
    new PrismaClientRegistrationRepository(database),
    createEmailDeliveryService(config),
    config.emailVerificationUrl,
  );
  const app = createApp(database, config.allowedOrigins, { registrationService });
  const server = app.listen(config.port, host, () => {
    const address = server.address();
    const port = address && typeof address === "object" ? address.port : config.port;
    console.log(`PsycheDecode API running on port ${port}`);
  });

  let shuttingDown = false;
  const shutdown = async (): Promise<void> => {
    if (shuttingDown) {
      return;
    }

    shuttingDown = true;
    process.off("SIGTERM", handleSignal);
    process.off("SIGINT", handleSignal);
    console.log("Shutting down API...");

    const closeError = await new Promise<Error | undefined>((resolve) => {
      server.close((error) => resolve(error));
    });

    if (closeError) {
      console.error("HTTP server shutdown failed");
      process.exitCode = 1;
    }

    try {
      await database.$disconnect();
      console.log("API shutdown complete");
    } catch {
      console.error("Database client shutdown failed");
      process.exitCode = 1;
    }
  };

  const handleSignal = () => {
    void shutdown();
  };
  process.on("SIGTERM", handleSignal);
  process.on("SIGINT", handleSignal);

  return { server, shutdown };
}

if (require.main === module) {
  require("dotenv/config");
  startServer();
}
