/**
 * Gathering what is due soon, and stamping it into today's brief.
 *
 * Three sources, read two ways. Jot is read here, by code, from a local file:
 * read-only, and never sent anywhere. The calendar and Slack are only reachable
 * from a Claude session, so a third headless session reads them - and is built to
 * be unable to change anything, not merely told not to (see `REACH_TOOLS`).
 *
 * ## What the reach session may touch
 *
 * Exactly the read tools it needs, by their full names, and nothing else: no
 * `Write`, no `Bash`, no tool that posts, reacts, schedules, creates or deletes.
 * It answers by printing one JSON object, which this module reads from the
 * session's output. That is deliberate - a session allowed to write a file is a
 * session whose Slack paraphrases land on disk, and nothing it read in Slack
 * should exist anywhere but `brief.json`, in the reader's own words for their own
 * promise, with a channel or person as the anchor.
 *
 * Both connector tools are deferred, so the session also needs `ToolSearch` to
 * load their schemas. Without it the session finds neither and says so, which is
 * how this was found on 2026-12-22.
 *
 * ## It never takes the morning down
 *
 * The session is the slowest and least predictable half of this. A timeout, a
 * connector that needs signing in again, a limit hit: each becomes a stated gap
 * beside the list, and Jot is still stamped. Never throws.
 *
 * Same stamping discipline as `gauges.js`: today's brief only, temporary file and
 * rename, so the watching window never sees a half-written one.
 */

import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { stripBom } from 'keel/storage';

import { LIMITS } from '../domain/brief.js';
import {
  assembleDueSoon,
  candidatesFromCalendar,
  candidatesFromJot,
  candidatesFromSlack,
  dueSoonForBrief
} from '../domain/due.js';
import { MODELS } from '../domain/models.js';
import { reachAssignment } from './assignment.js';
import { session } from './session.js';

/**
 * Everything the reach session is allowed to call, and nothing more.
 *
 * The names are the ones a headless session gives the claude.ai connectors. They
 * are listed in full because a wildcard would grant the write tools beside them
 * (`slack_send_message`, `create_event`, `delete_event` and the rest live in the
 * same connectors). If a connector is renamed the session finds no tool, says so,
 * and the section shows a gap - which is the safe way to fail.
 */
export const REACH_TOOLS = [
  'ToolSearch',
  'mcp__claude_ai_Google_Calendar__list_calendars',
  'mcp__claude_ai_Google_Calendar__list_events',
  'mcp__claude_ai_Slack__slack_read_user_profile',
  'mcp__claude_ai_Slack__slack_search_public_and_private',
  'mcp__claude_ai_Slack__slack_read_thread',
  'mcp__claude_ai_Slack__slack_read_channel'
];

/**
 * Reading a week of Slack took four minutes alone and more than seven in a full
 * morning run, so it is given ten. That is affordable because it does not queue
 * behind the fetch and the judge: `runMorning` starts it first and collects it
 * after, and it is stopped if the run ends early.
 */
const REACH_MINUTES = 10;

/**
 * @param {string} jotDir
 * @param {number} now
 * @returns {import('../domain/due.js').Candidates}
 */
export function readJotCandidates(jotDir, now) {
  const path = join(jotDir, 'todos.json');
  if (!existsSync(path)) {
    return { state: 'unavailable', reason: 'there is no Jot board where Brief looks for one' };
  }
  let data;
  try {
    data = JSON.parse(stripBom(readFileSync(path, 'utf8')));
  } catch {
    return { state: 'unavailable', reason: 'the Jot board could not be read as JSON' };
  }
  return candidatesFromJot(data, now);
}

/**
 * The one JSON object in what the session printed.
 *
 * A model asked to print only JSON still sometimes wraps it in a sentence or a
 * code fence. Taking the outermost braces is forgiving about that and still
 * strict about the thing that matters: what is inside has to parse.
 *
 * @param {string} output
 * @returns {{ ok: true, answer: any } | { ok: false, reason: string }}
 */
export function readReachAnswer(output) {
  const start = output.indexOf('{');
  const end = output.lastIndexOf('}');
  if (start === -1 || end <= start) {
    return { ok: false, reason: 'the session printed no answer' };
  }
  try {
    return { ok: true, answer: JSON.parse(output.slice(start, end + 1)) };
  } catch {
    return { ok: false, reason: 'the session printed something that was not JSON' };
  }
}

