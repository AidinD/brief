/**
 * Reading the Crypto Fear & Greed Index from its publisher, for the morning run.
 *
 * The one network call Brief's own code makes, and it lives on the writing side:
 * the morning run calls it, the window never does. It is a GET to a fixed URL
 * with no key, no query built from anything the reader holds, and no body, so it
 * sends nothing about anyone. That is why it needs no entry in `outbound.json`:
 * `sendable()` decides what may leave, and nothing leaves here.
 *
 * Never throws. A morning whose index could not be read is still a morning, and
 * the brief records the gap so the window can say "unavailable" instead of a
 * number. See DECISIONS.md, 2026-12-05.
 */

import { readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { FEAR_GREED_API, gaugeForBrief, readFearGreedResponse } from '../domain/gauge.js';

/** Long enough for a slow morning, short enough not to hold up the judge. */
const TIMEOUT_MS = 10_000;

/**
 * @param {object} [options]
 * @param {typeof fetch} [options.fetcher] Swapped out in tests.
 * @param {number} [options.now]
 * @returns {Promise<import('../domain/gauge.js').Gauge>}
 */
export async function fetchCryptoFearGreed({ fetcher = fetch, now = Date.now() } = {}) {
  let response;
  try {
    response = await fetcher(FEAR_GREED_API, {
      signal: AbortSignal.timeout(TIMEOUT_MS),
      headers: { accept: 'application/json' }
    });
  } catch (err) {
    const timedOut = err instanceof Error && err.name === 'TimeoutError';
    return {
      state: 'unavailable',
      reason: timedOut ? 'the publisher did not answer in time' : 'the publisher could not be reached'
    };
  }
  if (!response.ok) {
    return { state: 'unavailable', reason: `the publisher answered ${response.status}` };
  }
  let json;
  try {
    json = await response.json();
  } catch {
    return { state: 'unavailable', reason: 'the response was not JSON' };
  }
  return readFearGreedResponse(json, now);
}

/**
 * Put the reading into today's `brief.json`, replacing whatever the judge wrote
 * there.
 *
 * Replacing is the point: the judge is told not to write this field, and if it
 * did anyway, a model's copy of a number does not get to stand beside the
 * publisher's. Written to a temporary file and renamed, like every write the
 * window can see.
 *
 * Refuses a brief for any other day than `date`. A judge that exited cleanly
 * without writing leaves yesterday's file in place, and today's reading stamped
 * onto it would make an old page look half current.
 *
 * @param {string} dataDir
 * @param {import('../domain/gauge.js').Gauge} gauge
 * @param {string} date `YYYY-MM-DD`, local - the day the reading is for.
 * @returns {{ ok: true } | { ok: false, reason: string }}
 */
export function stampGauge(dataDir, gauge, date) {
  const path = join(dataDir, 'brief.json');
  let brief;
  try {
    // A BOM is how an editor on Windows saves "UTF-8", and the store reads past
    // it; so does this.
    brief = JSON.parse(readFileSync(path, 'utf8').replace(/^﻿/, ''));
  } catch (err) {
    return { ok: false, reason: `brief.json could not be read: ${err instanceof Error ? err.message : String(err)}` };
  }
  if (brief === null || typeof brief !== 'object' || Array.isArray(brief)) {
    return { ok: false, reason: 'brief.json is not an object' };
  }
  if (brief.date !== date) {
    return { ok: false, reason: `brief.json is for ${String(brief.date)}, not ${date}` };
  }
  brief.gauges = { ...(typeof brief.gauges === 'object' && brief.gauges !== null ? brief.gauges : {}), cryptoFearGreed: gaugeForBrief(gauge) };
  const tmp = join(dataDir, `brief.json.${process.pid}.tmp`);
  writeFileSync(tmp, JSON.stringify(brief, null, 2), 'utf8');
  renameSync(tmp, path);
  return { ok: true };
}
