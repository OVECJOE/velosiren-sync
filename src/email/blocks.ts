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
  card: "#4d0e33", cardEdge: "#7d2656", tile: "#6a1a47", tileEdge: "#8f3366", track: "#2a0318", deep: "#2a0318",
  head: "#fff4f8", body: "#ffdcec", soft: "#ffb3d0", strong: "#ffffff",
  lime: "#a8ee2b", limeLight: "#efffc9", limeInk: "#22350a", limePop: "#c8ff5a", honey: "#ffe066", honeyDeep: "#ffa62e", plum: "#4a0327", field: "#fff7fb", fieldInk: "#3a0221",
};
const C = COLOURS;

export const escape = (s: string): string => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");

/** `**bold**` is the only markup, so a name or a title can never bring tags of its own. */
const inline = (s: string): string => escape(s).replace(/\*\*(.+?)\*\*/g, `<strong style="color:${C.strong}">$1</strong>`);
const plain = (s: string): string => s.replace(/\*\*(.+?)\*\*/g, "$1");

const FONT = "'Onest','Trebuchet MS','Segoe UI',system-ui,-apple-system,Roboto,Helvetica,Arial,sans-serif";
const DISPLAY = "'Bagel Fat One','Arial Rounded MT Bold','Trebuchet MS','Segoe UI',Arial,sans-serif";
const MONO = "ui-monospace,SFMono-Regular,Menlo,Consolas,monospace";

export function html(b: Block): string {
  switch (b.t) {
    case "h1":
      return `<h1 style="margin:0 0 16px;font:400 32px/1.15 ${DISPLAY};color:${C.head}">${inline(b.text)}</h1>`;
    case "p":
      return `<p style="margin:0 0 18px;font:${b.muted ? 400 : 400} ${b.muted ? 14 : 16}px/1.65 ${FONT};color:${b.muted ? C.soft : C.body}">${inline(b.text)}</p>`;
    case "code":
      return `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:6px 0 24px"><tr><td bgcolor="${C.field}" style="background:${C.field};border-radius:999px;padding:16px 34px;font:700 38px/1 ${MONO};letter-spacing:10px;color:${C.fieldInk};text-align:center;box-shadow:inset 0 2px 4px rgba(74,3,39,.25)">${escape(b.text)}</td></tr></table>`;
    case "button": {
      const lime = (b.tone ?? "lime") === "lime";
      const [bg, fg, top] = lime ? [C.lime, C.limeInk, C.limeLight] : [C.honey, C.plum, "#fff7c2"];
      return `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:8px 0 22px"><tr><td align="center" bgcolor="${bg}" style="border-radius:999px;background:${bg};background-image:linear-gradient(180deg,${top},${bg})"><a href="${escape(b.href)}" style="display:inline-block;padding:17px 32px;font:400 19px/1 ${DISPLAY};color:${fg};text-decoration:none;border-radius:999px">${escape(b.label)}</a></td></tr></table>`;
    }
    case "stats": {
      const w = Math.floor(100 / b.items.length);
      return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:6px 0 24px"><tr>${b.items.map((s) => `<td width="${w}%" align="center" bgcolor="${C.tile}" style="padding:16px 6px;background:${C.tile};border:1px solid ${C.tileEdge};border-radius:22px"><div style="font:400 30px/1.1 ${DISPLAY};color:${C.limePop}">${escape(s.n)}</div><div style="margin-top:5px;font:700 12px/1.3 ${FONT};color:${C.soft}">${escape(s.label)}</div></td>`).join(`<td width="8" style="font-size:0">&nbsp;</td>`)}</tr></table>`;
    }
    case "bar": {
      const pct = b.of > 0 ? Math.max(0, Math.min(100, Math.round((b.value / b.of) * 100))) : 0;
      const fill = pct > 0 ? `<td width="${pct}%" bgcolor="${C.lime}" style="background:${C.lime};background-image:linear-gradient(90deg,${C.lime},${C.limeLight});border-radius:999px;height:12px;font-size:0;line-height:0">&nbsp;</td>` : "";
      const rest = pct < 100 ? `<td style="font-size:0;line-height:0">&nbsp;</td>` : "";
      return `<div style="margin:0 0 20px"><div style="margin:0 0 8px;font:700 14px/1.3 ${FONT};color:${C.head}">${escape(b.label)} <span style="font-weight:700;color:${C.soft}">&nbsp;${b.value} of ${b.of}</span></div><table role="presentation" width="100%" cellpadding="0" cellspacing="0" bgcolor="${C.track}" style="background:${C.track};border-radius:999px"><tr>${fill}${rest}</tr></table></div>`;
    }
    case "week": {
      const top = Math.max(1, ...b.days.map((d) => d.n));
      return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:6px 0 24px"><tr>${b.days.map((d) => {
        const h = d.n === 0 ? 8 : 16 + Math.round((d.n / top) * 56);
        return `<td align="center" valign="bottom" style="padding:0 3px"><table role="presentation" cellpadding="0" cellspacing="0" width="100%"><tr><td height="${h}" bgcolor="${d.n ? C.lime : C.tile}" style="height:${h}px;background:${d.n ? C.lime : C.tile};border-radius:10px;font-size:0;line-height:0">&nbsp;</td></tr></table><div style="margin-top:8px;font:700 11px/1 ${FONT};color:${C.soft}">${escape(d.label)}</div><div style="margin-top:3px;font:400 15px/1 ${DISPLAY};color:${C.head}">${d.n}</div></td>`;
      }).join("")}</tr></table>`;
    }
    case "list":
      return `<ul style="margin:0 0 18px;padding:0 0 0 20px">${b.items.map((i) => `<li style="margin:0 0 6px;font:400 16px/1.6 ${FONT};color:${C.body}">${inline(i)}</li>`).join("")}</ul>`;
    case "steps":
      return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:4px 0 22px">${b.items.map((s, i) => `<tr><td width="46" valign="top" style="padding:0 0 16px"><table role="presentation" cellpadding="0" cellspacing="0"><tr><td align="center" width="32" height="32" bgcolor="${C.honey}" style="width:32px;height:32px;border-radius:16px;background:${C.honey};font:400 17px/32px ${DISPLAY};color:${C.plum}">${i + 1}</td></tr></table></td><td valign="top" style="padding:0 0 16px"><div style="font:400 19px/1.25 ${DISPLAY};color:${C.head}">${inline(s.title)}</div><div style="margin-top:3px;font:400 15px/1.55 ${FONT};color:${C.body}">${inline(s.text)}</div></td></tr>`).join("")}</table>`;
    case "note":
      return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:4px 0 22px"><tr><td bgcolor="${C.honey}" style="padding:16px 20px;background:${C.honey};background-image:linear-gradient(180deg,#fff7c2,${C.honey});border-radius:24px;font:600 15px/1.55 ${FONT};color:${C.plum}">${inline(b.text).replaceAll(`color:${C.strong}`, `color:${C.plum}`)}</td></tr></table>`;
    case "divider":
      return `<div style="height:1px;margin:8px 0 22px;background:${C.cardEdge};line-height:1px;font-size:0">&nbsp;</div>`;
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
