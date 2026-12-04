import { ErrorRequestHandler } from "express";

const publicErrors: Record<string, { status: number; message: string }> = {
  ORIGIN_NOT_ALLOWED: {
    status: 403,
    message: "Origin is not allowed.",
  },
  INVALID_JSON: {
    status: 400,
    message: "Request body must be valid JSON.",
  },
  INVALID_REQUEST: {
    status: 400,
    message: "Request is invalid.",
  },
  INVALID_VERIFICATION_TOKEN: {
    status: 400,
    message: "Verification token is invalid or expired.",
  },
  NOT_FOUND: {
    status: 404,
    message: "Route not found.",
  },
  TOO_MANY_REQUESTS: {
    status: 429,
    message: "Too many requests. Please try again later.",
  },
  SERVICE_UNAVAILABLE: {
    status: 503,
    message: "Service temporarily unavailable.",
  },
  EMAIL_DELIVERY_UNAVAILABLE: {
    status: 503,
    message: "Email delivery is temporarily unavailable.",
  },
};

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

function sendPublicError(
  res: Parameters<ErrorRequestHandler>[2],
  status: number,
  code: string,
  message: string,
): void {
  res.status(status).json({
    success: false,
    error: { code, message },
  });
}

function isMalformedJsonError(error: unknown): boolean {
  if (!(error instanceof SyntaxError)) {
    return false;
  }

  const parserError = error as SyntaxError & { status?: number; type?: string };
  return parserError.status === 400 && parserError.type === "entity.parse.failed";
}

export const errorHandler: ErrorRequestHandler = (error: unknown, _req, res, next) => {
  if (res.headersSent) {
    next(error);
    return;
  }

  if (isMalformedJsonError(error)) {
    sendPublicError(
      res,
      publicErrors.INVALID_JSON.status,
      "INVALID_JSON",
      publicErrors.INVALID_JSON.message,
    );
    return;
  }

  if (error instanceof ApiError) {
    const publicError = publicErrors[error.code];
    if (publicError && error.status === publicError.status) {
      if (publicError.status >= 500) {
        console.error(`API request failed: ${error.code}`);
      }

      sendPublicError(res, publicError.status, error.code, publicError.message);
      return;
    }

    console.error("Unhandled API application error");
    sendPublicError(
      res,
      500,
      "INTERNAL_SERVER_ERROR",
      "An unexpected error occurred.",
    );
    return;
  }

  console.error("Unhandled API request error");
  sendPublicError(
    res,
    500,
    "INTERNAL_SERVER_ERROR",
    "An unexpected error occurred.",
  );
};
