// Runs a whole course through the real Course Studio with stand-in AI services: node test/manual/studio.mjs
// Needs studio/ (npm run studio:sync) and Chromium.
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright-core';
import { startServer } from '../../server/index.js';
const executablePath = process.env.CHROMIUM_PATH || '/opt/pw-browsers/chromium'; process.env.CHROMIUM_PATH = executablePath;
const b = await chromium.launch({ executablePath, args: ['--no-sandbox'] }), p = await b.newPage();
const webp = (await p.evaluate(() => { const c = document.createElement('canvas'); c.width = 1536; c.height = 1024; const x = c.getContext('2d'); x.fillStyle = '#036f86'; x.fillRect(0, 0, 1536, 1024); return c.toDataURL('image/webp', 0.7); })).split(',')[1]; await b.close();
const words = (n, seed) => Array.from({ length: Math.ceil(n / 12) }, (_, i) => `This is practice sentence ${['one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve'][i % 12]} about ${seed} for the learner today.`).join(' ');
const calls = {}, real = globalThis.fetch; let slideNo = 0;
globalThis.fetch = async (url, init = {}) => {
  const h = new URL(url.url || url), body = typeof init.body === 'string' ? JSON.parse(init.body) : {}; calls[h.host + h.pathname] = (calls[h.host + h.pathname] || 0) + 1;
  if (h.host === 'api.openai.com' && h.pathname === '/v1/images/generations') return Response.json({ data: [{ b64_json: webp }], usage: { input_tokens: 1, output_tokens: 1 } });
  if (h.host === 'texttospeech.googleapis.com') return Response.json({ audioContent: readFileSync(new URL('../../studio/dist/sample.mp3', import.meta.url)).toString('base64') });
  if (h.host === 'api.anthropic.com') { const p = JSON.stringify(body.output_config || {}); return Response.json({ stop_reason: 'end_turn', content: [{ type: 'text', text: JSON.stringify(p.includes('"topics"') ? { topics: ['Planning the work', 'Using tools safely'] } : { findings: [] }) }], usage: { input_tokens: 10, output_tokens: 10 } }); }
  if (h.host === 'api.openai.com' && h.pathname === '/v1/responses') {
    const all = JSON.stringify(body), props = JSON.stringify(body.text?.format?.schema || {}), n = Number(/exactly (\d+) slides?/.exec(all)?.[1] || 6);
    const slide = (i, last) => { slideNo++; const quiz = i === n - 2; return { title: `Topic ${slideNo} in practice`, body: quiz ? 'Which step comes first?' : last ? 'Check the plan\nWear the right gear\nReport problems' : 'Good work starts with a clear plan and a safe area.', script: words(70, `topic ${['alpha', 'beta', 'gamma', 'delta'][slideNo % 4]}`), type: i === 0 ? 'Objectives' : quiz ? 'Knowledge check' : 'Concept', layout: i === 0 ? 'title' : quiz ? 'scenario' : last ? 'recap' : 'concept', choices: quiz ? ['Plan the work', 'Start the machine', 'Leave the area'] : [], correct: quiz ? 0 : -1, rationale: quiz ? 'A plan comes before any other step.' : '', imagePrompt: 'A worker reading a plan in a bright workshop', imageAlt: 'A worker reading a plan in a workshop' }; };
    const out = props.includes('"topics"') ? { topics: ['Planning the work', 'Using tools safely'] } : props.includes('"findings"') ? { findings: [] } : props.includes('"slides"') ? { title: 'Module', slides: Array.from({ length: n }, (_, i) => slide(i, i === n - 1)) } : slide(1, false);
    return Response.json({ status: 'completed', output: [{ type: 'message', content: [{ type: 'output_text', text: JSON.stringify(out) }] }], usage: { input_tokens: 10, output_tokens: 10 } });
  }
  if (['127.0.0.1', 'localhost'].includes(h.hostname)) return real(url, init);
  console.log('blocked', h.href); return new Response('{}', { status: 404 });
};
const sent = [], s = await startServer({ dataDir: mkdtempSync(join(tmpdir(), 'cei-studio-')), port: 0, host: '127.0.0.1', timers: false, adminUrl: 'https://admin.test', mail: { send: async (m) => { sent.push(m); return {}; } } }), base = `http://127.0.0.1:${s.port}`;
const login = await fetch(base + '/api/v1/login', { method: 'POST', headers: { 'content-type': 'application/json', 'x-cei-admin': '1' }, body: '{"username":"admin","password":"admin"}' }), cookie = login.headers.get('set-cookie').split(';')[0];
const api = async (m, path, d) => (await fetch(base + '/api/v1' + path, { method: m, headers: { cookie, 'x-cei-admin': '1', 'content-type': 'application/json' }, body: d && JSON.stringify(d) })).json();
console.log('signed out:', (await fetch(base + '/cei-studio-v19.js')).status, 'signed in:', (await fetch(base + '/api/connections', { headers: { cookie } })).status);
const key = await api('POST', '/r/keys', { provider: 'resend', newSecret: 'x' }); for (const k of ['openai', 'anthropic', 'google_tts']) await api('POST', '/r/keys', { provider: k, newSecret: 'x' });
await api('POST', '/r/senders', { email: 'a@cei.test', uses: ['system'], keyIds: [key.id] });
const job = await api('POST', '/r/courses', { name: 'Workshop Basics', minutes: Number(process.env.MINUTES || 10), level: 'Beginner', goals: 'Plan the work' }); if (job.error) throw new Error(job.error);
let last = '', j; const t0 = Date.now();
do { await new Promise((r) => setTimeout(r, 1000)); j = await api('GET', `/r/courses/${job.id}`); if (j.stage !== last) console.log(`${Math.round((Date.now() - t0) / 1000)}s`, j.status, j.percent ?? '', last = j.stage); } while (['queued', 'running'].includes(j.status) && Date.now() - t0 < 60000);
console.log(j.status, j.error, j.files, calls); await new Promise((r) => setTimeout(r, 300));
for (const m of sent) console.log(m.msg.subject, m.msg.attachments);
if (j.files?.length) { const c = JSON.parse(await s.files.readJob(j.id, j.files[1].name)); console.log('media in JSON:', JSON.stringify(c.media), c.mediaIncluded, 'modules', c.course.modules.length); writeFileSync(join(tmpdir(), 'studio-test.zip'), await s.files.readJob(j.id, j.files[0].name)); }
await s.close(); process.exit(j.status === 'done' ? 0 : 1);
