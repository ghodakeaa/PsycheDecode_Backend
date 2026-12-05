import type { AccountStatus, UserRole } from "@prisma/client";

export interface AuthenticationAccount {
  id: string;
  fullName: string;
  email: string;
  passwordHash: string;
  role: UserRole;
  status: AccountStatus;
  emailVerifiedAt: Date | null;
}

export interface AuthenticationRepository {
  findByEmail(email: string): Promise<AuthenticationAccount | null>;
}

export interface PasswordVerifier {
  verify(encodedHash: string, password: string): Promise<boolean>;
}

export type CredentialVerificationResult =
  | { credentialsValid: false }
  | { credentialsValid: true; account: AuthenticationAccount };

export interface AuthenticationService {
  verifyCredentials(email: string, password: string): Promise<CredentialVerificationResult>;
}

export function normalizeEmailIdentifier(email: string): string {
  return email.trim().toLowerCase();
}
