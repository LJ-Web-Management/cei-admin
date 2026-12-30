// The small movements that make the panel feel responsive. All of them stay still for people who ask their device for less motion.
const less = matchMedia('(prefers-reduced-motion: reduce)'), mouse = matchMedia('(hover: hover) and (pointer: fine)');
export const calm = () => less.matches;
const EASE = 'cubic-bezier(.22,1,.36,1)', SPRING = 'cubic-bezier(.34,1.45,.64,1)';
const sleep = (ms) => new Promise((ok) => setTimeout(ok, ms));

// ---- Scrolling past the end ---------------------------------------------------------------------------
// The page (or the open dialog) follows with growing resistance and springs back once the wheel or trackpad rests.
// Touch screens already do this themselves, so they keep their own version.
const REACH = 90;
export const stretch = (pull, reach = REACH) => Math.sign(pull) * reach * (1 - 1 / (Math.abs(pull) * 0.55 / reach + 1));
export function rubberBand() {
  let pull = 0, shown = 0, box = null, before = 0, frame = 0;
  const room = (e, d) => (d < 0 ? e.scrollTop > 0.5 : e.scrollTop + e.clientHeight < e.scrollHeight - 1);
  const scrolls = (e) => e.scrollHeight > e.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(e).overflowY);
  const step = (now) => {
    const dt = Math.min(50, now - before); before = now;
    pull *= Math.exp(-dt / 130); shown += (stretch(pull, box.tagName === 'DIALOG' ? 36 : REACH) - shown) * (1 - Math.exp(-dt / 45));
    if (Math.abs(pull) < 0.5 && Math.abs(shown) < 0.3) { pull = shown = frame = 0; box.style.translate = ''; return; }
    box.style.translate = `0 ${(-shown).toFixed(2)}px`; frame = requestAnimationFrame(step);
  };
  addEventListener('wheel', (e) => {
    if (e.defaultPrevented || e.ctrlKey || e.shiftKey || Math.abs(e.deltaY) <= Math.abs(e.deltaX) || !mouse.matches || calm() || !(e.target instanceof Element)) return;
    const d = e.deltaY * [1, 16, innerHeight][e.deltaMode], dlg = [...document.querySelectorAll('dialog[open]')].at(-1);
    for (let n = e.target; n && n !== document.body && n !== document.documentElement; n = n.parentElement) if (room(n, d) && scrolls(n)) return;
    if (!dlg && room(document.scrollingElement, d)) return;
    const next = dlg || document.querySelector('#app main'); if (!next) return;
    if (next !== box) { if (box) box.style.translate = ''; box = next; pull = shown = 0; }
    pull = Math.max(-600, Math.min(600, pull + d)); if (!frame) { before = performance.now(); frame = requestAnimationFrame(step); }
  }, { passive: true });
}

