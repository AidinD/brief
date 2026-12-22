/**
 * Dates, in local time.
 *
 * A brief is for a day, and "a day" is the one you are standing in - not UTC.
 * `toISOString().slice(0, 10)` is the obvious way to do this and is wrong for
 * anyone east of Greenwich for part of every evening: at 01:00 in Stockholm it
 * hands back yesterday, so the morning brief would look stale at breakfast.
 *
 * The day itself comes from keel, where the rule for what is due lives too: two
 * answers to "which day is it" would put a card on the wrong side of a limit.
 */

import { localDate } from 'keel/commitments';

export { localDate };

/**
 * "today", "yesterday", or the date itself.
 *
 * @param {string} date `YYYY-MM-DD`
 * @param {number} now
 */
export function relativeDay(date, now) {
  const today = localDate(now);
  if (date === today) {
    return 'today';
  }
  if (date === localDate(now - 24 * 60 * 60 * 1000)) {
    return 'yesterday';
  }
  return date;
}
