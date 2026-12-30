// What the Search Console page works out from the synced data. Clicks and impressions add up, click rate is
// clicks / impressions, and position is weighted by impressions. The Search Console dashboard collects the data (scripts/send-to-panel.mjs there).
export const RANGES = [[7, '7 days'], [28, '28 days'], [90, '3 months'], [180, '6 months'], [365, '12 months'], [480, '16 months']];
export const PREV_RANGES = [7, 28, 90]; // these also have the period before, for changes per keyword and page
export const HISTORY_DAYS = 486; // Search Console keeps about 16 months
export const AI_START = '2026-05-18'; // first day of generative AI data in Search Console
export const AIS = ['Google AI', 'ChatGPT', 'Perplexity', 'Claude', 'Gemini', 'Copilot'];

const iso = (d) => d.toISOString().slice(0, 10), sum = (a, f) => a.reduce((t, x) => t + f(x), 0), n0 = (n) => Math.round(n || 0).toLocaleString('en-US');
export const shift = (day, n) => { const d = new Date(day + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return iso(d); };
export const period = (end, r) => ({ from: shift(end, 1 - r), to: end, before: shift(end, 1 - 2 * r), until: shift(end, -r), ok: 2 * r <= HISTORY_DAYS });
export const totals = (rows) => { const c = sum(rows, (r) => r[1]), i = sum(rows, (r) => r[2]); return { c, i, ctr: i ? c / i * 100 : 0, pos: i ? sum(rows, (r) => (r[3] || 0) * r[2]) / i : 0 }; };
export const cut = (rows, a, b) => (rows || []).filter((r) => r[0] >= a && r[0] <= b);
export const change = (now, was) => (was ? (now - was) / was * 100 : null);
// Periods are compared only when the data reaches back through the whole earlier one.
export const comparable = (f, r) => { const w = period(f.endDate, r); return w.ok && f.daily.length > 0 && f.daily[0][0] <= shift(w.before, 2); };
export function stats(f, r) { const w = period(f.endDate, r); return { now: totals(cut(f.daily, w.from, w.to)), was: comparable(f, r) ? totals(cut(f.daily, w.before, w.until)) : null }; }
export function aiStats(f, r) { const w = period(f.endDate, r), rows = f.ai?.daily; return { now: totals(cut(rows, w.from, w.to)), was: rows && w.before >= AI_START && comparable(f, r) ? totals(cut(rows, w.before, w.until)) : null }; }
// Points for a chart: one a day, or one a week for long periods. Starts at the first day with data.
export function series(rows, end, r, key = 'c') {
  const w = period(end, r), by = new Map(cut(rows, w.from, w.to).map((x) => [x[0], x])); let days = []; for (let d = w.from; d <= w.to; d = shift(d, 1)) days.push(d);
  const first = days.findIndex((d) => by.has(d)); if (first < 0) return []; days = days.slice(first);
  const step = days.length > 120 ? 7 : 1, out = []; if (step > 1) days = days.slice(days.length % 7); // whole weeks, ending on the last day
  for (let i = 0; i < days.length; i += step) { const g = days.slice(i, i + step), t = totals(g.map((d) => by.get(d)).filter(Boolean)); out.push({ day: g[0], to: g.at(-1), value: t[key], has: t.i > 0 }); }
  return out;
}
// Keywords (q) or pages (p) of a period, each with its change in clicks.
export function items(f, kind, r) {
  const old = comparable(f, r) && f.prev?.[r]?.[kind], was = old && new Map(old.map((x) => [x[0], x]));
  return (f.ranges[r]?.[kind] || []).map(([key, c, i, p]) => { const o = was && was.get(key); return { id: key, key, c, i, p, d: was ? c - (o ? o[1] : 0) : null, wasSeen: was ? (o ? o[2] : 0) : null, page: kind === 'q' ? f.queryPages?.[key] : undefined }; });
}
export const nearTop = (k) => k.p >= 8 && k.p <= 20;
export const rising = (k) => k.d > 0 || (k.d === 0 && k.wasSeen != null && k.i >= 20 && k.i >= k.wasSeen * 1.5);
export const pathOf = (u) => { try { const x = new URL(u); return decodeURIComponent(x.pathname + x.search); } catch { return String(u); } };

const A3 = 'usa:US can:CA gbr:GB ind:IN aus:AU phl:PH mex:MX pri:PR zaf:ZA deu:DE fra:FR esp:ES ita:IT bra:BR nld:NL irl:IE nzl:NZ sgp:SG pak:PK nga:NG are:AE sau:SA jpn:JP kor:KR chn:CN col:CO arg:AR chl:CL per:PE tto:TT jam:JM ken:KE gha:GH egy:EG tur:TR pol:PL swe:SE nor:NO dnk:DK fin:FI bel:BE che:CH aut:AT prt:PT grc:GR isr:IL mys:MY idn:ID tha:TH vnm:VN bgd:BD lka:LK dom:DO gtm:GT hnd:HN slv:SV cri:CR pan:PA ecu:EC ven:VE qat:QA kwt:KW hkg:HK gum:GU nic:NI bol:BO twn:TW ukr:UA rou:RO cze:CZ hun:HU';
const COUNTRY = Object.fromEntries(A3.split(' ').map((x) => x.split(':'))), region = new Intl.DisplayNames(['en'], { type: 'region' });
export const country = (c) => (COUNTRY[c] ? region.of(COUNTRY[c]) : String(c).toUpperCase());
export const device = (d) => ({ DESKTOP: 'Computer', MOBILE: 'Phone', TABLET: 'Tablet' })[d] || d;
const top = (a, n = 6) => { a = a.filter((x) => x[1] > 0).sort((x, y) => y[1] - x[1]); return a.length > n ? [...a.slice(0, n - 1), ['Everything else', sum(a.slice(n - 1), (x) => x[1])]] : a; };
// Where clicks come from: result type, device or country, as [name, clicks].
export function sources(f, r, by) {
  if (by === 'device') return top((f.ranges[r]?.d || []).map(([k, n]) => [device(k), n])); if (by === 'country') return top((f.ranges[r]?.c || []).map(([k, n]) => [country(k), n]));
  const w = period(f.endDate, r), ai = aiStats(f, r).now.c, type = (t) => totals(cut(f.types?.[t], w.from, w.to)).c;
  return top([['Regular results', Math.max(0, stats(f, r).now.c - ai)], ['AI results', ai], ['Images', type('image')], ['Videos', type('video')], ['News', type('news')], ['Discover', type('discover')]]);
}
export function aiSources(f, r, by, key = 'i') { const k = key === 'c' ? 1 : 2; return top((f.ai?.[by === 'device' ? 'd' : 'c']?.[r] || []).map((x) => [by === 'device' ? device(x[0]) : country(x[0]), x[k]])); }
// One row per AI: how often it showed or cited the site, the visits it sent, and whether robots.txt lets it in.
export function assistants(f, r, citations) {
  const w = period(f.endDate, r), g = aiStats(f, r), now = {}, was = {}, bots = f.check?.bots, fair = comparable(f, r);
  for (const [d, n, c] of f.visits?.daily || []) if (d >= w.from && d <= w.to) now[n] = (now[n] || 0) + c; else if (d >= w.before && d <= w.until) was[n] = (was[n] || 0) + c;
  const cited = citations && (citations.daily.length ? sum(cut(citations.daily, w.from, w.to), (x) => x[1]) : citations.total);
  return [...AIS, ...Object.keys(now).filter((n) => !AIS.includes(n))].map((n) => (n === 'Google AI'
    ? { name: n, shown: f.ai ? g.now.i : null, clicks: f.ai ? g.now.c : null, d: g.was ? g.now.c - g.was.c : null }
    : { name: n, shown: n === 'Copilot' && citations ? cited : null, clicks: f.visits ? now[n] || 0 : null, d: f.visits && fair ? (now[n] || 0) - (was[n] || 0) : null })).map((x) => ({ ...x, reads: bots && x.name in bots ? bots[x.name] : null })).sort((a, b) => (b.clicks ?? -1) - (a.clicks ?? -1));
}
export function aiPages(f, r) { const old = comparable(f, r) && f.ai?.prevPages?.[r], was = old && new Map(old.map((x) => [x[0], x[2]])); return (f.ai?.pages?.[r] || []).map(([key, c, i]) => ({ key, c, i, d: was ? i - (was.get(key) || 0) : null })).sort((a, b) => b.i - a.i); }

// ---- Site health, from the daily check ----------------------------------------------------------------
export function health(f) {
  const c = f.check; if (!c?.pages?.length) return null; const ok = c.pages.filter((p) => p.status === 200);
  if (!ok.length) return { blocked: [...new Set(c.pages.map((p) => p.status || 'no reply'))].join(', '), tests: [], pages: c.pages.length }; // a site that turns the checker away tells us nothing about its health
  const names = (a) => a.slice(0, 2).map((p) => pathOf(p.url)).join(', ') + (a.length > 2 ? ` and ${a.length - 2} more` : ''), pl = (n, w) => `${n} ${w}${n > 1 ? 's' : ''}`, tests = []; let group = 'seo';
  const t = (id, bad, title, note) => { const n = Array.isArray(bad) ? bad.length : Number(bad); tests.push({ id, group, ok: !n, title: n ? title(n) : '', note: n ? note(n) : '' }); };
  let a = c.pages.filter((p) => [404, 410].includes(p.status) || p.status >= 500 || /NOTFOUND|REFUSED|CERT/.test(p.error || '')); t('broken', a, (n) => `Repair ${pl(n, 'broken page')}`, (n) => `${names(a)} ${n > 1 ? 'don’t open but still show' : 'doesn’t open but still shows'} in search.`);
  const hid = ok.filter((p) => p.noindex); t('noindex', hid, (n) => `Allow Google to list ${pl(n, 'page')}`, (n) => `${names(hid)} ${n > 1 ? 'are' : 'is'} marked “noindex”.`);
  t('blocked', c.blocked, () => 'Let Google in', () => 'robots.txt tells Google to stay out of the whole site.');
  if (f.sitemaps) { const un = f.sitemaps.filter((m) => !m.parent && m.status !== 404 && !m.listed); t('nomap', !f.sitemaps.length, () => 'Add a sitemap', () => 'None was found.'); t('unsent', un, (n) => `Submit ${pl(n, 'sitemap')}`, (n) => `Google hasn’t been given ${un.slice(0, 2).map((m) => pathOf(m.path)).join(', ')}${n > 2 ? ` and ${n - 2} more` : ''}.`); }
  const bare = ok.filter((p) => !p.title), long = ok.filter((p) => p.title.length > 65), nod = ok.filter((p) => !p.desc), h1 = ok.filter((p) => p.h1 !== 1);
  t('title', bare, (n) => `Add ${pl(n, 'missing page title')}`, () => names(bare)); t('long', long, (n) => `Shorten ${pl(n, 'page title')}`, (n) => `Over 65 characters, so Google may cut ${n > 1 ? 'them' : 'it'} off: ${names(long)}`);
  t('desc', nod, (n) => `Write ${pl(n, 'page description')}`, () => `Missing on ${names(nod)}`); t('h1', h1, (n) => `Use one main heading on ${pl(n, 'page')}`, () => names(h1));
  t('alt', sum(ok, (p) => p.noalt), (n) => `Describe ${pl(n, 'image')}`, () => 'Missing alt text, which helps image search and screen readers.');
  group = 'ai'; const shut = Object.keys(c.bots || {}).filter((b) => !c.bots[b]), few = (id, list, title, note) => t(id, list, (n) => title(pl(n, 'page')), () => note(names(list), list.length > 1));
  t('bots', shut, () => `Let ${shut.join(', ')} read the site`, () => 'robots.txt keeps them out, so they can’t cite you.');
  few('ld', ok.filter((p) => !p.ld.length), (n) => `Add structured data to ${n}`, (l, many) => `Tells AI what ${l} ${many ? 'are' : 'is'} about.`);
  few('words', ok.filter((p) => p.words < 150), (n) => `Put more text in ${n}`, (l, many) => `${l} ${many ? 'have' : 'has'} little text in the page source, which is all many AI crawlers read.`);
  few('asks', ok.filter((p) => !p.asks), (n) => `Add question headings to ${n}`, (l) => `Ask the question, then answer it in one or two sentences: ${l}`);
  few('dated', ok.filter((p) => !p.dated), (n) => `Show a date on ${n}`, (l) => `AI tools prefer content they can tell is current: ${l}`);
  return { tests, pages: c.pages.length, at: c.at, llms: c.llms };
}

// ---- Blog ideas, from real searches -------------------------------------------------------------------
const STOP = new Set('a an the to of in on for is are be do does can i you my your and or how what when where who why which with without get near me best free online el la los las de es un una que como en y'.split(' '));
const words = (q) => q.toLowerCase().replace(/[^\p{L}\p{N} ]/gu, ' ').split(/\s+/).filter((w) => w && !STOP.has(w)).map((w) => w.replace(/(ies|es|s)$/, ''));
const ACRONYM = /\b(osha|cdl|eldt|swppp|hazwoper|scorm|epa|dot|ai|hvac|ppe|cna|emt|iicrc|cpr|ghs|sds|nfpa|cfr|lms|us|usa)\b/gi, ASK = /^(how|what|when|where|who|why|which|can|do|does|is|are|should|will)\b/i;
export const titled = (q) => { let t = q.trim().replace(/\bi\b/g, 'I').replace(ACRONYM, (m) => m.toUpperCase()); t = t[0].toUpperCase() + t.slice(1); return ASK.test(q) && !/^how to\b|\?$/i.test(t) ? t + '?' : t; };
const score = (x) => (x.i + x.c * 40) * (ASK.test(x.q) ? 2.5 : 1) * (x.p >= 5 && x.p <= 40 ? 1.3 : 0.8);
export function ideas(f, max = 18) {
  const used = new Set(), out = [], pool = (f.ranges[90]?.q || []).map(([q, c, i, p]) => ({ q, c, i, p, w: words(q) })).filter((x) => x.w.length > 1 && x.q.length < 90 && !/["()|]|site:|https?:|www\.|\.(com|us|org|work)\b|ictraining|career education institute/i.test(x.q)).sort((a, b) => score(b) - score(a));
  for (const x of pool) {
    if (used.has(x.q)) continue; used.add(x.q);
    const kin = pool.filter((y) => { if (used.has(y.q)) return false; const n = y.w.filter((w) => x.w.includes(w)).length; return n >= 2 && n / Math.min(x.w.length, y.w.length) >= 0.6; }); kin.forEach((y) => used.add(y.q));
    if (x.p < 4 && x.c) continue; // already near the top
    out.push({ q: x.q, title: titled(x.q), p: x.p, i: x.i + sum(kin, (y) => y.i), also: kin.slice(0, 5).map((y) => y.q), page: f.queryPages?.[x.q], s: score(x) + sum(kin, (y) => y.i) });
  }
  return out.sort((a, b) => b.s - a.s).slice(0, max);
}
export const brief = (x) => `${x.title}\nMain search: ${x.q}\n${x.also.length ? `Also answer:\n- ${x.also.join('\n- ')}\n` : ''}${x.page ? `Page Google shows now: ${x.page}\n` : ''}`;

// ---- Suggestions --------------------------------------------------------------------------------------
export function advice(f) {
  const { now: a, was: b } = stats(f, 28), out = [], s = (w, id, title, note, tab, go) => out.push({ w, id, title, note, tab, go }), bad = (f.sitemaps || []).filter((m) => m.errors);
  if (b && b.i >= 300 && a.i < b.i * 0.5) s(100 + Math.log(b.i) * 5, 'drop', 'Visibility dropped sharply', `Impressions fell from ${n0(b.i)} to ${n0(a.i)}. Check whether pages were removed or dropped from Google.`, 'seo', 'Check health');
  if (bad.length) s(95, 'maperrors', 'Google found sitemap errors', `${n0(sum(bad, (m) => m.errors))} to look at in ${pathOf(bad[0].path)}.`, 'sitemaps', 'Open sitemaps');
  if (b && b.i >= 300 && a.i > b.i * 1.25 && a.ctr < b.ctr * 0.8) s(70 + Math.log(a.i) * 3, 'ctr', 'More people see you, a smaller share click', `Impressions rose from ${n0(b.i)} to ${n0(a.i)}, but the click rate slipped from ${b.ctr.toFixed(2)}% to ${a.ctr.toFixed(2)}%. Try clearer titles on your most-seen pages.`, 'pages', 'See pages');
  if (a.i >= 2000 && a.pos > 30) s(60 + Math.log(a.i) * 3, 'low', 'Lots of views, low ranking', `${n0(a.i)} impressions but only ${n0(a.c)} clicks, at an average position of ${a.pos.toFixed(0)}. Pick a few pages and make them stronger.`, 'ideas', 'See ideas');
  if (b && b.c >= 20 && a.c >= b.c * 1.4) s(65 + Math.log(a.c) * 4, 'up', 'Clicks are climbing', `They went from ${n0(b.c)} to ${n0(a.c)}. Add another article while it lasts.`, 'ideas', 'See ideas');
  const near = (f.ranges[28]?.q || []).filter((q) => q[3] >= 8 && q[3] <= 20 && q[2] >= 20).sort((x, y) => y[2] - x[2]); if (near.length > 4) s(55 + Math.log(sum(near, (q) => q[2])) * 2, 'near', `${near.length} keywords are close to page 1`, `Start with “${near[0][0]}”.`, 'keywords', 'See keywords');
  if (f.sitemaps && !f.sitemaps.length) s(58, 'nomap', 'No sitemap found', 'Adding one helps Google find every page.', 'sitemaps', 'Open sitemaps');
  return out.sort((x, y) => y.w - x.w).slice(0, 5);
}
export function aiAdvice(f) {
  if (!f.ai) return []; const out = [], s = (w, id, title, note) => out.push({ w, id: 'ai-' + id, title, note }), pages = f.ai.pages?.[28] || [], { now: a, was: b } = aiStats(f, 28);
  if (b && b.i >= 200 && a.i < b.i * 0.6) s(95, 'less', 'AI is showing you less', `It went from ${n0(b.i)} times to ${n0(a.i)}. Refresh the pages it used to pick.`);
  const seen = pages.filter((r) => r[2] >= 100 && !r[1]).sort((x, y) => y[2] - x[2])[0], best = pages.filter((r) => r[1] > 0).sort((x, y) => y[1] - x[1])[0];
  if (seen) s(60 + Math.log(seen[2]) * 5, 'noclick', 'Shown a lot, never clicked', `${pathOf(seen[0])} was shown ${n0(seen[2])} times in AI results with no clicks. Offer something an answer can’t copy: a template, checklist or price.`);
  if (best) s(55 + Math.log(best[1] + 1) * 12, 'copy', 'Copy what works here', `${pathOf(best[0])} got ${n0(best[1])} ${best[1] > 1 ? 'clicks' : 'click'} from AI. Use the same layout on similar pages.`);
  if (b && b.i >= 100 && a.i >= b.i * 1.5) s(62 + Math.log(a.i) * 2, 'more', 'AI is picking you more', `It went from ${n0(b.i)} times to ${n0(a.i)}. Add related questions while it’s climbing.`);
  return out.sort((x, y) => y.w - x.w);
}

// ---- Files people add: links from Search Console, citations from Bing -----------------------------------
const hostOf = (s) => { try { return new URL(/^https?:/i.test(s) ? s : 'https://' + s).hostname.replace(/^www\./, '').toLowerCase(); } catch { return ''; } }, digits = (x) => Number(String(x ?? '').replace(/[^\d.]/g, '')) || 0;
export function readLinks(tables) {
  const m = new Map();
  for (const [h, ...rows] of tables) {
    if (!h || /target|anchor|text/i.test(h[0]) || !(/link|site|domain/i.test(h[0]) || /^https?:/i.test(rows[0]?.[0] || ''))) continue; const counted = h.length > 1 && /link|pages/i.test(h[1]) && rows.every((r) => /^[\d,. ]*$/.test(r[1] || ''));
    for (const r of rows) { const d = hostOf(r[0] || ''); if (d.includes('.')) m.set(d, (m.get(d) || 0) + (counted ? Number(String(r[1]).replace(/\D/g, '')) || 1 : 1)); }
  }
  return [...m].sort((a, b) => b[1] - a[1]);
}
export function readCitations(tables) {
  const out = { total: 0, daily: [] }; let found = false;
  for (const [h, ...rows] of tables) {
    const c = (h || []).findIndex((x) => /citation/i.test(x) && !/share|page/i.test(x)); if (c < 0) continue; found = true; const d = h.findIndex((x) => /date|day/i.test(x));
    if (d >= 0) out.daily = rows.map((r) => { const t = new Date(/^\d{4}-\d\d-\d\d/.test(r[d]) ? r[d].slice(0, 10) + 'T00:00:00Z' : r[d] + ' UTC'); return [Number.isNaN(+t) ? '' : iso(t), digits(r[c])]; }).filter((r) => r[0]);
    out.total = Math.max(out.total, sum(rows, (r) => digits(r[c])));
  }
  return found ? out : null;
}
