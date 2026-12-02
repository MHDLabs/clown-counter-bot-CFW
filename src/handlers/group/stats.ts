import { and, asc, count, desc, eq, gte, sql } from "drizzle-orm";
import { InlineKeyboard } from "grammy";

import type { CallbackQueryHandler, CommandHandler } from "@/handlers";
import type { BotContext } from "@/lib/bot";

import { schema } from "@/db";
import { localizeDate } from "@/lib/date";

const STATS_PER_PAGE = 20;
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

export function parseStatsPage(input: string): number | null {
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

function statsKeyboard(ctx: BotContext, page: number, pages: number): InlineKeyboard {
  const keyboard = new InlineKeyboard();
  if (page > 0) keyboard.text(ctx.t("cmd_state_previous"), `stats:page:${page - 1}`);
  if (page + 1 < pages) keyboard.text(ctx.t("cmd_state_next"), `stats:page:${page + 1}`);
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
  // The leaderboard keeps every net score, including negative ones.
  const rankedMembers = ctx.db
    .select({ clownId: schema.clownVotes.clownId })
    .from(schema.clownVotes)
    .where(and(...conditions))
    .groupBy(schema.clownVotes.clownId)
    .as("stats_ranked_members");

  const [countRow] = await ctx.db.select({ total: count() }).from(rankedMembers);
  const total = countRow?.total ?? 0;
  const pages = Math.max(1, Math.ceil(total / STATS_PER_PAGE));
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
    .orderBy(desc(sql`sum(${schema.clownVotes.quantity})`), asc(schema.clownVotes.clownId))
    .limit(STATS_PER_PAGE)
    .offset(page * STATS_PER_PAGE);

  return { total, pages, page, rows };
}

interface StatsTextOptions {
  groupName: string;
  totals: Totals;
  rankedCount: number;
  rows: RankedRow[];
  page: number;
  pages: number;
  resetAt?: Date | null | undefined;
}

function buildStatsMessage(ctx: BotContext, options: StatsTextOptions) {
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
      rank: rankDecoration(page * STATS_PER_PAGE + index + 1),
      name: row.name,
      score: row.score,
    }),
  );

  return {
    blocks: [
      { type: "heading" as const, size: 1, text: ctx.t("cmd_state_title", { name: groupName }) },
      { type: "paragraph" as const, text: ctx.t("cmd_state_expand_hint") },
      {
        type: "expandable_blockquote" as const,
        blocks: [
          { type: "heading" as const, size: 2, text: ctx.t("cmd_state_overview") },
          { type: "paragraph" as const, text: summary.join("\n") },
          { type: "divider" as const },
          { type: "heading" as const, size: 2, text: ctx.t("cmd_state_leaderboard") },
          { type: "paragraph" as const, text: ranking.join("\n") },
          ...(pages > 1
            ? [{ type: "footer" as const, text: ctx.t("cmd_state_page", { current: page + 1, total: pages }) }]
            : []),
        ],
      },
    ],
    is_rtl: ctx.locale === "fa",
  };
}

async function renderStats(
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

  if (leaderboard.total === 0) {
    const text = ctx.t("cmd_stats_no_clown");
    const closeKeyboard = new InlineKeyboard().text(ctx.t("panel_close"), "panel:close");

    if (message) {
      return await ctx.editRichMessage({
        chatId: message.chat.id,
        messageId: message.message_id,
        text,
        options: { reply_markup: closeKeyboard },
      });
    }

    return await ctx.richReply(text, { reply_markup: closeKeyboard });
  }

  const richMessage = buildStatsMessage(ctx, {
    groupName: ctx.chat.title ?? ctx.t("cmd_state_unnamed_group"),
    totals,
    rankedCount: leaderboard.total,
    rows: leaderboard.rows,
    page: leaderboard.page,
    pages: leaderboard.pages,
    resetAt: group?.resetAt,
  });
  const replyMarkup = statsKeyboard(ctx, leaderboard.page, leaderboard.pages);

  if (message) {
    return await ctx.api.editMessageText(message.chat.id, message.message_id, richMessage, {
      reply_markup: replyMarkup,
    });
  }

  return await ctx.api.sendRichMessage(ctx.chat.id, richMessage, { reply_markup: replyMarkup });
}

async function groupStats(ctx: BotContext) {
  return await renderStats(ctx, 0);
}

async function statsPageCallback(ctx: BotContext) {
  const callback = ctx.callbackQuery;
  if (!callback?.message || !ctx.chat || (ctx.chat.type !== "group" && ctx.chat.type !== "supergroup")) return;

  const match = /^(?:state|stats):page:(\d{1,6})$/.exec(callback.data ?? "");
  if (!match?.[1]) return;
  const page = parseStatsPage(match[1]);
  await ctx.answerCallbackQuery();
  if (page === null) return;

  return await renderStats(ctx, page, {
    chat: callback.message.chat,
    message_id: callback.message.message_id,
  });
}

export const statsHandler: CommandHandler = {
  kind: "command",
  name: "stats",
  description: "📊 آمار دلقک‌شماری",
  scopes: [{ type: "all_group_chats" }, { type: "all_chat_administrators" }],
  handler: groupStats,
};

// Compatibility alias: /state runs the same implementation but is not published in the command menu.
export const stateHandler: CommandHandler = {
  kind: "command",
  name: "state",
  description: "📊 Group status and clown leaderboard",
  scopes: [{ type: "all_group_chats" }, { type: "all_chat_administrators" }],
  handler: groupStats,
};

export const statsCallbacks: CallbackQueryHandler[] = [
  { kind: "callback_query", data: /^(?:state|stats):page:(\d{1,6})$/, handler: statsPageCallback },
];
