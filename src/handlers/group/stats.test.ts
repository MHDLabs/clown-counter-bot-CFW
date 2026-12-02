import { describe, expect, it } from "vitest";

import { parseStatsPage, rankDecoration, stateHandler, statsCallbacks, statsHandler } from "./stats";

describe("statistics page parsing", () => {
  it.each([
    ["0", 0],
    ["20", 20],
    ["100000", 100000],
  ])("accepts page %s", (input, expected) => {
    expect(parseStatsPage(input)).toBe(expected);
  });

  it.each(["", "-1", "1.5", "1e2", "100001", "1234567"])("rejects invalid page %s", (input) => {
    expect(parseStatsPage(input)).toBeNull();
  });
});

describe("leaderboard rank decorations", () => {
  it.each([
    [1, "👑 🥇"],
    [2, "🥈"],
    [3, "🥉"],
    [4, "#4"],
  ])("formats rank %s", (rank, expected) => {
    expect(rankDecoration(rank)).toBe(expected);
  });
});

describe("unified statistics", () => {
  it("keeps /state as an alias running the same handler as /stats", () => {
    expect(stateHandler.name).toBe("state");
    expect(stateHandler.handler).toBe(statsHandler.handler);
    expect(stateHandler.scopes).toEqual(statsHandler.scopes);
  });

  it("routes both stats and legacy state pagination callbacks to one handler", () => {
    expect(statsCallbacks).toHaveLength(1);
    const [callback] = statsCallbacks;
    expect(callback?.data).toBeInstanceOf(RegExp);
    expect((callback?.data as RegExp).test("stats:page:2")).toBe(true);
    expect((callback?.data as RegExp).test("state:page:2")).toBe(true);
    expect((callback?.data as RegExp).test("other:page:2")).toBe(false);
  });
});
