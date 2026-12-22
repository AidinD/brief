/**
 * Running one headless `claude -p` session, and giving up on it properly.
 *
 * Every stage of the morning run is one of these: the fetch, the judge, and the
 * one that reaches the calendar and Slack. They share this because the failures
 * are shared - a session that exits 0 having done nothing, a process tree that
 * outlives its kill, a run that hangs until Windows ends the scheduled task half
 * an hour later with only an error code. Each of those was learned once, in
 * `run.js`, and a second copy of the fix would drift from the first.
 *
 * Moved out of `run.js` unchanged apart from three options: how long the stage may
 * take, whether to keep everything it printed, and a signal that ends it early. The reach session answers by
 * printing, so that nothing it read from Slack ever lands in a file.
 */

import { spawn } from 'node:child_process';

/** @typedef {(stage: string, message: string) => void} Report */

/*
 * How long one stage may take before it is abandoned.
 *
 * A healthy fetch takes about three minutes. Twelve is generous enough that a
 * slow morning still finishes, and short enough that BOTH stages can time out
 * and still leave the scheduled task room to log the failure - Windows kills it
 * at thirty minutes and reports only an error code.
 */
export const MINUTES_PER_STAGE = 12;

/**
 * Kill a process and everything it started.
 *
 * `child.kill()` signals one process. `claude` spawns its own node processes, so
 * on Windows the tree outlives the signal, the pipes stay open, and the `close`
 * event never arrives. taskkill /T is what actually ends it.
 *
 * Best-effort by design: this runs when something has already gone wrong, and
 * failing to kill must not also throw.
 *
 * @param {number | undefined} pid
 */
function killTree(pid) {
  if (pid === undefined) {
    return;
  }
  try {
    if (process.platform === 'win32') {
      spawn('taskkill', ['/pid', String(pid), '/T', '/F'], { stdio: 'ignore' });
    } else {
      process.kill(-pid, 'SIGKILL');
    }
  } catch {
    // Already gone, or not ours to kill. Either way there is nothing to do.
  }
}

/**
 * Run one session, resolving to whether it exited cleanly.
 *
 * @param {string} model
 * @param {string[]} tools
 * @param {string} prompt
 * @param {string} cwd
 * @param {Report} report
 * @param {string} stage
 * @param {{ minutes?: number, capture?: boolean, signal?: AbortSignal }} [options] `capture` keeps all of stdout, for a session whose answer is what it prints rather than a file it writes. `signal` ends the session and its whole process tree, for a session started alongside another that then failed.
 * @returns {Promise<{ ok: boolean, reason?: string, tail: string, output?: string }>}
 */
export function session(model, tools, prompt, cwd, report, stage, { minutes = MINUTES_PER_STAGE, capture = false, signal } = {}) {
  return new Promise((resolve) => {
    // Already over before it began: do not start what nobody will read.
    if (signal?.aborted) {
      resolve({ ok: false, reason: 'stopped because the run it belonged to ended', tail: '' });
      return;
    }

    // The prompt goes as one argument, never through a shell: assignments carry
    // newlines and quotes, and escaping them correctly is not a thing to rely on.
    const child = spawn('claude', ['--model', model, '--allowedTools', ...tools, '-p', prompt], {
      cwd,
      stdio: ['ignore', 'pipe', 'pipe'],
      shell: false
    });

    let tail = '';
    let output = '';
    const keep = (/** @type {Buffer} */ chunk) => {
      tail = `${tail}${chunk.toString()}`.slice(-2000);
    };
    child.stdout?.on('data', (/** @type {Buffer} */ chunk) => {
      keep(chunk);
      if (capture) {
        output += chunk.toString();
      }
    });
    child.stderr?.on('data', keep);

    /*
     * Giving up has to be the thing that resolves, not a kill we hope works.
     *
     * The old version called `child.kill()` and then waited for `close`. On
     * 2026-08-25 the fetch hung, and the log ends mid-run: "fetch: starting" and
     * then nothing at all, until Windows killed the scheduled task half an hour
     * later. Two reasons it stayed silent:
     *
     *  - `kill()` signals the direct child only. `claude` spawns its own node
     *    processes, so the tree survives, the pipes stay open, and `close` never
     *    fires.
     *  - Even when it does fire, nothing had reported the timeout, so a hung run
     *    looked identical to no run at all.
     *
     * So: resolve on the timeout itself, say so in the report, and kill the
     * whole tree rather than one process.
     */
    let settled = false;
    const finish = (/** @type {any} */ result) => {
      if (settled) {
        return;
      }
      settled = true;
      clearTimeout(timer);
      resolve(result);
    };

    const timer = setTimeout(
      () => {
        const reason = `gave up after ${minutes} minutes without finishing`;
        report(stage, `failed: ${reason}`);
        killTree(child.pid);
        finish({ ok: false, reason, tail });
      },
      minutes * 60 * 1000
    );

    // A session started alongside another is only worth having while the run is.
    // Without this, a failed fetch returns early and the process exits with the
    // session's whole tree still reading Slack for nobody.
    const stop = () => {
      killTree(child.pid);
      finish({ ok: false, reason: 'stopped because the run it belonged to ended', tail });
    };
    signal?.addEventListener('abort', stop, { once: true });

    child.on('error', (err) => {
      // The common one, and worth naming: the CLI is not on PATH for whatever
      // launched the app. "spawn claude ENOENT" tells nobody anything.
      const reason =
        /** @type {any} */ (err).code === 'ENOENT'
          ? 'The `claude` command was not found. It has to be on PATH for whatever started Brief - which is not always true for an app launched from the Start menu.'
          : err.message;
      report(stage, `failed: ${reason}`);
      finish({ ok: false, reason, tail });
    });

    child.on('close', (code) => {
      if (code === 0) {
        finish({ ok: true, tail, output });
        return;
      }
      const reason = `exited ${code}${tail.trim() === '' ? '' : `: ${tail.trim().slice(-400)}`}`;
      report(stage, `failed: ${reason}`);
      finish({ ok: false, reason, tail });
    });
  });
}

