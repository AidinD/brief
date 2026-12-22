/**
 * Running the morning: fetch, then judge, then stop.
 *
 * This lives in `src/` rather than in `scripts/` for one concrete reason: the
 * packaged app ships `src/**` and not `scripts/**`, so a button in the window
 * could not have reached it there. Both callers - the scheduled task and the
 * button - now run exactly the same code, which is the only way they stay
 * honest about each other.
 *
 * ## The once-a-day guard is here
 *
 * The scheduled task has two triggers, a daily time and logon, because a desktop
 * is often switched off at eight in the morning and a missed trigger is
 * otherwise simply missed. Two triggers can fire twice, and "once a day" is not
 * something a scheduler can promise across a reboot - so the promise is kept
 * here instead. A guard in the code also covers the button being pressed on a
 * machine where the task *is* installed, which no scheduler setting can.
 *
 * ## Two models, and neither is chosen here
 *
 * `MODELS` names the tier per job and this passes it explicitly, because a
 * session inherits whatever model launched it and putting the large model on the
 * fetch is the mistake that happens by accident. Whether it worked is not
 * checked here either: the session records itself in what it writes, and the
 * window reads that back. Configuration is intent, provenance is fact.
 */

import { spawn } from 'node:child_process';
import { appendFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';

import { MODELS } from '../domain/models.js';
import { localDate } from '../domain/time.js';
import { openStore } from '../storage/store.js';
import { fetchAssignment, judgeAssignment } from './assignment.js';
import { readDueSoon, stampDueSoon } from './due.js';
import { fetchCryptoFearGreed, stampGauge } from './gauges.js';

/** @typedef {(stage: string, message: string) => void} Report */

/**
 * Exactly the tools each half needs, and nothing else.
 *
 * A headless `claude -p` session cannot use a tool it has not been granted: it
 * asks for permission, nobody is there to answer, and it exits **0** having done
 * nothing. That is how the first real run failed - cleanly, silently, with an
 * explanation sitting in output nobody was reading.
 *
 * Listed rather than `--dangerously-skip-permissions`, and the fact that this
 * runs unattended is the argument for least privilege rather than against it.
 * The fetch reads the web and writes one file; it has no business editing
 * anything. Neither has Bash.
 */
const TOOLS = {
  fetch: ['WebSearch', 'WebFetch', 'Write'],
  judge: ['Read', 'Write']
};

/*
 * How long one stage may take before it is abandoned.
 *
 * A healthy fetch takes about three minutes. Twelve is generous enough that a
 * slow morning still finishes, and short enough that BOTH stages can time out
 * and still leave the scheduled task room to log the failure - Windows kills it
 * at thirty minutes and reports only an error code.
 */
const MINUTES_PER_STAGE = 12;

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
 * @returns {Promise<{ ok: boolean, reason?: string, tail: string }>}
 */
function session(model, tools, prompt, cwd, report, stage) {
  return new Promise((resolve) => {
    // The prompt goes as one argument, never through a shell: assignments carry
    // newlines and quotes, and escaping them correctly is not a thing to rely on.
    const child = spawn('claude', ['--model', model, '--allowedTools', ...tools, '-p', prompt], {
      cwd,
      stdio: ['ignore', 'pipe', 'pipe'],
      shell: false
    });

    let tail = '';
    const keep = (/** @type {Buffer} */ chunk) => {
      tail = `${tail}${chunk.toString()}`.slice(-2000);
    };
    child.stdout?.on('data', keep);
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
        const reason = `gave up after ${MINUTES_PER_STAGE} minutes without finishing`;
        report(stage, `failed: ${reason}`);
        killTree(child.pid);
        finish({ ok: false, reason, tail });
      },
      MINUTES_PER_STAGE * 60 * 1000
    );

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
        finish({ ok: true, tail });
        return;
      }
      const reason = `exited ${code}${tail.trim() === '' ? '' : `: ${tail.trim().slice(-400)}`}`;
      report(stage, `failed: ${reason}`);
      finish({ ok: false, reason, tail });
    });
  });
}

/**
 * @param {object} options
 * @param {string} options.dataDir
 * @param {string} options.jotDir
 * @param {string} options.nibDir Nib's notes, read for the daily principle.
 * @param {string} options.repoDir Working directory for the sessions.
 * @param {boolean} [options.force] Replace today's brief instead of skipping.
 * @param {Report} [options.onReport]
 * @returns {Promise<{ ok: boolean, skipped?: boolean, reason?: string }>}
 */
