import type { PrismaClient } from "@prisma/client";
import type {
  AuthenticationAccount,
  AuthenticationRepository,
} from "./authentication";
import { normalizeEmailIdentifier } from "./authentication";

type AuthenticationDatabase = Pick<PrismaClient, "user">;

export class PrismaAuthenticationRepository implements AuthenticationRepository {
  constructor(private readonly prisma: AuthenticationDatabase) {}

  findByEmail(email: string): Promise<AuthenticationAccount | null> {
    return this.prisma.user.findUnique({
      where: { email: normalizeEmailIdentifier(email) },
      select: {
        id: true,
        fullName: true,
        email: true,
        passwordHash: true,
        role: true,
        status: true,
        emailVerifiedAt: true,
      },
    });
  }
}
