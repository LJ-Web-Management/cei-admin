import test from 'node:test';
import assert from 'node:assert/strict';
import { setup, withSender } from './helpers.js';
const DAY = 864e5;

test('sign in, roles and hidden secrets', async () => {
  const s = await setup();
  assert.equal((await s.login('admin', 'nope')).r.status, 401);
  assert.equal((await s.call('GET', '/me')).status, 401);
  assert.ok((await s.api('GET', '/me')).user.defaultPassword);
  const { key } = await withSender(s);
  const keys = await s.api('GET', '/r/keys'); assert.ok(!JSON.stringify(keys).includes('secret') && !JSON.stringify(keys).includes('good')); assert.equal(keys.rows[0].saved, true);
  await assert.rejects(s.api('POST', '/r/users', { username: 'sam', first: 'Sam', last: 'R', email: 's@x.co', password: 'abc', role: 'custom', sections: ['sales'] }), /weak/);
  await assert.rejects(s.api('POST', '/r/users', { username: 'sam', first: 'Sam', email: 's@x.co', password: 'abc', allowWeak: true }), /Last name/);
  await s.api('POST', '/r/users', { username: 'Sam', first: 'Sam', last: 'R', email: 's@x.co', password: 'abc', allowWeak: true, role: 'custom', sections: ['sales', 'users'], canGrant: true });
  const users = await s.api('GET', '/r/users'); assert.ok(!JSON.stringify(users).includes('h:'));
  const { token } = await s.login('sam', 'abc'), as = (m, p, b) => s.call(m, p, b, { token });
  assert.equal((await as('GET', '/r/sales')).status, 200); assert.equal((await as('GET', '/r/keys')).status, 403); assert.equal((await as('GET', '/r/contacts?list=cold')).status, 403);
  const mk = (x) => ({ username: 'z' + Math.random().toString(36).slice(2), first: 'A', last: 'B', email: 'a@x.co', password: 'Tr4il-mossy-Kettle', role: 'custom', ...x });
  assert.equal((await as('POST', '/r/users', mk({ sections: ['sales'] }))).status, 200); assert.equal((await as('POST', '/r/users', mk({ sections: ['apikeys'] }))).status, 403); assert.equal((await as('POST', '/r/users', mk({ role: 'admin' }))).status, 403);
  const adminId = users.rows.find((u) => u.username === 'admin').id; assert.equal((await as('PATCH', `/r/users/${adminId}`, { password: 'x', allowWeak: true })).status, 403); assert.equal((await as('DELETE', `/r/users/${adminId}`)).status, 403);
  const self = users.rows.find((u) => u.username === 'sam').id; assert.equal((await as('PATCH', `/r/users/${self}`, { role: 'admin' })).status, 403);
  await assert.rejects(s.api('PATCH', `/r/users/${adminId}`, { role: 'custom' }), /own role/);
  for (let i = 0; i < 12; i++) await s.login('sam', 'wrong'); assert.equal((await s.login('sam', 'abc')).r.status, 429);
});

test('a sale is stored once, makes a customer and tells the team', async () => {
  const s = await setup(); await withSender(s);
  const sale = { items: [{ name: 'Welder Training', slug: 'welder', price: 99, seats: 2, total: 196.02 }], orderRef: '#12', first: 'Ana', last: 'Diaz', email: 'Ana@Example.com', phone: '555' };
  assert.equal((await s.call('POST', '/api/public/sale', sale, { origin: 'https://evil.test' })).status, 403);
  for (let i = 0; i < 2; i++) assert.equal((await s.call('POST', '/api/public/sale', sale, { origin: 'https://cei.ictraining.us' })).status, 200);
  const r = await s.api('GET', '/r/sales'); assert.equal(r.total, 1); assert.equal(r.rows[0].total, 196.02); assert.equal(r.rows[0].verified, null);
  const c = (await s.api('GET', '/r/customers')).rows[0]; assert.deepEqual([c.email, c.orders, c.spent, c.first], ['ana@example.com', 1, 196.02, 'Ana']);
  assert.equal(s.sent.length, 1); assert.equal(s.sent[0].msg.to, 'hasan@hazwoperosha.org'); assert.match(s.sent[0].msg.subject, /Welder Training \(\$196\.02\)/);
  assert.equal((await s.api('GET', '/sales/summary?days=7')).now.seats, 2);
  const imp = await s.api('POST', '/r/sales/import', { rows: [{ Date: '2026-11-30', 'Course Name': 'HVAC', Price: '$129.00', Seats: 3, Name: 'Bo Li', Email: 'bo@x.co' }, { 'Course Name': 'No email' }] });
  assert.deepEqual([imp.added, imp.skipped], [1, 1]); assert.match(imp.errors[0], /Row 3/); assert.equal((await s.api('GET', '/r/sales?q=hvac')).rows[0].total, 387);
});

