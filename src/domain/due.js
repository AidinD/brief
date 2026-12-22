/**
 * What is due soon: the reader's own commitments that run out within days.
 *
 * Brief already says what you are behind on (Tend) and what the world did
 * (search). This is the third thing a morning needs: what you have promised, or
 * been booked into, that comes up soon. Three places hold those, and they are
 * different in kind:
 *
 *   Jot       cards with a deadline. Read by code, from a local file.
 *   Calendar  events today and tomorrow. Read by a session, through a connector.
 *   Slack     things you said you would do and have not visibly done. Read by a
 *             session, through a connector, and paraphrased - nothing a
 *             colleague wrote is ever quoted.
 *
 * All three arrive here as *candidates* and are merged into one list: soonest
 * first, at most `limit`, the rest only counted. A brief has a bottom, and a
 * commitments list that grows with the week is the backlog this app exists not to
 * be.
 *
 * ## Whole or unavailable
 *
 * Each source can fail on its own, and a failure is stated, never smoothed over:
 * a source that could not be read shows as a gap beside the list, because a
 * short list reads as a quiet week and "the calendar could not be read" is a
 * different sentence. Only when every source failed is the whole section
 * unavailable.
 *
 * ## Each source gets a seat
 *
 * Strictly soonest-first has a failure mode that showed up on the real board: a
 * card four months overdue and two more three weeks late sort ahead of
 * everything, fill most of five places, and the calendar and Slack - the things
 * the section was asked to add - never appear. So after the cut, a source that
 * has candidates but none shown takes the last place held by a source with more
 * than one. The order stays soonest-first; only who is on the list changes, and
 * only enough to be seen. DECISIONS.md, 2026-12-22.
 *
 * Nothing here counts toward "N things need you". A due date is something the
 * reader already knows about; the masthead sentence stays about what is new.
 */

import { localDate } from './time.js';

/** How far ahead a Jot deadline reaches. Overdue is always in. */
export const DUE_WITHIN_DAYS = 3;

/**
 * How late a Jot card may be and still count as "soon".
 *
 * A card 7 days late is in; 8 is out. "More than a week" is the reader's own
 * rule, so the boundary is on the side of showing it: the eighth day is the first
 * one it vanishes. Past that it is no longer soon, it is a decision somebody keeps
 * not making, and Jot still holds it.
 */
export const JOT_LATE_DAYS = 7;

/** How many days of calendar: today and tomorrow. */
export const CALENDAR_DAYS = 2;

/** How far back a Slack promise is looked for. Older ones are a different conversation. */
export const SLACK_LOOKBACK_DAYS = 7;

/** Where an item can come from, in the order they win a tie. */
/** @type {readonly ('jot' | 'calendar' | 'slack')[]} */
export const DUE_SOURCES = ['jot', 'calendar', 'slack'];

/** Jot's own statuses that mean the card is still a commitment. */
const OPEN_STATUSES = ['open', 'in-progress', 'review'];

/** Long enough for a sentence, short enough that a model cannot smuggle a message in. */
const MAX_TEXT = 160;

/**
 * @typedef {object} DueItem
 * @property {string} id Stable, so a card that stays due is the same line twice.
 * @property {string} text What it is: a card, an event title, a paraphrased promise.
 * @property {string} [due] `YYYY-MM-DD`, local. A Slack promise may have none.
 * @property {string} [time] `HH:MM`, local, for a calendar event that has one.
 * @property {'jot' | 'calendar' | 'slack'} source
 * @property {string} [anchor] The Jot category, the calendar, the channel or person.
 * @property {string} [status] The card's own status, for a Jot item.
 * @property {string} [promised] `YYYY-MM-DD` the promise was made, for a Slack item.
 * @property {string} [label] How far off it is in words. Derived on read, never stored.
 * @property {boolean} [overdue] Derived on read, never stored.
 */

/** @typedef {{ source: 'jot' | 'calendar' | 'slack', reason: string }} Gap */

/**
 * @typedef {{ state: 'ok', items: DueItem[], more: number, withinDays: number, gaps: Gap[], ran?: string }
 *   | { state: 'unavailable', reason: string }} DueSoon
 */

/** @typedef {{ state: 'ok', items: DueItem[] } | { state: 'unavailable', reason: string }} Candidates */

/** @param {string} date `YYYY-MM-DD` */
function dayNumber(date) {
  const [year, month, day] = date.split('-').map(Number);
  // UTC on purpose: a day count that crosses a daylight-saving change must not
  // come out as 23 or 25 hours rounded the wrong way.
  return Math.round(Date.UTC(year, month - 1, day) / 86400000);
}

