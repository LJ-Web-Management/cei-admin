// Collects everything Google knows about one website: Search Console, Google Analytics (visits sent by AI assistants),
// and a light health check of the site itself. The same method, limits and data as the Search Console dashboard.
import { createSign } from 'node:crypto';
import { RANGES, PREV_RANGES, HISTORY_DAYS, AI_START, shift } from '../core/search.js';

const LIMITS = { q: 500, p: 120, c: 40, d: 5 }, DIMS = { q: 'query', p: 'page', c: 'country', d: 'device' };
const GSC = 'https://www.googleapis.com/webmasters/v3', READ = 'https://www.googleapis.com/auth/webmasters.readonly', GA = 'https://www.googleapis.com/auth/analytics.readonly';
const UA = 'Mozilla/5.0 (compatible; CEIAdminSiteCheck/1.0)', MAX_PAGES = 6, MAX_MAPS = 60;
const err = (kind, message) => Object.assign(new Error(message), { kind }), round = (n) => Math.round((n || 0) * 100) / 100, b64 = (v) => Buffer.from(JSON.stringify(v)).toString('base64url');
export const siteHost = (h) => h.toLowerCase().replace(/^www\./, '');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export function searchConsole({ fetch = globalThis.fetch, log = console, pause = 1500 } = {}) {
  async function tokenFor(cred, scope) {
    let body;
    if (cred.type === 'service_account') {
      const now = Math.floor(Date.now() / 1000), head = `${b64({ alg: 'RS256', typ: 'JWT' })}.${b64({ iss: cred.client_email, scope, aud: 'https://oauth2.googleapis.com/token', iat: now, exp: now + 3600 })}`; let sig;
      try { sig = createSign('RSA-SHA256').update(head).sign(cred.private_key, 'base64url'); } catch { throw err('auth', 'The private key in the Google key file is damaged. Paste the whole file again.'); }
      body = new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: `${head}.${sig}` });
    } else body = new URLSearchParams({ grant_type: 'refresh_token', client_id: cred.client_id, client_secret: cred.client_secret, refresh_token: cred.refresh_token });
    let r; try { r = await fetch('https://oauth2.googleapis.com/token', { method: 'POST', body, signal: AbortSignal.timeout(30000) }); } catch { throw err('temp', 'Google did not answer.'); }
    const j = await r.json().catch(() => ({})); if (!r.ok) throw err(r.status >= 500 || r.status === 429 ? 'temp' : 'auth', `Google refused the key: ${j.error_description || j.error || r.status}`);
    return j.access_token;
  }
  async function call(token, url, body) {
    for (let n = 1; ; n++) {
      let r; try { r = await fetch(url, { method: body ? 'POST' : 'GET', headers: { authorization: `Bearer ${token}`, ...(body ? { 'content-type': 'application/json' } : {}) }, body: body && JSON.stringify(body), signal: AbortSignal.timeout(60000) }); } catch { if (n < 4) { await sleep(pause * n * n); continue; } throw err('temp', 'Google did not answer.'); }
      const raw = await r.text(); let j = {}; try { j = raw ? JSON.parse(raw) : {}; } catch { /* not JSON */ } if (r.ok) return j;
      if ((r.status === 429 || r.status >= 500) && n < 4) { await sleep(pause * n * n); continue; }
      throw Object.assign(err('temp', `Google: ${String(j.error?.message || `HTTP ${r.status}`).slice(0, 300)}`), { off: /has not been used|is disabled|SERVICE_DISABLED/i.test(raw) });
    }
  }

  // The site's own property if there is one, or else the property of the whole domain, filtered to this address.
  async function findProperty(creds, host) {
    const found = [], errors = [];
    for (const cred of creds) {
      try {
        const token = await tokenFor(cred, READ);
        for (const s of (await call(token, `${GSC}/sites`)).siteEntry || []) {
          if (s.permissionLevel === 'siteUnverifiedUser') continue;
          const domain = s.siteUrl.startsWith('sc-domain:') ? s.siteUrl.slice(10) : null, prefix = domain ? null : new URL(s.siteUrl);
          if (domain === host) found.push([0, s, token]); else if (prefix && siteHost(prefix.hostname) === host && prefix.pathname === '/') found.push([prefix.protocol === 'https:' ? 1 : 2, s, token]); else if (domain && host.endsWith('.' + domain)) found.push([1000 - domain.length, s, token]);
        }
      } catch (e) { errors.push(e); }
    }
    const best = found.sort((a, b) => a[0] - b[0])[0]; if (best) return { siteUrl: best[1].siteUrl, token: best[2], filtered: best[0] > 2 };
    if (errors.length) throw errors[0];
    throw err('access', `This Google account can’t see ${host} in Search Console. In Search Console, open Settings, then Users and permissions, and add ${creds.map((c) => c.client_email).find(Boolean) || 'the account'}.`);
  }

  async function collect({ token, siteUrl, filtered }, host, endDate) {
    const at = `${GSC}/sites/${encodeURIComponent(siteUrl)}`, only = filtered ? { dimensionFilterGroups: [{ filters: [{ dimension: 'page', operator: 'includingRegex', expression: `^https?://(www\\.)?${host.replace(/[.]/g, '\\.')}/` }] }] } : {};
    const q = async (from, to, dimensions, rowLimit, x = {}) => ((await call(token, `${at}/searchAnalytics/query`, { startDate: from, endDate: to, dimensions, rowLimit, dataState: 'all', ...only, ...x })).rows || []);
    const rows = async (...a) => (await q(...a)).map((r) => [r.keys[0], r.clicks, r.impressions, round(r.position)]), three = async (...a) => (await rows(...a)).map((r) => r.slice(0, 3));
    const extra = async (name, fn) => { try { return await fn(); } catch (e) { log.warn?.(`Search Console, ${name}: ${e.message}`); return null; } }; // a problem here never costs the core numbers
    const start = shift(endDate, 1 - HISTORY_DAYS), out = { siteUrl, filtered, host, endDate, daily: await rows(start, endDate, ['date'], 25000), ranges: {} };
    for (const [r] of RANGES) { out.ranges[r] = {}; for (const [k, dim] of Object.entries(DIMS)) out.ranges[r][k] = await rows(shift(endDate, 1 - r), endDate, [dim], LIMITS[k]); }
    out.prev = await extra('earlier period', async () => { const o = {}; for (const r of PREV_RANGES) { const a = shift(endDate, 1 - 2 * r), b = shift(endDate, -r); o[r] = { q: await rows(a, b, ['query'], LIMITS.q), p: await rows(a, b, ['page'], LIMITS.p) }; } return o; });
    out.queryPages = await extra('pages per keyword', async () => { const best = {}; for (const row of await q(shift(endDate, -27), endDate, ['query', 'page'], 2000)) { const [k, page] = row.keys, b = best[k]; if (!b || row.clicks > b[1] || (row.clicks === b[1] && row.impressions > b[2])) best[k] = [page, row.clicks, row.impressions]; } return Object.fromEntries(Object.entries(best).map(([k, v]) => [k, v[0]])); });
    out.ai = await extra('AI results', async () => {
      const ai = { scope: 'generativeAi', type: 'web' }, since = (d) => (d > AI_START ? d : AI_START), o = { daily: await three(since(start), endDate, ['date'], 25000, ai), pages: {}, prevPages: {}, c: {}, d: {} };
      for (const r of PREV_RANGES) { o.pages[r] = await three(shift(endDate, 1 - r), endDate, ['page'], 100, ai); const b = shift(endDate, 1 - 2 * r); if (b >= AI_START) o.prevPages[r] = await three(b, shift(endDate, -r), ['page'], 250, ai); }
      for (const [r] of RANGES) for (const [k, dim] of [['c', 'country'], ['d', 'device']]) o[k][r] = await three(since(shift(endDate, 1 - r)), endDate, [dim], 30, ai);
      return o;
    });
    out.types = {}; for (const type of ['image', 'video', 'news', 'discover']) out.types[type] = await extra(type, () => three(start, endDate, ['date'], 25000, { type })) || [];
    const home = `https://${host}/`, seen = [...out.ranges[480].p, ...out.ranges[28].p].map((r) => r[0]);
    out.sitemaps = await extra('sitemaps', async () => {
      const sent = ((await call(token, `${at}/sitemaps`)).sitemap || []).filter((m) => inside(m.path, host)).map((m) => ({ path: m.path, read: m.lastDownloaded || null, pending: !!m.isPending, errors: Number(m.errors || 0), warnings: Number(m.warnings || 0), urls: (m.contents || []).reduce((a, c) => a + (c.type === 'web' || !c.type ? Number(c.submitted || 0) : 0), 0) }));
      return findSitemaps(fetch, host, [home, ...seen], sent);
    });
    out.check = await extra('site check', () => checkSite(fetch, home, out.ranges[28].p.map((r) => r[0]).filter((u) => inside(u, host))));
    return out;
  }

  // Visits from ChatGPT, Perplexity, Claude and others. Needs the Analytics APIs turned on and the account added as a Viewer.
  async function aiVisits(creds, host, endDate) {
    const sa = creds.find((c) => c.client_email) || {}, status = { state: 'no_access', email: sa.client_email || '', project: sa.project_id || '' }, seen = new Set(); let best = null;
    const word = (f, v, matchType = 'EXACT') => ({ filter: { fieldName: f, stringFilter: { matchType, value: v } } }), here = { orGroup: { expressions: [word('hostName', host), word('hostName', 'www.' + host)] } };
    const isAI = { andGroup: { expressions: [here, { orGroup: { expressions: [word('sessionSource', SOURCES, 'PARTIAL_REGEXP'), word('sessionMedium', 'ai-assistant')] } }] } };
    for (const cred of creds) {
      try {
        const token = await tokenFor(cred, GA), props = []; let page = '';
        do { const r = await call(token, `https://analyticsadmin.googleapis.com/v1beta/accountSummaries?pageSize=200${page && `&pageToken=${encodeURIComponent(page)}`}`); for (const a of r.accountSummaries || []) for (const p of a.propertySummaries || []) if (!seen.has(p.property)) { seen.add(p.property); props.push(p.property); } page = r.nextPageToken || ''; } while (page);
        for (const p of props) {
          const run = async (names, dimensionFilter, startDate) => ((await call(token, `https://analyticsdata.googleapis.com/v1beta/${p}:runReport`, { dateRanges: [{ startDate, endDate }], metrics: [{ name: 'sessions' }], limit: '100000', dimensions: names.map((name) => ({ name })), dimensionFilter })).rows || []).map((x) => [...x.dimensionValues.map((d) => d.value), Number(x.metricValues[0].value)]);
          try { const total = (await run(['hostName'], here, shift(endDate, 1 - HISTORY_DAYS))).reduce((n, r) => n + r[1], 0); if (total && (!best || total > best.total)) best = { total, run }; } catch (e) { if (e.off) status.state = 'api_off'; log.warn?.(`Analytics: ${e.message}`); } // tracked twice: the fuller one wins
        }
      } catch (e) { if (e.off) status.state = 'api_off'; log.warn?.(`Analytics: ${e.message}`); }
    }
    if (!best) return { status, visits: null };
    const add = (list) => { const m = new Map(); for (const [a, b, n] of list) { const k = `${a}\n${b}`; m.set(k, (m.get(k) || 0) + n); } return [...m].map(([k, n]) => [...k.split('\n'), n]); };
    try {
      const daily = add((await best.run(['date', 'sessionSource'], isAI, shift(endDate, 1 - HISTORY_DAYS))).map(([d, s, n]) => [`${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6, 8)}`, aiName(s), n])).sort((a, b) => a[0].localeCompare(b[0]));
      const pages = add((await best.run(['landingPage', 'sessionSource'], isAI, shift(endDate, -89))).map(([u, s, n]) => [`https://${host}${u.startsWith('/') ? u : '/'}`, aiName(s), n])).sort((a, b) => b[2] - a[2]).slice(0, 100);
      return { status: { ...status, state: 'on' }, visits: { daily, pages } };
    } catch (e) { log.warn?.(`Analytics: ${e.message}`); return { status: { ...status, state: 'error' }, visits: null }; }
  }

  return {
    async collect({ secret, host, today }) {
      host = siteHost(host); let creds; try { creds = JSON.parse(secret); } catch { throw err('auth', 'The saved Google key is not a complete key file. Paste it again in API keys.'); } creds = [creds].flat();
      const endDate = shift(today, -2), property = await findProperty(creds, host), data = await collect(property, host, endDate), a = await aiVisits(creds, host, endDate); // Search Console runs about two days behind
      return { ...data, analytics: a.status, visits: a.visits };
    }
  };
}

