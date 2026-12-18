import { local } from "./time.ts";
import type { Progress } from "./progress.ts";

/** What the app tells the server about the course, so emails can speak about it without the server knowing the course. */
export interface Digest {
  total: number;
  next?: { id: string; title: string };
  /** Names of the stages the learner has finished. */
  stages: string[];
}

export function parseDigest(raw: unknown): Digest | undefined {
  if (typeof raw !== "object" || raw === null) return undefined;
  const d = raw as Record<string, unknown>;
  if (typeof d.total !== "number" || !Number.isInteger(d.total) || d.total < 1 || d.total > 10_000) return undefined;
  const text = (v: unknown, max: number) => (typeof v === "string" && v.length > 0 && v.length <= max ? v : undefined);
  let next: Digest["next"];
  if (typeof d.next === "object" && d.next !== null) {
    const n = d.next as Record<string, unknown>;
    const id = text(n.id, 80), title = text(n.title, 120);
    if (id && title && /^[a-z0-9-]+$/.test(id)) next = { id, title };
  }
  const stages = Array.isArray(d.stages) ? d.stages.filter((s): s is string => !!text(s, 80)).slice(0, 60) : [];
  return { total: d.total, next, stages };
}

/** Days in a row, up to today, that the learner solved something. Today not being done yet does not break it. */
export function streak(p: Progress, tz: string, now: number): number {
  const days = new Set(Object.values(p.solved).map((s) => local(s.at, tz).date));
  let n = 0;
  const day = (ago: number) => local(now - ago * 86_400_000, tz).date;
  for (let ago = days.has(day(0)) ? 0 : 1; days.has(day(ago)); ago++) n++;
  return n;
}

/** Solves for each of the last seven days, oldest first, labelled with the weekday. */
export function lastWeek(p: Progress, tz: string, now: number): { label: string; n: number }[] {
  const names = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  const count = new Map<string, number>();
  for (const s of Object.values(p.solved)) {
    const d = local(s.at, tz).date;
    count.set(d, (count.get(d) ?? 0) + 1);
  }
  return Array.from({ length: 7 }, (_, i) => {
    const l = local(now - (6 - i) * 86_400_000, tz);
    return { label: names[l.dow]!, n: count.get(l.date) ?? 0 };
  });
}

export const solvedToday = (p: Progress, tz: string, now: number): boolean => {
  const today = local(now, tz).date;
  return Object.values(p.solved).some((s) => local(s.at, tz).date === today);
};

export const dueCount = (p: Progress, now: number): number => Object.values(p.skills).filter((s) => s.due <= now).length;
export const strongCount = (p: Progress): number => Object.values(p.skills).filter((s) => s.level >= 3).length;

export const MILESTONES = [10, 25, 50, 100, 150, 200];
/** The biggest round number passed between two counts, if any. */
export const crossed = (before: number, after: number): number | undefined => [...MILESTONES].reverse().find((m) => before < m && after >= m);
