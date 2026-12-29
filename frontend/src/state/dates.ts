// Local-calendar date helpers. Dates are stored as "YYYY-MM-DD" strings in the
// user's local timezone so "free days" and "yesterday" match their real week.

const pad = (n: number) => String(n).padStart(2, "0");

export function dateKey(d: Date = new Date()): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function parseKey(key: string): Date {
  const [y, m, d] = key.split("-").map(Number);
  return new Date(y, (m || 1) - 1, d || 1, 12, 0, 0, 0); // noon avoids DST edge cases
}

export function addDays(key: string, days: number): string {
  const d = parseKey(key);
  d.setDate(d.getDate() + days);
  return dateKey(d);
}

/** 0=Sun ... 6=Sat */
export function weekdayOf(key: string): number {
  return parseKey(key).getDay();
}

/** Whole days from a to b (b - a). */
export function daysBetween(a: string, b: string): number {
  return Math.round((parseKey(b).getTime() - parseKey(a).getTime()) / 86_400_000);
}

export function isValidKey(key: unknown): key is string {
  return typeof key === "string" && /^\d{4}-\d{2}-\d{2}$/.test(key) && !Number.isNaN(parseKey(key).getTime());
}

/** ISO-8601 week id, e.g. "2026-W53" (weeks start Monday). */
export function isoWeekKey(key: string): string {
  const d = parseKey(key);
  const day = (d.getDay() + 6) % 7; // Mon=0
  d.setDate(d.getDate() - day + 3); // Thursday of this week
  const isoYear = d.getFullYear();
  const firstThursday = new Date(isoYear, 0, 4, 12);
  const firstDay = (firstThursday.getDay() + 6) % 7;
  firstThursday.setDate(firstThursday.getDate() - firstDay + 3);
  const week = 1 + Math.round((d.getTime() - firstThursday.getTime()) / (7 * 86_400_000));
  return `${isoYear}-W${pad(week)}`;
}

/** Local midnight (as ISO timestamp) of the given date key. */
export function startOfDayIso(key: string): string {
  const d = parseKey(key);
  d.setHours(0, 0, 0, 0);
  return d.toISOString();
}

export function minutesAgoIso(minutes: number, now: Date = new Date()): string {
  return new Date(now.getTime() - minutes * 60_000).toISOString();
}
