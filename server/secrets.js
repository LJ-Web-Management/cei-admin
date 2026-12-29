// Passwords (scrypt) and saved API keys (AES-256-GCM). The master key never goes into the database.
import { randomBytes, scrypt, timingSafeEqual, createCipheriv, createDecipheriv, createHash } from 'node:crypto';
import { promisify } from 'node:util';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
const kdf = promisify(scrypt), P = { N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };
export async function hash(pw) { const salt = randomBytes(16); return `s1$${salt.toString('base64')}$${(await kdf(String(pw).normalize('NFKC'), salt, 32, P)).toString('base64')}`; }
const DUMMY = await hash(randomBytes(12).toString('hex'));
export async function verify(pw, stored) {
  const [v, salt, want] = String(stored || DUMMY).split('$'); if (v !== 's1') return false; // an unknown username takes as long as a wrong password
  return timingSafeEqual(await kdf(String(pw).normalize('NFKC'), Buffer.from(salt, 'base64'), 32, P), Buffer.from(want, 'base64')) && !!stored;
}
export function openVault({ masterKey, file }) {
  if (!masterKey) { if (!existsSync(file)) writeFileSync(file, randomBytes(32).toString('base64') + '\n', { mode: 0o600, flag: 'wx' }); masterKey = readFileSync(file, 'utf8').trim(); }
  const key = createHash('sha256').update('cei-admin-vault:' + masterKey).digest();
  return {
    async seal(s) { const iv = randomBytes(12), c = createCipheriv('aes-256-gcm', key, iv), d = Buffer.concat([c.update(s, 'utf8'), c.final()]); return ['v1', iv.toString('base64'), c.getAuthTag().toString('base64'), d.toString('base64')].join('.'); },
    async open(s) { try { const [, iv, tag, d] = String(s).split('.'), c = createDecipheriv('aes-256-gcm', key, Buffer.from(iv, 'base64')); c.setAuthTag(Buffer.from(tag, 'base64')); return Buffer.concat([c.update(Buffer.from(d, 'base64')), c.final()]).toString('utf8'); } catch { const e = new Error('This key was saved with a different MASTER_KEY. Paste it again in API keys.'); e.kind = 'auth'; throw e; } }
  };
}
