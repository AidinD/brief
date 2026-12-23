/**
 * What Brief leaves for other apps: today's promises and the times that are taken.
 *
 * Brief's own section is cut to a handful of lines, which is right for a page and
 * useless to anything that has to know whether a meeting is on. This is the same
 * morning's reading before the cut, so that one session reads the calendar and
 * Slack and every app lives off it.
 *
 * It holds as little as answers the question. Meetings are start and end, with no
 * title and no calendar, because knowing that a time is taken is all anyone needs.
 * Promises are the paraphrases `brief.json` carries, and what is needed to go back
 * to where each was made: the link, who it was to, and that one message, capped.
 * The message is here because a paraphrase alone was not enough to recognise a
 * promise by, and the file is replaced at every run.
 *
 * The task board is not in here on purpose: it is a local file, and the rule for it
 * is `keel/commitments`, so a reader applies it live instead of trusting a copy
 * from the morning. DECISIONS.md, 2026-12-22.
 */

import { localDate } from 'keel/commitments';

/** Raised when a reader of an older file would misunderstand a newer one. */
export const COMMITMENTS_VERSION = 1;

/** @typedef {{ start: number, end: number }} Meeting Epoch milliseconds. */
/** @typedef {{ state: 'ok', meetings: Meeting[] } | { state: 'unavailable', reason: string }} Meetings */

const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;

/**
 * The times that are taken, out of what the reach session read.
 *
 * Unlike the section, this keeps events without a title and ones already over, and
 * drops all-day events and those marked free: the question is whether the person is
 * occupied, not whether they need reminding.
 *
 * One timed event that cannot be placed makes the whole calendar unavailable. A
 * list with a hole in it looks complete, and the hole is a meeting somebody gets
 * interrupted in.
 *
 * @param {unknown} raw The `calendar` part of the session's answer.
 * @returns {Meetings}
 */
export function meetingsFromCalendar(raw) {
  const part = raw !== null && typeof raw === 'object' ? /** @type {any} */ (raw) : null;
  if (part === null || part.ok === false || !Array.isArray(part.events)) {
    return { state: 'unavailable', reason: 'the calendar could not be read' };
  }
  /** @type {Map<string, Meeting>} */
  const found = new Map();
  for (const event of part.events) {
    if (event?.allDay === true || event?.free === true || DATE_ONLY.test(String(event?.start))) {
      continue;
    }
    const start = Date.parse(event?.start);
    const end = Date.parse(event?.end);
    if (!(end >= start)) {
      return { state: 'unavailable', reason: 'an event came back without a usable start and end' };
    }
    found.set(`${start}-${end}`, { start, end });
  }
  return { state: 'ok', meetings: [...found.values()].sort((a, b) => a.start - b.start || a.end - b.end) };
}

/**
 * The file, as written to `commitments.json`. The shape is docs/format.md.
 *
 * @param {object} read
 * @param {number} read.now
 * @param {Meetings} read.meetings
 * @param {import('./due.js').Candidates} read.slack
 */
export function commitmentsFile({ now, meetings, slack }) {
  /** @param {string} reason */
  const failed = (reason) => ({ status: 'failed', reason });
  return {
    version: COMMITMENTS_VERSION,
    date: localDate(now),
    readAt: now,
    calendar: meetings.state === 'ok' ? { status: 'read', meetings: meetings.meetings } : failed(meetings.reason),
    slack:
      slack.state === 'ok'
        ? { status: 'read', promises: slack.items.map(({ id, text, due, promised, anchor, to, link, message, maybeDone }) => ({ id, text, due, promised, anchor, to, link, message, maybeDone })) }
        : failed(slack.reason)
  };
}

/** @typedef {ReturnType<typeof commitmentsFile>} CommitmentsFile */
