/**
 * Velosiren sync: sign in with an emailed code, and keep one copy of a learner's progress that every phone and laptop
 * they sign in on shares. It holds an email address and a progress file, and nothing else. The SQL people type never
 * comes here.
 *
 * POST   /v1/code      {email, turnstile?}  Emails a six-digit code. Never says whether the address has an account.
 * POST   /v1/verify    {email, code}        Trades the code for this device's token. Creates the account the first time.
 * GET    /v1/progress                       The saved progress.
 * PUT    /v1/progress  {progress}           Merges this device's progress into the saved copy and answers with the result.
 * POST   /v1/signout                        Signs this device out.
 * DELETE /v1/account                        Deletes the account, its devices and its progress.
 * GET    /v1/me                             The profile: username, display name, preferences, time zone.
 * PATCH  /v1/me        {displayName?, prefs?, timezone?}
 * GET    /v1/devices, DELETE /v1/devices/:id, POST /v1/signout-all
 * POST   /v1/email/change {email, turnstile?}  Sends a code to the new address.   POST /v1/email/verify {code}
 * GET    /v1/export                         Everything held about the account, as JSON.
 * GET/POST /v1/unsubscribe?t=  /v1/revert?t=  /v1/secure?t=   Pages that links in emails open.
 */
import { merge, parseProgress } from "./merge.ts";
import { code as newCode, hmac, same, sha256, token as newToken, uid } from "./crypto.ts";
import { hit } from "./limits.ts";
import { cloudflare, type Mailer } from "./mail.ts";
import { compose } from "./email/templates.ts";
import { label as deviceLabel } from "./device.ts";
import { crossed, parseDigest } from "./digest.ts";
import { displayName as cleanName, username as newUsername } from "./names.ts";
import { dispatch, enqueue, tidy } from "./outbox.ts";
import { page } from "./pages.ts";
import { plan } from "./planner.ts";
import { patchPrefs, type Prefs } from "./prefs.ts";
import { COLUMNS, prefsOf, reschedule, type Account } from "./profile.ts";
import { validZone } from "./time.ts";
import { readSecure, readUnsub, secureToken } from "./tokens.ts";
import type { Context, Env } from "./types.ts";

const CODE_MINUTES = 10;
const MOST_TRIES = 5;
const YEAR = 365 * 86_400;
const BODY_LIMIT = 200_000;

export interface Deps {
  mailer?: Mailer;
  now?: () => number;
  fetch?: typeof fetch;
}

