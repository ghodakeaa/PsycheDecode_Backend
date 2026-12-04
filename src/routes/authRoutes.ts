import { Router } from "express";
import rateLimit from "express-rate-limit";
import { z } from "zod";
import { ApiError } from "../middleware/errorHandler";
import { ClientRegistrationService } from "../auth/clientRegistration";

const registrationSchema = z.object({
  fullName: z.string().trim().min(1).max(150),
  email: z.string().trim().email().max(191).transform((email) => email.toLowerCase()),
  password: z.string()
    .refine((password) => [...password].length >= 12, "Password must be at least 12 characters.")
    .refine((password) => Buffer.byteLength(password, "utf8") <= 1024, "Password is too long."),
}).strict();

const verificationSchema = z.object({
  token: z.string().regex(/^[A-Za-z0-9_-]{43}$/),
}).strict();

export interface AuthRouteOptions {
  registrationService?: ClientRegistrationService;
  registrationLimit?: number;
  verificationLimit?: number;
  rateLimitWindowMs?: number;
}

function endpointRateLimit(limit: number, windowMs: number) {
  return rateLimit({
    windowMs,
    limit,
    standardHeaders: "draft-7",
    legacyHeaders: false,
    handler: (_request, _response, next) => {
      next(new ApiError(
        429,
        "TOO_MANY_REQUESTS",
        "Too many requests. Please try again later.",
      ));
    },
  });
}

export function createAuthRouter(options: AuthRouteOptions = {}): Router {
  const router = Router();
  const windowMs = options.rateLimitWindowMs ?? 15 * 60 * 1000;

  router.post(
    "/register",
    endpointRateLimit(options.registrationLimit ?? 10, windowMs),
    async (request, response) => {
      if (!options.registrationService) {
        throw new ApiError(
          503,
          "EMAIL_DELIVERY_UNAVAILABLE",
          "Email delivery is temporarily unavailable.",
        );
      }

      const parsed = registrationSchema.safeParse(request.body);
      if (!parsed.success) {
        throw new ApiError(400, "INVALID_REQUEST", "Request is invalid.");
      }

      await options.registrationService.register(parsed.data);
      response.status(202).json({
        success: true,
        data: {
          message: "If registration is eligible, verification instructions will be sent.",
        },
      });
    },
  );

  router.post(
    "/verify-email",
    endpointRateLimit(options.verificationLimit ?? 20, windowMs),
    async (request, response) => {
      if (!options.registrationService) {
        throw new ApiError(
          503,
          "EMAIL_DELIVERY_UNAVAILABLE",
          "Email verification is temporarily unavailable.",
        );
      }

      const parsed = verificationSchema.safeParse(request.body);
      if (!parsed.success) {
        throw new ApiError(400, "INVALID_REQUEST", "Request is invalid.");
      }

      await options.registrationService.verifyEmail(parsed.data.token);
      response.status(200).json({
        success: true,
        data: { verified: true },
      });
    },
  );

  return router;
}
