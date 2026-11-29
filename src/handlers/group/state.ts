import { and, asc, count, desc, eq, gte, sql } from "drizzle-orm";
import { InlineKeyboard } from "grammy";

import type { CallbackQueryHandler, CommandHandler } from "@/handlers";
import type { BotContext } from "@/lib/bot";

import { schema } from "@/db";
import { localizeDate } from "@/lib/date";

const ROWS_PER_PAGE = 15;
const MAX_PAGE = 100_000;

export function parseStatePage(input: string): number | null {
  if (!/^\d{1,6}$/.test(input)) return null;
  const page = Number(input);
  return Number.isSafeInteger(page) && page <= MAX_PAGE ? page : null;
}

export function rankDecoration(rank: number): string {
  if (rank === 1) return "👑 🥇";
  if (rank === 2) return "🥈";
  if (rank === 3) return "🥉";
  return \`#\${rank}\`;
}

function stateKeyboard(ctx: BotContext, page: number, pages: number): InlineKeyboard {
  const keyboard = new InlineKeyboard();
  if (page > 0) keyboard.text(ctx.t("cmd_state_previous"), \`state:page:\${page - 1}\`);
  if (page + 1 < pages) keyboard.text(ctx.t("cmd_state_next"), \`state:page:\${page + 1}\`);
  if (page > 0 || page + 1 < pages) keyboard.row();
  keyboard.text(ctx.t("panel_close"), "panel:close");
  return keyboard;
}

async function renderState(
  ctx: BotContext,
  requestedPage: number,
  message?: { chat: { id: number }; message_id: number },
) {
  if (!ctx.chat || (ctx.chat.type !== "group" && ctx.chat.type !== "supergroup")) return;

  const groupId = String(ctx.chat.id);
  const group = await ctx.db.query.groups.findFirst({
    columns: { resetAt: true },
    where: (fields, operators) => operators.eq(fields.id, groupId),
  });

  const conditions = [eq(schema.clownVotes.groupId, groupId)];
  if (group?.resetAt) conditions.push(gte(schema.clownVotes.votedAt, group.resetAt));

  const [totals] = await ctx.db
    .select({
      participants: sql<number>\`count(distinct \${schema.clownVotes.clownId})\`,
      clownPoints: sql<number>\`coalesce(sum(case when \${schema.clownVotes.quantity} > 0 then \${schema.clownVotes.quantity} else 0 end), 0)\`,
      unclownPoints: sql<number>\`coalesce(-sum(case when \${schema.clownVotes.quantity} < 0 then \${schema.clownVotes.quantity} else 0 end), 0)\`,
      net: sql<number>\`coalesce(sum(\${schema.clownVotes.quantity}), 0)\`,
    })
    .from(schema.clownVotes)
    .where(and(...conditions));

  const rankedMembers = ctx.db
    .select({ clownId: schema.clownVotes.clownId })
    .from(schema.clownVotes)
    .where(and(...conditions))
    .groupBy(schema.clownVotes.clownId)
    .having(sql\`sum(\${schema.clownVotes.quantity}) > 0\`)
    .as("state_ranked_members");

  const [countRow] = await ctx.db.select({ total: count() }).from(rankedMembers);
  const total = countRow?.total ?? 0;
  const pages = Math.max(1, Math.ceil(total / ROWS_PER_PAGE));
  const page = Math.min(requestedPage, pages - 1);

  const rows = await ctx.db
    .select({
      id: schema.clownVotes.clownId,
      name: schema.users.name,
      score: sql<number>\`sum(\${schema.clownVotes.quantity})\`,
    })
    .from(schema.clownVotes)
    .innerJoin(schema.users, eq(schema.users.id, schema.clownVotes.clownId))
    .where(and(...conditions))
    .groupBy(schema.clownVotes.clownId, schema.users.name)
    .having(sql\`sum(\${schema.clownVotes.quantity}) > 0\`)
    .orderBy(desc(sql\`sum(\${schema.clownVotes.quantity})\`), asc(schema.clownVotes.clownId))
    .limit(ROWS_PER_PAGE)
    .offset(page * ROWS_PER_PAGE);

  const summary = [
    ctx.t("cmd_state_participants", { count: totals?.participants ?? 0 }),
    ctx.t("cmd_state_clown_points", { count: totals?.clownPoints ?? 0 }),
    ctx.t("cmd_state_unclown_points", { count: totals?.unclownPoints ?? 0 }),
    ctx.t("cmd_state_net", { score: totals?.net ?? 0 }),
    ctx.t("cmd_state_ranked", { count: total }),
  ];
  if (group?.resetAt) summary.push(ctx.t("cmd_state_since", { date: localizeDate(group.resetAt) }));

  const ranking = rows.map((row, index) =>
    ctx.t("cmd_state_rank_line", {
      rank: rankDecoration(page * ROWS_PER_PAGE + index + 1),
      name: row.name,
      score: row.score,
    }),
  );

  const text = [
    ctx.t("cmd_state_title", { name: ctx.chat.title ?? ctx.t("cmd_state_unnamed_group") }),
    "",
    ...summary,
    "",
    ctx.t("cmd_state_leaderboard"),
    ...(ranking.length ? ranking : [ctx.t("cmd_state_empty")]),
    ...(pages > 1 ? ["", ctx.t("cmd_state_page", { current: page + 1, total: pages })] : []),
  ].join("\n");
  const replyMarkup = stateKeyboard(ctx, page, pages);

  if (message) {
    return await ctx.editRichMessage({
      chatId: message.chat.id,
      messageId: message.message_id,
      text,
      options: { reply_markup: replyMarkup },
    });
  }

  return await ctx.richReply(text, { reply_markup: replyMarkup });
}

async function groupState(ctx: BotContext) {
  return await renderState(ctx, 0);
}

async function statePageCallback(ctx: BotContext) {
  const callback = ctx.callbackQuery;
  if (!callback?.message || !ctx.chat || (ctx.chat.type !== "group" && ctx.chat.type !== "supergroup")) return;

  const match = /^state:page:(\d{1,6})$/.exec(callback.data ?? "");
  if (!match?.[1]) return;
  const page = parseStatePage(match[1]);
  await ctx.answerCallbackQuery();
  if (page === null) return;

  return await renderState(ctx, page, {
    chat: callback.message.chat,
    message_id: callback.message.message_id,
  });
}

export const stateHandler: CommandHandler = {
  kind: "command",
  name: "state",
  description: "📊 Group status and clown leaderboard",
  scopes: [{ type: "all_group_chats" }, { type: "all_chat_administrators" }],
  handler: groupState,
};

export const stateCallbacks: CallbackQueryHandler[] = [
  { kind: "callback_query", data: /^state:page:(\d{1,6})$/, handler: statePageCallback },
];
