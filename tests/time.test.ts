import { describe, expect, test } from "bun:test";
import { at, local, nextAt, validZone, weekOf } from "../src/time.ts";
import { displayName, username } from "../src/names.ts";
import { DEFAULTS, patchPrefs, readPrefs } from "../src/prefs.ts";

describe("clock times in a learner's own time zone", () => {
  test("7pm in Lagos, New York and Kolkata is a different moment in each", () => {
    expect(new Date(at(2026, 6, 1, 19, 0, "Africa/Lagos")).toISOString()).toBe("2026-06-01T18:00:00.000Z");
    expect(new Date(at(2026, 6, 1, 19, 0, "America/New_York")).toISOString()).toBe("2026-06-01T23:00:00.000Z");
    expect(new Date(at(2026, 1, 1, 19, 0, "America/New_York")).toISOString()).toBe("2026-01-02T00:00:00.000Z");
    expect(new Date(at(2026, 6, 1, 19, 0, "Asia/Kolkata")).toISOString()).toBe("2026-06-01T13:30:00.000Z");
  });

  test("a reminder keeps its wall-clock time across the clocks changing", () => {
    const before = nextAt(Date.UTC(2026, 2, 7, 12), "America/New_York", 19, 0, [0, 1, 2, 3, 4, 5, 6])!;
    const after = nextAt(Date.UTC(2026, 2, 8, 12), "America/New_York", 19, 0, [0, 1, 2, 3, 4, 5, 6])!;
    expect(local(before, "America/New_York").h).toBe(19);
    expect(local(after, "America/New_York").h).toBe(19);
    // The night the clocks go forward is 23 hours long, so the two reminders are 23 hours apart, not 24.
    expect((after - before) / 3_600_000).toBe(23);
  });

  test("a time the clocks skip lands an hour later, not on the wrong day", () => {
    const t = at(2026, 3, 8, 2, 30, "America/New_York");
    const l = local(t, "America/New_York");
    expect([l.date, l.h]).toEqual(["2026-03-08", 3]);
  });

  test("picks the next allowed weekday", () => {
    // 2026-06-01 is a Monday. Wanting Wednesdays only, at 9am in Lagos.
    const t = nextAt(Date.UTC(2026, 5, 1, 12), "Africa/Lagos", 9, 0, [3])!;
    expect(local(t, "Africa/Lagos").date).toBe("2026-06-03");
  });

  test("today still counts when the time has not come yet, and not when it has passed", () => {
    const morning = Date.UTC(2026, 5, 1, 6);
    expect(local(nextAt(morning, "Africa/Lagos", 19, 0, [1])!, "Africa/Lagos").date).toBe("2026-06-01");
    const night = Date.UTC(2026, 5, 1, 21);
    expect(local(nextAt(night, "Africa/Lagos", 19, 0, [1])!, "Africa/Lagos").date).toBe("2026-06-08");
  });

  test("knows real zones from made-up ones", () => {
    expect(validZone("Africa/Lagos")).toBe(true);
    expect(validZone("Mars/Olympus")).toBe(false);
    expect(validZone("")).toBe(false);
    expect(validZone(5)).toBe(false);
  });

  test("a week is the same week for the whole of it", () => {
    expect(weekOf(Date.UTC(2026, 5, 1, 12), "UTC")).toBe(weekOf(Date.UTC(2026, 5, 7, 12), "UTC"));
    expect(weekOf(Date.UTC(2026, 5, 7, 12), "UTC")).not.toBe(weekOf(Date.UTC(2026, 5, 8, 12), "UTC"));
  });
});

describe("names", () => {
  test("a username is an adjective, an SQL word and a number", () => {
    for (let i = 0; i < 50; i++) expect(username()).toMatch(/^[a-z]+-[a-z]+-\d{3}$/);
    expect(username(7)).toMatch(/-\d{4}$/);
    expect(username(20)).toMatch(/-\d{6}$/);
  });

  test("usernames are spread out, not repeated", () => {
    const seen = new Set(Array.from({ length: 2000 }, () => username()));
    expect(seen.size).toBeGreaterThan(1900);
  });

  test("a display name is tidied, and refused when it could mislead or break a page", () => {
    expect(displayName("  Ada   Lovelace ")).toBe("Ada Lovelace");
    expect(displayName("Ada\u202Elovelace")).toBe("Adalovelace");
    expect(displayName("")).toBeNull();
    expect(displayName(null)).toBeNull();
    expect(displayName("   ")).toBeNull();
    expect(displayName("<b>Ada</b>")).toBeUndefined();
    expect(displayName("x".repeat(33))).toBeUndefined();
    expect(displayName("x".repeat(32))).toBe("x".repeat(32));
    expect(displayName(12)).toBeUndefined();
    expect(displayName("Ọlá 🌟")).toBe("Ọlá 🌟");
  });
});

describe("preferences", () => {
  test("a patch changes only what it names", () => {
    const p = patchPrefs(DEFAULTS, { goal: 5, remind: { on: true, hour: 7 } })!;
    expect([p.goal, p.remind.on, p.remind.hour, p.remind.minute, p.weekly]).toEqual([5, true, 7, 0, true]);
    expect(DEFAULTS.goal).toBe(2);
  });

  test("anything out of range is refused whole", () => {
    for (const bad of [{ goal: 4 }, { lesson: "sometimes" }, { weekly: "yes" }, { remind: { hour: 24 } }, { remind: { minute: 7 } }, { remind: { days: [] } }, { remind: { days: [1, 1] } }, { remind: { days: [7] } }, [], null, "x"]) {
      expect(patchPrefs(DEFAULTS, bad)).toBeUndefined();
    }
  });

  test("a damaged copy reads as the defaults", () => {
    expect(readPrefs({ goal: 99 })).toEqual(DEFAULTS);
    expect(readPrefs(undefined)).toEqual(DEFAULTS);
  });

  test("days are kept in order", () => {
    expect(patchPrefs(DEFAULTS, { remind: { days: [5, 1, 3] } })!.remind.days).toEqual([1, 3, 5]);
  });
});
