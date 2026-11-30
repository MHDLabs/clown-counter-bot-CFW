/// <reference types="@cloudflare/workers-types" />
import { webhookCallback } from "grammy";

import { createDb } from "@/db";
import { handlers } from "@/handlers";
import { Bot, i18nMiddleware, replyToMiddleware } from "@/lib/bot";
import { logBotError } from "@/lib/bot/error-handler";

export interface Env {
  BOT_TOKEN: string;
  BOT_USERNAME?: string;
  BOT_ADMIN_IDS?: string;
  BOT_READ_ALL_GROUP_MESSAGES?: string;
  DB: D1Database;
}

async function webhookSecret(token: string): Promise<string> {
  const bytes = new TextEncoder().encode(`clown-counter-webhook:${token}`);
  const hash = await crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(hash)].map((v) => v.toString(16).padStart(2, "0")).join("");
}

export function parseBotAdminIds(input: string | undefined): ReadonlySet<string> {
  return new Set(
    (input ?? "")
      .split(",")
      .map((id) => id.trim())
      .filter((id) => /^\d+$/.test(id)),
  );
}

async function readinessResponse(env: Env): Promise<Response> {
  try {
    const result = await env.DB.prepare("SELECT 1 AS ok").first<{ ok: number }>();
    if (result?.ok === 1) return Response.json({ ok: true, database: true });
  } catch (error) {
    logBotError(error, "readiness_check_failed");
  }

  return Response.json({ ok: false, database: false }, { status: 503 });
}

async function handleWebhook(request: Request, env: Env): Promise<Response> {
  const token = env.BOT_TOKEN;
  if (!token || !/^\d{6,}:\w+(?:-\w+)*$/.test(token)) return new Response("Service unavailable", { status: 503 });

  const secret = await webhookSecret(token);

  if (request.headers.get("X-Telegram-Bot-Api-Secret-Token") !== secret) {
    return new Response("Unauthorized", { status: 401 });
  }

  try {
    const database = createDb(env.DB);
    const botId = Number(token.slice(0, token.indexOf(":")));
    const bot = new Bot(token, {
      botId,
      botUsername: env.BOT_USERNAME ?? "MHDLabs_clownbot",
      canReadAllGroupMessages: env.BOT_READ_ALL_GROUP_MESSAGES === "true",
      database,
      botAdminIds: parseBotAdminIds(env.BOT_ADMIN_IDS),
      plugins: [i18nMiddleware(), replyToMiddleware],
    });
    bot.registerHandlers(...handlers);

    // Leave enough room for multi-call group handlers while still returning a
    // retryable 500 before the Worker request approaches its execution ceiling.
    return await webhookCallback(bot, "cloudflare-mod", {
      secretToken: secret,
      timeoutMilliseconds: 25_000,
    })(request);
  } catch (error) {
    // grammY wraps middleware failures in BotError. Unwrap it at the webhook
    // boundary so logs contain the real cause, not only the wrapper class.
    logBotError(error, "webhook_processing_failed");
    return new Response("Webhook processing failed", { status: 500 });
  }
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname === "/health" && request.method === "GET") return Response.json({ ok: true });

    if (url.pathname === "/ready" && request.method === "GET") return readinessResponse(env);

    if (url.pathname === "/telegram" && request.method === "POST") return handleWebhook(request, env);

    return new Response("Not found", { status: 404 });
  },
};
