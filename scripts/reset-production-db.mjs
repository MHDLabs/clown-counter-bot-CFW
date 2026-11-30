import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";

const token = process.env.BOT_TOKEN;
if (!token) throw new Error("BOT_TOKEN is required.");

const telegramBase = `https://api.telegram.org/bot${token}`;
const webhookSecret = createHash("sha256").update(`clown-counter-webhook:${token}`).digest("hex");

async function telegram(method, payload = {}) {
  const response = await fetch(`${telegramBase}/${method}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(payload),
  });
  const result = await response.json();
  if (!response.ok || result.ok !== true) {
    throw new Error(`Telegram ${method} failed: ${result.description ?? response.status}`);
  }
  return result.result;
}

function d1(sql) {
  const output = execFileSync(
    "pnpm",
    ["exec", "wrangler", "d1", "execute", "DB", "--remote", "--json", "--command", sql],
    { encoding: "utf8", stdio: ["ignore", "pipe", "inherit"] },
  );
  return JSON.parse(output);
}

function firstResult(response) {
  if (Array.isArray(response)) return response[0]?.results?.[0];
  return response?.results?.[0];
}

const webhookInfo = await telegram("getWebhookInfo");
const webhookUrl = webhookInfo.url;
if (!webhookUrl || !webhookUrl.endsWith("/telegram") || !webhookUrl.includes(".workers.dev/")) {
  throw new Error("Refusing reset: current Telegram webhook is missing or is not the expected Workers endpoint.");
}
if ((webhookInfo.pending_update_count ?? 0) !== 0) {
  throw new Error(
    `Refusing reset: Telegram still has ${webhookInfo.pending_update_count} pending updates. Let the queue drain, then rerun this workflow. No data has been changed.`,
  );
}

let webhookDisabled = false;
let resetError;
try {
  await telegram("deleteWebhook", { drop_pending_updates: false });
  webhookDisabled = true;
  const pausedInfo = await telegram("getWebhookInfo");
  if ((pausedInfo.pending_update_count ?? 0) !== 0) {
    throw new Error(
      `Refusing reset: ${pausedInfo.pending_update_count} updates arrived while pausing the webhook. No database rows were changed; the webhook will be restored. Rerun after the queue drains.`,
    );
  }

  const tables = [
    "clown_votes",
    "allowed_groups",
    "clown_cooldown_attempts",
    "webhook_updates",
    "user_preferences",
    "bot_settings",
    "users",
    "groups",
  ];

  for (const table of tables) {
    d1(`DELETE FROM ${table}`);
    console.log(`Cleared ${table}`);
  }

  for (const table of tables) {
    const response = d1(`SELECT COUNT(*) AS count FROM ${table}`);
    const count = Number(firstResult(response)?.count);
    if (count !== 0) throw new Error(`Reset verification failed: ${table} still contains ${count} rows.`);
  }

  console.log("Verified: all bot data tables are empty. Schema and D1 migration history were preserved.");
} catch (error) {
  resetError = error;
} finally {
  if (webhookDisabled) {
    try {
      await telegram("setWebhook", {
        url: webhookUrl,
        secret_token: webhookSecret,
        allowed_updates: ["message", "callback_query", "my_chat_member"],
      });
      const restored = await telegram("getWebhookInfo");
      if (restored.url !== webhookUrl) throw new Error("Telegram webhook URL verification failed after reset.");
      console.log("Telegram webhook restored and verified.");
    } catch (restoreError) {
      console.error("CRITICAL: could not restore Telegram webhook automatically.", restoreError);
      throw restoreError;
    }
  }
}

if (resetError) throw resetError;
