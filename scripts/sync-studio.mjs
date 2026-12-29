// Puts the private Course Studio into studio/ (never committed here). Needs access to its repository:
// run where git is signed in, or set STUDIO_SOURCE to a folder that has it.
import { execFileSync } from 'node:child_process';
import { rmSync, cpSync, existsSync, mkdtempSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
const to = new URL('../studio/', import.meta.url).pathname; let from = process.env.STUDIO_SOURCE, temp;
if (!from) { temp = from = mkdtempSync(join(tmpdir(), 'studio-')); execFileSync('git', ['clone', '--depth', '1', process.env.STUDIO_REPO || 'https://github.com/LJ-Web-Management/cei-course-generator.git', from], { stdio: 'inherit' }); }
if (!existsSync(join(from, 'src/worker.js'))) throw new Error(`No Course Studio in ${from}`);
rmSync(to, { recursive: true, force: true }); for (const p of ['src', 'dist', 'package.json']) cpSync(join(from, p), join(to, p), { recursive: true });
if (temp) rmSync(temp, { recursive: true, force: true }); console.log('Course Studio copied to studio/. Restart the server.');
