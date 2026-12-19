import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, execFileSync } from 'node:child_process';
import { createServer } from 'node:http';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { connect } from '../src/store/redis.mjs';
import { keys } from '../src/store/keys.mjs';

// stake-up's exit code is what the service manager restarts on: launchd's
// KeepAlive SuccessfulExit=false and systemd's Restart=on-failure both leave a
// job down after exit 0. On 2026-09-25 a stray `pkill -f "x" -f` SIGTERMed the
// poller, which released its lock and exited 0 as it should; stake-up passed
// that 0 up and polling stayed down for seven hours.

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const DB = 7;
const TEAM = 'stake-up-exit-test-team';
const k = keys(TEAM);

let client = null;
let skip = false;
try {
  client = await connect('redis://127.0.0.1:6379', { database: DB });
} catch {
  skip = 'redis unreachable on 127.0.0.1:6379 - start redis-server to run the stake-up exit test';
}
after(async () => { if (client) { await client.flushDb(); await client.quit(); } });

async function stubApi() {
  const server = createServer((req, res) => {
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify([]));
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  return { url: `http://127.0.0.1:${server.address().port}/api`, close: () => new Promise((r) => server.close(r)) };
}

function waitForLine(child, needle, timeoutMs = 15000) {
  return new Promise((resolve, reject) => {
    let buffer = '';
    const timer = setTimeout(() => reject(new Error(`timed out waiting for "${needle}"; saw: ${buffer}`)), timeoutMs);
    const onData = (chunk) => {
      buffer += chunk;
      if (buffer.includes(needle)) {
        clearTimeout(timer);
        child.stdout.off('data', onData);
        resolve(buffer);
      }
    };
    child.stdout.on('data', onData);
  });
}

/** stake-up running only the collector, past its startup and into the polling loop. */
async function startUp() {
  await client.flushDb();
  const api = await stubApi();
  const dir = await mkdtemp(join(tmpdir(), 'stake-up-exit-'));
  after(async () => { await api.close(); await rm(dir, { recursive: true, force: true }); });

  const up = spawn(process.execPath, [join(ROOT, 'bin', 'stake-up.mjs'), '--no-web', '--no-archive'], {
    env: {
      ...process.env,
      STAKE_TEAM: TEAM,
      STAKE_LIFETIME_START: '2026-07-24',
      STAKE_API_URL: api.url,
      STAKE_SID: 'a-test-sid',
      STAKE_SID_FILE: join(dir, '.sid'),
      REDIS_URL: `redis://127.0.0.1:6379/${DB}`,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let stderr = '';
  up.stderr.on('data', (c) => { stderr += c; });
  // SIGTERM first: a SIGKILLed stake-up cannot stop its collector, which would
  // then hold the test lock as an orphan.
  after(async () => {
    if (up.exitCode !== null) return;
    up.kill('SIGTERM');
    await new Promise((r) => setTimeout(r, 4000).unref());
    if (up.exitCode === null) up.kill('SIGKILL');
  });

  await waitForLine(up, 'aligned to the clock');
  const exited = new Promise((resolve) => up.once('exit', (code, signal) => resolve({ code, signal, stderr: () => stderr })));
  return { up, exited };
}

test('a collector stopped by someone else fails stake-up, so the service manager restarts it', { skip }, async () => {
  const { up, exited } = await startUp();
  // With --no-web --no-archive the collector is stake-up's only child.
  const pollerPid = Number(execFileSync('pgrep', ['-P', String(up.pid)], { encoding: 'utf8' }).trim());
  assert.ok(pollerPid > 0, 'stake-up has a collector child');

  process.kill(pollerPid, 'SIGTERM');
  const { code, signal, stderr } = await exited;

  assert.match(stderr(), /collector exited \(0\)\. Stopping the rest\./, 'the collector itself exits cleanly');
  assert.equal(signal, null);
  assert.equal(code, 1, 'a clean child exit nobody asked for must not become a clean stake-up exit');
});

test('stopping stake-up itself is still a clean exit, so a deliberate stop stays stopped', { skip }, async () => {
  const { up, exited } = await startUp();

  up.kill('SIGTERM');
  const { code, signal } = await exited;

  assert.equal(signal, null);
  assert.equal(code, 0);
  assert.equal(await client.exists(k.lock), 0, 'the collector it stopped released the lock');
});
