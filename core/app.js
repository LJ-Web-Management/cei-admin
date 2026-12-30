// The whole admin panel API. server/index.js calls it over HTTP; the demo calls it inside the browser.
import { fail, HttpError, newId, randomToken, sha256, hmac, sameText, oneLine, text, cleanEmail, isEmail, num, int, safeUrl, splitName, fullName, dayKey, addDays, esc, tagList } from './util.js';
import { SECTIONS, ROLES, can, need, canGrant, sectionsOf, passwordStrength, botSections } from './permissions.js';
import { renderEmail, contactVars, messageToHtml, wrapEmail } from './render.js';
import { mailing, LISTS } from './mailing.js';
import { resources } from './resources.js';
import { batches, cleanLinks, BATCH_RESOURCES } from './batches.js';
import { aiWriter } from './ai.js';
import { apiGuide } from './guide.js';
import { DISCOUNT_LINE, SETTINGS, STRIPE_PUBLIC_KEY, TEMPLATES, HEROES, POPUPS, NOTIFICATIONS, DEFAULT_RECIPIENT, PROVIDERS, SLOTS, LINKHUB_SITES, LINKHUB_REPO, NETWORKS } from './defaults.js';
import { readLinks, readCitations } from './search.js';
import { popupActive } from '../web/site/schedule.js';

// Which section each setting belongs to. Anything else is for admins only.
const SETTING_SECTION = { postalAddress: 'emails', footerText: 'emails', brandName: 'emails', adminUrl: 'emails', trackOpens: 'emails', trackClicks: 'emails', heroTimeZone: 'hero', heroHeadline: 'hero', heroSubhead: 'hero', autoCourse: 'courses' };
const SESSION_DAYS = 14;

