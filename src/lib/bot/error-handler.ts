import type { BotError } from "grammy";

import { GrammyError, HttpError } from "grammy";

import type { BotContext } from ".";

interface ErrorContext {
  update?: Record<string, unknown>;
}

interface WrappedBotError {
  error: unknown;
  ctx?: ErrorContext;
}

export interface ErrorDiagnostic {
  event: string;
  error_type: string;
  category: string;
  message: string;
  update_id?: number;
  update_type?: string;
  telegram_error_code?: number;
}

function isWrappedBotError(error: unknown): error is WrappedBotError {
  return typeof error === "object" && error !== null && "error" in error;
}

function safeMessage(error: unknown): string {
  const message =
    error instanceof GrammyError
      ? error.description
      : error instanceof Error
        ? error.message
        : typeof error === "string"
          ? error
          : "Unknown non-Error exception";

  return message
        .replace(/\b\d{6,}:\w+(?:-\w+)*\b/g, "[redacted-token]")
    .replace(/\b(bot_token|secret)(\s*[:=]\s*)[^\s,;]+/gi, "$1$2[redacted]")
    .replace(/\btoken(\s*[:=]\s*)(?!\[redacted-token\])[^\s,;]+/gi, "token$1[redacted]")
    .replace(/https?:\/\/\S+/gi, "[redacted-url]")
    .replace(/\b-?\d{8,}\b/g, "[redacted-id]")
    .slice(0, 320);
}

function classifyError(error: unknown): string {
  const reason = safeMessage(error).toLowerCase();

  if (/already processing/.test(reason)) return "DuplicateUpdateInFlight";
  if (/database is busy|database is locked|sqlite_busy/.test(reason)) {
    return "D1Busy";
  }
  if (/foreign key constraint/.test(reason)) return "D1ForeignKey";
  if (/no such column|no such table/.test(reason)) return "D1SchemaMismatch";
  if (/retry after|too many requests/.test(reason)) return "TelegramRateLimit";
  if (/chat not found/.test(reason)) return "TelegramChatNotFound";
  if (/forbidden|not enough rights/.test(reason)) {
    return "TelegramPermissionDenied";
  }
  if (error instanceof GrammyError) return "TelegramApiRejected";
  if (error instanceof HttpError) return "TelegramNetworkFailure";
  if (error instanceof Error && /abort|timed out|timeout/i.test(`${error.name} ${reason}`)) {
    return "Timeout";
  }

  return "Unhandled";
}

function getErrorType(error: unknown): string {
  if (error instanceof GrammyError) return "GrammyError";
  if (error instanceof HttpError) return "HttpError";
  if (error instanceof Error) return error.name;

  return "UnknownError";
}

/**
 * Converts grammY's BotError wrapper into structured, privacy-conscious log data.
 * Update bodies, message text, user IDs, chat IDs, request headers and API payloads are deliberately excluded.
 */
export function buildErrorDiagnostic(error: unknown, event = "telegram_update_failed"): ErrorDiagnostic {
  const wrapped = isWrappedBotError(error) ? error : undefined;
  const cause = wrapped?.error ?? error;
  const update = wrapped?.ctx?.update;
  const updateType = update ? (Object.keys(update).find((key) => key !== "update_id") ?? "unknown") : undefined;

  const diagnostic: ErrorDiagnostic = {
    event,
    error_type: getErrorType(cause),
    category: classifyError(cause),
    message: safeMessage(cause),
  };

  if (typeof update?.["update_id"] === "number") {
    diagnostic.update_id = update["update_id"];
  }

  if (updateType) diagnostic.update_type = updateType;

  if (cause instanceof GrammyError) {
    diagnostic.telegram_error_code = cause.error_code;
  }

  return diagnostic;
}

export function logBotError(error: unknown, event?: string): void {
  console.error(JSON.stringify(buildErrorDiagnostic(error, event)));
}

/**
 * grammY invokes this handler for long-polling update failures. Webhook mode
 * propagates BotError to the Worker boundary, which uses the same logger.
 * Returning normally lets grammY continue with the next update.
 */
export function errorHandler(err: BotError<BotContext>): void {
  logBotError(err);
}
