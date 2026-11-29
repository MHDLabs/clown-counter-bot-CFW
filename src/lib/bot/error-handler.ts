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
  const category =
    /already processing/.test(reason) ? "DuplicateUpdateInFlight" :
    /sqlite_busy|database is locked/.test(reason) ? "D1Busy" :
    /foreign key constraint/.test(reason) ? "D1ForeignKey" :
    /no such table|no such column/.test(reason) ? "D1SchemaMismatch" :
    /too many requests|retry after/.test(reason) ? "TelegramRateLimit" :
    /chat not found/.test(reason) ? "TelegramChatNotFound" :
    /not enough rights|forbidden/.test(reason) ? "TelegramPermissionDenied" :
    error instanceof GrammyError ? "TelegramApiRejected" :
    error instanceof HttpError ? "TelegramNetworkFailure" :
    "Unhandled";
  console.error(`Telegram update ${err.ctx.update.update_id} failed (${kind}; ${category}).`);
  throw error;
}
