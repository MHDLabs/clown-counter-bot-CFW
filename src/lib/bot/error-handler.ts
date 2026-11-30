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
    .replace(/\b\d{6,}:[A-Za-z0-9_-]{20,}\b/g, "[redacted-token]")
    .replace(/\b(BOT_TOKEN|token|secret)(\s*[:=]\s*)[^\s,;]+/gi, "$1$2[redacted]")
    .replace(/https?:\/\/\S+/gi, "[redacted-url]")
    .replace(/\b-?\d{8,}\b/g, "[redacted-id]")
    .slice(0, 320);
}

function classifyError(error: unknown): string {
  const reason = safeMessage(error).toLowerCase();

  if (/already processing/.test(reason)) return "DuplicateUpdateInFlight";
  if (/sqlite_busy|database is locked|database is busy/.test(reason)) {
    return "D1Busy";
  }
  if (/foreign key constraint/.test(reason)) return "D1ForeignKey";
  if (/no such table|no such column/.test(reason)) return "D1SchemaMismatch";
  if (/too many requests|retry after/.test(reason)) return "TelegramRateLimit";
  if (/chat not found/.test(reason)) return "TelegramChatNotFound";
  if (/not enough rights|forbidden/.test(reason)) {
    return "TelegramPermissionDenied";
  }
  if (error instanceof GrammyError) return "TelegramApiRejected";
  if (error instanceof HttpError) return "TelegramNetworkFailure";
  if (error instanceof Error && /timeout|timed out|abort/i.test(error.name + " " + reason)) {
    return "Timeout";
  }
  return "Unhandled";
}

/**
 * Converts grammY's BotError wrapper into structured, privacy-conscious
 * log data.
 * Update bodies, message text, user IDs, chat IDs, request headers and
 * API payloads are deliberately excluded.
 */
export function buildErrorDiagnostic(error: unknown, event = "telegram_update_failed"): ErrorDiagnostic {
  const wrapped = isWrappedBotError(error) ? error : undefined;
  const cause = wrapped?.error ?? error;
  const update = wrapped?.ctx?.update;
  const updateType = update ? (Object.keys(update).find((key) => key !== "update_id") ?? "unknown") : undefined;

  const diagnostic: ErrorDiagnostic = {
    event,
    error_type:
      cause instanceof GrammyError
        ? "GrammyError"
        : cause instanceof HttpError
          ? "HttpError"
          : cause instanceof Error
            ? cause.name
            : "UnknownError",
    category: classifyError(cause),
    message: safeMessage(cause),
  };

  if (typeof update?.update_id === "number") {
    diagnostic.update_id = update.update_id;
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
