import { readPrefs, type Prefs } from "./prefs.ts";
import { nextAt, weekOf, local } from "./time.ts";
import type { Database } from "./types.ts";

export interface Account {
  id: string;
  email: string;
  username: string | null;
  display_name: string | null;
  prefs: string;
  timezone: string;
  created_at: number;
  last_active: number | null;
  paused: number;
}

export const COLUMNS = "id, email, username, display_name, prefs, timezone, created_at, last_active, paused";

export const prefsOf = (a: Pick<Account, "prefs">): Prefs => {
  try { return readPrefs(JSON.parse(a.prefs)); } catch { return readPrefs(undefined); }
};

/** When the next practice reminder is due, in seconds, or null if the learner has not asked for any. */
export function remindAt(prefs: Prefs, tz: string, nowSec: number): number | null {
  if (!prefs.remind.on) return null;
  const t = nextAt(nowSec * 1000, tz, prefs.remind.hour, prefs.remind.minute, prefs.remind.days);
  return t === undefined ? null : Math.floor(t / 1000);
}

/** The weekly summary goes out on Sunday at 6pm, wherever the learner is. */
export function weeklyAt(prefs: Prefs, tz: string, nowSec: number): number | null {
  if (!prefs.weekly) return null;
  const t = nextAt(nowSec * 1000, tz, 18, 0, [0]);
  return t === undefined ? null : Math.floor(t / 1000);
}

export async function reschedule(db: Database, a: Pick<Account, "id" | "prefs" | "timezone">, nowSec: number): Promise<void> {
  const prefs = prefsOf(a);
  await db.prepare("UPDATE accounts SET next_remind_at = ?, next_weekly_at = ? WHERE id = ?").bind(remindAt(prefs, a.timezone, nowSec), weeklyAt(prefs, a.timezone, nowSec), a.id).run();
}

export { weekOf, local };
