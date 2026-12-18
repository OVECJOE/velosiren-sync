import { beforeEach, describe, expect, test } from "bun:test";
import { handle } from "../src/index.ts";
import type { Env } from "../src/types.ts";
import type { Mailer, Outgoing } from "../src/mail.ts";
import { fresh, type Progress } from "../src/progress.ts";
import { d1 } from "./d1.ts";

const ORIGIN = "https://velosiren.fyi";
let raw: ReturnType<typeof d1>["raw"];
let env: Env;
let clock = 1_800_000_000_000;
let sent: { to: string; code: string }[] = [];
let mails: Outgoing[] = [];
let failing = false;
const mailer: Mailer = {
  send: async (m) => {
    if (failing) throw Object.assign(new Error("no"), { code: "E_DELIVERY_FAILED" });
    mails.push(m);
    const code = /^Your Velosiren code is (\d{6})$/.exec(m.subject)?.[1];
    if (code) sent.push({ to: m.to, code });
  },
};
const ctx = { waitUntil: () => {} };

beforeEach(() => {
  const made = d1();
  raw = made.raw;
  env = { DB: made.db, EMAIL: undefined as never, KEY: "test-key", ORIGINS: ORIGIN, FROM: "signin@velosiren.fyi" };
  clock = 1_800_000_000_000;
  sent = [];
  mails = [];
  failing = false;
});

