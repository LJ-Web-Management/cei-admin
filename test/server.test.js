import test from 'node:test';
import assert from 'node:assert/strict';
import net from 'node:net';
import { mkdtempSync, readFileSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startServer } from '../server/index.js';
import { services } from '../server/services.js';
import { mailer } from '../server/mail.js';
import { HTMLRewriter } from '../server/studio.js';

const quiet = { error: console.error, warn() {}, info() {} };
async function boot(over = {}) {
  const dataDir = mkdtempSync(join(tmpdir(), 'cei-admin-')), sent = [];
  const s = await startServer({ dataDir, port: 0, host: '127.0.0.1', timers: false, studio: false, log: quiet, adminUrl: 'https://admin.test', mail: { send: async (m) => { sent.push(m); return {}; } }, ...over }), base = `http://127.0.0.1:${s.port}`;
  const http = async (method, path, body, headers = {}) => { const r = await fetch(base + path, { method, redirect: 'manual', headers: { ...(body ? { 'content-type': 'application/json' } : {}), ...headers }, body: body && JSON.stringify(body) }); const t = await r.text(); let j; try { j = JSON.parse(t); } catch { j = t; } return { status: r.status, body: j, headers: r.headers }; };
  const login = await http('POST', '/api/v1/login', { username: 'admin', password: 'admin' }, { 'x-cei-admin': '1' }), cookie = login.headers.get('set-cookie');
  return { s, sent, dataDir, http, cookie, api: (m, p, b) => http(m, '/api/v1' + p, b, { cookie: cookie.split(';')[0], 'x-cei-admin': '1' }) };
}
test('HTTP: cookie, CSRF guard, CORS, uploads, encrypted keys', async () => {
  const t = await boot();
  try {
    assert.match(t.cookie, /HttpOnly; SameSite=Lax/); assert.equal((await t.api('GET', '/me')).body.user.username, 'admin');
    assert.equal((await t.http('POST', '/api/v1/r/customers', { email: 'a@x.co' }, { cookie: t.cookie.split(';')[0] })).status, 403, 'no header, no change');
    assert.equal((await t.http('OPTIONS', '/api/public/subscribe')).headers.get('access-control-allow-origin'), '*'); assert.equal((await t.http('GET', '/api/v1/me')).headers.get('access-control-allow-origin'), null);
    const site = await t.http('GET', '/api/public/site'); assert.ok(site.body.hero.list.length);
    assert.equal((await t.api('POST', '/r/keys', { provider: 'resend', newSecret: 'super-secret-value' })).status, 200);
    for (const f of readdirSync(t.dataDir).filter((f) => f.startsWith('admin.db'))) assert.ok(!readFileSync(join(t.dataDir, f)).includes('super-secret-value'));
    const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='; const up = await t.api('POST', '/files', { data: png }); assert.equal((await t.http('GET', up.body.url)).headers.get('content-type'), 'image/png');
    assert.notEqual((await t.api('POST', '/files', { data: 'data:image/png;base64,PHNjcmlwdD4=' })).status, 200);
    for (const p of ['/..%2fpackage.json', '/server/index.js', '/data/admin.db', '/core/..%2f..%2fetc/passwd', '/uploads/..%2fadmin.db']) assert.notEqual((await t.http('GET', p)).status, 200, p);
  } finally { await t.s.close(); }
});
test('provider requests and error kinds', async () => {
  const seen = []; let next = { status: 200, body: { id: '1' } };
  const m = mailer({ files: { readJob: async () => Buffer.from('zip') }, fetch: async (url, init) => { seen.push({ url, init }); if (next instanceof Error) throw next; return new Response(JSON.stringify(next.body), { status: next.status, headers: { 'x-message-id': 'sg' } }); } });
  const go = (provider, config = {}) => m.send({ provider, config, secret: 'k', sender: { email: 'a@cei.co', name: 'CEI' }, msg: { to: 'b@x.co', toName: 'Bo "x"\r\nBcc: z@z.co', subject: 'S', html: '<p>h</p>', text: 'h', messageId: '<1@cei.co>', inReplyTo: '<0@cei.co>', attachments: [{ job: 'j', name: 'a.zip', type: 'application/zip' }] } });
  for (const p of ['resend', 'sendgrid', 'postmark']) { await go(p); const b = JSON.parse(seen.at(-1).init.body); assert.ok(JSON.stringify(b).includes(Buffer.from('zip').toString('base64')), p); assert.ok(!/[\r\n]/.test(b.To || '')); }
  await go('mailgun', { domain: 'mg.cei.co', region: 'eu' }); assert.equal(seen.at(-1).url, 'https://api.eu.mailgun.net/v3/mg.cei.co/messages');
  const kind = async (status, message) => { next = { status, body: { message } }; try { await go('resend'); } catch (e) { return e.kind; } };
  assert.deepEqual([await kind(401, 'bad key'), await kind(429, 'slow down'), await kind(429, 'daily quota reached'), await kind(500, 'x'), await kind(403, 'The domain is not verified'), await kind(422, 'Invalid `to` field'), await kind(422, 'Invalid `from` field')], ['auth', 'rate', 'quota', 'temp', 'auth', 'recipient', 'rejected']);
  next = Object.assign(new Error('t'), { name: 'TimeoutError' }); await assert.rejects(go('resend'), (e) => e.kind === 'unknown');
});
test('SMTP: sends, and tells a bad login from a bad address', async () => {
  const got = []; let reply = '250 ok';
  const smtp = net.createServer((c) => { let data = false, buf = ''; c.on('error', () => {}); c.write('220 test\r\n'); c.on('data', (d) => { buf += d; let i; while ((i = buf.indexOf('\r\n')) >= 0) { const l = buf.slice(0, i); buf = buf.slice(i + 2); if (data) { if (l === '.') { data = false; c.write('250 Ok 0100abc-1\r\n'); } else got.push(l); continue; } if (/^EHLO/.test(l)) c.write('250-test\r\n250 AUTH PLAIN\r\n'); else if (/^AUTH/.test(l)) c.write(Buffer.from(l.split(' ')[2], 'base64').toString().endsWith('good') ? '235 ok\r\n' : '535 no\r\n'); else if (/^RCPT/.test(l)) c.write(reply + '\r\n'); else if (l === 'DATA') { data = true; c.write('354 go\r\n'); } else if (l === 'QUIT') c.end('221 bye\r\n'); else c.write('250 ok\r\n'); } }); });
  await new Promise((r) => smtp.listen(0, '127.0.0.1', r)); const m = mailer({ files: {}, base: { smtpPlain: true } }), go = (secret) => m.send({ provider: 'smtp', config: { host: '127.0.0.1', port: smtp.address().port, user: 'u' }, secret, sender: { email: 'a@cei.co', name: 'CEI' }, msg: { to: 'b@x.co', subject: 'Hi', html: '<p>x</p>', text: 'x', messageId: '<tok@cei.co>', headers: { 'List-Unsubscribe': '<https://a.b/u/1>' } } });
  try { await go('good'); assert.ok(got.some((l) => l === 'Message-ID: <tok@cei.co>') && got.some((l) => /^List-Unsubscribe: </.test(l))); await assert.rejects(go('bad'), (e) => e.kind === 'auth'); reply = '550 5.1.1 user unknown'; await assert.rejects(go('good'), (e) => e.kind === 'recipient'); } finally { m.close(); smtp.close(); }
});
test('Claude, ChatGPT and GitHub requests', async () => {
  const seen = []; const ans = (b, status = 200) => async (url, init) => { seen.push({ url, b: init.body && JSON.parse(init.body) }); return new Response(JSON.stringify(b), { status }); };
  const j = JSON.stringify({ subject: 'a', message: 'b' }), q = { model: 'm', secret: 'k', system: 's', user: 'u', schema: {} };
  assert.equal((await services({ fetch: ans({ content: [{ type: 'text', text: j }] }) }).ai.complete({ provider: 'anthropic', ...q })).message, 'b');
  assert.equal((await services({ fetch: ans({ output: [{ type: 'reasoning' }, { content: [{ type: 'output_text', text: j }] }] }) }).ai.complete({ provider: 'openai', ...q })).subject, 'a');
  await assert.rejects(services({ fetch: ans({ message: 'conflict' }, 409) }).github.write({ token: 't', repo: 'a/b', path: 'x.json', data: { é: 1 }, sha: 's', message: 'm' }), (e) => e.conflict === true); assert.equal(Buffer.from(seen.at(-1).b.content, 'base64').toString(), '{\n  "é": 1\n}\n');
});
test('HTMLRewriter stand-in reads headings and skips hidden parts', async () => {
  const out = []; let cur; const r = new HTMLRewriter().on('nav,script', { element: (e) => e.remove() }).on('summary span', { element: () => out.push('[span]') }).on('h2', { element(e) { cur = { t: '' }; out.push(cur); e.onEndTag(() => { cur = null; }); }, text: (c) => { cur.t += c.text; } });
  await r.transform(new Response('<nav><h2>no</h2></nav><h2 class="a>b">Mod <b>1</b></h2><script>"<h2>x</h2>"</script><details><summary>q <span>1</span></summary></details><span>z</span><br><h2>Two</h2>')).arrayBuffer(); assert.deepEqual(out, [{ t: 'Mod 1' }, '[span]', { t: 'Two' }]);
});
