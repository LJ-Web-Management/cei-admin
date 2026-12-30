// The mailing engine: sending addresses, warmup, backup keys, campaigns, follow-ups, tracking, replies.
import { newId, randomToken, hmac, sameText, esc, cleanEmail, isEmail, oneLine, text, safeUrl, dayKey, addDays, fail, fullName } from './util.js';
import { renderEmail, contactVars, htmlToText, messageToHtml } from './render.js';
import { DEFAULT_RECIPIENT, NOTIFICATIONS } from './defaults.js';

export const LISTS = { newsletter: 'Newsletter', cold: 'Cold emailing' };
const KEY_COOL = { rate: 15, temp: 5, quota: 360, rejected: 30 }; // minutes before a key that failed is tried again; a refused key waits for a person

export function mailing(ctx) {
  const { store } = ctx;
  const now = () => ctx.now();
  const iso = () => now().toISOString();

  // ---- Sending addresses ------------------------------------------------------------------
  const today = async () => dayKey(now(), (await ctx.settings()).timeZone);
  function dailyAllowance(s, day) {
    const cap = s.dailyLimit || 200, w = s.warmup;
    if (!w?.on || !w.startedAt) return cap;
    const n = Math.max(0, Math.round((new Date(day) - new Date(w.startedAt.slice(0, 10))) / 864e5));
    return Math.min(cap, (w.start || 10) + n * (w.step || 5));
  }
  async function senderState(s) {
    const day = await today(), c = await store.get('counters', `${s.id}:${day}`);
    const allowance = dailyAllowance(s, day), sent = c?.n || 0;
    return { allowance, sent, left: Math.max(0, allowance - sent) };
  }
  async function countSend(s) {
    const id = `${s.id}:${await today()}`, c = await store.get('counters', id);
    if (c) await store.update('counters', id, { n: c.n + 1 }); else await store.insert('counters', { id, n: 1 });
    await store.update('senders', s.id, { lastSent: +now() });
  }
  async function sendersFor(use, ids) {
    return (await store.all('senders')).filter((s) => s.active !== false && (s.uses || []).includes(use) && (!ids?.length || ids.includes(s.id)));
  }
  // Tries the address's keys in order. A key that fails steps aside and the next one takes over.
  async function sendVia(sender, msg) {
    let last = null;
    for (const id of sender.keyIds || []) {
      const key = await store.get('keys', id);
      if (!key || key.status === 'off' || (key.status === 'failing' && !(key.retryAt && key.retryAt <= +now()))) continue;
      try {
        const r = await ctx.mail.send({ provider: key.provider, config: key.config || {}, secret: await ctx.vault.open(key.secret), sender, msg });
        if (key.status === 'failing') await store.update('keys', id, { status: 'ok', lastError: '', retryAt: null });
        await store.update('keys', id, { lastUsed: iso() });
        if (sender.problem) await store.update('senders', sender.id, { problem: '' });
        return { id: r?.id || '', messageId: r?.messageId };
      } catch (e) {
        last = e;
        // Only this message is at fault, or it may already be on its way: another key must not send it again.
        if (e.kind === 'recipient' || e.kind === 'unknown') throw e;
        const was = key.status;
        await store.update('keys', id, { status: 'failing', lastError: oneLine(e.message, 300), retryAt: KEY_COOL[e.kind] ? +now() + KEY_COOL[e.kind] * 6e4 : null });
        if (was !== 'failing') await notify('key_failed', { subject: `API key “${key.label}” stopped working`, message: `The key **${key.label}** could not send for ${sender.email}.\n\n> ${oneLine(e.message, 300)}\n\n${(sender.keyIds || []).length > 1 ? 'The next backup key was tried.' : 'This address has no backup key. Add one in Emails.'}`, link: '#/apikeys' });
      }
    }
    const err = new Error(last ? last.message : 'This address has no working API key.'); err.kind = 'nokey';
    if (!sender.problem) { await store.update('senders', sender.id, { problem: oneLine(err.message, 300) }); await notify('sender_failed', { subject: `${sender.email} can’t send`, message: `No key of **${sender.email}** works right now.\n\n> ${oneLine(err.message, 300)}`, link: '#/emails' }); }
    throw err;
  }

  // ---- One-off emails: automatic replies, notifications ------------------------------------
  async function enqueue(m) {
    const row = await store.insert('outbox', { status: 'queued', tries: 0, due: iso(), ...m });
    ctx.defer(() => flushOutbox());
    return row;
  }
  let flushing = false, again = false;
  async function flushOutbox() {
    if (flushing) { again = true; return; }
    flushing = true;
    try {
      do {
        again = false;
        for (const m of await store.all('outbox', { status: { in: ['queued', 'waiting'] }, due: { lte: iso() } })) {
          const senders = await sendersFor(m.use);
          const states = (await Promise.all(senders.map(async (s) => ({ s, ...(await senderState(s)) })))).sort((a, b) => b.left - a.left);
          if (!states.length) { await store.update('outbox', m.id, { status: 'waiting', error: `No sending email is set up for ${m.use === 'system' ? 'system alerts' : 'automated emails'}. Add one in Emails.`, due: new Date(+now() + 6e4).toISOString() }); continue; }
          await store.update('outbox', m.id, { status: 'sending' });
          let sent = false, error = '', bad = false;
          for (const { s } of states) {
            try { await sendVia(s, m); await countSend(s); await store.update('outbox', m.id, { status: 'sent', sentAt: iso(), from: s.email, error: '' }); sent = true; break; }
            catch (e) { error = e.message; if (e.kind === 'recipient' || e.kind === 'unknown') { bad = true; break; } }
          }
          if (!sent) { const tries = (m.tries || 0) + 1; await store.update('outbox', m.id, { status: bad || tries >= 8 ? 'failed' : 'queued', tries, error: oneLine(error, 300), due: new Date(+now() + Math.min(720, 5 * 2 ** tries) * 6e4).toISOString() }); }
        }
      } while (again);
    } finally { flushing = false; }
  }
  async function brand() { const s = await ctx.settings(); return { name: s.brandName, siteUrl: s.siteUrl }; }

  async function automated(key, to, vars, extra = {}) {
    const tpl = await store.one('templates', { slot: key, enabled: true });
    if (!tpl || !isEmail(to)) return null;
    // ensure: [tag, text] adds the text when the template never mentions the tag, so a promised discount code can't go missing.
    const [tag, text] = extra.ensure || [], lacks = tag && !new RegExp(`\\{\\{\\s*${tag}\\b`, 'i').test(tpl.html || tpl.message || '');
    const t = !lacks ? tpl : tpl.html ? { ...tpl, html: /<\/body>/i.test(tpl.html) ? tpl.html.replace(/<\/body>/i, () => `${messageToHtml(text)}</body>`) : tpl.html + messageToHtml(text) } : { ...tpl, message: `${tpl.message}\n\n${text}` };
    const m = renderEmail(t, vars, { brand: await brand(), footer: extra.footer });
    return enqueue({ use: 'automated', kind: key, to, ...m, ...(extra.replyTo ? { replyTo: extra.replyTo } : {}) });
  }
  async function notify(type, { subject, message, link, attachments }) {
    const n = await store.get('notifications', type);
    if (n?.on === false) return;
    const to = n?.recipients?.length ? n.recipients : [DEFAULT_RECIPIENT], base = (await ctx.settings()).adminUrl;
    const m = renderEmail({ subject, message: message + (link && base ? `\n\n[button: Open the admin panel](${base}/${link})` : ''), style: 'branded' }, {}, { brand: { ...(await brand()), siteUrl: base || undefined }, footer: `${esc(NOTIFICATIONS[type]?.[0] || 'System')} alert from the CEI admin panel. Change who gets these in Notifications.` });
    for (const r of to) await enqueue({ use: 'system', kind: type, to: r, ...m, ...(attachments ? { attachments } : {}) });
  }

  // ---- Unsubscribing and suppression --------------------------------------------------------
  const suppressed = async (email, list) => { const s = await store.get('suppressions', email); return !!s && (s.scope === 'all' || s.scope === list); };
  const unsubUrl = async (token, slug) => `${(await ctx.settings()).adminUrl}/${slug ? `l/${slug}?t=` : 'u/'}${token}`;
  async function unsubscribe(email, { how = 'form', list, tag, quiet } = {}) {
    email = cleanEmail(email);
    const rows = await store.all('contacts', { email });
    if (tag) { // a custom link that only leaves one topic
      for (const c of rows) await store.update('contacts', c.id, { tags: (c.tags || []).filter((t) => t !== tag), optedOut: [...new Set([...(c.optedOut || []), tag])] });
      return { changed: rows.length > 0, tag };
    }
    const already = await suppressed(email, 'newsletter') && await suppressed(email, 'cold');
    if (already && !rows.some((c) => c.status === 'active')) return { changed: false };
    const prev = await store.get('suppressions', email);
    if (prev) await store.update('suppressions', email, { scope: 'all', reason: how, at: iso() }); else await store.insert('suppressions', { id: email, scope: 'all', reason: how, at: iso() });
    for (const c of rows) if (c.status === 'active') await store.update('contacts', c.id, { status: 'unsubscribed', unsubscribedAt: iso(), how });
    const c = rows.find((x) => x.list === (list || 'newsletter')) || rows[0];
    for (const s of await store.all('sends', { email, status: 'queued' })) await store.update('sends', s.id, { status: 'skipped', error: 'Unsubscribed' });
    // Only people who were on a list get the goodbye email, so the form can't be used to mail strangers.
    if (rows.length && !quiet) { await automated('newsletter-unsubscribe', email, contactVars(c)); await notify('unsubscribed', { subject: `${email} unsubscribed`, message: `**${email}** left the ${LISTS[c.list].toLowerCase()} list.`, link: `#/${c.list}` }); }
    return { changed: true };
  }

  // ---- Campaigns ----------------------------------------------------------------------------
  const overlap = (a, b) => (a || []).some((x) => (b || []).includes(x));
  // Which message a person gets: one whose tags match theirs, or a random one.
  function chooseContent(contents, contact, pick, rnd = ctx.random) {
    const any = (l) => l[Math.floor(rnd() * l.length)];
    if (pick !== 'tags') return any(contents);
    const hit = contents.filter((c) => overlap(c.tags, contact.tags)), open = contents.filter((c) => !c.tags?.length);
    return any(hit.length ? hit : open.length ? open : contents);
  }
  async function audience(campaign) {
    const a = campaign.audience || {}, seen = new Set();
    let rows = await store.all('contacts', { list: campaign.list, status: 'active' });
    const sup = new Set((await store.all('suppressions')).filter((s) => s.scope === 'all' || s.scope === campaign.list).map((s) => s.id));
    rows = rows.filter((c) => {
      if (!isEmail(c.email) || sup.has(c.email) || seen.has(c.email)) return false;
      if (a.tags?.length && !(a.match === 'all' ? a.tags.every((t) => c.tags?.includes(t)) : overlap(a.tags, c.tags))) return false;
      if (overlap(a.exclude, c.tags) || overlap(a.tags, c.optedOut)) return false;
      if (a.customers === 'only' && !c.customer) return false;
      if (a.customers === 'not' && c.customer) return false;
      seen.add(c.email); return true;
    });
    if (a.sample > 0 && a.sample < rows.length) { for (let i = rows.length - 1; i > 0; i--) { const j = Math.floor(ctx.random() * (i + 1)); [rows[i], rows[j]] = [rows[j], rows[i]]; } rows = rows.slice(0, a.sample); }
    return rows;
  }
  async function preflight(campaign) {
    const problems = [], st = await ctx.settings();
    const contents = (await Promise.all((campaign.contentIds || []).map((id) => store.get('content', id)))).filter((c) => c && c.list === campaign.list);
    if (!contents.length) problems.push('Pick at least one message from the content bank.');
    const senders = await sendersFor(campaign.list, campaign.senderIds);
    if (!senders.length) problems.push(`No active sending email is allowed to send ${LISTS[campaign.list].toLowerCase()} emails. Set one up in Emails.`);
    else if (!senders.some((s) => s.keyIds?.length)) problems.push('The chosen sending emails have no API key yet.');
    if (!st.postalAddress) problems.push('Add your postal address in Emails. U.S. law (CAN-SPAM) requires it in every marketing email.');
    if (!st.adminUrl) problems.push('Set the admin panel address in Emails so unsubscribe links work.');
    for (const f of campaign.followups || []) if (!(await store.get('content', f.contentId))) problems.push('A follow-up has no message.');
    const people = await audience(campaign);
    if (!people.length) problems.push('Nobody on the list matches this audience.');
    const perDay = (await Promise.all(senders.map(senderState))).reduce((n, s) => n + s.allowance, 0);
    return { problems, people, contents, senders, perDay };
  }
  async function launch(id, when) {
    const c = await store.get('campaigns', id) || fail(404, 'Campaign not found.');
    if (!['draft', 'scheduled'].includes(c.status)) fail(409, 'This campaign has already started.');
    if (when && new Date(when) > now()) return store.update('campaigns', id, { status: 'scheduled', scheduledAt: new Date(when).toISOString() });
    const { problems, people, contents } = await preflight(c);
    if (problems.length) fail(422, problems.join(' '), { problems });
    await store.update('campaigns', id, { status: 'preparing', startedAt: iso() });
    await store.batch(async () => {
      for (const p of people) await store.insert('sends', { campaignId: id, list: c.list, contactId: p.id, email: p.email, contentId: chooseContent(contents, p, c.pick).id, step: 0, status: 'queued', due: iso(), token: randomToken(15) });
    });
    return store.update('campaigns', id, { status: 'sending', total: people.length });
  }

  async function buildMessage(send, contact, content, sender, prev, st) {
    const base = st.adminUrl, unsub = await unsubUrl(send.token, content.unsubSlug);
    const vars = contactVars(contact, { unsubscribe_url: unsub, sender_name: sender.name });
    const footer = [st.footerText && esc(st.footerText), esc(st.brandName), esc(st.postalAddress), `<a href="${esc(unsub)}" style="color:#566074">Unsubscribe</a>`].filter(Boolean).join('<br>');
    const threaded = send.step > 0 && prev?.subject && !content.subject;
    const m = renderEmail({ ...content, subject: threaded ? 'Re: ' + prev.subject.replace(/^(re:\s*)+/i, '') : content.subject }, vars, { footer, brand: { name: st.brandName, siteUrl: st.siteUrl }, style: send.list === 'cold' ? 'plain' : 'branded' });
    if (st.trackClicks) {
      const urls = [...new Set([...m.html.matchAll(/<a\b[^>]*?href="(https?:[^"]+)"/g)].map((x) => x[1]))].filter((u) => !u.startsWith(esc(base + '/')));
      for (const u of urls) { const real = u.replace(/&amp;/g, '&').replace(/&#39;/g, "'"), sig = await hmac(ctx.secret, send.token + real); m.html = m.html.split(`href="${u}"`).join(`href="${esc(`${base}/c/${send.token}?u=${encodeURIComponent(real)}&s=${sig}`)}"`); }
    }
    if (st.trackOpens) m.html = m.html.replace('</body>', `<img src="${esc(base)}/o/${send.token}.gif" width="1" height="1" alt="" style="display:block;border:0"></body>`);
    const domain = sender.email.split('@')[1], messageId = `<${send.token}@${domain}>`;
    return { ...m, to: contact.email, toName: fullName(contact), replyTo: sender.replyTo, messageId, inReplyTo: send.step > 0 ? prev?.messageId : undefined, headers: { 'List-Unsubscribe': `<${base}/u/${send.token}>`, 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' } };
  }

  async function sendOne(send, campaign, sender, st) {
    const contact = await store.get('contacts', send.contactId), content = await store.get('content', send.contentId);
    const skip = !contact ? 'Contact was deleted' : contact.status !== 'active' ? 'No longer active' : await suppressed(send.email, send.list) ? 'Unsubscribed' : !content ? 'Message was deleted'
      : send.step > 0 && await store.one('sends', { campaignId: send.campaignId, contactId: send.contactId, replied: true }) ? 'Already replied'
        : send.step > 0 && campaign.stopOnSale !== false && await store.one('sends', { campaignId: send.campaignId, contactId: send.contactId, converted: true }) ? 'Already bought' : '';
    if (skip) { await store.update('sends', send.id, { status: 'skipped', error: skip }); return false; }
    const prev = send.step > 0 ? await store.one('sends', { campaignId: send.campaignId, contactId: send.contactId, step: send.step - 1 }) : null;
    const msg = await buildMessage(send, contact, content, sender, prev, st);
    // Marked before the request goes out: after a crash a message is reported as uncertain, never sent twice.
    await store.update('sends', send.id, { status: 'sending', senderId: sender.id, messageId: msg.messageId, subject: msg.subject });
    try { const r = await sendVia(sender, msg); await store.update('sends', send.id, { status: 'sent', sentAt: iso(), providerId: r.id, error: '', ...(r.messageId ? { messageId: r.messageId } : {}) }); }
    catch (e) {
      if (e.kind === 'nokey') { await store.update('sends', send.id, { status: 'queued', due: new Date(+now() + 15 * 6e4).toISOString(), error: oneLine(e.message, 300) }); return false; }
      await store.update('sends', send.id, { status: 'failed', error: oneLine(e.message, 300) });
      if (e.kind === 'recipient') await bounce(send.email, e.message, 'bounced');
      return false;
    }
    await countSend(sender);
    const f = (campaign.followups || [])[send.step];
    if (f) await store.insert('sends', { campaignId: campaign.id, list: campaign.list, contactId: contact.id, email: contact.email, contentId: f.contentId, senderId: sender.id, step: send.step + 1, status: 'queued', due: addDays(iso(), f.days || 3), token: randomToken(15) });
    return true;
  }

  // Shares the due emails out over the addresses that still have room today.
  async function pump() {
    const st = await ctx.settings();
    for (const c of await store.all('campaigns', { status: 'scheduled', scheduledAt: { lte: iso() } })) {
      try { await launch(c.id); } catch (e) { await store.update('campaigns', c.id, { status: 'draft', error: oneLine(e.message, 400) }); await notify('campaign_done', { subject: `“${c.name}” could not start`, message: `The scheduled campaign **${c.name}** did not start.\n\n> ${oneLine(e.message, 400)}`, link: `#/${c.list}` }); }
    }
    for (const c of await store.all('campaigns', { status: 'sending' })) {
      const pool = (await sendersFor(c.list, c.senderIds)).filter((s) => s.keyIds?.length), room = [];
      for (const s of pool) {
        const state = await senderState(s), gap = s.gapSeconds ?? 60;
        const ready = !s.lastSent || +now() - s.lastSent >= gap * 1000;
        // One email per gap. Without a gap, a small group each round.
        room.push({ s, left: ready ? Math.min(state.left, gap ? 1 : 20) : 0, share: state.left / (state.allowance || 1) });
      }
      const n = room.reduce((a, r) => a + r.left, 0);
      const { rows, total } = await store.find('sends', { where: { campaignId: c.id, status: 'queued', due: { lte: iso() } }, sort: 'due', limit: Math.max(1, n * 3) });
      if (!total && !(await store.count('sends', { campaignId: c.id, status: { in: ['queued', 'sending'] } }))) {
        await store.update('campaigns', c.id, { status: 'done', doneAt: iso() });
        const x = await stats(c.id); await notify('campaign_done', { subject: `“${c.name}” is finished`, message: `**${c.name}** has been sent.\n\n- Sent: ${x.sent}\n- Failed: ${x.failed}\n- Replies: ${x.replied}`, link: `#/${c.list}` });
        continue;
      }
      for (const send of rows) {
        // A follow-up comes from the address that started the conversation, unless that address is gone.
        const own = send.step > 0 && pool.some((s) => s.id === send.senderId) ? room.filter((r) => r.s.id === send.senderId) : room;
        const r = own.filter((x) => x.left > 0).sort((a, b) => b.share - a.share)[0];
        if (!r) continue;
        if (await sendOne(send, c, r.s, st)) r.left--;
      }
    }
  }
  async function stats(campaignId) {
    const n = (w) => store.count('sends', { campaignId, ...w });
    const [sent, queued, failed, skipped, opened, clicked, replied, bounced, unsubscribed, converted] = await Promise.all([n({ status: 'sent' }), n({ status: { in: ['queued', 'sending'] } }), n({ status: 'failed' }), n({ status: 'skipped' }), n({ opened: true }), n({ clicked: true }), n({ replied: true }), n({ bounced: true }), n({ unsubscribed: true }), n({ converted: true })]);
    return { sent, queued, failed, skipped, opened, clicked, replied, bounced, unsubscribed, converted };
  }

  // ---- What comes back ------------------------------------------------------------------------
  async function track(kind, token, extra = {}) {
    const s = await store.one('sends', { token }); if (!s) return null;
    if (kind === 'open') await store.update('sends', s.id, { opened: true, opens: (s.opens || 0) + 1 });
    if (kind === 'click') await store.update('sends', s.id, { clicked: true, opened: true, clicks: (s.clicks || 0) + 1, lastClick: extra.url });
    return s;
  }
  async function clickTarget(token, url, sig) { const u = safeUrl(url); if (!u || !sameText(sig, await hmac(ctx.secret, token + url))) return null; await track('click', token, { url: u }); return u; }
  async function byToken(token) { const s = await store.one('sends', { token }); if (s) return { email: s.email, send: s, list: s.list }; const c = await store.one('contacts', { token }); return c ? { email: c.email, list: c.list, contact: c } : null; }
  async function bounce(email, reason, status = 'bounced') {
    email = cleanEmail(email);
    const last = (await store.find('sends', { where: { email, status: 'sent' }, sort: 'sentAt', desc: true, limit: 1 })).rows[0];
    if (last) await store.update('sends', last.id, status === 'complained' ? { complained: true } : { bounced: true, error: oneLine(reason, 300) });
    for (const c of await store.all('contacts', { email, status: 'active' })) await store.update('contacts', c.id, { status, how: oneLine(reason, 200) });
    if (!(await store.get('suppressions', email))) await store.insert('suppressions', { id: email, scope: 'all', reason: status, at: iso() });
    for (const s of await store.all('sends', { email, status: 'queued' })) await store.update('sends', s.id, { status: 'skipped', error: status });
  }
  // An email that arrived in a watched inbox (IMAP) or through a provider's inbound webhook.
  async function receive(m) {
    const from = cleanEmail(m.from), subject = oneLine(m.subject, 300), body = text(m.text || htmlToText(m.html || ''), 50000);
    if (m.messageId && await store.one('inbox', { messageId: m.messageId })) return null;
    if (/^(mailer-daemon|postmaster)@/i.test(from) || m.report) {
      const hit = body.match(/(?:Final|Original)-Recipient:\s*(?:rfc822;)?\s*<?([^\s<>]+@[^\s<>]+)/i) || body.match(/<([^\s<>]+@[^\s<>]+)>/);
      const hard = /\b5\.\d+\.\d+\b|\b55\d\b|user unknown|does not exist|no such user/i.test(body);
      if (hit && hard) await bounce(hit[1], subject); return { bounce: hit?.[1] };
    }
    const refs = [m.inReplyTo, ...(Array.isArray(m.references) ? m.references : String(m.references || '').split(/\s+/))].filter(Boolean);
    let send = null;
    for (const r of refs) if ((send = await store.one('sends', { messageId: r }))) break;
    if (!send) send = (await store.find('sends', { where: { email: from, status: 'sent' }, sort: 'sentAt', desc: true, limit: 1 })).rows[0] || null;
    if (!send) return null; // not an answer to something we sent; it stays in the mailbox only
    const auto = !!m.auto || /^(automatic reply|auto(?:matic)?[- ]?(?:reply|response)|out of (?:the )?office)/i.test(subject);
    const own = body.split(/\n(?:On .{5,200}wrote:|-{2,}\s*Original Message|From: )/)[0].trim();
    const row = await store.insert('inbox', { list: send.list, campaignId: send.campaignId, sendId: send.id, contactId: send.contactId, senderId: m.senderId || send.senderId, from, subject, text: own || body, messageId: m.messageId || newId(), at: m.at || iso(), auto, status: 'new' });
    if (auto) return row;
    for (const s of await store.all('sends', { campaignId: send.campaignId, contactId: send.contactId, status: 'queued' })) await store.update('sends', s.id, { status: 'skipped', error: 'Replied' });
    await store.update('sends', send.id, { replied: true });
    const c = await store.get('contacts', send.contactId); if (c) await store.update('contacts', c.id, { replied: true, lastReply: iso() });
    if (/^\s*(?:please\s+)?(?:unsubscribe|remove me|stop|opt[- ]?out)\b[^\n]{0,40}$/im.test(own.split('\n')[0] || '')) { await store.update('sends', send.id, { unsubscribed: true }); await unsubscribe(send.email, { how: 'reply', list: send.list }); }
    const camp = await store.get('campaigns', send.campaignId);
    await notify('new_reply', { subject: `${from} replied to “${camp?.name || 'a campaign'}”`, message: `**${from}** answered:\n\n${(own || body).slice(0, 1500).split('\n').map((l) => '> ' + l).join('\n')}`, link: `#/${send.list}/inbox` });
    return row;
  }
  // A sale from someone we emailed: they came back as a customer.
  async function converted(email) {
    for (const c of await store.all('contacts', { email })) if (!c.customer) await store.update('contacts', c.id, { customer: true });
    const { rows } = await store.find('sends', { where: { email, status: 'sent', sentAt: { gte: addDays(iso(), -90) } }, sort: 'sentAt', desc: true, limit: 1 });
    if (!rows[0]) return null;
    await store.update('sends', rows[0].id, { converted: true });
    return rows[0];
  }
  return { senderState, dailyAllowance, sendersFor, sendVia, countSend, enqueue, flushOutbox, automated, notify, unsubscribe, unsubUrl, suppressed, chooseContent, audience, preflight, launch, pump, stats, track, clickTarget, byToken, bounce, receive, converted, buildMessage, brand };
}