test('payments are checked at Stripe before a course is generated', async () => {
  const pay = { pi_good123: { status: 'succeeded', amount: 9900 }, pi_cheap12: { status: 'succeeded', amount: 100 } }, made = [];
  const s = await setup({ payments: { find: async (k, id) => pay[id] || (() => { const e = new Error('none'); e.kind = 'missing'; throw e; })() }, courses: { generate: async (j) => { made.push(j.link); return [{ kind: 'SCORM package', name: 'a.zip', type: 'application/zip', size: 10 }]; } } });
  await withSender(s); await s.api('POST', '/r/keys', { provider: 'stripe', newSecret: 'rk' }); await s.api('PATCH', '/settings', { autoCourse: { on: true } });
  const buy = (pi, slug) => s.call('POST', '/api/public/sale', { items: [{ name: slug, slug, price: 99, seats: 1 }], paymentIntent: pi, email: 'a@x.co' });
  await buy('pi_good123', 'welder'); await buy('pi_cheap12', 'nurse'); await buy('pi_fake1234', 'pilot'); await s.tick();
  const v = Object.fromEntries((await s.api('GET', '/r/sales')).rows.map((r) => [r.slug, r.verified])); assert.deepEqual(v, { welder: true, nurse: false, pilot: false });
  assert.deepEqual(made, ['https://cei.ictraining.us/training/welder/']); const m = s.sent.find((x) => /Course ready/.test(x.msg.subject)); assert.equal(m.msg.attachments[0].name, 'a.zip');
});

test('website payments are checked without a Stripe key, using the order’s one-time code', async () => {
  const asked = [], made = [], code = 'pi_good123_secret_abc123XYZ', down = { on: false };
  const find = async (key, id, c) => { asked.push([key, id, c]); if (down.on) { const e = new Error('down'); e.kind = 'temp'; throw e; } if (c !== code) { const e = new Error('none'); e.kind = 'missing'; throw e; } return { status: 'succeeded', amount: 9900 }; };
  const s = await setup({ payments: { find }, courses: { generate: async (j) => { made.push(j.link); return [{ kind: 'SCORM package', name: 'a.zip', type: 'application/zip', size: 10 }]; } } });
  await withSender(s); await s.api('PATCH', '/settings', { autoCourse: { on: true } });
  const buy = (pi, payCode, slug) => s.call('POST', '/api/public/sale', { items: [{ name: slug, slug, price: 99, seats: 1 }], paymentIntent: pi, payCode, email: 'a@x.co' });
  down.on = true; await buy('pi_good123', code, 'welder');
  const get = async (slug) => (await s.api('GET', '/r/sales')).rows.find((r) => r.slug === slug);
  assert.equal((await get('welder')).verified, null, 'Stripe being down decides nothing'); assert.ok(!JSON.stringify(await get('welder')).includes('payCode'), 'the code is never sent out');
  down.on = false; s.forward(11 * 6e4); await s.tick(); assert.equal((await get('welder')).verified, true); assert.equal((await s.store.all('sales', { slug: 'welder' }))[0].payCode, '', 'the code is deleted once used');
  assert.match(asked[0][0], /^pk_/); assert.equal(asked[0][2], code); assert.deepEqual(made, ['https://cei.ictraining.us/training/welder/']);
  await buy('pi_fake1234', 'pi_fake1234_secret_wrong99', 'pilot'); assert.equal((await get('pilot')).verified, false);
  const n = asked.length; await buy('pi_other123', code, 'nurse'); assert.equal((await get('nurse')).verified, null); assert.equal(asked.length, n, 'a code of another payment is ignored'); assert.equal(made.length, 1);
});

