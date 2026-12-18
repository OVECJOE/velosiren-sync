/** Clock times in the learner's own time zone, so "7pm" means 7pm where they are, in summer time and winter time. */

export interface Local { y: number; m: number; d: number; h: number; min: number; dow: number; date: string }

const cache = new Map<string, Intl.DateTimeFormat>();
function format(tz: string): Intl.DateTimeFormat {
  let f = cache.get(tz);
  if (!f) cache.set(tz, (f = new Intl.DateTimeFormat("en-US", { timeZone: tz, hourCycle: "h23", year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric", weekday: "short" })));
  return f;
}

export const validZone = (tz: unknown): tz is string => {
  if (typeof tz !== "string" || tz.length < 1 || tz.length > 64) return false;
  try { format(tz); return true; } catch { return false; }
};

const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

/** What the clock on the wall says in `tz` at the moment `ms`. */
export function local(ms: number, tz: string): Local {
  const v: Record<string, string> = {};
  for (const p of format(tz).formatToParts(new Date(ms))) v[p.type] = p.value;
  const [y, m, d] = [Number(v.year), Number(v.month), Number(v.day)];
  return { y, m, d, h: Number(v.hour) % 24, min: Number(v.minute), dow: DAYS.indexOf(v.weekday!), date: `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}` };
}

/** How far the wall clock in `tz` is ahead of UTC at `ms`, in milliseconds. */
const offset = (ms: number, tz: string): number => {
  const l = local(ms, tz);
  return Date.UTC(l.y, l.m - 1, l.d, l.h, l.min) - Math.floor(ms / 60_000) * 60_000;
};

/**
 * The moment the wall clock in `tz` shows this date and time. A time the clocks skip (spring forward) lands on the same
 * wall time an hour later; a time that happens twice (fall back) is the first of the two.
 */
export function at(y: number, m: number, d: number, h: number, min: number, tz: string): number {
  const guess = Date.UTC(y, m - 1, d, h, min);
  let t = guess - offset(guess, tz);
  const again = guess - offset(t, tz);
  if (again !== t) {
    const l = local(again, tz);
    if (l.h === h && l.min === min) t = Math.min(t, again);
    else t = Math.max(t, again);
  }
  return t;
}

/** The next time after `now` that the clock in `tz` reads `hour:minute` on one of `days` (0 is Sunday). */
export function nextAt(now: number, tz: string, hour: number, minute: number, days: number[]): number | undefined {
  const today = local(now, tz);
  for (let ahead = 0; ahead <= 8; ahead++) {
    const day = new Date(Date.UTC(today.y, today.m - 1, today.d + ahead));
    if (!days.includes(day.getUTCDay())) continue;
    const t = at(day.getUTCFullYear(), day.getUTCMonth() + 1, day.getUTCDate(), hour, minute, tz);
    if (t > now) return t;
  }
  return undefined;
}

/** A week number that is the same for everyone in the same week, for keeping one summary per week. */
export function weekOf(ms: number, tz: string): string {
  const l = local(ms, tz);
  const monday = new Date(Date.UTC(l.y, l.m - 1, l.d - ((l.dow + 6) % 7)));
  return monday.toISOString().slice(0, 10);
}
