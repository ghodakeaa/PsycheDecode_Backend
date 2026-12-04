import { createHash, randomBytes } from "node:crypto";
import argon2 from "argon2";
import {
  AccountStatus,
  Prisma,
  PrismaClient,
  UserRole,
} from "@prisma/client";
import { ApiError } from "../middleware/errorHandler";
import { EmailDeliveryService } from "./emailDelivery";

const VERIFICATION_TOKEN_TTL_MS = 24 * 60 * 60 * 1000;
const ARGON2_OPTIONS = {
  type: argon2.argon2id,
  memoryCost: 65536,
  timeCost: 3,
  parallelism: 1,
} as const;

export interface ClientRegistrationInput {
  fullName: string;
  email: string;
  password: string;
}

interface PendingClientRegistration {
  id: string;
}

export interface ClientRegistrationRepository {
  createPendingClientRegistration(input: {
    fullName: string;
    email: string;
    passwordHash: string;
    tokenHash: string;
    expiresAt: Date;
  }): Promise<PendingClientRegistration | null>;
  discardPendingClientRegistration(input: {
    userId: string;
    tokenHash: string;
  }): Promise<void>;
  verifyEmailToken(tokenHash: string, now: Date): Promise<boolean>;
}

class VerificationStateConflict extends Error {}

export class PrismaClientRegistrationRepository implements ClientRegistrationRepository {
  constructor(private readonly prisma: PrismaClient) {}

  async createPendingClientRegistration(input: {
    fullName: string;
    email: string;
    passwordHash: string;
    tokenHash: string;
    expiresAt: Date;
  }): Promise<PendingClientRegistration | null> {
    try {
      return await this.prisma.$transaction(async (transaction) => {
        const existingUser = await transaction.user.findUnique({
          where: { email: input.email },
          select: { id: true },
        });
        if (existingUser) return null;

        return transaction.user.create({
          data: {
            fullName: input.fullName,
            email: input.email,
            passwordHash: input.passwordHash,
            role: UserRole.CLIENT,
            status: AccountStatus.INACTIVE,
            emailVerificationToken: {
              create: {
                tokenHash: input.tokenHash,
                expiresAt: input.expiresAt,
              },
            },
          },
          select: { id: true },
        });
      });
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError
        && error.code === "P2002"
        && this.isEmailConstraint(error.meta?.target)
      ) {
        return null;
      }
      throw error;
    }
  }

  async discardPendingClientRegistration(input: {
    userId: string;
    tokenHash: string;
  }): Promise<void> {
    await this.prisma.$transaction(async (transaction) => {
      await transaction.emailVerificationToken.deleteMany({
        where: {
          userId: input.userId,
          tokenHash: input.tokenHash,
          consumedAt: null,
        },
      });
      await transaction.user.deleteMany({
        where: {
          id: input.userId,
          role: UserRole.CLIENT,
          status: AccountStatus.INACTIVE,
          emailVerifiedAt: null,
        },
      });
    });
  }

  async verifyEmailToken(tokenHash: string, now: Date): Promise<boolean> {
    try {
      return await this.prisma.$transaction(async (transaction) => {
        const storedToken = await transaction.emailVerificationToken.findUnique({
          where: { tokenHash },
          select: {
            id: true,
            userId: true,
            expiresAt: true,
            consumedAt: true,
            user: {
              select: {
                emailVerifiedAt: true,
                role: true,
                status: true,
              },
            },
          },
        });

        if (
          !storedToken
          || storedToken.consumedAt
          || storedToken.expiresAt <= now
          || storedToken.user.emailVerifiedAt
          || storedToken.user.role !== UserRole.CLIENT
          || storedToken.user.status !== AccountStatus.INACTIVE
        ) {
          return false;
        }

        const consumed = await transaction.emailVerificationToken.updateMany({
          where: {
            id: storedToken.id,
            tokenHash,
            consumedAt: null,
            expiresAt: { gt: now },
          },
          data: { consumedAt: now },
        });
        if (consumed.count !== 1) return false;

        const activated = await transaction.user.updateMany({
          where: {
            id: storedToken.userId,
            emailVerifiedAt: null,
            role: UserRole.CLIENT,
            status: AccountStatus.INACTIVE,
          },
          data: {
            emailVerifiedAt: now,
            status: AccountStatus.ACTIVE,
          },
        });
        if (activated.count !== 1) throw new VerificationStateConflict();

        return true;
      });
    } catch (error) {
      if (error instanceof VerificationStateConflict) return false;
      throw error;
    }
  }

  private isEmailConstraint(target: unknown): boolean {
    if (Array.isArray(target)) {
      return target.some((field) => field === "email");
    }
    return typeof target === "string" && target.includes("email");
  }
}

export class ClientRegistrationService {
  constructor(
    private readonly repository: ClientRegistrationRepository,
    private readonly emailDelivery: EmailDeliveryService,
    private readonly verificationUrlBase: string | undefined,
    private readonly now: () => Date = () => new Date(),
  ) {}

  async register(input: ClientRegistrationInput): Promise<void> {
    if (!this.emailDelivery.isConfigured() || !this.verificationUrlBase) {
      throw new ApiError(
        503,
        "EMAIL_DELIVERY_UNAVAILABLE",
        "Email delivery is temporarily unavailable.",
      );
    }

    const passwordHash = await argon2.hash(input.password, ARGON2_OPTIONS);
    const token = randomBytes(32).toString("base64url");
    const tokenHash = this.hashToken(token);
    const createdAt = this.now();
    const registration = await this.repository.createPendingClientRegistration({
      fullName: input.fullName,
      email: input.email,
      passwordHash,
      tokenHash,
      expiresAt: new Date(createdAt.getTime() + VERIFICATION_TOKEN_TTL_MS),
    });

    if (!registration) return;

    const verificationUrl = new URL(this.verificationUrlBase);
    verificationUrl.hash = new URLSearchParams({ token }).toString();
    try {
      await this.emailDelivery.sendVerificationEmail({
        to: input.email,
        verificationUrl: verificationUrl.toString(),
      });
    } catch {
      try {
        await this.repository.discardPendingClientRegistration({
          userId: registration.id,
          tokenHash,
        });
      } catch {
        console.error("Could not clean up a pending registration after email delivery failed.");
      }
      throw new ApiError(
        503,
        "EMAIL_DELIVERY_UNAVAILABLE",
        "Email delivery is temporarily unavailable.",
      );
    }
  }

  async verifyEmail(token: string): Promise<void> {
    const verified = await this.repository.verifyEmailToken(
      this.hashToken(token),
      this.now(),
    );
    if (!verified) {
      throw new ApiError(
        400,
        "INVALID_VERIFICATION_TOKEN",
        "Verification token is invalid or expired.",
      );
    }
  }

  private hashToken(token: string): string {
    return createHash("sha256").update(token, "utf8").digest("hex");
  }
}
