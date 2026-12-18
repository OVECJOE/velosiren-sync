/**
 * THIS FILE IS COPIED from the Velosiren app (src/lib/merge.ts). Change both together, and keep tests/merge.test.ts in
 * step in both repositories.
 *
 * Two copies of someone's progress, from two devices, become one. The rules are fixed so the same two copies give the
 * same result whichever is first, and merging a copy with itself changes nothing. The phone, the laptop and the
 * server can then each merge in any order and end up agreeing.
 *
 * Solved missions are only ever added: a mission solved on either device stays solved. For a skill, the copy that
 * changed most recently wins, because a skill can go down as well as up (a slip lowers it) and a later slip must not
 * be undone by an older copy.
 */
import type { Progress, SkillMemory } from "./progress.ts";

type Solved = Progress["solved"][string];

/** Longest list or id the server will take, so one request cannot fill the database. */
const MOST = 5000;
const LONG = 80;

const isNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const isId = (v: unknown): v is string => typeof v === "string" && v.length > 0 && v.length <= LONG;

/** Reads progress from anything: a stored file, a request. Answers nothing unless it is exactly the shape we keep. */
export function parseProgress(raw: unknown): Progress | undefined {
  if (typeof raw !== "object" || raw === null) return undefined;
  const p = raw as Record<string, unknown>;
  if (p.version !== 1 || typeof p.solved !== "object" || p.solved === null || typeof p.skills !== "object" || p.skills === null) return undefined;
  const solved: Progress["solved"] = {};
  const skills: Progress["skills"] = {};
  const sIn = Object.entries(p.solved as Record<string, unknown>);
  const kIn = Object.entries(p.skills as Record<string, unknown>);
  if (sIn.length > MOST || kIn.length > MOST) return undefined;
  for (const [id, v] of sIn) {
    const s = v as Partial<Solved> | null;
    if (!isId(id) || typeof s !== "object" || s === null || !isNum(s.at) || typeof s.clean !== "boolean") return undefined;
    solved[id] = { at: s.at, clean: s.clean };
  }
  for (const [id, v] of kIn) {
    const k = v as Partial<SkillMemory> | null;
    if (!isId(id) || typeof k !== "object" || k === null || !isNum(k.level) || !isNum(k.due) || !isNum(k.slips) || !Array.isArray(k.seen)) return undefined;
    if (k.seen.length > 16 || !k.seen.every(isId) || (k.at !== undefined && !isNum(k.at))) return undefined;
    skills[id] = { level: k.level, due: k.due, seen: [...k.seen], slips: k.slips, ...(k.at === undefined ? {} : { at: k.at }) };
  }
  if (p.last !== undefined && !isId(p.last)) return undefined;
  if (p.lastAt !== undefined && !isNum(p.lastAt)) return undefined;
  return { version: 1, solved, skills, ...(p.last === undefined ? {} : { last: p.last }), ...(p.lastAt === undefined ? {} : { lastAt: p.lastAt }) };
}

const first = (a: Solved, b: Solved): Solved => (a.at !== b.at ? (a.at < b.at ? a : b) : { at: a.at, clean: a.clean || b.clean });

/** Which skill copy is newer. Ties fall to the higher level, then the later due date, so the answer never depends on order. */
const newer = (a: SkillMemory, b: SkillMemory): SkillMemory => {
  const order = (a.at ?? 0) - (b.at ?? 0) || a.level - b.level || a.due - b.due || a.slips - b.slips || JSON.stringify(a.seen).localeCompare(JSON.stringify(b.seen));
  return order >= 0 ? a : b;
};

export function merge(a: Progress, b: Progress): Progress {
  const solved: Progress["solved"] = {};
  for (const id of new Set([...Object.keys(a.solved), ...Object.keys(b.solved)])) {
    const x = a.solved[id];
    const y = b.solved[id];
    solved[id] = x && y ? first(x, y) : (x ?? y)!;
  }
  const skills: Progress["skills"] = {};
  for (const id of new Set([...Object.keys(a.skills), ...Object.keys(b.skills)])) {
    const x = a.skills[id];
    const y = b.skills[id];
    skills[id] = { ...(x && y ? newer(x, y) : (x ?? y)!) };
  }
  // The place someone left off is the one reached later. Copies saved before this existed count as the earliest.
  const [x, y] = [a.lastAt ?? -1, b.lastAt ?? -1];
  const from = x !== y ? (x > y ? a : b) : a.last !== undefined && b.last !== undefined ? (a.last <= b.last ? a : b) : a.last !== undefined ? a : b;
  const { last, lastAt } = from;
  return { version: 1, solved, skills, ...(last === undefined ? {} : { last }), ...(lastAt === undefined ? {} : { lastAt }) };
}
