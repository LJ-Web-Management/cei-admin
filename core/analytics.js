// What the Google Analytics page works out from the synced data. The Search Console dashboard collects it
// (scripts/analytics.mjs there) and sends it together with the Search Console numbers.
// Totals and daily rows: visitors, new visitors, visits, engaged visits, views, engaged seconds, events.
import { RANGES, shift } from './search.js';

export const LISTS = ['pages', 'landing', 'channels', 'sources', 'countries', 'cities', 'devices', 'events'];
const SIZE = 7, isRow = (r, n) => Array.isArray(r) && typeof r[0] === 'string' && r.length === n + 1 && r.slice(1).every(Number.isFinite), isTotals = (t) => Array.isArray(t) && t.length === SIZE && t.every(Number.isFinite);
export const complete = (g) => !!g && /^\d{4}-\d\d-\d\d$/.test(g.endDate) && Array.isArray(g.daily) && g.daily.every((r) => isRow(r, SIZE)) && RANGES.every(([r]) => { const x = g.ranges?.[r]; return x && isTotals(x.t) && (x.was === null || isTotals(x.was)) && LISTS.every((k) => Array.isArray(x[k]) && x[k].every((row) => isRow(row, 2))); });

export const METRICS = { visitors: (t) => t[0], visits: (t) => t[2], views: (t) => t[4], engaged: (t) => (t[2] ? t[3] / t[2] * 100 : 0) };
const plus = (a, b) => a.map((v, i) => v + b[i]), none = () => Array(SIZE).fill(0);
// Points for a chart: one a day, or one a week for long periods. Starts at the first day with data.
export function points(g, r, metric) {
  const from = shift(g.endDate, 1 - r), by = new Map(g.daily.filter((x) => x[0] >= from).map(([d, ...t]) => [d, t])), first = [...by.keys()].sort()[0]; if (!first) return [];
  let days = []; for (let d = first; d <= g.endDate; d = shift(d, 1)) days.push(d); const step = days.length > 120 ? 7 : 1; if (step > 1) days = days.slice(days.length % 7);
  const out = []; for (let i = 0; i < days.length; i += step) { const w = days.slice(i, i + step); out.push({ day: w[0], to: w.at(-1), value: METRICS[metric](w.reduce((t, d) => (by.has(d) ? plus(t, by.get(d)) : t), none())), has: true }); }
  return out;
}
const DEVICE = { mobile: 'Phone', desktop: 'Computer', tablet: 'Tablet', 'smart tv': 'TV' };
const EVENT = { page_view: 'Page view', session_start: 'Visit started', first_visit: 'First visit', user_engagement: 'Stayed on a page', scroll: 'Scrolled to the end', click: 'Clicked a link to another site', file_download: 'Downloaded a file', form_start: 'Started a form', form_submit: 'Sent a form', view_search_results: 'Searched the site', video_start: 'Started a video', video_progress: 'Watched part of a video', video_complete: 'Finished a video', add_to_cart: 'Added to cart', begin_checkout: 'Started checkout', purchase: 'Bought something' };
// Google's names in plain words.
export function nameOf(kind, n) {
  if (kind === 'sources' && n === '(direct) / (none)') return 'Typed in or bookmarked'; if (!n || n === '(not set)') return 'Not recorded';
  return kind === 'devices' ? DEVICE[n] || n : kind === 'events' ? EVENT[n] || n : kind === 'sources' ? n.replace(' / ', ', ') : n;
}
// The biggest few as [name, number], with the rest added together.
export const biggest = (g, r, kind, n = 6) => { const a = g.ranges[r][kind].filter((x) => x[1] > 0).map((x) => [nameOf(kind, x[0]), x[1]]); return a.length > n ? [...a.slice(0, n - 1), ['Everything else', a.slice(n - 1).reduce((t, x) => t + x[1], 0)]] : a; };
export const perVisit = (t) => ({ pages: t[2] ? t[4] / t[2] : 0, seconds: t[2] ? t[5] / t[2] : 0 });
export const clock = (s) => `${Math.floor(Math.round(s) / 60)}m ${String(Math.round(s) % 60).padStart(2, '0')}s`;
