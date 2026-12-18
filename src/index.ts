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
 */
import { merge, parseProgress } from "./merge.ts";
import { code as newCode, hmac, same, sha256, token as newToken, uid } from "./crypto.ts";
import { hit } from "./limits.ts";
import { cloudflare, type Mailer } from "./mail.ts";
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

export default {
  fetch: (request: Request, env: Env, ctx: Context) => handle(request, env, ctx),
};

export async function handle(request: Request, env: Env, _ctx: Context, deps: Deps = {}): Promise<Response> {
  const origin = request.headers.get("Origin");
  const allowed = !!origin && env.ORIGINS.split(",").map((o) => o.trim()).includes(origin);
  const headers: Record<string, string> = {
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
    Vary: "Origin",
    ...(allowed ? { "Access-Control-Allow-Origin": origin!, "Access-Control-Allow-Headers": "Authorization, Content-Type", "Access-Control-Allow-Methods": "GET, PUT, POST, DELETE, OPTIONS", "Access-Control-Max-Age": "86400" } : {}),
  };
  const reply = (status: number, body?: unknown, extra: Record<string, string> = {}) =>
    new Response(body === undefined ? null : JSON.stringify(body), { status, headers: { ...headers, ...(body === undefined ? {} : { "Content-Type": "application/json" }), ...extra } });
  if (request.method === "OPTIONS") return reply(204);

  const now = Math.floor((deps.now?.() ?? Date.now()) / 1000);
  const url = new URL(request.url);
  const mailer = deps.mailer ?? cloudflare(env.EMAIL, env.FROM);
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
      await mailer.send(email, code, CODE_MINUTES);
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
    await env.DB.prepare("INSERT INTO accounts (id, email, created_at) VALUES (?, ?, ?) ON CONFLICT(email) DO NOTHING").bind(uid(), email, now).run();
    const account = await env.DB.prepare("SELECT id FROM accounts WHERE email = ?").bind(email).first<{ id: string }>();
    const secret = newToken();
    await env.DB.prepare("INSERT INTO devices (id, account_id, token_hash, created_at, last_seen) VALUES (?, ?, ?, ?, ?)").bind(uid(), account!.id, await sha256(secret), now, now).run();
    return reply(200, { token: secret, email });
  }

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
    for (let turn = 0; turn < 5; turn++) {
      const row = await env.DB.prepare("SELECT data, version FROM progress WHERE account_id = ?").bind(who.account_id).first<{ data: string; version: number }>();
      const held = row ? parseProgress(JSON.parse(row.data)) : undefined;
      const merged = held ? merge(held, incoming) : incoming;
      const data = JSON.stringify(merged);
      const done = row
        ? await env.DB.prepare("UPDATE progress SET data = ?, updated_at = ?, version = version + 1 WHERE account_id = ? AND version = ?").bind(data, now, who.account_id, row.version).run()
        : await env.DB.prepare("INSERT INTO progress (account_id, data, updated_at, version) VALUES (?, ?, ?, 0) ON CONFLICT(account_id) DO NOTHING").bind(who.account_id, data, now).run();
      if (done.meta.changes === 1) return reply(200, { progress: merged });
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
      env.DB.prepare("DELETE FROM progress WHERE account_id = ?").bind(who.account_id),
      env.DB.prepare("DELETE FROM devices WHERE account_id = ?").bind(who.account_id),
      env.DB.prepare("DELETE FROM accounts WHERE id = ?").bind(who.account_id),
      ...(mine ? [env.DB.prepare("DELETE FROM codes WHERE key = ?").bind(await hmac(env.KEY, `email:${mine.email}`))] : []),
    ]);
    return reply(204);
  }

  return reply(404, { error: "not-found" });
}
