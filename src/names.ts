
const ADJECTIVES = ["amber", "bold", "bright", "brisk", "calm", "clever", "cosmic", "curious", "daring", "eager", "gentle", "golden", "happy", "keen", "kind", "lively", "lucky", "mellow", "nimble", "patient", "plucky", "quick", "quiet", "rosy", "sharp", "sleepy", "steady", "sunny", "swift", "tidy", "vivid", "warm", "witty", "zesty", "bouncy", "breezy", "cheery", "snappy", "spry", "stellar"];
const NOUNS = ["join", "index", "query", "cursor", "schema", "row", "column", "key", "view", "trigger", "vacuum", "tuple", "planner", "cte", "lateral", "window", "union", "table", "select", "group", "commit", "savepoint", "sequence", "constraint", "snapshot", "partition", "bitmap", "btree", "hash", "scan", "filter", "alias", "cluster", "offset", "domain", "enum", "tablespace", "analyze", "explain", "returning"];

function below(n: number): number {
  const limit = Math.floor(0x1_0000_0000 / n) * n;
  const one = new Uint32Array(1);
  do crypto.getRandomValues(one); while (one[0]! >= limit);
  return one[0]! % n;
}

/** A friendly name nobody picks and nobody else has: steady-index-482. The number gets longer if the short ones run low. */
export function username(attempt = 0): string {
  const digits = attempt < 6 ? 3 : attempt < 12 ? 4 : 6;
  const n = String(below(10 ** digits)).padStart(digits, "0");
  return `${ADJECTIVES[below(ADJECTIVES.length)]}-${NOUNS[below(NOUNS.length)]}-${n}`;
}

// Invisible and direction-changing characters, which let one name pass for another or hide in a line of text.
const HIDDEN = /[\u0000-\u001f\u007f-\u009f\u00ad\u034f\u061c\u115f\u1160\u17b4\u17b5\u180e\u200b-\u200f\u202a-\u202e\u2060-\u206f\u3164\ufe00-\ufe0f\ufeff\uffa0]/g;

/** A name someone chose to be called. Answers null to clear it, and nothing when it is not usable. */
export function displayName(raw: unknown): string | null | undefined {
  if (raw === null || raw === "") return null;
  if (typeof raw !== "string") return undefined;
  const s = raw.normalize("NFC").replace(HIDDEN, "").replace(/\s+/g, " ").trim();
  if (!s) return null;
  if ([...s].length > 32) return undefined;
  if (/[<>]/.test(s)) return undefined;
  return s;
}
