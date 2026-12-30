import test from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync } from 'node:crypto';
import { setup } from './helpers.js';
import { searchConsole, readPage, blocksAll } from '../server/search.js';
import { demoSearch } from '../demo/search.js';
import { stats, items, series, sources, assistants, health, ideas, advice, readLinks, readCitations } from '../core/search.js';

const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048, privateKeyEncoding: { type: 'pkcs8', format: 'pem' }, publicKeyEncoding: { type: 'spki', format: 'pem' } });
const KEY = JSON.stringify({ type: 'service_account', client_email: 'x@p.iam.gserviceaccount.com', project_id: 'p', private_key: privateKey }), HOST = 'cei.ictraining.us', quiet = { warn() {} };
// A stand-in for Google and for the website.
function google({ sites = ['sc-domain:ictraining.us', 'sc-domain:other.org'], analytics = true, aiFails = false } = {}) {
  const seen = [], html = '<html><head><title>Hi</title><meta name="description" content="d"></head><body><h1>A</h1><img src="x"></body></html>', ok = (b, type = 'application/json') => new Response(typeof b === 'string' ? b : JSON.stringify(b), { headers: { 'content-type': type } });
  const fetch = async (url, init = {}) => {
    const u = new URL(url), body = typeof init.body === 'string' ? JSON.parse(init.body) : null; seen.push({ url: String(url), body });
    if (u.host === 'oauth2.googleapis.com') return ok({ access_token: 't' }); if (u.pathname === '/webmasters/v3/sites') return ok({ siteEntry: sites.map((siteUrl) => ({ siteUrl, permissionLevel: 'siteRestrictedUser' })) });
    if (u.pathname.endsWith('/searchAnalytics/query')) { if (aiFails && body.scope) return new Response('{"error":{"message":"no"}}', { status: 400 }); const v = { date: body.endDate, query: 'how to weld', page: `https://${HOST}/a/`, country: 'usa', device: 'MOBILE' }; return ok({ rows: [{ keys: body.dimensions.map((d) => v[d]), clicks: 2, impressions: 50, position: 9.123 }] }); }
    if (u.pathname.endsWith('/sitemaps')) return ok({ sitemap: [{ path: `https://${HOST}/sitemap.xml`, errors: '0', lastDownloaded: '2026-11-01T00:00:00Z' }, { path: 'https://blog.ictraining.us/sitemap.xml' }] });
    if (u.host === 'analyticsadmin.googleapis.com') return analytics ? ok({ accountSummaries: [{ propertySummaries: [{ property: 'properties/1' }] }] }) : new Response('{"error":{"message":"API has not been used in project"}}', { status: 403 });
    if (u.host === 'analyticsdata.googleapis.com') { const v = { hostName: HOST, date: '20261120', sessionSource: 'chatgpt.com', landingPage: '/a/' }; return ok({ rows: [{ dimensionValues: body.dimensions.map((d) => ({ value: v[d.name] })), metricValues: [{ value: '3' }] }] }); }
    assert.equal(u.host, HOST, `asked another site: ${url}`);
    if (u.pathname === '/robots.txt') return ok(`User-agent: *\nAllow: /\nSitemap: https://${HOST}/sitemap.xml\nUser-agent: PerplexityBot\nDisallow: /`, 'text/plain'); if (u.pathname === '/sitemap.xml') return ok(`<sitemapindex><loc>https://${HOST}/s1.xml</loc><loc>https://elsewhere.com/s.xml</loc></sitemapindex>`, 'text/xml'); if (u.pathname === '/s1.xml') return ok('<urlset><url></url><url></url></urlset>', 'text/xml');
    return ok(html, 'text/html');
  };
  return { fetch, seen };
}
test('collects only this website, from the property of the whole domain', async () => {
  const g = google(), d = await searchConsole({ fetch: g.fetch, log: quiet }).collect({ secret: KEY, host: HOST, today: '2026-12-01' }), asked = g.seen.filter((x) => x.url.endsWith('/query'));
  assert.equal(d.siteUrl, 'sc-domain:ictraining.us'); assert.equal(d.endDate, '2026-11-29'); assert.ok(asked.length > 40);
  for (const x of asked) { const f = x.body.dimensionFilterGroups[0].filters[0], re = new RegExp(f.expression); assert.equal(f.dimension, 'page'); assert.ok(re.test(`https://${HOST}/a`) && !re.test('https://ictraining.us/a') && !re.test('https://x.cei.ictraining.us/a') && !re.test(`https://ictraining.us/?u=https://${HOST}/`)); }
  assert.deepEqual(d.sitemaps.map((m) => [m.path, m.listed, m.found]), [[`https://${HOST}/sitemap.xml`, true, undefined], [`https://${HOST}/s1.xml`, false, 2]]);
  assert.deepEqual([d.visits.daily, d.analytics.state], [[['2026-11-20', 'ChatGPT', 3]], 'on']); assert.deepEqual([d.check.bots.Perplexity, d.check.bots.Claude], [false, true]); assert.deepEqual(d.ranges[28].q, [['how to weld', 2, 50, 9.12]]); assert.equal(d.queryPages['how to weld'], `https://${HOST}/a/`);
});
test('its own property needs no filter, and optional parts may fail', async () => {
  const g = google({ sites: ['sc-domain:ictraining.us', `https://${HOST}/`], analytics: false, aiFails: true }), d = await searchConsole({ fetch: g.fetch, log: quiet }).collect({ secret: `[${KEY}]`, host: HOST, today: '2026-12-01' });
  assert.equal(d.siteUrl, `https://${HOST}/`); assert.ok(g.seen.every((x) => !x.body?.dimensionFilterGroups)); assert.deepEqual([d.ai, d.visits, d.analytics.state, d.daily.length], [null, null, 'api_off', 1]);
  await assert.rejects(searchConsole({ fetch: google({ sites: ['sc-domain:other.org'] }).fetch, log: quiet }).collect({ secret: KEY, host: HOST, today: '2026-12-01' }), /can’t see cei\.ictraining\.us/);
});
test('page reading and robots.txt', () => {
  const p = readPage('<title>A &amp; B</title><meta name=robots content="noindex"><script type="application/ld+json">{"@type":"Course"}</script><h1>x</h1><h2>Why?</h2><img src=a><img alt="" src=b>'); assert.deepEqual([p.title, p.noindex, p.ld, p.h1, p.asks, p.noalt], ['A & B', true, ['Course'], 1, 1, 1]);
  assert.ok(blocksAll('User-agent: *\nDisallow: /')); assert.ok(!blocksAll('User-agent: *\nDisallow: /search/')); 
});
test('numbers, ideas and imported files', () => {
  const d = demoSearch('2026-12-01'), s = stats(d, 28); assert.equal(s.now.c, d.daily.slice(-28).reduce((n, r) => n + r[1], 0)); assert.equal(s.was.i, d.daily.slice(-56, -28).reduce((n, r) => n + r[2], 0)); assert.equal(stats(d, 180).was, null); assert.equal(stats(d, 365).was, null);
  assert.equal(series(d.daily, d.endDate, 28).length, 28); assert.ok(series(d.daily, d.endDate, 180).every((p) => new Date(p.to) - new Date(p.day) === 6 * 864e5)); assert.equal(items(d, 'q', 180)[0].d, null); assert.equal(typeof items(d, 'q', 28)[0].d, 'number');
  for (const by of ['type', 'device', 'country']) assert.ok(sources(d, 28, by).length); assert.equal(assistants(d, 28, null).find((x) => x.name === 'Copilot').shown, null); assert.ok(health(d).tests.some((t) => t.id === 'desc' && !t.ok)); assert.ok(ideas(d).some((x) => x.title === 'How to become a welder')); assert.ok(ideas(d).some((x) => x.title === 'Is HVAC a good career?')); assert.ok(Array.isArray(advice(d)));
  assert.deepEqual(readLinks([[['Site', 'Linking pages'], ['https://www.a.org/x', '1,200'], ['b.com', '3']], [['Top linking text'], ['hello']]]), [['a.org', 1200], ['b.com', 3]]); assert.deepEqual(readCitations([[['Date', 'Citations'], ['2026-11-01', '4'], ['2026-11-02', '6']]]), { total: 10, daily: [['2026-11-01', 4], ['2026-11-02', 6]] }); assert.equal(readCitations([[['Date', 'Clicks']]]), null);
});
test('panel: a saved key fills the page, updates daily, and keeps the old data when Google fails', async () => {
  let calls = 0, broken = false; const s = await setup({ search: { collect: async ({ host, today, secret }) => { calls++; assert.equal(host, HOST); assert.ok(secret.includes('service_account')); if (broken) throw Object.assign(new Error('Google refused the key'), { kind: 'auth' }); return demoSearch(today); } } });
  assert.deepEqual([(await s.api('GET', '/search')).connected, calls], [false, 0]); await assert.rejects(s.api('POST', '/r/keys', { provider: 'google_search', newSecret: 'AIza' }), /first \{/); await assert.rejects(s.api('POST', '/r/keys', { provider: 'google_search', newSecret: '{"a":1}' }), /not a Google service account/);
  await s.api('POST', '/r/keys', { provider: 'google_search', newSecret: KEY }); await s.tick(); assert.equal(calls, 1); const r = await s.api('GET', '/search'); assert.equal(r.data.host, HOST); assert.equal(r.syncing, false); assert.equal((await s.api('GET', `/search?have=${r.at}`)).data, undefined); assert.ok(!JSON.stringify(r).includes('PRIVATE KEY'));
  await s.tick(); assert.equal(calls, 1); broken = true; s.forward(864e5); await s.tick(); const again = await s.api('GET', '/search'); assert.equal(calls, 2); assert.match(again.error, /refused/); assert.equal(again.at, r.at); assert.ok(again.data); await s.tick(); assert.equal(calls, 2, 'waits before trying again'); broken = false; s.forward(36e5); await s.tick(); assert.equal((await s.api('GET', '/search')).error, '');
  const up = (rows) => s.api('POST', '/search/files/links', { tables: [[['Site', 'Linking pages'], ...rows]] }); await up([['a.org', '5'], ['b.org', '2']]); await up([['a.org', '6'], ['c.org', '1']]); const l = (await s.api('GET', '/search')).links; assert.deepEqual([l.fresh, l.lost], [['c.org'], [['b.org', 2]]]);
  await s.api('POST', '/r/users', { username: 'rev', first: 'R', last: 'V', email: 'r@x.co', role: 'custom', password: 'Tr4il-mossy-Kettle', sections: ['hero'] }); const { token } = await s.login('rev', 'Tr4il-mossy-Kettle'); assert.equal((await s.call('GET', '/search', null, { token })).status, 403);
});
