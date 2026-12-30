// Loaded by cei.ictraining.us. Shows the scheduled hero background and the popups set in the admin panel.
import { pickHero, popupOnPage, popupActive, popupDue } from './schedule.js';
import { paintHero } from './hero.js';
import { openPopup } from './popup.js';
const API = new URL('../api/public/', import.meta.url).href, KEY = 'cei-popups';
const read = (s) => { try { return JSON.parse(s.getItem(KEY)) || {}; } catch { return {}; } }, write = (s, v) => { try { s.setItem(KEY, JSON.stringify(v)); } catch { /* private window */ } };
async function subscribe(body) { const r = await fetch(API + 'subscribe', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }), j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(j.error || 'That did not work. Try again.'); return j; }
function hero(h) {
  const root = document.querySelector('[data-hero]'); if (!root || !h) return; let shown;
  const text = (sel, v) => { const e = root.querySelector(sel); if (!e) return; e.dataset.first ??= e.innerHTML; if (v) e.textContent = v; else e.innerHTML = e.dataset.first; };
  const show = () => { const now = new Date(new URLSearchParams(location.search).get('hero-date') || Date.now()), p = pickHero(h.list, Number.isNaN(+now) ? new Date() : now, h.timeZone), k = JSON.stringify(p); if (k === shown) return; shown = k; text('[data-hero-headline]', p?.headline || h.headline); text('[data-hero-sub]', p?.subhead || h.subhead); if (p) { root.classList.add('has-scene'); paintHero(root, p, { date: now, timeZone: h.timeZone }); } };
  show(); setInterval(show, 60000);
}
function popups(list) {
  const path = location.pathname.replace(window.MP?.base || '', '') || '/'; let open = false; const queue = [];
  const next = () => { if (open || !queue.length) return; const p = queue.shift(), was = read(localStorage)[p.id], seen = was && { ...was, session: read(sessionStorage)[p.id] }; if (!popupActive(p) || (p.signup && was?.done) || !popupDue(p, seen)) return next(); open = true;
    const mark = (extra) => { const all = read(localStorage); all[p.id] = { ...all[p.id], at: Date.now(), ...extra }; write(localStorage, all); const s = read(sessionStorage); s[p.id] = true; write(sessionStorage, s); };
    mark(); openPopup(p, { subscribe, onAction: () => mark({ done: true }), onClose: () => { open = false; setTimeout(next, 1500); } }); };
  for (const p of list.filter((x) => popupOnPage(x, path))) {
    let fired = false; const fire = () => { if (!fired) { fired = true; queue.push(p); next(); } };
    if (p.trigger === 'scroll') { const f = () => { const max = document.documentElement.scrollHeight - innerHeight; if (max <= 0 || scrollY / max * 100 >= p.scroll) { removeEventListener('scroll', f); fire(); } }; addEventListener('scroll', f, { passive: true }); }
    else if (p.trigger === 'exit') { if (matchMedia('(pointer:fine)').matches) document.addEventListener('mouseout', (e) => { if (!e.relatedTarget && e.clientY <= 0) fire(); }); else setTimeout(fire, 30000); }
    else setTimeout(fire, (p.delay || 0) * 1000);
  }
}
try { const r = await fetch(API + 'site'); if (r.ok) { const d = await r.json(); hero(d.hero); popups(d.popups); } } catch { /* the site works without the admin panel */ }
