// Sends one email through one provider key. Errors carry a kind that decides what happens next:
// auth, quota, rate, temp, rejected -> try the backup key; recipient -> bad address; unknown -> may have been sent, never repeat.
import nodemailer from 'nodemailer';
const err = (kind, message) => Object.assign(new Error(message), { kind });
const b64 = (b) => Buffer.from(b).toString('base64');
const clean = (s) => String(s || '').replace(/[\r\n"]+/g, ' ').trim();
const address = (name, email) => (clean(name) ? `"${clean(name)}" <${email}>` : email);
const BAD_TO = /(invalid|unknown|nonexistent|inactive|not a valid)[^.]{0,40}(recipient|\bto\b|mailbox|user)|(recipient|\bto\b field|to address|mailbox)[^.]{0,60}(invalid|inactive|not valid|does not exist|rejected|suppress)|no such user|user unknown/i;

export function mailer({ files, fetch = globalThis.fetch, base = {} }) {
  const url = (host, path) => (base[host] || `https://${host}`) + path;
  async function post(host, path, headers, body) {
    let r; try { r = await fetch(url(host, path), { method: 'POST', headers, body, signal: AbortSignal.timeout(45000) }); }
    catch (e) { const c = e.cause?.code; throw err(['ECONNREFUSED', 'ENOTFOUND', 'EAI_AGAIN'].includes(c) ? 'temp' : 'unknown', `No answer from ${host}.`); }
    const raw = await r.text(); let j = {}; try { j = JSON.parse(raw); } catch { /* plain text */ }
    if (r.ok) return { j, headers: r.headers };
    const why = j.message || j.Message || j.errors?.[0]?.message || j.error?.message || raw.slice(0, 200) || `HTTP ${r.status}`, msg = `${host}: ${why}`;
    if (r.status === 401) throw err('auth', msg);
    if (r.status === 402 || /quota|credits|limit (?:has been )?(?:reached|exceeded)|daily.*limit|monthly/i.test(why)) throw err('quota', msg);
    if (r.status === 429) throw err('rate', msg); if (r.status >= 500) throw err('temp', msg);
    if (r.status === 403) throw err('auth', msg);
    if (BAD_TO.test(why) || [300, 406].includes(j.ErrorCode)) throw err('recipient', msg);
    throw err('rejected', msg);
  }
  const smtp = new Map();
  return {
    close() { for (const x of smtp.values()) x.close(); smtp.clear(); },
    async send({ provider, config, secret, sender, msg }) {
      const att = await Promise.all((msg.attachments || []).map(async (a) => ({ name: a.name, type: a.type, data: await files.readJob(a.job, a.name) })));
      const headers = { ...(msg.headers || {}), ...(msg.inReplyTo ? { 'In-Reply-To': msg.inReplyTo, References: msg.inReplyTo } : {}) }, from = address(sender.name, sender.email), to = address(msg.toName, msg.to), json = { 'content-type': 'application/json' };
      if (provider === 'resend') { const { j } = await post('api.resend.com', '/emails', { ...json, authorization: `Bearer ${secret}` }, JSON.stringify({ from, to: [msg.to], subject: msg.subject, html: msg.html, text: msg.text, ...(msg.replyTo ? { reply_to: msg.replyTo } : {}), headers: { ...headers, ...(msg.messageId ? { 'Message-ID': msg.messageId } : {}) }, ...(att.length ? { attachments: att.map((a) => ({ filename: a.name, content: b64(a.data) })) } : {}) })); return { id: j.id }; }
      if (provider === 'sendgrid') { const r = await post('api.sendgrid.com', '/v3/mail/send', { ...json, authorization: `Bearer ${secret}` }, JSON.stringify({ personalizations: [{ to: [{ email: msg.to, ...(msg.toName ? { name: clean(msg.toName) } : {}) }] }], from: { email: sender.email, ...(sender.name ? { name: sender.name } : {}) }, ...(msg.replyTo ? { reply_to: { email: msg.replyTo } } : {}), subject: msg.subject, content: [{ type: 'text/plain', value: msg.text || ' ' }, { type: 'text/html', value: msg.html }], headers: { ...headers, ...(msg.messageId ? { 'Message-ID': msg.messageId } : {}) }, tracking_settings: { click_tracking: { enable: false }, open_tracking: { enable: false } }, ...(att.length ? { attachments: att.map((a) => ({ filename: a.name, type: a.type, content: b64(a.data) })) } : {}) })); return { id: r.headers.get('x-message-id') }; }
      if (provider === 'postmark') { const { j } = await post('api.postmarkapp.com', '/email', { ...json, accept: 'application/json', 'x-postmark-server-token': secret }, JSON.stringify({ From: from, To: to, Subject: msg.subject, HtmlBody: msg.html, TextBody: msg.text, ...(msg.replyTo ? { ReplyTo: msg.replyTo } : {}), ...(config.stream ? { MessageStream: config.stream } : {}), TrackOpens: false, TrackLinks: 'None', Headers: [...Object.entries(headers), ...(msg.messageId ? [['Message-ID', msg.messageId], ['X-PM-KeepID', 'true']] : [])].map(([Name, Value]) => ({ Name, Value })), ...(att.length ? { Attachments: att.map((a) => ({ Name: a.name, ContentType: a.type, Content: b64(a.data) })) } : {}) })); return { id: j.MessageID }; }
      if (provider === 'mailgun') {
        const f = new FormData(); f.append('from', from); f.append('to', to); f.append('subject', msg.subject); f.append('html', msg.html); f.append('text', msg.text || ''); f.append('o:tracking', 'no'); if (msg.replyTo) f.append('h:Reply-To', msg.replyTo); if (msg.messageId) f.append('h:Message-Id', msg.messageId); for (const [k, v] of Object.entries(headers)) f.append('h:' + k, v); for (const a of att) f.append('attachment', new Blob([a.data], { type: a.type }), a.name);
        const { j } = await post(/^eu$/i.test(config.region) ? 'api.eu.mailgun.net' : 'api.mailgun.net', `/v3/${encodeURIComponent(config.domain)}/messages`, { authorization: `Basic ${b64('api:' + secret)}` }, f); return { id: j.id };
      }
      if (provider === 'smtp') {
        const port = Number(config.port) || 587, k = [config.host, port, config.user, secret].join('|');
        if (!smtp.has(k)) { if (smtp.size > 20) { for (const x of smtp.values()) x.close(); smtp.clear(); } smtp.set(k, nodemailer.createTransport({ host: config.host, port, secure: port === 465, requireTLS: port !== 465 && !base.smtpPlain, auth: { user: config.user, pass: secret }, pool: true, maxConnections: 2, connectionTimeout: 20000, greetingTimeout: 20000, socketTimeout: 60000, disableFileAccess: true, disableUrlAccess: true })); }
        try {
          const info = await smtp.get(k).sendMail({ from: { name: clean(sender.name), address: sender.email }, to: { name: clean(msg.toName), address: msg.to }, subject: msg.subject, html: msg.html, text: msg.text, replyTo: msg.replyTo || undefined, messageId: msg.messageId, inReplyTo: msg.inReplyTo, references: msg.inReplyTo, headers: msg.headers, attachments: att.map((a) => ({ filename: a.name, content: a.data, contentType: a.type })) });
          // Amazon SES gives every message its own Message-ID, and replies quote that one.
          const ses = /email-smtp\.([\w-]+)\.amazonaws\.com$/i.exec(config.host), id = ses && /^250 Ok ([\w-]+)/i.exec(info.response || '')?.[1];
          return { id: id || info.messageId, ...(id ? { messageId: `<${id}@${ses[1] === 'us-east-1' ? 'email' : ses[1]}.amazonses.com>` } : {}) };
        } catch (e) {
          const m = `${config.host}: ${clean(e.response || e.message).slice(0, 300)}`, c = e.responseCode || 0;
          if (e.code === 'EAUTH' || c === 535 || c === 530) throw err('auth', m);
          if (c === 454 || /quota|limit exceeded|too many/i.test(e.response || '')) throw err('quota', m);
          if (c >= 550 && c <= 553 && e.command === 'RCPT TO' && !/relay|policy|spam|blocked|verified/i.test(e.response || '')) throw err('recipient', m);
          if (c >= 500) throw err('rejected', m); if (c >= 400) throw err('temp', m);
          throw err(['ECONNECTION', 'EDNS', 'ETLS'].includes(e.code) || ['CONN'].includes(e.command) ? 'temp' : 'unknown', m);
        }
      }
      throw err('auth', 'Unknown provider.');
    }
  };
}
