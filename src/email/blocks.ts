/**
 * What an email says, as a short list of blocks, drawn two ways: HTML in Velosiren's colours, and plain text that says the
 * same. Writing the content once keeps the two from drifting apart.
 */
export type Block =
  | { t: "h1"; text: string }
  | { t: "p"; text: string; muted?: boolean }
  | { t: "code"; text: string }
  | { t: "button"; label: string; href: string; tone?: "lime" | "honey" }
  | { t: "stats"; items: { n: string; label: string }[] }
  | { t: "bar"; label: string; value: number; of: number }
  | { t: "week"; days: { label: string; n: number }[] }
  | { t: "list"; items: string[] }
  | { t: "steps"; items: { title: string; text: string }[] }
  | { t: "note"; text: string }
  | { t: "divider" };

export const COLOURS = {
  ink: "#3a0221", body: "#4f2a3d", soft: "#7a5568", plum: "#4a0327", deep: "#2a0318", rose: "#a50f58", pink: "#ff4ca0", blush: "#ffeaf3", lime: "#a8ee2b", limeLight: "#efffc9", limeInk: "#22350a", honey: "#ffe066", honeyDeep: "#ffa62e", card: "#fff7fb", track: "#f5d9e6",
};
const C = COLOURS;

export const escape = (s: string): string => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");

/** `**bold**` is the only markup, so a name or a title can never bring tags of its own. */
const inline = (s: string): string => escape(s).replace(/\*\*(.+?)\*\*/g, `<strong style="color:${C.ink}">$1</strong>`);
const plain = (s: string): string => s.replace(/\*\*(.+?)\*\*/g, "$1");

const FONT = "'Trebuchet MS','Segoe UI',system-ui,-apple-system,Roboto,Helvetica,Arial,sans-serif";
const MONO = "ui-monospace,SFMono-Regular,Menlo,Consolas,monospace";

