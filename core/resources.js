// Every kind of record: how it is checked, who may touch it and what happens around a change. The panel, the
// bot API and approved AI batches all go through here, so the rules are the same everywhere.
import { fail, newId, oneLine, text, cleanEmail, isEmail, safeUrl, tagList, num, int, toDate, splitName, fullName, randomToken, sha256 } from './util.js';
import { SECTIONS, BOT_BLOCKED, checkGrant, passwordStrength, sectionsOf } from './permissions.js';
import { cleanHtml } from './render.js';
import { SLOTS, PROVIDERS, MAX_AI_KEYS } from './defaults.js';

const oneOf = (v, list, dflt = list[0]) => (list.includes(v) ? v : dflt);
const bool = (v, d = false) => (v === undefined || v === null ? d : v === true || v === 'true' || v === 1 || v === 'yes');
const md = (v) => (/^(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(v || '') ? v : '');
const hm = (v) => (/^([01]\d|2[0-3]):[0-5]\d$/.test(v || '') ? v : '');
const color = (v, d) => (/^#[0-9a-f]{6}$/i.test(v || '') ? v : d);
const need = (v, msg) => v || fail(422, msg);
const emailOf = (v) => { const e = cleanEmail(v); if (!isEmail(e)) fail(422, e ? `“${oneLine(e, 80)}” is not an email address.` : 'An email address is required.'); return e; };
const listOf = (d, old) => oneOf(old?.list || d.list, ['newsletter', 'cold']);
const pathRule = (v) => oneLine(v, 200);
const nameParts = (d) => { const n = d.first || d.last ? { first: oneLine(d.first, 80), last: oneLine(d.last, 80) } : splitName(d.name); return { first: n.first, last: n.last }; };

// Spreadsheet column names people actually use -> our fields.
const COLS = { email: 'email', 'e-mail': 'email', 'email address': 'email', 'first name': 'first', firstname: 'first', first: 'first', 'last name': 'last', lastname: 'last', last: 'last', surname: 'last', name: 'name', 'full name': 'name', 'person name': 'name', 'customer name': 'name', phone: 'phone', 'phone number': 'phone', telephone: 'phone', mobile: 'phone', company: 'company', organization: 'company', organisation: 'company', tags: 'tags', tag: 'tags', notes: 'notes', note: 'notes', address: 'address', street: 'address', city: 'city', state: 'state', zip: 'zip', 'zip code': 'zip', 'postal code': 'zip', title: 'title', 'job title': 'title', date: 'date', 'sale date': 'date', course: 'course', 'course name': 'course', price: 'price', 'price per seat': 'price', seats: 'seats', quantity: 'seats', qty: 'seats', learners: 'seats', total: 'total', amount: 'total', order: 'orderRef', 'order number': 'orderRef', 'order id': 'orderRef' };
export function mapRow(row) {
  const out = {}, extra = {};
  for (const [k, v] of Object.entries(row || {})) { if (v == null || v === '') continue; const key = String(k).trim().toLowerCase().replace(/[_\s]+/g, ' '); if (COLS[key]) out[COLS[key]] ??= v; else extra[key.replace(/[^\w]+/g, '_').slice(0, 40)] = oneLine(v, 300); }
  return { ...out, ...(Object.keys(extra).length ? { fields: extra } : {}) };
}

export function resources(ctx, mail) {
  const { store } = ctx;
  const image = (v) => { v = String(v || '').trim(); if (/^\/uploads\/[\w.-]+$/.test(v)) return v; if (ctx.demo && /^data:image\/(png|jpeg|webp|gif);base64,/.test(v)) return v; return safeUrl(v); };
  const link = (v) => { v = String(v || '').trim(); return /^\/(?!\/)[^\s"<>]*$/.test(v) ? v : safeUrl(v); };

  async function touchCustomer(p, sale) {
    const old = await store.one('customers', { email: p.email });
    const merged = { first: p.first || old?.first || '', last: p.last || old?.last || '', phone: p.phone || old?.phone || '', company: p.company || old?.company || '', address: p.address || old?.address || '', city: p.city || old?.city || '', state: p.state || old?.state || '', zip: p.zip || old?.zip || '' };
    const money = sale ? { orders: (old?.orders || 0) + 1, spent: Math.round(((old?.spent || 0) + sale.total) * 100) / 100, lastSale: [old?.lastSale, sale.date].filter(Boolean).sort().at(-1) } : {};
    if (old) return store.update('customers', old.id, { ...merged, ...money });
    return store.insert('customers', { email: p.email, tags: [], notes: '', orders: 0, spent: 0, source: sale ? sale.source : 'manual', ...merged, ...money });
  }

  const R = {
    sales: {
      section: 'sales', label: 'sale', title: (r) => `${r.course} (${r.email})`, sort: 'date', search: ['course', 'email', 'first', 'last', 'company', 'orderRef'],
      async clean(d, old) {
        const seats = int(d.seats, 1, 100000, 1), price = num(d.price, 0, 1e6, 0);
        return { date: toDate(d.date) || ctx.now().toISOString(), course: need(oneLine(d.course, 200), 'Course name is required.'), slug: oneLine(d.slug, 120), courseId: oneLine(d.courseId, 40), price, seats, total: d.total === undefined || d.total === '' ? Math.round(price * seats * 100) / 100 : num(d.total, 0, 1e8, 0), email: emailOf(d.email), ...nameParts(d), phone: oneLine(d.phone, 40), company: oneLine(d.company, 160), orderRef: oneLine(d.orderRef, 60), source: old?.source || 'manual', verified: old?.verified ?? null };
      },
      async after(r, old, actor, extra = {}) { if (old) return; await touchCustomer({ ...r, ...extra.person }, r); await mail.converted(r.email); },
      importable: true
    },
    customers: {
      section: 'customers', label: 'customer', title: (r) => r.email, sort: 'created', search: ['email', 'first', 'last', 'company', 'phone'], unique: ['email'], importable: true, upsert: true,
      async clean(d) { return { email: emailOf(d.email), ...nameParts(d), phone: oneLine(d.phone, 40), company: oneLine(d.company, 160), address: oneLine(d.address, 200), city: oneLine(d.city, 80), state: oneLine(d.state, 40), zip: oneLine(d.zip, 20), tags: tagList(d.tags), notes: text(d.notes, 5000) }; },
      defaults: { orders: 0, spent: 0, source: 'manual' }
    },
    popups: {
      section: 'popups', label: 'popup', title: (r) => r.name, toggle: 'enabled', sort: 'created', search: ['name', 'heading'],
      async clean(d) {
        const pages = (Array.isArray(d.pages) ? d.pages : [d.pages]).filter((p) => ['all', 'home', 'courses', 'blog', 'custom'].includes(p));
        const out = {
          name: need(oneLine(d.name || d.heading, 100), 'Give the popup a name.'), enabled: bool(d.enabled), heading: oneLine(d.heading, 160), message: text(d.message, 5000), image: image(d.image), imageAlt: oneLine(d.imageAlt, 200),
          buttonText: oneLine(d.buttonText, 60), buttonUrl: link(d.buttonUrl), signup: bool(d.signup), signupTags: tagList(d.signupTags), look: oneOf(d.look, ['dark', 'light', 'gold']), place: oneOf(d.place, ['center', 'corner', 'bar']),
          pages: pages.length ? pages : ['all'], paths: (d.paths || []).map(pathRule).filter(Boolean).slice(0, 100), exclude: (d.exclude || []).map(pathRule).filter(Boolean).slice(0, 100),
          trigger: oneOf(d.trigger, ['delay', 'scroll', 'exit']), delay: num(d.delay, 0, 600, 2), scroll: int(d.scroll, 1, 100, 50), frequency: oneOf(d.frequency, ['once', 'session', 'days', 'always']), everyDays: int(d.everyDays, 1, 365, 7), startsAt: toDate(d.startsAt), endsAt: toDate(d.endsAt), order: num(d.order, -1e6, 1e6, 0)
        };
        if (!out.heading && !out.message && !out.image) fail(422, 'Add a heading, a message or an image.');
        if (out.pages.includes('custom') && !out.paths.length) fail(422, 'List at least one page for “Certain pages”.');
        return out;
      }
    },
    heroes: {
      section: 'hero', label: 'hero background', title: (r) => r.name, toggle: 'enabled', sort: 'order', asc: true, search: ['name'],
      async clean(d, old) {
        const out = { name: need(oneLine(d.name, 80), 'Give the background a name.'), enabled: bool(d.enabled, true), when: oneOf(d.when, ['any', 'dates', 'winter', 'spring', 'summer', 'autumn']), from: md(d.from), to: md(d.to), timeFrom: hm(d.timeFrom), timeTo: hm(d.timeTo), days: (d.days || []).map(Number).filter((n) => n >= 0 && n <= 6), image: image(d.image), effect: oneOf(d.effect, ['none', 'season', 'snow', 'rain', 'sun', 'leaves']), overlay: int(d.overlay, 0, 90, 45), color: color(d.color, '#022350'), color2: color(d.color2, '#0c3a6e'), headline: oneLine(d.headline, 120), subhead: oneLine(d.subhead, 240) };
        if (out.when === 'dates' && (!out.from || !out.to)) fail(422, 'Pick a start and an end date (month and day).');
        if (!!out.timeFrom !== !!out.timeTo) fail(422, 'Set both a start and an end time, or neither.');
        out.order = d.order !== undefined ? num(d.order, -1e9, 1e9, 0) : old?.order ?? ((await store.find('heroes', { sort: 'order', limit: 1 })).rows[0]?.order ?? 1) - 1; // new ones go on top
        return out;
      }
    },
    contacts: {
      list: true, label: 'contact', title: (r) => r.email, sort: 'created', search: ['email', 'first', 'last', 'company'], importable: true, upsert: true,
      async clean(d, old) { const f = {}; for (const [k, v] of Object.entries(d.fields || {}).slice(0, 40)) f[oneLine(k, 40).toLowerCase().replace(/[^\w]+/g, '_')] = oneLine(v, 300); return { list: listOf(d, old), email: emailOf(d.email), ...nameParts(d), phone: oneLine(d.phone, 40), company: oneLine(d.company, 160), title: oneLine(d.title, 120), city: oneLine(d.city, 80), state: oneLine(d.state, 40), tags: tagList(d.tags), notes: text(d.notes, 5000), fields: f }; },
      async before(c, old) {
        const dup = await store.one('contacts', { list: c.list, email: c.email });
        if (dup && dup.id !== old?.id) fail(409, `${c.email} is already on this list.`, { id: dup.id });
        if (old) return c;
        const stop = await mail.suppressed(c.email, c.list); // someone who opted out stays opted out, however they are added again
        return { ...c, status: stop ? 'unsubscribed' : 'active', token: randomToken(15), source: c.source || 'manual', customer: !!(await store.one('customers', { email: c.email })) };
      }
    },
    content: {
      list: true, label: 'message', title: (r) => r.name, sort: 'created', search: ['name', 'subject', 'message'],
      async clean(d, old) {
        const out = { list: listOf(d, old), name: oneLine(d.name || d.subject, 120), subject: oneLine(d.subject, 250), preheader: oneLine(d.preheader, 200), message: text(d.message, 60000), html: d.html ? cleanHtml(d.html) : '', style: oneOf(d.style, ['branded', 'plain'], listOf(d, old) === 'cold' ? 'plain' : 'branded'), tags: tagList(d.tags), unsubSlug: oneLine(d.unsubSlug, 60) };
        if (!out.message.trim() && !out.html) fail(422, 'Write a message.');
        out.name ||= out.message.split('\n')[0].slice(0, 80);
        return out;
      }
    },
    campaigns: {
      list: true, label: 'campaign', title: (r) => r.name, sort: 'created', search: ['name'],
      async clean(d, old) {
        if (old && !['draft', 'scheduled'].includes(old.status)) fail(409, 'A campaign can’t be changed once it has started. Pause it, or make a copy.');
        const list = listOf(d, old), a = d.audience || {}, ids = [...new Set((d.contentIds || []).map(String))];
        for (const id of ids) if (!id.startsWith('$ref:') && (await store.get('content', id))?.list !== list) fail(422, 'One of the messages is not in this content bank.');
        const followups = (d.followups || []).slice(0, 10).map((f) => ({ days: int(f.days, 1, 90, 3), contentId: String(f.contentId || '') }));
        for (const f of followups) if (!f.contentId.startsWith('$ref:') && (await store.get('content', f.contentId))?.list !== list) fail(422, 'Pick a message for every follow-up.');
        return { list, name: need(oneLine(d.name, 120), 'Give the campaign a name.'), contentIds: ids, pick: oneOf(d.pick, ['random', 'tags']), audience: { tags: tagList(a.tags), match: oneOf(a.match, ['any', 'all']), exclude: tagList(a.exclude), sample: int(a.sample, 0, 1e7, 0), customers: oneOf(a.customers, ['any', 'only', 'not']) }, senderIds: (d.senderIds || []).map(String), followups, stopOnSale: bool(d.stopOnSale, true) };
      },
      defaults: { status: 'draft' },
      async beforeRemove(r) { if (['sending', 'preparing', 'paused'].includes(r.status)) fail(409, 'Stop this campaign before you delete it.'); }
    },
    unsublinks: {
      section: 'newsletter', label: 'unsubscribe link', title: (r) => r.slug, sort: 'created', search: ['slug', 'heading'],
      async clean(d, old) {
        const slug = oneLine(d.slug, 60).toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-|-$/g, ''); need(slug, 'Enter the end of the link, such as “spring-offers”.');
        const dup = await store.one('unsublinks', { slug }); if (dup && dup.id !== old?.id) fail(409, 'That link already exists.');
        return { slug, heading: oneLine(d.heading, 120) || 'Unsubscribe', message: text(d.message, 1000), done: text(d.done, 1000), tag: tagList(d.tag)[0] || '', redirect: safeUrl(d.redirect) };
      }
    },
    templates: {
      section: 'templates', label: 'template', title: (r) => r.name, toggle: 'enabled', sort: 'slot', asc: true, search: ['name', 'subject'], importable: true,
      async clean(d, old) {
        const slot = old?.slot && !d.slot ? old.slot : d.slot; if (!SLOTS[slot]) fail(422, `Choose what the template is for: ${Object.keys(SLOTS).join(', ')}.`);
        const out = { slot, name: oneLine(d.name, 120) || SLOTS[slot][0], subject: need(oneLine(d.subject, 250), 'Enter a subject.'), preheader: oneLine(d.preheader, 200), message: text(d.message, 60000), html: d.html ? cleanHtml(d.html) : '', style: oneOf(d.style, ['branded', 'plain']), enabled: bool(d.enabled, old ? old.enabled : false) };
        if (!out.message.trim() && !out.html) fail(422, 'Write the message or import an HTML file.');
        if (slot === 'contact-reply' && !/\{\{\s*reply\s*\}\}/.test(out.message + out.html)) fail(422, 'A reply template needs {{reply}}, where your answer goes.');
        return out;
      },
      async after(r) { if (r.enabled) for (const t of await store.all('templates', { slot: r.slot, enabled: true })) if (t.id !== r.id) await store.update('templates', t.id, { enabled: false }); }, // one per automatic email
      async beforeRemove(r) { if ((await store.count('templates', { slot: r.slot })) < 2) fail(409, 'This is the only template for this email. Turn it off instead, or add another first.'); }
    },
    courses: {
      section: 'courses', coll: 'jobs', label: 'course', title: (r) => r.name, sort: 'created', search: ['name', 'link'],
      async clean(d) {
        const url = d.link ? safeUrl(d.link) : ''; if (d.link && !/^https:/.test(url)) fail(422, 'The course page must be a full https:// address.');
        if (!oneLine(d.name, 120) && !url) fail(422, 'Enter a course name or a course page.');
        const minutes = d.minutes ? int(d.minutes, 10, 600, 60) : 0;
        return { name: oneLine(d.name, 120) || decodeURIComponent(new URL(url).pathname.split('/').filter(Boolean).pop() || 'Course').replace(/-/g, ' '), link: url, slug: oneLine(d.slug, 120), minutes, audience: oneLine(d.audience, 400), goals: text(d.goals, 3000), level: oneOf(d.level, ['Beginner', 'Intermediate', 'Advanced'], 'Intermediate') };
      },
      defaults: { status: 'queued', stage: 'Waiting', files: [] }, noUpdate: true,
      async beforeRemove(r) { if (r.status === 'running') fail(409, 'Stop this course before you delete it.'); await ctx.files.removeJob?.(r.id); }
    },
    senders: {
      section: 'emails', label: 'sending email', title: (r) => r.email, sort: 'created', search: ['email', 'name'], noBots: true, unique: ['email'],
      async clean(d, old) {
        const w = d.warmup || {}, im = d.imap || {}, keyIds = [...new Set((d.keyIds || []).map(String))].slice(0, 10);
        for (const id of keyIds) if (PROVIDERS[(await store.get('keys', id))?.provider]?.group !== 'email') fail(422, 'Choose email keys only.');
        if (im.on && (!oneLine(im.host) || (await store.get('keys', String(im.keyId || '')))?.provider !== 'imap')) fail(422, 'Inbox monitoring needs a server and an IMAP key.');
        return { email: emailOf(d.email), name: oneLine(d.name, 80), replyTo: d.replyTo ? emailOf(d.replyTo) : '', uses: ['newsletter', 'cold', 'automated', 'system'].filter((u) => (d.uses || []).includes(u)), keyIds, dailyLimit: int(d.dailyLimit, 1, 1e6, 200), gapSeconds: int(d.gapSeconds, 0, 86400, 60), active: bool(d.active, true), warmup: { on: bool(w.on), start: int(w.start, 1, 1e5, 10), step: int(w.step, 0, 1e5, 5), startedAt: w.on ? (toDate(w.startedAt) || old?.warmup?.startedAt || ctx.now().toISOString()) : '' }, imap: { on: bool(im.on), host: oneLine(im.host, 200), port: int(im.port, 1, 65535, 993), user: oneLine(im.user, 200) || cleanEmail(d.email), keyId: String(im.keyId || '') } };
      },
      toggle: 'active'
    },
    keys: {
      section: 'apikeys', label: 'API key', title: (r) => r.label, sort: 'provider', asc: true, search: ['label', 'provider'], noBots: true,
      view: ({ secret, ...k }) => ({ ...k, saved: !!secret }), // the value never leaves the server again
      async clean(d, old) {
        const p = PROVIDERS[old?.provider || d.provider] || fail(422, 'Choose a provider.');
        const provider = old?.provider || d.provider, config = {};
        for (const k of Object.keys(p.config || {})) config[k] = oneLine(d.config?.[k], 200);
        if (provider === 'smtp' && (!config.host || !config.user)) fail(422, 'SMTP needs a server and a username.');
        if (provider === 'mailgun' && !config.domain) fail(422, 'Mailgun needs your sending domain.');
        if (!old && p.group === 'ai' && (await store.all('keys')).filter((k) => PROVIDERS[k.provider].group === 'ai').length >= MAX_AI_KEYS) fail(422, `You can save up to ${MAX_AI_KEYS} ChatGPT and Claude keys. Delete one first, or replace its value.`);
        const out = { provider, label: oneLine(d.label, 80) || p.name, config, priority: int(d.priority, 1, 99, 1), status: d.status === 'off' ? 'off' : old?.status === 'off' ? 'ok' : old?.status || 'ok' };
        const secret = typeof d.newSecret === 'string' ? d.newSecret.trim() : '';
        if (!old && !secret) fail(422, `Paste the ${p.secret.toLowerCase()}.`);
        if (secret) { if (secret.length > 8000) fail(422, 'That key is too long.'); Object.assign(out, { secret: await ctx.vault.seal(secret), rotatedAt: ctx.now().toISOString(), status: d.status === 'off' ? 'off' : 'ok', lastError: '', retryAt: null }); }
        return out;
      },
      async beforeRemove(r) { const s = (await store.all('senders')).filter((x) => x.keyIds?.includes(r.id) || x.imap?.keyId === r.id); for (const x of s) await store.update('senders', x.id, { keyIds: (x.keyIds || []).filter((k) => k !== r.id), ...(x.imap?.keyId === r.id ? { imap: { ...x.imap, on: false, keyId: '' } } : {}) }); }
    },
    users: {
      section: 'users', label: 'user', title: (r) => r.username, sort: 'username', asc: true, search: ['username', 'first', 'last', 'email'], noBots: true,
      view: ({ pass, tokenHash, ...u }) => ({ ...u, hasToken: !!tokenHash, sections: sectionsOf(u) }),
      async clean(d, old, actor) {
        const role = oneOf(d.role, ['custom', 'admin', 'bot']), username = oneLine(d.username, 60).toLowerCase();
        if (!/^[a-z0-9][a-z0-9._-]{1,59}$/.test(username)) fail(422, 'A username is 2 to 60 letters, numbers, dots, dashes or underscores.');
        const dup = await store.one('users', { username }); if (dup && dup.id !== old?.id) fail(409, 'That username is taken.');
        const sections = role === 'admin' ? [] : [...new Set(d.sections || [])].filter((s) => SECTIONS[s] && !(role === 'bot' && BOT_BLOCKED.includes(s)));
        const out = { username, first: need(oneLine(d.first, 80), 'First name is required.'), last: need(oneLine(d.last, 80), 'Last name is required.'), email: emailOf(d.email), role, sections, canGrant: role === 'custom' && bool(d.canGrant) && sections.includes('users'), needsApproval: role === 'bot' ? bool(d.needsApproval, true) : false, disabled: bool(d.disabled) };
        checkGrant(actor, old, out);
        if (old && old.id === actor.id && (role !== old.role || out.disabled || (role !== 'admin' && sections.some((s) => !(old.sections || []).includes(s))))) fail(403, 'You can’t change your own role or access.');
        if (old?.role === 'admin' && (role !== 'admin' || out.disabled) && (await store.all('users', { role: 'admin' })).filter((u) => !u.disabled).length < 2) fail(409, 'This is the only admin. Make someone else an admin first.');
        const pw = d.password; if (!old && !pw) fail(422, 'Set a password.');
        if (pw) { const s = passwordStrength(pw, [username, out.first, out.last, out.email]); if (s.weak && !d.allowWeak) fail(422, 'This password is weak. Tick “Use this weak password anyway” to keep it.', { weak: true, strength: s }); Object.assign(out, { pass: await ctx.hash(pw), weakPassword: s.weak }); }
        return out;
      },
      async after(r, old) { if (old && (r.disabled || r.pass !== old.pass)) for (const s of await store.all('sessions', { userId: r.id })) await store.remove('sessions', s.id); if (r.role !== 'bot' && old?.tokenHash) await store.update('users', r.id, { tokenHash: undefined }); if (!old) await mail.notify('new_user', { subject: `New user: ${r.username}`, message: `**${fullName(r)}** (${r.email}) was added as ${r.role === 'admin' ? 'an admin' : r.role === 'bot' ? 'a bot' : 'a custom user'}.`, link: '#/users' }); },
      async beforeRemove(r, actor) { if (r.id === actor.id) fail(409, 'You can’t delete yourself.'); checkGrant(actor, r, null); if (r.role === 'admin' && (await store.count('users', { role: 'admin' })) < 2) fail(409, 'This is the only admin.'); for (const s of await store.all('sessions', { userId: r.id })) await store.remove('sessions', s.id); }
    }
  };

  const def = (name) => (Object.hasOwn(R, name) ? R[name] : fail(404, `There is no “${oneLine(name, 40)}”.`));
  const coll = (name) => def(name).coll || name;
  const sectionFor = (name, d, old) => (def(name).list ? listOf(d || {}, old) : def(name).section);
  const view = (name, r) => (r && def(name).view ? def(name).view(r) : r);

  async function unique(d, clean, old) { for (const f of d.unique || []) { const x = await store.one(d.coll, { [f]: clean[f] }); if (x && x.id !== old?.id) fail(409, `${clean[f]} already exists.`, { id: x.id }); } }
  async function check(name, data, old, actor) {
    const d = def(name), clean = await d.clean({ ...(old || {}), ...(data || {}) }, old, actor);
    if (d.unique) await unique({ unique: d.unique, coll: coll(name) }, clean, old);
    return clean;
  }
  async function create(name, data, actor, extra) {
    const d = def(name); let c = { ...(d.defaults || {}), ...(await check(name, data, null, actor)), ...(extra?.set || {}) };
    if (d.before) c = await d.before(c, null, actor);
    const row = await store.insert(coll(name), { ...c, by: actor?.username });
    await d.after?.(row, null, actor, extra); return store.get(coll(name), row.id);
  }
  async function update(name, id, data, actor) {
    const d = def(name), old = await store.get(coll(name), id) || fail(404, `That ${d.label} no longer exists.`);
    if (d.noUpdate) fail(409, `A ${d.label} can’t be edited.`);
    let c = await check(name, data, old, actor); if (d.before) c = await d.before(c, old, actor);
    const row = await store.update(coll(name), id, { ...c, updated: ctx.now().toISOString() });
    await d.after?.(row, old, actor); return store.get(coll(name), id);
  }
  async function remove(name, id, actor) { const d = def(name), old = await store.get(coll(name), id) || fail(404, `That ${d.label} no longer exists.`); await d.beforeRemove?.(old, actor); await store.remove(coll(name), id); return old; }
  async function importRows(name, rows, common, actor) {
    const d = def(name); if (!d.importable) fail(400, 'This can’t be imported.');
    if (!Array.isArray(rows) || !rows.length) fail(422, 'The file has no rows.'); if (rows.length > 50000) fail(413, 'Import up to 50,000 rows at a time.');
    const res = { added: 0, updated: 0, skipped: 0, errors: [] };
    await store.batch(async () => {
      for (let i = 0; i < rows.length; i++) {
        try {
          const row = name === 'templates' ? { ...rows[i], enabled: false } : mapRow(rows[i]); const data = { ...row, ...common, ...(row.tags || common?.tags ? { tags: [...tagList(row.tags), ...tagList(common?.tags)] } : {}) };
          if (d.upsert) {
            const old = await store.one(coll(name), { email: cleanEmail(data.email), ...(d.list ? { list: listOf(data) } : {}) });
            if (old) { const filled = Object.fromEntries(Object.entries(data).filter(([, v]) => v !== '' && v != null)); await update(name, old.id, { ...filled, tags: [...(old.tags || []), ...tagList(data.tags)], fields: { ...(old.fields || {}), ...(data.fields || {}) } }, actor); res.updated++; continue; }
          }
          await create(name, data, actor, { set: { source: 'import' }, bulk: true }); res.added++;
        } catch (e) { if (!e.status) throw e; res.skipped++; if (res.errors.length < 50) res.errors.push(`Row ${i + 2}: ${e.message}`); }
      }
    });
    return res;
  }
  return { R, def, coll, sectionFor, view, check, create, update, remove, importRows, touchCustomer };
}
