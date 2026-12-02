const settingsCommands = [
  { command: "setcooldown", description: "Set the vote cooldown" },
  { command: "trigger", description: "Set a custom GIF or sticker action" },
  { command: "triggers", description: "Manage custom GIFs and stickers" },
  { command: "resetstats", description: "Reset this group's statistics" },
];

const privateCommands = [
  { command: "start", description: "Start Clown Counter" },
  { command: "help", description: "Open the help guide" },
  { command: "language", description: "Change the reply language" },
];

const groupCommands = [
  { command: "help", description: "Open the bot help guide" },
  { command: "clown", description: "Add a clown point to a replied member" },
  { command: "unclown", description: "Remove a clown point from a replied member" },
  { command: "stats", description: "View group statistics and leaderboard" },
  { command: "mystats", description: "View a member's personal statistics" },
  { command: "clowngifs", description: "Show this group's clown GIFs" },
  { command: "clownstickers", description: "Show this group's clown stickers" },
  ...settingsCommands,
];

const faSettingsCommands = [
  { command: "setcooldown", description: "تنظیم مهلت رأی گروه" },
  { command: "trigger", description: "تنظیم عملکرد یک گیف یا استیکر" },
  { command: "triggers", description: "مدیریت گیف‌ها و استیکرهای سفارشی" },
  { command: "resetstats", description: "ریست آمار گروه" },
];

const faPrivateCommands = [
  { command: "start", description: "شروع کار با دلقک‌شمار" },
  { command: "help", description: "نمایش راهنمای ربات" },
  { command: "language", description: "تغییر زبان پاسخ‌ها" },
];

const faGroupCommands = [
  { command: "help", description: "نمایش راهنمای ربات" },
  { command: "clown", description: "افزودن امتیاز با ریپلای" },
  { command: "unclown", description: "کاهش امتیاز با ریپلای" },
  { command: "stats", description: "نمایش آمار و رتبه‌بندی گروه" },
  { command: "mystats", description: "نمایش آمار شخصی یک عضو" },
  { command: "clowngifs", description: "نمایش گیف‌های دلقک گروه" },
  { command: "clownstickers", description: "نمایش استیکرهای دلقک گروه" },
  ...faSettingsCommands,
];

export const commandMenus = {
  private: privateCommands,
  group: groupCommands,
  admin: settingsCommands,
};

export const administratorMenu = [
  ...new Map([...commandMenus.group, ...commandMenus.admin].map((command) => [command.command, command])).values(),
];

export const localizedCommandMenus = {
  fa: {
    private: faPrivateCommands,
    group: faGroupCommands,
    admin: faSettingsCommands,
  },
};

// /state remains a compatibility alias and is intentionally not published.