export function html(b: Block): string {
  switch (b.t) {
    case "h1":
      return `<h1 class="ink" style="margin:0 0 14px;font:800 27px/1.2 ${FONT};color:${C.ink}">${inline(b.text)}</h1>`;
    case "p":
      return `<p class="${b.muted ? "soft" : "body"}" style="margin:0 0 16px;font:${b.muted ? 400 : 400} ${b.muted ? 14 : 16}px/1.6 ${FONT};color:${b.muted ? C.soft : C.body}">${inline(b.text)}</p>`;
    case "code":
      return `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:6px 0 22px"><tr><td class="codebox" bgcolor="${C.plum}" style="background:${C.plum};border-radius:18px;padding:16px 26px;font:700 38px/1 ${MONO};letter-spacing:9px;color:${C.limeLight};text-align:center">${escape(b.text)}</td></tr></table>`;
    case "button": {
      const lime = (b.tone ?? "lime") === "lime";
      const [bg, fg, edge] = lime ? [C.lime, C.limeInk, "#8ed01f"] : [C.honey, C.plum, C.honeyDeep];
      return `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:8px 0 22px"><tr><td align="center" bgcolor="${bg}" style="border-radius:999px;background:${bg};background-image:linear-gradient(180deg,${lime ? C.limeLight : "#fff3b0"},${bg});border:1px solid ${edge}"><a href="${escape(b.href)}" style="display:inline-block;padding:15px 30px;font:800 16px/1 ${FONT};color:${fg};text-decoration:none;border-radius:999px">${escape(b.label)}</a></td></tr></table>`;
    }
    case "stats": {
      const w = Math.floor(100 / b.items.length);
      return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:6px 0 22px"><tr>${b.items.map((s) => `<td width="${w}%" align="center" class="statbox" bgcolor="#ffffff" style="padding:14px 6px;background:#ffffff;border:1px solid ${C.track};border-radius:16px"><div class="rose" style="font:800 30px/1.1 ${FONT};color:${C.rose}">${escape(s.n)}</div><div class="soft" style="margin-top:4px;font:600 12px/1.3 ${FONT};color:${C.soft}">${escape(s.label)}</div></td>`).join(`<td width="8" style="font-size:0">&nbsp;</td>`)}</tr></table>`;
    }
    case "bar": {
      const pct = b.of > 0 ? Math.max(0, Math.min(100, Math.round((b.value / b.of) * 100))) : 0;
      const fill = pct > 0 ? `<td width="${pct}%" bgcolor="${C.lime}" style="background:${C.lime};border-radius:999px;height:10px;font-size:0;line-height:0">&nbsp;</td>` : "";
      const rest = pct < 100 ? `<td style="font-size:0;line-height:0">&nbsp;</td>` : "";
      return `<div style="margin:0 0 16px"><div class="body" style="margin:0 0 6px;font:700 14px/1.3 ${FONT};color:${C.body}">${escape(b.label)} <span class="soft" style="font-weight:600;color:${C.soft}">${b.value} of ${b.of}</span></div><table role="presentation" width="100%" cellpadding="0" cellspacing="0" class="track" bgcolor="${C.track}" style="background:${C.track};border-radius:999px"><tr>${fill}${rest}</tr></table></div>`;
    }
    case "week": {
      const top = Math.max(1, ...b.days.map((d) => d.n));
      return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:6px 0 22px"><tr>${b.days.map((d) => {
        const h = d.n === 0 ? 6 : 12 + Math.round((d.n / top) * 48);
        return `<td align="center" valign="bottom" style="padding:0 3px"><table role="presentation" cellpadding="0" cellspacing="0" width="100%"><tr><td height="${h}" bgcolor="${d.n ? C.lime : C.track}" style="height:${h}px;background:${d.n ? C.lime : C.track};border-radius:8px;font-size:0;line-height:0">&nbsp;</td></tr></table><div class="soft" style="margin-top:6px;font:700 11px/1 ${FONT};color:${C.soft}">${escape(d.label)}</div><div class="body" style="margin-top:2px;font:700 12px/1 ${FONT};color:${C.body}">${d.n}</div></td>`;
      }).join("")}</tr></table>`;
    }
    case "list":
      return `<ul style="margin:0 0 18px;padding:0 0 0 20px">${b.items.map((i) => `<li class="body" style="margin:0 0 6px;font:400 16px/1.55 ${FONT};color:${C.body}">${inline(i)}</li>`).join("")}</ul>`;
    case "steps":
      return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:4px 0 20px">${b.items.map((s, i) => `<tr><td width="40" valign="top" style="padding:0 0 14px"><table role="presentation" cellpadding="0" cellspacing="0"><tr><td align="center" width="28" height="28" bgcolor="${C.honey}" style="width:28px;height:28px;border-radius:14px;background:${C.honey};font:800 14px/28px ${FONT};color:${C.plum}">${i + 1}</td></tr></table></td><td valign="top" style="padding:0 0 14px"><div class="ink" style="font:800 16px/1.3 ${FONT};color:${C.ink}">${inline(s.title)}</div><div class="body" style="margin-top:2px;font:400 15px/1.5 ${FONT};color:${C.body}">${inline(s.text)}</div></td></tr>`).join("")}</table>`;
    case "note":
      return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:4px 0 20px"><tr><td class="notebox" bgcolor="#fff3c4" style="padding:14px 18px;background:#fff3c4;border-left:4px solid ${C.honeyDeep};border-radius:12px;font:400 15px/1.55 ${FONT};color:#4a3200">${inline(b.text)}</td></tr></table>`;
    case "divider":
      return `<div style="height:1px;margin:8px 0 22px;background:${C.track};line-height:1px;font-size:0">&nbsp;</div>`;
  }
}

export function text(b: Block): string {
  switch (b.t) {
    case "h1": return plain(b.text);
    case "p": return plain(b.text);
    case "code": return b.text;
    case "button": return `${b.label}: ${b.href}`;
    case "stats": return b.items.map((s) => `${s.n} ${s.label}`).join("\n");
    case "bar": return `${b.label}: ${b.value} of ${b.of}`;
    case "week": return b.days.map((d) => `${d.label} ${d.n}`).join("  ");
    case "list": return b.items.map((i) => `- ${plain(i)}`).join("\n");
    case "steps": return b.items.map((s, i) => `${i + 1}. ${plain(s.title)}: ${plain(s.text)}`).join("\n");
    case "note": return plain(b.text);
    case "divider": return "---";
  }
}
