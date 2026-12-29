// Makes a course without anyone at the screen: a hidden browser fills in the Studio's New course form, lets it run
// to export, and keeps the two files it downloads.
import { chromium } from 'playwright-core';
import { promises as fs } from 'node:fs';
const STATE = `new Promise((ok) => { const r = indexedDB.open('cei-course-studio', 1); r.onerror = () => ok(null); r.onsuccess = () => { try { const q = r.result.transaction('kv').objectStore('kv').get('state'); q.onsuccess = () => { r.result.close(); ok(q.result || null); }; q.onerror = () => ok(null); } catch { ok(null); } }; })`;
const LOOK = `${STATE}.then((s) => { const c = s?.courses?.[0]; if (!c) return null; const p = c.pipeline || {}, slides = (c.modules || []).flatMap((m) => m.slides || []), n = slides.length || 1;
  return { error: p.error, held: p.held, exported: !!p.exported, retry: p.lastError, modules: c.modules?.length || 0, title: c.title, slides: slides.length, written: slides.filter((x) => (x.body || '').trim() || (x.script || '').trim()).length / n, narrated: slides.filter((x) => x.audio?.src).length / n, unsaved: JSON.parse(localStorage.getItem('cei-library-unsaved') || '[]').length }; })`;

export function courseMaker({ studio, files, port, token, executablePath, hours = 5, log = console }) {
  return {
    async generate(job, { signal, progress }) {
      if (!studio) throw new Error('Course Studio is not installed on this server. Run “npm run studio:sync” and restart.');
      const env = await studio.env(), missing = [];
      if (!env.ANTHROPIC_API_KEY) missing.push('a Claude key (the Studio writes outlines with it)'); if (!env.OPENAI_API_KEY) missing.push('a ChatGPT (OpenAI) key (it writes the slides)');
      if (missing.length) throw new Error(`Add ${missing.join(', and ')} in API keys.`);
      const browser = await chromium.launch({ executablePath: executablePath || undefined, args: ['--disable-dev-shm-usage', ...(process.getuid?.() === 0 ? ['--no-sandbox'] : [])] });
      const stop = () => browser.close().catch(() => {}); signal.addEventListener('abort', stop, { once: true });
      try {
        const base = `http://127.0.0.1:${port}`, ctx = await browser.newContext({ acceptDownloads: true, viewport: { width: 1360, height: 900 } });
        await ctx.addCookies([{ name: 'cei_auto', value: token, url: base, httpOnly: true, sameSite: 'Strict' }]);
        const page = await ctx.newPage(), got = {}; page.on('dialog', (d) => d.accept().catch(() => {}));
        page.on('download', (d) => { const n = d.suggestedFilename(); got[n.endsWith('.zip') ? 'scorm' : 'json'] = d; });
        // Choices the person would make in the Studio: which services to use and that both files are wanted.
        await page.goto(base + '/studio.css');
        const images = env.OPENAI_API_KEY && env.RECRAFT_API_KEY ? 'both' : env.RECRAFT_API_KEY ? 'recraft' : 'openai', mode = env.GOOGLE_TTS_API_KEY ? 'google' : 'openai';
        await page.evaluate(({ images, mode }) => new Promise((ok, no) => { const r = indexedDB.open('cei-course-studio', 1); r.onupgradeneeded = () => { r.result.createObjectStore('kv'); r.result.createObjectStore('media'); }; r.onerror = () => no(r.error); r.onsuccess = () => { const t = r.result.transaction('kv', 'readwrite'); t.objectStore('kv').put({ courses: [], active: null, pipeline: { mode, images, keepGoing: true, finish: 'scorm', outputs: { scorm: true, json: true, lms: false } }, version: 4 }, 'state'); t.oncomplete = () => { r.result.close(); ok(); }; t.onerror = () => no(t.error); }; }), { images, mode });
        await page.goto(base + '/index.html');
        await page.locator('[data-action="new"]').first().click({ timeout: 60000 });
        const f = page.locator('form:has(input[name="keep"])'); await f.locator('[name="link"]').fill(job.link || ''); await f.locator('[name="name"]').fill(String(job.name).slice(0, 120));
        if (job.audience) await f.locator('[name="audience"]').fill(job.audience); if (job.goals) await f.locator('[name="goals"]').fill(job.goals); if (job.level) await f.locator('[name="level"]').selectOption({ label: job.level }).catch(() => {});
        if (job.minutes) { await f.locator('[name="hours"]').fill(String(Math.floor(job.minutes / 60))); await f.locator('[name="minutes"]').fill(String(job.minutes % 60)); }
        await f.locator('[name="keep"]').check(); await f.getByRole('button', { name: 'Create course' }).click();
        const end = Date.now() + hours * 36e5; let said = '';
        for (;;) {
          if (signal.aborted) throw new Error('Stopped'); if (Date.now() > end) throw new Error(`The course was not finished after ${hours} hours.${said ? ` Last step: ${said}.` : ''}`);
          const s = await page.evaluate(LOOK).catch((e) => { if (page.isClosed() || !browser.isConnected()) throw new Error('The browser that makes the course closed. The server may be out of memory (it needs about 2 GB).'); log.warn('Course check:', e.message); return null; });
          if (s?.error) throw new Error(s.error); if (s?.held) throw new Error('The Studio stopped this course.');
          const stage = !s || !s.modules ? 'Reading the page and writing the outline' : s.exported ? 'Saving the files' : s.written < 1 ? `Writing slides (${s.modules} modules)` : s.narrated === 0 ? 'Creating images and checking the content' : `Narrating (${Math.round(s.narrated * 100)}%)`, percent = !s?.modules ? 5 : Math.round(10 + s.written * 50 + s.narrated * 35), line = s?.retry && !s.exported ? `${stage}. Retrying after: ${s.retry}` : stage;
          if (line !== said) await progress(said = line, percent);
          if (s?.exported && got.scorm && got.json) break;
          await new Promise((r) => setTimeout(r, 2000));
        }
        const zip = await fs.readFile(await got.scorm.path()), course = JSON.parse(await fs.readFile(await got.json.path(), 'utf8'));
        if ('media' in course) course.media = {}; course.mediaIncluded = false;
        const scorm = got.scorm.suggestedFilename(), json = got.json.suggestedFilename(), text = JSON.stringify(course, null, 1);
        const out = [{ kind: 'SCORM package', name: scorm, type: 'application/zip', size: await files.saveJob(job.id, scorm, zip) }, { kind: 'JSON (no media)', name: json, type: 'application/json', size: await files.saveJob(job.id, json, text) }];
        // With a GitHub key the Studio also saves the course to the shared library. Give it a few minutes to finish.
        if (env.GITHUB_TOKEN) { await progress('Saving to the course library', 98); for (let i = 0; i < 150 && !signal.aborted; i++) { const s = await page.evaluate(LOOK).catch(() => null); if (!s?.unsaved) break; await new Promise((r) => setTimeout(r, 2000)); } }
        return out;
      } catch (e) { throw signal.aborted ? new Error('Stopped') : new Error(String(e.message).split('\n')[0].replace(/^page\.\w+: /, '')); }
      finally { signal.removeEventListener('abort', stop); await stop(); }
    }
  };
}
