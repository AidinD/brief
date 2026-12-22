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

import { appendFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';

import { MODELS } from '../domain/models.js';
import { localDate } from '../domain/time.js';
import { openStore } from '../storage/store.js';
import { fetchAssignment, judgeAssignment } from './assignment.js';
import { session } from './session.js';
import { gatherDueSoon, stampDueSoon, writeCommitments } from './due.js';
import { fetchCryptoFearGreed, stampGauge } from './gauges.js';

/** @typedef {import('./session.js').Report} Report */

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
export async function runMorning(options) {
  // The calendar and Slack are read by a session that starts first and is
  // collected after the judge, so its minutes overlap the others' instead of
  // adding to them. If the run ends early for any reason it must not be left
  // reading Slack for nobody, hence the signal, tripped on every way out.
  const reading = new AbortController();
  try {
    return await runStages({ ...options, signal: reading.signal });
  } finally {
    reading.abort();
  }
}

/**
 * @param {Parameters<typeof runMorning>[0] & { signal: AbortSignal }} options
 * @returns {Promise<{ ok: boolean, skipped?: boolean, reason?: string }>}
 */
async function runStages({ dataDir, jotDir, nibDir, repoDir, force = false, onReport, signal }) {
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

  // Same shape, and much slower: minutes, not a second. It never rejects either;
  // a source it could not read comes back as a gap beside the list.
  const reaching = gatherDueSoon({ jotDir, repoDir, now, report, signal });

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
   * What is due soon was gathered alongside the fetch and the judge, and never by
   * either of those sessions: the Jot board is local and carries names that must never
   * reach a model, and the calendar and Slack are read by a third session that
   * can only read. A source that failed is stamped as a gap, so the window says
   * so instead of showing a list that reads as a quiet week.
   */
  const { dueSoon, commitments } = await reaching;
  const dueStamped = stampDueSoon(dataDir, dueSoon, today);
  report(
    'due soon',
    !dueStamped.ok
      ? `not written: ${dueStamped.reason}`
      : dueSoon.state === 'ok'
        ? `${dueSoon.items.length} shown${dueSoon.more > 0 ? `, ${dueSoon.more} more` : ''}${dueSoon.gaps.length > 0 ? `, could not read: ${dueSoon.gaps.map((gap) => gap.source).join(', ')}` : ''}`
        : `unavailable: ${dueSoon.reason}`
  );

  if (commitments !== null) {
    const left = writeCommitments(dataDir, commitments);
    report('commitments', left.ok ? `calendar ${commitments.calendar.status}, slack ${commitments.slack.status}` : `not written: ${left.error}`);
  }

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
