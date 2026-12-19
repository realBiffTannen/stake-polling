/**
 * A check for cron, from outside the launchd job.
 *
 * launchd restarts the job after a failure. Two things it cannot see have
 * each left polling down for hours: a stray SIGTERM to stake-up itself, which
 * is a clean exit that KeepAlive (SuccessfulExit false) deliberately leaves
 * alone, and a job that is up while no poller is polling. This starts the
 * first and restarts the second.
 *
 * Its liveness signal is the poller lock. The poller refreshes the lock at
 * every boundary, including while the sid is expired and polling is paused -
 * when `last_attempt` stops moving but a restart would fix nothing - so a
 * missing lock means no poller, ours or one we follow, has been alive for a
 * whole lease.
 *
 * launchctl, ps and lsof all go through an injected `run`, as in agent.mjs.
 */

import { status, execRun } from './agent.mjs';

/**
 * How long a job that has just started gets before a missing lock counts.
 * The poller takes the lock seconds after Redis answers; this covers a slow
 * start without covering a dead one for long.
 */
export const STARTUP_GRACE_SECONDS = 180;

/**
 * What to do, from what could be seen. Anything the watchdog could not
 * measure arrives as null and is never read as a reason to restart.
 *
 * @param {{
 *   installed: boolean, loaded: boolean, running: boolean,
 *   programExists?: boolean | null, program?: string | null,
 *   uptimeSeconds?: number | null, lockTtl?: number | null, error?: string,
 * }} seen
 * @returns {{ action: 'none' | 'start' | 'restart', healthy: boolean, reason: string }}
 */
export function decide({ installed, loaded, running, programExists, program, uptimeSeconds, lockTtl, error }) {
  if (!installed) return { action: 'none', healthy: false, reason: 'not installed - nothing to watch' };
  // Not "unloaded": launchctl could not answer, e.g. run outside the login session.
  if (error) return { action: 'none', healthy: false, reason: `launchctl print failed: ${error}` };
  if (programExists === false) {
    return { action: 'none', healthy: false, reason: `BROKEN: the plist runs ${program}, which no longer exists. Fix with: npm run service:install` };
  }
  // bootout is how to stop the service while the watchdog runs: a job someone
  // unloaded stays unloaded.
  if (!loaded) return { action: 'none', healthy: false, reason: 'installed but not loaded - leaving it off' };
  if (!running) return { action: 'start', healthy: false, reason: 'loaded but not running' };
  // A restart cannot bring Redis back, and stake-up already waits for it.
  if (lockTtl === null || lockTtl === undefined) return { action: 'none', healthy: false, reason: 'running; Redis unreachable, so the lock was not checked' };
  if (lockTtl !== -2) return { action: 'none', healthy: true, reason: `running; poller lock held (ttl ${lockTtl}s)` };
  if (uptimeSeconds === null || uptimeSeconds === undefined) {
    return { action: 'none', healthy: false, reason: 'running; no poller holds the lock, and the uptime could not be read' };
  }
  if (uptimeSeconds < STARTUP_GRACE_SECONDS) {
    return { action: 'none', healthy: true, reason: `running ${uptimeSeconds}s; waiting for the poller to take the lock` };
  }
  return { action: 'restart', healthy: false, reason: `running ${uptimeSeconds}s but no poller holds the lock` };
}

/**
 * `ps -o etime=` output - `[[dd-]hh:]mm:ss` - as seconds, or null.
 *
 * @param {string | null | undefined} text
 */
export function parseElapsed(text) {
  const m = /^\s*(?:(\d+)-)?(?:(\d+):)?(\d+):(\d+)\s*$/.exec(String(text ?? ''));
  if (!m) return null;
  const [, days = 0, hours = 0, minutes, seconds] = m;
  return ((Number(days) * 24 + Number(hours)) * 60 + Number(minutes)) * 60 + Number(seconds);
}

/**
 * Pids of this checkout's dashboards that launchd has inherited (ppid 1).
 * stake-web closes its listener on SIGTERM but does not exit, so every restart
 * leaves one behind, still running its daily syncs with the old code.
 *
 * @param {string} psText `ps -axo pid=,ppid=,command=`
 * @param {string} root the checkout, absolute
 */
export function orphanWebs(psText, root) {
  const script = `${root}/bin/stake-web.mjs`;
  const pids = [];
  for (const line of String(psText ?? '').split('\n')) {
    const m = /^\s*(\d+)\s+(\d+)\s+(.*)$/.exec(line);
    if (m && m[2] === '1' && m[3].includes(script)) pids.push(Number(m[1]));
  }
  return pids;
}

/**
 * One check: look, decide, act, and clear orphaned dashboards.
 *
 * @param {{
 *   label: string, home: string, uid: number, root: string,
 *   readLockTtl: () => Promise<number | null>,
 *   run?: typeof execRun,
 *   kill?: (pid: number, signal: string) => void,
 * }} opts
 */
export async function watchdog({ label, home, uid, root, readLockTtl, run = execRun, kill = process.kill.bind(process) }) {
  const state = await status({ label, home, uid, run });
  const uptimeSeconds = state.running && state.pid ? await uptime(run, state.pid) : null;
  const lockTtl = state.running ? await readLockTtl().catch(() => null) : null;
  const verdict = decide({ ...state, uptimeSeconds, lockTtl });

  const acted = [];
  let failed = false;
  if (verdict.action !== 'none') {
    const target = `gui/${uid}/${label}`;
    const args = verdict.action === 'restart' ? ['kickstart', '-k', target] : ['kickstart', target];
    const res = await run('launchctl', args);
    failed = res.code !== 0;
    acted.push(`launchctl ${args.join(' ')} -> exit ${res.code}${failed ? `: ${(res.stderr || res.stdout).trim()}` : ''}`);
  }

  for (const pid of await reapable(run, root)) {
    // SIGKILL: the orphan is one precisely because it ignores SIGTERM.
    try {
      kill(pid, 'SIGKILL');
      acted.push(`killed orphaned stake-web ${pid}`);
    } catch (err) {
      acted.push(`could not kill orphaned stake-web ${pid}: ${err?.code ?? err?.message ?? err}`);
    }
  }

  return { ...verdict, pid: state.pid ?? null, uptimeSeconds, lockTtl, acted, failed };
}

async function uptime(run, pid) {
  const res = await run('ps', ['-o', 'etime=', '-p', String(pid)]);
  return res.code === 0 ? parseElapsed(res.stdout) : null;
}

/** Orphans with no listening socket. A dashboard someone started by hand still listens. */
async function reapable(run, root) {
  const ps = await run('ps', ['-axo', 'pid=,ppid=,command=']);
  if (ps.code !== 0) return [];
  const pids = [];
  for (const pid of orphanWebs(ps.stdout, root)) {
    const lsof = await run('lsof', ['-nP', '-a', '-p', String(pid), '-iTCP', '-sTCP:LISTEN', '-t']);
    // lsof exits 1 with no output when it finds nothing - that, and only that,
    // is "not listening". Any other failure proves nothing.
    if (lsof.code === 1 && !lsof.stdout.trim()) pids.push(pid);
  }
  return pids;
}
