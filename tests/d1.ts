import { Database as Sqlite } from "bun:sqlite";
import { readdirSync, readFileSync } from "node:fs";
import type { Database, Statement } from "../src/types.ts";

/** D1 is SQLite, so the worker's own SQL runs here against a real SQLite, in memory, with the real schema. */
export function d1(): { db: Database; raw: Sqlite } {
  const raw = new Sqlite(":memory:");
  raw.run("PRAGMA foreign_keys = ON");
  // The same migrations, in the same order, that wrangler applies to the real database.
  const folder = new URL("../migrations/", import.meta.url);
  for (const f of readdirSync(folder).sort()) raw.run(readFileSync(new URL(f, folder), "utf8"));
  const statement = (sql: string, values: unknown[] = []): Statement => ({
    bind: (...v) => statement(sql, v),
    first: async <T,>() => (raw.query(sql).get(...(values as never[])) as T | null) ?? null,
    all: async <T,>() => ({ results: raw.query(sql).all(...(values as never[])) as T[] }),
    run: async () => ({ meta: { changes: raw.query(sql).run(...(values as never[])).changes } }),
  });
  return {
    raw,
    db: {
      prepare: (sql) => statement(sql),
      batch: async (list) => {
        raw.run("BEGIN");
        try {
          const out = [];
          for (const s of list) out.push(await s.run());
          raw.run("COMMIT");
          return out;
        } catch (e) {
          raw.run("ROLLBACK");
          throw e;
        }
      },
    },
  };
}
