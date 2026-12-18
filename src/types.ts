/** The few parts of Cloudflare's D1 and email bindings this worker uses, so nothing has to be installed to build it. */
export interface Statement {
  bind(...values: unknown[]): Statement;
  first<T = Record<string, unknown>>(): Promise<T | null>;
  all<T = Record<string, unknown>>(): Promise<{ results: T[] }>;
  run(): Promise<{ meta: { changes: number } }>;
}
export interface Database {
  prepare(sql: string): Statement;
  batch(statements: Statement[]): Promise<unknown[]>;
}
export interface Mail {
  send(message: { from: string | { email: string; name: string }; to: string; subject: string; text: string; html: string; replyTo?: string; headers?: Record<string, string> }): Promise<{ messageId: string }>;
}
export interface Env {
  DB: Database;
  EMAIL: Mail;
  /** Secret for hashing codes and addresses. Set with: bunx wrangler secret put KEY */
  KEY: string;
  /** Pages allowed to call this worker, separated by commas. */
  ORIGINS: string;
  /** The address codes are sent from. Its domain must have Email Sending enabled. */
  FROM: string;
  /** The app, for links in emails. Defaults to the first of ORIGINS. */
  SITE?: string;
  /** Where replies to emails go. Optional. */
  REPLY_TO?: string;
  /** Optional. When set, asking for a code needs a passed Turnstile check. */
  TURNSTILE_SECRET?: string;
}
export interface Context {
  waitUntil(promise: Promise<unknown>): void;
}
