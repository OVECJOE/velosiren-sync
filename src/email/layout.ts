import { COLOURS as C, escape, html, text, type Block } from "./blocks.ts";

export interface Frame {
  /** The line a mail app shows beside the subject. */
  preheader: string;
  blocks: Block[];
  /** Why this reached them, and what they can do about it. */
  footer: { reason: string; links: { label: string; href: string }[] };
  site: string;
}

const FONT = "'Onest','Trebuchet MS','Segoe UI',system-ui,-apple-system,Roboto,Helvetica,Arial,sans-serif";

/**
 * Velosiren's emails look like the app: the same deep plum, the same glossy lime buttons, the same butterflies. A picture
 * of the wordmark and butterflies on top, one dark card for the words, and a quiet footer. Built from tables and inline
 * styles because that is what mail apps agree on. It is dark on purpose, so a mail app's own dark mode has nothing to change.
 */
export function render(f: Frame): { html: string; text: string } {
  const body = f.blocks.map(html).join("\n");
  const links = f.footer.links.map((l) => `<a href="${escape(l.href)}" style="display:inline-block;margin:0 6px 8px 0;padding:9px 15px;border:1px solid ${C.tileEdge};border-radius:999px;font:700 13px/1 ${FONT};color:${C.head};text-decoration:none">${escape(l.label)}</a>`).join("");
  const page = `<!doctype html>
<html lang="en" xmlns="http://www.w3.org/1999/xhtml">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="dark">
<meta name="supported-color-schemes" content="dark">
<title>Velosiren</title>
<style>
  @font-face { font-family: 'Bagel Fat One'; font-style: normal; font-weight: 400; src: local('Bagel Fat One'), url(${escape(f.site)}/email/bagel.woff2) format('woff2'); }
  :root { color-scheme: dark; supported-color-schemes: dark; }
  @media (max-width:620px){ .wrap{width:100%!important} .pad{padding:26px 20px 12px!important} .banner{height:auto!important} }
</style>
</head>
<body style="margin:0;padding:0;background:${C.deep};-webkit-text-size-adjust:100%">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:transparent;font-size:1px;line-height:1px">${escape(f.preheader)}${"&nbsp;&zwnj;".repeat(40)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" bgcolor="${C.deep}" style="background:${C.deep}"><tr><td align="center" style="padding:24px 12px 32px">
  <table role="presentation" class="wrap" width="600" cellpadding="0" cellspacing="0" style="width:600px;max-width:100%">
    <tr><td bgcolor="#7a0841" style="background:#7a0841;border-radius:32px 32px 0 0;line-height:0;font-size:0"><a href="${escape(f.site)}" style="text-decoration:none"><img class="banner" src="${escape(f.site)}/email/banner.png" width="600" height="190" alt="Velosiren" style="display:block;width:100%;max-width:600px;height:auto;border:0;border-radius:32px 32px 0 0;font:400 30px/190px ${FONT};color:${C.head};text-align:center"></a></td></tr>
    <tr><td class="pad" bgcolor="${C.card}" style="background:${C.card};background-image:linear-gradient(180deg,#5a1139,${C.card});padding:36px 40px 14px">
${body}
    </td></tr>
    <tr><td class="pad" bgcolor="#3a0a28" style="padding:26px 40px 14px;background:#3a0a28;border-radius:0 0 32px 32px;border-top:1px solid ${C.cardEdge}">
      <p style="margin:0 0 14px;font:400 13px/1.6 ${FONT};color:${C.soft}">${escape(f.footer.reason)}</p>
      ${links ? `<div style="margin:0 0 12px">${links}</div>` : ""}
      <p style="margin:0 0 14px;font:400 12px/1.5 ${FONT};color:#c97ca3">Velosiren &middot; learn SQL by playing it &middot; <a href="${escape(f.site)}" style="color:#c97ca3">velosiren.fyi</a></p>
    </td></tr>
  </table>
</td></tr></table>
</body></html>`;
  const foot = ["--", f.footer.reason, ...f.footer.links.map((l) => `${l.label}: ${l.href}`), `Velosiren, learn SQL by playing it. ${f.site}`].join("\n");
  return { html: page, text: `${f.blocks.map(text).join("\n\n")}\n\n${foot}\n` };
}