export async function createApp(adapters) {
  const ctx = { now: () => new Date(), random: Math.random, demo: false, defer: (fn) => { Promise.resolve().then(fn).catch((e) => console.error(e)); }, ...adapters };
  const { store } = ctx;
  ctx.settings = async () => { const s = { ...SETTINGS, ...(await store.get('settings', 'main') || {}) }; return { ...s, autoCourse: { ...SETTINGS.autoCourse, ...s.autoCourse }, adminUrl: (s.adminUrl || ctx.adminUrl || '').replace(/\/+$/, '') }; };

  // ---- First start --------------------------------------------------------------------------
  if (!(await store.get('settings', 'main'))) await store.insert('settings', { ...SETTINGS, adminUrl: ctx.adminUrl || '' });
  if (!(await store.count('users'))) await store.insert('users', { username: 'admin', first: 'Site', last: 'Admin', email: DEFAULT_RECIPIENT, role: 'admin', sections: [], canGrant: false, pass: await ctx.hash(ctx.adminPassword || 'admin'), weakPassword: passwordStrength(ctx.adminPassword || 'admin').weak, defaultPassword: (ctx.adminPassword || 'admin') === 'admin' });
  if (!(await store.count('templates'))) for (const t of TEMPLATES) await store.insert('templates', { ...t, html: '', enabled: true });
  if (!(await store.get('settings', 'seeded'))) { await store.insert('settings', { id: 'seeded' }); for (const h of HEROES) await store.insert('heroes', h); for (const p of POPUPS) await store.insert('popups', p); }
  let secret = await store.get('settings', 'secret'); if (!secret) secret = await store.insert('settings', { id: 'secret', value: randomToken(32) }); ctx.secret = secret.value;
  // Work that was under way when the server stopped: never sent twice, never left hanging.
  for (const s of await store.all('sends', { status: 'sending' })) await store.update('sends', s.id, { status: 'failed', error: 'The server restarted while this was being sent, so it may or may not have arrived.' });
  for (const s of await store.all('outbox', { status: 'sending' })) await store.update('outbox', s.id, { status: 'failed', error: 'The server restarted while this was being sent.' });
  for (const c of await store.all('campaigns', { status: 'preparing' })) { for (const s of await store.all('sends', { campaignId: c.id })) await store.remove('sends', s.id); await store.update('campaigns', c.id, { status: 'draft' }); }
  for (const j of await store.all('jobs', { status: 'running' })) await store.update('jobs', j.id, { status: 'queued', stage: 'Waiting to start again after a restart' });

  const mail = mailing(ctx), res = resources(ctx, mail), write = aiWriter(ctx, mail);

  // ---- Linkhub --------------------------------------------------------------------------------
  async function githubKey() { const k = (await store.all('keys', { provider: 'github' })).filter((x) => x.status !== 'off').sort((a, b) => a.priority - b.priority)[0]; if (!k) fail(422, 'Add a GitHub token in API keys first. It needs “Contents: Read and write” on linkhub-data.'); return ctx.vault.open(k.secret); }
  const siteFile = (f) => LINKHUB_SITES.find((s) => s.file === f)?.file || fail(404, 'No such Linkhub page.');
  const linkhub = {
    async read(file) { return ctx.github.read({ token: await githubKey(), repo: LINKHUB_REPO, path: siteFile(file) }); },
    async write(file, data, sha, note, actor) { try { return await ctx.github.write({ token: await githubKey(), repo: LINKHUB_REPO, path: siteFile(file), data: cleanLinks(data), sha, message: `${oneLine(note, 200) || 'Update links'}\n\nEdited by ${actor.username} in the CEI admin panel.` }); } catch (e) { if (e.conflict) fail(409, e.message, { conflict: true }); throw e; } }
  };

  async function saveSettings(patch, actor) {
    const cur = await ctx.settings(), out = {};
    for (const [k, v] of Object.entries(patch || {})) {
      if (!(k in SETTINGS) || k === 'id') continue;
      if (SETTING_SECTION[k]) need(actor, SETTING_SECTION[k]); else if (actor.role !== 'admin') fail(403, 'Only an admin can change this setting.');
      if (k === 'autoCourse') out[k] = { ...cur.autoCourse, on: !!(v.on ?? cur.autoCourse.on), verifiedOnly: !!(v.verifiedOnly ?? cur.autoCourse.verifiedOnly), once: !!(v.once ?? cur.autoCourse.once), dailyCap: int(v.dailyCap ?? cur.autoCourse.dailyCap, 1, 100, 5) };
      else if (k === 'origins') out[k] = (Array.isArray(v) ? v : []).map((o) => { try { return new URL(o).origin; } catch { return ''; } }).filter(Boolean);
      else if (k === 'adminUrl' || k === 'siteUrl') out[k] = v ? safeUrl(v).replace(/\/+$/, '') || fail(422, 'Enter a full address starting with https://.') : '';
      else if (k === 'timeZone' || k === 'heroTimeZone') { if (v !== 'visitor') try { new Intl.DateTimeFormat('en-US', { timeZone: v }); } catch { fail(422, 'Unknown time zone.'); } out[k] = v; }
      else if (typeof SETTINGS[k] === 'boolean') out[k] = !!v; else out[k] = oneLine(v, 400);
    }
    await store.update('settings', 'main', out); return ctx.settings();
  }
  const changes = batches(ctx, res, mail, linkhub, saveSettings);

  // ---- Rate limits, sign-in ---------------------------------------------------------------------
  const hits = new Map();
  function limit(key, max, minutes) {
    const t = +ctx.now(), list = (hits.get(key) || []).filter((x) => x > t - minutes * 6e4);
    if (list.length >= max) fail(429, 'Too many tries. Wait a few minutes and try again.');
    list.push(t); hits.set(key, list); if (hits.size > 20000) for (const [k, v] of hits) if (v.at(-1) < t - 36e5) hits.delete(k);
  }
  const strip = (v, max) => { v = oneLine(v, max); return /https?:|www\.|\/\/|[<>]/i.test(v) ? '' : v; }; // names from public forms end up in emails we send, so no links in them
  async function userFor(req) {
    if (req.bearer) { const u = await store.one('users', { tokenHash: await sha256(req.bearer) }); return u && u.role === 'bot' && !u.disabled ? { ...u, viaToken: true } : null; }
    if (!req.token) return null;
    const s = await store.get('sessions', await sha256(req.token)); if (!s || s.expires < +ctx.now()) return null;
    const u = await store.get('users', s.userId); return u && !u.disabled ? { ...u, sessionId: s.id } : null;
  }
  const me = (u) => ({ id: u.id, username: u.username, first: u.first, last: u.last, email: u.email, role: u.role, sections: sectionsOf(u), canGrant: canGrant(u), needsApproval: !!u.needsApproval, defaultPassword: !!u.defaultPassword, weakPassword: !!u.weakPassword });

  // ---- Sales from the website ---------------------------------------------------------------------
  async function recordSale(b, { source, verified = null }) {
    const items = (Array.isArray(b.items) && b.items.length ? b.items : [b]).slice(0, 50), n = splitName(b.name), st = await ctx.settings();
    const person = { email: cleanEmail(b.email), first: strip(b.first || n.first, 80), last: strip(b.last || n.last, 80), phone: strip(b.phone, 40), company: strip(b.company, 160), address: strip(b.address, 200), city: strip(b.city, 80), state: strip(b.state, 40), zip: strip(b.zip, 20) };
    if (!isEmail(person.email)) fail(422, 'A valid email is required.');
    const pay = /^pi_[A-Za-z0-9]{6,80}$/.test(b.paymentIntent || '') ? b.paymentIntent : '', made = [];
    const code = pay && /^pi_[A-Za-z0-9]+_secret_[A-Za-z0-9]{6,120}$/.test(b.payCode || '') && b.payCode.startsWith(`${pay}_secret_`) ? await ctx.vault.seal(b.payCode) : '';
    for (const it of items) {
      const slug = oneLine(it.slug, 120).replace(/[^\w-]/g, ''), ref = pay || oneLine(b.orderRef, 60), dedupe = ref ? `${ref}:${slug || oneLine(it.course || it.name, 120)}` : '';
      if (dedupe && await store.one('sales', { dedupe })) continue; // the site retries when a request fails
      const row = await res.create('sales', { date: source === 'website' ? undefined : it.date || b.date, course: it.course || it.name, slug, courseId: it.courseId || it.id, price: it.price, seats: it.seats, total: it.total, ...person, orderRef: b.orderRef }, { username: source }, { set: { source, verified, paymentIntent: pay, payCode: code, dedupe, coupon: oneLine(b.coupon, 60) }, person });
      made.push(row);
    }
    if (made.length) {
      const total = made.reduce((s, r) => s + r.total, 0);
      await mail.notify('new_sale', { subject: `New sale: ${made.map((r) => r.course).join(', ').slice(0, 120)} ($${total.toFixed(2)})`, message: `**${fullName(person) || person.email}** bought:\n\n${made.map((r) => `- ${r.course}: ${r.seats} ${r.seats === 1 ? 'seat' : 'seats'} at $${r.price.toFixed(2)}, $${r.total.toFixed(2)}`).join('\n')}\n\nEmail: ${person.email}${person.phone ? `\nPhone: ${person.phone}` : ''}${person.company ? `\nCompany: ${person.company}` : ''}`, link: '#/sales' });
      if (pay && verified === null) ctx.defer(() => verifySales()); else for (const r of made) await autoCourse(r, st);
    }
    return made;
  }
  // The browser reports the sale, and anyone can send a web request, so the payment is looked up at Stripe:
  // with the order's one-time code and the public key, or with a restricted key if one is saved and there is no code.
  let verifying = false;
  async function verifySales() {
    if (verifying) return; verifying = true;
    try {
      const k = (await store.all('keys', { provider: 'stripe' })).find((x) => x.status !== 'off'), open = (await store.all('sales', { verified: null, source: 'website' })).filter((s) => s.paymentIntent && (s.checks || 0) < 6 && (!s.nextCheck || s.nextCheck <= +ctx.now()));
      if (!open.length) return; const st = await ctx.settings();
      for (const pi of new Set(open.map((s) => s.paymentIntent))) {
        const group = open.filter((s) => s.paymentIntent === pi), all = await store.all('sales', { paymentIntent: pi }), sealed = group.find((s) => s.payCode)?.payCode;
        if (!ctx.payments || (!sealed && !k)) { for (const s of group.filter((x) => !x.auto)) { await store.update('sales', s.id, { auto: true }); await autoCourse(s, st); } continue; }
        try {
          const p = sealed ? await ctx.payments.find(STRIPE_PUBLIC_KEY, pi, await ctx.vault.open(sealed)) : await ctx.payments.find(await ctx.vault.open(k.secret), pi), sum = all.reduce((n, s) => n + s.total, 0), ok = p.status === 'succeeded' && p.amount >= Math.round(sum * 100) - 2 * all.length;
          for (const s of group) if (ok || p.status !== 'processing') { const r = await store.update('sales', s.id, { verified: ok, payCode: '', checkNote: ok ? '' : `Stripe says ${p.status}, $${(p.amount / 100).toFixed(2)}` }); if (ok) await autoCourse(r, st); }
          if (!sealed && k.status === 'failing') await store.update('keys', k.id, { status: 'ok', lastError: '' });
        } catch (e) {
          for (const s of group) await store.update('sales', s.id, e.kind === 'missing' ? { verified: false, payCode: '', checkNote: 'Stripe has no such payment' } : { checks: (s.checks || 0) + 1, nextCheck: +ctx.now() + 10 * 6e4 });
          if (!sealed && e.kind === 'auth') await store.update('keys', k.id, { status: 'failing', lastError: oneLine(e.message, 300) });
        }
      }
    } finally { verifying = false; }
  }
  async function autoCourse(sale, st) {
    const a = st.autoCourse; if (!a.on || (a.verifiedOnly && sale.verified !== true)) return;
    const slug = sale.slug || oneLine(sale.course, 120).toLowerCase().replace(/[^a-z0-9]+/g, '-');
    if (a.once && await store.count('jobs', { slug, status: { in: ['queued', 'running', 'done'] } })) return;
    if (await store.count('jobs', { auto: true, created: { gte: addDays(ctx.now().toISOString(), -1) } }) >= a.dailyCap) return store.update('sales', sale.id, { courseNote: 'Not generated: the daily limit was reached.' });
    await res.create('courses', { name: sale.course, slug, link: sale.slug ? `${st.siteUrl}/training/${sale.slug}/` : '' }, { username: 'sale' }, { set: { auto: true, saleId: sale.id } });
    ctx.defer(() => runCourses());
  }

  // ---- Course generation, one at a time ---------------------------------------------------------------
  let running = null;
  async function runCourses() {
    if (running || !ctx.courses) return;
    const job = (await store.find('jobs', { where: { status: 'queued' }, sort: 'created', limit: 1 })).rows[0]; if (!job) return;
    const stop = new AbortController(); running = { id: job.id, stop };
    try {
      await store.update('jobs', job.id, { status: 'running', stage: 'Starting', startedAt: ctx.now().toISOString(), error: '' });
      const files = await ctx.courses.generate(job, { signal: stop.signal, progress: (stage, percent) => store.update('jobs', job.id, { stage: oneLine(stage, 200), percent }) });
      await store.update('jobs', job.id, { status: 'done', stage: 'Finished', percent: 100, files, doneAt: ctx.now().toISOString() });
      const small = files.filter((f) => f.size <= 15 * 1048576), big = files.filter((f) => f.size > 15 * 1048576), links = await Promise.all(big.map((f) => downloadLink(job.id, f.name)));
      await mail.notify('course_ready', { subject: `Course ready: ${job.name}`, message: `**${job.name}** is generated${job.auto ? ' because it was sold' : ''}.\n\n${files.map((f) => `- ${f.kind}: ${f.name} (${(f.size / 1048576).toFixed(1)} MB)`).join('\n')}${big.length ? `\n\nToo big to attach. These links work for 14 days:\n\n${big.map((f, i) => `[button: Download ${f.kind}](${links[i]})`).join('\n\n')}` : ''}\n\nCheck the course before learners take it.`, link: '#/courses', attachments: small.map((f) => ({ job: job.id, name: f.name, type: f.type })) });
    } catch (e) {
      const stopped = stop.signal.aborted;
      await store.update('jobs', job.id, { status: stopped ? 'stopped' : 'failed', stage: stopped ? 'Stopped' : 'Failed', error: stopped ? '' : oneLine(e.message, 600) });
      if (!stopped) await mail.notify('course_failed', { subject: `Course failed: ${job.name}`, message: `**${job.name}** could not be generated.\n\n> ${oneLine(e.message, 600)}\n\nFix the problem, then choose **Try again** in Course builder.`, link: '#/courses' });
    } finally { running = null; ctx.defer(() => runCourses()); }
  }
  async function downloadLink(jobId, name) { const exp = +ctx.now() + 14 * 864e5; return `${(await ctx.settings()).adminUrl}/d/${jobId}/${encodeURIComponent(name)}?e=${exp}&s=${await hmac(ctx.secret, `${jobId}/${name}/${exp}`)}`; }

  // ---- Public pages and requests -----------------------------------------------------------------------
  const page = (title, body, status = 200) => ({ status, html: `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${esc(title)}</title><style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#faf8f3;color:#1d2433;font:17px/1.6 -apple-system,"Segoe UI",Roboto,sans-serif}main{max-width:460px;margin:24px;background:#fff;border:1px solid #e4ded2;border-radius:14px;padding:34px}h1{font:700 26px/1.25 Georgia,serif;color:#022350;margin:0 0 12px}input{width:100%;box-sizing:border-box;font:inherit;padding:11px 13px;border:1px solid #8a93a6;border-radius:8px;margin:6px 0 14px}button{font:inherit;font-weight:700;background:#cc9628;color:#022350;border:0;border-radius:8px;padding:12px 22px;cursor:pointer}</style></head><body><main>${body}</main></body></html>` });
  const para = (s) => esc(s).replace(/\n/g, '<br>');
  async function unsubPage(req, token, link) {
    const who = token ? await mail.byToken(token) : null, heading = link?.heading || 'Unsubscribe', action = `${link ? `l/${link.slug}` : `u/${token}`}`;
    if (req.method === 'POST') {
      limit(`unsub:${req.ip}`, 30, 10);
      const email = who?.email || cleanEmail(req.body?.email); if (!isEmail(email)) return page(heading, `<h1>${esc(heading)}</h1><p>Enter the email address the newsletter goes to.</p>`, 422);
      if (who?.send) await store.update('sends', who.send.id, { unsubscribed: true });
      await mail.unsubscribe(email, { how: link ? `link:${link.slug}` : 'email link', list: who?.list, tag: link?.tag || undefined });
      if (link?.redirect) return { status: 302, redirect: link.redirect };
      return page('Done', `<h1>Done</h1><p>${link?.done ? para(link.done) : link?.tag ? 'You won’t get these emails any more.' : 'You’re unsubscribed. You won’t get any more of these emails.'}</p>`);
    }
    if (!link && !who) return page('Link expired', '<h1>This link no longer works</h1><p>Reply “unsubscribe” to the email and we’ll take you off the list.</p>', 404);
    // Mail scanners open every link, so opening the page changes nothing. The button does.
    return page(heading, `<h1>${esc(heading)}</h1><p>${link?.message ? para(link.message) : 'Stop getting these emails from Career Education Institute?'}</p><form method="post" action="/${esc(action)}${link && who ? `?t=${esc(token)}` : ''}">${who ? `<p><strong>${esc(who.email)}</strong></p>` : '<label>Email address<input type="email" name="email" required autocomplete="email"></label>'}<button>Unsubscribe</button></form>`);
  }
  const publicImage = (v, base) => (v?.startsWith('/uploads/') ? base + v : v || '');
  const pub = {
    'GET /site': async () => {
      const st = await ctx.settings(), soon = new Date(+ctx.now() + 6e5);
      const popups = (await store.all('popups', { enabled: true }, { sort: 'order' })).filter((p) => popupActive(p, ctx.now()) || popupActive(p, soon));
      return { popups: popups.map(({ by, updated, created, name, discountCode, discountOffer, ...p }) => ({ ...p, message: undefined, html: messageToHtml(p.message).replace(/color:#0b56b8/g, 'color:inherit'), image: publicImage(p.image, st.adminUrl) })), hero: { timeZone: st.heroTimeZone, headline: st.heroHeadline, subhead: st.heroSubhead, list: (await store.all('heroes', { enabled: true }, { sort: 'order' })).map(({ by, updated, created, order, name, ...h }) => ({ ...h, image: publicImage(h.image, st.adminUrl) })) } };
    },
    'POST /subscribe': async (req) => {
      const b = req.body || {}; limit(`form:${req.ip}`, 10, 10); if (b.website) return { ok: true };
      const email = cleanEmail(b.email); if (!isEmail(email)) fail(422, 'Enter a valid email address.');
      const n = b.first ? { first: b.first, last: b.last } : splitName(b.name), p = { first: strip(n.first, 80), last: strip(n.last, 80) };
      const popup = b.popup ? await store.get('popups', String(b.popup)) : null, tags = popup?.signupTags || [];
      // The code is only told to people who sign up, and only while the popup is on. The answer is the same for people already on the list, so it gives nothing away about them.
      const gift = popup?.enabled && popup.signup && popup.discountCode && popupActive(popup, ctx.now()) ? { code: popup.discountCode, offer: popup.discountOffer || '' } : {};
      const sup = await store.get('suppressions', email);
      if (sup && !['bounced', 'complained'].includes(sup.reason)) await store.update('suppressions', email, { scope: 'cold' }); // signing up again is a fresh yes to the newsletter only
      const old = await store.one('contacts', { list: 'newsletter', email });
      if (old?.status === 'active') { if (tags.length) await store.update('contacts', old.id, { tags: tagList([...(old.tags || []), ...tags]) }); return { ok: true, ...gift }; }
      limit(`mail:${email}`, 3, 60);
      const c = old ? await store.update('contacts', old.id, { ...(p.first ? p : {}), status: 'active', tags: tagList([...(old.tags || []), ...tags]), resubscribedAt: ctx.now().toISOString() }) : await res.create('contacts', { list: 'newsletter', email, ...p, tags }, { username: 'website' }, { set: { source: b.popup ? 'popup' : 'website' } });
      await mail.automated('newsletter-subscribe', email, contactVars(c, { unsubscribe_url: await mail.unsubUrl(c.token), discount_code: gift.code, discount_offer: gift.offer }), gift.code ? { ensure: ['discount_code', DISCOUNT_LINE] } : {});
      await mail.notify('new_subscriber', { subject: `New subscriber: ${email}`, message: `**${email}** signed up for the newsletter.`, link: '#/newsletter' });
      return { ok: true, ...gift };
    },
    'POST /unsubscribe': async (req) => { limit(`form:${req.ip}`, 10, 10); if (req.body?.website) return { ok: true }; const email = cleanEmail(req.body?.email); if (!isEmail(email)) fail(422, 'Enter a valid email address.'); await mail.unsubscribe(email); return { ok: true }; },
    'POST /contact': async (req) => {
      const b = req.body || {}; limit(`form:${req.ip}`, 10, 10); if (b.website) return { ok: true };
      const email = cleanEmail(b.email), message = text(b.message, 10000).trim(); if (!isEmail(email)) fail(422, 'Enter a valid email address.'); if (!message) fail(422, 'Write a message.');
      const n = b.first ? { first: b.first, last: b.last } : splitName(b.name);
      const row = await store.insert('messages', { email, first: strip(n.first, 80), last: strip(n.last, 80), phone: strip(b.phone, 40), company: strip(b.company, 160), subject: strip(b.subject, 200), message, page: oneLine(b.page, 300), status: 'new', replies: [] });
      try { limit(`mail:${email}`, 3, 60); await mail.automated('contact-received', email, contactVars(row, { subject: row.subject })); } catch (e) { if (e.status !== 429) throw e; }
      await mail.notify('new_contact', { subject: `New message from ${fullName(row) || email}`, message: `**${fullName(row) || email}** (${email}) wrote:\n\n${message.slice(0, 3000).split('\n').map((l) => '> ' + l).join('\n')}`, link: `#/contact/${row.id}` });
      return { ok: true };
    },
    'POST /sale': async (req) => { limit(`sale:${req.ip}`, 20, 10); const st = await ctx.settings(); if (req.origin && !st.origins.includes(req.origin) && !ctx.demo) fail(403, 'Unknown website.'); await recordSale(req.body || {}, { source: 'website' }); return { ok: true }; }
  };

  // ---- Panel routes --------------------------------------------------------------------------------------
  // bot: true marks what a bot may call. Everything else is for people.
  const routes = [];
  const on = (spec, fn, opt = {}) => { const [method, path] = spec.split(' '); const keys = []; routes.push({ method, re: new RegExp('^' + path.replace(/:(\w+)/g, (_, k) => { keys.push(k); return '([^/]+)'; }) + '$'), keys, fn, ...opt }); };

  on('GET /me', async (q) => ({ user: me(q.user), sections: SECTIONS, roles: ROLES, demo: ctx.demo, badges: { contact: can(q.user, 'contact') ? await store.count('messages', { status: 'new' }) : 0, changes: can(q.user, 'changes') ? await store.count('changes', { status: { in: ['pending', 'partly'] } }) : 0, newsletter: can(q.user, 'newsletter') ? await store.count('inbox', { list: 'newsletter', status: 'new', auto: false }) : 0, cold: can(q.user, 'cold') ? await store.count('inbox', { list: 'cold', status: 'new', auto: false }) : 0 } }), { bot: true });
  on('GET /options', async () => ({ providers: PROVIDERS, slots: SLOTS, notifications: NOTIFICATIONS, linkhub: LINKHUB_SITES, networks: NETWORKS, lists: LISTS, botSections: botSections() }), { bot: true });
  on('POST /logout', async (q) => { if (q.user.sessionId) await store.remove('sessions', q.user.sessionId); return { ok: true, session: '' }; }, { bot: true });
  on('PATCH /me', async (q) => {
    if (q.user.role === 'bot') fail(403, 'Ask an admin to change this account.');
    const u = await store.get('users', q.user.id), b = q.body || {}, out = {};
    if (b.first !== undefined) out.first = oneLine(b.first, 80) || fail(422, 'First name is required.'); if (b.last !== undefined) out.last = oneLine(b.last, 80) || fail(422, 'Last name is required.');
    if (b.email !== undefined) out.email = isEmail(cleanEmail(b.email)) ? cleanEmail(b.email) : fail(422, 'Enter a valid email address.');
    if (b.password) {
      limit(`pw:${u.id}`, 10, 15); if (!(await ctx.verify(b.current || '', u.pass))) fail(422, 'Your current password is not right.');
      const s = passwordStrength(b.password, [u.username, u.first, u.last, u.email]); if (s.weak && !b.allowWeak) fail(422, 'This password is weak. Tick “Use this weak password anyway” to keep it.', { weak: true });
      Object.assign(out, { pass: await ctx.hash(b.password), weakPassword: s.weak, defaultPassword: undefined });
      for (const x of await store.all('sessions', { userId: u.id })) if (x.id !== q.user.sessionId) await store.remove('sessions', x.id);
    }
    return { user: me(await store.update('users', u.id, out)) };
  });

  // Lists and records
  const listQuery = (q, name) => {
    const d = res.def(name), section = d.list ? (q.query.list === 'cold' ? 'cold' : 'newsletter') : d.section; need(q.user, section);
    const where = d.list ? { list: section } : {}; if (q.query.status) where.status = q.query.status; if (q.query.tag) where.tags = { has: String(q.query.tag).toLowerCase() };
    return { d, where, find: { where, search: q.query.q ? { q: oneLine(q.query.q, 100), fields: d.search } : undefined, sort: d.sort, desc: !d.asc, limit: int(q.query.limit, 1, q.user.role === 'bot' ? 500 : 50000, 50), offset: int(q.query.offset, 0, 1e9, 0) } };
  };
  const guard = async (q, name, id) => { const d = res.def(name); if (d.noBots && q.user.role === 'bot') fail(403, 'Bots can’t open this.'); const old = id ? await store.get(res.coll(name), id) || fail(404, `That ${d.label} no longer exists.`) : null; need(q.user, res.sectionFor(name, q.body, old)); return old; };
  // A bot's change waits for approval unless its account may write directly. Generating a course always waits: it costs money.
  const waits = (q, name) => q.user.role === 'bot' && (q.user.needsApproval !== false || name === 'courses');
  const push = async (q, op) => { limit(`batch:${q.user.id}`, 60, 60); return { status: 202, body: { pending: true, message: 'Sent for approval.', batch: await changes.submit({ title: oneLine(q.query.title, 160), operations: [op] }, q.user) } }; };
  on('GET /r/:name', async (q, { name }) => {
    if (res.def(name).noBots && q.user.role === 'bot') fail(403, 'Bots can’t open this.');
    const { find } = listQuery(q, name), r = await store.find(res.coll(name), find), rows = r.rows.map((x) => res.view(name, x));
    if (name === 'senders') for (const s of rows) Object.assign(s, { today: await mail.senderState(s) });
    if (name === 'campaigns') for (const c of rows) c.stats = await mail.stats(c.id);
    if (name === 'courses') for (const j of rows) j.active = running?.id === j.id;
    return { total: r.total, rows };
  }, { bot: true });
  on('GET /r/:name/:id', async (q, { name, id }) => res.view(name, await guard(q, name, id)), { bot: true });
  on('POST /r/:name', async (q, { name }) => { await guard(q, name); if (waits(q, name)) return push(q, { op: 'create', resource: name, data: q.body }); const r = await res.create(name, q.body, q.user); if (name === 'courses') ctx.defer(() => runCourses()); return res.view(name, r); }, { bot: true });
  on('PATCH /r/:name/:id', async (q, { name, id }) => { const old = await guard(q, name, id); if (waits(q, name)) return push(q, { op: 'update', resource: name, id, data: q.body }); if (res.def(name).list) q.body.list = old.list; return res.view(name, await res.update(name, id, q.body, q.user)); }, { bot: true });
  on('DELETE /r/:name/:id', async (q, { name, id }) => { await guard(q, name, id); if (q.user.role === 'bot') return push(q, { op: 'delete', resource: name, id }); await res.remove(name, id, q.user); return { ok: true }; }, { bot: true });
  on('POST /r/:name/import', async (q, { name }) => { const b = q.body || {}, common = { ...(res.def(name).list ? { list: b.list } : {}), ...(b.tags ? { tags: b.tags } : {}) }; q.body = common; await guard(q, name); if (waits(q, name)) return push(q, { op: 'import', resource: name, data: { rows: b.rows, common, ...common } }); return res.importRows(name, b.rows, common, q.user); }, { bot: true });

  // Sales
  on('GET /sales/summary', async (q) => {
    need(q.user, 'sales'); const days = int(q.query.days, 1, 730, 30), tz = (await ctx.settings()).timeZone, now = ctx.now().toISOString(), from = addDays(now, -days + 1), start = dayKey(from, tz);
    const rows = (await store.all('sales', { date: { gte: addDays(now, -days * 2) } })), cur = rows.filter((r) => dayKey(r.date, tz) >= start), before = rows.filter((r) => dayKey(r.date, tz) < start && r.date >= addDays(from, -days));
    const sum = (l) => ({ revenue: Math.round(l.reduce((n, r) => n + r.total, 0) * 100) / 100, orders: new Set(l.map((r) => r.orderRef || r.id)).size, seats: l.reduce((n, r) => n + r.seats, 0), customers: new Set(l.map((r) => r.email)).size });
    const by = Object.fromEntries(Array.from({ length: days }, (_, i) => [dayKey(addDays(from, i), tz), 0])), courses = {};
    for (const r of cur) { const k = dayKey(r.date, tz); if (k in by) by[k] += r.total; const c = (courses[r.course] ??= { course: r.course, seats: 0, revenue: 0 }); c.seats += r.seats; c.revenue += r.total; }
    return { days, now: sum(cur), before: sum(before), byDay: Object.entries(by).map(([day, total]) => ({ day, total: Math.round(total * 100) / 100 })), top: Object.values(courses).sort((a, b) => b.revenue - a.revenue).slice(0, 8), unverified: cur.filter((r) => r.verified === false).length };
  }, { bot: true });
  // For the LMS or another server: a sale with proof of who sends it.
  on('POST /sales/record', async (q) => { need(q.user, 'sales'); if (q.user.role === 'bot' && q.user.needsApproval !== false) fail(403, 'This bot’s changes need approval, so it can’t record sales directly. Use a bot with “Changes need approval” off for the LMS.'); return { added: (await recordSale(q.body || {}, { source: q.user.role === 'bot' ? 'api' : 'manual', verified: true })).length }; }, { bot: true });

  on('POST /heroes/order', async (q) => { need(q.user, 'hero'); const ids = q.body?.ids || []; for (let i = 0; i < ids.length; i++) await store.update('heroes', String(ids[i]), { order: i + 1 }); return { ok: true }; });
  on('POST /files', async (q) => {
    if (!['popups', 'hero', 'newsletter', 'cold', 'templates'].some((s) => can(q.user, s))) fail(403, 'You can’t upload images.');
    const m = /^data:(image\/(?:png|jpeg|webp|gif));base64,([A-Za-z0-9+/=]+)$/.exec(q.body?.data || '') || fail(422, 'Upload a PNG, JPEG, WebP or GIF image.');
    if (m[2].length > 11e6) fail(413, 'Images can be up to 8 MB.'); return { url: await ctx.files.saveImage(m[1], m[2]) };
  });

  // Newsletter and cold email
  const listOf = (q, l) => { if (!LISTS[l]) fail(404, 'No such list.'); need(q.user, l); return l; };
  const campaign = async (q, id) => { const c = await store.get('campaigns', id) || fail(404, 'Campaign not found.'); need(q.user, c.list); return c; };
  on('GET /lists/:list/summary', async (q, { list }) => {
    listOf(q, list); const n = (w) => store.count('contacts', { list, ...w }), tags = {}; for (const c of await store.all('contacts', { list })) for (const t of c.tags || []) tags[t] = (tags[t] || 0) + 1;
    const s = (w) => store.count('sends', { list, ...w });
    return { active: await n({ status: 'active' }), unsubscribed: await n({ status: 'unsubscribed' }), bounced: await n({ status: { in: ['bounced', 'complained'] } }), customers: await n({ customer: true }), sent: await s({ status: 'sent' }), replied: await s({ replied: true }), converted: await s({ converted: true }), queued: await s({ status: 'queued' }), tags: Object.entries(tags).sort((a, b) => b[1] - a[1]).map(([tag, count]) => ({ tag, count })) };
  }, { bot: true });
  on('POST /contacts/:id/unsubscribe', async (q, { id }) => { const c = await store.get('contacts', id) || fail(404, 'Contact not found.'); need(q.user, c.list); await mail.unsubscribe(c.email, { how: 'admin', list: c.list, quiet: true }); return { ok: true }; });
  on('POST /campaigns/check', async (q) => { const list = listOf(q, q.body?.list), c = await res.R.campaigns.clean({ name: 'x', ...q.body, list }, null), p = await mail.preflight(c), counts = {}; for (const x of p.people) { const k = p.contents.length ? mail.chooseContent(p.contents, x, c.pick)?.id : ''; counts[k] = (counts[k] || 0) + 1; } return { people: p.people.length, perDay: p.perDay, days: p.perDay ? Math.ceil(p.people.length / p.perDay) : null, problems: p.problems, split: counts }; });
  on('POST /campaigns/:id/launch', async (q, { id }) => { await campaign(q, id); const c = await mail.launch(id, q.body?.at); ctx.defer(() => tick()); return c; });
  on('POST /campaigns/:id/:what', async (q, { id, what }) => {
    const c = await campaign(q, id);
    if (what === 'pause' && c.status === 'sending') return store.update('campaigns', id, { status: 'paused' });
    if (what === 'resume' && c.status === 'paused') { const r = await store.update('campaigns', id, { status: 'sending' }); ctx.defer(() => tick()); return r; }
    if (what === 'unschedule' && c.status === 'scheduled') return store.update('campaigns', id, { status: 'draft', scheduledAt: null });
    if (what === 'stop' && ['sending', 'paused'].includes(c.status)) { for (const s of await store.all('sends', { campaignId: id, status: 'queued' })) await store.update('sends', s.id, { status: 'skipped', error: 'Campaign stopped' }); return store.update('campaigns', id, { status: 'stopped', doneAt: ctx.now().toISOString() }); }
    if (what === 'copy') { const { id: _, created, status, stats, startedAt, doneAt, total, scheduledAt, error, updated, ...rest } = c; return store.insert('campaigns', { ...rest, name: `${c.name} (copy)`, status: 'draft' }); }
    fail(409, 'That isn’t possible right now.');
  });
  on('GET /campaigns/:id/sends', async (q, { id }) => { await campaign(q, id); const w = { campaignId: id }; if (['opened', 'clicked', 'replied', 'bounced', 'converted', 'unsubscribed'].includes(q.query.show)) w[q.query.show] = true; else if (q.query.show) w.status = q.query.show; const r = await store.find('sends', { where: w, sort: 'due', desc: true, limit: int(q.query.limit, 1, 500, 100), offset: int(q.query.offset, 0, 1e9, 0) }); return { total: r.total, rows: r.rows.map(({ token, ...s }) => s) }; });
  on('GET /lists/:list/inbox', async (q, { list }) => { listOf(q, list); return store.find('inbox', { where: { list, ...(q.query.status ? { status: q.query.status } : {}) }, sort: 'at', desc: true, limit: 200 }); });
  on('POST /inbox/:id/reply', async (q, { id }) => {
    const m = await store.get('inbox', id) || fail(404, 'That reply no longer exists.'); need(q.user, m.list); const body = text(q.body?.message, 20000).trim() || fail(422, 'Write a reply.');
    const s = await store.get('senders', m.senderId); if (!s || s.active === false) fail(409, 'The address this came to is no longer active.'); const st = await ctx.settings();
    const r = renderEmail({ subject: 'Re: ' + m.subject.replace(/^(re:\s*)+/i, ''), message: body, style: 'plain' }, {}, { brand: await mail.brand(), footer: m.list === 'cold' ? [esc(st.brandName), esc(st.postalAddress)].join('<br>') : '' });
    try { await mail.sendVia(s, { ...r, to: m.from, inReplyTo: m.messageId, messageId: `<${randomToken(15)}@${s.email.split('@')[1]}>`, replyTo: s.replyTo }); } catch (e) { fail(502, `Not sent. ${e.message}`); }
    await mail.countSend(s); return store.update('inbox', id, { status: 'answered', reply: body, repliedBy: q.user.username, repliedAt: ctx.now().toISOString() });
  });
  on('PATCH /inbox/:id', async (q, { id }) => { const m = await store.get('inbox', id) || fail(404, 'That reply no longer exists.'); need(q.user, m.list); return store.update('inbox', id, { status: ['new', 'done', 'answered'].includes(q.body?.status) ? q.body.status : 'done' }); });

  // Email previews, tests, log
  const SAMPLE = { first_name: 'Jordan', last_name: 'Lee', full_name: 'Jordan Lee', name: 'Jordan', email: 'jordan@example.com', company: 'Example Co', phone: '555-0100', city: 'Austin', state: 'TX', tags: 'welding', subject: 'Course question', reply: 'Thanks for asking. The welder training takes about four hours, and you can start today.', original_message: 'How long is the welder training?', unsubscribe_url: 'https://example.com/unsubscribe', discount_code: 'WELCOME10', discount_offer: '10% off your first course' };
  on('POST /preview', async (q) => {
    const b = q.body || {}, st = await ctx.settings(), marketing = !!LISTS[b.list], vars = b.empty ? { email: 'someone@example.com', unsubscribe_url: SAMPLE.unsubscribe_url, reply: SAMPLE.reply } : SAMPLE;
    return renderEmail({ subject: b.subject, message: b.message, html: b.html, preheader: b.preheader, style: b.style }, vars, { brand: await mail.brand(), footer: marketing ? [st.footerText && esc(st.footerText), esc(st.brandName), esc(st.postalAddress), '<a href="#" style="color:#566074">Unsubscribe</a>'].filter(Boolean).join('<br>') : '' });
  }, { bot: true });
  on('POST /senders/:id/test', async (q, { id }) => {
    need(q.user, 'emails'); const s = await store.get('senders', id) || fail(404, 'Not found.'), to = cleanEmail(q.body?.to || q.user.email); if (!isEmail(to)) fail(422, 'Enter a valid email address.');
    const m = renderEmail({ subject: 'Test from the CEI admin panel', message: `This is a test from **${s.email}**. If you can read it, sending works.` }, {}, { brand: await mail.brand() });
    try { await mail.sendVia(s, { ...m, to }); } catch (e) { fail(502, `Not sent. ${e.message}`); } await mail.countSend(s); return { ok: true, to };
  });
  on('GET /outbox', async (q) => { need(q.user, 'emails'); const r = await store.find('outbox', { where: q.query.status ? { status: q.query.status } : {}, sort: 'created', desc: true, limit: int(q.query.limit, 1, 200, 50), offset: int(q.query.offset, 0, 1e9, 0) }); return r; });
  on('POST /outbox/:id/retry', async (q, { id }) => { need(q.user, 'emails'); await store.update('outbox', id, { status: 'queued', tries: 0, due: ctx.now().toISOString() }); ctx.defer(() => mail.flushOutbox()); return { ok: true }; });

  // Contact us
  on('GET /messages', async (q) => { need(q.user, 'contact'); return store.find('messages', { where: q.query.status ? { status: q.query.status } : {}, search: q.query.q ? { q: oneLine(q.query.q, 100), fields: ['email', 'first', 'last', 'message', 'subject', 'company'] } : undefined, sort: 'created', desc: true, limit: int(q.query.limit, 1, 500, 100), offset: int(q.query.offset, 0, 1e9, 0) }); }, { bot: true });
  on('GET /messages/:id', async (q, { id }) => { need(q.user, 'contact'); return await store.get('messages', id) || fail(404, 'That message no longer exists.'); }, { bot: true });
  on('POST /messages/:id/reply', async (q, { id }) => {
    need(q.user, 'contact'); const m = await store.get('messages', id) || fail(404, 'That message no longer exists.'), body = text(q.body?.message, 20000).trim() || fail(422, 'Write a reply.');
    const sent = await mail.automated('contact-reply', m.email, contactVars(m, { subject: m.subject || 'your message', reply: body, original_message: m.message.split('\n').map((l) => '> ' + l).join('\n') }));
    if (!sent) fail(409, 'The “Contact us: reply” template is turned off. Turn it on in Templates to send replies.');
    return store.update('messages', id, { status: 'replied', replies: [...(m.replies || []), { at: ctx.now().toISOString(), by: q.user.username, text: body, mailId: sent.id }] });
  });
  on('PATCH /messages/:id', async (q, { id }) => { need(q.user, 'contact'); return store.update('messages', id, { status: ['new', 'replied', 'closed'].includes(q.body?.status) ? q.body.status : 'closed' }); });
  on('DELETE /messages/:id', async (q, { id }) => { need(q.user, 'contact'); await store.remove('messages', id); return { ok: true }; });

  on('POST /ai/write', async (q) => { const k = q.body?.kind, s = { 'contact-reply': ['contact'], newsletter: ['newsletter'], cold: ['cold'], followup: ['newsletter', 'cold'], template: ['templates'] }[k] || fail(422, 'Unknown kind of text.'); if (!s.some((x) => can(q.user, x))) fail(403, 'You don’t have access to this section.'); limit(`ai:${q.user.id}`, 60, 60); return write(q.body); });
  on('GET /ai/status', async () => ({ ready: (await store.all('keys')).some((k) => PROVIDERS[k.provider].group === 'ai' && k.status !== 'off') }));

  // Settings, notifications, keys, users
  on('GET /settings', async (q) => { const s = await ctx.settings(), { id, ...rest } = s; return q.user.role === 'admin' ? rest : Object.fromEntries(Object.entries(rest).filter(([k]) => ['siteUrl', 'adminUrl', 'timeZone', 'brandName'].includes(k) || (SETTING_SECTION[k] && can(q.user, SETTING_SECTION[k])))); });
  on('PATCH /settings', async (q) => { await saveSettings(q.body, q.user); return { ok: true }; });
  on('GET /notifications', async (q) => { need(q.user, 'notifications'); const saved = Object.fromEntries((await store.all('notifications')).map((n) => [n.id, n])); return Object.entries(NOTIFICATIONS).map(([type, [name, about]]) => ({ type, name, about, on: saved[type]?.on !== false, recipients: saved[type]?.recipients?.length ? saved[type].recipients : [DEFAULT_RECIPIENT] })); });
  on('PUT /notifications/:type', async (q, { type }) => {
    need(q.user, 'notifications'); if (!NOTIFICATIONS[type]) fail(404, 'No such notification.'); const list = [...new Set((q.body?.recipients || []).map(cleanEmail).filter(Boolean))], bad = list.find((e) => !isEmail(e)); if (bad) fail(422, `“${bad}” is not an email address.`);
    const v = { on: q.body?.on !== false, recipients: list }; return (await store.get('notifications', type)) ? store.update('notifications', type, v) : store.insert('notifications', { id: type, ...v });
  });
  on('POST /notifications/:type/test', async (q, { type }) => { need(q.user, 'notifications'); if (!NOTIFICATIONS[type]) fail(404, 'No such notification.'); await mail.notify(type, { subject: `Test: ${NOTIFICATIONS[type][0]}`, message: 'This is a test of this alert.' }); return { ok: true }; });
  on('POST /users/:id/token', async (q, { id }) => { if (q.user.role !== 'admin') fail(403, 'Only an admin can make bot tokens.'); const u = await store.get('users', id); if (u?.role !== 'bot') fail(422, 'Only bots have tokens.'); const token = `cei_bot_${randomToken(30)}`; await store.update('users', id, { tokenHash: await sha256(token), tokenAt: ctx.now().toISOString() }); return { token }; });
  on('DELETE /users/:id/token', async (q, { id }) => { if (q.user.role !== 'admin') fail(403, 'Only an admin can remove bot tokens.'); await store.update('users', id, { tokenHash: undefined }); return { ok: true }; });
  on('GET /log', async (q) => { if (q.user.role !== 'admin') fail(403, 'Only an admin can see the activity log.'); return store.find('log', { sort: 'at', desc: true, limit: 200 }); });

  // Course builder
  on('POST /courses/:id/:what', async (q, { id, what }) => {
    need(q.user, 'courses'); const j = await store.get('jobs', id) || fail(404, 'That course no longer exists.');
    if (what === 'retry' && ['failed', 'stopped'].includes(j.status)) { await store.update('jobs', id, { status: 'queued', stage: 'Waiting', error: '', percent: 0 }); ctx.defer(() => runCourses()); return { ok: true }; }
    if (what === 'stop') { if (running?.id === id) running.stop.abort(); else if (j.status === 'queued') await store.update('jobs', id, { status: 'stopped', stage: 'Stopped' }); return { ok: true }; }
    if (what === 'email' && j.status === 'done') { await mail.notify('course_ready', { subject: `Course ready: ${j.name}`, message: `Files for **${j.name}**:\n\n${(await Promise.all(j.files.map(async (f) => `[button: Download ${f.kind}](${await downloadLink(id, f.name)})`))).join('\n\n')}`, link: '#/courses' }); return { ok: true }; }
    fail(409, 'That isn’t possible right now.');
  });
  on('GET /courses/:id/link/:name', async (q, { id, name }) => { need(q.user, 'courses'); return { url: await downloadLink(id, decodeURIComponent(name)) }; });

  // Linkhub
  on('GET /linkhub/:file', async (q, { file }) => { need(q.user, 'linkhub'); return linkhub.read(file); }, { bot: true });
  on('PUT /linkhub/:file', async (q, { file }) => { need(q.user, 'linkhub'); if (q.user.role === 'bot') return push(q, { op: 'update', resource: 'linkhub', id: file, data: q.body?.data, note: q.body?.note }); return linkhub.write(file, q.body?.data, q.body?.sha, q.body?.note, q.user); }, { bot: true });

  // AI changes
  on('GET /guide', async (q) => apiGuide({ user: q.user, sections: sectionsOf(q.user), base: (await ctx.settings()).adminUrl }), { bot: true });
  on('POST /batches', async (q) => { if (q.user.role !== 'bot' && !can(q.user, 'changes')) need(q.user, 'changes'); limit(`batch:${q.user.id}`, 60, 60); return { status: 202, body: await changes.submit(q.body, q.user) }; }, { bot: true });
  on('GET /batches', async (q) => { const own = q.user.role === 'bot'; if (!own) need(q.user, 'changes'); const open = q.query.status === 'open', r = await store.find('changes', { where: { ...(own ? { by: q.user.username } : {}), ...(open ? { status: { in: ['pending', 'partly'] } } : {}) }, sort: 'created', desc: true, limit: int(q.query.limit, 1, 200, 50) }); return { total: r.total, rows: r.rows.map(changes.summary).map((s, i) => ({ ...s, by: r.rows[i].by, reviewedBy: r.rows[i].reviewedBy })) }; }, { bot: true });
  on('GET /batches/:id', async (q, { id }) => { const b = await store.get('changes', id) || fail(404, 'That batch no longer exists.'); if (q.user.role === 'bot') { if (b.by !== q.user.username) fail(404, 'That batch no longer exists.'); return changes.summary(b); } need(q.user, 'changes'); return changes.forReview(b, q.user); }, { bot: true });
  on('POST /batches/:id/decide', async (q, { id }) => { need(q.user, 'changes'); const r = await changes.decide(id, q.body || {}, q.user); ctx.defer(() => runCourses()); return changes.forReview(r, q.user); });

  // ---- Entry point ------------------------------------------------------------------------------------------
  async function login(req) {
    const username = oneLine(req.body?.username, 60).toLowerCase(), password = String(req.body?.password || '').slice(0, 500);
    limit(`login:${req.ip}`, 20, 15); limit(`login:${username}`, 10, 15);
    const u = await store.one('users', { username }), ok = await ctx.verify(password, u?.pass || ctx.dummyHash || '');
    if (!u || !ok || u.disabled) fail(401, 'That username and password don’t match.');
    hits.delete(`login:${username}`);
    const token = randomToken(32); await store.insert('sessions', { id: await sha256(token), userId: u.id, expires: +ctx.now() + SESSION_DAYS * 864e5 }); await store.update('users', u.id, { lastLogin: ctx.now().toISOString() });
    return { status: 200, body: { user: me(u) }, session: token };
  }
  async function handle(req) {
    req = { query: {}, body: null, ip: '-', ...req };
    try {
      const { method, path } = req; let m;
      if (path.startsWith('/api/public/')) { const f = pub[`${method} ${path.slice(11)}`] || fail(404, 'Not found.'); return { status: 200, body: await f(req), public: true }; }
      if ((m = path.match(/^\/o\/([\w-]+)\.gif$/))) { await mail.track('open', m[1]); return { status: 200, gif: true }; }
      if ((m = path.match(/^\/c\/([\w-]+)$/))) { const u = await mail.clickTarget(m[1], req.query.u, req.query.s); return u ? { status: 302, redirect: u } : page('Link expired', '<h1>This link no longer works</h1>', 404); }
      if ((m = path.match(/^\/u\/([\w-]+)$/))) return await unsubPage(req, m[1]);
      if ((m = path.match(/^\/l\/([\w-]+)$/))) return await unsubPage(req, req.query.t, await store.one('unsublinks', { slug: m[1] }) || { slug: m[1] });
      if ((m = path.match(/^\/d\/([\w-]+)\/([^/]+)$/))) { const name = decodeURIComponent(m[2]), ok = Number(req.query.e) > +ctx.now() && sameText(req.query.s, await hmac(ctx.secret, `${m[1]}/${name}/${req.query.e}`)); if (!ok) return page('Link expired', '<h1>This download link has expired</h1><p>Open Course builder in the admin panel to get a new one.</p>', 403); return { status: 200, file: { job: m[1], name } }; }
      if ((m = path.match(/^\/hooks\/email\/(\w+)\/([\w-]+)$/))) { if (!sameText(m[2], await hmac(ctx.secret, 'hook:' + m[1]))) fail(404, 'Not found.'); await emailEvents(m[1], req.body); return { status: 200, body: { ok: true } }; }
      if (path === '/api/v1/login' && method === 'POST') return await login(req);
      if (!path.startsWith('/api/v1/')) fail(404, 'Not found.');
      const user = await userFor(req); if (!user) fail(401, 'Sign in first.');
      const p = path.slice(7), route = routes.find((r) => r.method === method && r.re.test(p)) || fail(404, 'Not found.');
      if (user.role === 'bot' && !route.bot) fail(403, 'Bots can’t do this.');
      const params = Object.fromEntries(route.keys.map((k, i) => [k, route.re.exec(p)[i + 1]])), out = await route.fn({ ...req, user, body: req.body ?? {} }, params);
      if (method !== 'GET' && !/^\/(preview|campaigns\/check|ai\/|logout)/.test(p)) await store.insert('log', { at: ctx.now().toISOString(), who: user.username, what: `${method} ${p}`.slice(0, 200) });
      if (out?.session !== undefined) return { status: 200, body: { ok: true }, session: out.session };
      return out?.status >= 200 && out.body !== undefined && typeof out.status === 'number' ? out : { status: 200, body: out };
    } catch (e) {
      if (!(e instanceof HttpError)) { if (!e.expose) console.error(e); return { status: e.expose ? 502 : 500, body: { error: e.expose ? e.message : 'Something went wrong. Try again.' }, public: req.path.startsWith('/api/public/') }; }
      return { status: e.status, body: { error: e.message, ...(e.extra || {}) }, public: req.path.startsWith('/api/public/') };
    }
  }
  // Bounces and spam complaints that providers report.
  async function emailEvents(provider, body) {
    const ev = [];
    if (provider === 'sendgrid') for (const e of Array.isArray(body) ? body : []) { if (e.event === 'bounce' && e.type !== 'blocked') ev.push([e.email, 'bounced', e.reason]); if (e.event === 'spamreport') ev.push([e.email, 'complained', 'Spam report']); }
    if (provider === 'resend') { const to = [].concat(body?.data?.to || []); if (body?.type === 'email.bounced' && body.data?.bounce?.type !== 'Transient') to.forEach((t) => ev.push([t, 'bounced', body.data?.bounce?.message])); if (body?.type === 'email.complained') to.forEach((t) => ev.push([t, 'complained', 'Spam report'])); }
    if (provider === 'postmark') { if (body?.RecordType === 'Bounce' && body.Type === 'HardBounce') ev.push([body.Email, 'bounced', body.Description]); if (body?.RecordType === 'SpamComplaint') ev.push([body.Email, 'complained', 'Spam report']); if (body?.FromFull?.Email) await mail.receive({ from: body.FromFull.Email, subject: body.Subject, text: body.TextBody, html: body.HtmlBody, messageId: body.Headers?.find((h) => /^message-id$/i.test(h.Name))?.Value, inReplyTo: body.Headers?.find((h) => /^in-reply-to$/i.test(h.Name))?.Value }); }
    if (provider === 'mailgun') { const e = body?.['event-data']; if (e?.event === 'failed' && e.severity === 'permanent') ev.push([e.recipient, 'bounced', e['delivery-status']?.message]); if (e?.event === 'complained') ev.push([e.recipient, 'complained', 'Spam report']); }
    for (const [to, status, why] of ev) if (isEmail(cleanEmail(to))) await mail.bounce(to, why || status, status);
  }
  on('GET /hooks', async (q) => { need(q.user, 'emails'); const base = (await ctx.settings()).adminUrl; return Promise.all(['resend', 'sendgrid', 'postmark', 'mailgun'].map(async (p) => ({ provider: PROVIDERS[p].name, url: `${base}/hooks/email/${p}/${await hmac(ctx.secret, 'hook:' + p)}` }))); });

  // ---- Search Console, once a day --------------------------------------------------------------------------
  // The data stays as it was when a sync fails, so a bad day at Google never empties the page.
  let syncing = null;
  const searchKey = async () => (await store.all('keys', { provider: 'google_search' })).filter((k) => k.status !== 'off').sort((a, b) => a.priority - b.priority)[0];
  const put = async (id, d) => (await store.get('search', id) ? store.update('search', id, d) : store.insert('search', { id, ...d }));
  const nextSync = () => { const t = ctx.now(), d = new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth(), t.getUTCDate(), 9, 40)); return +d > +t ? +d : +d + 864e5; }; // after Search Console's own nightly update
  function syncSearch() {
    return syncing ||= (async () => {
      const k = await searchKey(); if (!k || !ctx.search) return;
      try {
        const data = await ctx.search.collect({ secret: await ctx.vault.open(k.secret), host: new URL((await ctx.settings()).siteUrl).hostname, today: ctx.now().toISOString().slice(0, 10) }), at = ctx.now().toISOString();
        await put('data', { at, data }); await put('state', { at, error: '', nextAt: nextSync(), keyId: k.id, keyAt: k.rotatedAt }); await store.update('keys', k.id, { status: 'ok', lastError: '', lastUsed: at });
      } catch (e) {
        await put('state', { error: oneLine(e.message, 500), nextAt: +ctx.now() + 36e5, keyId: k.id, keyAt: k.rotatedAt }); if (e.kind === 'auth') await store.update('keys', k.id, { status: 'failing', lastError: oneLine(e.message, 300) });
      }
    })().finally(() => { syncing = null; });
  }
  async function searchDue() { if (syncing || !ctx.search) return false; const k = await searchKey(); if (!k) return false; const s = await store.get('search', 'state'); return !s || s.nextAt <= +ctx.now() || s.keyId !== k.id || s.keyAt !== k.rotatedAt; } // a new key is tried at once
  on('GET /search', async (q) => {
    need(q.user, 'search'); if (await searchDue()) ctx.defer(syncSearch); const s = await store.get('search', 'state'), d = await store.get('search', 'data'), file = async (id) => { const f = await store.get('search', id); return f && { at: f.created, ...f.data }; };
    return { connected: !!(await searchKey()), syncing: !!syncing || await searchDue(), at: d?.at || '', error: s?.error || '', site: new URL((await ctx.settings()).siteUrl).hostname, ...(d && q.query.have === d.at ? { same: true } : { data: d?.data || null }), links: await file('links'), citations: await file('citations') };
  }, { bot: true });
  on('POST /search/sync', async (q) => { need(q.user, 'search'); if (!(await searchKey())) fail(422, 'Add a Google Search Console key in API keys first.'); limit('search-sync', 6, 60); ctx.defer(syncSearch); return { syncing: true }; });
  // The two things Google and Bing only give as a file: who links to the site, and how often Copilot cites it.
  on('POST /search/files/:kind', async (q, { kind }) => {
    need(q.user, 'search'); const tables = (Array.isArray(q.body?.tables) ? q.body.tables : []).slice(0, 20).map((t) => (Array.isArray(t) ? t : []).slice(0, 100000).filter(Array.isArray).map((r) => r.slice(0, 20).map((c) => oneLine(c, 500)))); let data;
    if (kind === 'links') { const rows = readLinks(tables).slice(0, 20000); if (!rows.length) fail(422, 'No linking sites found. Export “Top linking sites” or “Latest links” as CSV.'); const old = (await store.get('search', 'links'))?.data; data = { rows, fresh: old ? rows.map((r) => r[0]).filter((d) => !old.rows.some((x) => x[0] === d)) : [], lost: old ? old.rows.filter((r) => !rows.some((x) => x[0] === r[0])) : [] }; }
    else if (kind === 'citations') data = readCitations(tables) || fail(422, 'No “Citations” column found. Export the AI Performance report from Bing Webmaster Tools as CSV.'); else fail(404, 'Not found.');
    await store.remove('search', kind); await store.insert('search', { id: kind, created: ctx.now().toISOString(), data }); return { ok: true, count: kind === 'links' ? data.rows.length : data.total };
  });

  let ticking = false;
  async function tick() {
    if (ticking) return; ticking = true;
    try { await mail.flushOutbox(); await mail.pump(); await verifySales(); for (const s of await store.all('sessions', { expires: { lt: +ctx.now() } })) await store.remove('sessions', s.id); ctx.defer(() => runCourses()); if (await searchDue()) ctx.defer(syncSearch); } finally { ticking = false; }
  }
  return { handle, tick, mail, res, ctx, userFor, settings: ctx.settings, stopCourse: () => running?.stop.abort() };
}
