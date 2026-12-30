// A single-series bar chart with a tooltip, keyboard reading and a table view.
import { el, money, table } from './ui.js';
const S = (t, a) => { const e = document.createElementNS('http://www.w3.org/2000/svg', t); for (const k in a) e.setAttribute(k, a[k]); return e; };
const nice = (m) => { const p = 10 ** Math.floor(Math.log10(m || 1)); return [1, 2, 2.5, 5, 10].map((k) => k * p).find((v) => v >= m) || 10 * p; };
export function bars(data) {
  const name = (d) => new Date(d.day + 'T12:00:00').toLocaleDateString('en-US', d.month ? { month: 'short', year: 'numeric' } : { weekday: 'short', month: 'short', day: 'numeric' }), short = (d) => new Date(d.day + 'T12:00:00').toLocaleDateString('en-US', d.month ? { month: 'short' } : { month: 'short', day: 'numeric' });
  const box = el('div', { class: 'chart grow' }), tip = el('div', { class: 'tip', hidden: true }), max = nice(Math.max(...data.map((d) => d.total), 1)), H = 230, L = 58, B = 26, T = 10;
  const draw = () => {
    const W = Math.max(280, box.clientWidth), w = W - L - 4, h = H - T - B, step = w / data.length, bw = Math.min(24, Math.max(2, step - 2)), svg = S('svg', { width: W, height: H, role: 'img', tabindex: 0, 'aria-label': `Bar chart of revenue. Highest: ${money(Math.max(...data.map((d) => d.total)))}. Use the arrow keys to read each bar.` });
    for (let i = 0; i <= 4; i++) { const y = T + h - h * i / 4; svg.append(S('line', { x1: L, x2: W - 4, y1: y, y2: y, class: i ? 'grid' : 'base' })); const t = S('text', { x: L - 8, y: y + 4, 'text-anchor': 'end' }); t.textContent = '$' + (max * i / 4).toLocaleString('en-US', { maximumFractionDigits: 0 }); svg.append(t); }
    const every = Math.ceil(data.length / Math.max(2, Math.floor(w / 80))), marks = [];
    data.forEach((d, i) => { const x = L + step * i + (step - bw) / 2, bh = d.total ? Math.max(2, h * d.total / max) : 0, r = Math.min(4, bw / 2, bh), y = T + h - bh; const m = S('path', { class: 'bar', d: bh ? `M${x} ${T + h}V${y + r}Q${x} ${y} ${x + r} ${y}H${x + bw - r}Q${x + bw} ${y} ${x + bw} ${y + r}V${T + h}Z` : '' }); m.style.animationDelay = `${Math.round(i / data.length * 220)}ms`; svg.append(m); marks.push([m, x + bw / 2, y]); if (i % every === 0) { const t = S('text', { x: Math.min(W - 24, x + bw / 2), y: H - 6, 'text-anchor': 'middle' }); t.textContent = short(d); svg.append(t); } });
    let cur = -1; const show = (i) => { marks[cur]?.[0].classList.remove('on'); cur = i; if (i < 0) { tip.hidden = true; return; } const [m, x, y] = marks[i]; m.classList.add('on'); tip.hidden = false; tip.replaceChildren(el('b', money(data[i].total)), el('span', name(data[i]))); tip.style.left = `${Math.min(W - 70, Math.max(70, x))}px`; tip.style.top = `${y - 8}px`; };
    svg.onpointermove = (e) => { const i = Math.floor((e.clientX - svg.getBoundingClientRect().left - L) / step); show(i >= 0 && i < data.length ? i : -1); }; svg.onpointerleave = () => show(-1); svg.onkeydown = (e) => { const d = { ArrowRight: 1, ArrowLeft: -1 }[e.key]; if (d) { e.preventDefault(); show(Math.min(data.length - 1, Math.max(0, cur + d))); } }; svg.onblur = () => show(-1);
    box.replaceChildren(svg, tip);
  };
  let last = 0; new ResizeObserver(() => { if (box.clientWidth !== last) { if (last) box.classList.remove('grow'); last = box.clientWidth; draw(); } }).observe(box);
  return el('div', box, el('details', { class: 'as-table' }, el('summary', 'Show as a table'), table([{ label: data[0]?.month ? 'Month' : 'Day', cell: name }, { label: 'Revenue', num: true, cell: (d) => money(d.total) }], [...data].reverse())));
}
