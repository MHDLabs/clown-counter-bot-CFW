import type { BotError } from "grammy";

import { GrammyError, HttpError } from "grammy";

import type { BotContext } from ".";

export function errorHandler(err: BotError<BotContext>): never {
  const { error } = err;
  const kind =
    error instanceof GrammyError
      ? "TelegramApiError"
      : error instanceof HttpError
        ? "TelegramNetworkError"
        : error instanceof Error
          ? error.name
          : "UnknownError";

  const reason = error instanceof Error ? error.message.toLowerCase() : "";
  let category = "Unhandled";

  if (/already processing/.test(reason)) category = "DuplicateUpdateInFlight";
  else if (/sqlite_busy|database is locked/.test(reason)) category = "D1Busy";
  else if (/foreign key constraint/.test(reason)) category = "D1ForeignKey";
  else if (/no such table|no such column/.test(reason)) category = "D1SchemaMismatch";
  else if (/too many requests|retry after/.test(reason)) category = "TelegramRateLimit";
  else if (/chat not found/.test(reason)) category = "TelegramChatNotFound";
  else if (/not enough rights|forbidden/.test(reason)) category = "TelegramPermissionDenied";
  else if (error instanceof GrammyError) category = "TelegramApiRejected";
  else if (error instanceof HttpError) category = "TelegramNetworkFailure";

  console.error(`Telegram update ${err.ctx.update.update_id} failed (${kind}; ${category}).`);
  throw error;
}