/** @param {unknown} value */
const isDate = (value) => {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return false;
  }
  const [year, month, day] = value.split('-').map(Number);
  const parsed = new Date(Date.UTC(year, month - 1, day));
  return parsed.getUTCFullYear() === year && parsed.getUTCMonth() === month - 1 && parsed.getUTCDate() === day;
};

/** @param {unknown} value */
const isTime = (value) => typeof value === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(value);

/** @param {unknown} value */
const clean = (value) => (typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, MAX_TEXT) : '');

/**
 * Whole days from `today` to `due`. Negative when it has passed.
 *
 * @param {string} due @param {string} today both `YYYY-MM-DD`
 */
export const daysUntil = (due, today) => dayNumber(due) - dayNumber(today);

/**
 * The words for how far off it is.
 *
 * @param {string} due @param {string} today
 */
export function dueLabel(due, today) {
  const days = daysUntil(due, today);
  if (days < 0) {
    return `Overdue ${-days} day${days === -1 ? '' : 's'}`;
  }
  if (days === 0) {
    return 'Today';
  }
  return days === 1 ? 'Tomorrow' : `In ${days} days`;
}

/**
 * Pick the Jot cards that are up to a week overdue or due within the window.
 *
 * `review` counts as open. A card in review is finished work waiting for its
 * owner to check it, which is a promise still standing; only `done` ends one.
 *
 * @param {unknown} data The parsed `todos.json`.
 * @param {number} now
 * @param {number} [withinDays]
 * @returns {Candidates}
 */
export function candidatesFromJot(data, now, withinDays = DUE_WITHIN_DAYS) {
  const board = data !== null && typeof data === 'object' ? /** @type {any} */ (data) : null;
  if (board === null || !Array.isArray(board.todos)) {
    return { state: 'unavailable', reason: 'the Jot board did not have the shape it should' };
  }
  const categories = new Map(
    (Array.isArray(board.categories) ? board.categories : []).map((/** @type {any} */ c) => [c?.id, String(c?.name ?? '')])
  );
  const today = localDate(now);

  /** @type {DueItem[]} */
  const items = [];
  for (const todo of board.todos) {
    if (!OPEN_STATUSES.includes(todo?.status) || typeof todo?.text !== 'string' || todo.text.trim() === '') {
      continue;
    }
    if (typeof todo.deadline !== 'number' || !Number.isFinite(todo.deadline)) {
      continue;
    }
    const day = localDate(todo.deadline);
    const ahead = daysUntil(day, today);
    if (ahead > withinDays || ahead < -JOT_LATE_DAYS) {
      continue;
    }
    items.push({
      id: `jot:${String(todo.id ?? todo.text)}`,
      text: todo.text.trim(),
      due: day,
      source: 'jot',
      anchor: categories.get(todo.categoryId) || undefined,
      status: todo.status
    });
  }
  return { state: 'ok', items };
}

/**
 * Pick today's and tomorrow's events out of what the reach session read.
 *
 * Checked again here although the session was told the rules: it is a model, and
 * the file it answers in is a boundary. An event with no title says nothing
 * ("Busy" is not a thing to be reminded of), one that ended before now is no
 * longer ahead of you, and the same meeting on two calendars is one meeting.
 *
 * @param {unknown} raw The `calendar` part of the session's answer.
 * @param {number} now
 * @returns {Candidates}
 */
export function candidatesFromCalendar(raw, now) {
  const part = raw !== null && typeof raw === 'object' ? /** @type {any} */ (raw) : null;
  if (part === null) {
    return { state: 'unavailable', reason: 'the session did not report on the calendar' };
  }
  if (part.ok === false) {
    return { state: 'unavailable', reason: clean(part.reason) || 'the session could not read it' };
  }
  if (!Array.isArray(part.events)) {
    return { state: 'unavailable', reason: 'the calendar answer had no list of events' };
  }
  const today = localDate(now);

  /** @type {Map<string, DueItem>} */
  const found = new Map();
  for (const event of part.events) {
    const title = clean(event?.title);
    const start = typeof event?.start === 'string' ? event.start : '';
    if (title === '' || start === '') {
      continue;
    }
    const allDay = event.allDay === true || /^\d{4}-\d{2}-\d{2}$/.test(start);
    let day;
    let time;
    if (allDay) {
      day = start.slice(0, 10);
      if (!isDate(day)) {
        continue;
      }
    } else {
      const at = new Date(start);
      if (Number.isNaN(at.getTime())) {
        continue;
      }
      day = localDate(at.getTime());
      time = `${String(at.getHours()).padStart(2, '0')}:${String(at.getMinutes()).padStart(2, '0')}`;
      const end = typeof event.end === 'string' ? new Date(event.end).getTime() : Number.NaN;
      if (!Number.isNaN(end) && end < now) {
        continue;
      }
    }
    const ahead = daysUntil(day, today);
    if (ahead < 0 || ahead >= CALENDAR_DAYS) {
      continue;
    }
    const key = `${title}|${day}|${time ?? ''}`;
    if (!found.has(key)) {
      found.set(key, {
        id: `calendar:${key}`,
        text: title,
        due: day,
        time,
        source: 'calendar',
        anchor: clean(event.calendar) || undefined
      });
    }
  }
  return { state: 'ok', items: [...found.values()] };
}