test('a failed course emails the error', async () => {
  const s = await setup({ courses: { generate: async () => { throw new Error('OpenAI quota'); } } }); await withSender(s); await s.api('POST', '/r/courses', { name: 'Welder', minutes: 30 });
  assert.equal((await s.api('GET', '/r/courses')).rows[0].status, 'failed'); assert.match(s.sent.find((x) => /Course failed/.test(x.msg.subject)).msg.text, /OpenAI quota/);
});

test('signing up again overrides an unsubscribe', async () => {
  const s = await setup(); await withSender(s); for (const t of ['new_subscriber', 'unsubscribed']) await s.api('PUT', `/notifications/${t}`, { on: false });
  const join = (email) => s.call('POST', '/api/public/subscribe', { email }), leave = (email) => s.call('POST', '/api/public/unsubscribe', { email }), get = async (email) => (await s.api('GET', `/r/contacts?list=newsletter&q=${email}`)).rows[0];
  await s.api('POST', '/r/contacts', { list: 'newsletter', email: 'ana@x.co', tags: 'jobs' }); await s.api('POST', '/r/contacts', { list: 'cold', email: 'ana@x.co' }); await s.api('POST', '/r/unsublinks', { slug: 'jobs-only', tag: 'jobs' });
  const m = await s.api('POST', '/r/content', { list: 'newsletter', name: 'M', subject: 'News', message: 'Hello' }), reach = async (tags) => (await s.api('POST', '/campaigns/check', { list: 'newsletter', name: 'C', contentIds: [m.id], audience: { tags } })).people;
  assert.equal(await reach([]), 1); await leave('ana@x.co'); assert.equal((await get('ana')).status, 'unsubscribed'); assert.equal(await reach([]), 0);
  await join('ana@x.co'); assert.equal((await get('ana')).status, 'active'); assert.equal(await reach([]), 1, 'campaigns reach them again'); assert.equal((await s.api('GET', '/r/contacts?list=cold')).rows[0].status, 'unsubscribed', 'cold email stays off');
  await s.call('POST', '/l/jobs-only', { email: 'ana@x.co' }); assert.equal(await reach(['jobs']), 0); await join('ana@x.co'); assert.equal(await reach(['jobs']), 1, 'a topic they left comes back too');
  await leave('ana@x.co'); assert.equal((await get('ana')).status, 'unsubscribed', 'they can leave again');
  for (let i = 0; i < 2; i++) { await join('ana@x.co'); await leave('ana@x.co'); } assert.equal((await join('ana@x.co')).status, 429); assert.equal((await get('ana')).status, 'unsubscribed'); assert.equal((await s.store.get('suppressions', 'ana@x.co')).scope, 'all', 'a refused try changes nothing');
  await s.api('POST', '/r/contacts', { list: 'newsletter', email: 'bo@x.co' }); await s.store.insert('suppressions', { id: 'bo@x.co', scope: 'all', reason: 'complained' }); await s.store.update('contacts', (await get('bo')).id, { status: 'complained' });
  const n = s.sent.length; assert.equal((await join('bo@x.co')).status, 200); assert.equal((await get('bo')).status, 'complained'); assert.equal(s.sent.length, n);
});

