// Homepage hero backgrounds: a picture or a color blend, with snow, rain, sun or falling leaves on top.
// The scenes come from the HAZWOPER-OSHA Helpdesk. Nothing is drawn over the text: the area around every [data-keep]
// line is erased each frame.
import { SEASONS, inRange, partsOf } from './schedule.js';
const R = (a, b) => a + Math.random() * (b - a);
const LEAF = ['#fecc07', '#f2a90a', '#e0791a', '#c4511c', '#a83a1a'];

class Scene {
  constructor(root, canvas, kind) { this.root = root; this.cv = canvas; this.kind = kind; this.start(); }
  start() {
    this.still = matchMedia('(prefers-reduced-motion: reduce)');
    this.onStill = () => this.play();
    this.still.addEventListener('change', this.onStill);
    this.ro = new ResizeObserver(() => { this.setup(); this.play(); });
    this.ro.observe(this.root);
    this.seen = true;
    this.io = new IntersectionObserver(es => { this.seen = es[es.length - 1].isIntersecting; this.play(); });
    this.io.observe(this.root);
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => { if (this.root) { this.setup(); this.play(); } });
  }
  // Size, particles, starting pile, and the mask that keeps the text clear
  setup() {
    const w = this.root.offsetWidth, h = this.root.offsetHeight;
    if (!w || !h) return;
    const d = Math.min(window.devicePixelRatio || 1, 2);
    this.w = w; this.h = h; this.d = d;
    this.cv.width = Math.round(w * d); this.cv.height = Math.round(h * d);
    this.c = this.cv.getContext('2d');
    this.small = w < 600;
    this.cap = this.small ? 44 : 62;   // the pile never grows past this; the text stops well above it
    const box = this.root.getBoundingClientRect(), k = box.width / w || 1;
    const m = this.mask = document.createElement('canvas');
    m.width = this.cv.width; m.height = this.cv.height;
    const g = m.getContext('2d'); g.scale(d, d); g.fillStyle = '#000'; g.shadowColor = '#000'; g.shadowBlur = 16 * d;
    this.root.querySelectorAll('[data-keep]').forEach(el => {
      for (const q of el.getClientRects()) {
        const x = (q.left - box.left) / k, y = (q.top - box.top) / k;
        for (let i = 0; i < 2; i++) { g.beginPath(); g.roundRect(x - 8, y - 2, q.width / k + 16, q.height / k + 4, 10); g.fill(); }
      }
    });
    if (this.kind === 'summer') {   // sun rays fade out softly around the whole text block instead of stopping at each line
      const qs = [...this.root.querySelectorAll('[data-keep]')].map(el => el.getBoundingClientRect());
      const x0 = (Math.min(...qs.map(q => q.left)) - box.left) / k, x1 = (Math.max(...qs.map(q => q.right)) - box.left) / k;
      const y0 = (Math.min(...qs.map(q => q.top)) - box.top) / k, y1 = (Math.max(...qs.map(q => q.bottom)) - box.top) / k;
      const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, rx = (x1 - x0) * 0.86, ry = (y1 - y0) * 0.86;
      g.shadowBlur = 0; g.save(); g.translate(cx, cy); g.scale(rx, ry);
      const f = g.createRadialGradient(0, 0, 0.5, 0, 0, 1); f.addColorStop(0, 'rgba(0,0,0,1)'); f.addColorStop(0.45, 'rgba(0,0,0,.72)'); f.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = f; g.beginPath(); g.arc(0, 0, 1, 0, 7); g.fill(); g.restore();
    }
    const n = { winter: w / 26, spring: w / 24, summer: w / 60, autumn: w / 92 }[this.kind];
    this.p = Array.from({ length: Math.round(Math.max(n, this.kind === 'autumn' ? 6 : 12)) }, () => this.fresh(true));
    this.step = 5;
    this.pile = Array.from({ length: Math.ceil(w / this.step) + 2 }, (_, i) => {
      const x = i * this.step;
      return this.cap * (0.44 + 0.13 * Math.sin(x / 97 + 1) + 0.09 * Math.sin(x / 41 + 2.2) + 0.12 * Math.pow(Math.abs(x / w - 0.5) * 2, 2));
    });
    this.ground = [];
    if (this.kind === 'autumn') for (let i = 0, t = Math.round(w / 6.5); i < t; i++) this.ground.push(this.lay(R(-6, w + 6), i / t));
    this.rings = []; this.level = this.cap * 0.42; this.t = this.t || 0;
  }
  fresh(any) {
    const { w, h, kind } = this, y = any ? R(-20, h * 0.86) : R(-60, -14);
    if (kind === 'winter') return { x: R(0, w), y, r: R(1.4, this.small ? 3.4 : 4.2), v: R(16, 34), a: R(0, 6), s: R(6, 16) };
    if (kind === 'spring') return { x: R(0, w * 1.08), y, l: R(11, 20), v: R(330, 450) };
    if (kind === 'summer') return { x: R(0, w), y, r: R(0.9, 2.3), v: R(7, 15), a: R(0, 6), s: R(5, 12) };
    return { x: R(0, w), y, z: R(8, this.small ? 11 : 14), v: R(26, 44), a: R(0, 6), s: R(18, 38), q: R(0, 6), dq: R(-1.1, 1.1), col: LEAF[Math.floor(R(0, 5))], k: Math.random() < 0.5 };
  }
  lay(x, t) {
    const edge = 0.55 + 0.45 * Math.pow(Math.abs(x / this.w - 0.5) * 2, 1.5) + 0.12 * Math.sin(x / 60);
    return { x, y: this.h + 3 - t * this.cap * 0.72 * Math.min(edge, 1), z: R(9, this.small ? 12 : 15), q: R(0, 6.28), f: R(0.5, 0.95), col: LEAF[Math.floor(R(0, 5))], k: Math.random() < 0.5 };
  }
  leaf(o, x, y, f) {
    const c = this.c, z = o.z;
    c.save(); c.translate(x, y); c.rotate(o.q); c.scale(1, f); c.fillStyle = o.col; c.beginPath();
    if (o.k) { c.moveTo(-z, 0); c.bezierCurveTo(-z * 0.4, -z * 0.85, z * 0.5, -z * 0.7, z, 0); c.bezierCurveTo(z * 0.5, z * 0.7, -z * 0.4, z * 0.85, -z, 0); }
    else [[-1, 0], [-0.62, -0.3], [-0.72, -0.8], [-0.24, -0.52], [0.06, -1], [0.26, -0.42], [0.72, -0.5], [0.6, -0.16], [1.05, 0], [0.6, 0.16], [0.72, 0.5], [0.26, 0.42], [0.06, 1], [-0.24, 0.52], [-0.72, 0.8], [-0.62, 0.3]].forEach((q, i) => c[i ? 'lineTo' : 'moveTo'](q[0] * z, q[1] * z));
    c.closePath(); c.fill();
    c.strokeStyle = 'rgba(60,20,5,.55)'; c.lineWidth = 1; c.beginPath(); c.moveTo(-z * 1.45, 0); c.lineTo(z * 0.75, 0); c.stroke();
    c.restore();
  }
  frame(dt) {
    const { c, w, h, d, kind, cap } = this; this.t += dt; const t = this.t;
    c.setTransform(d, 0, 0, d, 0, 0); c.clearRect(0, 0, w, h);
    if (kind === 'winter') {
      const top = x => h - this.pile[Math.max(0, Math.min(this.pile.length - 1, Math.round(x / this.step)))];
      c.fillStyle = '#fff';
      this.p.forEach((o, i) => {
        o.y += o.v * dt; const x = o.x + Math.sin(t * 0.7 + o.a) * o.s;
        if (o.y > top(x)) {
          const j = Math.round(x / this.step);
          for (let e = -5; e <= 5; e++) if (this.pile[j + e] !== undefined && this.pile[j + e] < cap) this.pile[j + e] += o.r * 0.2 * (1 - Math.abs(e) / 6);
          this.p[i] = this.fresh(); return;
        }
        c.globalAlpha = 0.5 + o.r / 9; c.beginPath(); c.arc(x, o.y, o.r, 0, 7); c.fill();
      });
      c.globalAlpha = 1;
      const a = this.pile, mean = a.reduce((x, y) => x + y, 0) / a.length;
      for (let i = 1; i < a.length - 1; i++) a[i] += (a[i - 1] + a[i + 1] - 2 * a[i]) * 0.02 - (mean > cap * 0.75 ? 0.02 : 0);
      const drift = (off, mul, col) => { c.fillStyle = col; c.beginPath(); c.moveTo(0, h); a.forEach((v, i) => c.lineTo(i * this.step, h - v * mul - off)); c.lineTo(w, h); c.closePath(); c.fill(); };
      drift(0, 1, '#f7f9fc'); drift(-5, 0.72, '#dfe6ef'); drift(-6, 0.42, '#c9d3e0');
    } else if (kind === 'spring') {
      this.level += (cap * 0.62 - this.level) * dt * 0.02;
      const y0 = h - this.level;
      c.strokeStyle = '#a9c9e4'; c.lineWidth = 1.5; c.lineCap = 'round'; c.globalAlpha = 0.62; c.beginPath();
      this.p.forEach((o, i) => {
        o.y += o.v * dt; o.x -= o.v * 0.13 * dt;
        if (o.y > y0 + 3) { if (this.rings.length < 26) this.rings.push({ x: o.x, y: y0 + R(3, this.level * 0.7), a: 0 }); this.p[i] = this.fresh(); return; }
        c.moveTo(o.x, o.y); c.lineTo(o.x + o.l * 0.13, o.y - o.l);
      });
      c.stroke(); c.globalAlpha = 1;
      const wave = x => y0 + Math.sin(x / 46 + t * 1.3) * 1.6 + Math.sin(x / 19 - t) * 0.8;
      const g = c.createLinearGradient(0, y0, 0, h); g.addColorStop(0, '#2b5674'); g.addColorStop(1, '#12293a');
      c.fillStyle = g; c.beginPath(); c.moveTo(0, h); for (let x = 0; x <= w + 6; x += 6) c.lineTo(x, wave(x)); c.lineTo(w, h); c.closePath(); c.fill();
      c.strokeStyle = '#9cc6e6'; c.lineWidth = 1.5; c.beginPath(); for (let x = 0; x <= w + 6; x += 6) c[x ? 'lineTo' : 'moveTo'](x, wave(x)); c.stroke();
      c.lineWidth = 1.2;
      this.rings = this.rings.filter(o => (o.a += dt * 1.1) < 1);
      this.rings.forEach(o => {
        c.globalAlpha = (1 - o.a) * 0.8; c.beginPath(); c.ellipse(o.x, o.y, 3 + o.a * 20, 1 + o.a * 5, 0, 0, 7); c.stroke();
        if (o.a < 0.3) { const u = o.a / 0.3; c.fillStyle = '#c9e2f5'; [-1, 1].forEach(s => { c.beginPath(); c.arc(o.x + s * u * 9, y0 - Math.sin(u * 3.14) * 9, 1.3, 0, 7); c.fill(); }); }
      });
      c.globalAlpha = 1;
    } else if (kind === 'summer') {
      const r = this.small ? 50 : 112, x = w + 2, y = -2, far = Math.hypot(w, h);
      for (let i = 0; i < 26; i++) {
        const a = i / 26 * 6.283 + t * 0.018, s = 0.034 + 0.02 * Math.sin(i * 2.4), L = far * (0.55 + 0.3 * Math.sin(i * 1.7 + t * 0.12));
        const g = c.createRadialGradient(x, y, r, x, y, L); g.addColorStop(0, 'rgba(254,204,7,.36)'); g.addColorStop(1, 'rgba(254,204,7,0)');
        c.fillStyle = g; c.beginPath(); c.moveTo(x, y); c.arc(x, y, L, a - s, a + s); c.closePath(); c.fill();
      }
      const halo = c.createRadialGradient(x, y, r * 0.8, x, y, r * 2.3); halo.addColorStop(0, 'rgba(255,190,20,.6)'); halo.addColorStop(1, 'rgba(255,170,0,0)');
      c.fillStyle = halo; c.fillRect(0, 0, w, h);
      c.fillStyle = '#fecc07'; c.beginPath(); c.arc(x, y, r, 0, 7); c.fill(); c.fillStyle = '#ffe26a'; c.beginPath(); c.arc(x, y, r * 0.74, 0, 7); c.fill();
      c.fillStyle = '#ffe58a';
      this.p.forEach((o, i) => {
        o.y += o.v * dt; const px = o.x + Math.sin(t * 0.4 + o.a) * o.s;
        if (o.y > h - 6) { this.p[i] = this.fresh(); return; }   // light never settles: specks fade out before the bottom edge
        c.globalAlpha = (0.45 + 0.35 * Math.sin(t * 1.4 + o.a)) * Math.min(1, (h - 6 - o.y) / 110); c.beginPath(); c.arc(px, o.y, o.r, 0, 7); c.fill();
      });
      c.globalAlpha = 1;
    } else {
      this.ground.forEach(o => this.leaf(o, o.x, o.y, o.f));
      this.p.forEach((o, i) => {
        o.y += o.v * dt * (1 + 0.35 * Math.sin(t * 1.6 + o.a)); o.q += o.dq * dt; const x = o.x + Math.sin(t * 0.8 + o.a) * o.s;
        if (o.y > h - cap * 0.5) { this.ground.push({ ...o, x, f: 0.7 }); if (this.ground.length > w / 5.5) this.ground.shift(); this.p[i] = this.fresh(); return; }
        this.leaf(o, x, o.y, 0.45 + 0.5 * Math.abs(Math.cos(t * 1.1 + o.a)));
      });
    }
    // Clear everything around the text, so no particle, ray or leaf is ever under or over a word
    c.setTransform(1, 0, 0, 1, 0, 0); c.globalCompositeOperation = 'destination-out'; c.drawImage(this.mask, 0, 0); c.globalCompositeOperation = 'source-over';
  }
  play() {
    cancelAnimationFrame(this.raf);
    if (!this.c) return;
    this.frame(0);
    if (this.still.matches || !this.seen) return;
    let last = performance.now();
    const tick = now => {
      this.raf = requestAnimationFrame(tick);
      if (now - last < 30) return;
      this.frame(Math.min((now - last) / 1000, 0.06)); last = now;
    };
    this.raf = requestAnimationFrame(tick);
  }
  stop() { cancelAnimationFrame(this.raf); this.ro?.disconnect(); this.io?.disconnect(); this.still?.removeEventListener('change', this.onStill); this.c = null; this.root = null; }
}

