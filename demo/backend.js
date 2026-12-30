// The demo backend: the real admin panel code running in this browser, with pretend email, AI, GitHub and course making.
import { createApp } from '../core/app.js';
import { memoryStore } from '../core/memory-store.js';
import { sha256, randomToken } from '../core/util.js';
import { zip } from './xlsx.js';
import { seed, LINKS } from './seed.js';
import { demoSearch } from './search.js';
export const demo = true; export const studioUrl = '';
const KEY = 'cei-admin-demo-2', read = () => { try { return JSON.parse(localStorage.getItem(KEY)); } catch { return null; } };
let app, token = '', timer, ready; const wait = (ms) => new Promise((r) => setTimeout(r, ms)), blobs = new Map();
const persist = (d) => { clearTimeout(timer); timer = setTimeout(() => { try { localStorage.setItem(KEY, JSON.stringify(d)); } catch { /* full or private: the demo still works until the tab closes */ } }, 400); };
const DRAFTS = { 'contact-reply': 'Thanks for asking. The training is online and self-paced, so you can start today and stop whenever you need to. You get a certificate of completion when you finish.\n\nFor group orders, tell us how many people you’d like to enroll and we’ll send you the options.', newsletter: 'Hi {{first_name}},\n\nThinking about a new career this season? Start with what the job is really like.\n\n- See a typical day\n- Check the pay in your state\n- Take a short quiz to see if it fits\n\n[button: Find your career](https://cei.ictraining.us/quizzes/career-match/)', cold: 'Hi {{first_name}},\n\nI’m with Career Education Institute. We make short online trainings for new hires{{#if company}}, and I thought of {{company}}{{/if}}.\n\nWould it help if every new hire knew the basics before day one?', followup: 'Hi {{first_name}},\n\nJust checking whether my last note reached you. Is new-hire training something you’re looking at this quarter?', template: 'Hi {{first_name}},\n\nThanks for getting in touch. We’ll be back to you soon.' };
async function boot() {
  const old = read(), store = memoryStore(old || {}, persist);
  app = await createApp({
    store, demo: true, adminUrl: 'https://admin.example.com', hash: (p) => sha256('demo:' + p), verify: async (p, h) => (await sha256('demo:' + p)) === h, defer: (fn) => setTimeout(() => Promise.resolve().then(fn).catch(console.error), 60),
    vault: { seal: async () => 'not stored in the demo', open: async () => 'demo' }, // a real key pasted here by mistake goes nowhere
    mail: { send: async ({ msg }) => { await wait(20); if (/^(old-address|gone)/.test(msg.to)) throw Object.assign(new Error('550 5.1.1 No such user'), { kind: 'recipient' }); return { id: randomToken(6) }; } },
    ai: { complete: async ({ kind }) => { await wait(900); return { subject: kind === 'newsletter' ? 'Find work you’ll like, {{first_name}}' : kind === 'cold' ? 'Quick question about new hires' : '', message: DRAFTS[kind] }; } },
    files: { saveImage: async (type, data) => `data:${type};base64,${data}` },
    github: { read: async ({ path }) => { const r = await store.get('demo_links', path); return { sha: r?.sha || 'first', data: r?.data || LINKS[path] }; }, write: async ({ path, data }) => { const sha = randomToken(6); if (await store.get('demo_links', path)) await store.update('demo_links', path, { sha, data }); else await store.insert('demo_links', { id: path, sha, data }); return { sha }; } },
    search: { collect: async ({ today }) => { await wait(1500); return demoSearch(today); } },
    courses: { generate: async (job, { signal, progress }) => { for (const [s, p] of [['Reading the page and writing the outline', 8], ['Writing slides (5 modules)', 30], ['Creating images and checking the content', 55], ['Narrating (60%)', 80], ['Saving the files', 96]]) { await progress(s, p); for (let i = 0; i < 6; i++) { if (signal.aborted) throw new Error('Stopped'); await wait(400); } } const n = job.name.toLowerCase().replace(/[^a-z0-9]+/g, '-'); return [{ kind: 'SCORM package', name: `${n}-scorm12.zip`, type: 'application/zip', size: 18400000 }, { kind: 'JSON (no media)', name: `${n}-course.json`, type: 'application/json', size: 88000 }]; } }
  });
  if (!old) await seed(app, store);
  setInterval(() => live(store).catch(console.error), 4000);
}
// Makes a running campaign feel alive: some people open, click, answer or buy.
async function live(store) {
  await app.tick(); const since = new Date(Date.now() - 36e5).toISOString();
  for (const s of await store.all('sends', { status: 'sent' })) { if (s.sim || s.sentAt < since || s.token.startsWith('demo')) continue; await store.update('sends', s.id, { sim: true }); const r = Math.random(); if (r < 0.55) await app.mail.track('open', s.token); if (r < 0.22) await app.mail.track('click', s.token, { url: 'https://cei.ictraining.us/' }); if (r < 0.06) await app.mail.receive({ from: s.email, subject: 'Re: ' + s.subject, text: 'Thanks, this looks useful. How much is it for five people?', inReplyTo: s.messageId, messageId: `<${randomToken(8)}@example.com>` }); }
}
export async function request(method, path, body) {
  await (ready ??= boot()); const [p, q] = path.split('?'); token ||= sessionStorage.getItem(KEY) || '';
  const r = await app.handle({ method, path: '/api/v1' + p, query: Object.fromEntries(new URLSearchParams(q)), body: body === undefined ? null : structuredClone(body), ip: 'demo', token });
  if (r.session !== undefined) { token = r.session; sessionStorage.setItem(KEY, token); }
  if (r.status >= 400) throw Object.assign(new Error(r.body.error), { ...r.body, status: r.status }); return structuredClone(r.body);
}
export function fileUrl(url, job, file) { if (!blobs.has(file.name)) blobs.set(file.name, URL.createObjectURL(/zip$/.test(file.type) ? zip({ 'README.txt': 'This is a placeholder from the demo. The real panel gives you a complete SCORM package.' }) : new Blob([JSON.stringify({ format: 'demo', mediaIncluded: false, course: { title: job.name, modules: [] }, media: {} }, null, 2)], { type: file.type }))); const a = document.createElement('a'); a.href = blobs.get(file.name); a.download = file.name; a.click(); return '#/courses'; }
export async function reset() { clearTimeout(timer); localStorage.removeItem(KEY); sessionStorage.removeItem(KEY); timer = 0; }
