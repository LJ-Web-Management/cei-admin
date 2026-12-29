import { api, el, fill, icon, btn, act, toast, form, dialog, edit, head, card, add } from './ui.js';
import { demo } from './backend.js';
import { strengthMeter } from './pages/users.js';

const PAGES = { sales: ['Sales', 'Sales'], customers: ['Customers', 'Sales'], popups: ['Popups', 'Website'], hero: ['Homepage hero', 'Website'], linkhub: ['Linkhub', 'Website'], courses: ['Course builder', 'Website'], newsletter: ['Newsletter', 'Email'], cold: ['Cold emailing', 'Email'], contact: ['Contact us', 'Email'], templates: ['Templates', 'Email'], emails: ['Sending emails', 'Email'], changes: ['AI changes', 'Settings'], notifications: ['Notifications', 'Settings'], apikeys: ['API keys', 'Settings'], users: ['Users', 'Settings'] };
const FILE = { cold: 'mailing', newsletter: 'mailing', customers: 'sales' };
export const state = { me: null, options: null, badges: {} };
const root = document.getElementById('app'); let main, nav, leave = null;
export const can = (s) => state.me.sections.includes(s);
export const onLeave = (fn) => { leave = fn; };
export async function refreshBadges() { const m = await api.get('/me'); state.badges = m.badges; drawNav(); }

function login(note) {
  const err = el('p', { class: 'error', role: 'alert', hidden: !note }, note), f = form([{ k: 'username', label: 'Username', autocomplete: 'username', required: true, value: demo ? 'admin' : '' }, { k: 'password', label: 'Password', type: 'password', autocomplete: 'current-password', required: true, value: demo ? 'admin' : '' }]), go = el('button', { class: 'btn primary' }, 'Sign in');
  const fm = el('form', { class: 'login' }, el('img', { src: 'panel/icon.svg', alt: '', width: 52, height: 52 }), el('h1', 'CEI Admin'), el('p', demo ? 'This is a demo. Sign in with admin / admin.' : 'Career Education Institute'), f.node, err, go);
  fm.onsubmit = async (e) => { e.preventDefault(); go.disabled = true; err.hidden = true; try { await api.post('/login', f.get()); await start(); } catch (x) { err.textContent = x.message; err.hidden = false; go.disabled = false; } };
  document.body.classList.remove('open'); fill(root, demoBar(), el('main', { class: 'center' }, fm)); f.input('username').focus();
}
const demoBar = () => demo && el('div', { class: 'demo' }, el('span', el('b', 'Demo.'), ' Everything stays in this browser, with made-up people. No email is sent and no course is really made.'), el('button', { type: 'button', onclick: async () => { const { reset } = await import('./backend.js'); await reset(); location.hash = '#/'; location.reload(); } }, 'Start over'));
function drawNav() {
  const cur = location.hash.slice(2).split('/')[0], groups = {}; for (const [k, [l, g]] of Object.entries(PAGES)) if (can(k)) (groups[g] ??= []).push(el('a', { href: `#/${k}`, 'aria-current': k === cur ? 'page' : undefined }, icon(k), el('span', l), state.badges[k] > 0 && el('b', { class: 'count' }, state.badges[k])));
  fill(nav, el('a', { class: 'brand', href: '#/' }, el('img', { src: 'panel/icon.svg', alt: '', width: 32, height: 32 }), el('span', 'CEI Admin')), Object.entries(groups).map(([g, l]) => el('div', { class: 'group' }, el('h2', g), l)), el('div', { class: 'me' }, el('a', { href: '#/account' }, el('b', `${state.me.first} ${state.me.last}`), el('span', state.me.role === 'admin' ? 'Admin' : state.me.username)), el('button', { type: 'button', class: 'plain', title: 'Sign out', 'aria-label': 'Sign out', onclick: async () => { await api.post('/logout'); login(); } }, icon('out'))));
}
async function start() {
  const m = await api.get('/me'); state.me = m.user; state.badges = m.badges; state.sections = m.sections; state.options = await api.get('/options');
  nav = el('nav', { class: 'side', 'aria-label': 'Admin' }); main = el('main', { id: 'main' });
  fill(root, demoBar(), el('div', { class: 'shell' }, nav, el('div', { class: 'page' }, el('button', { type: 'button', class: 'menu plain', 'aria-label': 'Menu', onclick: () => document.body.classList.toggle('open') }, icon('menu')), main), el('div', { class: 'veil', onclick: () => document.body.classList.remove('open') }))); go();
}
async function go() {
  if (!state.me) return; document.body.classList.remove('open'); const [k, ...rest] = location.hash.replace(/^#\/?/, '').split('/').map(decodeURIComponent);
  try { leave?.(); } catch { /* the page is going away */ } leave = null;
  const first = Object.keys(PAGES).find(can); if (!k) return first ? location.replace(`#/${first}`) : fill(main, head('Welcome', 'You don’t have access to any section yet. Ask an admin.'));
  drawNav(); document.title = `${PAGES[k]?.[0] || 'Account'} · CEI Admin`;
  const page = el('div', { class: `p-${k}` }); fill(main, state.me.defaultPassword && !demo && el('div', { class: 'alert' }, icon('warn'), el('span', el('b', 'This account still uses the password “admin”.'), ' Anyone who finds this page can sign in.'), el('a', { href: '#/account' }, 'Change it')), page); scrollTo(0, 0);
  try {
    if (k === 'account') return account(page); if (!PAGES[k] || !can(k)) return fill(page, head('Not available', 'You don’t have access to this section.'));
    const mod = await import(`./pages/${FILE[k] || k}.js`); await mod.default(page, rest, k);
  } catch (e) { if (e.status === 401) return login('Your session ended. Sign in again.'); console.error(e); fill(page, el('div', { class: 'empty bad' }, e.message)); }
}
function account(page) {
  const a = form([{ k: 'first', label: 'First name', half: true }, { k: 'last', label: 'Last name', half: true }, { k: 'email', label: 'Email', type: 'email' }], state.me), meter = strengthMeter(), weak = el('label', { class: 'check', hidden: true }, el('input', { type: 'checkbox' }), el('span', 'Use this weak password anyway')), p = form([{ k: 'current', label: 'Current password', type: 'password', autocomplete: 'current-password' }, { k: 'password', label: 'New password', type: 'password', autocomplete: 'new-password', after: meter.node }], {}, (v) => meter.set(v.password, [state.me.username, state.me.first, state.me.last]));
  fill(page, head('Your account', `Signed in as ${state.me.username}.`), el('div', { class: 'two' }, card('Your details', a.node, btn('Save', act(async () => { state.me = (await api.patch('/me', a.get())).user; drawNav(); }, 'Saved.'), { kind: 'primary' })), card('Password', p.node, weak, btn('Change password', act(async () => { try { state.me = (await api.patch('/me', { ...p.get(), allowWeak: weak.firstChild.checked })).user; } catch (e) { if (e.weak) weak.hidden = false; throw e; } toast('Password changed. Other devices were signed out.'); go(); }), { kind: 'primary' }))));
}
addEventListener('hashchange', go);
start().catch((e) => login(e.status === 401 ? '' : e.message));
