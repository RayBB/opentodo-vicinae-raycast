// Friendly dates and times for the task lists.
//
// OpenTodo due dates are floating calendar dates: "YYYY-MM-DD" with an optional
// wall-clock "HH:MM". They never go through UTC, or a task due today would move
// a day for anyone east or west of Greenwich.

export type TimeFormat = "12h" | "24h" | "system";

export interface DueLike {
  /** YYYY-MM-DD. */
  date: string;
  /** Wall-clock HH:MM. */
  time?: string;
}

export interface DueText {
  /** Short label for a list row: "Today 9:00", "Wed", "Wed 17 Dec". */
  label: string;
  /** Full date and how far off it is, for the row's tooltip. */
  tooltip: string;
}

const DAY_MS = 86_400_000;
// The extension's own text is English, and "Wed 17 Dec" is the order asked for.
const LOCALE = "en-GB";

/** The account's time_format value; anything else follows the system locale. */
export function toTimeFormat(value: unknown): TimeFormat {
  return value === "12h" || value === "24h" ? value : "system";
}

/** "YYYY-MM-DD" as a local midnight, or undefined when it is malformed. */
function parseDate(date: string | undefined | null): Date | undefined {
  const m = date ? /^(\d{4})-(\d{2})-(\d{2})$/.exec(date) : null;
  if (!m) return undefined;
  return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
}

/** Whole days from one floating date to another, measured at noon so DST cannot skew it. */
function daysBetween(from: string, to: string): number | undefined {
  const a = parseDate(from);
  const b = parseDate(to);
  if (!a || !b) return undefined;
  a.setHours(12, 0, 0, 0);
  b.setHours(12, 0, 0, 0);
  return Math.round((b.getTime() - a.getTime()) / DAY_MS);
}

const WEEKDAY_SHORT = new Intl.DateTimeFormat(LOCALE, { weekday: "short" });
const DAY_OF_MONTH = new Intl.DateTimeFormat(LOCALE, { day: "numeric" });
const MONTH_SHORT = new Intl.DateTimeFormat(LOCALE, { month: "short" });
const YEAR = new Intl.DateTimeFormat(LOCALE, { year: "numeric" });
const LONG_DATE = new Intl.DateTimeFormat(LOCALE, {
  weekday: "long",
  day: "numeric",
  month: "long",
  year: "numeric",
});
const TIME_12H = new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit", hourCycle: "h12" });
const TIME_24H = new Intl.DateTimeFormat(undefined, { hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
const TIME_LOCALE = new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" });

function weekday(d: Date): string {
  return WEEKDAY_SHORT.format(d);
}

/** "Wed 17 Dec", and the year when it is not the current one: "Wed 17 Dec 2025". */
function shortDate(d: Date, withYear: boolean): string {
  const date = `${weekday(d)} ${DAY_OF_MONTH.format(d)} ${MONTH_SHORT.format(d)}`;
  return withYear ? `${date} ${YEAR.format(d)}` : date;
}

function longDate(d: Date): string {
  return LONG_DATE.format(d);
}

/** How far away a due date is, for a tooltip: "3 days ago", "in 5 days". */
function relative(days: number): string | undefined {
  if (days <= -2) return `${-days} days ago`;
  if (days >= 2) return `in ${days} days`;
  return undefined;
}

/** A wall-clock "HH:MM" the way the account shows times. */
export function formatTime(time: string, format: TimeFormat = "system"): string {
  const m = /^(\d{1,2}):(\d{2})/.exec(time);
  if (!m) return time;
  // Only the hour and minute are read back, so the date cannot shift the time.
  const d = new Date(2000, 0, 1, Number(m[1]) % 24, Number(m[2]));
  const formatter = format === "12h" ? TIME_12H : format === "24h" ? TIME_24H : TIME_LOCALE;
  return formatter.format(d);
}

/**
 * A due date as the list shows it: "Today", "Tomorrow", "Yesterday", the weekday
 * for the next 6 days ("Wed"), otherwise "Wed 17 Dec" with the year when it is
 * not the current one. The time, when set, is appended.
 */
export function formatDue(
  due: DueLike | null | undefined,
  today: string,
  format: TimeFormat = "system",
): DueText | undefined {
  const d = parseDate(due?.date);
  if (!due?.date || !d) return undefined;
  const days = daysBetween(today, due.date);
  const time = due.time ? formatTime(due.time, format) : undefined;

  let label = due.date;
  if (days !== undefined) {
    if (days === 0) label = "Today";
    else if (days === 1) label = "Tomorrow";
    else if (days === -1) label = "Yesterday";
    else if (days > 1 && days <= 6) label = weekday(d);
    else label = shortDate(d, d.getFullYear() !== parseDate(today)?.getFullYear());
  }
  if (time) label = `${label} ${time}`;

  const full = longDate(d);
  const distance = days === undefined ? undefined : relative(days);
  return {
    label,
    tooltip: `Due ${time ? `${full} at ${time}` : full}${distance ? ` (${distance})` : ""}`,
  };
}