/**
 * Pick the promises out of what the reach session read in Slack.
 *
 * What arrives is the session's own paraphrase and an anchor, never a message.
 * The length is clipped here because a paraphrase that runs to a paragraph is a
 * quotation by another name.
 *
 * @param {unknown} raw The `slack` part of the session's answer.
 * @param {number} now
 * @returns {Candidates}
 */
export function candidatesFromSlack(raw, now) {
  const part = raw !== null && typeof raw === 'object' ? /** @type {any} */ (raw) : null;
  if (part === null) {
    return { state: 'unavailable', reason: 'the session did not report on Slack' };
  }
  if (part.ok === false) {
    return { state: 'unavailable', reason: clean(part.reason) || 'the session could not read it' };
  }
  if (!Array.isArray(part.promises)) {
    return { state: 'unavailable', reason: 'the Slack answer had no list of promises' };
  }
  const today = localDate(now);

  /** @type {Map<string, DueItem>} */
  const found = new Map();
  for (const promise of part.promises) {
    const text = clean(promise?.promise);
    if (text === '' || !isDate(promise?.promised)) {
      continue;
    }
    if (daysUntil(promise.promised, today) < -(SLACK_LOOKBACK_DAYS + 1) || daysUntil(promise.promised, today) > 0) {
      continue;
    }
    const anchor = clean(promise.anchor) || undefined;
    const key = `${promise.promised}|${anchor ?? ''}|${text}`;
    if (!found.has(key)) {
      found.set(key, {
        id: `slack:${key}`,
        text,
        due: isDate(promise.by) ? promise.by : undefined,
        source: 'slack',
        anchor,
        promised: promise.promised
      });
    }
  }
  return { state: 'ok', items: [...found.values()] };
}

/**
 * Soonest first. An undated Slack promise is open now, so it sorts as today.
 *
 * @param {DueItem[]} items @param {string} today
 */
function soonestFirst(items, today) {
  /** @param {DueItem} item */
  const when = (item) => dayNumber(item.due ?? today);
  return [...items].sort(
    (a, b) =>
      when(a) - when(b) ||
      (a.time ?? '').localeCompare(b.time ?? '') ||
      DUE_SOURCES.indexOf(a.source) - DUE_SOURCES.indexOf(b.source) ||
      a.text.localeCompare(b.text)
  );
}

/**
 * Merge the sources into one capped list.
 *
 * @param {{ jot?: Candidates, calendar?: Candidates, slack?: Candidates }} parts
 *   A source left out was not attempted, which is not the same as one that failed.
 * @param {object} options
 * @param {number} options.now
 * @param {number} options.limit Items kept; the rest are only counted.
 * @param {number} [options.withinDays]
 * @param {string} [options.ran] The model the reach session says it was.
 * @returns {DueSoon}
 */
export function assembleDueSoon(parts, { now, limit, withinDays = DUE_WITHIN_DAYS, ran }) {
  const today = localDate(now);
  /** @type {Gap[]} */
  const gaps = [];
  /** @type {DueItem[]} */
  const all = [];
  let attempted = 0;

  for (const source of DUE_SOURCES) {
    const part = parts[source];
    if (part === undefined) {
      continue;
    }
    attempted += 1;
    if (part.state === 'ok') {
      all.push(...part.items);
    } else {
      gaps.push({ source, reason: part.reason });
    }
  }
  if (attempted === 0 || gaps.length === attempted) {
    return { state: 'unavailable', reason: gaps.map((gap) => `${gap.source}: ${gap.reason}`).join('; ') || 'nothing was read' };
  }

  const ordered = soonestFirst(all, today);
  const shown = ordered.slice(0, limit);

  for (const source of DUE_SOURCES) {
    if (shown.some((item) => item.source === source)) {
      continue;
    }
    const wanted = ordered.find((item) => item.source === source);
    if (wanted === undefined) {
      continue;
    }
    // The last place held by a source that has more than one. Never the only
    // place a source has: a seat taken from one source is not given to another
    // by taking the first away.
    for (let at = shown.length - 1; at >= 0; at -= 1) {
      if (shown.filter((item) => item.source === shown[at].source).length > 1) {
        shown.splice(at, 1, wanted);
        break;
      }
    }
  }

  return {
    state: 'ok',
    items: soonestFirst(shown, today),
    more: Math.max(0, all.length - shown.length),
    withinDays,
    gaps,
    ran
  };
}

