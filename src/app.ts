import cors from "cors";
import express from "express";
import helmet from "helmet";
import rateLimit from "express-rate-limit";
import type { PrismaClient } from "@prisma/client";
import { ApiError, errorHandler } from "./middleware/errorHandler";
import { AuthRouteOptions, createAuthRouter } from "./routes/authRoutes";

type DatabaseHealthClient = Pick<PrismaClient, "$queryRaw">;

export function createApp(
  database: DatabaseHealthClient,
  allowedOrigins: string[],
  authOptions: AuthRouteOptions = {},
): express.Express {
  const app = express();

  app.use(helmet());
  app.use(cors({
    origin: (origin, callback) => {
      if (!origin || allowedOrigins.includes(origin)) {
        callback(null, true);
        return;
      }

      callback(new ApiError(403, "ORIGIN_NOT_ALLOWED", "Origin is not allowed."));
    },
    credentials: true,
  }));
  app.use(express.json({ limit: "1mb" }));
  app.use(rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 200,
    standardHeaders: "draft-7",
    legacyHeaders: false,
  }));

  app.get("/api/health", (_req, res) => {
    res.status(200).json({
      success: true,
      service: "PsycheDecode API",
      status: "running",
      timestamp: new Date().toISOString(),
    });
  });

  app.get("/api/health/db", async (_req, res, next) => {
    try {
      await database.$queryRaw`SELECT 1`;
      res.status(200).json({
        success: true,
        status: "ready",
      });
    } catch {
      next(new ApiError(503, "SERVICE_UNAVAILABLE", "Service temporarily unavailable."));
    }
  });

  app.use("/api/auth", createAuthRouter(authOptions));

  app.use((_req, _res, next) => {
    next(new ApiError(404, "NOT_FOUND", "Route not found."));
  });
  app.use(errorHandler);

  return app;
}
