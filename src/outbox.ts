import { uid } from "./crypto.ts";
import { compose, isLearning, categoryOf, type Mail, type Setup } from "./email/templates.ts";
import type { Mailer } from "./mail.ts";
import { prefsOf, type Account } from "./profile.ts";
import { load } from "./state.ts";
import type { Database } from "./types.ts";

const DAY = 86_400;
/** Gives up on an email after this many failed tries. The waits between them double. */
const MOST_ATTEMPTS = 6;

/**
 * Writes an email down to be sent. It is written before it is sent, so a crash cannot lose it, and `dedupe` is unique,
 * so the same email can be asked for twice and goes out once.
 */
export async function enqueue(db: Database, o: { accountId: string | null; to: string; mail: Mail; dedupe: string; after?: number; now: number }): Promise<boolean> {
  const r = await db
    .prepare("INSERT INTO outbox (id, account_id, kind, to_email, data, dedupe_key, send_after, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(dedupe_key) DO NOTHING")
    .bind(uid(), o.accountId, o.mail.kind, o.to, JSON.stringify(o.mail), o.dedupe, o.after ?? o.now, o.now)
    .run();
  return r.meta.changes === 1;
}

interface Row { id: string; account_id: string | null; kind: Mail["kind"]; to_email: string; data: string; attempts: number }

/**
 * Sends what is due. Several workers may run this at once: each takes its emails with one statement, so no email is taken
 * twice, and one that was taken but never finished (a crash) is taken again after ten minutes.
 */
export async function dispatch(db: Database, mailer: Mailer, setup: Omit<Setup, "accountId">, now: number, limit = 40): Promise<{ sent: number; left: number }> {
  const rows = (
    await db
      .prepare(
        `UPDATE outbox SET status = 'sending', claimed_at = ?1, attempts = attempts + 1
         WHERE id IN (SELECT id FROM outbox WHERE (status = 'pending' AND send_after <= ?1) OR (status = 'sending' AND claimed_at < ?1 - 600) ORDER BY send_after LIMIT ?2)
         RETURNING id, account_id, kind, to_email, data, attempts`,
      )
      .bind(now, limit)
      .all<Row>()
  ).results;
  let sent = 0;
  const finish = (id: string, status: string, error?: string) =>
    db.prepare("UPDATE outbox SET status = ?1, error = ?2, sent_at = CASE WHEN ?1 = 'sent' THEN ?3 ELSE sent_at END, data = '{}' WHERE id = ?4").bind(status, error ?? null, now, id);
  let paused = false;
  for (const row of rows) {
    if (paused) {
      // The sending allowance is used up. Everything taken goes back, and nothing counts against it.
      await db.prepare("UPDATE outbox SET status = 'pending', attempts = attempts - 1, send_after = ? WHERE id = ?").bind(now + 3600, row.id).run();
      continue;
    }
    try {
      const mail = JSON.parse(row.data) as Mail;
      let account: Account | null = null;
      if (row.account_id) {
        account = await db.prepare("SELECT id, email, username, display_name, prefs, timezone, created_at, last_active, paused FROM accounts WHERE id = ?").bind(row.account_id).first<Account>();
        // The account was deleted, or the learner switched this kind off after it was written: it is not sent.
        if (!account) { await db.prepare("UPDATE outbox SET status = 'skipped', data = '{}' WHERE id = ?").bind(row.id).run(); continue; }
        if (isLearning(mail.kind)) {
          const cat = categoryOf(mail.kind)!;
          const p = prefsOf(account);
          const on = cat === "reminders" ? p.remind.on : cat === "weekly" ? p.weekly : cat === "milestones" ? p.milestones : cat === "comeback" ? p.comeback : false;
          if (!on || account.paused) { await db.prepare("UPDATE outbox SET status = 'skipped', data = '{}' WHERE id = ?").bind(row.id).run(); continue; }
        }
      }
      if (mail.kind === "welcome" && account) {
        // Filled in now, not when it was written, so it speaks of where they are after the first save.
        const { p, digest } = await load(db, account.id);
        mail.name = account.display_name ?? "";
        mail.solved = Object.keys(p.solved).length;
        mail.total = digest?.total ?? Math.max(mail.solved, 1);
        mail.next = digest?.next;
      }
      const made = await compose(mail, { ...setup, accountId: row.account_id ?? undefined });
      await mailer.send({ to: row.to_email, subject: made.subject, text: made.text, html: made.html, headers: made.headers });
      await finish(row.id, "sent").run();
      sent++;
    } catch (e) {
      const code = (e as { code?: string }).code ?? "unknown";
      // Only the reason is kept, never the address.
      console.error("outbox", row.kind, code);
      if (code === "E_RECIPIENT_SUPPRESSED") {
        // The address bounced or complained. Learning emails stop; security emails will still try, since they matter most.
        await finish(row.id, "suppressed", code).run();
        if (row.account_id) await db.prepare("UPDATE accounts SET paused = 1 WHERE id = ?").bind(row.account_id).run();
      } else if (code === "E_DAILY_LIMIT_EXCEEDED" || code === "E_RATE_LIMIT_EXCEEDED") {
        paused = true;
        await db.prepare("UPDATE outbox SET status = 'pending', attempts = attempts - 1, send_after = ?, error = ? WHERE id = ?").bind(now + (code === "E_DAILY_LIMIT_EXCEEDED" ? 3600 : 120), code, row.id).run();
      } else if (row.attempts >= MOST_ATTEMPTS || code === "E_HEADER_NOT_ALLOWED") {
        await finish(row.id, "failed", code).run();
      } else {
        await db.prepare("UPDATE outbox SET status = 'pending', error = ?, send_after = ? WHERE id = ?").bind(code, now + 60 * 2 ** row.attempts, row.id).run();
      }
    }
  }
  const left = await db.prepare("SELECT COUNT(*) AS n FROM outbox WHERE status = 'pending' AND send_after <= ?").bind(now).first<{ n: number }>();
  return { sent, left: left?.n ?? 0 };
}

/** Sent emails are kept for two weeks, so a question about one can be answered, and then forgotten. */
export async function tidy(db: Database, now: number): Promise<void> {
  await db.prepare("DELETE FROM outbox WHERE status IN ('sent','skipped','suppressed','failed') AND created_at < ?").bind(now - 14 * DAY).run();
}

/** How many learning emails of these kinds went out lately, for the cap on how often anyone is written to. */
export async function recent(db: Database, accountId: string, kinds: string[], since: number): Promise<number> {
  const marks = kinds.map(() => "?").join(",");
  const r = await db.prepare(`SELECT COUNT(*) AS n FROM outbox WHERE account_id = ? AND kind IN (${marks}) AND status IN ('pending','sending','sent') AND created_at >= ?`).bind(accountId, ...kinds, since).first<{ n: number }>();
  return r?.n ?? 0;
}
