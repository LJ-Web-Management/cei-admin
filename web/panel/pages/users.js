import { api, el, fill, head, list, edit, btn, act, chip, who, when, dialog, toast, remove, card } from '../ui.js';
import { state } from '../app.js';
import { passwordStrength } from '../../core/permissions.js';
export function strengthMeter() {
  const bar = el('i'), txt = el('span'), node = el('div', { class: 'strength', 'aria-live': 'polite', hidden: true }, el('div', bar), txt);
  return { node, set(pw, about) { node.hidden = !pw; if (!pw) return; const s = passwordStrength(pw, about); node.dataset.score = s.score; bar.style.width = `${(s.score + 1) * 25}%`; txt.textContent = `${s.label}. ${s.tips.join('. ')}${s.tips.length ? '.' : ''}`; } };
}
export default function users(page) {
  const all = state.sections, mine = state.me.sections, grant = state.me.canGrant, bots = state.options.botSections;
  const open = (u) => {
    const meter = strengthMeter(), pick = (bot) => Object.entries(all).filter(([k]) => !bot || bots.includes(k)).map(([k, l]) => [k, l, mine.includes(k) ? '' : 'You don’t have access to this yourself.', !mine.includes(k)]);
    return edit(u ? `Edit ${u.username}` : 'Add a user', [
      { k: 'first', label: 'First name', half: true, required: true }, { k: 'last', label: 'Last name', half: true, required: true }, { k: 'username', label: 'Username', half: true, required: true }, { k: 'email', label: 'Email', type: 'email', half: true, required: true },
      { k: 'password', label: u ? 'New password' : 'Password', type: 'password', autocomplete: 'new-password', required: !u, hint: u ? 'Leave empty to keep the current one.' : '', after: meter.node },
      { k: 'role', label: 'Role', type: 'radios', options: [['custom', 'Custom', 'Only the sections you pick.'], ['admin', 'Admin', 'Everything, including users and API keys.', state.me.role !== 'admin'], ['bot', 'Bot', 'For Grok, ChatGPT and other AI. Never sees users, API keys, sending emails or notifications.']] },
      { k: 'sections', label: 'Can open', type: 'checks', cols: true, options: pick(false), show: (v) => v.role === 'custom' }, { k: 'botSections', label: 'Can open', type: 'checks', cols: true, options: pick(true), show: (v) => v.role === 'bot' },
      { k: 'canGrant', label: 'Can give access to others', type: 'check', hint: 'Lets this person add users and hand out only the sections they have. Needs “Users” above.', show: (v) => v.role === 'custom' },
      { k: 'needsApproval', label: 'Changes need approval', type: 'check', hint: 'Every change waits in AI changes. Turn this off only for a trusted system, such as the LMS sending sales.', show: (v) => v.role === 'bot' },
      { k: 'disabled', label: 'Turn this account off', type: 'check' }
    ], { role: 'custom', needsApproval: true, ...u, botSections: u?.sections }, (v) => { const { botSections, ...d } = v; if (d.role === 'bot') d.sections = botSections; if (!d.password) delete d.password; return u ? api.patch(`/r/users/${u.id}`, d) : api.post('/r/users', d); }, { onchange: (v) => meter.set(v.password, [v.username, v.first, v.last, v.email]) }).then((r) => { if (!r) return; toast(u ? 'Saved.' : 'User added.'); l.refresh(); if (!u && r.role === 'bot') token(r); });
  };
  const token = async (u) => {
    if (state.me.role !== 'admin') return toast('Only an admin can make a bot token.'); const { token: t } = await api.post(`/users/${u.id}/token`), base = (await api.get('/settings')).adminUrl || location.origin;
    const text = `You can propose changes to the Career Education Institute admin panel.\nAPI: ${base}/api/v1\nSend this header with every request: Authorization: Bearer ${t}\nStart with GET /guide. It lists what you can read and change, with examples.\nSend changes to POST /batches. A person approves them before anything goes live.`;
    const x = dialog(`Token for ${u.username}`, [el('p', 'Copy this now. It’s shown only once. Making a new token stops the old one.'), el('textarea', { class: 'code', rows: 8, readOnly: true, value: text }), el('p', { class: 'hint' }, 'Paste it into the bot’s instructions, or into the custom action settings of ChatGPT or Grok.')], { actions: [btn('Copy', async () => { await navigator.clipboard.writeText(text); toast('Copied.'); }, { kind: 'primary' }), btn('Done', () => x.close())] }); l.refresh();
  };
  const l = list({ load: (p) => api.get(`/r/users?${p}`), search: 'Search people', cols: [
    { label: 'Person', cell: who }, { label: 'Username', cell: (u) => u.username }, { label: 'Role', cell: (u) => chip(state.options && { admin: 'Admin', custom: 'Custom', bot: 'Bot' }[u.role], u.role === 'admin' ? 'navy' : u.role === 'bot' ? 'teal' : '') },
    { label: 'Access', class: 'wide', cell: (u) => (u.disabled ? chip('Turned off', 'bad') : u.role === 'admin' ? 'Everything' : [u.sections.map((s) => all[s]).join(', ') || 'None', u.canGrant && el('small', ' Can give access')]) }, { label: 'Password', cell: (u) => (u.weakPassword ? chip('Weak', 'warn') : u.role === 'bot' && u.hasToken ? 'Has a token' : 'OK') }, { label: 'Last sign-in', cell: (u) => when(u.lastLogin) || 'Never' },
    { label: '', class: 'acts', cell: (u) => grant && [u.role === 'bot' && btn(u.hasToken ? 'New token' : 'Token', act(() => token(u)), { small: true }), btn('Edit', () => open(u), { small: true }), u.id !== state.me.id && btn('Delete', remove(u.username, `/r/users/${u.id}`, () => l.refresh()), { small: true })] }
  ] });
  fill(page, head('Users', 'Who can sign in, and what each person can open.', grant && btn('Add a user', () => open(), { kind: 'primary', icon: 'plus' })), l.node, state.me.role === 'admin' && log());
}
function log() { const box = el('div'); const d = el('details', { class: 'card', ontoggle: async () => { if (d.open) { const r = await api.get('/log'); fill(box, el('ul', { class: 'log' }, r.rows.map((x) => el('li', el('time', when(x.at)), el('b', x.who), el('code', x.what))))); } } }, el('summary', 'Activity log'), box); return d; }
