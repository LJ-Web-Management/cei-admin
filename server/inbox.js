// Watches the inboxes of sending emails for replies and bounces.
import { ImapFlow } from 'imapflow';
import { simpleParser } from 'mailparser';
export function inboxWatcher({ store, vault, app, log = console }) {
  const busy = new Set();
  async function check(s) {
    if (busy.has(s.id)) return; busy.add(s.id);
    const key = await store.get('keys', s.imap.keyId); let c, lock;
    try {
      if (!key) throw new Error('The inbox key was deleted.');
      c = new ImapFlow({ host: s.imap.host, port: s.imap.port, secure: s.imap.port === 993, auth: { user: s.imap.user, pass: await vault.open(key.secret) }, logger: false, connectionTimeout: 20000, socketTimeout: 60000, ...(process.env.IMAP_INSECURE_TEST ? { tls: { rejectUnauthorized: false } } : {}) });
      c.on('error', () => {}); await c.connect(); lock = await c.getMailboxLock('INBOX');
      const id = `imap:${s.id}`, seen = await store.get('counters', id), valid = String(c.mailbox.uidValidity); let last = seen?.valid === valid ? seen.uid : 0;
      const uids = (last ? await c.search({ uid: `${last + 1}:*` }, { uid: true }) : await c.search({ since: new Date(Date.now() - 3 * 864e5) }, { uid: true })) || [];
      for (const uid of uids.filter((u) => u > last).slice(0, 200)) {
        const m = await c.fetchOne(String(uid), { source: { maxLength: 2 * 1048576 } }, { uid: true });
        if (m?.source) {
          const p = await simpleParser(m.source), h = (k) => String(p.headers.get(k) || '');
          await app.mail.receive({ from: p.from?.value?.[0]?.address || '', subject: p.subject || '', text: p.text || '', html: p.html || '', messageId: p.messageId, inReplyTo: p.inReplyTo, references: p.references, at: p.date?.toISOString(), senderId: s.id, auto: /auto-(replied|generated)/i.test(h('auto-submitted')) || /auto_reply|bulk/i.test(h('precedence')) || !!h('x-autoreply'), report: /report/i.test(h('content-type')) });
        }
        last = Math.max(last, uid); if (await store.get('counters', id)) await store.update('counters', id, { valid, uid: last }); else await store.insert('counters', { id, valid, uid: last });
      }
      if (!last && c.mailbox.uidNext > 1 && !seen) await store.insert('counters', { id, valid, uid: c.mailbox.uidNext - 1 });
      await store.update('senders', s.id, { inboxChecked: new Date().toISOString(), inboxError: '' });
    } catch (e) { const why = e.authenticationFailed ? 'The inbox refused the username or password.' : String(e.responseText || e.message).slice(0, 200); await store.update('senders', s.id, { inboxError: why }); log.warn(`Inbox ${s.id}: ${why}`); }
    finally { lock?.release(); try { await c?.logout(); } catch { c?.close(); } busy.delete(s.id); }
  }
  return { check, async poll() { await Promise.all((await store.all('senders', { active: true })).filter((s) => s.imap?.on).map(check)); } };
}
