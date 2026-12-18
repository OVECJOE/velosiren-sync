import type { Database } from "./types.ts";

/**
 * Counts one more try against `key` and says whether it is still allowed. The count starts again once its window is
 * over. One statement does the counting, so two requests at the same moment cannot both slip under the limit.
 */
export async function hit(db: Database, key: string, most: number, seconds: number, now: number): Promise<{ ok: boolean; retry: number }> {
  const row = await db
    .prepare(
      `INSERT INTO limits (key, n, reset_at) VALUES (?1, 1, ?2 + ?3)
       ON CONFLICT(key) DO UPDATE SET
         n = CASE WHEN reset_at <= ?2 THEN 1 ELSE n + 1 END,
         reset_at = CASE WHEN reset_at <= ?2 THEN ?2 + ?3 ELSE reset_at END
       RETURNING n, reset_at`,
    )
    .bind(key, now, seconds)
    .first<{ n: number; reset_at: number }>();
  return { ok: row!.n <= most, retry: Math.max(1, row!.reset_at - now) };
}
