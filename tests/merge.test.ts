import { describe, expect, test } from "bun:test";
import { merge, parseProgress } from "../src/merge.ts";
import { fresh, type Progress } from "../src/progress.ts";

const ids = ["lagos", "big-orders", "pairs", "oops", "menu"];
let seed = 7;
const rand = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
const pick = <T,>(xs: T[]) => xs[Math.floor(rand() * xs.length)]!;

function random(): Progress {
  const p = fresh();
  for (const id of ids) if (rand() < 0.6) p.solved[id] = { at: Math.floor(rand() * 5) * 1000, clean: rand() < 0.5 };
  for (const id of ["a", "b", "c"]) if (rand() < 0.6) p.skills[id] = { level: Math.floor(rand() * 4), due: Math.floor(rand() * 4), seen: [pick(ids)], slips: Math.floor(rand() * 2), ...(rand() < 0.8 ? { at: Math.floor(rand() * 4) } : {}) };
  if (rand() < 0.7) { p.last = pick(ids); if (rand() < 0.8) p.lastAt = Math.floor(rand() * 5) * 1000; }
  return p;
}

describe("merging two devices' progress", () => {
  test("a mission solved on either device stays solved, with its earliest time", () => {
    const phone: Progress = { ...fresh(), solved: { lagos: { at: 500, clean: true } } };
    const laptop: Progress = { ...fresh(), solved: { lagos: { at: 900, clean: false }, pairs: { at: 100, clean: true } } };
    expect(merge(phone, laptop).solved).toEqual({ lagos: { at: 500, clean: true }, pairs: { at: 100, clean: true } });
  });

  test("the newer copy of a skill wins, so a later slip is not undone by an older, higher level", () => {
    const old: Progress = { ...fresh(), skills: { a: { level: 4, due: 9, seen: ["x"], slips: 0, at: 100 } } };
    const slipped: Progress = { ...fresh(), skills: { a: { level: 1, due: 5, seen: ["x"], slips: 1, at: 200 } } };
    expect(merge(old, slipped).skills.a).toMatchObject({ level: 1, slips: 1, at: 200 });
  });

  test("order never matters, merging twice changes nothing, and grouping does not matter", () => {
    for (let i = 0; i < 300; i++) {
      const [a, b, c] = [random(), random(), random()];
      expect(merge(a, b)).toEqual(merge(b, a));
      expect(merge(a, a)).toEqual(a);
      expect(merge(merge(a, b), b)).toEqual(merge(a, b));
      expect(merge(merge(a, b), c)).toEqual(merge(a, merge(b, c)));
    }
  });

  test("merging with an empty copy keeps everything", () => {
    for (let i = 0; i < 50; i++) { const a = random(); expect(merge(a, fresh())).toEqual(a); }
  });
});

describe("reading progress from outside", () => {
  test("takes what we write and nothing else", () => {
    const p: Progress = { version: 1, solved: { lagos: { at: 1, clean: true } }, skills: { a: { level: 1, due: 2, seen: ["lagos"], slips: 0, at: 3 } }, last: "lagos", lastAt: 4 };
    expect(parseProgress(JSON.parse(JSON.stringify(p)))).toEqual(p);
    for (const bad of [null, 5, "x", {}, { version: 2, solved: {}, skills: {} }, { version: 1, solved: { a: { at: "1", clean: true } }, skills: {} }, { version: 1, solved: {}, skills: { a: { level: 1 } } }, { version: 1, solved: { ["x".repeat(200)]: { at: 1, clean: true } }, skills: {} }, { version: 1, solved: {}, skills: {}, last: 4 }]) {
      expect(parseProgress(bad)).toBeUndefined();
    }
  });

  test("drops fields it does not know and caps the size", () => {
    expect(parseProgress({ version: 1, solved: { a: { at: 1, clean: true, evil: "x" } }, skills: {}, extra: 1 })).toEqual({ version: 1, solved: { a: { at: 1, clean: true } }, skills: {} });
    const many = Object.fromEntries(Array.from({ length: 5001 }, (_, i) => [`m${i}`, { at: 1, clean: true }]));
    expect(parseProgress({ version: 1, solved: many, skills: {} })).toBeUndefined();
  });
});
