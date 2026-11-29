import { eq, sql } from "drizzle-orm";

import type { CommandHandler } from "@/handlers";
import type { BotContext } from "@/lib/bot";

import { schema } from "@/db";
import { dayBoundsInTimeZone } from "@/lib/date";

const MIN_QUANTITY = 5;
const MAX_QUANTITY = 20;

export function clownOfTheDayCandidateCondition() {
  return sql`sum(${schema.clownVotes.quantity}) > 0`;
}

async function clownOfTheDay(ctx: BotContext) {
  const { message } = ctx;
  if (!message) return;

  const groupId = message.chat.id;

  // A member is eligible only after receiving an actual positive clown vote.
  // Negative votes alone must never make someone eligible for clown of the day.
  const rows = await ctx.db
    .select({ id: schema.users.id, name: schema.users.name })
    .from(schema.clownVotes)
    .innerJoin(schema.users, eq(schema.users.id, schema.clownVotes.clownId))
    .where(eq(schema.clownVotes.groupId, String(groupId)))
    .groupBy(schema.clownVotes.clownId, schema.users.id, schema.users.name)
    .having(clownOfTheDayCandidateCondition());

  if (rows.length === 0) {
    return await ctx.richReply(ctx.t("cmd_clown_of_the_day_no_users"), {
      reply_parameters: { message_id: message.message_id, chat_id: groupId, allow_sending_without_reply: true },
    });
  }

  const clown = rows[Math.floor(Math.random() * rows.length)]!;
  const quantity = MIN_QUANTITY + Math.floor(Math.random() * (MAX_QUANTITY - MIN_QUANTITY + 1));

  const now = new Date();
  const { start: dayStart, end: dayEnd } = dayBoundsInTimeZone(now);
  const inserted = await ctx.db.run(sql`INSERT INTO clown_votes (group_id, voter_id, clown_id, voted_at, quantity)
    SELECT ${String(groupId)}, NULL, ${clown.id}, ${now.getTime()}, ${quantity}
    WHERE NOT EXISTS (SELECT 1 FROM clown_votes WHERE group_id = ${String(groupId)} AND voter_id IS NULL
      AND voted_at >= ${dayStart} AND voted_at < ${dayEnd})`);

  if (inserted.meta.changes === 0) {
    return await ctx.richReply(ctx.t("cmd_clown_of_the_day_wait"), {
      reply_parameters: { message_id: message.message_id, chat_id: groupId, allow_sending_without_reply: true },
    });
  }

  return await ctx.richReply(ctx.t("cmd_clown_of_the_day", { clown: clown.name, quantity }), {
    reply_parameters: { message_id: message.message_id, chat_id: groupId, allow_sending_without_reply: true },
  });
}

export const clownOfTheDayHandler: CommandHandler = {
  kind: "command",
  name: "clownoftheday",
  description: "👑 دلقک روز",
  scopes: [{ type: "all_group_chats" }, { type: "all_chat_administrators" }],
  handler: clownOfTheDay,
};
