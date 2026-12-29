// Which hero background and which popup to show. The website's widget, the admin panel's preview and the
// server all import this one file, so the preview always matches the site.

export const SEASONS = { winter: ['12-01', '02-29'], spring: ['03-01', '05-31'], summer: ['06-01', '08-31'], autumn: ['09-01', '11-30'] };

const pad = (n) => String(n).padStart(2, '0');
// Calendar parts of a moment, in the visitor's own time or in a fixed time zone.
export function partsOf(date, timeZone) {
  if (!timeZone || timeZone === 'visitor') return { md: `${pad(date.getMonth() + 1)}-${pad(date.getDate())}`, hm: `${pad(date.getHours())}:${pad(date.getMinutes())}`, dow: date.getDay() };
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone, month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', weekday: 'short', hourCycle: 'h23' }).formatToParts(date).map((x) => [x.type, x.value]));
  return { md: `${p.month}-${p.day}`, hm: `${p.hour}:${p.minute}`, dow: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(p.weekday) };
}
// Both ends count, and a range may run past the end (Dec 27 to Jan 2, or 8 PM to 6 AM).
export const inRange = (v, from, to) => (!from && !to) || (!from ? v <= to : !to ? v >= from : from <= to ? v >= from && v <= to : v >= from || v <= to);
// Times stop just before their end, so 06:00-18:00 and 18:00-06:00 never overlap.
export const inTime = (v, from, to) => (!from && !to) || (from === to) || (!from ? v < to : !to ? v >= from : from < to ? v >= from && v < to : v >= from || v < to);

export function heroMatches(h, now) {
  if (!h || h.enabled === false) return false;
  const [from, to] = h.when === 'dates' ? [h.from, h.to] : SEASONS[h.when] || ['', ''];
  return inRange(now.md, from, to) && inTime(now.hm, h.timeFrom, h.timeTo) && (!h.days?.length || h.days.includes(now.dow));
}
// Backgrounds are tried from the top of the list; the first one that fits is shown.
export const pickHero = (list, date = new Date(), timeZone = 'visitor') => { const now = partsOf(date, timeZone); return (list || []).find((h) => heroMatches(h, now)) || null; };

export const normalPath = (p) => { p = String(p || '/').split(/[?#]/)[0].replace(/index\.html$/, ''); if (!p.startsWith('/')) p = '/' + p; return p.endsWith('/') ? p : p + '/'; };
// "/training/*" matches everything below it, "/faq" only that page.
export const pathMatches = (rule, path) => {
  rule = String(rule || '').trim(); if (!rule) return false;
  try { if (/^https?:/i.test(rule)) rule = new URL(rule).pathname; } catch { return false; }
  if (rule.includes('*')) return new RegExp('^' + rule.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*') + '$').test(normalPath(path));
  return normalPath(rule) === normalPath(path);
};
export const isCoursePage = (path) => /^\/(training|courses)\/[^/]+\/$/.test(normalPath(path));
export function popupOnPage(p, path) {
  path = normalPath(path);
  if ((p.exclude || []).some((r) => pathMatches(r, path))) return false;
  const t = p.pages?.length ? p.pages : ['all'];
  return t.some((k) => k === 'all' || (k === 'home' && path === '/') || (k === 'courses' && isCoursePage(path)) || (k === 'blog' && path.startsWith('/blog/')) || (k === 'custom' && (p.paths || []).some((r) => pathMatches(r, path))));
}
export function popupActive(p, date = new Date()) {
  if (p.enabled === false) return false;
  const t = date.toISOString();
  return (!p.startsAt || t >= p.startsAt) && (!p.endsAt || t <= p.endsAt);
}
// seen: { at: ms when this visitor last saw it, session: true if seen in this session }
export function popupDue(p, seen, date = new Date()) {
  if (p.frequency === 'always' || !seen) return true;
  if (p.frequency === 'session') return !seen.session;
  if (p.frequency === 'days') return +date - seen.at >= (p.everyDays || 7) * 864e5;
  return false; // 'once': the first time this visitor opens the site
}
