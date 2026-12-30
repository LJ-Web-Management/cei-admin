// Google Analytics data of the website: visitors, pages, where they come from, who they are and what they do.
import { api, el, fill, head, btn, card, when, tabs, table, save } from '../ui.js';
import { line } from '../chart.js';
import { glide } from '../motion.js';
import { makeCsv } from '../xlsx.js';
import { onLeave } from '../app.js';
import { RANGES, shift, change } from '../../core/search.js';
import { METRICS, points, nameOf, biggest, perVisit, clock } from '../../core/analytics.js';

const TABS = [['', 'Overview'], ['pages', 'Pages'], ['sources', 'Sources'], ['people', 'People'], ['events', 'Events']];
const view = { days: 28, metric: 'visitors', limit: 50 }; let got = null;
const n0 = (n) => Math.round(n || 0).toLocaleString('en-US'), short = (v) => (v >= 1000 ? `${+(v / 1000).toFixed(1)}k` : String(+v.toFixed(2))), pct = (v) => `${v.toFixed(1)}%`;
const NAMES = { visitors: ['Visitors', n0, short], visits: ['Visits', n0, short], views: ['Page views', n0, short], engaged: ['Engaged visits', pct, (v) => `${+v.toFixed(1)}%`] };
const day = (d) => new Date(d + 'T12:00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
const tile = (label, value, note, on) => el(on ? 'button' : 'div', { class: 'tile', ...(on ? { type: 'button', 'aria-pressed': String(on.on), onclick: on.pick } : {}) }, el('span', label), el('strong', value), note && el('small', note));
const versus = (now, was) => { const c = change(now, was); return c == null ? '' : Math.abs(c) < 0.5 ? 'About the same as before' : `${c > 0 ? 'Up' : 'Down'} ${n0(Math.abs(c))}% from ${n0(was)}`; };
const share = (rows, unit) => { const all = rows.reduce((n, r) => n + r[1], 0); return all ? el('ul', { class: 'shares' }, rows.map(([name, n]) => el('li', el('span', name), el('b', n / all < 0.01 ? '<1%' : `${Math.round(n / all * 100)}%`), el('small', `${n0(n)} ${unit}`), el('div', { class: 'meter' }, el('i', { style: { width: `${Math.max(1, n / all * 100)}%` } }))))) : el('p', { class: 'hint' }, 'Nothing recorded in this period yet.'); };
const ranges = (redraw) => { const s = el('div', { class: 'seg', role: 'group', 'aria-label': 'Period' }, RANGES.map(([v, l]) => el('button', { type: 'button', 'aria-pressed': String(v === view.days), onclick: () => { view.days = v; view.limit = 50; redraw(); document.querySelector('[data-seg=days] [aria-pressed=true]')?.focus({ preventScroll: true }); } }, l))); s.dataset.seg = 'days'; requestAnimationFrame(() => glide(s, 'analytics:days')); return s; };
const address = (p) => (p.startsWith('/') ? el('a', { href: `https://${got.site}${p}`, target: '_blank', rel: 'noopener' }, p) : nameOf('pages', p));
const more = (all, redraw) => all.length > view.limit && el('div', { class: 'pager' }, el('span', `${n0(view.limit)} of ${n0(all.length)}`), btn('Show more', () => { view.limit += 50; redraw(); }, { small: true }));
const rowsOf = (kind, g, [first, a, b], { cell = (n) => nameOf(kind, n), limit = Infinity } = {}) => table([{ label: first, class: 'wide', cell: (r) => cell(r[0]) }, { label: a, num: true, cell: (r) => n0(r[1]) }, { label: b, num: true, cell: (r) => n0(r[2]) }], g.ranges[view.days][kind].slice(0, limit), { empty: 'Nothing recorded in this period yet.' });
const download = (kind, g, cols) => btn('Export', () => save(`${kind}.csv`, makeCsv([cols, ...g.ranges[view.days][kind].map((r) => [nameOf(kind, r[0]), r[1], r[2]])]), 'text/csv'), { small: true });
const titled = (title, kind, g, cols, opt) => card(title, el('div', { class: 'row' }, el('span'), download(kind, g, cols)), rowsOf(kind, g, cols, opt));

export default async function analytics(page, [tab = '']) {
  let gone = false; onLeave(() => { gone = true; }); view.limit = 50; const body = el('div');
  const draw = () => {
    const g = got.data, y = scrollY; fill(page, head('Google Analytics', g ? `People on ${got.site}, ${day(shift(g.endDate, 1 - view.days))} to ${day(g.endDate)}. Updated ${when(got.at)}.` : `Who visits ${got.site} and what they do there.`, g && el('a', { class: 'btn', href: `https://analytics.google.com/analytics/web/#/p${g.property.replace(/\D/g, '')}/reports/intelligenthome`, target: '_blank', rel: 'noopener' }, 'Open in Google')),
      got.late && el('div', { class: 'alert' }, el('span', el('b', 'These numbers are out of date. '), 'The Search Console dashboard sends new ones every day, but the last arrived ', when(got.at), '. Check its last sync on GitHub.')),
      g ? [tabs(TABS, tab, 'analytics'), body] : card('Waiting for the first numbers', el('p', { class: 'hint' }, `The Search Console dashboard sends the numbers for ${got.site} after its daily sync. There’s nothing to set up here.`)));
    if (g) fill(body, ranges(draw), !g.daily.length && el('div', { class: 'alert' }, 'Google Analytics was just added to the website. Google can take a day or two to show the first visits.'), (VIEWS[tab] || VIEWS[''])(g, draw)); scrollTo(0, y);
  };
  got = await api.get('/analytics'); if (!gone) draw();
}

const VIEWS = {
  ''(g, redraw) {
    const { t, was } = g.ranges[view.days], [name, format, axis] = NAMES[view.metric], data = points(g, view.days, view.metric), v = perVisit(t);
    const pick = (k) => { const now = METRICS[k](t), old = was && METRICS[k](was), gap = now - old; return tile(NAMES[k][0], NAMES[k][1](now), was && (k !== 'engaged' ? versus(now, old) : Math.abs(gap) < 0.05 ? 'About the same as before' : `${gap > 0 ? 'Up' : 'Down'} ${Math.abs(gap).toFixed(1)} points`), { on: view.metric === k, pick: () => { view.metric = k; redraw(); document.querySelector('.tile[aria-pressed=true]')?.focus({ preventScroll: true }); } }); };
    return [el('div', { class: 'tiles pick' }, Object.keys(NAMES).map(pick)), !was && g.daily.length > 0 && el('p', { class: 'hint' }, `There’s no comparison yet: counting started ${day(g.firstDay)}.`),
      card(`${name} per ${data[0] && data[0].to !== data[0].day ? 'week' : 'day'}`, line(data, { name, format, axis }), el('p', { class: 'hint' }, 'Today is still being counted.')),
      el('div', { class: 'tiles' }, tile('New visitors', n0(t[1])), tile('Pages per visit', t[2] ? v.pages.toFixed(1) : '–'), tile('Active time per visit', t[2] ? clock(v.seconds) : '–'), tile('Events', n0(t[6]))),
      el('div', { class: 'two' }, card('How visits arrive', share(biggest(g, view.days, 'channels'), 'visits')), card('Most viewed pages', rowsOf('pages', g, ['Page', 'Views', 'Visitors'], { cell: address, limit: 8 }))),
      el('p', { class: 'hint' }, 'An engaged visit lasts over 10 seconds or opens 2 or more pages. People who opt out or block Google Analytics aren’t counted.')];
  },
  pages(g, redraw) { const all = g.ranges[view.days].pages, cols = ['Page', 'Views', 'Visitors']; return [card('Pages people view', el('div', { class: 'row' }, el('span'), download('pages', g, cols)), rowsOf('pages', g, cols, { cell: address, limit: view.limit }), more(all, redraw)), titled('Where visits start', 'landing', g, ['First page', 'Visits', 'Visitors'], { cell: address })]; },
  sources: (g) => [card('Channels', share(biggest(g, view.days, 'channels', 10), 'visits')), titled('What sends visits', 'sources', g, ['Source', 'Visits', 'Visitors'])],
  people: (g) => [el('div', { class: 'two' }, card('Devices', share(biggest(g, view.days, 'devices'), 'visitors')), card('Countries', share(biggest(g, view.days, 'countries', 8), 'visitors'))), titled('Cities', 'cities', g, ['City', 'Visitors', 'Visits'])],
  events: (g) => [titled('What people do', 'events', g, ['Event', 'Times', 'Visitors'])]
};