const KIND = { snow: 'winter', rain: 'spring', sun: 'summer', leaves: 'autumn' };
export const seasonOf = (date = new Date(), timeZone = 'visitor') => { const day = partsOf(date, timeZone).md; return Object.keys(SEASONS).find((s) => inRange(day, ...SEASONS[s])) || 'winter'; };
const live = new WeakMap();
// Paints one background behind the content of root. root needs position: relative.
export function paintHero(root, hero, { date = new Date(), timeZone = 'visitor' } = {}) {
  live.get(root)?.stop(); live.delete(root);
  let bg = root.querySelector(':scope > .cei-hero-bg');
  if (!bg) { bg = document.createElement('div'); bg.className = 'cei-hero-bg'; bg.setAttribute('aria-hidden', 'true'); bg.style.cssText = 'position:absolute;inset:0;overflow:hidden;z-index:0;pointer-events:none'; root.prepend(bg); }
  bg.textContent = ''; if (!hero) return;
  const layer = (css) => { const d = document.createElement('div'); d.style.cssText = 'position:absolute;inset:0;' + css; bg.append(d); return d; };
  layer(`background:linear-gradient(160deg,${hero.color || '#022350'},${hero.color2 || '#0c3a6e'})`);
  if (hero.image) {
    const pic = layer('background-size:cover;background-position:center;opacity:0;transition:opacity .5s'), img = new Image(), dim = (hero.overlay ?? 45) / 100;
    img.onload = () => { pic.style.backgroundImage = `linear-gradient(rgba(2,18,42,${dim}),rgba(2,18,42,${dim})),url("${img.src.replace(/["\\]/g, '\\$&')}")`; pic.style.opacity = 1; }; img.src = hero.image;
  }
  const kind = hero.effect === 'season' ? seasonOf(date, timeZone) : KIND[hero.effect];
  if (kind) { const c = document.createElement('canvas'); c.style.cssText = 'position:absolute;inset:0;width:100%;height:100%'; bg.append(c); live.set(root, new Scene(root, c, kind)); }
}
