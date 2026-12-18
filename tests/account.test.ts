import { beforeEach, describe, expect, test } from "bun:test";
import { handle, tick } from "../src/index.ts";
import type { Env } from "../src/types.ts";
import type { Mailer, Outgoing } from "../src/mail.ts";
import { fresh, type Progress } from "../src/progress.ts";
import { local, nextAt } from "../src/time.ts";
import { d1 } from "./d1.ts";

const ORIGIN = "https://velosiren.fyi";
let raw: ReturnType<typeof d1>["raw"];
let env: Env;
let clock = Date.UTC(2026, 5, 1, 9, 0);
let mails: Outgoing[] = [];
let fail: string | undefined;
const mailer: Mailer = {
  send: async (m) => {
    if (fail) throw Object.assign(new Error("no"), { code: fail });
    mails.push(m);
  },
};
let pending: Promise<unknown>[] = [];
const ctx = { waitUntil: (p: Promise<unknown>) => void pending.push(p) };
const deps = () => ({ mailer, now: () => clock });

beforeEach(() => {
  const made = d1();
  raw = made.raw;
  env = { DB: made.db, EMAIL: undefined as never, KEY: "test-key", ORIGINS: ORIGIN, FROM: "signin@velosiren.fyi" };
  clock = Date.UTC(2026, 5, 1, 9, 0);
  mails = [];
  fail = undefined;
});

let ipn = 10;
async function call(method: string, path: string, body?: unknown, extra: { token?: string; ua?: string; country?: string; form?: boolean } = {}) {
  const r = await handle(new Request(`https://api.velosiren.fyi${path}`, {
    method,
    headers: {
      Origin: ORIGIN, "CF-Connecting-IP": `9.9.9.${ipn++ % 200}`, "User-Agent": extra.ua ?? "Mozilla/5.0 (Linux; Android 14) Chrome/120 Mobile Safari/537.36",
      ...(extra.country ? { "CF-IPCountry": extra.country } : {}),
      ...(extra.form ? { "Content-Type": "application/x-www-form-urlencoded" } : { "Content-Type": "application/json" }),
      ...(extra.token ? { Authorization: `Bearer ${extra.token}` } : {}),
    },
    body: body === undefined ? undefined : extra.form ? String(body) : JSON.stringify(body),
  }), env, ctx, deps());
  const text = await r.text();
  await Promise.all(pending.splice(0));
  let json: any;
  try { json = text ? JSON.parse(text) : undefined; } catch { json = undefined; }
  return { status: r.status, body: json, text, headers: r.headers };
}
const lastCode = (to: string) => /^Your Velosiren code is (\d{6})$/.exec([...mails].reverse().find((m) => m.to === to && /code is/.test(m.subject))!.subject)![1]!;
async function signIn(email = "ada@example.com", extra: { ua?: string; country?: string; timezone?: string } = {}) {
  await call("POST", "/v1/code", { email });
  const r = await call("POST", "/v1/verify", { email, code: lastCode(email), timezone: extra.timezone }, extra);
  return r.body.token as string;
}
/** Sends what is waiting, as the five-minute run would. */
const run = async () => tick(env, deps());
const isReminder = (m: Outgoing) => !!m.headers?.["List-Unsubscribe"] && !/Your week|left off|last note|solved|finished/.test(m.subject);
const kinds = (to = "ada@example.com") => mails.filter((m) => m.to === to).map((m) => m.subject);
const solve = (n: number, at = clock): Progress => ({ ...fresh(), solved: Object.fromEntries(Array.from({ length: n }, (_, i) => [`m${i}`, { at: at - i * 1000, clean: true }])) });
const DIGEST = { total: 181, next: { id: "make-or", title: "Write the label" }, stages: [] as string[] };
const put = (token: string, p: Progress, digest = DIGEST) => call("PUT", "/v1/progress", { progress: p, digest }, { token });

