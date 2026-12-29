// Runs the Course Studio (cei-course-generator) inside the admin panel. The Studio is a Cloudflare Worker, so this
// supplies the few Workers features it uses. Its source is private: scripts/sync-studio.mjs puts it in studio/.
import { existsSync, promises as fs } from 'node:fs';
import { join, extname, normalize } from 'node:path';
import { pathToFileURL } from 'node:url';
import { timingSafeEqual, randomBytes } from 'node:crypto';

// The part of Cloudflare's HTMLRewriter that reading a course page needs: tag and "parent child" selectors,
// element (remove, selfClosing, onEndTag) and text handlers.
const VOID = new Set('area base br col embed hr img input link meta source track wbr'.split(' ')), RAW = new Set(['script', 'style', 'textarea', 'title', 'noscript']);
export class HTMLRewriter {
  rules = [];
  on(selector, h) { for (const s of selector.split(',')) this.rules.push({ path: s.trim().toLowerCase().split(/\s+/), h }); return this; }
  async run(html) {
    const stack = [], low = html.toLowerCase(), hits = (r, tag) => { const p = r.path; if (p.at(-1) !== tag) return false; let i = p.length - 2; for (let k = stack.length - 1; k >= 0 && i >= 0; k--) if (stack[k].tag === p[i]) i--; return i < 0; };
    const text = async (t) => { if (!t || stack.some((e) => e.gone)) return; const told = new Set(); for (const e of stack) for (const r of e.rules) if (r.h.text && !told.has(r)) { told.add(r); await r.h.text({ text: t, lastInTextNode: false }); } };
    const close = async (e) => { for (const f of e.ends) await f({ name: e.tag }); };
    const re = /<!--[\s\S]*?-->|<![^>]*>|<(\/?)([a-zA-Z][\w:-]*)((?:"[^"]*"|'[^']*'|[^'">])*)>/g; let at = 0, m;
    while ((m = re.exec(html))) {
      await text(html.slice(at, m.index)); at = re.lastIndex; if (!m[2]) continue; const tag = m[2].toLowerCase();
      if (m[1]) { const i = stack.findLastIndex((e) => e.tag === tag); if (i >= 0) while (stack.length > i) await close(stack.pop()); continue; }
      const e = { tag, rules: [], ends: [], gone: false }, single = VOID.has(tag) || /\/\s*$/.test(m[3]), rules = stack.some((x) => x.gone) ? [] : this.rules.filter((r) => hits(r, tag));
      for (const r of rules) { e.rules.push(r); await r.h.element?.({ tagName: tag, selfClosing: single, remove() { e.gone = true; }, onEndTag(f) { e.ends.push(f); }, getAttribute: (n) => new RegExp(`(?:^|\\s)${n}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i').exec(m[3])?.slice(1).find((x) => x !== undefined) ?? null }); }
      if (single) continue; stack.push(e);
      if (RAW.has(tag)) { let i = low.indexOf('</' + tag, at); if (i < 0) i = html.length; await text(html.slice(at, i)); at = re.lastIndex = i; }
    }
    await text(html.slice(at)); while (stack.length) await close(stack.pop());
  }
  transform(res) { const self = this; return { async arrayBuffer() { const b = await res.arrayBuffer(); await self.run(new TextDecoder().decode(b)); return b; } }; }
}

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.mp3': 'audio/mpeg', '.mp4': 'video/mp4', '.vtt': 'text/vtt', '.txt': 'text/plain; charset=utf-8', '.woff2': 'font/woff2', '.ico': 'image/x-icon', '.json': 'application/json', '.csv': 'text/csv' };
export const STUDIO_API = new Set(['/api/connections', '/api/openai-keys', '/api/recraft-key', '/api/lms', '/api/course-library', '/api/author', '/api/narration', '/api/video', '/api/slide-image', '/api/course-outline']);

export async function openStudio({ dir, store, vault, log = console }) {
  const entry = join(dir, 'src/worker.js'), dist = join(dir, 'dist');
  if (!existsSync(entry) || !existsSync(join(dist, 'index.html'))) return null;
  globalThis.HTMLRewriter ??= HTMLRewriter;
  crypto.subtle.timingSafeEqual ??= (a, b) => { a = Buffer.from(a); b = Buffer.from(b); return a.length === b.length && timingSafeEqual(a, b); };
  const worker = (await import(pathToFileURL(entry).href)).default, pass = randomBytes(24).toString('hex'), basic = 'Basic ' + Buffer.from('panel:' + pass).toString('base64');
  async function asset(path) {
    let p = normalize(decodeURIComponent(path)); if (p.includes('\0') || p.startsWith('..')) return null; if (p === '/') p = '/index.html';
    for (const f of [p, p + '.html']) { const full = join(dist, f); if (full.startsWith(dist) && existsSync(full) && (await fs.stat(full)).isFile()) return new Response(await fs.readFile(full), { headers: { 'content-type': TYPES[extname(full)] || 'application/octet-stream' } }); }
    return null;
  }
  async function env() {
    const keys = (await store.all('keys')).filter((k) => k.status !== 'off').sort((a, b) => a.priority - b.priority), of = async (p, n = 0) => { const k = keys.filter((x) => x.provider === p)[n]; try { return k ? await vault.open(k.secret) : ''; } catch { return ''; } };
    const lms = keys.find((k) => k.provider === 'lms');
    return { USERNAME: 'panel', PASSWORD: pass, OPENAI_API_KEY: await of('openai'), OPENAI_API_KEY_2: await of('openai', 1), ANTHROPIC_API_KEY: await of('anthropic'), GEMINI_API_KEY: await of('gemini'), GOOGLE_TTS_API_KEY: await of('google_tts'), RECRAFT_API_KEY: await of('recraft'), XAI_API_KEY: await of('xai'), GITHUB_TOKEN: await of('github'), LMS_UPLOAD_URL: lms?.config?.url || '', LMS_API_TOKEN: await of('lms'), LMS_NAME: lms?.config?.name || '', ASSETS: { fetch: async (r) => (await asset(new URL(r.url).pathname)) || new Response('Not found', { status: 404 }) } };
  }
  return {
    env, owns: async (path) => STUDIO_API.has(path) || (/^\/[\w./-]*$/.test(path) && !!(await asset(path))),
    async fetch({ url, method, headers, body, automatic }) {
      // A course made in the background must not pick up unfinished courses from the shared library.
      if (automatic && url.pathname === '/api/course-library') { try { if (JSON.parse(body.toString()).action === 'list') return Response.json({ entries: [] }); } catch { /* the Studio reports it */ } }
      const h = new Headers(); for (const [k, v] of Object.entries(headers)) if (!['cookie', 'authorization', 'host', 'connection', 'transfer-encoding', 'expect'].includes(k) && v != null) h.set(k, Array.isArray(v) ? v.join(',') : v); h.set('authorization', basic);
      try { return await worker.fetch(new Request(url, { method, headers: h, ...(method === 'GET' || method === 'HEAD' ? {} : { body }) }), await env()); } catch (e) { log.error('Course Studio:', e.message); return Response.json({ error: 'Course Studio had a problem. Try again.' }, { status: 502 }); }
    }
  };
}
