#!/usr/bin/env node
/**
 * Everything, from one command.
 *
 * Starts the collector and the dashboard together. If a poller is already
 * running somewhere else - another terminal, a screen session - this one
 * follows rather than fighting it: the existing poller keeps its lock, keeps
 * polling, and is never signalled or evicted.
 *
 * The dashboard binds every interface by default, so other machines on the
 * network can open it. Until sign-in is turned on (Settings > Security) anyone who
 * can reach the port can read turnover, profit, player counts and the game
 * catalogue. `--host 127.0.0.1` keeps it on this machine only.
 */
import { spawn } from 'node:child_process';
import { networkInterfaces } from 'node:os';
import { loadConfig } from '../src/config.mjs';
import { lanUrls } from '../src/net/addresses.mjs';
import { waitForRedis, redisProbe } from '../src/store/wait-for-redis.mjs';
import { redactUrl } from '../src/store/redis.mjs';

const config = loadConfig();
let host = process.env.STAKE_WEB_HOST ?? config.web?.host ?? '0.0.0.0';
let port = Number(process.env.STAKE_WEB_PORT ?? config.web?.port ?? 3005);
let poll = true, web = true, sync = true, archive = true;
// Zero by default: started by hand, a missing Redis is a mistake worth
// reporting at once. The launchd agent sets this, because at login it starts
// before brew's redis and must wait rather than crash-loop.
let waitForRedisMs = Number(process.env.STAKE_WAIT_FOR_REDIS_MS ?? 0) || 0;
const args = process.argv.slice(2);
for (let i = 0; i < args.length; i++) {
  if (args[i] === '--host') host = args[++i];
  else if (args[i] === '--port') port = Number(args[++i]);
  else if (args[i] === '--no-poll') poll = false;
  else if (args[i] === '--no-web') web = false;
  else if (args[i] === '--no-sync') sync = false;
  else if (args[i] === '--no-archive') archive = false;
  else if (args[i] === '--wait-for-redis') waitForRedisMs = Number(args[++i]);
  else if (args[i] === '--help') {
    console.log('Usage: npm start -- [--port 3005] [--host 0.0.0.0] [--no-poll] [--no-web] [--no-sync] [--no-archive] [--wait-for-redis <ms>]');
    console.log('The dashboard is open to anyone who can reach it until sign-in is turned on (Settings > Security). --host 127.0.0.1 keeps it on this machine.');
    process.exit(0);
  } else { console.error(`Unknown option: ${args[i]}`); process.exit(1); }
}
if (!host || !Number.isInteger(port) || port < 1 || port > 65535) {
  console.error('Provide a host and a port between 1 and 65535.'); process.exit(1);
}

if (!Number.isFinite(waitForRedisMs) || waitForRedisMs < 0) {
  console.error('--wait-for-redis takes a number of milliseconds.'); process.exit(1);
}

const up = await waitForRedis({
  probe: redisProbe(config.redisUrl),
  retryMs: 2000,
  // A zero wait still gets one attempt - it is the retrying that is optional.
  timeoutMs: waitForRedisMs,
  onRetry: (err, attempt) => {
    if (attempt === 1) console.error(`Redis is not reachable at ${redactUrl(config.redisUrl)} (${err.message}). Waiting up to ${Math.round(waitForRedisMs / 1000)}s for it.`);
    else if (attempt % 15 === 0) console.error(`still waiting for Redis (${attempt} attempts)`);
  },
});
if (!up) {
  console.error(`Redis is not reachable at ${redactUrl(config.redisUrl)}.`);
  console.error('Start it (brew services start redis, or redis-server) and run npm start again.');
  process.exit(1);
}

const children = new Set();
// Essential children (collector, dashboard) take the rest down with them.
// The archiver is not: whatever happens to an upload, polling carries on, and
// the archiver is simply started again a minute later.
function start(name, file, extra, { essential = true } = {}) {
  const child = spawn(process.execPath, [new URL(file, import.meta.url).pathname, ...extra], { stdio: 'inherit' });
  child.on('exit', (code, signal) => {
    children.delete(child);
    if (stopping) return;
    if (!essential) {
      console.error(`${name} exited (${signal ?? code}); polling carries on. Restarting it in 60s.`);
      setTimeout(() => { if (!stopping) start(name, file, extra, { essential }); }, 60_000).unref();
      return;
    }
    console.error(`${name} exited (${signal ?? code}). Stopping the rest.`);
    // Non-zero whatever the child's own code: nobody asked it to stop, and
    // launchd (SuccessfulExit false) and systemd (Restart=on-failure) only
    // restart a job that fails. A poller SIGTERMed by a stray pkill exits 0
    // after releasing its lock; passing that 0 up left polling down for hours.
    shutdown(1);
  });
  children.add(child);
}

if (poll) start('collector', '../bin/stake-poller.mjs', ['--wait-for-lock']);
if (web) start('dashboard', '../bin/stake-web.mjs', ['--host', host, '--port', String(port), ...(sync ? [] : ['--no-sync'])]);
if (archive) start('archiver', '../bin/stake-archive.mjs', [], { essential: false });

if (web) {
  console.log('Dashboard:');
  // Every address only when it listens on every interface; otherwise the one it is bound to.
  for (const url of host === '0.0.0.0' ? lanUrls(port, networkInterfaces()) : [`http://${host}:${port}`]) console.log(`  ${url}`);
  if (host === '0.0.0.0') console.log('  (reachable by anyone on this network until sign-in is on - Settings > Security. --host 127.0.0.1 keeps it local)');
}

let stopping = false;
function shutdown(code = 0) {
  if (stopping) return;
  stopping = true;
  // exitCode rather than an argument to exit(): the timer is unref'd, so once
  // the children are gone the process usually ends on its own, before it fires.
  process.exitCode = code;
  for (const child of children) child.kill('SIGTERM');
  setTimeout(() => process.exit(), 3000).unref();
}
// Wrapped: a bare `shutdown` would receive the signal name as its exit code.
process.on('SIGINT', () => shutdown());
process.on('SIGTERM', () => shutdown());
