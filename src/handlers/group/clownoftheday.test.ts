import { describe, expect, it } from "vitest";
import { SQLiteDialect } from "drizzle-orm/sqlite-core";

import { clownOfTheDayCandidateCondition } from "./clownoftheday";

describe("clown of the day candidate selection", () => {
  it("requires a positive net score after all positive and negative votes are aggregated", () => {
    const query = new SQLiteDialect().sqlToQuery(clownOfTheDayCandidateCondition());

    expect(query.sql).toContain('sum("clown_votes"."quantity") > 0');
    expect(query.params).toEqual([]);
  });
});
