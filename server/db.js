// SQLite store. One table per collection: id, created and the record as JSON, with indexes on the fields we search by.
import { DatabaseSync } from 'node:sqlite';
import { newId } from '../core/util.js';
import { INDEXES } from '../core/defaults.js';

const safe = (n) => { if (!/^[a-zA-Z][a-zA-Z0-9_]*(\.[a-zA-Z][a-zA-Z0-9_]*)*$/.test(n)) throw new Error(`Bad field name: ${n}`); return n; };
const field = (f) => (f === 'id' || f === 'created' ? f : `json_extract(data,'$.${safe(f)}')`);
const val = (v) => (v === undefined ? null : typeof v === 'boolean' ? (v ? 1 : 0) : v);

export function openStore(file) {
  const db = new DatabaseSync(file);
  db.exec('PRAGMA journal_mode=WAL; PRAGMA synchronous=NORMAL; PRAGMA foreign_keys=OFF; PRAGMA busy_timeout=5000;');
  const known = new Set(), cache = new Map();
  const prep = (sql) => { let s = cache.get(sql); if (!s) { if (cache.size > 500) cache.clear(); cache.set(sql, s = db.prepare(sql)); } return s; };
  const t = (n) => {
    if (!known.has(n)) {
      db.exec(`CREATE TABLE IF NOT EXISTS "${safe(n)}" (id TEXT PRIMARY KEY, created TEXT NOT NULL, data TEXT NOT NULL) WITHOUT ROWID; CREATE INDEX IF NOT EXISTS "${n}_created" ON "${n}"(created);`);
      for (const f of INDEXES[n] || []) db.exec(`CREATE INDEX IF NOT EXISTS "${n}_${f}" ON "${n}"(${field(f)})`);
      known.add(n);
    }
    return `"${n}"`;
  };
  const row = (r) => (r ? { ...JSON.parse(r.data), id: r.id, created: r.created } : null);
  function filter(where = {}, search) {
    const sql = [], args = [];
    for (const [k, c] of Object.entries(where)) {
      const f = field(k);
      if (c && typeof c === 'object' && !Array.isArray(c)) {
        for (const [op, v] of Object.entries(c)) {
          if (op === 'in') { const list = v.map(val), nul = list.includes(null), rest = list.filter((x) => x !== null); sql.push(`(${[rest.length ? `${f} IN (${rest.map(() => '?').join(',')})` : '', nul ? `${f} IS NULL` : ''].filter(Boolean).join(' OR ') || '0'})`); args.push(...rest); }
          else if (op === 'has') { sql.push(`EXISTS(SELECT 1 FROM json_each(data,'$.${safe(k)}') WHERE json_each.value=?)`); args.push(val(v)); }
          else if (op === 'ne') { sql.push(`${f} IS NOT ?`); args.push(val(v)); }
          else { sql.push(`${f} ${{ lt: '<', lte: '<=', gt: '>', gte: '>=' }[op]} ?`); args.push(val(v)); }
        }
      } else if (c === null || c === undefined) sql.push(`${f} IS NULL`);
      else { sql.push(`${f} = ?`); args.push(val(c)); }
    }
    if (search?.q) { sql.push(`(${search.fields.map((f) => `${field(f)} LIKE ? ESCAPE '\\'`).join(' OR ')})`); const like = `%${search.q.replace(/[\\%_]/g, '\\$&')}%`; for (const _ of search.fields) args.push(like); }
    return { sql: sql.length ? ` WHERE ${sql.join(' AND ')}` : '', args };
  }
  const list = (n, { where, search, sort = 'created', desc = false, limit = -1, offset = 0 } = {}) => { const f = filter(where, search); return prep(`SELECT id,created,data FROM ${t(n)}${f.sql} ORDER BY ${field(sort)} ${desc ? 'DESC' : 'ASC'}, id LIMIT ? OFFSET ?`).all(...f.args, limit, offset).map(row); };
  const count = (n, where, search) => { const f = filter(where, search); return prep(`SELECT count(*) c FROM ${t(n)}${f.sql}`).get(...f.args).c; };
  const put = ({ id, created, ...rest }) => JSON.stringify(rest);
  let depth = 0;
  return {
    async get(n, id) { return row(prep(`SELECT id,created,data FROM ${t(n)} WHERE id=?`).get(String(id ?? ''))); },
    async find(n, q = {}) { return { total: count(n, q.where, q.search), rows: list(n, { limit: 100, ...q }) }; },
    async all(n, where = {}, q = {}) { return list(n, { ...q, where }); },
    async one(n, where) { return list(n, { where, limit: 1 })[0] || null; },
    async count(n, where = {}) { return count(n, where); },
    async insert(n, obj) { const r = JSON.parse(JSON.stringify({ created: new Date().toISOString(), ...obj, id: obj.id || newId() })); prep(`INSERT INTO ${t(n)}(id,created,data) VALUES(?,?,?)`).run(r.id, r.created, put(r)); return r; },
    async update(n, id, patch) { const cur = row(prep(`SELECT id,created,data FROM ${t(n)} WHERE id=?`).get(String(id))); if (!cur) return null; const r = JSON.parse(JSON.stringify({ ...cur, ...patch, id: cur.id, created: cur.created })); prep(`UPDATE ${t(n)} SET data=? WHERE id=?`).run(put(r), cur.id); return r; },
    async remove(n, id) { return prep(`DELETE FROM ${t(n)} WHERE id=?`).run(String(id)).changes > 0; },
    // Groups many writes so an import of thousands of rows is quick.
    async batch(fn) { if (!depth++) db.exec('BEGIN'); try { return await fn(); } finally { if (!--depth) db.exec('COMMIT'); } },
    backup(to) { db.exec(`VACUUM INTO '${to.replace(/'/g, "''")}'`); }, close() { db.close(); }
  };
}
