import { parseDigest } from "./digest.ts";
import { parseProgress } from "./merge.ts";
import { fresh, type Progress } from "./progress.ts";
import type { Database } from "./types.ts";

/** A learner's saved progress and the summary of the course their app last sent. */
export async function load(db: Database, accountId: string): Promise<{ p: Progress; digest: ReturnType<typeof parseDigest> }> {
  const row = await db.prepare("SELECT data, digest FROM progress WHERE account_id = ?").bind(accountId).first<{ data: string; digest: string | null }>();
  return { p: (row && parseProgress(JSON.parse(row.data))) || fresh(), digest: row?.digest ? parseDigest(JSON.parse(row.digest)) : undefined };
}

