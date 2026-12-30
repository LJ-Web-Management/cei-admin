// Small building blocks for the panel. Text always goes in as text nodes, so nothing people type can become HTML.
import { request } from './backend.js';
import { calm, count, flip, glide, nudge, popIn, popOut, shake, vanish, working } from './motion.js';
const send = (...a) => working(request(...a));
export const api = { get: (p) => send('GET', p), post: (p, b = {}) => send('POST', p, b), patch: (p, b) => send('PATCH', p, b), put: (p, b) => send('PUT', p, b), del: (p) => send('DELETE', p) };

export function el(tag, props, ...kids) {
  if (props instanceof Node || Array.isArray(props) || typeof props === 'string' || typeof props === 'number') { kids.unshift(props); props = null; }
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v === undefined || v === null || v === false) { if (k === 'value') e.value = ''; continue; }
    if (k === 'class') e.className = v; else if (k.startsWith('on')) e.addEventListener(k.slice(2), v); else if (k === 'data') Object.assign(e.dataset, v); else if (k === 'style' && typeof v === 'object') Object.assign(e.style, v); else if (k in e && !['list', 'form', 'width', 'height'].includes(k)) e[k] = v; else e.setAttribute(k, v === true ? '' : v);
  }
  add(e, kids); return e;
}
export function add(e, kids) { for (const k of [kids].flat(Infinity)) if (k !== null && k !== undefined && k !== false && k !== '') e.append(k instanceof Node ? k : String(k)); return e; }
export const fill = (e, ...kids) => { e.replaceChildren(); return add(e, kids); };
const PATHS = { analytics: 'M4 20h16M6 16v-3M12 16V9M18 16V5', sales: 'M4 19V5M4 19h16M8 15v-4M12 15V8M16 15v-6', customers: 'M9 11a3.500 3.500 0 1 0 0-7 3.500 3.500 0 0 0 0 7zM2.500 20c.500-4 3-6 6.500-6s6 2 6.500 6M16 4.500a3.500 3.500 0 0 1 0 6.500M18 14.500c2 .800 3.200 2.700 3.500 5.500', popups: 'M3 5h18v14H3zM7 9h10v6H7z', hero: 'M3 5h18v14H3zM3 16l5-5 4 4 3-3 6 6M16 9h.01', newsletter: 'M3 6h18v13H3zM3 7l9 7 9-7', cold: 'M21 3 3 10.500l7 3 3 7zM21 3 10 13.500', contact: 'M4 5h16v11H9l-5 4z', templates: 'M4 4h16v5H4zM4 13h7v7H4zM15 13h5v7h-5z', courses: 'M12 4 2 9l10 5 10-5zM6 11.500V17c3.500 3 8.500 3 12 0v-5.500', linkhub: 'M10 14a4 4 0 0 0 6 .400l3-3a4 4 0 0 0-5.700-5.700L12 7M14 10a4 4 0 0 0-6-.400l-3 3a4 4 0 0 0 5.700 5.700L12 17', emails: 'M4 4v6a6 6 0 0 0 6 6h10M16 12l4 4-4 4', notifications: 'M6 16V11a6 6 0 0 1 12 0v5l2 2H4zM10 21h4', apikeys: 'M14.500 9.500a4.500 4.500 0 1 0-4.300 4.500L12 12h2v2h2v2h2v2h3v-3l-6.700-5.200zM8.500 8.500h.01', changes: 'M12 3l1.800 4.700L18.500 9.500l-4.700 1.800L12 16l-1.800-4.700L5.500 9.500l4.700-1.800zM18 15l1 2.500 2.500 1-2.500 1-1 2.500-1-2.500-2.500-1 2.500-1z', users: 'M12 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 21c.600-4.500 3.500-7 8-7s7.400 2.500 8 7', plus: 'M12 5v14M5 12h14', down: 'M6 9l6 6 6-6', up: 'M6 15l6-6 6 6', x: 'M6 6l12 12M18 6 6 18', menu: 'M4 7h16M4 12h16M4 17h16', out: 'M14 4h5v16h-5M10 8l-4 4 4 4M6 12h9', search: 'M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14zM16 16l5 5', file: 'M6 3h8l4 4v14H6zM14 3v4h4', check: 'M5 12.500l4.500 4.500L19 7.500', warn: 'M12 4 2.500 20h19zM12 10v4M12 17h.01', ai: 'M12 4l2 5.500L19.500 12 14 14l-2 6-2-6-5.500-2L10 9.500z' };
export function icon(name, size = 20) { const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); for (const [k, v] of Object.entries({ viewBox: '0 0 24 24', width: size, height: size, fill: 'none', stroke: 'currentColor', 'stroke-width': 1.8, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true' })) s.setAttribute(k, v); const p = document.createElementNS(s.namespaceURI, 'path'); p.setAttribute('d', PATHS[name] || ''); s.append(p); return s; }

// ---- Feedback --------------------------------------------------------------------------------------
const toasts = el('div', { class: 'toasts', role: 'status' }); document.body.append(toasts);
export function toast(msg, { bad, action, ms = bad ? 9000 : 4500 } = {}) { let timer; const gone = async () => { clearTimeout(timer); await popOut(t); t.remove(); }, rest = () => { clearTimeout(timer); timer = setTimeout(gone, ms); };
  const t = el('div', { class: bad ? 'toast bad' : 'toast', onpointerenter: () => clearTimeout(timer), onpointerleave: rest, onfocusin: () => clearTimeout(timer), onfocusout: rest }, icon(bad ? 'warn' : 'check', 18), el('span', msg), action && el('button', { type: 'button', onclick: () => { t.remove(); action[1](); } }, action[0]), el('button', { type: 'button', class: 'plain', 'aria-label': 'Dismiss', onclick: gone }, icon('x', 16)));
  for (const o of [...toasts.children]) if (!o.classList.contains('bad') && !o.querySelector('button:not(.plain)')) o.remove(); toasts.append(t); popIn(t); rest();
  if (toasts.showPopover && document.querySelector('dialog[open]')) { toasts.popover = 'manual'; if (toasts.matches(':popover-open')) toasts.hidePopover(); toasts.showPopover(); } else if (toasts.popover && !toasts.matches(':popover-open')) toasts.removeAttribute('popover'); // above an open dialog, not behind it
}
// Runs an action from a button: shows it is busy, and says what went wrong.
export const act = (fn, done) => async (e) => { const b = e?.currentTarget; if (b?.disabled) return; if (b) { b.disabled = true; b.classList.add('busy'); } try { const r = await fn(e); if (done) toast(typeof done === 'function' ? done(r) : done); return r; } catch (err) { toast(err.message, { bad: true }); shake(b); } finally { if (b) { b.disabled = false; b.classList.remove('busy'); } } };
export const btn = (label, onclick, opt = {}) => el('button', { type: 'button', class: `btn ${opt.kind || ''} ${opt.small ? 'small' : ''}`, title: opt.title, disabled: opt.disabled, onclick, 'aria-label': opt.aria }, opt.icon && icon(opt.icon, 17), label);
export const chip = (label, tone = '') => el('span', { class: `chip ${tone}` }, label);
export function dialog(title, body, { actions = [], wide, onclose } = {}) {
  const d = el('dialog', { class: wide ? 'wide' : '', 'aria-labelledby': 'dlg-title' }), close = () => { if (calm() || d.inert) return d.close(); d.inert = true; d.classList.add('closing'); setTimeout(() => d.close(), 130); };
  d.addEventListener('cancel', (e) => { if (e.target === d && !calm()) { e.preventDefault(); if (!d.inert) close(); } });
  add(d, [el('header', el('h2', { id: 'dlg-title' }, title), el('button', { type: 'button', class: 'plain', 'aria-label': 'Close', onclick: close }, icon('x'))), el('div', { class: 'dlg-body' }, body), actions.length > 0 && el('footer', actions)]);
  d.addEventListener('close', () => { d.remove(); onclose?.(); }); d.addEventListener('mousedown', (e) => { if (e.target !== d) return; if (d.querySelector('form')) nudge(d); else close(); }); document.body.append(d); d.showModal(); return { d, close };
}
export const ask = (title, text, yes = 'Continue', { danger, no = 'Cancel' } = {}) => new Promise((ok) => { let v = false; const x = dialog(title, el('p', text), { actions: [btn(no, () => x.close()), btn(yes, () => { v = true; x.close(); }, { kind: danger ? 'danger' : 'primary' })], onclose: () => ok(v) }); });

// ---- Forms --------------------------------------------------------------------------------------------
// fields: { k, label, type, hint, options, show(value), ... }. get() collects the values; nested keys use dots.
let n = 0;
const at = (o, k) => k.split('.').reduce((x, p) => x?.[p], o), put = (o, k, v) => { const p = k.split('.'); while (p.length > 1) o = o[p[0]] ??= {}, p.shift(); o[p[0]] = v; };
const localDate = (iso) => { if (!iso) return ''; const d = new Date(iso); return new Date(d - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 16); };
const MONTHS = 'Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec'.split(' ');
export function form(fields, value = {}, onchange) {
  const root = el('div', { class: 'fields' }), items = []; let ready = false;
  const changed = () => { const v = get(); for (const i of items) if (i.f.show) { const off = !i.f.show(v); if (ready && i.box.hidden && !off) i.box.classList.add('reveal'); i.box.hidden = off; } onchange?.(v); };
  for (const f of fields.filter(Boolean)) {
    if (f instanceof Node) { root.append(f); continue; } if (f.head) { const h = el('h3', { class: 'form-head' }, f.head, f.hint && el('small', f.hint)); root.append(h); items.push({ f, box: h, get: null }); continue; }
    const id = `f${++n}`, v = at(value, f.k) ?? f.value; let input, read, wrap; const base = { id, placeholder: f.placeholder, required: f.required, 'aria-describedby': f.hint ? id + 'h' : undefined, disabled: f.disabled };
    if (f.type === 'textarea') { input = el('textarea', { ...base, rows: f.rows || 5, value: v ?? '' }); read = () => input.value; }
    else if (f.type === 'select') { input = el('select', base, f.options.map(([o, l]) => el('option', { value: o, selected: String(o) === String(v ?? '') }, l))); read = () => input.value; }
    else if (f.type === 'check') { input = el('input', { ...base, type: 'checkbox', checked: !!v }); read = () => input.checked; wrap = el('label', { class: 'check', for: id }, input, el('span', f.label, f.hint && el('small', { id: id + 'h' }, f.hint))); }
    else if (f.type === 'checks' || f.type === 'radios') { const type = f.type === 'checks' ? 'checkbox' : 'radio', boxes = f.options.map(([o, l, h, off]) => el('input', { type, name: id, value: o, checked: f.type === 'checks' ? (v || []).map(String).includes(String(o)) : String(v ?? f.options[0][0]) === String(o), disabled: off, title: off ? h : undefined })); wrap = el('fieldset', { class: f.type + (f.cols ? ' cols' : '') }, el('legend', f.label), f.hint && el('p', { class: 'hint' }, f.hint), f.options.length ? f.options.map(([, l, h], i) => el('label', { class: 'check' }, boxes[i], el('span', l, h && el('small', h)))) : el('p', { class: 'hint' }, f.empty || 'Nothing to choose from yet.')); read = () => (f.type === 'checks' ? boxes.filter((b) => b.checked).map((b) => b.value) : boxes.find((b) => b.checked)?.value); }
    else if (f.type === 'tags') { input = el('input', { ...base, value: (v || []).join(', '), placeholder: f.placeholder || 'Separate with commas' }); read = () => input.value.split(',').map((t) => t.trim()).filter(Boolean); }
    else if (f.type === 'lines') { input = el('textarea', { ...base, rows: f.rows || 3, value: (v || []).join('\n') }); read = () => input.value.split('\n').map((t) => t.trim()).filter(Boolean); }
    else if (f.type === 'monthday') { const [m, d] = (v || f.value || '01-01').split('-'), ms = el('select', { id, 'aria-label': f.label + ', month' }, MONTHS.map((l, i) => el('option', { value: String(i + 1).padStart(2, '0'), selected: Number(m) === i + 1 }, l))), ds = el('select', { 'aria-label': f.label + ', day' }, Array.from({ length: 31 }, (_, i) => el('option', { value: String(i + 1).padStart(2, '0'), selected: Number(d) === i + 1 }, i + 1))); input = el('div', { class: 'pair' }, ms, ds); read = () => `${ms.value}-${ds.value}`; }
    else if (f.type === 'image') { const url = el('input', { ...base, value: v?.startsWith('data:') ? '' : v ?? '', placeholder: 'https:// or upload' }), pic = el('img', { alt: '', src: v || undefined, hidden: !v }), file = el('input', { type: 'file', accept: 'image/png,image/jpeg,image/webp,image/gif', hidden: true }); let cur = v || ''; const set = (u) => { cur = u; url.value = u.startsWith('data:') ? 'Uploaded image' : u; pic.hidden = !u; if (u) pic.src = u; changed(); }; url.oninput = () => { cur = url.value; pic.hidden = !/^(https:|\/)/.test(cur); if (!pic.hidden) pic.src = cur; }; file.onchange = act(async () => { if (file.files[0]) set((await api.post('/files', { data: await shrink(file.files[0]) })).url); file.value = ''; }); input = el('div', { class: 'image' }, pic, url, btn('Upload', () => file.click(), { small: true }), v && btn('Remove', () => set(''), { small: true }), file); read = () => cur; }
    else if (f.type === 'datetime') { input = el('input', { ...base, type: 'datetime-local', value: localDate(v) }); read = () => (input.value ? new Date(input.value).toISOString() : ''); }
    else if (f.type === 'custom') { const c = f.make(v, changed); input = c.node; read = c.get; }
    else { input = el('input', { ...base, type: f.type || 'text', value: v ?? '', min: f.min, max: f.max, step: f.step, autocomplete: f.autocomplete || 'off', maxLength: f.max && !f.type ? f.max : undefined }); read = f.type === 'number' || f.type === 'range' ? () => (input.value === '' ? '' : Number(input.value)) : () => input.value; if (f.type === 'range') { const o = el('output', `${v}${f.unit || ''}`); input.addEventListener('input', () => { o.textContent = `${input.value}${f.unit || ''}`; }); input = el('div', { class: 'range' }, input, o); } }
    wrap ||= el('div', { class: `field ${f.half ? 'half' : ''}` }, el('label', { for: id }, f.label, f.optional && el('em', ' optional')), input, f.after, f.hint && el('small', { id: id + 'h' }, f.hint)); if (f.half && !wrap.classList.contains('field')) wrap.classList.add('half');
    root.append(wrap); items.push({ f, box: wrap, get: read, input });
  }
  const get = () => { const o = {}; for (const i of items) if (i.get) put(o, i.f.k, i.get()); return o; };
  root.addEventListener('input', changed); root.addEventListener('change', changed); changed(); ready = true; const input = (k) => items.find((i) => i.f.k === k)?.input;
  return { node: root, get, input, set(k, v) { const i = input(k); if (i) { i.value = v; changed(); } } };
}
async function shrink(file) { // big photos become web-sized before they are sent
  const url = await new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = no; r.readAsDataURL(file); }); if (file.type === 'image/gif' || file.size < 600000) return url;
  const img = new Image(); img.src = url; await img.decode(); const k = Math.min(1, 2400 / img.width), c = el('canvas'); c.width = img.width * k; c.height = img.height * k; c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); return c.toDataURL('image/webp', 0.85);
}
// An editor in a dialog: fields, Save, and the server's message when something is not right.
export function edit(title, fields, value, save, { label = 'Save', wide, side, onchange, note } = {}) {
  return new Promise((ok) => {
    const err = el('p', { class: 'error', role: 'alert', hidden: true }); let f, saved = null; const weak = el('label', { class: 'check', hidden: true }, el('input', { type: 'checkbox' }), el('span', 'Use this weak password anyway'));
    f = form(fields, value, (v) => { onchange?.(v, f); });
    const go = el('button', { class: 'btn primary' }, label), fm = el('form', { novalidate: false }, note && el('p', { class: 'hint' }, note), side ? el('div', { class: 'split' }, f.node, side) : f.node, err, weak, el('div', { class: 'form-foot' }, btn('Cancel', () => x.close()), go));
    fm.onsubmit = async (e) => { e.preventDefault(); go.disabled = true; go.classList.add('busy'); err.hidden = true; try { const v = f.get(); if (weak.firstChild.checked) v.allowWeak = true; saved = (await save(v)) ?? true; x.close(); } catch (er) { err.textContent = er.message; err.hidden = false; if (er.weak) weak.hidden = false; err.scrollIntoView({ block: 'nearest' }); shake(err); } finally { go.disabled = false; go.classList.remove('busy'); } };
    const x = dialog(title, fm, { wide: wide || !!side, onclose: () => ok(saved) }); onchange?.(f.get(), f); if (matchMedia('(pointer: fine)').matches) f.node.querySelector('input:not([type=file]),textarea,select')?.focus({ preventScroll: true });
  });
}

