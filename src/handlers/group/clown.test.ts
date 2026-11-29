import { describe, expect, it, vi } from "vitest";

import type { BotContext } from "@/lib/bot";

import { respondToClownCooldown } from "./clown";

const groupId = -100123456789;
const voterId = 123456;
const expiresAt = Date.now() + 5 * 60_000;

function createContext(options: { targetStatus?: string; botCanRestrict?: boolean; groupType?: string } = {}) {
  const restrictChatMember = vi.fn().mockResolvedValue(true);
  const richReply = vi.fn().mockResolvedValue(undefined);
  const getChatMember = vi.fn(async (_chatId: number, userId: number) => {
    if (userId === voterId) return { status: options.targetStatus ?? "member" };
    return {
      status: options.botCanRestrict === false ? "member" : "administrator",
      can_restrict_members: options.botCanRestrict !== false,
    };
  });
  const ctx = {
    meId: 999,
    t: (key: string) => key,
    richReply,
    api: { getChatMember, restrictChatMember },
  } as unknown as BotContext;
  const data = {
    messageId: 44,
    group: { id: groupId, name: "Test group", type: options.groupType ?? "supergroup" },
    voter: { id: voterId, is_bot: false, first_name: "Persistent", name: "Persistent" },
    clown: { id: 789, is_bot: false, first_name: "Target", name: "Target" },
  };

  return { ctx, data, getChatMember, restrictChatMember, richReply };
}

describe("clown cooldown escalation", () => {
  it.each(["creator", "administrator"])(
    "uses the fixed upstream cooldown text for a group %s",
    async (targetStatus) => {
      const { ctx, data, restrictChatMember, richReply } = createContext({ targetStatus });

      await respondToClownCooldown(ctx, data, expiresAt);

      expect(restrictChatMember).not.toHaveBeenCalled();
      expect(richReply.mock.calls[0]?.[0]).toBe("cmd_clown_wait");
    },
  );

  it("does not attempt a mute if the bot lacks restrict_members permission", async () => {
    const { ctx, data, restrictChatMember, richReply } = createContext({ botCanRestrict: false });

    await respondToClownCooldown(ctx, data, expiresAt);

    expect(restrictChatMember).not.toHaveBeenCalled();
    expect(richReply.mock.calls[0]?.[0]).toBe("cmd_clown_wait");
  });

  it("mutes a regular supergroup member only until the voting cooldown expires", async () => {
    const { ctx, data, restrictChatMember, richReply } = createContext();

    await respondToClownCooldown(ctx, data, expiresAt);

    expect(restrictChatMember).toHaveBeenCalledExactlyOnceWith(
      groupId,
      voterId,
      expect.objectContaining({ can_send_messages: false, can_send_other_messages: false }),
      expect.objectContaining({ until_date: Math.floor(expiresAt / 1000), use_independent_chat_permissions: true }),
    );
    expect(richReply.mock.calls[0]?.[0]).toBe("cmd_clown_wait");
  });

  it("does not set a timed restriction in a basic group", async () => {
    const { ctx, data, getChatMember, restrictChatMember, richReply } = createContext({ groupType: "group" });

    await respondToClownCooldown(ctx, data, expiresAt);

    expect(getChatMember).toHaveBeenCalledExactlyOnceWith(groupId, voterId);
    expect(restrictChatMember).not.toHaveBeenCalled();
    expect(richReply.mock.calls[0]?.[0]).toBe("cmd_clown_wait");
  });

  it("does not apply restrictions when the remaining cooldown is below Telegram's minimum window", async () => {
    const { ctx, data, getChatMember, restrictChatMember, richReply } = createContext();

    await respondToClownCooldown(ctx, data, Date.now() + 10_000);

    expect(getChatMember).toHaveBeenCalledExactlyOnceWith(groupId, voterId);
    expect(restrictChatMember).not.toHaveBeenCalled();
    expect(richReply.mock.calls[0]?.[0]).toBe("cmd_clown_wait");
  });

  it("contains Telegram permission/API failures and still uses the fixed upstream cooldown text", async () => {
    const { ctx, data, restrictChatMember, richReply } = createContext();
    restrictChatMember.mockRejectedValue(new Error("not enough rights"));

    await expect(respondToClownCooldown(ctx, data, expiresAt)).resolves.toBeUndefined();

    expect(richReply.mock.calls[0]?.[0]).toBe("cmd_clown_wait");
  });
});


function createVoteContext(call: "clown" | "unclown") {
  const voter = { id: 101, is_bot: false, first_name: "Voter" };
  const clown = { id: 202, is_bot: false, first_name: "Target" };
  const message = {
    message_id: 44,
    chat: { id: -100123456789, type: "supergroup", title: "Test group" },
    from: voter,
    reply_to_message: {
      message_id: 43,
      chat: { id: -100123456789, type: "supergroup", title: "Test group" },
      from: clown,
    },
  };
  const onConflictDoUpdate = vi.fn().mockResolvedValue(undefined);
  const values = vi.fn(() => ({ onConflictDoUpdate }));
  const insert = vi.fn(() => ({ values }));
  const findFirst = vi.fn().mockResolvedValue({ cooldown: null });
  const run = vi.fn().mockResolvedValue({ meta: { changes: 1 } });
  const richReply = vi.fn().mockResolvedValue(undefined);
  const db = { insert, run, query: { groups: { findFirst } } };
  const ctx = {
    message,
    msg: message,
    chat: message.chat,
    from: voter,
    meId: 999,
    clownCall: call,
    db,
    richReply,
    t: (key: string, variables?: Record<string, unknown>) => `${key}:${JSON.stringify(variables ?? {})}`,
  } as unknown as BotContext;

  return { ctx, insert, run, richReply };
}

describe("group clown voting", () => {
  it("records a positive vote for the replied-to member", async () => {
    const { ctx, insert, run, richReply } = createVoteContext("clown");

    await (await import("./clown")).clownMessageHandler.handler(ctx);

    expect(insert).toHaveBeenCalledTimes(2);
    expect(run).toHaveBeenCalledOnce();
    expect(richReply).toHaveBeenCalledWith(
      expect.stringContaining("cmd_clown"),
      expect.objectContaining({
        reply_parameters: expect.objectContaining({ message_id: 44, chat_id: -100123456789 }),
      }),
    );
  });

  it("records a negative vote for the replied-to member", async () => {
    const { ctx, run, richReply } = createVoteContext("unclown");

    await (await import("./clown")).clownMessageHandler.handler(ctx);

    expect(run).toHaveBeenCalledOnce();
    expect(richReply).toHaveBeenCalledWith(
      expect.stringContaining("cmd_unclown"),
      expect.objectContaining({
        reply_parameters: expect.objectContaining({ message_id: 44, chat_id: -100123456789 }),
      }),
    );
  });

  it("does not write a vote when the target is the voter", async () => {
    const { ctx, run, richReply } = createVoteContext("clown");
    Object.assign(ctx.message!.reply_to_message!, { from: ctx.message!.from });

    await (await import("./clown")).clownMessageHandler.handler(ctx);

    expect(run).not.toHaveBeenCalled();
    expect(richReply).toHaveBeenCalledWith(
      expect.stringContaining("cmd_clown_is_you"),
      expect.any(Object),
    );
  });
});
