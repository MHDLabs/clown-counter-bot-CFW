import { describe, expect, it, vi } from "vitest";

import type { BotContext } from "@/lib/bot";

import { clownMessageHandler } from "./clown";

function createVoteContext(call: "clown" | "unclown") {
  const voter = { id: 101, is_bot: false, first_name: "Voter" };
  const target = { id: 202, is_bot: false, first_name: "Target" };
  const message = {
    message_id: 44,
    chat: { id: -100123456789, type: "supergroup", title: "Test group" },
    from: voter,
    reply_to_message: {
      message_id: 43,
      chat: { id: -100123456789, type: "supergroup", title: "Test group" },
      from: target,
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

    await clownMessageHandler.handler(ctx);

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

    await clownMessageHandler.handler(ctx);

    expect(run).toHaveBeenCalledOnce();
    expect(richReply).toHaveBeenCalledWith(
      expect.stringContaining("cmd_unclown"),
      expect.objectContaining({
        reply_parameters: expect.objectContaining({ message_id: 44, chat_id: -100123456789 }),
      }),
    );
  });

  it("rejects a vote targeting the voter", async () => {
    const { ctx, run, richReply } = createVoteContext("clown");
    Object.assign(ctx.message!.reply_to_message!, { from: ctx.message!.from });

    await clownMessageHandler.handler(ctx);

    expect(run).not.toHaveBeenCalled();
    expect(richReply).toHaveBeenCalledWith(
      expect.stringContaining("cmd_clown_is_you"),
      expect.any(Object),
    );
  });
});
