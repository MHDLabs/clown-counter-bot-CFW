import { describe, expect, it } from "vitest";

import { translate } from "@/lib/bot/plugins/i18n";

import type { Env } from "./index";

import worker, { parseBotAdminIds } from "./index";

const env = { BOT_TOKEN: "", DB: {} as Env["DB"] };

describe("Bot admin ID parsing", () => {
  it("accepts comma-separated numeric Telegram IDs and rejects invalid values", () => {
    expect([...parseBotAdminIds("123456, 987654,not-an-id,, -123")]).toEqual(["123456", "987654"]);
    expect([...parseBotAdminIds(undefined)]).toEqual([]);
  });
});

describe("Worker HTTP entry point", () => {
  it("returns a public health response", async () => {
    const response = await worker.fetch(new Request("https://bot.test/health"), env);

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ ok: true });
  });

  it("checks the D1 binding in the readiness endpoint", async () => {
    const unavailable = await worker.fetch(new Request("https://bot.test/ready"), env);
    expect(unavailable.status).toBe(503);
    await expect(unavailable.json()).resolves.toEqual({ ok: false, database: false });

    const ready = await worker.fetch(new Request("https://bot.test/ready"), {
      ...env,
      DB: { prepare: () => ({ first: async () => ({ ok: 1 }) }) } as unknown as Env["DB"],
    });
    expect(ready.status).toBe(200);
    await expect(ready.json()).resolves.toEqual({ ok: true, database: true });
  });

  it("rejects unknown paths", async () => {
    const response = await worker.fetch(new Request("https://bot.test/"), env);

    expect(response.status).toBe(404);
  });

  it("does not process a webhook without a configured token", async () => {
    const response = await worker.fetch(new Request("https://bot.test/telegram", { method: "POST" }), env);

    expect(response.status).toBe(503);
  });

  it("rejects unauthorized webhook requests before accessing D1", async () => {
    const response = await worker.fetch(
      new Request("https://bot.test/telegram", {
        method: "POST",
        headers: { "X-Telegram-Bot-Api-Secret-Token": "not-the-derived-secret" },
        body: "{}",
      }),
      { ...env, BOT_TOKEN: "123456:valid_token" },
    );

    expect(response.status).toBe(401);
  });
});

describe("Fluent localization", () => {
  it("loads the Persian and English catalogs with working variables", async () => {
    expect(translate("en", "cmd_clown_wait", { waitMin: 3 })).toContain("3");
    expect(translate("fa", "cmd_clown_wait", { waitMin: 3 })).toContain("۳");
    expect(translate("en", "cmd_state_title", { name: "Test group" })).toContain("Test group");
    expect(translate("en", "help_privacy")).toContain("github.com/MHDLabs/clown-counter-bot-CFW");
  });
});
