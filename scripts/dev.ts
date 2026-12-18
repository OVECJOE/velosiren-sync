/**
 * The sync server for working on this machine, with no Cloudflare account: the real code on an in-memory SQLite.
 * Codes are printed here instead of emailed, and GET /dev/code?email=... returns the latest, for tests.
 *
 * GET /dev/inbox?email=... returns every email sent to that address.
 *
 *   bun scripts/dev.ts        then build the app with  VITE_SYNC_URL=http://localhost:8787
 */
import { handle } from "../src/index.ts";
import type { Env } from "../src/types.ts";
import { d1 } from "../tests/d1.ts";

const codes = new Map<string, string>();
const inbox: { to: string; subject: string; text: string; html: string; headers?: Record<string, string> }[] = [];
const { db } = d1();
const env: Env = { DB: db, EMAIL: undefined as never, KEY: "dev-only-key", ORIGINS: "http://localhost:4173,http://localhost:5199", FROM: "signin@localhost", TURNSTILE_SECRET: process.env.TURNSTILE_SECRET };
const mailer = {
  async send(m: (typeof inbox)[number]) {
    inbox.push(m);
    const code = /^Your Velosiren code is (\d{6})$/.exec(m.subject)?.[1];
    if (code) { codes.set(m.to, code); console.log(`code for ${m.to}: ${code}`); } else console.log(`email to ${m.to}: ${m.subject}`);
  },
};

Bun.serve({
  port: 8787,
  fetch(request) {
    const url = new URL(request.url);
    if (url.pathname === "/dev/code") return new Response(codes.get(url.searchParams.get("email") ?? "") ?? "", { headers: { "Access-Control-Allow-Origin": "*" } });
    if (url.pathname === "/dev/inbox") return new Response(JSON.stringify(inbox.filter((m) => m.to === url.searchParams.get("email"))), { headers: { "Access-Control-Allow-Origin": "*", "Content-Type": "application/json" } });
    return handle(request, env, { waitUntil() {} }, { mailer });
  },
});
console.log("sync server on http://localhost:8787");
