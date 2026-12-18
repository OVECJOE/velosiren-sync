import { Database as Sqlite } from "bun:sqlite";
import { readFileSync } from "node:fs";
import type { Database, Statement } from "../src/types.ts";

/** D1 is SQLite, so the worker's own SQL runs here against a real SQLite, in memory, with the real schema. */
export function d1(): { db: Database; raw: Sqlite } {
  const raw = new Sqlite(":memory:");
  raw.run("PRAGMA foreign_keys = ON");
  raw.run(readFileSync(new URL("../schema.sql", import.meta.url), "utf8"));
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
