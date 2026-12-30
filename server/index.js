// The admin panel server.
import { createServer } from 'node:http';
import { mkdirSync, existsSync, promises as fs } from 'node:fs';
import { join, extname, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { pipeline } from 'node:stream/promises';
import { createApp } from '../core/app.js';
import { can } from '../core/permissions.js';
import { openStore } from './db.js';
import { hash, verify, openVault } from './secrets.js';
import { openFiles } from './files.js';
import { mailer } from './mail.js';
import { services } from './services.js';
import { dashboardSender } from './search.js';
import { inboxWatcher } from './inbox.js';
import { openStudio, STUDIO_API } from './studio.js';
import { courseMaker } from './courses.js';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif', '.ico': 'image/x-icon' };
const GIF = Buffer.from('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7', 'base64');
const CSP = "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' https: data: blob:; frame-src 'self' https:; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'self'";
const same = (a, b) => { a = Buffer.from(String(a || '')); b = Buffer.from(String(b)); return a.length === b.length && timingSafeEqual(a, b); };

export async function startServer(cfg = {}) {
  const env = process.env, dataDir = resolve(cfg.dataDir || env.DATA_DIR || join(ROOT, 'data')), port = Number(cfg.port ?? env.PORT ?? 8080), log = cfg.log || console;
  mkdirSync(dataDir, { recursive: true, mode: 0o700 });
  const store = openStore(join(dataDir, 'admin.db')), vault = openVault({ masterKey: cfg.masterKey || env.MASTER_KEY, file: join(dataDir, 'master.key') }), files = openFiles(dataDir), svc = cfg.services || services();
  const trust = cfg.trustProxy ?? env.TRUST_PROXY === '1', auto = randomBytes(32).toString('hex'), studio = cfg.studio === false ? null : await openStudio({ dir: cfg.studioDir || env.STUDIO_DIR || join(ROOT, 'studio'), store, vault, log });
  const courses = cfg.courses || { generate: (...a) => maker.generate(...a) }; let maker;
  const app = await createApp({ store, vault, files, hash, verify, mail: cfg.mail || mailer({ files }), ai: svc.ai, github: svc.github, payments: svc.payments, searchSender: cfg.searchSender || dashboardSender({ log }), courses, adminUrl: cfg.adminUrl || env.ADMIN_URL || '', adminPassword: cfg.adminPassword || env.ADMIN_PASSWORD || '', defer: (fn) => setImmediate(() => Promise.resolve().then(fn).catch((e) => log.error(e))) });

  const cookies = (req) => Object.fromEntries(String(req.headers.cookie || '').split(/;\s*/).filter(Boolean).map((c) => { const i = c.indexOf('='); return [c.slice(0, i), c.slice(i + 1)]; }));
  async function body(req, max) { const parts = []; let n = 0; for await (const c of req) { n += c.length; if (n > max) throw Object.assign(new Error('That is too big to send.'), { http: 413 }); parts.push(c); } return Buffer.concat(parts); }
  const web = join(ROOT, 'web');
  async function serveFile(res, file, headers = {}) { const s = await fs.stat(file).catch(() => null); if (!s?.isFile()) return false; res.writeHead(200, { 'content-type': TYPES[extname(file)] || 'application/octet-stream', 'content-length': s.size, ...headers }); await pipeline(files.stream(file), res); return true; }

  async function handle(req, res) {
    const proto = (trust && String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim()) || 'http', url = new URL(req.url, `${proto}://${req.headers.host || 'localhost'}`), path = url.pathname, method = req.method, jar = cookies(req), secure = proto === 'https';
    const ip = (trust && String(req.headers['x-forwarded-for'] || '').split(',').pop().trim()) || req.socket.remoteAddress || '-', origin = req.headers.origin;
    res.setHeader('x-content-type-options', 'nosniff'); res.setHeader('referrer-policy', 'strict-origin-when-cross-origin'); if (secure) res.setHeader('strict-transport-security', 'max-age=31536000');
    if (path === '/healthz') return res.writeHead(200, { 'content-type': 'text/plain' }).end('ok');

    const isPublic = path.startsWith('/api/public/'), open = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'content-type', 'access-control-allow-methods': 'GET, POST, OPTIONS', 'access-control-max-age': '86400' };
    if (method === 'OPTIONS') return res.writeHead(isPublic ? 204 : 405, isPublic ? open : {}).end();

    // Course Studio, for people who may use the course builder and for the background course maker.
    const framed = path === '/' && req.headers['sec-fetch-dest'] === 'iframe';
    if (studio && (STUDIO_API.has(path) || framed || path === '/studio' || (path !== '/' && !/^\/(panel|core|site|uploads|api|hooks|u|o|c|l|d)\//.test(path) && await studio.owns(path)))) {
      const automatic = same(jar.cei_auto, auto) && ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress), user = automatic ? null : await app.userFor({ token: jar.cei_admin });
      if (!automatic && !can(user, 'courses')) { if (path === '/index.html') return res.writeHead(302, { location: '/' }).end(); return res.writeHead(401, { 'content-type': 'text/plain' }).end('Sign in to the admin panel first.'); }
      if (path === '/studio') return res.writeHead(302, { location: '/index.html' }).end();
      if (method !== 'GET' && method !== 'HEAD' && origin && origin !== url.origin) return res.writeHead(403).end();
      const r = await studio.fetch({ url: framed ? new URL('/index.html', url) : url, method, headers: req.headers, body: method === 'GET' || method === 'HEAD' ? undefined : await body(req, 110 * 1048576), automatic });
      const h = Object.fromEntries(r.headers); delete h['content-encoding']; delete h['content-length']; delete h['www-authenticate'];
      res.writeHead(r.status, { ...h, 'x-frame-options': 'SAMEORIGIN' }); if (!r.body || method === 'HEAD') return res.end(); return pipeline(r.body, res);
    }
    if (path.startsWith('/api/') || /^\/(hooks|u|o|c|l|d)\//.test(path)) {
      const bearer = /^Bearer\s+(\S+)$/i.exec(req.headers.authorization || '')?.[1]; let data = null;
      if (method !== 'GET' && method !== 'HEAD') {
        const raw = await body(req, isPublic ? 200000 : 32 * 1048576), type = String(req.headers['content-type'] || '');
        if (raw.length) { if (type.includes('application/x-www-form-urlencoded') || type.includes('multipart/form-data')) data = Object.fromEntries(new URLSearchParams(raw.toString())); else try { data = JSON.parse(raw.toString()); } catch { return res.writeHead(400, { 'content-type': 'application/json', ...(isPublic ? open : {}) }).end('{"error":"The request is not valid JSON."}'); } }
        // A cookie alone is not enough to change something: another website could make a browser send it.
        if (path.startsWith('/api/v1/') && !bearer && req.headers['x-cei-admin'] !== '1') return res.writeHead(403, { 'content-type': 'application/json' }).end('{"error":"Open the admin panel to do this."}');
      }
      const r = await app.handle({ method: method === 'HEAD' ? 'GET' : method, path, query: Object.fromEntries(url.searchParams), body: data, ip, origin, token: jar.cei_admin, bearer });
      const h = { 'cache-control': 'no-store', ...(r.public || isPublic ? open : {}) };
      if (r.session !== undefined) h['set-cookie'] = `cei_admin=${r.session}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${r.session ? 14 * 86400 : 0}${secure ? '; Secure' : ''}`;
      if (r.redirect) return res.writeHead(302, { ...h, location: r.redirect }).end(); if (r.gif) return res.writeHead(200, { ...h, 'content-type': 'image/gif' }).end(GIF);
      if (r.html) return res.writeHead(r.status, { ...h, 'content-type': 'text/html; charset=utf-8', 'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'", 'x-robots-tag': 'noindex' }).end(r.html);
      if (r.file) { const f = files.jobPath(r.file.job, r.file.name); if (await serveFile(res, f, { ...h, 'content-type': 'application/octet-stream', 'content-disposition': `attachment; filename="${r.file.name.replace(/[^\w. -]/g, '_')}"` })) return; return res.writeHead(404).end('This file was deleted.'); }
      return res.writeHead(r.status, { ...h, 'content-type': 'application/json; charset=utf-8' }).end(JSON.stringify(r.body));
    }
    if (method !== 'GET' && method !== 'HEAD') return res.writeHead(405).end();
    if (path.startsWith('/uploads/')) { const f = files.uploadPath(path.slice(9)); if (f && await serveFile(res, f, { 'cache-control': 'public, max-age=31536000, immutable', 'access-control-allow-origin': '*', 'content-security-policy': "default-src 'none'" })) return; return res.writeHead(404).end(); }
    const clean = decodeURIComponent(path); if (/\.\.|\0|\\/.test(clean)) return res.writeHead(400).end();
    const file = clean === '/' ? join(web, 'index.html') : clean.startsWith('/core/') ? join(ROOT, clean) : join(web, clean);
    if (await serveFile(res, file, { 'cache-control': clean.startsWith('/site/') ? 'public, max-age=300' : 'no-cache', ...(clean.startsWith('/site/') ? { 'access-control-allow-origin': '*' } : { 'content-security-policy': CSP, 'x-frame-options': 'SAMEORIGIN', 'x-robots-tag': 'noindex' }) })) return;
    res.writeHead(404, { 'content-type': 'text/plain' }).end('Not found');
  }
  const server = createServer((req, res) => { handle(req, res).catch((e) => { if (e.code === 'ERR_STREAM_PREMATURE_CLOSE') return; if (!e.http) log.error(e); if (!res.headersSent) res.writeHead(e.http || 500, { 'content-type': 'application/json' }).end(JSON.stringify({ error: e.http ? e.message : 'Something went wrong. Try again.' })); else res.destroy(); }); });
  server.requestTimeout = 600000; await new Promise((ok, no) => { server.once('error', no); server.listen(port, cfg.host || env.HOST || '0.0.0.0', ok); });
  const real = server.address().port; maker = courseMaker({ studio, files, port: real, token: auto, executablePath: env.CHROMIUM_PATH || (existsSync('/usr/bin/chromium') ? '/usr/bin/chromium' : undefined), log });
  const inbox = inboxWatcher({ store, vault, app, log }), run = (fn) => () => fn().catch((e) => log.error(e)), timers = cfg.timers === false ? [] : [setInterval(run(app.tick), 10000), setInterval(run(inbox.poll), 120000)]; if (timers.length) run(app.tick)();
  log.info?.(`Admin panel on port ${real}. Course Studio: ${studio ? 'ready' : 'not installed (npm run studio:sync)'}.`);
  return { port: real, app, store, files, vault, inbox, studio, async close() { timers.forEach(clearInterval); app.stopCourse(); server.closeAllConnections(); await new Promise((r) => server.close(r)); store.close(); } };
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const s = await startServer(); for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => s.close().then(() => process.exit(0)));
}