const EMAIL = /^[^\s@<>(),;:"\\[\]]+@[^\s@<>(),;:"\\[\]]+\.[^\s@<>(),;:"\\[\]]+$/;
export const normalise = (raw: unknown): string | undefined => {
  if (typeof raw !== "string") return undefined;
  const e = raw.trim().toLowerCase();
  return e.length >= 6 && e.length <= 254 && EMAIL.test(e) && !e.includes("..") ? e : undefined;
};

const NAMES: Record<string, string> = { reminders: "practice reminders", weekly: "the weekly summary", milestones: "milestone notes", comeback: "notes after a break", news: "news about Velosiren", all: "learning emails" };

export default {
  fetch: (request: Request, env: Env, ctx: Context) => handle(request, env, ctx),
  /** Every five minutes: write the emails that have come due, then send what is waiting. */
  scheduled: (_event: unknown, env: Env, ctx: Context) => ctx.waitUntil(tick(env)),
};

export async function tick(env: Env, deps: Deps = {}): Promise<{ sent: number; planned: number }> {
  const now = Math.floor((deps.now?.() ?? Date.now()) / 1000);
  const site = siteOf(env);
  const planned = await plan(env.DB, now);
  const out = await dispatch(env.DB, deps.mailer ?? cloudflare(env.EMAIL, env.FROM, env.REPLY_TO), { site, api: apiOf(site), key: env.KEY }, now);
  if (now % 3600 < 300) await tidy(env.DB, now);
  return { sent: out.sent, planned: planned.reminders + planned.weeklies + planned.comebacks };
}

const siteOf = (env: Env) => (env.SITE ?? env.ORIGINS.split(",")[0]!).trim().replace(/\/$/, "");
const apiOf = (site: string) => site.replace("://", "://api.");

export async function handle(request: Request, env: Env, ctx: Context, deps: Deps = {}): Promise<Response> {
  const origin = request.headers.get("Origin");
  const allowed = !!origin && env.ORIGINS.split(",").map((o) => o.trim()).includes(origin);
  const headers: Record<string, string> = {
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
    Vary: "Origin",
    ...(allowed ? { "Access-Control-Allow-Origin": origin!, "Access-Control-Allow-Headers": "Authorization, Content-Type", "Access-Control-Allow-Methods": "GET, PUT, POST, PATCH, DELETE, OPTIONS", "Access-Control-Max-Age": "86400" } : {}),
  };
  const reply = (status: number, body?: unknown, extra: Record<string, string> = {}) =>
    new Response(body === undefined ? null : JSON.stringify(body), { status, headers: { ...headers, ...(body === undefined ? {} : { "Content-Type": "application/json" }), ...extra } });
  if (request.method === "OPTIONS") return reply(204);

  const now = Math.floor((deps.now?.() ?? Date.now()) / 1000);
  const url = new URL(request.url);
  const mailer = deps.mailer ?? cloudflare(env.EMAIL, env.FROM, env.REPLY_TO);
  const site = siteOf(env);
  const setup = { site, api: apiOf(site), key: env.KEY };
  /** Sends what has just been written, without making the learner wait for it. The next cron run catches anything this misses. */
  const flush = () => ctx.waitUntil(dispatch(env.DB, mailer, setup, now).catch((e) => console.error("flush", (e as { code?: string }).code ?? "unknown")));
  const html = (status: number, markup: string) => new Response(markup, { status, headers: { ...headers, "Content-Type": "text/html; charset=utf-8", "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'", "Referrer-Policy": "no-referrer" } });
  const ip = await hmac(env.KEY, `ip:${request.headers.get("CF-Connecting-IP") ?? "unknown"}`);
  const slow = (retry: number) => reply(429, { error: "slow", retry }, { "Retry-After": String(retry) });

  const body = async (): Promise<Record<string, unknown> | undefined> => {
    const text = await request.text();
    if (text.length > BODY_LIMIT) return undefined;
    try {
      const v = JSON.parse(text) as unknown;
      return typeof v === "object" && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : undefined;
    } catch {
      return undefined;
    }
  };

  // Who is asking: the device whose token came with the request.
  const device = async () => {
    const m = /^Bearer ([A-Za-z0-9_-]{20,100})$/.exec(request.headers.get("Authorization") ?? "");
    if (!m) return undefined;
    const row = await env.DB.prepare("SELECT id, account_id, last_seen FROM devices WHERE token_hash = ?").bind(await sha256(m[1]!)).first<{ id: string; account_id: string; last_seen: number }>();
    if (!row) return undefined;
    if (now - row.last_seen > YEAR) {
      await env.DB.prepare("DELETE FROM devices WHERE id = ?").bind(row.id).run();
      return undefined;
    }
    if (now - row.last_seen > 3600) await env.DB.prepare("UPDATE devices SET last_seen = ? WHERE id = ?").bind(now, row.id).run();
    return row;
  };

  /** Gives an account its username the first time it needs one. Two learners cannot share one: the column is unique and a clash tries again. */
  const ensureUsername = async (a: Account): Promise<string> => {
    if (a.username) return a.username;
    for (let attempt = 0; attempt < 40; attempt++) {
      const u = newUsername(attempt);
      try {
        const r = await env.DB.prepare("UPDATE accounts SET username = ? WHERE id = ? AND username IS NULL").bind(u, a.id).run();
        if (r.meta.changes === 1) return u;
        break;
      } catch { /* taken: try another */ }
    }
    return (await env.DB.prepare("SELECT username FROM accounts WHERE id = ?").bind(a.id).first<{ username: string }>())!.username;
  };

  /** A link in an email that arrives without a sign-in: it shows a page, and only the button on that page does anything. */
  const linkPages = async (): Promise<Response | undefined> => {
    const t = url.searchParams.get("t") ?? "";
    const act = request.method === "POST";
    if (url.pathname === "/v1/unsubscribe" && (act || request.method === "GET")) {
      const u = await readUnsub(env.KEY, t);
      if (!u) return html(400, page({ title: "This link does not work", text: "It may be cut short or out of date. You can change what we email you on your account page.", link: { label: "Open your account", href: `${site}/#/account` } }));
      if (!act) return html(200, page({ title: "Stop these emails?", text: u.category === "all" ? "You will stop getting reminders, weekly summaries and other learning emails. Sign-in codes and security messages still arrive, since you need those." : `You will stop getting ${NAMES[u.category]}. You can turn them back on any time on your account page.`, button: { label: "Stop these emails", action: `${url.pathname}?t=${encodeURIComponent(t)}` } }));
      const row = await env.DB.prepare(`SELECT ${COLUMNS} FROM accounts WHERE id = ?`).bind(u.accountId).first<Account>();
      if (row) {
        const p = prefsOf(row);
        const off: Partial<Prefs> = u.category === "all" ? { weekly: false, milestones: false, comeback: false, news: false } : u.category === "reminders" ? {} : { [u.category]: false };
        const next = patchPrefs(p, { ...off, ...(u.category === "reminders" || u.category === "all" ? { remind: { on: false } } : {}) }) ?? p;
        await env.DB.prepare("UPDATE accounts SET prefs = ? WHERE id = ?").bind(JSON.stringify(next), row.id).run();
        await reschedule(env.DB, { id: row.id, prefs: JSON.stringify(next), timezone: row.timezone }, now);
      }
      // A mail app's one-tap unsubscribe posts and wants no page, and gets none.
      if ((request.headers.get("Content-Type") ?? "").includes("x-www-form-urlencoded") && !request.headers.get("Accept")?.includes("text/html")) return new Response(null, { status: 204, headers });
      return html(200, page({ title: "Done", text: "You will not get those emails again.", link: { label: "Back to Velosiren", href: site } }));
    }
    if (url.pathname === "/v1/secure" && (act || request.method === "GET")) {
      const id = await readSecure(env.KEY, t, now);
      if (!id) return html(400, page({ title: "This link has expired", text: "These links work for 7 days. If you are worried about your account, sign in and sign out everywhere from your account page.", link: { label: "Open your account", href: `${site}/#/account` } }));
      if (!act) return html(200, page({ title: "Sign out everywhere?", text: "Every phone and laptop signed in to your account will be signed out. Your progress stays saved, and you can sign in again with a new code.", button: { label: "Sign out everywhere", action: `${url.pathname}?t=${encodeURIComponent(t)}` } }));
      await signOutAll(id);
      return html(200, page({ title: "Signed out everywhere", text: "All devices are signed out. Sign in again whenever you like.", link: { label: "Back to Velosiren", href: site } }));
    }
    if (url.pathname === "/v1/revert" && (act || request.method === "GET")) {
      const row = await env.DB.prepare("SELECT account_id, old_email, expires_at FROM reverts WHERE token_hash = ?").bind(await sha256(t)).first<{ account_id: string; old_email: string; expires_at: number }>();
      if (!row || row.expires_at < now) return html(400, page({ title: "This link has expired", text: "An address change can be undone for 7 days. If you are worried about your account, sign in and look at your devices and email on the account page.", link: { label: "Back to Velosiren", href: site } }));
      if (!act) return html(200, page({ title: "Undo the email change?", text: `Your account will go back to ${row.old_email}, and every device will be signed out.`, button: { label: "Undo the change", action: `${url.pathname}?t=${encodeURIComponent(t)}` } }));
      try {
        await env.DB.prepare("UPDATE accounts SET email = ? WHERE id = ?").bind(row.old_email, row.account_id).run();
      } catch {
        return html(409, page({ title: "We cannot undo this", text: "That address has since been used for another account. Sign in with a new code to your current address, or change the address from your account page." }));
      }
      await env.DB.batch([env.DB.prepare("DELETE FROM reverts WHERE account_id = ?").bind(row.account_id), env.DB.prepare("DELETE FROM email_changes WHERE account_id = ?").bind(row.account_id)]);
      await signOutAll(row.account_id);
      return html(200, page({ title: "Your address is back", text: `Your account uses ${row.old_email} again, and every device is signed out. Sign in with a new code.`, link: { label: "Back to Velosiren", href: site } }));
    }
    return undefined;
  };
  const milestones = async (accountId: string, before: number, after: number, was: ReturnType<typeof parseDigest>, now_: ReturnType<typeof parseDigest>, _p: unknown) => {
    const a = await env.DB.prepare(`SELECT ${COLUMNS} FROM accounts WHERE id = ?`).bind(accountId).first<Account>();
    if (!a || a.paused || !prefsOf(a).milestones) return;
    const stage = was && now_ ? now_.stages.find((s) => !was.stages.includes(s)) : undefined;
    const round = crossed(before, after);
    if (!stage && !round) return;
    const next = now_?.next ?? was?.next;
    const total = now_?.total ?? was?.total ?? after;
    await enqueue(env.DB, { accountId, to: a.email, mail: { kind: "milestone", name: a.display_name ?? "", solved: after, total, stage, next }, dedupe: stage ? `milestone:${accountId}:stage:${stage}` : `milestone:${accountId}:${round}`, after: now + 30, now });
    flush();
  };
  const signOutAll = async (accountId: string) => { await env.DB.prepare("DELETE FROM devices WHERE account_id = ?").bind(accountId).run(); };

  if (url.pathname === "/v1/code" && request.method === "POST") {
    const b = await body();
    const email = normalise(b?.email);
    if (!email) return reply(400, { error: "email" });
    const own = await hmac(env.KEY, `email:${email}`);
    // Asking for codes is rationed by address and by network, so this cannot be used to fill someone's inbox.
    for (const [key, most, seconds] of [[`code:ip:${ip}`, 15, 3600], [`code:email:${own}`, 3, 900], [`code:day:${own}`, 8, 86_400]] as const) {
      const r = await hit(env.DB, key, most, seconds, now);
      if (!r.ok) return slow(r.retry);
    }
    if (env.TURNSTILE_SECRET) {
      const passed = await (async () => {
        if (typeof b?.turnstile !== "string" || !b.turnstile) return false;
        const form = new URLSearchParams({ secret: env.TURNSTILE_SECRET!, response: b.turnstile });
        const res = await (deps.fetch ?? fetch)("https://challenges.cloudflare.com/turnstile/v0/siteverify", { method: "POST", body: form }).catch(() => undefined);
        return !!res && ((await res.json().catch(() => ({}))) as { success?: boolean }).success === true;
      })();
      if (!passed) return reply(400, { error: "check" });
    }
    await env.DB.batch([
      env.DB.prepare("DELETE FROM codes WHERE expires_at < ?").bind(now),
      env.DB.prepare("DELETE FROM limits WHERE reset_at < ?").bind(now),
    ]);
    const code = newCode();
    await env.DB.prepare("INSERT INTO codes (key, hash, expires_at, tries) VALUES (?1, ?2, ?3, 0) ON CONFLICT(key) DO UPDATE SET hash = ?2, expires_at = ?3, tries = 0")
      .bind(own, await hmac(env.KEY, `code:${email}:${code}`), now + CODE_MINUTES * 60).run();
    try {
      const made = await compose({ kind: "code", code, minutes: CODE_MINUTES }, setup);
      await mailer.send({ to: email, subject: made.subject, text: made.text, html: made.html, headers: made.headers });
    } catch (e) {
      // Only the reason is logged, never the address.
      console.error("mail failed", (e as { code?: string }).code ?? "unknown");
      await env.DB.prepare("DELETE FROM codes WHERE key = ?").bind(own).run();
      return reply(502, { error: "mail" });
    }
    return reply(202, { ok: true, minutes: CODE_MINUTES });
  }

  if (url.pathname === "/v1/verify" && request.method === "POST") {
    const b = await body();
    const email = normalise(b?.email);
    const given = typeof b?.code === "string" ? b.code.replace(/\s/g, "") : "";
    if (!email || !/^\d{6}$/.test(given)) return reply(400, { error: "code" });
    const own = await hmac(env.KEY, `email:${email}`);
    for (const [key, most, seconds] of [[`verify:ip:${ip}`, 40, 3600], [`verify:email:${own}`, 12, 3600]] as const) {
      const r = await hit(env.DB, key, most, seconds, now);
      if (!r.ok) return slow(r.retry);
    }
    const row = await env.DB.prepare("SELECT hash, expires_at, tries FROM codes WHERE key = ?").bind(own).first<{ hash: string; expires_at: number; tries: number }>();
    // No code, an old one, a used-up one and a wrong one all look the same from outside.
    if (!row || row.expires_at < now || row.tries >= MOST_TRIES) return reply(400, { error: "code" });
    if (!same(row.hash, await hmac(env.KEY, `code:${email}:${given}`))) {
      await env.DB.prepare("UPDATE codes SET tries = tries + 1 WHERE key = ?").bind(own).run();
      return reply(400, { error: "code" });
    }
    const gone = await env.DB.prepare("DELETE FROM codes WHERE key = ?").bind(own).run();
    // Two requests with the same right code: only the first to delete it gets in.
    if (gone.meta.changes !== 1) return reply(400, { error: "code" });
    const tz = validZone(b?.timezone) ? (b!.timezone as string) : "UTC";
    const fresh = await env.DB.prepare("INSERT INTO accounts (id, email, created_at, timezone, last_active) VALUES (?, ?, ?, ?, ?) ON CONFLICT(email) DO NOTHING").bind(uid(), email, now, tz, now).run();
    const account = await env.DB.prepare(`SELECT ${COLUMNS} FROM accounts WHERE email = ?`).bind(email).first<Account>();
    await ensureUsername(account!);
    const secret = newToken();
    const kind = deviceLabel(request.headers.get("User-Agent"));
    const country = request.headers.get("CF-IPCountry");
    const known = await env.DB.prepare("SELECT 1 AS x FROM devices WHERE account_id = ? AND label = ? LIMIT 1").bind(account!.id, kind).first();
    const deviceId = uid();
    await env.DB.prepare("INSERT INTO devices (id, account_id, token_hash, created_at, last_seen, label, country) VALUES (?, ?, ?, ?, ?, ?, ?)").bind(deviceId, account!.id, await sha256(secret), now, now, kind, country && country !== "XX" ? country : null).run();
    await env.DB.prepare("UPDATE accounts SET last_active = ?, comeback_sent = 0 WHERE id = ?").bind(now, account!.id).run();
    if (fresh.meta.changes === 1) {
      await reschedule(env.DB, { id: account!.id, prefs: account!.prefs, timezone: tz }, now);
      // A minute later, so the first save from this device has landed and the welcome can say where they are.
      await enqueue(env.DB, { accountId: account!.id, to: email, mail: { kind: "welcome", name: "", solved: 0, total: 0 }, dedupe: `welcome:${account!.id}`, after: now + 60, now });
    } else if (!known) {
      const expires = now + 7 * 86_400;
      await enqueue(env.DB, { accountId: account!.id, to: email, mail: { kind: "new-device", name: account!.display_name ?? "", device: kind, country: country ?? undefined, at: now * 1000, tz: account!.timezone, secure: await secureToken(env.KEY, account!.id, expires) }, dedupe: `device:${deviceId}`, now });
    }
    flush();
    return reply(200, { token: secret, email });
  }

  const page_ = await linkPages();
  if (page_) return page_;

  const who = await device();
  if (!who) return reply(401, { error: "signed-out" });

  if (url.pathname === "/v1/progress" && request.method === "GET") {
    const row = await env.DB.prepare("SELECT data FROM progress WHERE account_id = ?").bind(who.account_id).first<{ data: string }>();
    return reply(200, { progress: row ? (parseProgress(JSON.parse(row.data)) ?? null) : null });
  }

  if (url.pathname === "/v1/progress" && request.method === "PUT") {
    const b = await body();
    const incoming = parseProgress(b?.progress);
    if (!incoming) return reply(400, { error: "progress" });
    const r = await hit(env.DB, `put:${who.account_id}`, 120, 3600, now);
    if (!r.ok) return slow(r.retry);
    // Two devices may save at the same moment. Each save only goes in if nobody saved since it was read, else it reads again.
    const digest = parseDigest(b?.digest);
    for (let turn = 0; turn < 5; turn++) {
      const row = await env.DB.prepare("SELECT data, version, digest FROM progress WHERE account_id = ?").bind(who.account_id).first<{ data: string; version: number; digest: string | null }>();
      const held = row ? parseProgress(JSON.parse(row.data)) : undefined;
      const merged = held ? merge(held, incoming) : incoming;
      const data = JSON.stringify(merged);
      const done = row
        ? await env.DB.prepare("UPDATE progress SET data = ?, updated_at = ?, version = version + 1, digest = COALESCE(?, digest) WHERE account_id = ? AND version = ?").bind(data, now, digest ? JSON.stringify(digest) : null, who.account_id, row.version).run()
        : await env.DB.prepare("INSERT INTO progress (account_id, data, updated_at, version, digest) VALUES (?, ?, ?, 0, ?) ON CONFLICT(account_id) DO NOTHING").bind(who.account_id, data, now, digest ? JSON.stringify(digest) : null).run();
      if (done.meta.changes === 1) {
        await env.DB.prepare("UPDATE accounts SET last_active = ?, comeback_sent = 0 WHERE id = ?").bind(now, who.account_id).run();
        // Only a save that follows an earlier one can mark a milestone: the first save from a new device is a history, not a feat.
        if (held) await milestones(who.account_id, Object.keys(held.solved).length, Object.keys(merged.solved).length, row?.digest ? parseDigest(JSON.parse(row.digest)) : undefined, digest, merged);
        return reply(200, { progress: merged });
      }
    }
    return reply(409, { error: "busy" });
  }

  if (url.pathname === "/v1/signout" && request.method === "POST") {
    await env.DB.prepare("DELETE FROM devices WHERE id = ?").bind(who.id).run();
    return reply(204);
  }

  if (url.pathname === "/v1/account" && request.method === "DELETE") {
    const mine = await env.DB.prepare("SELECT email FROM accounts WHERE id = ?").bind(who.account_id).first<{ email: string }>();
    await env.DB.batch([
      env.DB.prepare("DELETE FROM outbox WHERE account_id = ? AND status != 'sending'").bind(who.account_id),
      env.DB.prepare("DELETE FROM progress WHERE account_id = ?").bind(who.account_id),
      env.DB.prepare("DELETE FROM devices WHERE account_id = ?").bind(who.account_id),
      env.DB.prepare("DELETE FROM email_changes WHERE account_id = ?").bind(who.account_id),
      env.DB.prepare("DELETE FROM reverts WHERE account_id = ?").bind(who.account_id),
      env.DB.prepare("DELETE FROM accounts WHERE id = ?").bind(who.account_id),
      ...(mine ? [env.DB.prepare("DELETE FROM codes WHERE key = ?").bind(await hmac(env.KEY, `email:${mine.email}`))] : []),
    ]);
    // The one email left to send names no account: it is a goodbye to an address we no longer hold anything about.
    if (mine) {
      await enqueue(env.DB, { accountId: null, to: mine.email, mail: { kind: "account-deleted" }, dedupe: `deleted:${who.account_id}`, now });
      flush();
    }
    return reply(204);
  }

  const mine = async () => (await env.DB.prepare(`SELECT ${COLUMNS} FROM accounts WHERE id = ?`).bind(who.account_id).first<Account>())!;
  const profile = async (a: Account) => {
    const username = await ensureUsername(a);
    return { email: a.email, username, displayName: a.display_name, prefs: prefsOf(a), timezone: a.timezone, createdAt: a.created_at, device: who.id };
  };

  if (url.pathname === "/v1/me" && request.method === "GET") {
    const a = await mine();
    // Accounts made before profiles existed are given their schedule the first time they look.
    if (!a.username) await reschedule(env.DB, a, now);
    return reply(200, await profile(a));
  }

  if (url.pathname === "/v1/me" && request.method === "PATCH") {
    const b = await body();
    if (!b) return reply(400, { error: "body" });
    const a = await mine();
    let name = a.display_name, tz = a.timezone, prefs = prefsOf(a);
    if ("displayName" in b) {
      const n = cleanName(b.displayName);
      if (n === undefined) return reply(400, { error: "name" });
      name = n;
    }
    if ("timezone" in b) {
      if (!validZone(b.timezone)) return reply(400, { error: "timezone" });
      tz = b.timezone;
    }
    if ("prefs" in b) {
      const next = patchPrefs(prefs, b.prefs);
      if (!next) return reply(400, { error: "prefs" });
      prefs = next;
    }
    const r = await hit(env.DB, `me:${who.account_id}`, 60, 3600, now);
    if (!r.ok) return slow(r.retry);
    await env.DB.prepare("UPDATE accounts SET display_name = ?, timezone = ?, prefs = ? WHERE id = ?").bind(name, tz, JSON.stringify(prefs), a.id).run();
    const after = { ...a, display_name: name, timezone: tz, prefs: JSON.stringify(prefs) };
    await reschedule(env.DB, after, now);
    return reply(200, await profile(after));
  }

  if (url.pathname === "/v1/devices" && request.method === "GET") {
    const rows = (await env.DB.prepare("SELECT id, label, country, created_at, last_seen FROM devices WHERE account_id = ? ORDER BY last_seen DESC").bind(who.account_id).all<{ id: string; label: string; country: string | null; created_at: number; last_seen: number }>()).results;
    return reply(200, { devices: rows.map((d) => ({ id: d.id, label: d.label, country: d.country, createdAt: d.created_at, lastSeen: d.last_seen, current: d.id === who.id })) });
  }

  const gone = /^\/v1\/devices\/([0-9a-f-]{36})$/.exec(url.pathname);
  if (gone && request.method === "DELETE") {
    await env.DB.prepare("DELETE FROM devices WHERE id = ? AND account_id = ?").bind(gone[1], who.account_id).run();
    return reply(204);
  }

  if (url.pathname === "/v1/signout-all" && request.method === "POST") {
    const a = await mine();
    await signOutAll(a.id);
    await enqueue(env.DB, { accountId: a.id, to: a.email, mail: { kind: "signed-out-everywhere", name: a.display_name ?? "" }, dedupe: `out-all:${a.id}:${now}`, now });
    flush();
    return reply(204);
  }

  if (url.pathname === "/v1/email/change" && request.method === "POST") {
    const b = await body();
    const email = normalise(b?.email);
    if (!email) return reply(400, { error: "email" });
    const a = await mine();
    if (email === a.email) return reply(400, { error: "same" });
    const own = await hmac(env.KEY, `email:${email}`);
    for (const [key, most, seconds] of [[`change:ip:${ip}`, 15, 3600], [`change:acct:${a.id}`, 5, 3600], [`code:email:${own}`, 3, 900]] as const) {
      const r = await hit(env.DB, key, most, seconds, now);
      if (!r.ok) return slow(r.retry);
    }
    const c = newCode();
    await env.DB.prepare("INSERT INTO email_changes (account_id, new_email, hash, expires_at, tries) VALUES (?1, ?2, ?3, ?4, 0) ON CONFLICT(account_id) DO UPDATE SET new_email = ?2, hash = ?3, expires_at = ?4, tries = 0")
      .bind(a.id, email, await hmac(env.KEY, `change:${a.id}:${email}:${c}`), now + CODE_MINUTES * 60).run();
    try {
      // Whether or not the address already has an account, the code goes out. Whether it is taken is only said to someone who has proved they own it.
      const made = await compose({ kind: "email-code", name: a.display_name ?? "", code: c, minutes: CODE_MINUTES }, setup);
      await mailer.send({ to: email, subject: made.subject, text: made.text, html: made.html, headers: made.headers });
    } catch (e) {
      console.error("mail failed", (e as { code?: string }).code ?? "unknown");
      await env.DB.prepare("DELETE FROM email_changes WHERE account_id = ?").bind(a.id).run();
      return reply(502, { error: "mail" });
    }
    return reply(202, { ok: true, minutes: CODE_MINUTES });
  }

  if (url.pathname === "/v1/email/verify" && request.method === "POST") {
    const b = await body();
    const given = typeof b?.code === "string" ? b.code.replace(/\s/g, "") : "";
    if (!/^\d{6}$/.test(given)) return reply(400, { error: "code" });
    const r = await hit(env.DB, `change-verify:${who.account_id}`, 12, 3600, now);
    if (!r.ok) return slow(r.retry);
    const a = await mine();
    const row = await env.DB.prepare("SELECT new_email, hash, expires_at, tries FROM email_changes WHERE account_id = ?").bind(a.id).first<{ new_email: string; hash: string; expires_at: number; tries: number }>();
    if (!row || row.expires_at < now || row.tries >= MOST_TRIES) return reply(400, { error: "code" });
    if (!same(row.hash, await hmac(env.KEY, `change:${a.id}:${row.new_email}:${given}`))) {
      await env.DB.prepare("UPDATE email_changes SET tries = tries + 1 WHERE account_id = ?").bind(a.id).run();
      return reply(400, { error: "code" });
    }
    const used = await env.DB.prepare("DELETE FROM email_changes WHERE account_id = ?").bind(a.id).run();
    if (used.meta.changes !== 1) return reply(400, { error: "code" });
    try {
      await env.DB.prepare("UPDATE accounts SET email = ? WHERE id = ?").bind(row.new_email, a.id).run();
    } catch {
      return reply(409, { error: "unavailable" });
    }
    const undo = newToken();
    await env.DB.batch([
      env.DB.prepare("DELETE FROM reverts WHERE account_id = ?").bind(a.id),
      env.DB.prepare("INSERT INTO reverts (token_hash, account_id, old_email, expires_at) VALUES (?, ?, ?, ?)").bind(await sha256(undo), a.id, a.email, now + 7 * 86_400),
      // A sign-in code sent to the old address must not work now.
      env.DB.prepare("DELETE FROM codes WHERE key = ?").bind(await hmac(env.KEY, `email:${a.email}`)),
    ]);
    // The notice goes to the address that was on the account, since that is where someone who did not do this will see it.
    await enqueue(env.DB, { accountId: null, to: a.email, mail: { kind: "email-changed", name: a.display_name ?? "", newEmail: row.new_email, undo }, dedupe: `changed:${a.id}:${now}`, now });
    flush();
    return reply(200, await profile({ ...a, email: row.new_email }));
  }

  if (url.pathname === "/v1/export" && request.method === "GET") {
    const a = await mine();
    const saved = await env.DB.prepare("SELECT data, updated_at FROM progress WHERE account_id = ?").bind(a.id).first<{ data: string; updated_at: number }>();
    const devices = (await env.DB.prepare("SELECT label, country, created_at, last_seen FROM devices WHERE account_id = ?").bind(a.id).all()).results;
    return reply(200, { exportedAt: now, account: await profile(a), devices, progress: saved ? JSON.parse(saved.data) : null, progressSavedAt: saved?.updated_at ?? null }, { "Content-Disposition": 'attachment; filename="velosiren-export.json"' });
  }

  return reply(404, { error: "not-found" });
}
