import { api, el, fill, head, btn, card, act, toast, toggle, edit } from '../ui.js';
export default async function notifications(page) {
  const rows = await api.get('/notifications'), redo = () => notifications(page), put = (n, v) => api.put(`/notifications/${n.type}`, { on: n.on, recipients: n.recipients, ...v });
  const open = (n) => edit(n ? n.name : 'Send every alert to', [{ k: 'recipients', label: 'Email addresses', type: 'lines', hint: 'One per line.' }], n || { recipients: rows[0].recipients }, async (v) => { for (const x of n ? [n] : rows) await put(x, { recipients: v.recipients }); }).then((r) => { if (r) { toast('Saved.'); redo(); } });
  fill(page, head('Notifications', 'What the panel emails you about, and who gets it.', btn('Change all recipients', () => open())), card(null, rows.map((n) => el('div', { class: 'line' }, toggle(n.name, n.on, (v) => put(n, { on: v }).then(() => { n.on = v; })), el('div', { class: 'who grow' }, el('b', n.name), el('span', n.about)), el('small', n.recipients.join(', ')), btn('Test', act(() => api.post(`/notifications/${n.type}/test`), 'Test sent.'), { small: true }), btn('Recipients', () => open(n), { small: true })))));
}
