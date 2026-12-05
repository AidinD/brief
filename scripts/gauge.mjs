#!/usr/bin/env node
/**
 * Read the Crypto Fear & Greed Index and stamp it into today's brief.json.
 *
 * The morning run does this by itself after the judge. This is for a brief
 * written the other way - `npm run plan`, pasted into a session by hand - which
 * otherwise shows the line as unavailable, and for checking the reading against
 * the publisher without spending two sessions on it.
 *
 *   node scripts/gauge.mjs
 */

import { requireDataDir } from '../src/domain/paths.js';
import { localDate } from '../src/domain/time.js';
import { fetchCryptoFearGreed, stampGauge } from '../src/service/gauges.js';

const reading = await fetchCryptoFearGreed();
const stamped = stampGauge(requireDataDir(), reading, localDate(Date.now()));
if (!stamped.ok) {
  console.error(`not written: ${stamped.reason}`);
  process.exit(1);
}
console.log(
  reading.state === 'ok'
    ? `crypto fear & greed ${reading.value} (${reading.classification}), previous ${reading.previous ?? 'none'}`
    : `crypto fear & greed unavailable: ${reading.reason}`
);
