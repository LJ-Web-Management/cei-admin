// Turns a plain message with merge tags into an email that holds up in Outlook, Gmail and Apple Mail.
import { esc, safeUrl, oneLine } from './util.js';

// ---- Merge tags ---------------------------------------------------------------------------
// {{first_name}}, {{first_name|there}} (fallback) and {{#if company}}...{{else}}...{{/if}}.
// A tag with no value and no fallback disappears, together with the space or comma it would leave behind.
const GREETING = /(?:^|\n|>)\s*(?:hi|hello|hey|dear|good (?:morning|afternoon|evening)|greetings|welcome|thanks|thank you)\b[ ,]*$/i;
const NAMEY = new Set(['name', 'first_name', 'full_name']);
const GONE = '\u0001';
export const tagKey = (k) => { k = k.trim().toLowerCase().replace(/[\s-]+/g, '_'); return { firstname: 'first_name', first: 'first_name', lastname: 'last_name', last: 'last_name', fullname: 'full_name' }[k] || k; };

export function mergeTags(source, vars = {}, escapeValue = (v) => v) {
  const val = (k) => { const v = vars[tagKey(k)]; return v == null ? '' : Array.isArray(v) ? v.join(', ') : String(v).trim(); };
  let out = String(source ?? '');
  // Innermost blocks first, so blocks can be nested.
  for (let i = 0, prev = ''; i < 20 && prev !== out; i++) { prev = out; out = out.replace(/\{\{\s*#if\s+([\w\s-]+?)\s*\}\}((?:(?!\{\{\s*#if)[\s\S])*?)\{\{\s*\/if\s*\}\}/gi, (_, k, body) => { const [yes, no = ''] = body.split(/\{\{\s*else\s*\}\}/i); return val(k) ? yes : no; }); }
  out = out.replace(/\{\{\s*(?:#if[^}]*|\/if|else)\s*\}\}/gi, ''); // an unclosed or stray block marker never reaches a reader
  out = out.replace(/\{\{\s*([\w\s-]+?)\s*(?:\|([^{}]*))?\}\}/g, (_, k, fb, at, all) => {
    const v = val(k); if (v) return escapeValue(v);
    if (fb && fb.trim()) return escapeValue(fb.trim());
    if (NAMEY.has(tagKey(k)) && GREETING.test(all.slice(0, at)) && !/(?:thanks|thank you|welcome)[ ,]*$/i.test(all.slice(0, at))) return 'there';
    return GONE;
  });
  out = out.replace(/\{\{[^{}\n]*\}\}/g, GONE); // anything else in braces is a mistyped tag
  return out
    .replace(/\(\s*\u0001\s*\)/g, GONE).replace(/,[ \t]*\u0001(?=[ \t]*[,.!?:;])/g, '')
    .replace(/[ \t]+\u0001(?=[,.!?:;]|[ \t]|$)/gm, '').replace(/^\u0001[ \t]*[,;:]?[ \t]*/gm, '').replace(/\u0001[ \t]?/g, '');
}

export const contactVars = (c = {}, extra = {}) => ({
  ...(c.fields || {}), first_name: c.first, last_name: c.last, full_name: [c.first, c.last].filter(Boolean).join(' '), name: c.first || c.last,
  email: c.email, phone: c.phone, company: c.company, title: c.title, city: c.city, state: c.state, tags: c.tags, ...extra
});

// ---- Message formatting -------------------------------------------------------------------
const C = { ink: '#1d2433', navy: '#022350', gold: '#cc9628', blue: '#0b56b8', muted: '#566074', line: '#e4ded2', paper: '#f4f1ea' };
const FONT = "font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";

const inline = (s) => {
  const keep = []; const hold = (h) => `\u0002${keep.push(h) - 1}\u0002`;
  let t = String(s);
  t = t.replace(/!\[([^\]]*)\]\(([^()\s]+)\)/g, (m, alt, u) => { u = safeUrl(u); return u ? hold(`<img src="${esc(u)}" alt="${esc(alt)}" style="max-width:100%;height:auto;border:0;display:block">`) : alt; });
  t = t.replace(/\[([^\]]+)\]\(((?:https?:\/\/|mailto:)[^()\s]+)\)/g, (m, label, u) => { const href = u.startsWith('mailto:') ? u : safeUrl(u); return href ? hold(`<a href="${esc(href)}" style="color:${C.blue}">${esc(label)}</a>`) : label; });
  t = t.replace(/https?:\/\/[^\s<>\u0002]+[^\s<>\u0002.,;:!?)'"\]]/g, (u) => { const href = safeUrl(u); return href ? hold(`<a href="${esc(href)}" style="color:${C.blue}">${esc(u)}</a>`) : u; });
  t = esc(t).replace(/\*\*(?=\S)([\s\S]+?)(?<=\S)\*\*/g, '<strong>$1</strong>').replace(/(^|[^\w*])\*(?=\S)([^*\n]+?)(?<=\S)\*(?!\w)/g, '$1<em>$2</em>');
  return t.replace(/\u0002(\d+)\u0002/g, (_, i) => keep[i] ?? '');
};
const button = (label, url) => {
  const u = safeUrl(url); if (!u) return `<p style="margin:0 0 16px">${esc(label)}</p>`;
  return `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:8px 0 22px"><tr><td bgcolor="${C.gold}" style="border-radius:8px;background:${C.gold}"><a href="${esc(u)}" style="display:inline-block;padding:13px 24px;${FONT};font-size:16px;font-weight:700;color:${C.navy};text-decoration:none">${esc(label)}</a></td></tr></table>`;
};
// Blank line = new paragraph. "# " heading, "- " list, "1. " numbered list, "> " quote, "---" rule, [button: Label](https://...).
export function messageToHtml(message) {
  const out = [];
  for (const raw of String(message ?? '').replace(/\r\n?/g, '\n').split(/\n\s*\n/)) {
    let lines = raw.replace(/^\n+|\s+$/g, '').split('\n');
    while (lines.length && lines.some((l) => l.trim())) {
      const first = lines[0].trim();
      const take = (re) => { const got = []; while (lines.length && re.test(lines[0].trim())) got.push(lines.shift().trim().replace(re, '')); return got; };
      let m;
      if (!first) lines.shift();
      else if ((m = first.match(/^(#{1,3})\s+(.+)$/))) { lines.shift(); const n = m[1].length; out.push(`<h${n} style="margin:${out.length ? 26 : 0}px 0 12px;${FONT};font-size:${[26, 21, 18][n - 1]}px;line-height:1.3;color:${C.navy}">${inline(m[2])}</h${n}>`); }
      else if (/^(?:-{3,}|_{3,}|\*{3,})$/.test(first)) { lines.shift(); out.push(`<hr style="border:0;border-top:1px solid ${C.line};margin:24px 0">`); }
      else if ((m = first.match(/^\[button:\s*([^\]]+)\]\(([^()\s]+)\)$/i))) { lines.shift(); out.push(button(m[1].trim(), m[2])); }
      else if (/^[-*•]\s+/.test(first)) out.push(`<ul style="margin:0 0 16px;padding-left:22px">${take(/^[-*•]\s+/).map((l) => `<li style="margin:0 0 6px">${inline(l)}</li>`).join('')}</ul>`);
      else if (/^\d+[.)]\s+/.test(first)) out.push(`<ol style="margin:0 0 16px;padding-left:22px">${take(/^\d+[.)]\s+/).map((l) => `<li style="margin:0 0 6px">${inline(l)}</li>`).join('')}</ol>`);
      else if (/^>\s?/.test(first)) out.push(`<blockquote style="margin:0 0 16px;padding:2px 0 2px 14px;border-left:3px solid ${C.line};color:${C.muted}">${take(/^>\s?/).map(inline).join('<br>')}</blockquote>`);
      else { const para = []; while (lines.length && lines[0].trim() && !/^(?:#{1,3}\s|[-*•]\s|\d+[.)]\s|>\s?|-{3,}$|\[button:)/i.test(lines[0].trim())) para.push(inline(lines.shift())); if (!para.length) para.push(inline(lines.shift())); out.push(`<p style="margin:0 0 16px">${para.join('<br>')}</p>`); }
    }
  }
  return out.join('\n');
}

const decode = (s) => s.replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&');
export const htmlToText = (html) => decode(String(html ?? '')
  .replace(/<(style|script|head|title)[\s\S]*?<\/\1>/gi, '').replace(/<div[^>]*display:\s*none[\s\S]*?<\/div>/gi, '')
  .replace(/<a\b[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi, (_, u, t) => { t = t.replace(/<[^>]+>/g, '').trim(); u = u.replace(/^mailto:/, ''); return !t ? '' : decode(t) === decode(u) ? t : `${t} (${u})`; })
  .replace(/<li[^>]*>/gi, '\n- ').replace(/<br\s*\/?>/gi, '\n').replace(/<\/(p|h\d|ul|ol|table|blockquote|div)>/gi, '\n\n').replace(/<hr[^>]*>/gi, '\n---\n\n').replace(/<[^>]+>/g, ''))
  .replace(/[ \t]+\n/g, '\n').replace(/\n[ \t]+/g, '\n').replace(/\n{3,}/g, '\n\n').trim();

// style 'branded' puts the message on a card with the CEI header; 'plain' reads like a note from a person.
export function wrapEmail({ body, subject = '', preheader = '', style = 'branded', footer = '', brand = {} }) {
  const name = esc(brand.name || 'Career Education Institute'), site = safeUrl(brand.siteUrl) || 'https://cei.ictraining.us/';
  const pre = preheader ? `<div style="display:none;max-height:0;overflow:hidden;opacity:0;mso-hide:all">${esc(preheader)}</div>` : '';
  const head = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"><title>${esc(subject)}</title></head>`;
  if (style === 'plain') return `${head}<body style="margin:0;padding:16px;background:#ffffff;${FONT};font-size:15px;line-height:1.55;color:${C.ink}">${pre}<div style="max-width:620px">${body}${footer ? `<div style="margin-top:28px;font-size:12px;line-height:1.5;color:${C.muted}">${footer}</div>` : ''}</div></body></html>`;
  return `${head}<body style="margin:0;padding:0;background:${C.paper}">${pre}<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${C.paper}"><tr><td align="center" style="padding:28px 12px"><table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:600px;background:#ffffff;border:1px solid ${C.line};border-radius:12px"><tr><td bgcolor="${C.navy}" style="padding:20px 32px;background:${C.navy};border-radius:11px 11px 0 0;border-bottom:4px solid ${C.gold}"><a href="${esc(site)}" style="${FONT};font-size:19px;font-weight:700;color:#ffffff;text-decoration:none">${name}</a></td></tr><tr><td style="padding:32px 32px 18px;${FONT};font-size:16px;line-height:1.6;color:${C.ink}">${body}</td></tr></table>${footer ? `<table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:600px"><tr><td align="center" style="padding:18px 24px;${FONT};font-size:12px;line-height:1.6;color:${C.muted}">${footer}</td></tr></table>` : ''}</td></tr></table></body></html>`;
}

// Removes what an imported HTML template must not carry. Email apps strip scripts anyway; this protects the preview.
export const cleanHtml = (html) => String(html ?? '').slice(0, 400000)
  .replace(/<(script|iframe|object|embed|form|base)\b[\s\S]*?<\/\1\s*>/gi, '').replace(/<\/?(script|iframe|object|embed|form|base|link|input|button)\b[^>]*>/gi, '')
  .replace(/\son\w+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, '').replace(/(href|src)\s*=\s*(["'])\s*(?:javascript|vbscript):[^"']*\2/gi, '$1="#"');

// The one way every email is made: { subject, message | html, preheader, style } + variables -> { subject, html, text }.
export function renderEmail(tpl, vars = {}, opts = {}) {
  const subject = oneLine(mergeTags(tpl.subject, vars), 250) || oneLine(opts.fallbackSubject || 'A message from Career Education Institute', 250);
  const preheader = oneLine(mergeTags(tpl.preheader, vars), 200);
  let html, plain;
  if (tpl.html) {
    html = mergeTags(cleanHtml(tpl.html), vars, esc);
    if (opts.footer) html = /<\/body>/i.test(html) ? html.replace(/<\/body>/i, () => `<div style="padding:18px;text-align:center;${FONT};font-size:12px;color:${C.muted}">${opts.footer}</div></body>`) : html + `<div style="padding:18px 0;${FONT};font-size:12px;color:${C.muted}">${opts.footer}</div>`;
  } else {
    const body = messageToHtml(mergeTags(tpl.message, vars));
    plain = body + (opts.footer ? `<p>--</p><p>${opts.footer}</p>` : '');
    html = wrapEmail({ body, subject, preheader, style: tpl.style || opts.style || 'branded', footer: opts.footer || '', brand: opts.brand });
  }
  return { subject, html, text: htmlToText(plain || html) };
}
