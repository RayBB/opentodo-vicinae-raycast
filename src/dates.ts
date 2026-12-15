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

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const WEEKDAYS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];

function ymd(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** A real calendar day, or undefined (31 Feb, month 13). */
function makeDate(year: number, month: number, day: number): Date | undefined {
  const d = new Date(year, month, day);
  return d.getFullYear() === year && d.getMonth() === month && d.getDate() === day ? d : undefined;
}

/**
 * A typed date as "YYYY-MM-DD": "2026-12-20", "today", "tomorrow", "friday",
 * "next fri", "in 3 days", "20 Dec", "Dec 20", "Sat 20 Dec 2026".
 * A date without a year means the next one to come. Null for an empty field,
 * undefined when it can't be read.
 */
export function parseTypedDate(text: string, today = new Date()): string | null | undefined {
  const s = text.trim().toLowerCase().replace(/,/g, " ").replace(/\s+/g, " ");
  if (!s) return null;
  const base = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  const plus = (days: number) => ymd(new Date(base.getFullYear(), base.getMonth(), base.getDate() + days));

  let m = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(s);
  if (m) {
    const d = makeDate(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
    return d ? ymd(d) : undefined;
  }
  if (s === "today" || s === "tod") return plus(0);
  if (s === "tomorrow" || s === "tom") return plus(1);
  m = /^in (\d{1,3}) (day|days|week|weeks)$/.exec(s);
  if (m) return plus(Number(m[1]) * (m[2].startsWith("week") ? 7 : 1));
  m = /^(next )?([a-z]+)$/.exec(s);
  if (m) {
    const wd = WEEKDAYS.findIndex((w) => m![2].startsWith(w) && w.length <= m![2].length);
    if (wd >= 0) {
      // "friday" is the next Friday after today; "next friday" the same, as most people mean it.
      const ahead = (wd - base.getDay() + 7) % 7 || 7;
      return plus(ahead);
    }
  }

  // Day and month in either order, with an optional weekday in front and year at the end.
  const words = s.split(" ").filter((w) => !WEEKDAYS.some((d) => w.startsWith(d)));
  let day: number | undefined;
  let month: number | undefined;
  let year: number | undefined;
  for (const w of words) {
    const mi = MONTHS.findIndex((mo) => w.startsWith(mo));
    if (mi >= 0 && month === undefined) month = mi;
    else if (/^\d{4}$/.test(w) && year === undefined) year = Number(w);
    else if (/^\d{1,2}(st|nd|rd|th)?$/.test(w) && day === undefined) day = parseInt(w, 10);
    else return undefined;
  }
  if (day === undefined || month === undefined) return undefined;
  if (year !== undefined) {
    const d = makeDate(year, month, day);
    return d ? ymd(d) : undefined;
  }
  const thisYear = makeDate(base.getFullYear(), month, day);
  if (thisYear && thisYear >= base) return ymd(thisYear);
  const nextYear = makeDate(base.getFullYear() + 1, month, day);
  return nextYear ? ymd(nextYear) : undefined;
}

/** "2026-12-20" as "Sun 20 Dec 2026" for a text field; round-trips through parseTypedDate. */
export function formatTypedDate(date: string | null | undefined): string {
  const d = parseDate(date);
  if (!d) return "";
  return d
    .toLocaleDateString(LOCALE, { weekday: "short", day: "numeric", month: "short", year: "numeric" })
    .replace(/,/g, "");
}

/** The first line of a markdown note as plain text, for a list subtitle. */
export function plainFirstLine(markdown: string | null | undefined): string | undefined {
  const line = (markdown ?? "")
    .split("\n")
    .map((l) => l.trim())
    .find((l) => l && !/^(```|---+|\*\*\*+|___+)$/.test(l));
  if (!line) return undefined;
  const text = line
    .replace(/^(#{1,6}\s+|>\s*|[-*+]\s+\[[ xX]\]\s+|[-*+]\s+|\d+[.)]\s+)+/, "")
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/(\*\*|__)(.+?)\1/g, "$2")
    .replace(/(^|[^\w*])[*_](\S(?:.*?\S)?)[*_](?=[^\w*]|$)/g, "$1$2")
    .replace(/~~(.+?)~~/g, "$1")
    .replace(/`([^`]+)`/g, "$1")
    .trim();
  return text || undefined;
}
