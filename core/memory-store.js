// In-memory store with the same interface as server/db.js. Used by the tests and the browser demo.
import { newId } from './util.js';

const at = (o, path) => path.split('.').reduce((x, k) => x?.[k], o);
const test1 = (v, c) => {
  if (c && typeof c === 'object' && !Array.isArray(c)) return Object.entries(c).every(([op, x]) => ({
    in: () => x.includes(v ?? null), ne: () => (v ?? null) !== x, lt: () => v != null && v < x, lte: () => v != null && v <= x, gt: () => v != null && v > x, gte: () => v != null && v >= x, has: () => Array.isArray(v) && v.includes(x)
  })[op]());
  return (v ?? null) === c;
};
export function memoryStore(initial = {}, onChange = () => {}) {
  const data = initial;
  const coll = (n) => (data[n] ??= {});
  const copy = (o) => (o === undefined || o === null ? null : structuredClone(o));
  const rows = (n, { where = {}, search, sort = 'created', desc = false } = {}) => {
    let out = Object.values(coll(n)).filter((r) => Object.entries(where).every(([k, c]) => test1(at(r, k), c)));
    if (search?.q) { const q = search.q.toLowerCase(); out = out.filter((r) => search.fields.some((f) => String(at(r, f) ?? '').toLowerCase().includes(q))); }
    const cmp = (a, b) => { a = at(a, sort) ?? null; b = at(b, sort) ?? null; return a === b ? 0 : a === null ? -1 : b === null ? 1 : a < b ? -1 : 1; };
    out.sort(cmp); if (desc) out.reverse();
    return out;
  };
  return {
    async get(n, id) { return copy(coll(n)[id]); },
    async find(n, q = {}) { const all = rows(n, q), o = q.offset || 0; return { total: all.length, rows: all.slice(o, o + (q.limit ?? 100)).map(copy) }; },
    async all(n, where = {}, q = {}) { return rows(n, { ...q, where }).map(copy); },
    async one(n, where) { return copy(rows(n, { where })[0]); },
    async count(n, where = {}) { return rows(n, { where }).length; },
    async insert(n, obj) { const r = { id: obj.id || newId(), created: new Date().toISOString(), ...copy(obj) }; r.id ||= newId(); coll(n)[r.id] = r; onChange(data); return copy(r); },
    async update(n, id, patch) { const r = coll(n)[id]; if (!r) return null; Object.assign(r, copy(patch)); for (const k of Object.keys(patch)) if (patch[k] === undefined) delete r[k]; onChange(data); return copy(r); },
    async remove(n, id) { const had = !!coll(n)[id]; delete coll(n)[id]; onChange(data); return had; },
    async batch(fn) { return fn(); }, dump: () => data
  };
}
