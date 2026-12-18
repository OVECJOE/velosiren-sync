import { COLOURS as C, escape, html, text, type Block } from "./blocks.ts";

export interface Frame {
  /** The line a mail app shows beside the subject. */
  preheader: string;
  blocks: Block[];
  /** Why this reached them, and what they can do about it. */
  footer: { reason: string; links: { label: string; href: string }[] };
  site: string;
}

const FONT = "'Trebuchet MS','Segoe UI',system-ui,-apple-system,Roboto,Helvetica,Arial,sans-serif";

/**
 * Velosiren's emails: a plum header with the wordmark, a light card for the words, a quiet footer. Built from tables and
 * inline styles because that is what mail apps agree on, with a dark version for the apps that ask for one.
 */
export function render(f: Frame): { html: string; text: string } {
  const body = f.blocks.map(html).join("\n");
  const links = f.footer.links.map((l) => `<a href="${escape(l.href)}" style="color:${C.limeLight};text-decoration:underline">${escape(l.label)}</a>`).join(` <span style="color:#a05a7c">&middot;</span> `);
  const page = `<!doctype html>
<html lang="en" xmlns="http://www.w3.org/1999/xhtml">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light dark">
<meta name="supported-color-schemes" content="light dark">
<title>Velosiren</title>
<style>
  @media (max-width:620px){ .wrap{width:100%!important} .pad{padding:24px 20px!important} .codebox{font-size:32px!important;letter-spacing:6px!important} }
  @media (prefers-color-scheme:dark){
    .card{background:#3a0a28!important} .ink{color:#ffeaf3!important} .body{color:#ffd7e8!important} .soft{color:#ffb3cf!important} .rose{color:#ffb0d4!important}
    .statbox{background:#4a1236!important;border-color:#5f1e47!important} .track{background:#5f1e47!important} .notebox{background:#4a3a12!important;color:#ffe9a8!important}
    strong{color:#ffeaf3!important}
  }
</style>
</head>
<body style="margin:0;padding:0;background:${C.deep};-webkit-text-size-adjust:100%">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:transparent;font-size:1px;line-height:1px">${escape(f.preheader)}${"&nbsp;&zwnj;".repeat(40)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" bgcolor="${C.deep}" style="background:${C.deep}"><tr><td align="center" style="padding:28px 12px">
  <table role="presentation" class="wrap" width="580" cellpadding="0" cellspacing="0" style="width:580px;max-width:100%">
    <tr><td bgcolor="#7d0b45" style="background:#7d0b45;background-image:linear-gradient(150deg,#b3125f,#4a0327);border-radius:28px 28px 0 0;padding:26px 32px" class="pad">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>
        <td align="left"><a href="${escape(f.site)}" style="text-decoration:none"><img src="${escape(f.site)}/email/wordmark.png" width="150" height="39" alt="velosiren" style="display:block;border:0;font:800 26px/1 ${FONT};color:#fff4f8"></a></td>
        <td align="right"><img src="${escape(f.site)}/email/butterfly.png" width="46" height="46" alt="" style="display:block;border:0"></td>
      </tr></table>
    </td></tr>
    <tr><td class="card pad" bgcolor="${C.card}" style="background:${C.card};padding:34px 36px 20px">
${body}
    </td></tr>
    <tr><td class="pad" style="padding:22px 36px 8px;background:#3a0a28;border-radius:0 0 28px 28px">
      <p style="margin:0 0 10px;font:400 13px/1.55 ${FONT};color:#e9b4cc">${escape(f.footer.reason)}</p>
      ${links ? `<p style="margin:0 0 14px;font:600 13px/1.6 ${FONT}">${links}</p>` : ""}
      <p style="margin:0 0 16px;font:400 12px/1.5 ${FONT};color:#b9779b">Velosiren &middot; learn SQL by playing it &middot; <a href="${escape(f.site)}" style="color:#b9779b">velosiren.fyi</a></p>
    </td></tr>
  </table>
</td></tr></table>
</body></html>`;
  const foot = ["--", f.footer.reason, ...f.footer.links.map((l) => `${l.label}: ${l.href}`), `Velosiren, learn SQL by playing it. ${f.site}`].join("\n");
  return { html: page, text: `${f.blocks.map(text).join("\n\n")}\n\n${foot}\n` };
}
