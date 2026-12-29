import { oneLine } from './util.js';
// Spreadsheet column names people actually use -> our fields.
const COLS = { email: 'email', 'e-mail': 'email', 'email address': 'email', 'first name': 'first', firstname: 'first', first: 'first', 'last name': 'last', lastname: 'last', last: 'last', surname: 'last', name: 'name', 'full name': 'name', 'person name': 'name', 'customer name': 'name', phone: 'phone', 'phone number': 'phone', telephone: 'phone', mobile: 'phone', company: 'company', organization: 'company', organisation: 'company', tags: 'tags', tag: 'tags', notes: 'notes', note: 'notes', address: 'address', street: 'address', city: 'city', state: 'state', zip: 'zip', 'zip code': 'zip', 'postal code': 'zip', title: 'title', 'job title': 'title', date: 'date', 'sale date': 'date', course: 'course', 'course name': 'course', price: 'price', 'price per seat': 'price', seats: 'seats', quantity: 'seats', qty: 'seats', learners: 'seats', total: 'total', amount: 'total', order: 'orderRef', 'order number': 'orderRef', 'order id': 'orderRef' };
export function mapRow(row) {
  const out = {}, extra = {};
  for (const [k, v] of Object.entries(row || {})) { if (v == null || v === '') continue; const key = String(k).trim().toLowerCase().replace(/[_\s]+/g, ' '); if (COLS[key]) out[COLS[key]] ??= v; else extra[key.replace(/[^\w]+/g, '_').slice(0, 40)] = oneLine(v, 300); }
  return { ...out, ...(Object.keys(extra).length ? { fields: extra } : {}) };
}
