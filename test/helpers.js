import { createApp } from '../core/app.js';
import { memoryStore } from '../core/memory-store.js';
export async function setup(over = {}) {
  let t = new Date('2026-12-01T17:00:00Z'); const sent = [], deferred = [];
  const store = over.store || (process.env.TEST_STORE === 'sqlite' ? (await import('../server/db.js')).openStore(':memory:') : memoryStore()), gh = {};
  const app = await createApp({
    store, now: () => new Date(t), adminUrl: 'https://admin.test', hash: async (p) => 'h:' + p, verify: async (p, h) => h === 'h:' + p, defer: (fn) => deferred.push(fn),
    vault: { seal: async (s) => 'enc:' + btoa(s), open: async (s) => atob(s.slice(4)) },
    mail: { send: async (m) => { if (m.secret.startsWith('bad')) { const e = new Error('Key refused'); e.kind = 'auth'; throw e; } if (m.msg.to.startsWith('gone')) { const e = new Error('550 5.1.1 no such user'); e.kind = 'recipient'; throw e; } sent.push(m); return { id: 'x' }; } },
    ai: { complete: async () => ({ subject: 'S', message: 'Draft' }) }, files: { saveImage: async () => '/uploads/a.png' },
    github: { read: async ({ path }) => ({ sha: 's1', data: gh[path] || { sections: [{ title: 'A', links: [{ title: 'L', url: 'https://x.co/' }] }], social: [] } }), write: async ({ path, data }) => { gh[path] = data; return { sha: 's2', commit: 'https://github.com/c' }; } }, ...over
  });
  const drain = async () => { while (deferred.length) await deferred.shift()(); };
  const call = async (method, path, body, auth = {}) => { const [p, qs] = path.split('?'); const r = await app.handle({ method, path: p.startsWith('/') && !/^\/(api|u|l|o|c|d|hooks)\//.test(p) ? '/api/v1' + p : p, query: Object.fromEntries(new URLSearchParams(qs)), body, ip: '1.1.1.1', ...auth }); await drain(); return r; };
  const login = async (username, password) => { const r = await call('POST', '/login', { username, password }); return { token: r.session, r }; };
  const admin = await login('admin', 'admin');
  const api = async (method, path, body) => { const r = await call(method, path, body, { token: admin.token }); if (r.status >= 400) throw Object.assign(new Error(r.body.error), r); return r.body; };
  return { app, store, sent, call, login, api, drain, gh, admin, tick: async () => { await app.tick(); await drain(); }, forward: (ms) => { t = new Date(+t + ms); }, now: () => t };
}
export async function withSender(s, over = {}) {
  const key = await s.api('POST', '/r/keys', { provider: 'resend', label: 'K', newSecret: 'good' });
  const sender = await s.api('POST', '/r/senders', { email: 'news@cei.test', name: 'CEI', uses: ['newsletter', 'cold', 'automated', 'system'], keyIds: [key.id], gapSeconds: 0, ...over });
  return { key, sender };
}