export async function runMorning({ dataDir, jotDir, nibDir, repoDir, force = false, onReport }) {
  const now = Date.now();
  const today = localDate(now);

  /** @type {Report} */
  const report = (stage, message) => {
    onReport?.(stage, message);
    try {
      appendFileSync(join(dataDir, 'morning.log'), `${new Date(now).toISOString()}  ${stage}: ${message}\n`, 'utf8');
    } catch {
      // A missing log is not a reason to skip the brief.
    }
  };

  const store = openStore({ dataDir });
  const existing = store.read(today, now);
  if (!existing.missing && existing.brief.date === today && !force) {
    report('skipped', `today's brief already exists (${today})`);
    return { ok: true, skipped: true };
  }

  let assignment;
  try {
    assignment = fetchAssignment({ dataDir, jotDir });
  } catch (err) {
    const reason = err instanceof Error ? err.message : String(err);
    report('nothing to search for', reason);
    return { ok: false, reason };
  }

  // Started now and awaited after the judge: it takes a second, the sessions
  // take minutes, and it never rejects - a failure comes back as a gap.
  const gauge = fetchCryptoFearGreed({ now });

  report('fetch', `starting on ${MODELS.fetch.id}`);
  const fetched = await session(MODELS.fetch.id, TOOLS.fetch, assignment, repoDir, report, 'fetch');
  if (!fetched.ok) {
    return { ok: false, reason: fetched.reason };
  }

  // Checked, not assumed. A session can exit 0 having written nothing, and a
  // judge handed a missing file writes a brief out of thin air. The tail goes in
  // the message: exiting 0 with no file is exactly when the session's own last
  // words are the whole explanation, and the first version threw them away.
  if (!existsSync(join(dataDir, 'world.json'))) {
    const reason = `the fetch exited cleanly but wrote no world.json${
      fetched.tail.trim() === '' ? '' : ` - it said: ${fetched.tail.trim().slice(-400)}`
    }`;
    report('fetch', reason);
    return { ok: false, reason };
  }
  report('fetch', 'done');

  report('judge', `starting on ${MODELS.judge.id}`);
  const judged = await session(MODELS.judge.id, TOOLS.judge, judgeAssignment({ dataDir, nibDir }), repoDir, report, 'judge');
  if (!judged.ok) {
    return { ok: false, reason: judged.reason };
  }

  /*
   * The reading goes in after the judge, by code, so the number on the page is
   * the publisher's and not a model's copy of it. A gap is stamped too: the
   * window says "unavailable" rather than leaving the line out.
   */
  const reading = await gauge;
  const stamped = stampGauge(dataDir, reading, today);
  report(
    'gauge',
    !stamped.ok
      ? `not written: ${stamped.reason}`
      : reading.state === 'ok'
        ? `crypto fear & greed ${reading.value} (${reading.classification})`
        : `crypto fear & greed unavailable: ${reading.reason}`
  );

  /*
   * What is due soon is read from Jot's board here, after the judge, and not by
   * either session: it is local, it is a date somebody wrote down, and a board
   * carries names that must never reach a model. A gap is stamped too, so the
   * window says "unavailable" instead of showing an empty list that reads as
   * "nothing due".
   */
  const dueSoon = readDueSoon(jotDir, now);
  const dueStamped = stampDueSoon(dataDir, dueSoon, today);
  report(
    'due soon',
    !dueStamped.ok
      ? `not written: ${dueStamped.reason}`
      : dueSoon.state === 'ok'
        ? `${dueSoon.items.length} shown${dueSoon.more > 0 ? `, ${dueSoon.more} more in Jot` : ''}`
        : `unavailable: ${dueSoon.reason}`
  );

  const after = openStore({ dataDir }).read(today, now);
  if (after.missing) {
    const reason = `the judge exited cleanly but there is still no brief for today${
      judged.tail.trim() === '' ? '' : ` - it said: ${judged.tail.trim().slice(-400)}`
    }`;
    report('judge', reason);
    return { ok: false, reason };
  }

  report(
    'done',
    `${after.brief.world.needsYou.length} need you, ${after.brief.world.worthKnowing.length} worth knowing, ${after.brief.confirm.length} to confirm`
  );
  return { ok: true };
}
