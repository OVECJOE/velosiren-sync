import type { Mail } from "./types.ts";

export interface Outgoing {
  to: string;
  subject: string;
  text: string;
  html: string;
  headers?: Record<string, string>;
}

export interface Mailer {
  send(message: Outgoing): Promise<void>;
}

/** Sends through Cloudflare Email Service. `from` is an address whose domain is set up there. Replies go to `replyTo`, so a question gets read. */
export function cloudflare(binding: Mail, from: string, replyTo?: string): Mailer {
  return {
    async send(m) {
      await binding.send({
        from: { email: from, name: "Velosiren" },
        to: m.to,
        subject: m.subject,
        text: m.text,
        html: m.html,
        ...(replyTo ? { replyTo } : {}),
        ...(m.headers && Object.keys(m.headers).length ? { headers: m.headers } : {}),
      });
    },
  };
}
