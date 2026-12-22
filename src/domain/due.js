/**
 * What is due soon: the commitments that expire this week, drawn from Jot.
 *
 * Brief already says what you are behind on (Tend) and what the world did
 * (search). This is the third thing a morning needs: what you have promised
 * yourself that runs out soon. A deadline on a card is a fact somebody wrote
 * down, so unlike the world half this is read by code and never by a model - a
 * date that passed through a model is a date nobody can vouch for, which is the
 * reasoning behind the Fear & Greed line too.
 *
 * Two boundaries, checked with the same rules, as with the gauge:
 *
 *  - `dueSoonFromJot` reads Jot's board in the morning run and decides what
 *    counts;
 *  - `parseDueSoon` reads the section back out of `brief.json` for the window,
 *    which is a hand-editable file and so a boundary of its own.
 *
 * Either one failing gives `{ state: 'unavailable', reason }`, never a partial
 * list. A section that is sometimes silently missing teaches the reader that its
 * absence means nothing; "nothing due" and "could not read the board" must look
 * different.
 *
 * The item carries a `source` so that calendar events and Slack promises can sit
 * in the same list later. Only `jot` is written today: those two need a
 * connector, which only a Claude session can reach, and that is a separate
 * decision (DECISIONS.md, 2026-12-22).
 *
 * Nothing here counts toward "N things need you". A due date is something the
 * reader already knows about; the masthead sentence stays about what is new.
 */

import { localDate } from './time.js';

/** How far ahead "soon" reaches. Overdue is always in. */
export const DUE_WITHIN_DAYS = 3;

/** Where an item can come from. Only `jot` is written by the morning run so far. */
export const DUE_SOURCES = ['jot', 'calendar', 'slack'];

/** Jot's own statuses that mean the card is still a commitment. */
const OPEN_STATUSES = ['open', 'in-progress', 'review'];

/**
 * @typedef {object} DueItem
 * @property {string} id Stable, so a card that stays due is the same line twice.
 * @property {string} text What was promised, as written.
 * @property {string} due `YYYY-MM-DD`, local.
 * @property {'jot' | 'calendar' | 'slack'} source
 * @property {string} [anchor] The Jot category, the calendar, the channel.
 * @property {string} [status] The card's own status, for a Jot item.
 * @property {string} [label] How far off it is in words. Derived on read, never stored.
 * @property {boolean} [overdue] Derived on read, never stored.
 */

/**
 * @typedef {{ state: 'ok', items: DueItem[], more: number, withinDays: number }
 *   | { state: 'unavailable', reason: string }} DueSoon
 */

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
 * Pick the cards that are overdue or due within the window, soonest first.
 *
 * Soonest first means the most overdue first: a card four months late is the
 * most expired thing on the board, and it is the reader's to either do or to
 * move the date on. Not a verdict on it - the page says how late, nothing more.
 *
 * `review` counts as open. A card in review is finished work waiting for its
 * owner to check it, which is a promise still standing; only `done` ends one.
 *
 * @param {unknown} data The parsed `todos.json`.
 * @param {number} now
 * @param {object} options
 * @param {number} options.limit Items kept; the rest are only counted.
 * @param {number} [options.withinDays]
 * @returns {DueSoon}
 */
export function dueSoonFromJot(data, now, { limit, withinDays = DUE_WITHIN_DAYS }) {
  const board = data !== null && typeof data === 'object' ? /** @type {any} */ (data) : null;
  if (board === null || !Array.isArray(board.todos)) {
    return { state: 'unavailable', reason: 'the Jot board did not have the shape it should' };
  }
  const categories = new Map(
    (Array.isArray(board.categories) ? board.categories : []).map((/** @type {any} */ c) => [c?.id, String(c?.name ?? '')])
  );
  const today = localDate(now);

  /** @type {DueItem[]} */
  const due = [];
  for (const todo of board.todos) {
    if (!OPEN_STATUSES.includes(todo?.status) || typeof todo?.text !== 'string' || todo.text.trim() === '') {
      continue;
    }
    if (typeof todo.deadline !== 'number' || !Number.isFinite(todo.deadline)) {
      continue;
    }
    const day = localDate(todo.deadline);
    if (daysUntil(day, today) > withinDays) {
      continue;
    }
    due.push({
      id: `jot:${String(todo.id ?? todo.text)}`,
      text: todo.text.trim(),
      due: day,
      source: 'jot',
      anchor: categories.get(todo.categoryId) || undefined,
      status: todo.status
    });
  }

  due.sort((a, b) => (a.due < b.due ? -1 : a.due > b.due ? 1 : a.text.localeCompare(b.text)));
  return { state: 'ok', items: due.slice(0, limit), more: Math.max(0, due.length - limit), withinDays };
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
  return { items: dueSoon.items, more: dueSoon.more, withinDays: dueSoon.withinDays };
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
    items: dueSoon.items.map((item) => ({ ...item, label: dueLabel(item.due, date), overdue: daysUntil(item.due, date) < 0 }))
  };
}

/**
 * Read the section back out of `brief.json`, as the window draws it.
 *
 * Whole or nothing: one item in a shape it should not have makes the section
 * unavailable, with the reason, rather than quietly drawing a shorter list. A
 * short list reads as a quiet week.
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
    if (text === '' || !isDate(item?.due) || !DUE_SOURCES.includes(item?.source)) {
      return { state: 'unavailable', reason: 'an item was in a shape it should not have' };
    }
    items.push({
      id: typeof item.id === 'string' && item.id !== '' ? item.id : `${item.source}:${text}`,
      text,
      due: item.due,
      source: item.source,
      anchor: typeof item.anchor === 'string' && item.anchor.trim() !== '' ? item.anchor.trim() : undefined,
      status: typeof item.status === 'string' && item.status !== '' ? item.status : undefined
    });
  }

  const more = Number.isInteger(entry.more) && entry.more > 0 ? entry.more : 0;
  const withinDays =
    Number.isInteger(entry.withinDays) && entry.withinDays >= 1 && entry.withinDays <= 30 ? entry.withinDays : DUE_WITHIN_DAYS;
  return { state: 'ok', items, more, withinDays };
}
