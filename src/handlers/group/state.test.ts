import { describe, expect, it } from "vitest";

import { parseStatePage, rankDecoration } from "./state";

describe("group state page parsing", () => {
  it.each([
    ["0", 0],
    ["20", 20],
    ["100000", 100000],
  ])("accepts page %s", (input, expected) => {
    expect(parseStatePage(input)).toBe(expected);
  });

  it.each(["", "-1", "1.5", "1e2", "100001", "1234567"])("rejects invalid page %s", (input) => {
    expect(parseStatePage(input)).toBeNull();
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