async function call(method: string, path: string, body?: unknown, extra: { token?: string; ip?: string; origin?: string; fetch?: typeof fetch } = {}) {
  const r = await handle(new Request(`https://api.velosiren.fyi${path}`, {
    method,
    headers: { "Content-Type": "application/json", Origin: extra.origin ?? ORIGIN, "CF-Connecting-IP": extra.ip ?? "1.1.1.1", ...(extra.token ? { Authorization: `Bearer ${extra.token}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  }), env, ctx, { mailer, now: () => clock, fetch: extra.fetch });
  const text = await r.text();
  return { status: r.status, body: text ? JSON.parse(text) : undefined, headers: r.headers };
}

/** Asks for a code and signs in with it. Each sign-in gets its own network number so the rationing stays out of the way. */
async function signIn(email = "ada@example.com", ip = "2.2.2.2") {
  await call("POST", "/v1/code", { email }, { ip });
  const code = sent.at(-1)!.code;
  const r = await call("POST", "/v1/verify", { email, code }, { ip });
  return r.body.token as string;
}

const progress = (id: string, at: number): Progress => ({ ...fresh(), solved: { [id]: { at, clean: true } } });

describe("asking for a code", () => {
  test("sends six digits to the address, and keeps neither the address nor the code in the clear", async () => {
    const r = await call("POST", "/v1/code", { email: "  Ada@Example.com " });
    expect(r.status).toBe(202);
    expect(sent).toHaveLength(1);
    expect(sent[0]!.to).toBe("ada@example.com");
    expect(sent[0]!.code).toMatch(/^\d{6}$/);
    const dump = JSON.stringify(raw.query("SELECT * FROM codes").all()) + JSON.stringify(raw.query("SELECT * FROM limits").all());
    expect(dump).not.toContain("ada@example.com");
    expect(dump).not.toContain(sent[0]!.code);
  });

  test("says the same thing whether or not the address has an account", async () => {
    const a = await call("POST", "/v1/code", { email: "new@example.com" }, { ip: "3.3.3.3" });
    await signIn("old@example.com", "4.4.4.4");
    const b = await call("POST", "/v1/code", { email: "old@example.com" }, { ip: "5.5.5.5" });
    expect([b.status, b.body]).toEqual([a.status, a.body]);
  });

  test("turns away anything that is not an address", async () => {
    for (const email of ["", "nobody", "a@b", "a b@c.de", "a@b.c,d@e.fg", "<x>@y.zz", 5, null, "a..b@c.de"]) {
      expect((await call("POST", "/v1/code", { email })).status).toBe(400);
    }
    expect(sent).toHaveLength(0);
  });

  test("rations asking by address, by network and by day", async () => {
    for (let i = 0; i < 3; i++) expect((await call("POST", "/v1/code", { email: "a@example.com" }, { ip: `9.9.9.${i}` })).status).toBe(202);
    const fourth = await call("POST", "/v1/code", { email: "a@example.com" }, { ip: "9.9.9.9" });
    expect(fourth.status).toBe(429);
    expect(Number(fourth.headers.get("Retry-After"))).toBeGreaterThan(0);
    clock += 16 * 60_000;
    expect((await call("POST", "/v1/code", { email: "a@example.com" }, { ip: "9.9.9.9" })).status).toBe(202);
    for (let i = 0; i < 15; i++) await call("POST", "/v1/code", { email: `p${i}@example.com` }, { ip: "7.7.7.7" });
    expect((await call("POST", "/v1/code", { email: "q@example.com" }, { ip: "7.7.7.7" })).status).toBe(429);
  });

  test("a new code replaces the old one", async () => {
    await call("POST", "/v1/code", { email: "a@example.com" });
    const old = sent[0]!.code;
    clock += 16 * 60_000;
    await call("POST", "/v1/code", { email: "a@example.com" });
    const now = sent[1]!.code;
    if (old !== now) expect((await call("POST", "/v1/verify", { email: "a@example.com", code: old })).status).toBe(400);
    expect((await call("POST", "/v1/verify", { email: "a@example.com", code: now })).status).toBe(200);
  });

  test("when the email cannot be sent it says so and leaves no code behind", async () => {
    failing = true;
    expect((await call("POST", "/v1/code", { email: "a@example.com" })).status).toBe(502);
    expect(raw.query("SELECT count(*) AS n FROM codes").get()).toEqual({ n: 0 });
  });

  test("with a bot check switched on, a request without a pass is turned away", async () => {
    env.TURNSTILE_SECRET = "s";
    const no = await call("POST", "/v1/code", { email: "a@example.com" });
    expect(no.status).toBe(400);
    const failed = await call("POST", "/v1/code", { email: "a@example.com", turnstile: "t" }, { fetch: (async () => new Response(JSON.stringify({ success: false }))) as unknown as typeof fetch });
    expect(failed.status).toBe(400);
    const ok = await call("POST", "/v1/code", { email: "a@example.com", turnstile: "t" }, { fetch: (async () => new Response(JSON.stringify({ success: true }))) as unknown as typeof fetch });
    expect(ok.status).toBe(202);
  });
});

describe("signing in with the code", () => {
  test("the right code gives a token, once", async () => {
    await call("POST", "/v1/code", { email: "a@example.com" });
    const code = sent[0]!.code;
    const r = await call("POST", "/v1/verify", { email: "A@example.com", code: ` ${code.slice(0, 3)} ${code.slice(3)} ` });
    expect(r.status).toBe(200);
    expect(r.body.token).toMatch(/^[A-Za-z0-9_-]{40,}$/);
    expect((await call("POST", "/v1/verify", { email: "a@example.com", code })).status).toBe(400);
    // The token is not stored, only its hash.
    expect(JSON.stringify(raw.query("SELECT * FROM devices").all())).not.toContain(r.body.token);
  });

  test("five wrong tries use the code up, even for the right one after", async () => {
    await call("POST", "/v1/code", { email: "a@example.com" });
    const code = sent[0]!.code;
    const wrong = code === "000000" ? "111111" : "000000";
    for (let i = 0; i < 5; i++) expect((await call("POST", "/v1/verify", { email: "a@example.com", code: wrong })).status).toBe(400);
    expect((await call("POST", "/v1/verify", { email: "a@example.com", code })).status).toBe(400);
  });

  test("a code runs out after ten minutes", async () => {
    await call("POST", "/v1/code", { email: "a@example.com" });
    clock += 10 * 60_000 + 1000;
    expect((await call("POST", "/v1/verify", { email: "a@example.com", code: sent[0]!.code })).status).toBe(400);
  });

  test("every kind of failure gives the same answer", async () => {
    await call("POST", "/v1/code", { email: "a@example.com" });
    const wrong = await call("POST", "/v1/verify", { email: "a@example.com", code: sent[0]!.code === "123456" ? "654321" : "123456" });
    const none = await call("POST", "/v1/verify", { email: "nobody@example.com", code: "123456" });
    const shape = await call("POST", "/v1/verify", { email: "a@example.com", code: "12" });
    expect([wrong.status, wrong.body]).toEqual([none.status, none.body]);
    expect([shape.status, shape.body]).toEqual([none.status, none.body]);
  });

  test("two devices for one address share one account", async () => {
    const phone = await signIn("a@example.com", "1.0.0.1");
    clock += 16 * 60_000;
    const laptop = await signIn("A@Example.com", "1.0.0.2");
    expect(phone).not.toBe(laptop);
    expect(raw.query("SELECT count(*) AS n FROM accounts").get()).toEqual({ n: 1 });
    expect(raw.query("SELECT count(*) AS n FROM devices").get()).toEqual({ n: 2 });
  });

  test("guessing is slowed down across codes too", async () => {
    let last = 0;
    for (let i = 0; i < 14; i++) last = (await call("POST", "/v1/verify", { email: "a@example.com", code: "123456" })).status;
    expect(last).toBe(429);
  });
});

describe("the saved progress", () => {
  test("needs a signed-in device", async () => {
    expect((await call("GET", "/v1/progress")).status).toBe(401);
    expect((await call("PUT", "/v1/progress", { progress: fresh() }, { token: "x".repeat(43) })).status).toBe(401);
  });

  test("starts empty, and each device's save is merged into it", async () => {
    const phone = await signIn("a@example.com", "1.0.0.1");
    clock += 16 * 60_000;
    const laptop = await signIn("a@example.com", "1.0.0.2");
    expect((await call("GET", "/v1/progress", undefined, { token: phone })).body).toEqual({ progress: null });
    await call("PUT", "/v1/progress", { progress: progress("lagos", 100) }, { token: phone });
    const merged = await call("PUT", "/v1/progress", { progress: progress("pairs", 200) }, { token: laptop });
    expect(Object.keys(merged.body.progress.solved).sort()).toEqual(["lagos", "pairs"]);
    expect(Object.keys((await call("GET", "/v1/progress", undefined, { token: phone })).body.progress.solved).sort()).toEqual(["lagos", "pairs"]);
  });

  test("a device with nothing saved cannot wipe what is there", async () => {
    const t = await signIn();
    await call("PUT", "/v1/progress", { progress: progress("lagos", 100) }, { token: t });
    const r = await call("PUT", "/v1/progress", { progress: fresh() }, { token: t });
    expect(Object.keys(r.body.progress.solved)).toEqual(["lagos"]);
  });

  test("refuses anything that is not progress", async () => {
    const t = await signIn();
    for (const progress of [null, 5, { version: 1 }, { version: 1, solved: { a: { at: "x", clean: true } }, skills: {} }]) {
      expect((await call("PUT", "/v1/progress", { progress }, { token: t })).status).toBe(400);
    }
    const huge = { version: 1, solved: {}, skills: {}, pad: "x".repeat(300_000) };
    expect((await call("PUT", "/v1/progress", { progress: huge }, { token: t })).status).toBe(400);
  });

  test("accounts cannot see each other's progress", async () => {
    const a = await signIn("a@example.com", "1.0.0.1");
    const b = await signIn("b@example.com", "1.0.0.2");
    await call("PUT", "/v1/progress", { progress: progress("lagos", 1) }, { token: a });
    expect((await call("GET", "/v1/progress", undefined, { token: b })).body).toEqual({ progress: null });
  });
});

describe("leaving", () => {
  test("signing out ends that device and no other", async () => {
    const phone = await signIn("a@example.com", "1.0.0.1");
    clock += 16 * 60_000;
    const laptop = await signIn("a@example.com", "1.0.0.2");
    expect((await call("POST", "/v1/signout", undefined, { token: phone })).status).toBe(204);
    expect((await call("GET", "/v1/progress", undefined, { token: phone })).status).toBe(401);
    expect((await call("GET", "/v1/progress", undefined, { token: laptop })).status).toBe(200);
  });

  test("deleting the account removes the address, the devices and the progress", async () => {
    const t = await signIn("a@example.com");
    await call("PUT", "/v1/progress", { progress: progress("lagos", 1) }, { token: t });
    expect((await call("DELETE", "/v1/account", undefined, { token: t })).status).toBe(204);
    for (const table of ["accounts", "devices", "progress", "codes"]) expect(raw.query(`SELECT count(*) AS n FROM ${table}`).get()).toEqual({ n: 0 });
    expect((await call("GET", "/v1/progress", undefined, { token: t })).status).toBe(401);
  });

  test("a device not used for a year is signed out", async () => {
    const t = await signIn();
    clock += 366 * 86_400_000;
    expect((await call("GET", "/v1/progress", undefined, { token: t })).status).toBe(401);
  });
});

describe("who may call", () => {
  test("only Velosiren's own page gets an answer a browser will read", async () => {
    const ok = await call("POST", "/v1/code", { email: "bad" });
    expect(ok.headers.get("Access-Control-Allow-Origin")).toBe(ORIGIN);
    const other = await call("POST", "/v1/code", { email: "bad" }, { origin: "https://evil.example" });
    expect(other.headers.get("Access-Control-Allow-Origin")).toBeNull();
    const pre = await call("OPTIONS", "/v1/progress");
    expect(pre.status).toBe(204);
    expect(pre.headers.get("Access-Control-Allow-Headers")).toContain("Authorization");
  });

  test("nothing is cached, and unknown paths are not found", async () => {
    const t = await signIn();
    const r = await call("GET", "/v1/nothing", undefined, { token: t });
    expect(r.status).toBe(404);
    expect(r.headers.get("Cache-Control")).toBe("no-store");
  });
});