/**
 * Read the calendar and Slack through the reach session.
 *
 * @param {object} options
 * @param {string} options.repoDir
 * @param {number} options.now
 * @param {import('./session.js').Report} options.report
 * @param {AbortSignal} [options.signal]
 * @returns {Promise<{ calendar: import('../domain/due.js').Candidates, slack: import('../domain/due.js').Candidates, ran?: string }>}
 */
export async function readReachCandidates({ repoDir, now, report, signal }) {
  /** @param {string} reason @returns {import('../domain/due.js').Candidates} */
  const gap = (reason) => ({ state: 'unavailable', reason });

  report('reach', `starting on ${MODELS.reach.id}`);
  const ran = await session(MODELS.reach.id, REACH_TOOLS, reachAssignment({ now }), repoDir, report, 'reach', {
    minutes: REACH_MINUTES,
    capture: true,
    signal
  });
  if (!ran.ok) {
    const reason = ran.reason ?? 'the session did not finish';
    return { calendar: gap(reason), slack: gap(reason) };
  }
  const answer = readReachAnswer(ran.output ?? '');
  if (!answer.ok) {
    return { calendar: gap(answer.reason), slack: gap(answer.reason) };
  }
  const read = answer.answer?.slack?.read;
  const model = typeof answer.answer?.model === 'string' ? answer.answer.model.trim() : '';
  const calendar = candidatesFromCalendar(answer.answer?.calendar, now);
  const slack = candidatesFromSlack(answer.answer?.slack, now);
  // Counts only, never a word of what was read: this log sits in a synced folder.
  // It is the one place to see how many promises were found before the cap of
  // five and the seats decided which of them are shown.
  report(
    'reach',
    `${typeof read === 'number' ? `read ${read} of your Slack messages` : 'did not say how many Slack messages it read'}; ` +
      `${slack.state === 'ok' ? `${slack.items.length} open promises` : 'Slack unreadable'}; ` +
      `${calendar.state === 'ok' ? `${calendar.items.length} events ahead` : 'calendar unreadable'}`
  );
  return { calendar, slack, ran: model === '' ? undefined : model };
}

/**
 * Gather every source and merge them into the section.
 *
 * @param {object} options
 * @param {string} options.jotDir
 * @param {string} options.repoDir
 * @param {number} options.now
 * @param {import('./session.js').Report} options.report
 * @param {boolean} [options.reach] False reads Jot alone, for a check that must not spend a session.
 * @param {AbortSignal} [options.signal] Ends the session if the run it belongs to does.
 * @returns {Promise<import('../domain/due.js').DueSoon>}
 */
export async function gatherDueSoon({ jotDir, repoDir, now, report, reach = true, signal }) {
  const jot = readJotCandidates(jotDir, now);
  if (!reach) {
    return assembleDueSoon({ jot }, { now, limit: LIMITS.dueSoon });
  }
  const { calendar, slack, ran } = await readReachCandidates({ repoDir, now, report, signal });
  return assembleDueSoon({ jot, calendar, slack }, { now, limit: LIMITS.dueSoon, ran });
}

/**
 * @param {string} dataDir
 * @param {import('../domain/due.js').DueSoon} dueSoon
 * @param {string} date `YYYY-MM-DD`, local - the day the brief is for.
 * @returns {{ ok: true } | { ok: false, reason: string }}
 */
export function stampDueSoon(dataDir, dueSoon, date) {
  const path = join(dataDir, 'brief.json');
  let brief;
  try {
    brief = JSON.parse(stripBom(readFileSync(path, 'utf8')));
  } catch (err) {
    return { ok: false, reason: `brief.json could not be read: ${err instanceof Error ? err.message : String(err)}` };
  }
  if (brief === null || typeof brief !== 'object' || Array.isArray(brief)) {
    return { ok: false, reason: 'brief.json is not an object' };
  }
  if (brief.date !== date) {
    return { ok: false, reason: `brief.json is for ${String(brief.date)}, not ${date}` };
  }
  brief.dueSoon = dueSoonForBrief(dueSoon);
  const tmp = join(dataDir, `brief.json.${process.pid}.tmp`);
  writeFileSync(tmp, JSON.stringify(brief, null, 2), 'utf8');
  renameSync(tmp, path);
  return { ok: true };
}
