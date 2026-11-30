import { GrammyError } from "grammy";
import { describe, expect, it } from "vitest";

import { buildErrorDiagnostic } from "./error-handler";

describe("Telegram error diagnostics", () => {
  it("unwraps grammY BotError-shaped failures and identifies the update", () => {
    const diagnostic = buildErrorDiagnostic(
      {
        error: new Error("D1_ERROR: no such column: groups.missing_field"),
        ctx: { update: { update_id: 987654, message: { text: "private message must not be logged" } } },
      },
      "webhook_processing_failed",
    );

    expect(diagnostic).toMatchObject({
      event: "webhook_processing_failed",
      error_type: "Error",
      category: "D1SchemaMismatch",
      update_id: 987654,
      update_type: "message",
    });
    expect(JSON.stringify(diagnostic)).not.toContain("private message");
  });

  it("records Telegram API error codes without logging API payloads", () => {
    const error = new GrammyError(
      "Telegram request failed",
      { ok: false, error_code: 403, description: "Forbidden: bot was blocked by the user" },
      "sendMessage",
      { chat_id: 123456789, text: "must not be logged" },
    );

    const diagnostic = buildErrorDiagnostic(error);

    expect(diagnostic).toMatchObject({
      error_type: "GrammyError",
      category: "TelegramPermissionDenied",
      telegram_error_code: 403,
    });
    expect(JSON.stringify(diagnostic)).not.toContain("must not be logged");
    expect(JSON.stringify(diagnostic)).not.toContain("123456789");
  });

  it("redacts numeric identifiers from Telegram error descriptions", () => {
    const error = new GrammyError(
      "Telegram request failed",
      { ok: false, error_code: 400, description: "Bad Request: chat not found: -1001234567890" },
      "sendMessage",
      {},
    );

    const diagnostic = buildErrorDiagnostic(error);

    expect(diagnostic.message).not.toContain("1001234567890");
    expect(diagnostic.message).toContain("[redacted-id]");
  });

  it("redacts bot tokens and classifies database contention", () => {
    const diagnostic = buildErrorDiagnostic(
      new Error("SQLITE_BUSY while using token=123456:abcdefghijklmnopqrstuvwxyz_123456"),
    );

    expect(diagnostic.category).toBe("D1Busy");
    expect(diagnostic.message).toContain("[redacted-token]");
    expect(diagnostic.message).not.toContain("abcdefghijklmnopqrstuvwxyz");
  });
});
