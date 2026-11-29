import { describe, expect, it } from "vitest";
import { SQLiteDialect } from "drizzle-orm/sqlite-core";

import { clownOfTheDayCandidateCondition } from "./clownoftheday";

describe("clown of the day candidate selection", () => {
  it("only includes members with positive clown votes in the requested group", () => {
    const query = new SQLiteDialect().sqlToQuery(clownOfTheDayCandidateCondition("-100123456789"));

    expect(query.sql).toContain('"clown_votes"."group_id" = ?');
    expect(query.sql).toContain('"clown_votes"."quantity" > ?');
    expect(query.params).toEqual(["-100123456789", 0]);
  });
});
