import { escape } from "./email/blocks.ts";

/** The few pages a link in an email opens. Small, in the app's colours, with one button, since opening a link must never change anything by itself: mail scanners open links. */
export function page(o: { title: string; text: string; button?: { label: string; action: string }; link?: { label: string; href: string }; tone?: "ok" | "warn" }): string {
  const form = o.button ? `<form method="post" action="${escape(o.button.action)}"><button type="submit">${escape(o.button.label)}</button></form>` : "";
  const link = o.link ? `<p class="more"><a href="${escape(o.link.href)}">${escape(o.link.label)}</a></p>` : "";
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${escape(o.title)} - Velosiren</title>
<style>
*{box-sizing:border-box}body{margin:0;min-height:100vh;display:grid;place-items:center;padding:24px;background:radial-gradient(120% 90% at 50% 0%,#a10f56,#4a0327 55%,#2a0318);color:#ffeaf3;font:16px/1.55 'Trebuchet MS','Segoe UI',system-ui,sans-serif}
main{width:100%;max-width:440px;padding:34px 30px;border-radius:30px;background:#5a1740;box-shadow:inset 0 1px 1px rgb(255 255 255/.35),0 24px 48px -24px #000}
.mark{font:800 15px/1 inherit;letter-spacing:.04em;color:#ffc4da;margin:0 0 18px}
h1{margin:0 0 10px;font-size:26px;line-height:1.2}p{margin:0 0 22px;color:#ffd7e8}
button{font:800 16px/1 inherit;padding:16px 28px;border:0;border-radius:999px;background:linear-gradient(180deg,#efffc9,#a8ee2b);color:#22350a;cursor:pointer;box-shadow:inset 0 2px 2px #fff}
button:focus-visible,a:focus-visible{outline:3px solid #c8ff5a;outline-offset:3px}
.more{margin:22px 0 0}a{color:#efffc9}
</style></head><body><main><p class="mark">velosiren</p><h1>${escape(o.title)}</h1><p>${escape(o.text)}</p>${form}${link}</main></body></html>`;
}
