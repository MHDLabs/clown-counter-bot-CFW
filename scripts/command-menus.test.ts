import { describe, expect, it } from "vitest";

import { handlers } from "@/handlers";

import { administratorMenu, commandMenus, localizedCommandMenus } from "./command-menus.mjs";

// /state is an unpublished compatibility alias for /stats: it is registered
// but intentionally absent from every Telegram command menu.
const UNPUBLISHED_ALIASES = new Set(["state"]);

describe("Telegram command menus", () => {
  it("publishes the private commands including language selection", () => {
    expect(commandMenus.private.map(({ command }) => command)).toEqual(["start", "help", "language"]);
  });

  it("publishes Persian command descriptions for private, group, and admin scopes", () => {
    expect(localizedCommandMenus.fa.private.map(({ command }) => command)).toEqual(["start", "help", "language"]);
    expect(localizedCommandMenus.fa.group.map(({ command }) => command)).toEqual(
      commandMenus.group.map(({ command }) => command),
    );
    expect(localizedCommandMenus.fa.admin.map(({ command }) => command)).toEqual(
      commandMenus.admin.map(({ command }) => command),
    );
    expect(
      localizedCommandMenus.fa.group.every(({ description }) => description.length > 0 && description.length <= 256),
    ).toBe(true);
  });

  it("does not publish removed commands in any menu", () => {
    const published = [...commandMenus.private, ...commandMenus.group, ...commandMenus.admin, ...administratorMenu].map(
      ({ command }) => command,
    );

    for (const removed of ["admin_status", "clownoftheday", "privacy", "source", "state"]) {
      expect(published).not.toContain(removed);
    }
  });

  it("publishes group commands and protected settings commands", () => {
    expect(commandMenus.group.map(({ command }) => command)).toEqual([
      "help",
      "clown",
      "unclown",
      "stats",
      "mystats",
      "clowngifs",
      "clownstickers",
      "setcooldown",
      "trigger",
      "triggers",
      "resetstats",
    ]);
  });

  it("includes common group commands as well as admin tools for administrators", () => {
    const adminNames = administratorMenu.map(({ command }) => command);

    for (const command of commandMenus.group) expect(adminNames).toContain(command.command);
    for (const command of commandMenus.admin) expect(adminNames).toContain(command.command);

    expect(new Set(adminNames).size).toBe(adminNames.length);
  });

  it("exposes every published registered command in all of its applicable menu scopes", () => {
    const names = (items: typeof commandMenus.private) => new Set(items.map(({ command }) => command));
    const privateNames = names(commandMenus.private);
    const groupNames = names(commandMenus.group);
    const adminNames = names(administratorMenu);
    const missing: string[] = [];

    for (const handler of handlers) {
      if (handler.kind !== "command" || UNPUBLISHED_ALIASES.has(handler.name)) continue;
      if (handler.scopes.some((scope) => scope.type === "all_private_chats")) {
        if (!privateNames.has(handler.name)) missing.push(`private:${handler.name}`);
      }
      if (handler.scopes.some((scope) => scope.type === "all_group_chats")) {
        if (!groupNames.has(handler.name)) missing.push(`group:${handler.name}`);
      }
      if (handler.scopes.some((scope) => scope.type === "all_chat_administrators")) {
        if (!adminNames.has(handler.name)) missing.push(`administrator:${handler.name}`);
      }
    }

    expect(missing).toEqual([]);
  });
});
