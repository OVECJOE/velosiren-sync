import { ART } from "./art.ts";
import { COLOURS as C, escape, FONT, html, text, type Block } from "./blocks.ts";

export interface Frame {
  /** The line a mail app shows beside the subject. */
  preheader: string;
  blocks: Block[];
  /** Only for emails someone can switch off: why it came, and the ways to change that. Written as a postscript, not a footer. */
  ps?: { text: string; links: { label: string; href: string }[] };
  site: string;
}

/**
 * A letter from Victor. The wordmark and butterflies on top, then plain words straight on the page, with no card around them, a button where there is something
 * to do, and a signature. Light is the base; for mail apps that ask for dark it switches to plum with the same words. The
 * paper colour is written into every cell as well as the page, so apps that ignore the switch still show a readable letter.
 */
export function render(f: Frame): { html: string; text: string } {
  const body = f.blocks.map((b) => html(b, f.site)).join("\n");
  const link = (l: { label: string; href: string }) => `<a class="link" href="${escape(l.href)}" style="color:${C.link};text-decoration:underline">${escape(l.label)}</a>`;
  const ps = f.ps
    ? `<p class="soft" style="margin:6px 0 0;font:400 13px/1.7 ${FONT};color:${C.soft}">${escape(f.ps.text)} ${f.ps.links.map(link).join(", ")}.</p>`
    : "";
  const page = `<!doctype html>
<html lang="en" xmlns="http://www.w3.org/1999/xhtml">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light dark">
<meta name="supported-color-schemes" content="light dark">
<title>Velosiren</title>
<style>
  @font-face { font-family: 'Bagel Fat One'; font-style: normal; font-weight: 400; src: local('Bagel Fat One'), url(${escape(f.site)}/email/bagel.woff2) format('woff2'); }
  :root { color-scheme: light dark; supported-color-schemes: light dark; }
  @media (max-width:620px){ .wrap{width:100%!important} .pad{padding:28px 22px 24px!important} .banner{height:auto!important} }
  @media (prefers-color-scheme:dark){
    .outside{background:#2a0318!important} .paper{background:#2a0318!important}
    .ink{color:#fff4f8!important} .body{color:#ffdcec!important} .soft{color:#ffb3d0!important} .strong{color:#ffffff!important} .link{color:#ffb0d4!important}
    .track{background:#4a1236!important}
  }
</style>
</head>
<body class="outside" bgcolor="${C.paper}" style="margin:0;padding:0;background:${C.paper};-webkit-text-size-adjust:100%">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:transparent;font-size:1px;line-height:1px">${escape(f.preheader)}${"&nbsp;&zwnj;".repeat(40)}</div>
<table role="presentation" class="outside" width="100%" cellpadding="0" cellspacing="0" bgcolor="${C.paper}" style="background:${C.paper}"><tr><td align="center" style="padding:0 0 32px">
  <table role="presentation" class="wrap" width="600" cellpadding="0" cellspacing="0" style="width:600px;max-width:100%">
    <tr><td bgcolor="#7a0841" style="background:#7a0841;line-height:0;font-size:0"><a href="${escape(f.site)}" style="text-decoration:none"><img class="banner" src="${escape(f.site)}/email/banner.png" width="600" height="190" alt="Velosiren" style="display:block;width:100%;max-width:600px;height:auto;border:0;font:400 30px/190px ${FONT};color:#fff4f8;text-align:center"></a></td></tr>
    <tr><td class="pad paper" bgcolor="${C.paper}" style="background:${C.paper};padding:38px 44px 34px">
${body}
      <p class="body" style="margin:30px 0 0;font:400 16px/1.7 ${FONT};color:${C.body}">Warmest regards,</p>
      <p style="margin:8px 0 0"><img src="${escape(f.site)}/email/${ART.sign!.file}" width="${ART.sign!.w}" height="${ART.sign!.h}" alt="Victor Ohachor" style="display:block;border:0;max-width:100%"></p>
      <p class="soft" style="margin:4px 0 ${f.ps ? 26 : 0}px;font:400 15px/1.5 ${FONT};color:${C.soft}">Founder at ${link({ label: "Velosiren", href: f.site })}</p>
      ${ps}
    </td></tr>
  </table>
</td></tr></table>
</body></html>`;
  const sign = `Warmest regards,\nVictor Ohachor\nFounder at Velosiren, ${f.site}`;
  const post = f.ps ? `\n\n${f.ps.text}\n${f.ps.links.map((l) => `${l.label}: ${l.href}`).join("\n")}` : "";
  return { html: page, text: `${f.blocks.map(text).join("\n\n")}\n\n${sign}${post}\n` };
}
