// Talks to the server. The demo build swaps this file for one that runs the same code in the browser.
export const demo = false;
export async function request(method, path, body) {
  let r; try { r = await fetch('/api/v1' + path, { method, headers: { 'x-cei-admin': '1', ...(body !== undefined ? { 'content-type': 'application/json' } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) }); } catch { throw Object.assign(new Error('Can’t reach the server. Check your connection and try again.'), { status: 0 }); }
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(j.error || `Something went wrong (${r.status}).`), { status: r.status, ...j });
  return j;
}
export const studioUrl = '/studio';
export const fileUrl = (u) => u;
