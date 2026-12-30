// Runs ops/update.sh against a real git repository, with stand-ins for Docker and GitHub.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openStore } from '../server/db.js';

function server() {
  const dir = mkdtempSync(join(tmpdir(), 'cei-update-')), src = join(dir, 'src'), live = join(dir, 'live'), bin = join(dir, 'bin'), log = join(dir, 'log'), state = join(dir, 'state');
  const git = (cwd, ...a) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@x.co', '-c', 'commit.gpgsign=false', ...a], { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  mkdirSync(join(src, 'ops'), { recursive: true }); mkdirSync(bin); cpSync(new URL('../ops/update.sh', import.meta.url), join(src, 'ops/update.sh')); writeFileSync(join(src, 'v'), '1'); writeFileSync(join(src, 'Caddyfile'), 'a');
  git(src, 'init', '-q', '-b', 'main'); git(src, 'add', '.'); git(src, 'commit', '-qm', '1'); git(dir, 'clone', '-q', src, live);
  const stub = (n, body) => { writeFileSync(join(bin, n), `#!/usr/bin/env bash\n${body}\n`); chmodSync(join(bin, n), 0o755); };
  stub('curl', 'echo "{\\"conclusion\\": $TESTS}"');
  stub('docker', `echo "$*" >>"${log}"
case "$*" in
  *busy.js*) echo "$BUSY";;
  "compose ps"*) echo c1;;
  inspect*) echo sha256:old;;
  "compose build"*) [ -z "$BUILD_FAILS" ];;
  "compose up"*--no-build*) true;;
  "compose up"*) [ -z "$START_FAILS" ];;
esac`);
  return {
    live, state, version: () => readFileSync(join(live, 'v'), 'utf8'),
    release(v, file = 'v') { writeFileSync(join(src, file), v); git(src, 'commit', '-qam', v); },
    run(env = {}) { writeFileSync(log, ''); const r = spawnSync('bash', [join(live, 'ops/update.sh')], { encoding: 'utf8', env: { ...process.env, PATH: `${bin}:${process.env.PATH}`, UPDATE_STATE: state, TESTS: '"success"', BUSY: '', BUILD_FAILS: '', START_FAILS: '', ...env } }); return { code: r.status, out: r.stdout + r.stderr, docker: readFileSync(log, 'utf8') }; }
  };
}

test('an update is installed once its tests passed', () => {
  const s = server(); assert.deepEqual([s.run().code, s.run().docker], [0, '']);
  s.release('2'); for (const TESTS of ['null', '"failure"']) { const r = s.run({ TESTS }); assert.equal(r.code, 0, r.out); assert.equal(s.version(), '1'); assert.equal(r.docker, ''); }
  const r = s.run(); assert.equal(r.code, 0, r.out); assert.equal(s.version(), '2'); assert.match(r.docker, /tag sha256:old cei-admin:previous[\s\S]*compose build[\s\S]*compose up -d --wait/); assert.ok(!r.docker.includes('force-recreate'));
  s.release('b', 'Caddyfile'); assert.match(s.run().docker, /up .*--force-recreate/);
});

test('an update waits for a course, but not forever', () => {
  const s = server(); s.release('2'); assert.match(s.run({ BUSY: 'busy' }).out, /waits/); assert.equal(s.version(), '1');
  writeFileSync(join(s.state, 'waiting'), '1000\n'); s.run({ BUSY: 'busy' }); assert.equal(s.version(), '2');
});

test('a version that does not start is rolled back and skipped', () => {
  const s = server(); s.release('2'); const r = s.run({ START_FAILS: '1' });
  assert.equal(r.code, 1); assert.equal(s.version(), '1'); assert.match(r.docker, /tag cei-admin:previous cei-admin:latest\ncompose up .*--no-build/); assert.match(r.out, /Went back/);
  assert.deepEqual([s.run().docker, s.version()], ['', '1']); s.release('3'); s.run(); assert.equal(s.version(), '3', 'a newer version is tried again');
});

test('a failed build never touches the running panel and is tried three times', () => {
  const s = server(); s.release('2'); for (let i = 0; i < 3; i++) { const r = s.run({ BUILD_FAILS: '1' }); assert.equal(r.code, 1); assert.ok(!r.docker.includes('compose up')); assert.equal(s.version(), '1'); }
  assert.equal(s.run({ BUILD_FAILS: '1' }).docker, '');
});

test('hand-made changes on the server are never overwritten', () => {
  const s = server(); s.release('2'); writeFileSync(join(s.live, 'Caddyfile'), 'mine'); const r = s.run(); assert.equal(r.code, 1); assert.match(r.out, /changed by hand/); assert.equal(readFileSync(join(s.live, 'Caddyfile'), 'utf8'), 'mine');
});

test('busy.js sees a course that is being made', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'cei-busy-')), ask = () => execFileSync(process.execPath, [new URL('../server/busy.js', import.meta.url).pathname], { encoding: 'utf8', env: { ...process.env, DATA_DIR: dir }, stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  assert.equal(ask(), ''); assert.ok(!existsSync(join(dir, 'admin.db'))); const store = openStore(join(dir, 'admin.db')); await store.insert('jobs', { id: 'a', status: 'queued' }); assert.equal(ask(), '');
  await store.update('jobs', 'a', { status: 'running' }); assert.equal(ask(), 'busy'); store.close?.();
});