/**
 * What the morning run writes into `brief.json`.
 *
 * @param {DueSoon} dueSoon
 */
export function dueSoonForBrief(dueSoon) {
  if (dueSoon.state !== 'ok') {
    return { unavailable: dueSoon.reason };
  }
  return { items: dueSoon.items, more: dueSoon.more, withinDays: dueSoon.withinDays, gaps: dueSoon.gaps, ran: dueSoon.ran };
}

/**
 * Add the words for how far off each item is, measured against the day the brief
 * is for.
 *
 * Derived here, once, so the window needs no date arithmetic of its own and a
 * hand edit cannot make a late item read as on time. Against the brief's date and
 * not against today: a brief that is a day old already carries a warning, and
 * what it said was right on the morning it was written.
 *
 * @param {DueSoon} dueSoon @param {string} date `YYYY-MM-DD`
 * @returns {DueSoon}
 */
export function labelDueSoon(dueSoon, date) {
  if (dueSoon.state !== 'ok' || !isDate(date)) {
    return dueSoon;
  }
  return {
    ...dueSoon,
    items: dueSoon.items.map((item) => {
      if (item.due !== undefined) {
        const base = dueLabel(item.due, date);
        return {
          ...item,
          label: item.time !== undefined ? `${base} ${item.time}` : base,
          overdue: daysUntil(item.due, date) < 0
        };
      }
      const ago = item.promised !== undefined ? -daysUntil(item.promised, date) : 0;
      return {
        ...item,
        label: ago <= 0 ? 'Promised today' : ago === 1 ? 'Promised yesterday' : `Promised ${ago} days ago`,
        overdue: false
      };
    })
  };
}

/**
 * Read the section back out of `brief.json`, as the window draws it.
 *
 * Whole or nothing: one item in a shape it should not have makes the section
 * unavailable, with the reason, rather than quietly drawing a shorter list.
 *
 * @param {unknown} raw
 * @returns {DueSoon}
 */
export function parseDueSoon(raw) {
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) {
    return { state: 'unavailable', reason: 'this brief was written without it' };
  }
  const entry = /** @type {any} */ (raw);
  if (typeof entry.unavailable === 'string') {
    return { state: 'unavailable', reason: entry.unavailable.trim() || 'no reason was given' };
  }
  if (!Array.isArray(entry.items)) {
    return { state: 'unavailable', reason: 'the section had no list of items' };
  }

  /** @type {DueItem[]} */
  const items = [];
  for (const item of entry.items) {
    const text = typeof item?.text === 'string' ? item.text.trim() : '';
    const source = item?.source;
    const shaped =
      text !== '' &&
      DUE_SOURCES.includes(source) &&
      (item.due === undefined || isDate(item.due)) &&
      (item.time === undefined || isTime(item.time)) &&
      (item.promised === undefined || isDate(item.promised)) &&
      (source === 'slack' ? isDate(item.promised) : isDate(item.due));
    if (!shaped) {
      return { state: 'unavailable', reason: 'an item was in a shape it should not have' };
    }
    items.push({
      id: typeof item.id === 'string' && item.id !== '' ? item.id : `${source}:${text}`,
      text,
      due: item.due,
      time: item.time,
      source,
      anchor: typeof item.anchor === 'string' && item.anchor.trim() !== '' ? item.anchor.trim() : undefined,
      status: typeof item.status === 'string' && item.status !== '' ? item.status : undefined,
      promised: item.promised
    });
  }

  /** @type {Gap[]} */
  const gaps = [];
  for (const gap of Array.isArray(entry.gaps) ? entry.gaps : []) {
    if (DUE_SOURCES.includes(gap?.source) && typeof gap?.reason === 'string' && gap.reason.trim() !== '') {
      gaps.push({ source: gap.source, reason: gap.reason.trim() });
    }
  }

  const more = Number.isInteger(entry.more) && entry.more > 0 ? entry.more : 0;
  const withinDays =
    Number.isInteger(entry.withinDays) && entry.withinDays >= 1 && entry.withinDays <= 30 ? entry.withinDays : DUE_WITHIN_DAYS;
  return {
    state: 'ok',
    items,
    more,
    withinDays,
    gaps,
    ran: typeof entry.ran === 'string' && entry.ran.trim() !== '' ? entry.ran.trim() : undefined
  };
}
