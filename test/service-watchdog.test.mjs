import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, mkdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { decide, parseElapsed, orphanWebs, watchdog, STARTUP_GRACE_SECONDS } from '../src/service/watchdog.mjs';

const LABEL = 'com.example.stake-polling';
const ROOT = '/Users/alice/stake-polling';

const healthy = { installed: true, loaded: true, running: true, programExists: true, uptimeSeconds: 3600, lockTtl: 400 };

test('a running job whose poller holds the lock is left alone', () => {
  assert.deepEqual(
    { action: decide(healthy).action, healthy: decide(healthy).healthy },
    { action: 'none', healthy: true },
  );
});

test('a job that is loaded but not running is started', () => {
  // What a stray SIGTERM to stake-up leaves behind: exit 0, so launchd waits.
  const verdict = decide({ ...healthy, running: false, uptimeSeconds: null, lockTtl: null });
  assert.equal(verdict.action, 'start');
  assert.equal(verdict.healthy, false);
});

test('a running job with no poller holding the lock is restarted once past its startup grace', () => {
  assert.equal(decide({ ...healthy, lockTtl: -2, uptimeSeconds: STARTUP_GRACE_SECONDS }).action, 'restart');
  assert.equal(decide({ ...healthy, lockTtl: -2, uptimeSeconds: STARTUP_GRACE_SECONDS - 1 }).action, 'none');
});

test('what the watchdog cannot measure is never read as a reason to restart', () => {
  // Redis down: a restart cannot fix that, and stake-up already waits for it.
  const redisDown = decide({ ...healthy, lockTtl: null });
  assert.equal(redisDown.action, 'none');
  assert.match(redisDown.reason, /Redis/);
  // ps failed: without an uptime the grace period cannot be judged.
  assert.equal(decide({ ...healthy, lockTtl: -2, uptimeSeconds: null }).action, 'none');
  assert.equal(decide({ ...healthy, lockTtl: -2, uptimeSeconds: undefined }).action, 'none');
});

test('a lock held by another poller counts as alive', () => {
  // stake-up follows a poller in a screen session rather than fighting it;
  // the lock exists, so data is flowing and nothing should restart.
  assert.equal(decide({ ...healthy, lockTtl: 12 }).action, 'none');
  assert.equal(decide({ ...healthy, lockTtl: -1 }).action, 'none');
});

test('an unloaded or uninstalled agent is left off', () => {
  // bootout is the way to stop the service while the watchdog runs.
  assert.equal(decide({ ...healthy, loaded: false, running: false }).action, 'none');
  assert.equal(decide({ ...healthy, installed: false, loaded: false, running: false }).action, 'none');
});

test('a launchctl that cannot answer is reported as such, not as a job someone unloaded', () => {
  const verdict = decide({ ...healthy, loaded: false, running: false, error: 'Bad request.' });
  assert.equal(verdict.action, 'none');
  assert.equal(verdict.healthy, false);
  assert.match(verdict.reason, /launchctl print failed: Bad request\./);
});

test('a plist naming a node that no longer exists is reported, not kickstarted', () => {
  const verdict = decide({ ...healthy, running: false, programExists: false, program: '/Users/alice/.nvm/versions/node/v20.0.0/bin/node' });
  assert.equal(verdict.action, 'none');
  assert.equal(verdict.healthy, false);
  assert.match(verdict.reason, /service:install/);
});

test('ps elapsed times parse to seconds, and garbage parses to null', () => {
  assert.equal(parseElapsed('00:05'), 5);
  assert.equal(parseElapsed('   11:57\n'), 11 * 60 + 57);
  assert.equal(parseElapsed('01:02:03'), 3723);
  assert.equal(parseElapsed('02-06:40:41'), ((2 * 24 + 6) * 60 + 40) * 60 + 41);
  assert.equal(parseElapsed(''), null);
  assert.equal(parseElapsed(null), null);
  assert.equal(parseElapsed('ELAPSED'), null);
});

test('only this checkout\'s dashboards orphaned to launchd are candidates', () => {
  const ps = [
    `  101     1 /usr/local/bin/node ${ROOT}/bin/stake-web.mjs --host 0.0.0.0 --port 3005`,
    `  102   200 /usr/local/bin/node ${ROOT}/bin/stake-web.mjs --host 0.0.0.0 --port 3005`,
    `  103     1 /usr/local/bin/node /Users/alice/other/bin/stake-web.mjs --port 3010`,
    `  104     1 /usr/local/bin/node ${ROOT}/bin/stake-poller.mjs`,
    `  105    11 /usr/local/bin/node ${ROOT}/bin/stake-web.mjs`,
  ].join('\n');
  assert.deepEqual(orphanWebs(ps, ROOT), [101]);
});

/** launchctl, ps and lsof, answered from a script and recorded. */
function fakeRun(answers) {
  const calls = [];
  const run = async (cmd, args) => {
    calls.push([cmd, ...args].join(' '));
    const answer = answers[cmd]?.(args) ?? { code: 0, stdout: '', stderr: '' };
    return answer;
  };
  return { run, calls };
}

