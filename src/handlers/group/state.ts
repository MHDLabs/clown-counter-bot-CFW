import { and, asc, count, desc, eq, gte, sql } from "drizzle-orm";
import { InlineKeyboard } from "grammy";

import type { CallbackQueryHandler, CommandHandler } from "@/handlers";
import type { BotContext } from "@/lib/bot";

import { schema } from "@/db";
import { localizeDate } from "@/lib/date";

const ROWS_PER_PAGE = 15;
const MAX_PAGE = 100_000;

type Conditions = ReturnType<typeof eq>[];

interface Totals {
  participants: number;
  clownPoints: number;
  unclownPoints: number;
  net: number;
}

interface RankedRow {
  name: string;
  score: number;
}

export function parseStatePage(input: string): number | null {
  if (!/^\d{1,6}$/.test(input)) return null;
  const page = Number(input);
  return Number.isSafeInteger(page) && page <= MAX_PAGE ? page : null;
}

export function rankDecoration(rank: number): string {
  if (rank === 1) return "👑 🥇";
  if (rank === 2) return "🥈";
  if (rank === 3) return "🥉";
  return `#${rank}`;
}

function stateKeyboard(ctx: BotContext, page: number, pages: number): InlineKeyboard {
  const keyboard = new InlineKeyboard();
  if (page > 0) keyboard.text(ctx.t("cmd_state_previous"), `state:page:${page - 1}`);
  if (page + 1 < pages) keyboard.text(ctx.t("cmd_state_next"), `state:page:${page + 1}`);
  if (page > 0 || page + 1 < pages) keyboard.row();
  keyboard.text(ctx.t("panel_close"), "panel:close");
  return keyboard;
}

function currentPeriodConditions(groupId: string, resetAt?: Date | null): Conditions {
  const conditions: Conditions = [eq(schema.clownVotes.groupId, groupId)];
  if (resetAt) conditions.push(gte(schema.clownVotes.votedAt, resetAt));
  return conditions;
}

async function loadTotals(ctx: BotContext, conditions: Conditions): Promise<Totals> {
  const [totals] = await ctx.db
    .select({
      participants: sql<number>`count(distinct ${schema.clownVotes.clownId})`,
      clownPoints: sql<number>`coalesce(sum(case when ${schema.clownVotes.quantity} > 0 then ${schema.clownVotes.quantity} else 0 end), 0)`,
      unclownPoints: sql<number>`coalesce(-sum(case when ${schema.clownVotes.quantity} < 0 then ${schema.clownVotes.quantity} else 0 end), 0)`,
      net: sql<number>`coalesce(sum(${schema.clownVotes.quantity}), 0)`,
    })
    .from(schema.clownVotes)
    .where(and(...conditions));

  return totals ?? { participants: 0, clownPoints: 0, unclownPoints: 0, net: 0 };
}

async function loadLeaderboard(ctx: BotContext, conditions: Conditions, requestedPage: number) {
  const rankedMembers = ctx.db
    .select({ clownId: schema.clownVotes.clownId })
    .from(schema.clownVotes)
    .where(and(...conditions))
    .groupBy(schema.clownVotes.clownId)
    .having(sql`sum(${schema.clownVotes.quantity}) > 0`)
    .as("state_ranked_members");

  const [countRow] = await ctx.db.select({ total: count() }).from(rankedMembers);
  const total = countRow?.total ?? 0;
  const pages = Math.max(1, Math.ceil(total / ROWS_PER_PAGE));
  const page = Math.min(requestedPage, pages - 1);
  const rows = await ctx.db
    .select({
      name: schema.users.name,
      score: sql<number>`sum(${schema.clownVotes.quantity})`,
    })
    .from(schema.clownVotes)
    .innerJoin(schema.users, eq(schema.users.id, schema.clownVotes.clownId))
    .where(and(...conditions))
    .groupBy(schema.clownVotes.clownId, schema.users.name)
    .having(sql`sum(${schema.clownVotes.quantity}) > 0`)
    .orderBy(desc(sql`sum(${schema.clownVotes.quantity})`), asc(schema.clownVotes.clownId))
    .limit(ROWS_PER_PAGE)
    .offset(page * ROWS_PER_PAGE);

  return { total, pages, page, rows };
}

interface StateTextOptions {
  groupName: string;
  totals: Totals;
  rankedCount: number;
  rows: RankedRow[];
  page: number;
  pages: number;
  resetAt?: Date | null | undefined;
}

function buildStateText(ctx: BotContext, options: StateTextOptions): string {
  const { groupName, totals, rankedCount, rows, page, pages, resetAt } = options;
  const summary = [
    ctx.t("cmd_state_participants", { count: totals.participants }),
    ctx.t("cmd_state_clown_points", { count: totals.clownPoints }),
    ctx.t("cmd_state_unclown_points", { count: totals.unclownPoints }),
    ctx.t("cmd_state_net", { score: totals.net }),
    ctx.t("cmd_state_ranked", { count: rankedCount }),
  ];
  if (resetAt) summary.push(ctx.t("cmd_state_since", { date: localizeDate(resetAt) }));

  const ranking = rows.map((row, index) =>
    ctx.t("cmd_state_rank_line", {
      rank: rankDecoration(page * ROWS_PER_PAGE + index + 1),
      name: row.name,
      score: row.score,
    }),
  );

  return [
    ctx.t("cmd_state_title", { name: groupName }),
    "",
    ...summary,
    "",
    ctx.t("cmd_state_leaderboard"),
    ...(ranking.length ? ranking : [ctx.t("cmd_state_empty")]),
    ...(pages > 1 ? ["", ctx.t("cmd_state_page", { current: page + 1, total: pages })] : []),
  ].join("\n");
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
  const conditions = currentPeriodConditions(groupId, group?.resetAt);
  const [totals, leaderboard] = await Promise.all([
    loadTotals(ctx, conditions),
    loadLeaderboard(ctx, conditions, requestedPage),
  ]);
  const text = buildStateText(ctx, {
    groupName: ctx.chat.title ?? ctx.t("cmd_state_unnamed_group"),
    totals,
    rankedCount: leaderboard.total,
    rows: leaderboard.rows,
    page: leaderboard.page,
    pages: leaderboard.pages,
    resetAt: group?.resetAt,
  });
  const replyMarkup = stateKeyboard(ctx, leaderboard.page, leaderboard.pages);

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
