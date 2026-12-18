/**
 * What a learner has chosen: how they like to learn and when they want to hear from us. Copied between the Velosiren app
 * (src/lib/prefs.ts) and the sync server (src/prefs.ts). Change both together.
 */
export interface Remind {
  on: boolean;
  /** Local time of day, in the learner's own time zone. */
  hour: number;
  minute: number;
  /** Days of the week, 0 is Sunday. */
  days: number[];
}

export interface Prefs {
  /** Missions a day the learner is aiming for. */
  goal: 1 | 2 | 3 | 5;
  /** Whether the short lesson opens before each mission. */
  lesson: "always" | "first" | "never";
  remind: Remind;
  weekly: boolean;
  milestones: boolean;
  comeback: boolean;
  news: boolean;
}

export const DEFAULTS: Prefs = {
  goal: 2,
  lesson: "always",
  remind: { on: false, hour: 19, minute: 0, days: [0, 1, 2, 3, 4, 5, 6] },
  weekly: true,
  milestones: true,
  comeback: true,
  news: false,
};

const GOALS = [1, 2, 3, 5];
const LESSONS = ["always", "first", "never"];
const isInt = (v: unknown, lo: number, hi: number): v is number => typeof v === "number" && Number.isInteger(v) && v >= lo && v <= hi;

/** Applies a patch (a whole file or just the parts that changed) to some preferences. Answers nothing if any part is not valid. */
export function patchPrefs(base: Prefs, patch: unknown): Prefs | undefined {
  if (typeof patch !== "object" || patch === null || Array.isArray(patch)) return undefined;
  const p = patch as Record<string, unknown>;
  const next: Prefs = { ...base, remind: { ...base.remind, days: [...base.remind.days] } };
  if ("goal" in p) { if (!GOALS.includes(p.goal as number)) return undefined; next.goal = p.goal as Prefs["goal"]; }
  if ("lesson" in p) { if (!LESSONS.includes(p.lesson as string)) return undefined; next.lesson = p.lesson as Prefs["lesson"]; }
  for (const k of ["weekly", "milestones", "comeback", "news"] as const) {
    if (k in p) { if (typeof p[k] !== "boolean") return undefined; next[k] = p[k] as boolean; }
  }
  if ("remind" in p) {
    const r = p.remind as Record<string, unknown> | null;
    if (typeof r !== "object" || r === null || Array.isArray(r)) return undefined;
    if ("on" in r) { if (typeof r.on !== "boolean") return undefined; next.remind.on = r.on; }
    if ("hour" in r) { if (!isInt(r.hour, 0, 23)) return undefined; next.remind.hour = r.hour; }
    if ("minute" in r) { if (![0, 15, 30, 45].includes(r.minute as number)) return undefined; next.remind.minute = r.minute as number; }
    if ("days" in r) {
      if (!Array.isArray(r.days) || r.days.length < 1 || r.days.length > 7 || !r.days.every((d) => isInt(d, 0, 6)) || new Set(r.days).size !== r.days.length) return undefined;
      next.remind.days = [...(r.days as number[])].sort((a, b) => a - b);
    }
  }
  return next;
}

/** Preferences as saved: anything missing or wrong falls back to the default, so an old or damaged copy still reads. */
export function readPrefs(raw: unknown): Prefs {
  return patchPrefs(DEFAULTS, raw) ?? DEFAULTS;
}
