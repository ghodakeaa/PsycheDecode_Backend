import { Resend } from "resend";

export interface VerificationEmail {
  to: string;
  verificationUrl: string;
}

export interface EmailDeliveryService {
  isConfigured(): boolean;
  sendVerificationEmail(email: VerificationEmail): Promise<void>;
}

export class UnconfiguredEmailDeliveryService implements EmailDeliveryService {
  isConfigured(): boolean {
    return false;
  }

  async sendVerificationEmail(_email: VerificationEmail): Promise<void> {
    throw new Error("Email delivery is not configured.");
  }
}

interface ResendEmailClient {
  emails: Pick<Resend["emails"], "send">;
}

export class ResendEmailDeliveryService implements EmailDeliveryService {
  private readonly client: ResendEmailClient;

  constructor(
    apiKey: string,
    private readonly from: string,
    client?: ResendEmailClient,
  ) {
    if (!apiKey.trim() || !from.trim()) {
      throw new Error("Resend email configuration is incomplete.");
    }

    this.client = client ?? new Resend(apiKey);
  }

  isConfigured(): boolean {
    return true;
  }

  async sendVerificationEmail(email: VerificationEmail): Promise<void> {
    let response: Awaited<ReturnType<ResendEmailClient["emails"]["send"]>>;
    try {
      response = await this.client.emails.send({
        from: this.from,
        to: [email.to],
        subject: "Verify your PsycheDecode account",
        text: [
          "Please verify your email address to activate your PsycheDecode account.",
          "",
          `Verify your email address: ${email.verificationUrl}`,
          "",
          "This link expires in 24 hours. If you did not request this, you can ignore this email.",
        ].join("\n"),
        html: [
          "<p>Please verify your email address to activate your PsycheDecode account.</p>",
          `<p><a href="${escapeHtml(email.verificationUrl)}">Verify your email address</a></p>`,
          "<p>This link expires in 24 hours. If you did not request this, you can ignore this email.</p>",
        ].join(""),
      });
    } catch {
      throw new Error("Resend email delivery failed.");
    }

    if (response.error) {
      throw new Error("Resend email delivery failed.");
    }
  }
}

export interface EmailDeliveryConfiguration {
  resendApiKey?: string;
  emailFrom?: string;
}

export function createEmailDeliveryService(
  config: EmailDeliveryConfiguration,
): EmailDeliveryService {
  if (!config.resendApiKey || !config.emailFrom) {
    return new UnconfiguredEmailDeliveryService();
  }

  return new ResendEmailDeliveryService(config.resendApiKey, config.emailFrom);
}

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (character) => {
    switch (character) {
      case "&": return "&amp;";
      case "<": return "&lt;";
      case ">": return "&gt;";
      case "\"": return "&quot;";
      case "'": return "&#39;";
      default: return character;
    }
  });
}
