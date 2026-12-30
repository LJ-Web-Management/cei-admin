// Lets in Search Console data from one sender only: the sync of the Search Console dashboard, on its main branch.
// GitHub signs a short-lived token for each run, so no key is shared or saved here. The Google account stays with the dashboard.
import { createPublicKey, verify as check } from 'node:crypto';

const ISSUER = 'https://token.actions.githubusercontent.com', AUDIENCE = 'cei-admin';
const DASHBOARD = '1351849890'; // the dashboard repository's id on GitHub, which stays the same if it's renamed
const part = (s) => { try { return JSON.parse(Buffer.from(s, 'base64url').toString()) || {}; } catch { return {}; } };

export function dashboardSender({ fetch = globalThis.fetch, now = Date.now, log = console } = {}) {
  let keys = [], read = 0;
  async function keyFor(kid) {
    const have = () => keys.find((k) => k.kid === kid); if (have() && now() - read < 864e5) return have();
    if (now() - read < 60000) return have(); read = now(); // made-up key names can't make the panel ask GitHub again and again
    try { const r = await fetch(`${ISSUER}/.well-known/jwks`, { signal: AbortSignal.timeout(15000) }); if (!r.ok) throw new Error(`HTTP ${r.status}`); keys = (await r.json()).keys || []; } catch (e) { log.warn?.(`GitHub's signing keys: ${e.message}`); }
    return have();
  }
  return {
    async verify(token) {
      const [h, p, s, more] = String(token || '').split('.'); if (!h || !p || !s || more !== undefined) return false;
      const head = part(h), c = part(p), t = now() / 1000; if (head.alg !== 'RS256' || !head.kid) return false;
      if (c.iss !== ISSUER || c.aud !== AUDIENCE || String(c.repository_id) !== DASHBOARD || c.ref !== 'refs/heads/main' || !(c.exp > t - 30) || !(c.nbf === undefined || c.nbf < t + 60)) return false;
      const jwk = await keyFor(head.kid); if (!jwk) return false;
      try { return check('RSA-SHA256', Buffer.from(`${h}.${p}`), createPublicKey({ key: jwk, format: 'jwk' }), Buffer.from(s, 'base64url')); } catch { return false; }
    }
  };
}
