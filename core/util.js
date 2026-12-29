// Small helpers shared by every core module. Nothing here may use Node or DOM APIs beyond WebCrypto.
export class HttpError extends Error {
  constructor(status, message, extra) { super(message); this.status = status; this.extra = extra; }
}
export const fail = (status, message, extra) => { throw new HttpError(status, message, extra); };

export const randomToken = (bytes = 24) => {
  const b = crypto.getRandomValues(new Uint8Array(bytes));
  return btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};
export const newId = () => randomToken(12);
const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
export const sha256 = async (s) => hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)));
export const hmac = async (secret, s) => {
  const k = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return hex(await crypto.subtle.sign('HMAC', k, new TextEncoder().encode(s))).slice(0, 32);
};
export const sameText = (a, b) => {
  a = String(a ?? ''); b = String(b ?? '');
  let d = a.length ^ b.length;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ (b.charCodeAt(i % (b.length || 1)) || 0);
  return d === 0;
};

export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
export const cleanEmail = (s) => String(s ?? '').trim().toLowerCase().replace(/^mailto:/, '').replace(/^.*<([^>]+)>$/, '$1');
export const isEmail = (s) => typeof s === 'string' && s.length <= 254 && /^[^\s@<>"(),;:\\]+@[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+$/i.test(s);
export const safeUrl = (s) => { try { const u = new URL(String(s)); return ['https:', 'http:'].includes(u.protocol) ? u.href : ''; } catch { return ''; } };
export const oneLine = (s, max = 300) => String(s ?? '').replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
export const text = (s, max = 20000) => String(s ?? '').replace(/\r\n?/g, '\n').replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, '').slice(0, max);
export const tagList = (v) => [...new Set((Array.isArray(v) ? v : String(v ?? '').split(/[,;|]/)).map((t) => oneLine(t, 40).toLowerCase()).filter(Boolean))].slice(0, 50);
export const num = (v, min, max, dflt = min) => { const n = typeof v === 'number' ? v : parseFloat(String(v ?? '').replace(/[$,\s]/g, '')); return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : dflt; };
export const int = (v, min, max, dflt = min) => Math.round(num(v, min, max, dflt));
export const dayKey = (iso, tz = 'America/Los_Angeles') => new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(iso));
export const addDays = (iso, n) => new Date(new Date(iso).getTime() + n * 864e5).toISOString();
export const splitName = (name) => { const p = oneLine(name, 160).split(' ').filter(Boolean); return { first: p[0] || '', last: p.slice(1).join(' ') }; };
export const fullName = (p) => [p?.first, p?.last].filter(Boolean).join(' ');
// A spreadsheet or JSON date. Returns an ISO string, or '' when it can't be read.
export const toDate = (v) => {
  if (v == null || v === '') return '';
  if (typeof v === 'number' && v > 20000 && v < 80000) return new Date(Math.round((v - 25569) * 864e5)).toISOString(); // Excel serial
  const d = new Date(/^\d{4}-\d\d-\d\d$/.test(v) ? v + 'T12:00:00Z' : v);
  return Number.isNaN(+d) ? '' : d.toISOString();
};