describe("a new account", () => {
  test("gets a unique username, the first time they sign in", async () => {
    const t = await signIn();
    const me = await call("GET", "/v1/me", undefined, { token: t });
    expect(me.body.username).toMatch(/^[a-z]+-[a-z]+-\d{3}$/);
    expect(me.body.displayName).toBeNull();
    expect(me.body.email).toBe("ada@example.com");
    const other = await signIn("grace@example.com");
    expect((await call("GET", "/v1/me", undefined, { token: other })).body.username).not.toBe(me.body.username);
  });

  test("keeps the same username on every device", async () => {
    const a = await signIn();
    const b = await signIn();
    expect((await call("GET", "/v1/me", undefined, { token: b })).body.username).toBe((await call("GET", "/v1/me", undefined, { token: a })).body.username);
  });

  test("an account with no username yet is given one when it first looks", async () => {
    const t = await signIn();
    raw.run("UPDATE accounts SET username = NULL");
    expect((await call("GET", "/v1/me", undefined, { token: t })).body.username).toMatch(/-\d{3}$/);
  });

  test("a clash on username picks another", async () => {
    const a = await signIn("a@example.com");
    const ua = (await call("GET", "/v1/me", undefined, { token: a })).body.username;
    const b = await signIn("b@example.com");
    raw.run("UPDATE accounts SET username = NULL WHERE email = 'b@example.com'");
    expect((await call("GET", "/v1/me", undefined, { token: b })).body.username).not.toBe(ua);
  });

  test("is welcomed once, with where they are, a minute after the first save", async () => {
    const t = await signIn();
    await put(t, solve(3));
    await run();
    expect(kinds().filter((s) => /Welcome/.test(s))).toHaveLength(0);
    clock += 61_000;
    await run();
    await run();
    const w = mails.filter((m) => /Welcome/.test(m.subject));
    expect(w).toHaveLength(1);
    expect(w[0]!.text).toContain("3 of 181");
    expect(w[0]!.html).toContain("Write the label");
    expect(w[0]!.headers?.["List-Unsubscribe"]).toBeUndefined();
  });
});

