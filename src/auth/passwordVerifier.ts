import argon2 from "argon2";
import type { PasswordVerifier } from "./authentication";

const ARGON2ID_HASH_PATTERN =
  /^\$argon2id\$v=(?:16|19)\$m=\d+,t=\d+,p=\d+\$[A-Za-z0-9+/]+\$[A-Za-z0-9+/]+$/;

export class UnsupportedPasswordHashError extends Error {
  constructor() {
    super("Stored password hash is not a supported Argon2id hash.");
    this.name = "UnsupportedPasswordHashError";
  }
}

export class Argon2idPasswordVerifier implements PasswordVerifier {
  async verify(encodedHash: string, password: string): Promise<boolean> {
    if (!ARGON2ID_HASH_PATTERN.test(encodedHash)) {
      throw new UnsupportedPasswordHashError();
    }

    return argon2.verify(encodedHash, password);
  }
}
