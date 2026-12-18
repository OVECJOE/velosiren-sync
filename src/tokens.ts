import { hmac, same } from "./crypto.ts";

export type Category = "reminders" | "weekly" | "milestones" | "comeback" | "news" | "all";
const CATEGORIES: Category[] = ["reminders", "weekly", "milestones", "comeback", "news", "all"];

/** A link in a learning email that turns that kind of email off. It needs no sign-in, so it cannot be forged: only the server can make one. */
export async function unsubToken(key: string, accountId: string, category: Category): Promise<string> {
  return `${accountId}.${category}.${(await hmac(key, `unsub:${accountId}:${category}`)).slice(0, 32)}`;
}

export async function readUnsub(key: string, token: string): Promise<{ accountId: string; category: Category } | undefined> {
  const [accountId, category, mac] = token.split(".");
  if (!accountId || !category || !mac || !CATEGORIES.includes(category as Category)) return undefined;
  return same(mac, (await hmac(key, `unsub:${accountId}:${category}`)).slice(0, 32)) ? { accountId, category: category as Category } : undefined;
}

/** A link in a security email that signs every device out. Good for a week, so an old email in a inbox is not a standing key. */
export async function secureToken(key: string, accountId: string, expires: number): Promise<string> {
  return `${accountId}.${expires}.${(await hmac(key, `secure:${accountId}:${expires}`)).slice(0, 32)}`;
}

export async function readSecure(key: string, token: string, now: number): Promise<string | undefined> {
  const [accountId, expires, mac] = token.split(".");
  if (!accountId || !expires || !mac || Number(expires) < now) return undefined;
  return same(mac, (await hmac(key, `secure:${accountId}:${expires}`)).slice(0, 32)) ? accountId : undefined;
}
