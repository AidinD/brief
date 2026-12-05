/**
 * The Crypto Fear & Greed reading: what counts as one, and when there is none.
 *
 * Every other figure on the page arrives as prose a model wrote. This one is a
 * number copied from its publisher by code, because a number that passes through
 * two models on its way to the page is a number nobody can vouch for - and the
 * first month of the interest asking for it produced headlines that said
 * "standing gauge" and no value at all.
 *
 * Two boundaries, checked with the same rules:
 *
 *  - the publisher's response, read by `readFearGreedResponse` in the morning run;
 *  - the reading as written into `brief.json`, read back by `parseGauge` when the
 *    window draws it. That file is hand-editable and model-adjacent, so it is a
 *    boundary too.
 *
 * Either one failing gives `{ state: 'unavailable', reason }`, never a number.
 * The page shows the gap. A stale or guessed figure in a line about money is
 * worse than an empty one, because it reads exactly like a right one.
 *
 * Nothing here says what a reading means for anyone's money. The line reports
 * the value, the publisher's own label for it, and how it compares with the
 * days before - all facts. See "Market levels get in. Predictions do not." in
 * DECISIONS.md.
 */

/** Where the reading comes from. Fixed: nothing about the reader goes into it. */
export const FEAR_GREED_API = 'https://api.alternative.me/fng/?limit=10';

/** What a reader clicks to see the publisher's own page. */
export const FEAR_GREED_PAGE = 'https://alternative.me/crypto/fear-and-greed-index/';

/** The publisher's five labels. Anything else is a response we do not understand. */
export const FEAR_GREED_LABELS = ['Extreme Fear', 'Fear', 'Neutral', 'Greed', 'Extreme Greed'];

/**
 * Below this, or above `EXTREME_HIGH`, the line is drawn louder.
 *
 * Emphasis, not a signal: the line still says only what the number is. The
 * thresholds were the reader's own choice when asking for the line.
 */
export const EXTREME_LOW = 20;
export const EXTREME_HIGH = 80;

/**
 * How old the newest reading may be.
 *
 * The publisher stamps each day at 00:00 UTC and updates once a day. A run at
 * any hour therefore sees a reading under 24 hours old; 36 leaves room for a late
 * update without letting yesterday's number pass as today's.
 */
export const MAX_AGE_HOURS = 36;

const DAY = 24 * 60 * 60 * 1000;
const HOUR = 60 * 60 * 1000;

/**
 * @typedef {object} GaugeReading
 * @property {'ok'} state
 * @property {number} value 0 to 100.
 * @property {string} classification The publisher's label, one of `FEAR_GREED_LABELS`.
 * @property {number} at When the reading is for, epoch ms.
 * @property {number | null} previous The value one day earlier, or null when that day is missing.
 * @property {{ low: number, high: number, days: number } | null} range Over the days fetched.
 * @property {boolean} extreme Below `EXTREME_LOW` or above `EXTREME_HIGH`.
 * @property {string} source The publisher's page.
 */

/**
 * @typedef {object} GaugeGap
 * @property {'unavailable'} state
 * @property {string} reason Short, and in words the reader can act on.
 */

/** @typedef {GaugeReading | GaugeGap} Gauge */

/** @param {string} reason @returns {GaugeGap} */
const gap = (reason) => ({ state: 'unavailable', reason });

/** @param {number} value */
export const isExtreme = (value) => value < EXTREME_LOW || value > EXTREME_HIGH;

/**
 * A whole number from 0 to 100, from either a number or the string the API sends.
 *
 * @param {unknown} raw
 * @returns {number | null}
 */
function score(raw) {
  const text = typeof raw === 'number' ? String(raw) : raw;
  if (typeof text !== 'string' || !/^\d{1,3}$/.test(text)) {
    return null;
  }
  const value = Number(text);
  return value <= 100 ? value : null;
}

/**
 * Seconds since the epoch, as the API sends them, into milliseconds.
 *
 * Nine to eleven digits is 1973 to 5138, which is a shape check rather than a
 * plausibility one; the age check after it is the plausibility one.
 *
 * @param {unknown} raw
 * @returns {number | null}
 */
function seconds(raw) {
  const text = typeof raw === 'number' ? String(raw) : raw;
  if (typeof text !== 'string' || !/^\d{9,11}$/.test(text)) {
    return null;
  }
  return Number(text) * 1000;
}

/**
 * Is the newest reading recent enough to be today's?
 *
 * @param {number} at @param {number} now
 * @returns {string | null} why not, or null when it is
 */
function tooOld(at, now) {
  if (at > now + HOUR) {
    return 'the reading is dated in the future';
  }
  const hours = Math.floor((now - at) / HOUR);
  if (hours > MAX_AGE_HOURS) {
    return `the newest reading is ${Math.floor(hours / 24)} days old`;
  }
  return null;
}

