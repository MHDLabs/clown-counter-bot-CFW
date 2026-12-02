export const TIME_ZONE = "Asia/Tehran";

const dateFormatter = new Intl.DateTimeFormat("fa-IR", {
  dateStyle: "medium",
  timeStyle: "short",
  timeZone: TIME_ZONE,
});

export function localizeDate(date: Date): string {
  return dateFormatter.format(date);
}
