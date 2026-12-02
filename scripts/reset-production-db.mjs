import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";

// Telegram Bot API payloads intentionally use snake_case field names.
/* eslint-disable camelcase */

const token = process.env["BOT_TOKEN"]; // eslint-disable-line dot-notation -- TypeScript requires bracket access for ProcessEnv index signatures.
if (!token) throw new Error("BOT_TOKEN is required.");

const telegramBase = `https://api.telegram.org/bot${token}`;
const webhookSecret = createHash("sha256").update(`clown-counter-webhook:${token}`).digest("hex");

/** @param {string} method @param {Record<string, unknown>} [payload] @returns {Promise<any>} */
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

/** @param {string} sql @returns {any} */
function d1(sql) {
  const output = execFileSync(
    "pnpm",
    ["exec", "wrangler", "d1", "execute", "DB", "--remote", "--json", "--command", sql],
    { encoding: "utf8", stdio: ["ignore", "pipe", "inherit"] },
  );
  return JSON.parse(output);
}

/** @param {any} response @returns {any} */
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
let restoreError;

// Runs outside the try/finally below and never throws, so a restore failure
// cannot obscure the reset failure: both are reported after the finally block.
async function tryRestoreWebhook() {
  try {
    await telegram("setWebhook", {
      url: webhookUrl,
      secret_token: webhookSecret,
      allowed_updates: ["message", "callback_query"],
    });
    const restored = await telegram("getWebhookInfo");
    if (restored.url !== webhookUrl) return new Error("Telegram webhook URL verification failed after reset.");
    console.log("Telegram webhook restored and verified.");
    return undefined;
  } catch (error) {
    console.error("CRITICAL: could not restore Telegram webhook automatically.", error);
    return error;
  }
}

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
  // Never throw from finally: a restore failure must not obscure the reset failure, and vice versa.
  if (webhookDisabled) restoreError = await tryRestoreWebhook();
}

if (resetError && restoreError) {
  throw new Error(
    `Production reset failed (${resetError instanceof Error ? resetError.message : String(resetError)}) and the Telegram webhook could not be restored (${restoreError instanceof Error ? restoreError.message : String(restoreError)}). Restore the webhook manually.`,
  );
}
if (resetError) throw resetError;
if (restoreError) throw restoreError;
