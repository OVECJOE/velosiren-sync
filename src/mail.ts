import type { Mail } from "./types.ts";

/** What is sent. It is plain: one number to copy, one sentence on what it is for, and a line for anyone who did not ask. */
export function message(code: string, minutes: number) {
  const text = [
    `Your Velosiren code is ${code}.`,
    "",
    `Type it into Velosiren within ${minutes} minutes. Your progress will then follow you to any phone or laptop you sign in on.`,
    "",
    "If you did not ask for this, you can ignore it. Nobody can sign in without the code, and nothing changes.",
    "",
    "Velosiren",
  ].join("\n");
  const html = `<!doctype html><html lang="en"><body style="margin:0;padding:24px;background:#ffffff;color:#2b0a1c;font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;font-size:16px;line-height:1.5">
<div style="max-width:440px;margin:0 auto">
<p style="margin:0 0 8px">Your Velosiren code is</p>
<p style="margin:0 0 20px;font-size:34px;letter-spacing:6px;font-weight:700;font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace">${code}</p>
<p style="margin:0 0 16px">Type it into Velosiren within ${minutes} minutes. Your progress will then follow you to any phone or laptop you sign in on.</p>
<p style="margin:0 0 24px;color:#6b4a5c">If you did not ask for this, you can ignore it. Nobody can sign in without the code, and nothing changes.</p>
<p style="margin:0;color:#6b4a5c">Velosiren</p>
</div></body></html>`;
  return { subject: `Your Velosiren code is ${code}`, text, html };
}

export interface Mailer {
  send(to: string, code: string, minutes: number): Promise<void>;
}

/** Sends through Cloudflare Email Service. `from` is an address whose domain is set up there. */
export function cloudflare(binding: Mail, from: string): Mailer {
  return {
    async send(to, code, minutes) {
      await binding.send({ from: { email: from, name: "Velosiren" }, to, ...message(code, minutes) });
    },
  };
}