// ---- Lists ----------------------------------------------------------------------------------------------
export function table(cols, rows, { empty = 'Nothing here yet.', onrow } = {}) {
  if (!rows.length) return el('div', { class: 'empty' }, empty);
  return el('div', { class: 'tablebox' }, el('table', el('thead', el('tr', cols.map((c) => el('th', { class: c.num ? 'num' : '', scope: 'col' }, c.label)))), el('tbody', rows.map((r) => el('tr', { data: r.id ? { flip: r.id } : {}, class: onrow ? 'click' : '', onclick: onrow && ((e) => { if (!e.target.closest('button,a,input,label')) onrow(r); }) }, cols.map((c) => el('td', { class: c.num ? 'num' : c.class || '', data: { label: c.label } }, c.cell(r))))))));
}
// A searchable, paged list that loads itself.
export function list({ load, cols, empty, onrow, filters = [], search = 'Search', size = 25, after }) {
  const box = el('div'), foot = el('div', { class: 'pager' }), q = el('input', { type: 'search', placeholder: search, 'aria-label': search }), sel = filters.map((f) => el('select', { 'aria-label': f.label }, f.options.map(([v, l]) => el('option', { value: v }, l)))); let page = 0, t, run = 0, seen = null, asked;
  fill(box, el('div', { class: 'tablebox skeleton', 'aria-hidden': 'true' }, Array.from({ length: 5 }, () => el('i'))));
  // The same view drawn again: rows travel to their new place, and the ones that were just added or changed light up for a moment.
  const show = (r, view, quiet) => {
    const same = asked === view, old = seen; asked = view; seen = new Map(r.rows.map((x) => [String(x.id), JSON.stringify(x)])); const bare = !q.value && !sel.some((s) => s.value);
    const draw = () => fill(box, r.rows.length || bare ? table(cols, r.rows, { empty, onrow }) : el('div', { class: 'empty' }, el('p', 'Nothing matches that. Try fewer words, or start again.'), btn('Clear the search', () => { q.value = ''; sel.forEach((s) => { s.selectedIndex = 0; }); page = 0; refresh(); q.focus(); }, { small: true })));
    if (!same || !old) return draw(); flip(box, draw); if (quiet) return;
    const fresh = [...box.querySelectorAll('tbody tr[data-flip]')].filter((e) => old.get(e.dataset.flip) !== seen.get(e.dataset.flip)); if (fresh.length < 4) for (const e of fresh) e.classList.add('fresh');
  };
  const refresh = async ({ quiet } = {}) => { const me = ++run, p = new URLSearchParams({ limit: size, offset: page * size }); if (q.value) p.set('q', q.value); filters.forEach((f, i) => { if (sel[i].value) p.set(f.k, sel[i].value); }); try { const r = await load(p); if (me !== run) return; if (!r.rows.length && page) { page = 0; return refresh(); } show(r, String(p), quiet); const last = Math.min(r.total, (page + 1) * size); fill(foot, r.total > size && [el('span', `${(page * size + 1).toLocaleString()} to ${last.toLocaleString()} of ${r.total.toLocaleString()}`), btn('Previous', () => { page--; refresh(); }, { small: true, disabled: !page }), btn('Next', () => { page++; refresh(); }, { small: true, disabled: last >= r.total })]); after?.(r); } catch (e) { if (me === run) fill(box, el('div', { class: 'empty bad' }, e.message)); } };
  q.oninput = () => { clearTimeout(t); t = setTimeout(() => { page = 0; refresh(); }, 250); }; sel.forEach((s) => { s.onchange = () => { page = 0; refresh(); }; }); refresh();
  return { node: el('div', el('div', { class: 'tools' }, search && q, sel), box, foot), refresh };
}
export const head = (title, lead, ...actions) => el('header', { class: 'page-head' }, el('div', el('h1', title), lead && el('p', lead)), el('div', { class: 'actions' }, actions));
// A row of headline numbers, each { label, value, format, note }. They count to their new value.
export const tiles = (key, items) => el('div', { class: 'tiles' }, items.map(({ label, value, format = (v) => v.toLocaleString(), note }) => el('div', { class: 'tile' }, el('span', label), count(el('strong'), `${key}:${label}`, value, format), note && el('small', note))));
export const card = (title, ...kids) => el('section', { class: 'card' }, title && el('h2', title), kids);
export const tabs = (items, cur, base) => { const n = el('nav', { class: 'tabs', 'aria-label': 'Sections' }, items.filter(Boolean).map(([k, l, count]) => el('a', { href: `#/${base}${k ? '/' + k : ''}`, 'aria-current': k === cur ? 'page' : undefined }, l, count > 0 && el('b', { class: 'count' }, count)))); requestAnimationFrame(() => glide(n, `tabs:${base}`)); return n; };
export const toggle = (label, on, change) => { const i = el('input', { type: 'checkbox', role: 'switch', checked: on, 'aria-label': label }); i.onchange = async () => { i.disabled = true; try { await change(i.checked); } catch (e) { i.checked = !i.checked; toast(e.message, { bad: true }); } i.disabled = false; }; return el('label', { class: 'switch' }, i, el('i')); };
export const remove = (what, path, after, extra = '') => act(async (e) => { const row = e.currentTarget.closest('tr,.line,.card'); if (await ask(`Delete ${what}?`, extra || 'This can’t be undone.', 'Delete', { danger: true })) { await api.del(path); toast('Deleted.'); await vanish(row); after(); } });

// ---- Text formats ------------------------------------------------------------------------------------------
export const money = (v) => (v || 0).toLocaleString('en-US', { style: 'currency', currency: 'USD' });
export const when = (iso, time = true) => (iso ? new Date(iso).toLocaleString('en-US', { month: 'short', day: 'numeric', ...(new Date(iso).getFullYear() !== new Date().getFullYear() ? { year: 'numeric' } : {}), ...(time ? { hour: 'numeric', minute: '2-digit' } : {}) }) : '');
export const plural = (k, one, many = one + 's') => `${k.toLocaleString()} ${k === 1 ? one : many}`;
export const person = (r) => [r.first, r.last].filter(Boolean).join(' ');
export const who = (r) => el('div', { class: 'who' }, el('b', person(r) || r.email), person(r) && el('span', r.email));
export function save(name, data, type) { const a = el('a', { href: URL.createObjectURL(data instanceof Blob ? data : new Blob([data], { type })), download: name }); document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 60000); }
export const frame = (html, title = 'Preview') => el('iframe', { class: 'mail', title, sandbox: '', srcdoc: html });
