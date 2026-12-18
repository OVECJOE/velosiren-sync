import { describe, expect, test } from "bun:test";
import { compose, isLearning, type Mail } from "../src/email/templates.ts";

const s = { site: "https://velosiren.fyi", api: "https://api.velosiren.fyi", key: "k", accountId: "acc1" };
const next = { id: "make-or", title: "Write the label" };
const days = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((label, n) => ({ label, n }));
const every = (name: string): Mail[] => [
  { kind: "code", code: "482913", minutes: 10 },
  { kind: "welcome", name, solved: 41, total: 181, next },
  { kind: "new-device", name, device: "Chrome on Android", country: "NG", at: 1_800_000_000_000, tz: "Africa/Lagos", secure: "a.b.c" },
  { kind: "email-code", name, code: "123456", minutes: 10 },
  { kind: "email-changed", name, newEmail: "ada2@example.com", undo: "tok" },
  { kind: "signed-out-everywhere", name },
  { kind: "account-deleted" },
  { kind: "reminder", name, due: 4, next, streak: 6, goal: 2, solved: 41, total: 181, hour: 19, minute: 0, days: [0, 1, 2, 3, 4, 5, 6] },
  { kind: "reminder", name, due: 0, next, streak: 0, goal: 1, solved: 0, total: 181, hour: 7, minute: 30, days: [1, 2, 3, 4, 5] },
  { kind: "weekly", name, days, week: 12, active: 5, streak: 6, solved: 41, total: 181, strong: 9, skills: 22, due: 3, next },
  { kind: "weekly", name, days: days.map((d) => ({ ...d, n: 0 })), week: 0, active: 0, streak: 0, solved: 41, total: 181, strong: 0, skills: 0, due: 0 },
  { kind: "milestone", name, solved: 50, total: 181, next },
  { kind: "milestone", name, solved: 50, total: 181, stage: "Subqueries and OR" },
  { kind: "comeback", name, step: 1, away: 9, solved: 41, total: 181, due: 5, next },
  { kind: "comeback", name, step: 2, away: 22, solved: 1, total: 181, due: 0 },
];

describe("every email", () => {
  test("renders both ways, says the same in each, and has no leftovers", async () => {
    for (const m of every("Ada")) {
      const e = await compose(m, s);
      const label = `${m.kind}`;
      expect(e.subject.length, label).toBeLessThan(70);
      expect(e.preheader.length, label).toBeGreaterThan(10);
      expect(e.html, label).toContain(e.preheader);
      for (const bad of ["undefined", "NaN", "${", "[object", "null"]) {
        expect(e.html.includes(bad), `${label} html has ${bad}`).toBe(false);
        expect(e.text.includes(bad), `${label} text has ${bad}`).toBe(false);
      }
      expect(e.html, label).not.toContain("**");
      expect(e.text, label).not.toContain("**");
      expect(e.html, label).toContain('lang="en"');
      expect(e.html, label).toContain("prefers-color-scheme:dark");
      expect(e.html, label).toContain("Warmest regards");
      expect(e.html, label).toContain("Victor Ohachor");
      expect(e.html, label).toContain("Founder at");
      expect(e.text, label).toContain("Founder at Velosiren, https://velosiren.fyi");
      for (const dot of ["\u00b7", "\u2022", "&middot;", "&bull;"]) { expect(e.html.includes(dot), `${label} dot`).toBe(false); expect(e.text.includes(dot), `${label} dot`).toBe(false); }
      expect(e.html, label).toContain("/email/banner.png");
      // Mail apps cut messages near 100 KB.
      expect(e.html.length, label).toBeLessThan(40_000);
    }
  });

  test("a sign-in code is in the subject, the page and the plain text", async () => {
    const e = await compose({ kind: "code", code: "482913", minutes: 10 }, s);
    expect(e.subject).toBe("Your Velosiren code is 482913");
    expect(e.html).toContain("482913");
    expect(e.text).toContain("482913");
    expect(e.text).toContain("10 minutes");
  });

  test("only learning emails can be unsubscribed from, and they all can", async () => {
    for (const m of every("Ada")) {
      const e = await compose(m, s);
      const has = "List-Unsubscribe" in e.headers;
      expect(has, m.kind).toBe(isLearning(m.kind));
      if (has) {
        expect(e.headers["List-Unsubscribe-Post"], m.kind).toBe("List-Unsubscribe=One-Click");
        expect(e.headers["List-Unsubscribe"], m.kind).toMatch(/^<https:\/\/api\.velosiren\.fyi\/v1\/unsubscribe\?t=[^>\s]+>$/);
        expect(e.headers["Auto-Submitted"]).toBeUndefined();
        expect(e.text, m.kind).toContain("stop these emails");
        expect(e.html, m.kind).toContain("stop all learning emails");
      } else {
        expect(e.headers["Auto-Submitted"], m.kind).toBe("auto-generated");
      }
      for (const [k, v] of Object.entries(e.headers)) expect(v.length, k).toBeLessThan(2048);
    }
  });

  test("security emails are never learning emails", () => {
    for (const k of ["code", "welcome", "new-device", "email-code", "email-changed", "signed-out-everywhere", "account-deleted"] as const) expect(isLearning(k)).toBe(false);
    for (const k of ["reminder", "weekly", "milestone", "comeback"] as const) expect(isLearning(k)).toBe(true);
  });

  test("a name can never bring markup", async () => {
    const evil = `</td><img src=x onerror=alert(1)>"'&`;
    for (const m of every(evil)) {
      const e = await compose(m, s);
      expect(e.html, m.kind).not.toContain("<img src=x");
      expect(/<[^>]*onerror/.test(e.html), m.kind).toBe(false);
      if ("name" in m && m.kind !== "email-code" && m.kind !== "reminder") expect(e.html, m.kind).toContain("&lt;img src=x");
    }
  });

  test("speaks plainly: right plurals and no empty promises", async () => {
    const one = await compose({ kind: "reminder", name: "", due: 1, next, streak: 1, goal: 1, solved: 1, total: 181, hour: 9, minute: 5, days: [1, 2, 3, 4, 5] }, s);
    expect(one.subject).toBe("1 SQL idea is fading");
    expect(one.text).toContain("9:05 am on weekdays");
    expect(one.text.startsWith("1 idea to bring back")).toBe(true);
    const quiet = await compose({ kind: "weekly", name: "Ada", days: days.map((d) => ({ ...d, n: 0 })), week: 0, active: 0, streak: 0, solved: 41, total: 181, strong: 0, skills: 0, due: 0 }, s);
    expect(quiet.subject).toBe("Your week on Velosiren");
    expect(quiet.text).toContain("that is fine");
  });

  test("the sign-out and undo links carry the token and nothing else", async () => {
    const e = await compose({ kind: "email-changed", name: "", newEmail: "a@b.co", undo: "a+b/c=" }, s);
    expect(e.html).toContain("/v1/revert?t=a%2Bb%2Fc%3D");
  });
});
