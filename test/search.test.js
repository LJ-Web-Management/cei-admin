import test from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync, createSign } from 'node:crypto';
import { setup } from './helpers.js';
import { dashboardSender } from '../server/search.js';
import { demoSearch } from '../demo/search.js';
import { complete, points, biggest, nameOf, perVisit, clock } from '../core/analytics.js';
import { stats, items, series, sources, assistants, health, ideas, advice, readLinks, readCitations } from '../core/search.js';

const HOST = 'cei.ictraining.us', NOW = Date.parse('2026-12-01T17:00:00Z'), pair = () => generateKeyPairSync('rsa', { modulusLength: 2048 }), github = pair(), stranger = pair(), b64 = (v) => Buffer.from(JSON.stringify(v)).toString('base64url');
const GOOD = { iss: 'https://token.actions.githubusercontent.com', aud: 'cei-admin', repository_id: '1351849890', ref: 'refs/heads/main', nbf: NOW / 1000 - 5, exp: NOW / 1000 + 300 };
const token = (claims = {}, { key = github, head = {} } = {}) => { const t = `${b64({ alg: 'RS256', kid: 'k1', ...head })}.${b64({ ...GOOD, ...claims })}`; return `${t}.${createSign('RSA-SHA256').update(t).sign(key.privateKey, 'base64url')}`; };
const sender = () => { let asked = 0; const s = dashboardSender({ now: () => NOW, log: { warn() {} }, fetch: async () => { asked++; return Response.json({ keys: [{ ...github.publicKey.export({ format: 'jwk' }), kid: 'k1' }] }); } }); return { ...s, asked: () => asked }; };
test('only the dashboard’s main branch is let in', async () => {
  const s = sender(); assert.equal(await s.verify(token()), true);
  for (const c of [{ repository_id: '1' }, { ref: 'refs/heads/other' }, { ref: 'refs/pull/1/merge' }, { aud: 'someone-else' }, { iss: 'https://example.com' }, { exp: NOW / 1000 - 60 }, { exp: undefined }, { nbf: NOW / 1000 + 600 }]) assert.equal(await s.verify(token(c)), false, JSON.stringify(c));
  assert.equal(await s.verify(token({}, { key: stranger })), false); assert.equal(await s.verify(token({}, { head: { alg: 'none' } })), false);
  const [h, , sig] = token({ ref: 'refs/heads/other' }).split('.'); assert.equal(await s.verify(`${h}.${b64(GOOD)}.${sig}`), false);
  for (const x of ['', undefined, 'a.b.c', 'a.b', token() + '.x']) assert.equal(await s.verify(x), false);
  for (let i = 0; i < 5; i++) assert.equal(await s.verify(token({}, { head: { kid: 'made-up' + i } })), false); assert.equal(s.asked(), 1, 'made-up keys don’t make it ask GitHub again');
});
test('numbers, ideas and imported files', () => {
  const d = demoSearch('2026-12-01'), s = stats(d, 28); assert.equal(s.now.c, d.daily.slice(-28).reduce((n, r) => n + r[1], 0)); assert.equal(s.was.i, d.daily.slice(-56, -28).reduce((n, r) => n + r[2], 0)); assert.equal(stats(d, 180).was, null); assert.equal(stats(d, 365).was, null);
  assert.equal(series(d.daily, d.endDate, 28).length, 28); assert.ok(series(d.daily, d.endDate, 180).every((p) => new Date(p.to) - new Date(p.day) === 6 * 864e5)); assert.equal(items(d, 'q', 180)[0].d, null); assert.equal(typeof items(d, 'q', 28)[0].d, 'number');
  for (const by of ['type', 'device', 'country']) assert.ok(sources(d, 28, by).length); assert.equal(assistants(d, 28, null).find((x) => x.name === 'Copilot').shown, null); assert.ok(health(d).tests.some((t) => t.id === 'desc' && !t.ok)); assert.ok(ideas(d).some((x) => x.title === 'How to become a welder')); assert.ok(ideas(d).some((x) => x.title === 'Is HVAC a good career?')); assert.ok(Array.isArray(advice(d)));
  assert.deepEqual(readLinks([[['Site', 'Linking pages'], ['https://www.a.org/x', '1,200'], ['b.com', '3']], [['Top linking text'], ['hello']]]), [['a.org', 1200], ['b.com', 3]]); assert.deepEqual(readCitations([[['Date', 'Citations'], ['2026-11-01', '4'], ['2026-11-02', '6']]]), { total: 10, daily: [['2026-11-01', 4], ['2026-11-02', 6]] }); assert.equal(readCitations([[['Date', 'Clicks']]]), null);
});
test('panel: the dashboard fills the page, and bad data never replaces good data', async () => {
  const s = await setup({ searchSender: sender() }), send = (data, bearer = token()) => s.call('POST', '/hooks/search', data, { bearer }), good = demoSearch('2026-12-01'), { ga, ...search } = good, plain = (d) => JSON.parse(JSON.stringify(d));
  assert.equal((await s.api('GET', '/search')).data, null); assert.equal((await send(good, 'nope')).status, 401); assert.equal((await send(good, undefined)).status, 200); assert.equal((await s.call('POST', '/hooks/search', good)).status, 401);
  const r = await s.api('GET', '/search'); assert.deepEqual(plain(r.data), search); assert.equal(r.late, false);
  for (const bad of [null, {}, { ...good, host: 'other.org' }, { ...good, daily: null }, { ...good, ranges: {} }, { ...good, endDate: 'x' }]) assert.equal((await send(bad)).status, 422); assert.deepEqual(plain((await s.api('GET', '/search')).data), search);
  s.forward(3 * 864e5); assert.equal((await s.api('GET', '/search')).late, true); assert.equal((await send(demoSearch('2026-12-04'))).status, 200); const next = await s.api('GET', '/search'); assert.deepEqual([next.late, next.data.endDate], [false, '2026-12-02']);
  const up = (rows) => s.api('POST', '/search/files/links', { tables: [[['Site', 'Linking pages'], ...rows]] }); await up([['a.org', '5'], ['b.org', '2']]); await up([['a.org', '6'], ['c.org', '1']]); const l = (await s.api('GET', '/search')).links; assert.deepEqual([l.fresh, l.lost], [['c.org'], [['b.org', 2]]]);
  await s.api('POST', '/r/users', { username: 'rev', first: 'R', last: 'V', email: 'r@x.co', role: 'custom', password: 'Tr4il-mossy-Kettle', sections: ['hero'] }); const rev = await s.login('rev', 'Tr4il-mossy-Kettle'); assert.equal((await s.call('GET', '/search', null, { token: rev.token })).status, 403);
});
test('Google Analytics: its own page, and broken numbers never replace good ones', async () => {
  const s = await setup({ searchSender: sender() }), send = (data) => s.call('POST', '/hooks/search', data, { bearer: token() }), good = demoSearch('2026-12-01'), saved = async () => { const { at, ...g } = (await s.api('GET', '/analytics')).data; assert.ok(at); return g; };
  assert.ok(complete(good.ga)); assert.equal((await s.api('GET', '/analytics')).data, null); assert.equal((await send({ ...good, ga: null })).status, 200); assert.equal((await s.api('GET', '/analytics')).data, null);
  await send(good); assert.deepEqual(await saved(), good.ga); assert.equal((await s.api('GET', '/search')).data.ga, undefined);
  for (const bad of [null, {}, { ...good.ga, ranges: {} }, { ...good.ga, daily: [['2026-12-01', 1]] }, { ...good.ga, endDate: 'x' }]) { assert.equal((await send({ ...good, ga: bad })).status, 200); assert.deepEqual(await saved(), good.ga); }
  s.forward(3 * 864e5); await send({ ...good, ga: null }); assert.equal((await s.api('GET', '/search')).late, false); assert.equal((await s.api('GET', '/analytics')).late, true);
  await s.api('POST', '/r/users', { username: 'rev', first: 'R', last: 'V', email: 'r@x.co', role: 'custom', password: 'Tr4il-mossy-Kettle', sections: ['search'] }); const rev = await s.login('rev', 'Tr4il-mossy-Kettle'); assert.equal((await s.call('GET', '/analytics', null, { token: rev.token })).status, 403);
  const g = good.ga; assert.equal(points(g, 28, 'visitors').length, 28); assert.equal(points(g, 28, 'visitors').reduce((n, p) => n + p.value, 0), g.ranges[28].t[0]); assert.deepEqual(points({ ...g, daily: [] }, 28, 'visits'), []);
  assert.equal(biggest(g, 28, 'events', 4).length, 4); assert.equal(nameOf('sources', '(direct) / (none)'), 'Typed in or bookmarked'); assert.equal(nameOf('cities', '(not set)'), 'Not recorded'); assert.equal(perVisit([0, 0, 0, 0, 0, 0, 0]).pages, 0); assert.equal(clock(119.6), '2m 00s');
});
