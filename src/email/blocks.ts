/**
 * What an email says, as a short list of blocks, drawn two ways: HTML and plain text that says the same. Writing the
 * content once keeps the two from drifting apart. The look is a letter: prose first, one button, nothing boxed.
 */
import { ART } from "./art.ts";

export type Block =
  | { t: "h1"; art: string; text: string }
  | { t: "p"; text: string; muted?: boolean }
  | { t: "code"; text: string }
  | { t: "button"; art: string; label: string; href: string }
  | { t: "bar"; label: string; value: number; of: number }
  | { t: "week"; days: { label: string; n: number }[] };

/** Light is the base, written into every element. The dark set (layout.ts) overrides it for apps that ask for dark. */
export const COLOURS = {
  paper: "#fffafc", outside: "#fffafc", ink: "#3a0221", body: "#4f2a3d", soft: "#7a5568", strong: "#2a0318", track: "#f1dce6", tile: "#f1dce6",
  link: "#a50f58", lime: "#a8ee2b", limeLight: "#efffc9", limeInk: "#22350a", honey: "#ffe066", plum: "#4a0327", field: "#ffffff", fieldEdge: "#e6c9d8", fieldInk: "#3a0221",
};
const C = COLOURS;

export const escape = (s: string): string => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");

/** `**bold**` is the only markup, so a name or a title can never bring tags of its own. */
const inline = (s: string): string => escape(s).replace(/\*\*(.+?)\*\*/g, `<strong class="strong" style="color:${C.strong}">$1</strong>`);
const plain = (s: string): string => s.replace(/\*\*(.+?)\*\*/g, "$1");

export const FONT = "'Onest','Trebuchet MS','Segoe UI',system-ui,-apple-system,Roboto,Helvetica,Arial,sans-serif";
const DISPLAY = "'Bagel Fat One','Arial Rounded MT Bold','Trebuchet MS','Segoe UI',Arial,sans-serif";
const MONO = "ui-monospace,SFMono-Regular,Menlo,Consolas,monospace";

const pic = (site: string, key: string, alt: string, style: string): string => {
  const a = ART[key];
  return a ? `<img src="${escape(site)}/email/${a.file}" width="${a.w}" height="${a.h}" alt="${escape(alt)}" style="display:block;border:0;width:${a.w}px;height:${a.h}px;max-width:100%;${style}">` : escape(alt);
};

export function html(b: Block, site: string): string {
  switch (b.t) {
    case "h1":
      return `<h1 style="margin:0 0 20px;font:400 30px/1.2 ${DISPLAY};color:#e0337f">${pic(site, b.art, b.text, "")}</h1>`;
    case "p":
      return `<p class="${b.muted ? "soft" : "body"}" style="margin:0 0 18px;font:400 ${b.muted ? 14 : 16}px/1.7 ${FONT};color:${b.muted ? C.soft : C.body}">${inline(b.text)}</p>`;
    case "code":
      return `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:6px 0 24px"><tr><td class="field" bgcolor="${C.field}" style="background:${C.field};border:1px solid ${C.fieldEdge};border-radius:999px;padding:16px 34px;font:700 36px/1 ${MONO};letter-spacing:10px;color:${C.fieldInk};text-align:center">${escape(b.text)}</td></tr></table>`;
    case "button":
      return `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:6px 0 24px"><tr><td><a href="${escape(b.href)}" style="text-decoration:none;display:block">${pic(site, b.art, b.label, "border-radius:999px")}</a></td></tr></table>`;
    case "bar": {
      const pct = b.of > 0 ? Math.max(0, Math.min(100, Math.round((b.value / b.of) * 100))) : 0;
      const fill = pct > 0 ? `<td width="${pct}%" bgcolor="${C.lime}" style="background:${C.lime};border-radius:999px;height:10px;font-size:0;line-height:0">&nbsp;</td>` : "";
      const rest = pct < 100 ? `<td style="font-size:0;line-height:0">&nbsp;</td>` : "";
      return `<div style="margin:0 0 22px"><div class="soft" style="margin:0 0 8px;font:600 14px/1.3 ${FONT};color:${C.soft}">${escape(b.label)}, ${b.value} of ${b.of}</div><table role="presentation" width="100%" cellpadding="0" cellspacing="0" class="track" bgcolor="${C.track}" style="background:${C.track};border-radius:999px"><tr>${fill}${rest}</tr></table></div>`;
    }
    case "week": {
      const top = Math.max(1, ...b.days.map((d) => d.n));
      return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:4px 0 24px"><tr>${b.days.map((d) => {
        const h = d.n === 0 ? 6 : 14 + Math.round((d.n / top) * 52);
        return `<td align="center" valign="bottom" style="padding:0 3px"><table role="presentation" cellpadding="0" cellspacing="0" width="100%"><tr><td height="${h}" class="${d.n ? "" : "track"}" bgcolor="${d.n ? C.lime : C.track}" style="height:${h}px;background:${d.n ? C.lime : C.track};border-radius:8px;font-size:0;line-height:0">&nbsp;</td></tr></table><div class="soft" style="margin-top:7px;font:600 11px/1 ${FONT};color:${C.soft}">${escape(d.label)}</div><div class="ink" style="margin-top:3px;font:700 14px/1 ${FONT};color:${C.ink}">${d.n}</div></td>`;
      }).join("")}</tr></table>`;
    }
  }
}

export function text(b: Block): string {
  switch (b.t) {
    case "h1": return plain(b.text);
    case "p": return plain(b.text);
    case "code": return b.text;
    case "button": return `${b.label}: ${b.href}`;
    case "bar": return `${b.label}: ${b.value} of ${b.of}`;
    case "week": return b.days.map((d) => `${d.label} ${d.n}`).join("  ");
  }
}