// ---- Things that move from where they were ------------------------------------------------------------
// Slides the highlight of a menu, tab row or button group from the last choice to the new one. The resting look is plain CSS.
const spots = new Map();
export const forgetSpots = () => { for (const k of spots.keys()) if (k !== 'nav') spots.delete(k); };
export function glide(box, key) {
  const cur = box.querySelector('[aria-current],[aria-pressed=true]'); box.querySelector(':scope>.pill')?.remove(); if (!box.isConnected) return; if (!cur) { spots.delete(key); return; }
  const b = box.getBoundingClientRect(), c = cur.getBoundingClientRect(), now = { x: c.left - b.left - box.clientLeft + box.scrollLeft, y: c.top - b.top - box.clientTop + box.scrollTop, w: c.width, h: c.height }, was = spots.get(key);
  spots.set(key, now); if (!was || !now.w || calm() || (Math.abs(was.x - now.x) < 1 && Math.abs(was.y - now.y) < 1)) return;
  const pill = document.createElement('i'), at = (s) => ({ transform: `translate(${s.x}px,${s.y}px)`, width: `${s.w}px`, height: `${s.h}px` }); pill.className = 'pill'; box.prepend(pill);
  pill.animate([at(was), at(now)], { duration: 340, easing: EASE, fill: 'both' }); setTimeout(() => pill.remove(), 340);
}
// Redraws a list and lets the items marked with data-flip travel from their old place to the new one.
export function flip(box, redraw) {
  const items = () => [...box.querySelectorAll('[data-flip]')]; if (calm() || !box.isConnected) return redraw();
  const was = new Map(items().map((e) => [e.dataset.flip, e.getBoundingClientRect().top])); redraw(); const moved = new Map();
  for (const e of items()) { if (was.has(e.dataset.flip)) moved.set(e, was.get(e.dataset.flip) - e.getBoundingClientRect().top); }
  for (const [e, dy] of moved) { const by = dy - (moved.get(e.parentElement?.closest('[data-flip]')) || 0); if (Math.abs(by) > 1 && Math.abs(by) < 1200) e.animate([{ transform: `translateY(${by}px)` }, { transform: 'none' }], { duration: 320, easing: EASE }); }
}
// Keeps the keyboard on a “Move … up” button after its list was redrawn, or on its neighbour once it can’t go further.
export function refocus(box, label) { const all = [...box.querySelectorAll('button[aria-label]')], b = all.find((x) => x.getAttribute('aria-label') === label); (b?.disabled ? [b.previousElementSibling, b.nextElementSibling].find((x) => x?.matches('button:not(:disabled)')) : b)?.focus({ preventScroll: true }); }
let ids = 0; const keys = new WeakMap(); export const keyOf = (o) => { if (!keys.has(o)) keys.set(o, `k${++ids}`); return keys.get(o); };
// Fades something out before it is taken off the page.
export async function vanish(e) { if (!e?.isConnected || calm()) return; e.animate([{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'translateX(-14px)' }], { duration: 180, easing: 'ease-in', fill: 'forwards' }); await sleep(180); }

// ---- Feedback -------------------------------------------------------------------------------------------
export const shake = (e) => { if (e?.isConnected && !calm()) e.animate([0, -7, 6, -4, 2, 0].map((x) => ({ transform: `translateX(${x}px)` })), { duration: 340, easing: 'ease-out' }); };
export const nudge = (e) => { if (!calm()) e.animate([{ scale: 1 }, { scale: 1.015 }, { scale: 1 }], { duration: 220, easing: 'ease-out' }); };
export const popIn = (e) => { if (!calm()) e.animate([{ opacity: 0, transform: 'translateY(18px) scale(.96)' }, { opacity: 1, transform: 'none' }], { duration: 340, easing: SPRING }); };
export async function popOut(e) { if (e.isConnected && !calm()) { e.animate([{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'translateX(24px)' }], { duration: 170, easing: 'ease-in', fill: 'forwards' }); await sleep(170); } }
// Counts a number up or down from the one shown before. The real value is in place from the start and always wins at the end.
const counted = new Map();
export function count(e, key, to, format) {
  const from = counted.get(key) ?? 0; counted.set(key, to); e.textContent = format(to); if (calm() || from === to || document.hidden) return e;
  const t0 = performance.now(), whole = Number.isInteger(to) && Number.isInteger(from), tick = (now) => { const p = Math.min(1, Math.max(0, (now - t0) / 550)), v = from + (to - from) * (1 - (1 - p) ** 3); e.textContent = format(p === 1 ? to : whole ? Math.round(v) : v); if (p < 1 && e.isConnected) requestAnimationFrame(tick); else e.textContent = format(to); };
  requestAnimationFrame(tick); return e;
}
// A thin line at the top when something the person asked for takes a moment. Background refreshes never show it.
let asked = 0, open = 0, wait; const line = document.createElement('div'); line.className = 'loading'; line.setAttribute('aria-hidden', 'true'); document.body.append(line);
for (const type of ['pointerdown', 'keydown', 'hashchange']) addEventListener(type, () => { asked = performance.now(); }, true);
export async function working(promise) {
  if (performance.now() - asked > 1000) return promise;
  if (!open++) { clearTimeout(wait); wait = setTimeout(() => { line.className = 'loading on'; }, 180); }
  try { return await promise; } finally { if (!--open) { clearTimeout(wait); if (line.classList.contains('on')) { line.className = 'loading on end'; wait = setTimeout(() => { line.className = 'loading'; }, 400); } } }
}
