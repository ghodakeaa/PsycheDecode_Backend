import { createHmac } from "node:crypto";
import { normalizeEmailIdentifier } from "./authentication";

declare const rateLimitKeyBrand: unique symbol;

export type RateLimitKey = string & {
  readonly [rateLimitKeyBrand]: true;
};

export type RateLimitScope = "account" | "client-ip";

export interface RateLimitBudget {
  maxAttempts: number;
  windowMs: number;
}

export interface RateLimitDecision {
  allowed: boolean;
  retryAfterMs?: number;
}

export interface RateLimitStore {
  consume(key: RateLimitKey, budget: RateLimitBudget): Promise<RateLimitDecision>;
}

export class HmacRateLimitKeyFactory {
  private readonly secret: Buffer;

  constructor(secret: Uint8Array) {
    if (secret.byteLength < 32) {
      throw new RangeError("Rate-limit HMAC key must be at least 32 bytes.");
    }
    this.secret = Buffer.from(secret);
  }

  create(scope: RateLimitScope, identifier: string): RateLimitKey {
    const scopedIdentifier = scope === "account"
      ? normalizeEmailIdentifier(identifier)
      : identifier;

    if (!scopedIdentifier) {
      throw new Error("Rate-limit identifier must not be empty.");
    }

    return createHmac("sha256", this.secret)
      .update(scope)
      .update("\0")
      .update(scopedIdentifier)
      .digest("hex") as RateLimitKey;
  }
}
