const bytes = (s: string) => new TextEncoder().encode(s);
const hex = (b: ArrayBuffer) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, "0")).join("");

export async function sha256(text: string): Promise<string> {
  return hex(await crypto.subtle.digest("SHA-256", bytes(text)));
}

/** A keyed hash. Without the key, a stolen database cannot be used to guess codes or look up addresses. */
export async function hmac(key: string, text: string): Promise<string> {
  const k = await crypto.subtle.importKey("raw", bytes(key), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return hex(await crypto.subtle.sign("HMAC", k, bytes(text)));
}

/** Compares without stopping at the first difference. */
export function same(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/** A number from 0 up to but not including `n`, with every number equally likely. */
function below(n: number): number {
  const limit = Math.floor(0x1_0000_0000 / n) * n;
  const one = new Uint32Array(1);
  do crypto.getRandomValues(one); while (one[0]! >= limit);
  return one[0]! % n;
}

/** Six digits. */
export const code = (): string => Array.from({ length: 6 }, () => below(10)).join("");

/** A secret for a device: 256 bits, so it cannot be guessed. */
export function token(): string {
  const b = crypto.getRandomValues(new Uint8Array(32));
  return btoa(String.fromCharCode(...b)).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
}

export const uid = (): string => crypto.randomUUID();