test('a sign-up popup can hand out a discount code', async () => {
  const s = await setup(); await withSender(s); await s.api('PUT', '/notifications/new_subscriber', { on: false }); const join = async (email, popup) => (await s.call('POST', '/api/public/subscribe', { email, popup })).body;
  const base = { name: 'Welcome', heading: 'Join us', enabled: true, signup: true, pages: ['all'] }, p = await s.api('POST', '/r/popups', { ...base, discountCode: 'WELCOME10', discountOffer: '10% off' }), plain = await s.api('POST', '/r/popups', base);
  await assert.rejects(s.api('POST', '/r/popups', { ...base, discountCode: '10% off!' }), /letters, numbers/);
  assert.ok(!JSON.stringify((await s.call('GET', '/api/public/site')).body).includes('WELCOME10'), 'the code is not public before signing up');
  assert.deepEqual(await join('ana@x.co', p.id), { ok: true, code: 'WELCOME10', offer: '10% off' }); assert.match(s.sent.at(-1).msg.text, /WELCOME10 \(10% off\)/);
  assert.deepEqual(await join('ana@x.co', p.id), { ok: true, code: 'WELCOME10', offer: '10% off' }, 'the same answer for someone already on the list'); assert.equal(s.sent.length, 1);
  assert.deepEqual(await join('bo@x.co', plain.id), { ok: true }); assert.ok(!/discount|\{\{/i.test(s.sent.at(-1).msg.html));
  const t = (await s.api('GET', '/r/templates?limit=200')).rows.find((r) => r.slot === 'newsletter-subscribe'); await s.api('PATCH', `/r/templates/${t.id}`, { message: 'Hello there.' });
  await join('cy@x.co', p.id); assert.match(s.sent.at(-1).msg.text, /Hello there\.[\s\S]*WELCOME10/, 'a template without the tag still carries the code');
  await s.api('PATCH', `/r/templates/${t.id}`, { html: '<html><body><p>Own design</p></body></html>' }); await join('di@x.co', p.id); assert.match(s.sent.at(-1).msg.html, /Own design[\s\S]*WELCOME10[\s\S]*<\/body>/);
  await s.api('PATCH', `/r/popups/${p.id}`, { enabled: false }); assert.deepEqual(await join('ed@x.co', p.id), { ok: true }, 'a popup that is off gives nothing');
});

test('subscribe, unsubscribe and custom links', async () => {
  const s = await setup(); await withSender(s); for (const t of ['new_subscriber', 'unsubscribed']) await s.api('PUT', `/notifications/${t}`, { on: false });
  await s.call('POST', '/api/public/subscribe', { email: 'kim@x.co', name: 'Kim https://spam.co' }); await s.call('POST', '/api/public/subscribe', { email: 'kim@x.co' });
  assert.equal(s.sent.length, 1); assert.ok(!/undefined|\{\{/.test(s.sent[0].msg.html));
  const url = s.sent[0].msg.text.match(/https:\/\/admin\.test(\/u\/[\w-]+)/)[1];
  assert.match((await s.call('GET', url)).html, /kim@x\.co/); assert.equal((await s.api('GET', '/r/contacts?list=newsletter')).rows[0].status, 'active', 'opening the page changes nothing');
  await s.call('POST', url, {}); assert.equal((await s.api('GET', '/r/contacts?list=newsletter')).rows[0].status, 'unsubscribed');
  await s.api('POST', '/r/contacts/import', { list: 'cold', rows: [{ email: 'kim@x.co' }] }); assert.equal((await s.api('GET', '/r/contacts?list=cold')).rows[0].status, 'unsubscribed', 'an import never re-adds someone who left');
  await s.call('POST', '/api/public/subscribe', { email: 'kim@x.co' }); assert.equal((await s.api('GET', '/r/contacts?list=newsletter')).rows[0].status, 'active');
  await s.api('POST', '/r/contacts', { list: 'newsletter', email: 'leo@x.co', tags: 'jobs, news' }); await s.api('POST', '/r/unsublinks', { slug: 'Jobs only', tag: 'jobs' });
  await s.call('POST', '/l/jobs-only', { email: 'leo@x.co' }); const leo = (await s.api('GET', '/r/contacts?list=newsletter&q=leo')).rows[0]; assert.deepEqual([leo.status, leo.tags], ['active', ['news']]);
});

test('campaign: tags pick the message, warmup caps it, backups take over, follow-ups stop on a reply', async () => {
  const s = await setup(); const bad = await s.api('POST', '/r/keys', { provider: 'sendgrid', label: 'Old', newSecret: 'bad' }), { key, sender } = await withSender(s, { warmup: { on: true, start: 2, step: 1 } });
  await s.api('PATCH', `/r/senders/${sender.id}`, { keyIds: [bad.id, key.id], uses: ['newsletter'] });
  const rows = [['a@x.co', 'weld'], ['b@x.co', ''], ['c@x.co', 'weld'], ['gone@x.co', '']].map(([email, tags]) => ({ email, tags })); await s.api('POST', '/r/contacts/import', { list: 'newsletter', rows });
  const C = (d) => s.api('POST', '/r/content', { list: 'newsletter', ...d });
  const weld = await C({ subject: 'Weld', message: 'Hi {{first_name}}, [see](https://cei.ictraining.us/x?a=1&b=2)', tags: ['weld'] }), any = await C({ subject: 'Any', message: 'Hello' }), fu = await C({ message: 'Just checking, {{first_name}}.' });
  const c = await s.api('POST', '/r/campaigns', { list: 'newsletter', name: 'One', contentIds: [weld.id, any.id], pick: 'tags', followups: [{ days: 3, contentId: fu.id }] });
  const chk = await s.api('POST', '/campaigns/check', c); assert.deepEqual([chk.people, chk.perDay, chk.split[weld.id]], [4, 2, 2]);
  await s.api('POST', `/campaigns/${c.id}/launch`); await s.tick();
  assert.equal(s.sent.length, 2, 'day 1 of warmup sends 2'); assert.equal((await s.api('GET', '/r/keys')).rows.find((k) => k.id === bad.id).status, 'failing');
  s.forward(DAY); await s.tick(); await s.tick(); assert.equal(s.sent.length, 3); assert.equal((await s.store.one('contacts', { email: 'gone@x.co' })).status, 'bounced');
  const mails = Object.fromEntries(s.sent.map((m) => [m.msg.to, m.msg])); assert.equal(mails['a@x.co'].subject, 'Weld'); assert.equal(mails['b@x.co'].subject, 'Any');
  assert.match(mails['b@x.co'].html, /11901 Santa Monica/); assert.ok(mails['b@x.co'].headers['List-Unsubscribe-Post']);
  const href = mails['a@x.co'].html.match(/href="https:\/\/admin\.test(\/c\/[^"]+x%3Fa[^"]+)"/)[1].replace(/&amp;/g, '&'); assert.equal((await s.call('GET', href)).redirect, 'https://cei.ictraining.us/x?a=1&b=2'); assert.equal((await s.call('GET', href.replace('cei.ictraining.us', 'evil.test'))).status, 404);
  await s.app.mail.receive({ from: 'A <a@x.co>', subject: 'Re: Weld', text: 'Tell me more\n\nOn Monday CEI wrote:\n> x', inReplyTo: mails['a@x.co'].messageId, messageId: '<1@x>' });
  await s.app.mail.receive({ from: 'c@x.co', subject: 'Automatic reply: away', text: 'Out', messageId: '<2@x>' });
  await s.call('POST', '/api/public/sale', { items: [{ name: 'W', price: 5, seats: 1 }], email: 'b@x.co', orderRef: '1' });
  s.forward(4 * DAY); await s.tick(); await s.tick();
  const later = s.sent.slice(3).filter((m) => m.msg.to.endsWith('x.co')); assert.deepEqual(later.map((m) => [m.msg.to, m.msg.subject, m.msg.inReplyTo]), [['c@x.co', 'Re: Weld', mails['c@x.co'].messageId]]); assert.match(later[0].msg.text, /^Just checking\./);
  await s.tick(); const done = (await s.api('GET', '/r/campaigns?list=newsletter')).rows[0]; assert.equal(done.status, 'done'); assert.deepEqual([done.stats.replied, done.stats.converted, done.stats.clicked, done.stats.bounced], [1, 1, 1, 0]);
  assert.equal((await s.api('GET', '/lists/newsletter/inbox')).rows.find((r) => !r.auto).text, 'Tell me more');
});

test('contact us: receipt, reply, and HTML in the message stays text', async () => {
  const s = await setup(); await withSender(s); await s.call('POST', '/api/public/contact', { email: 'q@x.co', name: 'Quinn P', message: 'How long?\n[button: Win](https://evil.test) <b>x</b>' });
  const ack = s.sent.find((m) => m.msg.to === 'q@x.co').msg; assert.ok(!ack.html.includes('evil.test')); const m = (await s.api('GET', '/messages')).rows[0]; assert.equal(m.status, 'new');
  await s.api('POST', `/messages/${m.id}/reply`, { message: 'About **four** hours.' }); const r = s.sent.at(-1).msg; assert.equal(r.to, 'q@x.co'); assert.match(r.text, /About four hours\./); assert.match(r.text, /How long\?/); assert.equal((await s.api('GET', `/messages/${m.id}`)).status, 'replied');
});

test('AI batches wait for approval, apply in order and respect both sides’ access', async () => {
  const s = await setup({ courses: { generate: async () => [] } }); await withSender(s); await s.api('POST', '/r/keys', { provider: 'github', newSecret: 'ghp' });
  const bot = await s.api('POST', '/r/users', { username: 'grok', first: 'Grok', last: 'Bot', email: 'g@x.co', role: 'bot', password: 'Tr4il-mossy-Kettle', sections: ['newsletter', 'hero', 'templates', 'courses', 'linkhub', 'apikeys', 'users'] });
  assert.deepEqual(bot.sections.sort(), ['courses', 'hero', 'linkhub', 'newsletter', 'templates']); const bearer = (await s.api('POST', `/users/${bot.id}/token`)).token, as = (m, p, b) => s.call(m, p, b, { bearer });
  for (const p of ['/r/users', '/r/keys', '/r/senders', '/notifications', '/outbox', '/settings', '/r/sales']) assert.equal((await as('GET', p)).status, 403, p);
  assert.ok((await as('GET', '/guide')).body.resources.heroes);
  const winter = (await as('GET', '/r/heroes')).body.rows.find((h) => h.name === 'Winter');
  const wrong = await as('POST', '/batches', { operations: [{ op: 'create', resource: 'popups', data: { heading: 'x' } }, { op: 'enable', resource: 'heroes', id: 'zzz' }, { op: 'create', resource: 'campaigns', data: { list: 'newsletter', name: 'x', contentIds: ['$ref:nope'] } }] }); assert.equal(wrong.status, 422); assert.equal(wrong.body.errors.length, 3);
  const b = await as('POST', '/batches', { title: 'Spring', operations: [{ op: 'create', resource: 'content', ref: 'n', data: { list: 'newsletter', subject: 'Hi', message: 'Yo' } }, { op: 'create', resource: 'campaigns', data: { list: 'newsletter', name: 'Spring', contentIds: ['$ref:n'] } }, { op: 'disable', resource: 'heroes', id: winter.id }, { op: 'create', resource: 'courses', data: { name: 'Welder', minutes: 30 } }, { op: 'update', resource: 'linkhub', id: 'ictraining.json', data: { sections: [{ title: 'B', links: [{ title: 'M', url: 'https://y.co' }] }] } }] });
  assert.equal(b.status, 202, JSON.stringify(b.body)); assert.equal((await s.api('GET', '/r/content?list=newsletter')).total, 0); assert.ok(s.sent.some((m) => /Review: Spring/.test(m.msg.subject)));
  assert.equal((await as('POST', `/batches/${b.body.id}/decide`, { approve: 'all' })).status, 403);
  await s.api('PATCH', `/r/heroes/${winter.id}`, { name: 'Winter 2' }); s.forward(1000); await assert.rejects(s.api('POST', `/batches/${b.body.id}/decide`, { approve: [2] }), /Apply anyway/);
  const r = await s.api('POST', `/batches/${b.body.id}/decide`, { approve: [0, 1, 2, 4], reject: [3], force: true }); assert.deepEqual(r.ops.map((o) => o.status), ['applied', 'applied', 'applied', 'rejected', 'applied']); assert.equal(r.status, 'done');
  const content = (await s.api('GET', '/r/content?list=newsletter')).rows[0]; assert.deepEqual((await s.api('GET', '/r/campaigns?list=newsletter')).rows[0].contentIds, [content.id]); assert.equal((await s.api('GET', `/r/heroes/${winter.id}`)).enabled, false); assert.equal(s.gh['ictraining.json'].sections[0].title, 'B'); assert.equal((await s.api('GET', '/r/courses')).total, 0);
  const one = await as('POST', '/r/templates', { slot: 'contact-received', subject: 'x', message: 'y', enabled: true }); assert.equal(one.status, 202); assert.equal((await as('POST', '/campaigns/x/launch')).status, 403);
  await s.api('POST', '/r/users', { username: 'rev', first: 'R', last: 'V', email: 'r@x.co', role: 'custom', password: 'Tr4il-mossy-Kettle', sections: ['changes', 'hero'] }); const { token } = await s.login('rev', 'Tr4il-mossy-Kettle');
  const seen = (await s.call('GET', `/batches/${one.body.batch.id}`, null, { token })).body; assert.ok(seen.ops[0].locked); assert.equal((await s.call('POST', `/batches/${one.body.batch.id}/decide`, { approve: 'all' }, { token })).body.ops[0].status, 'failed');
});
