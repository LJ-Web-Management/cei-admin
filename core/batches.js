// AI changes: a bot sends a batch of operations; nothing happens until a person approves them.
import { fail, oneLine, text, safeUrl } from './util.js';
import { can, need, SECTIONS } from './permissions.js';
import { LINKHUB_SITES, NETWORKS } from './defaults.js';

export const BATCH_RESOURCES = ['templates', 'heroes', 'popups', 'content', 'campaigns', 'contacts', 'customers', 'sales', 'unsublinks', 'courses', 'linkhub', 'settings'];
const HERO_SETTINGS = ['heroHeadline', 'heroSubhead', 'heroTimeZone'];
const OPS = ['create', 'update', 'enable', 'disable', 'delete', 'import'];

export function cleanLinks(d) {
  const url = (u, what) => safeUrl(u) || fail(422, `${what} needs a full https:// address.`);
  const icon = (v) => { v = oneLine(v, 300); return (/^https:\/\//i.test(v) ? safeUrl(v) : /^[a-z0-9_-][a-z0-9_.\/-]*\.(png|svg|jpe?g|webp|gif)$/i.test(v) && !v.includes('..') ? v : '') || ''; };
  if (!Array.isArray(d?.sections)) fail(422, 'The links need a list of categories.');
  const sections = d.sections.map((s) => ({ title: oneLine(s.title, 120) || fail(422, 'Every category needs a name.'), links: (s.links || []).map((l) => { const title = oneLine(l.title, 200) || fail(422, 'Every link needs a title.'), i = icon(l.icon), sub = oneLine(l.subtitle, 200); return { title, ...(sub ? { subtitle: sub } : {}), url: url(l.url, `“${title}”`), ...(i ? { icon: i } : {}) }; }) }));
  if (!sections.some((s) => s.links.length)) fail(422, 'Keep at least one link, or the page would be empty.');
  return { sections, social: (d.social || []).map((s) => ({ network: NETWORKS[s.network] ? s.network : fail(422, 'Choose a network for every social button.'), url: url(s.url, NETWORKS[s.network]) })) };
}

export function batches(ctx, res, mail, linkhub, saveSettings) {
  const { store } = ctx;
  const section = (op, old) => (op.resource === 'linkhub' ? 'linkhub' : op.resource === 'settings' ? 'hero' : res.sectionFor(op.resource, op.data, old));
  const fill = (v, made) => (typeof v === 'string' && v.startsWith('$ref:') ? made[v.slice(5)] ?? fail(422, `Nothing was created as “${v.slice(5)}”. Approve that change first.`) : Array.isArray(v) ? v.map((x) => fill(x, made)) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, fill(x, made)])) : v);

  // Checks one operation the way it will be checked again when it is applied, and records what it would change.
  async function plan(raw, bot, refs) {
    const op = { op: raw?.op, resource: raw?.resource, id: raw?.id ? oneLine(raw.id, 100) : undefined, data: raw?.data, ref: raw?.ref ? oneLine(raw.ref, 40) : undefined, note: oneLine(raw?.note, 500), status: 'pending' };
    if (!OPS.includes(op.op)) fail(422, `op must be one of: ${OPS.join(', ')}.`);
    if (!BATCH_RESOURCES.includes(op.resource)) fail(422, `resource must be one of: ${BATCH_RESOURCES.join(', ')}.`);
    if (op.resource === 'linkhub') {
      need(bot, 'linkhub'); if (op.op !== 'update') fail(422, 'Linkhub pages can only be updated.');
      const site = LINKHUB_SITES.find((s) => s.file === op.id) || fail(422, `id must be one of: ${LINKHUB_SITES.map((s) => s.file).join(', ')}.`);
      op.data = cleanLinks(op.data); const cur = await linkhub.read(site.file); op.before = cur.data; op.sha = cur.sha; op.title = site.name; op.section = 'linkhub'; return op;
    }
    if (op.resource === 'settings') {
      need(bot, 'hero'); if (op.op !== 'update') fail(422, 'Settings can only be updated.');
      op.data = Object.fromEntries(Object.entries(op.data || {}).filter(([k]) => HERO_SETTINGS.includes(k))); if (!Object.keys(op.data).length) fail(422, `You can set: ${HERO_SETTINGS.join(', ')}.`);
      const s = await ctx.settings(); op.before = Object.fromEntries(Object.keys(op.data).map((k) => [k, s[k]])); op.title = 'Homepage hero text'; op.section = 'hero'; return op;
    }
    const d = res.def(op.resource), old = ['create', 'import'].includes(op.op) ? null : await store.get(res.coll(op.resource), op.id || '') || fail(404, `No ${d.label} has the id “${op.id || ''}”.`);
    op.section = section(op, old); need(bot, op.section);
    if (op.op === 'import') { if (!d.importable) fail(422, `${op.resource} can’t be imported.`); const rows = op.data?.rows; if (!Array.isArray(rows) || !rows.length || rows.length > 5000) fail(422, 'Send data.rows with 1 to 5,000 rows.'); op.title = `${rows.length} rows into ${op.resource}`; return op; }
    if (op.op === 'enable' || op.op === 'disable') { if (!d.toggle) fail(422, `A ${d.label} can’t be turned on or off.`); op.data = { [d.toggle]: op.op === 'enable' }; op.before = { [d.toggle]: !!old[d.toggle] }; }
    if (op.op === 'delete') { op.before = res.view(op.resource, old); delete op.data; }
    else {
      if (!op.data || typeof op.data !== 'object') fail(422, 'Send the fields in data.');
      const clean = await res.check(op.resource, op.data, old, bot);
      if (op.op === 'update') { const keys = Object.keys(op.data).filter((k) => k in clean); if (!keys.length) fail(422, 'None of those fields can be changed.'); op.data = Object.fromEntries(keys.map((k) => [k, clean[k]])); op.before = Object.fromEntries(keys.map((k) => [k, old[k]])); } else if (op.op === 'create') op.data = clean;
    }
    for (const r of JSON.stringify(op.data || {}).matchAll(/"\$ref:([^"]+)"/g)) if (!refs.has(r[1])) fail(422, `“$ref:${r[1]}” must point to an earlier create in this batch.`);
    op.title = oneLine(d.title(old || op.data), 160); if (old) op.seen = old.updated || old.created;
    if (op.ref) { if (op.op !== 'create') fail(422, 'Only a create can have a ref.'); refs.add(op.ref); }
    return op;
  }
  async function submit(body, bot) {
    const list = body?.operations; if (!Array.isArray(list) || !list.length) fail(422, 'Send at least one operation in “operations”.'); if (list.length > 200) fail(422, 'Send up to 200 operations in a batch.');
    const ops = [], errors = [], refs = new Set();
    for (let i = 0; i < list.length; i++) { try { ops.push(await plan(list[i], bot, refs)); } catch (e) { if (!e.status) throw e; errors.push({ operation: i, error: e.message }); } }
    if (errors.length) fail(422, 'Nothing was submitted. Fix these operations and send the batch again.', { errors });
    const row = await store.insert('changes', { title: oneLine(body.title, 160) || `${ops.length} ${ops.length === 1 ? 'change' : 'changes'}`, note: text(body.note, 4000), by: bot.username, status: 'pending', ops });
    await mail.notify('change_request', { subject: `Review: ${row.title}`, message: `**${bot.username}** sent ${ops.length} ${ops.length === 1 ? 'change' : 'changes'} for approval: **${row.title}**\n\n${ops.slice(0, 20).map((o) => `- ${o.op} ${o.resource}: ${o.title}`).join('\n')}`, link: `#/changes/${row.id}` });
    return summary(row);
  }
  async function apply(op, made, actor) {
    need(actor, op.section);
    if (op.resource === 'linkhub') { const r = await linkhub.write(op.id, op.data, op.sha, op.note || 'AI change approved', actor); return { id: op.id, commit: r.commit }; }
    if (op.resource === 'settings') { await saveSettings(op.data, actor); return {}; }
    const data = fill(op.data, made);
    if (op.op === 'import') return res.importRows(op.resource, data.rows, data.common || (data.list ? { list: data.list } : {}), actor);
    if (op.op === 'create') return { id: (await res.create(op.resource, data, actor)).id };
    if (op.op === 'delete') { await res.remove(op.resource, op.id, actor); return { id: op.id }; }
    return { id: (await res.update(op.resource, op.id, data, actor)).id };
  }
  const working = new Set();
  async function decide(id, { approve = [], reject = [], force }, actor) {
    if (working.has(id)) fail(409, 'This batch is being applied right now.'); working.add(id);
    try {
      const b = await store.get('changes', id) || fail(404, 'That batch no longer exists.'), made = Object.fromEntries(b.ops.filter((o) => o.ref && o.result?.id).map((o) => [o.ref, o.result.id]));
      const pick = (v) => (v === 'all' ? b.ops.map((_, i) => i) : v).filter((i) => ['pending', 'failed'].includes(b.ops[i]?.status));
      const yes = pick(approve), no = pick(reject).filter((i) => !yes.includes(i)), stale = [];
      // A record someone has edited since the bot looked at it needs a second yes.
      if (!force) for (const i of yes) { const o = b.ops[i]; if (o.seen) { const cur = await store.get(res.coll(o.resource), o.id); if (cur && (cur.updated || cur.created) !== o.seen) stale.push(i); } }
      if (stale.length) fail(409, `${stale.length === 1 ? 'One record was' : `${stale.length} records were`} changed after this batch was sent: ${stale.map((i) => b.ops[i].title).join(', ')}. Apply anyway?`, { stale });
      for (const i of no) Object.assign(b.ops[i], { status: 'rejected', by: actor.username, at: ctx.now().toISOString() });
      for (const i of yes.sort((x, y) => x - y)) {
        const o = b.ops[i];
        try { o.result = await apply(o, made, actor); if (o.ref && o.result?.id) made[o.ref] = o.result.id; Object.assign(o, { status: 'applied', error: '', by: actor.username, at: ctx.now().toISOString() }); }
        catch (e) { Object.assign(o, { status: 'failed', error: oneLine(e.message, 400) }); }
      }
      const st = b.ops.map((o) => o.status), open = st.some((s) => s === 'pending' || s === 'failed');
      return store.update('changes', id, { ops: b.ops, status: open ? (st.some((s) => s !== 'pending') ? 'partly' : 'pending') : st.every((s) => s === 'rejected') ? 'rejected' : st.every((s) => s === 'applied') ? 'applied' : 'done', reviewedBy: actor.username, reviewedAt: ctx.now().toISOString() });
    } finally { working.delete(id); }
  }
  const summary = (b) => ({ id: b.id, title: b.title, status: b.status, submitted: b.created, operations: b.ops.map((o, i) => ({ operation: i, op: o.op, resource: o.resource, title: o.title, status: o.status, ...(o.result?.id ? { id: o.result.id } : {}), ...(o.error ? { error: o.error } : {}) })) });
  // What the reviewer sees. Operations outside their own sections are listed, but can't be opened or approved.
  const forReview = (b, actor) => ({ ...b, ops: b.ops.map((o) => (can(actor, o.section) ? o : { op: o.op, resource: o.resource, section: o.section, status: o.status, title: `Needs access to ${SECTIONS[o.section]}`, locked: true })) });
  return { submit, decide, summary, forReview };
}