describe("a new device", () => {
  test("is told about, once, and the first device is not", async () => {
    await signIn("ada@example.com", { ua: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15) Firefox/121.0" });
    await run();
    expect(kinds().some((s) => /New sign-in/.test(s))).toBe(false);
    clock += 120_000;
    await signIn("ada@example.com", { ua: "Mozilla/5.0 (iPhone; CPU iPhone OS 17) AppleWebKit Safari/604", country: "NG" });
    await run();
    const alert = mails.filter((m) => /New sign-in/.test(m.subject));
    expect(alert).toHaveLength(1);
    expect(alert[0]!.text).toContain("Safari on iPhone or iPad");
    expect(alert[0]!.html).toContain("/v1/secure?t=");
    await signIn("ada@example.com", { ua: "Mozilla/5.0 (iPhone; CPU iPhone OS 17) AppleWebKit Safari/604", country: "NG" });
    await run();
    expect(mails.filter((m) => /New sign-in/.test(m.subject))).toHaveLength(1);
  });

  test("the link in that email signs everything out, only after a button is pressed", async () => {
    const t = await signIn("ada@example.com", { ua: "Firefox/121 Linux" });
    await signIn("ada@example.com", { ua: "Safari iPhone" });
    clock += 1000;
    await run();
    const link = /\/v1\/secure\?t=[^"&]+/.exec(mails.find((m) => /New sign-in/.test(m.subject))!.html)![0]!;
    const page = await call("GET", link);
    expect(page.status).toBe(200);
    expect(page.text).toContain("Sign out everywhere");
    expect((await call("GET", "/v1/me", undefined, { token: t })).status).toBe(200);
    expect((await call("POST", link)).status).toBe(200);
    expect((await call("GET", "/v1/me", undefined, { token: t })).status).toBe(401);
    expect((await call("GET", link.slice(0, -3) + "xyz")).status).toBe(400);
  });

  test("a link that is a week old does nothing", async () => {
    await signIn("ada@example.com", { ua: "Firefox Linux" });
    await signIn("ada@example.com", { ua: "Safari iPhone" });
    await run();
    const link = /\/v1\/secure\?t=[^"&]+/.exec(mails.find((m) => /New sign-in/.test(m.subject))!.html)![0]!;
    clock += 8 * 86_400_000;
    expect((await call("POST", link)).status).toBe(400);
  });
});

describe("profile and preferences", () => {
  test("a display name is saved, tidied, and can be cleared", async () => {
    const t = await signIn();
    expect((await call("PATCH", "/v1/me", { displayName: "  Ada  Lovelace " }, { token: t })).body.displayName).toBe("Ada Lovelace");
    expect((await call("PATCH", "/v1/me", { displayName: "<script>" }, { token: t })).status).toBe(400);
    expect((await call("GET", "/v1/me", undefined, { token: t })).body.displayName).toBe("Ada Lovelace");
    expect((await call("PATCH", "/v1/me", { displayName: "" }, { token: t })).body.displayName).toBeNull();
  });

  test("two learners may share a display name, and never a username", async () => {
    const a = await signIn("a@example.com"), b = await signIn("b@example.com");
    await call("PATCH", "/v1/me", { displayName: "Sam" }, { token: a });
    expect((await call("PATCH", "/v1/me", { displayName: "Sam" }, { token: b })).status).toBe(200);
  });

  test("preferences and time zone are validated and kept", async () => {
    const t = await signIn();
    expect((await call("PATCH", "/v1/me", { prefs: { goal: 7 } }, { token: t })).status).toBe(400);
    expect((await call("PATCH", "/v1/me", { timezone: "Mars/Base" }, { token: t })).status).toBe(400);
    const r = await call("PATCH", "/v1/me", { timezone: "Africa/Lagos", prefs: { goal: 3, lesson: "first", remind: { on: true, hour: 7, minute: 30, days: [1, 2, 3, 4, 5] } } }, { token: t });
    expect(r.body.prefs.goal).toBe(3);
    expect(r.body.timezone).toBe("Africa/Lagos");
    expect((await call("GET", "/v1/me", undefined, { token: t })).body.prefs.remind.hour).toBe(7);
  });

  test("needs a sign-in", async () => {
    expect((await call("GET", "/v1/me")).status).toBe(401);
    expect((await call("PATCH", "/v1/me", { displayName: "x" })).status).toBe(401);
  });
});

describe("reminders", () => {
  const setup = async (days = [0, 1, 2, 3, 4, 5, 6], extra: object = {}) => {
    const t = await signIn("ada@example.com", { timezone: "Africa/Lagos" });
    await call("PATCH", "/v1/me", { prefs: { remind: { on: true, hour: 19, minute: 0, days }, ...extra } }, { token: t });
    return t;
  };
  const evening = () => nextAt(clock, "Africa/Lagos", 19, 0, [0, 1, 2, 3, 4, 5, 6])!;

  test("nothing is sent until it is asked for", async () => {
    const t = await signIn("ada@example.com", { timezone: "Africa/Lagos" });
    await put(t, solve(2, clock - 3 * 86_400_000));
    clock = evening() + 60_000;
    await run();
    expect(mails.filter((m) => /fading|mission|ideas/i.test(m.subject) && m.headers?.["List-Unsubscribe"])).toHaveLength(0);
  });

  test("arrives at the learner's own 7pm, with an unsubscribe that works with one tap", async () => {
    const t = await setup();
    await put(t, solve(2, clock - 3 * 86_400_000));
    clock = evening() - 120_000;
    await run();
    expect(mails.filter((m) => m.headers?.["List-Unsubscribe"])).toHaveLength(0);
    clock = evening() + 30_000;
    await run();
    const r = mails.filter((m) => m.headers?.["List-Unsubscribe"]);
    expect(r).toHaveLength(1);
    expect(local(clock, "Africa/Lagos").h).toBe(19);
    expect(r[0]!.headers!["List-Unsubscribe-Post"]).toBe("List-Unsubscribe=One-Click");
    expect(r[0]!.headers!["List-Unsubscribe"]).toMatch(/^<https:\/\/api\.velosiren\.fyi\/v1\/unsubscribe\?t=[^>]+>$/);
    expect(r[0]!.text).toContain("Write the label");
    // Once only, however often it runs.
    await run(); await run();
    expect(mails.filter((m) => m.headers?.["List-Unsubscribe"])).toHaveLength(1);
  });

  test("is skipped on a day the learner has already practised", async () => {
    const t = await setup();
    clock = evening() - 3600_000;
    await put(t, solve(1, clock));
    clock = evening() + 30_000;
    await run();
    expect(mails.filter((m) => m.headers?.["List-Unsubscribe"])).toHaveLength(0);
  });

  test("keeps to the days chosen", async () => {
    const t = await setup([3]);
    await put(t, solve(1, clock - 5 * 86_400_000));
    let sentOn: number[] = [];
    for (let d = 0; d < 8; d++) {
      clock = nextAt(clock, "Africa/Lagos", 19, 0, [0, 1, 2, 3, 4, 5, 6])! + 30_000;
      const before = mails.length;
      await run();
      if (mails.slice(before).some(isReminder)) sentOn.push(local(clock, "Africa/Lagos").dow);
    }
    expect(sentOn.length).toBeGreaterThan(0);
    expect(sentOn.every((d) => d === 3)).toBe(true);
  });

  test("a reminder more than three hours late is dropped, not sent at midnight", async () => {
    const t = await setup();
    await put(t, solve(1, clock - 3 * 86_400_000));
    clock = evening() + 5 * 3600_000;
    await run();
    expect(mails.filter((m) => m.headers?.["List-Unsubscribe"])).toHaveLength(0);
    // And the next one is still booked.
    expect(raw.query("SELECT next_remind_at AS n FROM accounts").get()).not.toEqual({ n: null });
  });

  test("turning it off from the email stops it, and keeps the other emails", async () => {
    const t = await setup();
    await put(t, solve(1, clock - 3 * 86_400_000));
    clock = evening() + 30_000;
    await run();
    const header = mails.find((m) => m.headers?.["List-Unsubscribe"])!.headers!["List-Unsubscribe"]!;
    const link = header.slice(1, -1).replace("https://api.velosiren.fyi", "");
    const get = await call("GET", link);
    expect(get.status).toBe(200);
    expect(get.text).toContain("Stop these emails");
    expect((await call("GET", "/v1/me", undefined, { token: t })).body.prefs.remind.on).toBe(true);
    // A mail app's one-tap unsubscribe posts and wants no page.
    const tap = await call("POST", link, "List-Unsubscribe=One-Click", { form: true });
    expect(tap.status).toBe(204);
    const me = (await call("GET", "/v1/me", undefined, { token: t })).body;
    expect(me.prefs.remind.on).toBe(false);
    expect(me.prefs.weekly).toBe(true);
    mails.length = 0;
    clock += 86_400_000;
    await run();
    expect(mails).toHaveLength(0);
  });

  test("the stop-everything link turns off every learning email, and a forged one does nothing", async () => {
    const t = await setup();
    await put(t, solve(1, clock - 3 * 86_400_000));
    clock = evening() + 30_000;
    await run();
    const page = mails.find((m) => m.headers?.["List-Unsubscribe"])!.html;
    const all = /href="(https:\/\/api\.velosiren\.fyi\/v1\/unsubscribe\?t=[^"]+)"[^>]*>stop all learning emails/.exec(page)![1]!.replace("https://api.velosiren.fyi", "").replaceAll("&amp;", "&");
    const forged = all.replace(/.{3}$/, "aaa");
    expect((await call("POST", forged)).status).toBe(400);
    expect((await call("GET", "/v1/me", undefined, { token: t })).body.prefs.weekly).toBe(true);
    expect((await call("POST", all)).status).toBe(200);
    const me = (await call("GET", "/v1/me", undefined, { token: t })).body.prefs;
    expect([me.remind.on, me.weekly, me.milestones, me.comeback, me.news]).toEqual([false, false, false, false, false]);
  });

  test("a switched-off kind that was already waiting is not sent", async () => {
    const t = await setup();
    await put(t, solve(1, clock - 3 * 86_400_000));
    clock = evening() + 30_000;
    const before = mails.filter(isReminder).length;
    const original = mailer.send;
    mailer.send = async () => { throw Object.assign(new Error("slow"), { code: "E_DELIVERY_FAILED" }); };
    await run();
    mailer.send = original;
    await call("PATCH", "/v1/me", { prefs: { remind: { on: false } } }, { token: t });
    clock += 3600_000;
    await run();
    expect(mails.filter(isReminder).length).toBe(before);
  });
});

describe("the weekly summary", () => {
  test("goes out on Sunday at 6pm local, with the week's days, and not twice", async () => {
    const t = await signIn("ada@example.com", { timezone: "Africa/Lagos" });
    const sunday = nextAt(clock, "Africa/Lagos", 18, 0, [0])!;
    await put(t, { ...solve(4, sunday - 2 * 86_400_000), skills: { sel: { level: 3, due: 0, seen: [], slips: 0 } } });
    clock = sunday + 30_000;
    await run(); await run();
    const w = mails.filter((m) => /Your week/.test(m.subject));
    expect(w).toHaveLength(1);
    expect(w[0]!.subject).toBe("Your week on Velosiren: 4 missions");
    expect(w[0]!.text).toContain("1 idea is fading");
    expect(w[0]!.headers!["List-Unsubscribe"]).toBeDefined();
  });

  test("is not sent to someone who never played, or who switched it off", async () => {
    const t = await signIn("ada@example.com", { timezone: "Africa/Lagos" });
    clock = nextAt(clock, "Africa/Lagos", 18, 0, [0])! + 30_000;
    await run();
    expect(mails.filter((m) => /Your week/.test(m.subject))).toHaveLength(0);
    await put(t, solve(2, clock));
    await call("PATCH", "/v1/me", { prefs: { weekly: false } }, { token: t });
    clock = nextAt(clock, "Africa/Lagos", 18, 0, [0])! + 30_000;
    await run();
    expect(mails.filter((m) => /Your week/.test(m.subject))).toHaveLength(0);
  });
});

describe("milestones", () => {
  test("passing a round number is noted once, and the first save from a new device is not a feat", async () => {
    const t = await signIn();
    await put(t, solve(60));
    await run();
    expect(mails.filter((m) => /solved$/.test(m.subject))).toHaveLength(0);
    await put(t, solve(61));
    await put(t, solve(100));
    clock += 60_000;
    await run();
    const m = mails.filter((x) => /missions solved$/.test(x.subject));
    expect(m.map((x) => x.subject)).toEqual(["100 missions solved"]);
  });

  test("finishing a stage is noted by name", async () => {
    const t = await signIn();
    await put(t, solve(5), { ...DIGEST, stages: [] });
    await put(t, solve(6), { ...DIGEST, stages: ["Subqueries and OR"] });
    clock += 60_000;
    await run();
    expect(mails.some((m) => m.subject === "You finished Subqueries and OR")).toBe(true);
  });

  test("not sent to someone who turned them off", async () => {
    const t = await signIn();
    await call("PATCH", "/v1/me", { prefs: { milestones: false } }, { token: t });
    await put(t, solve(9));
    await put(t, solve(12));
    clock += 60_000;
    await run();
    expect(mails.filter((m) => /solved$/.test(m.subject))).toHaveLength(0);
  });
});

describe("coming back", () => {
  const away = async (days: number) => {
    const t = await signIn("ada@example.com", { timezone: "UTC" });
    await put(t, solve(5));
    clock += days * 86_400_000;
    return t;
  };

  test("one note after a week, one after three, then none", async () => {
    await away(8);
    await run();
    expect(mails.filter((m) => /Where you left off/.test(m.subject))).toHaveLength(1);
    clock += 14 * 86_400_000;
    await run();
    expect(mails.filter((m) => /One last note/.test(m.subject))).toHaveLength(1);
    clock += 90 * 86_400_000;
    await run(); await run();
    expect(mails.filter((m) => /left off|last note/.test(m.subject))).toHaveLength(2);
  });

  test("not in the middle of the night, and not before a week", async () => {
    const t = await away(5);
    await run();
    expect(mails.filter((m) => /left off/.test(m.subject))).toHaveLength(0);
    clock = Date.UTC(2026, 5, 7, 3, 0);
    clock += 86_400_000;
    await run();
    expect(mails.filter((m) => /left off/.test(m.subject))).toHaveLength(0);
    clock += 8 * 3600_000;
    await run();
    expect(mails.filter((m) => /left off/.test(m.subject))).toHaveLength(1);
    void t;
  });

  test("coming back starts the count again", async () => {
    const t = await away(8);
    await run();
    await put(t, solve(6));
    expect(raw.query("SELECT comeback_sent AS n FROM accounts").get()).toEqual({ n: 0 });
  });

  test("switching it off is respected", async () => {
    const t = await away(0);
    await call("PATCH", "/v1/me", { prefs: { comeback: false } }, { token: t });
    clock += 30 * 86_400_000;
    await run();
    expect(mails.filter((m) => /left off/.test(m.subject))).toHaveLength(0);
  });
});

describe("sending safely", () => {
  /** Makes a second device sign in while mail is failing, so a "new sign-in" email is left waiting. */
  const waiting = async (code: string) => {
    await signIn("ada@example.com", { ua: "Firefox Linux" });
    await call("POST", "/v1/code", { email: "ada@example.com" });
    const c = lastCode("ada@example.com");
    mails.length = 0;
    fail = code;
    await call("POST", "/v1/verify", { email: "ada@example.com", code: c }, { ua: "Safari iPhone" });
    fail = undefined;
  };
  const alerts = () => mails.filter((m) => /New sign-in/.test(m.subject));

  test("a failing mail service is retried later, not lost and not sent twice", async () => {
    await waiting("E_DELIVERY_FAILED");
    expect(alerts()).toHaveLength(0);
    await run();
    expect(alerts()).toHaveLength(0);
    clock += 3 * 60_000;
    await run(); await run();
    expect(alerts()).toHaveLength(1);
  });

  test("a used-up daily allowance puts everything back without counting against it", async () => {
    await waiting("E_DAILY_LIMIT_EXCEEDED");
    expect(raw.query("SELECT attempts AS a, status AS s FROM outbox WHERE kind = 'new-device'").get()).toEqual({ a: 0, s: "pending" });
    await run();
    expect(alerts()).toHaveLength(0);
    clock += 3601_000;
    await run();
    expect(alerts()).toHaveLength(1);
  });

  test("an address that bounces stops the learning emails, not the security ones", async () => {
    const t = await signIn("ada@example.com", { timezone: "UTC" });
    await put(t, solve(3, clock - 10 * 86_400_000));
    await run();
    fail = "E_RECIPIENT_SUPPRESSED";
    clock += 61_000;
    await run();
    expect(raw.query("SELECT paused AS p FROM accounts").get()).toEqual({ p: 1 });
    fail = undefined;
    clock += 30 * 86_400_000;
    await run();
    expect(mails.filter((m) => m.headers?.["List-Unsubscribe"])).toHaveLength(0);
    const u = await call("POST", "/v1/signout-all", undefined, { token: t });
    expect(u.status).toBe(204);
    await run();
    expect(mails.some((m) => /signed out/.test(m.subject))).toBe(true);
  });

  test("a sent email keeps no contents", async () => {
    await signIn("ada@example.com", { ua: "Firefox Linux" });
    await signIn("ada@example.com", { ua: "Safari iPhone" });
    await run();
    expect(raw.query("SELECT status, data FROM outbox WHERE kind = 'new-device'").get()).toEqual({ status: "sent", data: "{}" });
  });

  test("two workers at once never send the same email", async () => {
    await waiting("E_DAILY_LIMIT_EXCEEDED");
    clock += 3601_000;
    await Promise.all([run(), run(), run()]);
    expect(alerts()).toHaveLength(1);
  });
});

describe("changing the email address", () => {
  test("a code goes to the new address, and the account moves only when it is right", async () => {
    const t = await signIn();
    const r = await call("POST", "/v1/email/change", { email: "ada2@example.com" }, { token: t });
    expect(r.status).toBe(202);
    expect(mails.at(-1)!.to).toBe("ada2@example.com");
    const code = /(\d{6})/.exec(mails.at(-1)!.subject)![1]!;
    expect((await call("GET", "/v1/me", undefined, { token: t })).body.email).toBe("ada@example.com");
    expect((await call("POST", "/v1/email/verify", { code: code === "000000" ? "111111" : "000000" }, { token: t })).status).toBe(400);
    const ok = await call("POST", "/v1/email/verify", { code }, { token: t });
    expect(ok.status).toBe(200);
    expect(ok.body.email).toBe("ada2@example.com");
    expect((await call("POST", "/v1/email/verify", { code }, { token: t })).status).toBe(400);
  });

  test("the old address is told, with a way to undo it that restores everything", async () => {
    const t = await signIn();
    await call("POST", "/v1/email/change", { email: "ada2@example.com" }, { token: t });
    await call("POST", "/v1/email/verify", { code: /(\d{6})/.exec(mails.at(-1)!.subject)![1] }, { token: t });
    await run();
    const note = mails.find((m) => /was changed/.test(m.subject))!;
    expect(note.to).toBe("ada@example.com");
    expect(note.text).toContain("ada2@example.com");
    const link = /\/v1\/revert\?t=[^"&]+/.exec(note.html)![0]!;
    expect((await call("GET", link)).text).toContain("Undo the change");
    expect((await call("GET", "/v1/me", undefined, { token: t })).body.email).toBe("ada2@example.com");
    expect((await call("POST", link)).status).toBe(200);
    expect((await call("GET", "/v1/me", undefined, { token: t })).status).toBe(401);
    expect((await call("POST", link)).status).toBe(400);
    const again = await signIn("ada@example.com");
    expect((await call("GET", "/v1/me", undefined, { token: again })).body.email).toBe("ada@example.com");
  });

  test("an address already in use is only refused after the person proves they own it", async () => {
    await signIn("grace@example.com");
    const t = await signIn("ada@example.com");
    const r = await call("POST", "/v1/email/change", { email: "grace@example.com" }, { token: t });
    expect(r.status).toBe(202);
    const code = /(\d{6})/.exec(mails.at(-1)!.subject)![1]!;
    const v = await call("POST", "/v1/email/verify", { code }, { token: t });
    expect(v.status).toBe(409);
    expect(v.body.error).toBe("unavailable");
    expect((await call("GET", "/v1/me", undefined, { token: t })).body.email).toBe("ada@example.com");
  });

  test("the same address, a bad one, and too many tries are refused; the code dies after five wrong tries", async () => {
    const t = await signIn();
    expect((await call("POST", "/v1/email/change", { email: "ada@example.com" }, { token: t })).body.error).toBe("same");
    expect((await call("POST", "/v1/email/change", { email: "nope" }, { token: t })).status).toBe(400);
    await call("POST", "/v1/email/change", { email: "ada2@example.com" }, { token: t });
    const code = /(\d{6})/.exec(mails.at(-1)!.subject)![1]!;
    const wrong = code === "123456" ? "654321" : "123456";
    for (let i = 0; i < 5; i++) await call("POST", "/v1/email/verify", { code: wrong }, { token: t });
    expect((await call("POST", "/v1/email/verify", { code }, { token: t })).status).toBe(400);
  });

  test("a code from the old address cannot be used after the move", async () => {
    const t = await signIn();
    await call("POST", "/v1/code", { email: "ada@example.com" });
    const old = lastCode("ada@example.com");
    await call("POST", "/v1/email/change", { email: "ada2@example.com" }, { token: t });
    await call("POST", "/v1/email/verify", { code: /(\d{6})/.exec(mails.at(-1)!.subject)![1] }, { token: t });
    expect((await call("POST", "/v1/verify", { email: "ada@example.com", code: old })).status).toBe(400);
  });
});

describe("devices, export and deleting", () => {
  test("lists devices and signs one out", async () => {
    const a = await signIn("ada@example.com", { ua: "Firefox Linux" });
    const b = await signIn("ada@example.com", { ua: "Safari iPhone" });
    const list = (await call("GET", "/v1/devices", undefined, { token: a })).body.devices;
    expect(list.map((d: any) => d.label).sort()).toEqual(["Firefox on Linux", "Safari on iPhone or iPad"]);
    expect(list.filter((d: any) => d.current)).toHaveLength(1);
    const other = list.find((d: any) => !d.current);
    expect((await call("DELETE", `/v1/devices/${other.id}`, undefined, { token: a })).status).toBe(204);
    expect((await call("GET", "/v1/me", undefined, { token: b })).status).toBe(401);
    expect((await call("GET", "/v1/me", undefined, { token: a })).status).toBe(200);
  });

  test("cannot sign out someone else's device", async () => {
    const a = await signIn("a@example.com");
    const b = await signIn("b@example.com");
    const id = (await call("GET", "/v1/devices", undefined, { token: b })).body.devices[0].id;
    await call("DELETE", `/v1/devices/${id}`, undefined, { token: a });
    expect((await call("GET", "/v1/me", undefined, { token: b })).status).toBe(200);
  });

  test("signing out everywhere signs out every device and sends a notice", async () => {
    const a = await signIn("ada@example.com", { ua: "Firefox Linux" });
    const b = await signIn("ada@example.com", { ua: "Safari iPhone" });
    await call("POST", "/v1/signout-all", undefined, { token: a });
    expect((await call("GET", "/v1/me", undefined, { token: a })).status).toBe(401);
    expect((await call("GET", "/v1/me", undefined, { token: b })).status).toBe(401);
    await run();
    expect(mails.some((m) => /signed out of Velosiren everywhere/.test(m.subject))).toBe(true);
  });

  test("exports everything held, and nothing secret", async () => {
    const t = await signIn();
    await put(t, solve(3));
    const r = await call("GET", "/v1/export", undefined, { token: t });
    expect(r.headers.get("Content-Disposition")).toContain("velosiren-export.json");
    expect(Object.keys(r.body.progress.solved)).toHaveLength(3);
    expect(r.body.account.email).toBe("ada@example.com");
    expect(r.text).not.toContain(t);
    expect(r.text).not.toMatch(/token_hash|hash/);
  });

  test("deleting removes everything, cancels waiting email, and sends one goodbye", async () => {
    const t = await signIn();
    await put(t, solve(3));
    await call("PATCH", "/v1/me", { prefs: { remind: { on: true } } }, { token: t });
    expect((await call("DELETE", "/v1/account", undefined, { token: t })).status).toBe(204);
    for (const table of ["accounts", "progress", "devices", "email_changes", "reverts"]) expect(raw.query(`SELECT COUNT(*) AS n FROM ${table}`).get()).toEqual({ n: 0 });
    await run();
    expect(mails.filter((m) => m.to === "ada@example.com" && !/code is/.test(m.subject)).map((m) => m.subject)).toEqual(["Your Velosiren account was deleted"]);
    expect(raw.query("SELECT COUNT(*) AS n FROM outbox WHERE status = 'pending'").get()).toEqual({ n: 0 });
  });
});
