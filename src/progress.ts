/** The shape of the progress file the Velosiren app keeps. Copied from the app (src/lib/memory.ts); keep them the same. */
export interface SkillMemory {
  level: number;
  due: number;
  /** Missions used for this skill, most recent last. */
  seen: string[];
  slips: number;
  /** When this skill last changed, so two devices can tell which copy is newer. */
  at?: number;
}

export interface Progress {
  version: 1;
  solved: Record<string, { at: number; clean: boolean }>;
  skills: Record<string, SkillMemory>;
  last?: string;
  /** When `last` was reached. */
  lastAt?: number;
}

export const fresh = (): Progress => ({ version: 1, solved: {}, skills: {} });
