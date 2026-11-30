import * as t from "drizzle-orm/sqlite-core";

// Decimal text preserves the full precision of Telegram's 64-bit identifiers.
const telegramId = () => t.text();
const stringArray = () => t.text({ mode: "json" }).$type<string[]>();

export const users = t.sqliteTable("users", {
  id: telegramId().primaryKey(),
  name: t.text().notNull(),
});

export const userPreferences = t.sqliteTable("user_preferences", {
  userId: telegramId().primaryKey(),
  locale: t.text().$type<"en" | "fa">().notNull().default("fa"),
});

export const groups = t.sqliteTable("groups", {
  id: telegramId().primaryKey(),
  name: t.text(),
  botMemberStatus: t.text().$type<"active" | "kicked" | "left">(),
  gifIds: stringArray(),
  stickerIds: stringArray(),
  unclownGifIds: stringArray(),
  unclownStickerIds: stringArray(),
  resetAt: t.integer({ mode: "timestamp_ms" }),
  cooldown: t.integer(),
});

export const botSettings = t.sqliteTable("bot_settings", {
  key: t.text().primaryKey(),
  value: t.text().notNull(),
});

export const allowedGroups = t.sqliteTable("allowed_groups", {
  groupId: telegramId()
    .primaryKey()
    .references(() => groups.id),
});

export const clownCooldownAttempts = t.sqliteTable(
  "clown_cooldown_attempts",
  {
    groupId: telegramId().notNull(),
    voterId: telegramId().notNull(),
    attempts: t.integer().notNull().default(0),
    expiresAt: t.integer().notNull(),
  },
  (table) => [
    t.primaryKey({ columns: [table.groupId, table.voterId] }),
    t.index("clown_cooldown_attempts_expires_at_idx").on(table.expiresAt),
  ],
);

export const webhookUpdates = t.sqliteTable(
  "webhook_updates",
  {
    updateId: t.integer().primaryKey(),
    status: t.text().$type<"processed" | "processing">().notNull(),
    updatedAt: t.integer().notNull(),
  },
  (table) => [t.index("webhook_updates_updated_at_idx").on(table.updatedAt)],
);

export const clownVotes = t.sqliteTable(
  "clown_votes",
  {
    id: t.integer().primaryKey({ autoIncrement: true }),
    voterId: telegramId().references(() => users.id),
    clownId: telegramId()
      .notNull()
      .references(() => users.id),
    groupId: telegramId()
      .notNull()
      .references(() => groups.id),
    votedAt: t
      .integer({ mode: "timestamp_ms" })
      .notNull()
      .$defaultFn(() => new Date()),
    quantity: t.integer().notNull().default(1),
  },
  (table) => [
    t.index("clown_votes_group_voter_idx").on(table.groupId, table.voterId, table.votedAt),
    t.index("clown_votes_group_idx").on(table.groupId),
  ],
);
