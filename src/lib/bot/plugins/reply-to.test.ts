import { describe, expect, it } from "vitest";

import { escapeMarkdownV2 } from "./reply-to";

describe("MarkdownV2 escaping", () => {
  it.each([
    ["name_with_underscores", "name\\_with\\_underscores"],
    ["A.B!", "A\\.B\\!"],
    ["[name](url)", "\\[name\\]\\(url\\)"],
    ["x-y=z|{z}", "x\\-y\\=z\\|\\{z\\}"],
    ["\\", "\\\\"],
  ])("escapes MarkdownV2 characters in %s", (input, expected) => {
    expect(escapeMarkdownV2(input)).toBe(expected);
  });
});