const NAMES = [['ChatGPT', /chatgpt|chat-gpt|openai/i], ['Perplexity', /perplexity/i], ['Claude', /claude|anthropic/i], ['Gemini', /gemini|bard\.google/i], ['Copilot', /copilot|edgepilot|edgeservices/i], ['Grok', /grok|(^|\.)x\.ai/i], ['DeepSeek', /deepseek/i], ['Meta AI', /(^|\.)meta\.ai/i], ['Mistral', /mistral/i]];
const SOURCES = 'chatgpt|chat-gpt|openai|perplexity|claude\\.ai|anthropic|gemini\\.google|bard\\.google|copilot|edgepilot|edgeservices|grok|(^|\\.)x\\.ai|deepseek|(^|\\.)meta\\.ai|mistral|(^|\\.)you\\.com$|phind|poe\\.com|iask\\.ai';
const aiName = (s) => (NAMES.find(([, re]) => re.test(s)) || ['Other AI'])[0];

// ---- The site itself: its home page, most-seen pages, robots.txt, llms.txt and sitemaps -------------------
const inside = (u, host) => { try { const x = new URL(u); return /^https?:$/.test(x.protocol) && siteHost(x.hostname) === host; } catch { return false; } };
async function get(fetch, url) { const r = await fetch(url, { headers: { 'user-agent': UA, accept: 'text/html,text/plain,*/*' }, redirect: 'follow', signal: AbortSignal.timeout(15000) }); return { status: r.status, type: r.headers.get('content-type') || '', robots: r.headers.get('x-robots-tag') || '', text: (await r.text()).slice(0, 3e6) }; }
const attr = (tag, name) => { const m = tag.match(new RegExp(`\\s${name}\\s*=\\s*("([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i')); return m ? (m[2] ?? m[3] ?? m[4] ?? '') : null; };
const char = (n) => { try { return String.fromCodePoint(n); } catch { return ''; } };
const decode = (s) => s.replace(/&#x([0-9a-f]+);/gi, (_, n) => char(parseInt(n, 16))).replace(/&#(\d+);/g, (_, n) => char(Number(n))).replace(/&nbsp;/g, ' ').replace(/&quot;/g, '"').replace(/&(apos|rsquo|lsquo);/g, "'").replace(/&[mn]dash;/g, '-').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
export function readPage(html, robotsHeader = '') {
  const ld = new Set(); for (const m of html.matchAll(/<script\b[^>]*application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi)) for (const t of m[1].matchAll(/"@type"\s*:\s*"([^"]{1,60})"/g)) ld.add(t[1]);
  const doc = html.replace(/<!--[\s\S]*?-->/g, '').replace(/<(script|style|noscript|template|svg)\b[\s\S]*?<\/\1>/gi, ''), metas = doc.match(/<meta\b[^>]*>/gi) || [], imgs = doc.match(/<img\b[^>]*>/gi) || [];
  const meta = (n) => { const t = metas.find((x) => (attr(x, 'name') || '').toLowerCase() === n); return t ? decode(attr(t, 'content') || '').trim() : ''; };
  return {
    title: decode((doc.match(/<title[^>]*>([\s\S]*?)<\/title>/i) || [, ''])[1]).replace(/\s+/g, ' ').trim().slice(0, 300), desc: meta('description').length, h1: (doc.match(/<h1\b/gi) || []).length,
    noalt: imgs.filter((t) => attr(t, 'alt') === null && !/\salt(\s|\/?>)/i.test(t)).length, ld: [...ld].slice(0, 20),
    words: decode(doc.replace(/<(head|nav|footer|header)\b[\s\S]*?<\/\1>/gi, ' ').replace(/<[^>]+>/g, ' ')).split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w)).length,
    asks: (doc.match(/<(h[2-4]|summary|button|dt)\b[^>]*>[\s\S]*?<\/\1>/gi) || []).filter((h) => /\?\s*$/.test(decode(h.replace(/<[^>]+>/g, ' ')).trim())).length,
    dated: /"date(Modified|Published)"/.test(html) || /<time\b[^>]*datetime/i.test(doc) || /article:(modified|published)_time/i.test(html), noindex: /noindex/i.test(`${meta('robots')} ${meta('googlebot')} ${robotsHeader}`)
  };
}
// The crawler behind each AI's answers, not its model training.
const BOTS = { 'Google AI': 'googlebot', ChatGPT: 'oai-searchbot', Perplexity: 'perplexitybot', Claude: 'claude-searchbot', Copilot: 'bingbot', Gemini: 'google-extended' };
export function blocksAll(txt, bot = 'googlebot') { // true when robots.txt tells this crawler to stay out of the whole site
  let agents = [], open = false; const rules = {};
  for (const line of txt.split(/\r?\n/)) { const m = line.replace(/#.*/, '').match(/^\s*([a-z-]+)\s*:\s*(.*?)\s*$/i); if (!m) continue; const k = m[1].toLowerCase(), v = m[2]; if (k === 'user-agent') { if (!open) agents = []; open = true; agents.push(v.toLowerCase()); } else if (k === 'allow' || k === 'disallow') { open = false; for (const a of agents) (rules[a] ||= []).push([k, v]); } }
  const r = rules[bot] || rules['*'] || []; return r.some(([k, v]) => k === 'disallow' && v === '/') && !r.some(([k, v]) => k === 'allow' && v === '/');
}
async function checkSite(fetch, home, top) {
  const pages = [], urls = [...new Set([home, ...top.map((u) => u.split('#')[0])])].slice(0, MAX_PAGES);
  for (const url of urls) { try { const r = await get(fetch, url); if (r.status === 200 && !/html/i.test(r.type)) continue; pages.push({ url, status: r.status, ...(r.status === 200 ? readPage(r.text, r.robots) : {}) }); } catch (e) { pages.push({ url, status: 0, error: String(e.cause?.code || e.name) }); } }
  const text = async (p) => { try { const r = await get(fetch, new URL(p, home).href); return { status: r.status, body: r.status === 200 && !/^\s*<(!doctype|html)/i.test(r.text) ? r.text : '' }; } catch { return { status: 0, body: '' }; } }, robots = await text('/robots.txt'), llms = await text('/llms.txt');
  return { at: new Date().toISOString(), pages, blocked: blocksAll(robots.body), bots: Object.fromEntries(Object.entries(BOTS).map(([n, b]) => [n, !blocksAll(robots.body, b)])), llms: llms.status ? !!llms.body : null };
}
// Every sitemap the site has, not only the submitted ones: listed in robots.txt, at the usual addresses, or inside a sitemap index.
async function findSitemaps(fetch, host, pages, sent) {
  const key = (u) => u.replace(/^https?:\/\/(www\.)?/i, '').replace(/\/$/, ''), found = new Map(sent.map((m) => [key(m.path), { ...m, listed: true }])), queue = sent.map((m) => m.path);
  const note = (path, x) => { const k = key(path); if (!found.has(k) && found.size < MAX_MAPS && inside(path, host)) { found.set(k, { path, listed: false, ...x }); queue.push(path); } };
  const origins = [...new Set(pages.filter((u) => inside(u, host)).map((u) => new URL(u).origin.replace(/^http:/, 'https:')))].slice(0, 2);
  for (const o of origins) {
    let named = []; try { const r = await get(fetch, o + '/robots.txt'); if (r.status === 200) named = [...r.text.matchAll(/^\s*sitemap\s*:\s*(\S+)/gim)].map((m) => { try { return new URL(m[1], o).href; } catch { return ''; } }).filter(Boolean); } catch { /* no answer */ }
    named.forEach((u) => note(u)); if (named.length || sent.length) continue;
    for (const guess of ['/sitemap.xml', '/sitemap_index.xml']) try { const r = await get(fetch, o + guess); if (r.status === 200 && /<(urlset|sitemapindex)\b/i.test(r.text)) { note(o + guess); break; } } catch { break; }
  }
  const read = new Set();
  while (queue.length) await Promise.all(queue.splice(0, 5).map(async (path) => {
    const k = key(path), m = found.get(k); if (read.has(k) || !m) return; read.add(k);
    try {
      const r = await get(fetch, path); m.status = r.status; if (r.status !== 200) return; const locs = [...r.text.matchAll(/<loc>\s*(?:<!\[CDATA\[)?\s*([^<\]]+?)\s*(?:\]\]>)?\s*<\/loc>/gi)].map((x) => decode(x[1]));
      if (/<sitemapindex\b/i.test(r.text)) { m.index = true; m.children = locs.length; for (const u of locs) { note(u, { parent: m.path }); const c = found.get(key(u)); if (c && !c.parent && c !== m) c.parent = m.path; } }
      else if (/<urlset\b/i.test(r.text)) m.found = (r.text.match(/<url\b/gi) || []).length; else if (!/\.gz$/i.test(path)) m.notXml = true;
    } catch { m.status = 0; }
  }));
  return [...found.values()];
}
