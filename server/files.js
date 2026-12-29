// Uploaded images and finished course files on disk.
import { mkdirSync, promises as fs, createReadStream } from 'node:fs';
import { join, basename } from 'node:path';
import { randomBytes } from 'node:crypto';
const EXT = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/gif': 'gif' };
const MAGIC = { png: /^89504e47/, jpg: /^ffd8ff/, webp: /^52494646.{8}57454250/, gif: /^47494638/ };
export function openFiles(dir) {
  const up = join(dir, 'uploads'), jobs = join(dir, 'courses'); for (const d of [up, jobs]) mkdirSync(d, { recursive: true });
  const name = (n) => { n = basename(String(n)); if (!n || n.startsWith('.')) throw new Error('Bad file name'); return n; };
  const job = (id, n) => join(jobs, name(id), ...(n ? [name(n)] : []));
  return {
    async saveImage(type, data) { const b = Buffer.from(data, 'base64'), ext = EXT[type]; if (!MAGIC[ext].test(b.subarray(0, 12).toString('hex'))) throw Object.assign(new Error('That file is not a valid image.'), { expose: true }); const f = `${randomBytes(12).toString('hex')}.${ext}`; await fs.writeFile(join(up, f), b); return `/uploads/${f}`; },
    uploadPath: (n) => (/^[a-f0-9]{24}\.(png|jpg|webp|gif)$/.test(n) ? join(up, n) : null),
    async saveJob(id, n, data) { await fs.mkdir(job(id), { recursive: true }); await fs.writeFile(job(id, n), data); return (await fs.stat(job(id, n))).size; },
    jobPath: job, readJob: (id, n) => fs.readFile(job(id, n)), stream: createReadStream, removeJob: (id) => fs.rm(job(id), { recursive: true, force: true })
  };
}