/**
 * Read the publisher's response into a reading, or say why it is not one.
 *
 * Strict on purpose: one malformed day anywhere in the response makes the whole
 * response suspect, and the cost of refusing is one line saying "unavailable".
 *
 * @param {unknown} json The parsed body of `FEAR_GREED_API`.
 * @param {number} now
 * @returns {Gauge}
 */
export function readFearGreedResponse(json, now) {
  if (json === null || typeof json !== 'object') {
    return gap('the response was not a JSON object');
  }
  const body = /** @type {any} */ (json);
  const error = body.metadata?.error;
  if (error !== null && error !== undefined) {
    return gap(`the publisher reported an error: ${String(error).slice(0, 80)}`);
  }
  if (!Array.isArray(body.data) || body.data.length === 0) {
    return gap('the response carried no readings');
  }

  /** @type {{ value: number, classification: string, at: number }[]} */
  const days = [];
  for (const entry of body.data) {
    const value = score(entry?.value);
    const at = seconds(entry?.timestamp);
    const classification = entry?.value_classification;
    if (value === null || at === null || !FEAR_GREED_LABELS.includes(classification)) {
      return gap('the response had a reading in a shape it should not have');
    }
    if (days.length > 0 && at >= days[days.length - 1].at) {
      return gap('the readings were not in date order');
    }
    days.push({ value, classification, at });
  }

  const [latest, ...earlier] = days;
  const old = tooOld(latest.at, now);
  if (old !== null) {
    return gap(old);
  }

  // "Yesterday" only when it really is the day before. A gap in the series
  // would otherwise turn a three-day change into a one-day one.
  const previous = earlier.length > 0 && earlier[0].at === latest.at - DAY ? earlier[0].value : null;

  const values = days.map((day) => day.value);
  const range =
    days.length < 2
      ? null
      : {
          low: Math.min(...values),
          high: Math.max(...values),
          days: Math.round((latest.at - days[days.length - 1].at) / DAY) + 1
        };

  return {
    state: 'ok',
    value: latest.value,
    classification: latest.classification,
    at: latest.at,
    previous,
    range,
    extreme: isExtreme(latest.value),
    source: FEAR_GREED_PAGE
  };
}

/**
 * What the morning run writes into `brief.json`.
 *
 * The derived flag is left out: the window works it out again from the value,
 * so a hand edit cannot make a 50 look extreme.
 *
 * @param {Gauge} gauge
 */
export function gaugeForBrief(gauge) {
  if (gauge.state !== 'ok') {
    return { unavailable: gauge.reason };
  }
  return {
    value: gauge.value,
    classification: gauge.classification,
    at: gauge.at,
    previous: gauge.previous,
    range: gauge.range,
    source: gauge.source
  };
}

/**
 * Read the reading back out of `brief.json`, as the window draws it.
 *
 * The age is measured against when the brief was written, not against now: an
 * old brief already carries a warning across the top, and its reading was right
 * on the morning it was written.
 *
 * @param {unknown} raw
 * @param {number} generatedAt
 * @returns {Gauge}
 */
export function parseGauge(raw, generatedAt) {
  if (raw === undefined || raw === null) {
    return gap('this brief was written without it');
  }
  if (typeof raw !== 'object') {
    return gap('the brief holds it in a shape it should not have');
  }
  const entry = /** @type {any} */ (raw);
  if (typeof entry.unavailable === 'string') {
    return gap(entry.unavailable.slice(0, 120) || 'the run could not read it');
  }

  const value = typeof entry.value === 'number' ? score(entry.value) : null;
  const at = typeof entry.at === 'number' && Number.isInteger(entry.at) ? entry.at : null;
  if (value === null || at === null || !FEAR_GREED_LABELS.includes(entry.classification)) {
    return gap('the brief holds it in a shape it should not have');
  }
  const old = tooOld(at, generatedAt);
  if (old !== null) {
    return gap(old);
  }

  let previous = null;
  if (entry.previous !== null && entry.previous !== undefined) {
    previous = typeof entry.previous === 'number' ? score(entry.previous) : null;
    if (previous === null) {
      return gap('the brief holds it in a shape it should not have');
    }
  }

  let range = null;
  if (entry.range !== null && entry.range !== undefined) {
    const low = typeof entry.range.low === 'number' ? score(entry.range.low) : null;
    const high = typeof entry.range.high === 'number' ? score(entry.range.high) : null;
    const days = entry.range.days;
    if (
      low === null ||
      high === null ||
      !Number.isInteger(days) ||
      days < 2 ||
      low > value ||
      high < value
    ) {
      return gap('the brief holds it in a shape it should not have');
    }
    range = { low, high, days };
  }

  return {
    state: 'ok',
    value,
    classification: entry.classification,
    at,
    previous,
    range,
    extreme: isExtreme(value),
    source: FEAR_GREED_PAGE
  };
}
