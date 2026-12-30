// Claude, ChatGPT, GitHub and Stripe.
const err = (kind, message) => Object.assign(new Error(message), { kind, expose: true });
async function call(fetch, url, init, name) {
  let r; try { r = await fetch(url, { ...init, signal: AbortSignal.timeout(120000) }); } catch { throw err('temp', `${name} did not answer.`); }
  const raw = await r.text(); let j = null; try { j = JSON.parse(raw); } catch { /* not JSON */ }
  if (!r.ok) throw Object.assign(err(r.status === 401 || r.status === 403 ? 'auth' : r.status === 429 ? 'quota' : 'temp', `${name}: ${j?.error?.message || j?.message || `HTTP ${r.status}`}`), { status: undefined, http: r.status });
  return j;
}
const parse = (s, name) => { try { return JSON.parse(s); } catch { throw err('temp', `${name} sent an answer that could not be read.`); } };
export function services({ fetch = globalThis.fetch, base = {} } = {}) {
  const at = (h) => base[h] || `https://${h}`, json = { 'content-type': 'application/json' };
  const gh = (token) => ({ authorization: `Bearer ${token}`, accept: 'application/vnd.github+json', 'x-github-api-version': '2022-11-28', 'user-agent': 'cei-admin' });
  return {
    ai: {
      async complete({ provider, model, secret, system, user, schema }) {
        if (provider === 'anthropic') {
          const j = await call(fetch, at('api.anthropic.com') + '/v1/messages', { method: 'POST', headers: { ...json, 'x-api-key': secret, 'anthropic-version': '2023-06-01' }, body: JSON.stringify({ model, max_tokens: 4000, system, messages: [{ role: 'user', content: user }], output_config: { format: { type: 'json_schema', schema } } }) }, 'Claude');
          if (j.stop_reason === 'refusal') throw err('refused', 'Claude declined to write this.'); return parse(j.content?.filter((c) => c.type === 'text').map((c) => c.text).join('') || '', 'Claude');
        }
        const j = await call(fetch, at('api.openai.com') + '/v1/responses', { method: 'POST', headers: { ...json, authorization: `Bearer ${secret}` }, body: JSON.stringify({ model, instructions: system, input: user, max_output_tokens: 6000, store: false, text: { format: { type: 'json_schema', name: 'email', strict: true, schema } } }) }, 'ChatGPT');
        const parts = (j.output || []).flatMap((o) => o.content || []); if (parts.some((p) => p.type === 'refusal')) throw err('refused', 'ChatGPT declined to write this.');
        return parse(parts.filter((p) => p.type === 'output_text').map((p) => p.text).join(''), 'ChatGPT');
      }
    },
    github: {
      async read({ token, repo, path }) { const j = await call(fetch, `${at('api.github.com')}/repos/${repo}/contents/${encodeURIComponent(path)}`, { headers: gh(token) }, 'GitHub'); return { sha: j.sha, data: parse(Buffer.from(j.content, 'base64').toString('utf8'), 'GitHub') }; },
      async write({ token, repo, path, data, sha, message }) {
        try { const j = await call(fetch, `${at('api.github.com')}/repos/${repo}/contents/${encodeURIComponent(path)}`, { method: 'PUT', headers: { ...gh(token), ...json }, body: JSON.stringify({ message, content: Buffer.from(JSON.stringify(data, null, 2) + '\n').toString('base64'), ...(sha ? { sha } : {}) }) }, 'GitHub'); return { sha: j.content.sha, commit: j.commit.html_url }; }
        catch (e) { if (e.http === 409 || e.http === 422) { const c = new Error('Someone changed this page since you opened it. Reload to get their version, or save anyway to replace it.'); c.conflict = true; throw c; } throw e; }
      }
    },
    payments: {
      // `code` is the order's client_secret, which the public key needs. Stripe answers 400 when it belongs to another payment.
      async find(key, id, code) { try { const j = await call(fetch, `${at('api.stripe.com')}/v1/payment_intents/${encodeURIComponent(id)}${code ? `?client_secret=${encodeURIComponent(code)}` : ''}`, { headers: { authorization: `Bearer ${key}` } }, 'Stripe'); return { status: j.status, amount: j.amount_received || j.amount }; } catch (e) { if (e.http === 404 || (code && e.http === 400)) e.kind = 'missing'; throw e; } }
    }
  };
}