async function installedHome() {
  const home = await mkdtemp(join(tmpdir(), 'stake-watchdog-'));
  await mkdir(join(home, 'Library', 'LaunchAgents'), { recursive: true });
  await writeFile(join(home, 'Library', 'LaunchAgents', `${LABEL}.plist`),
    `<plist><dict><key>ProgramArguments</key><array><string>${process.execPath}</string></array></dict></plist>`);
  return home;
}

const PRINT_RUNNING = `${LABEL} = {\n\tstate = running\n\tpid = 4242\n\tlast exit code = (never exited)\n}`;
const PRINT_STOPPED = `${LABEL} = {\n\tstate = not running\n\tlast exit code = 0\n}`;

test('the watchdog kickstarts a stopped job without -k', async () => {
  const home = await installedHome();
  const { run, calls } = fakeRun({
    launchctl: (args) => (args[0] === 'print' ? { code: 0, stdout: PRINT_STOPPED, stderr: '' } : { code: 0, stdout: '', stderr: '' }),
  });
  const result = await watchdog({ label: LABEL, home, uid: 501, root: ROOT, run, readLockTtl: async () => { throw new Error('not asked while stopped'); } });

  assert.equal(result.action, 'start');
  assert.ok(calls.includes(`launchctl kickstart gui/501/${LABEL}`), calls.join('\n'));
  assert.equal(result.failed, false);
});

test('the watchdog restarts a running job whose poller is gone, with -k', async () => {
  const home = await installedHome();
  const { run, calls } = fakeRun({
    launchctl: (args) => (args[0] === 'print' ? { code: 0, stdout: PRINT_RUNNING, stderr: '' } : { code: 0, stdout: '', stderr: '' }),
    ps: (args) => (args.includes('etime=') ? { code: 0, stdout: '  01:00:00\n', stderr: '' } : { code: 0, stdout: '', stderr: '' }),
  });
  const result = await watchdog({ label: LABEL, home, uid: 501, root: ROOT, run, readLockTtl: async () => -2 });

  assert.equal(result.action, 'restart');
  assert.ok(calls.includes(`launchctl kickstart -k gui/501/${LABEL}`), calls.join('\n'));
});

test('a failed kickstart is reported as a failure', async () => {
  const home = await installedHome();
  const { run } = fakeRun({
    launchctl: (args) => (args[0] === 'print'
      ? { code: 0, stdout: PRINT_STOPPED, stderr: '' }
      : { code: 5, stdout: '', stderr: 'Input/output error' }),
  });
  const result = await watchdog({ label: LABEL, home, uid: 501, root: ROOT, run, readLockTtl: async () => 400 });

  assert.equal(result.failed, true);
  assert.match(result.acted.join('\n'), /exit 5: Input\/output error/);
});

test('a healthy job is not touched, and an orphaned dashboard that no longer listens is killed', async () => {
  const home = await installedHome();
  const { run, calls } = fakeRun({
    launchctl: () => ({ code: 0, stdout: PRINT_RUNNING, stderr: '' }),
    ps: (args) => (args.includes('etime=')
      ? { code: 0, stdout: '1-00:00:00', stderr: '' }
      : { code: 0, stdout: [
        `  101     1 node ${ROOT}/bin/stake-web.mjs --port 3005`,
        `  102     1 node ${ROOT}/bin/stake-web.mjs --port 3099`,
      ].join('\n'), stderr: '' }),
    // lsof exits 1 with no output when a process has no listening socket.
    lsof: (args) => (args.includes('101') ? { code: 1, stdout: '', stderr: '' } : { code: 0, stdout: '102\n', stderr: '' }),
  });
  const killed = [];
  const result = await watchdog({ label: LABEL, home, uid: 501, root: ROOT, run, readLockTtl: async () => 400,
    kill: (pid, signal) => { killed.push([pid, signal]); } });

  assert.equal(result.action, 'none');
  assert.equal(result.healthy, true);
  assert.ok(!calls.some((c) => c.includes('kickstart')), calls.join('\n'));
  assert.deepEqual(killed, [[101, 'SIGKILL']], 'only the orphan with no listener, and SIGKILL because it ignores SIGTERM');
});

test('an lsof that fails to run never counts as "not listening"', async () => {
  const home = await installedHome();
  const { run } = fakeRun({
    launchctl: () => ({ code: 0, stdout: PRINT_RUNNING, stderr: '' }),
    ps: (args) => (args.includes('etime=') ? { code: 0, stdout: '10:00', stderr: '' } : { code: 0, stdout: `  101     1 node ${ROOT}/bin/stake-web.mjs`, stderr: '' }),
    lsof: () => ({ code: 127, stdout: '', stderr: 'spawn lsof ENOENT' }),
  });
  const killed = [];
  await watchdog({ label: LABEL, home, uid: 501, root: ROOT, run, readLockTtl: async () => 400, kill: (pid) => { killed.push(pid); } });
  assert.deepEqual(killed, []);
});
