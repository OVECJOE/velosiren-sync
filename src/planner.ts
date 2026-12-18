import { dueCount, lastWeek, solvedToday, streak, strongCount } from "./digest.ts";
import { enqueue, recent } from "./outbox.ts";
import { load } from "./state.ts";
import { COLUMNS, prefsOf, remindAt, weeklyAt, type Account } from "./profile.ts";
import { local, weekOf } from "./time.ts";
import type { Mail } from "./email/templates.ts";
import type { Database } from "./types.ts";

const DAY = 86_400;
/** At most this many reminders and come-back notes: one a day, four a week. */
const CAPS = [[DAY, 1], [7 * DAY, 4]] as const;
const BATCH = 200;
/** A reminder that is more than three hours late (the clocks changed, or nothing ran) is dropped, not sent at a silly time. */
const STALE = 3 * 3600;

const allowed = async (db: Database, id: string, now: number) => {
  for (const [span, most] of CAPS) if ((await recent(db, id, ["reminder", "comeback"], now - span)) >= most) return false;
  return true;
};

/**
 * Works out which learning emails are due and writes them to the outbox. It only looks at accounts whose next time has
 * come (an indexed column), so it costs what is due, not how many learners there are. Run every few minutes.
 */
export async function plan(db: Database, now: number): Promise<{ reminders: number; weeklies: number; comebacks: number }> {
  let reminders = 0, weeklies = 0, comebacks = 0;

  const due = await db.prepare(`SELECT ${COLUMNS} FROM accounts WHERE next_remind_at IS NOT NULL AND next_remind_at <= ? ORDER BY next_remind_at LIMIT ?`).bind(now, BATCH).all<Account>();
  for (const a of due.results) {
    const prefs = prefsOf(a);
    const late = await db.prepare("SELECT next_remind_at AS t FROM accounts WHERE id = ?").bind(a.id).first<{ t: number }>();
    const on = remindAt(prefs, a.timezone, now);
    // Reschedule first: if anything below fails, the learner is not written to twice.
    await db.prepare("UPDATE accounts SET next_remind_at = ? WHERE id = ?").bind(on, a.id).run();
    if (!prefs.remind.on || a.paused || !late || now - late.t > STALE) continue;
    const { p, digest } = await load(db, a.id);
    // They have already practised today: the reminder has done its job.
    if (solvedToday(p, a.timezone, now * 1000) || !(await allowed(db, a.id, now))) continue;
    const mail: Mail = {
      kind: "reminder", name: a.display_name ?? "", due: dueCount(p, now * 1000), next: digest?.next, streak: streak(p, a.timezone, now * 1000), goal: prefs.goal,
      solved: Object.keys(p.solved).length, total: digest?.total ?? Object.keys(p.solved).length, hour: prefs.remind.hour, minute: prefs.remind.minute, days: prefs.remind.days,
    };
    if (await enqueue(db, { accountId: a.id, to: a.email, mail, dedupe: `reminder:${a.id}:${local(now * 1000, a.timezone).date}`, now })) reminders++;
  }

  const weekly = await db.prepare(`SELECT ${COLUMNS} FROM accounts WHERE next_weekly_at IS NOT NULL AND next_weekly_at <= ? ORDER BY next_weekly_at LIMIT ?`).bind(now, BATCH).all<Account>();
  for (const a of weekly.results) {
    const prefs = prefsOf(a);
    const late = await db.prepare("SELECT next_weekly_at AS t FROM accounts WHERE id = ?").bind(a.id).first<{ t: number }>();
    await db.prepare("UPDATE accounts SET next_weekly_at = ? WHERE id = ?").bind(weeklyAt(prefs, a.timezone, now), a.id).run();
    if (!prefs.weekly || a.paused || !late || now - late.t > 12 * 3600) continue;
    const { p, digest } = await load(db, a.id);
    const solved = Object.keys(p.solved).length;
    // Nothing to say to someone who never played.
    if (solved === 0) continue;
    const days = lastWeek(p, a.timezone, now * 1000);
    const week = days.reduce((n, d) => n + d.n, 0);
    const mail: Mail = {
      kind: "weekly", name: a.display_name ?? "", days, week, active: days.filter((d) => d.n > 0).length, streak: streak(p, a.timezone, now * 1000), solved, total: digest?.total ?? solved,
      strong: strongCount(p), skills: Object.keys(p.skills).length, due: dueCount(p, now * 1000), next: digest?.next,
    };
    if (await enqueue(db, { accountId: a.id, to: a.email, mail, dedupe: `weekly:${a.id}:${weekOf(now * 1000, a.timezone)}`, now })) weeklies++;
  }

  // A note after seven quiet days and one more after twenty-one, and then none until they are back.
  const idle = await db
    .prepare(`SELECT ${COLUMNS}, comeback_sent AS sent FROM accounts WHERE paused = 0 AND last_active IS NOT NULL AND ((comeback_sent = 0 AND last_active <= ?1 - 7 * 86400) OR (comeback_sent = 1 AND last_active <= ?1 - 21 * 86400)) ORDER BY last_active LIMIT ?2`)
    .bind(now, BATCH)
    .all<Account & { sent: number }>();
  for (const a of idle.results) {
    const prefs = prefsOf(a);
    const hour = local(now * 1000, a.timezone).h;
    // Not in the middle of the night: it is tried again on a later run.
    if (hour < 9 || hour >= 20) continue;
    if (!prefs.comeback) continue;
    if (!(await allowed(db, a.id, now))) continue;
    const { p, digest } = await load(db, a.id);
    const solved = Object.keys(p.solved).length;
    if (solved === 0) { await db.prepare("UPDATE accounts SET comeback_sent = 2 WHERE id = ?").bind(a.id).run(); continue; }
    const step = (a.sent === 0 ? 1 : 2) as 1 | 2;
    const mail: Mail = { kind: "comeback", name: a.display_name ?? "", step, away: Math.floor((now - a.last_active!) / DAY), solved, total: digest?.total ?? solved, due: dueCount(p, now * 1000), next: digest?.next };
    if (await enqueue(db, { accountId: a.id, to: a.email, mail, dedupe: `comeback:${a.id}:${step}:${a.last_active}`, now })) {
      comebacks++;
      await db.prepare("UPDATE accounts SET comeback_sent = ? WHERE id = ?").bind(step, a.id).run();
    }
  }
  return { reminders, weeklies, comebacks };
}
