import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { parseBrief } from '../src/domain/brief.js'
import { gaugeForBrief, isExtreme, parseGauge, readFearGreedResponse } from '../src/domain/gauge.js'
import { fetchCryptoFearGreed, stampGauge } from '../src/service/gauges.js'

/*
 * The Crypto Fear & Greed line is the one number on the page copied by code
 * rather than written by a model, and the promise it makes is narrow: either the
 * publisher's figure for today, or the word "unavailable". Never a stale number,
 * never a guessed one.
 */

const DAY = 24 * 60 * 60

/** 5 December 2026, 00:00 UTC - the publisher stamps each day at midnight UTC. */
const TODAY = 1796428800

/** A morning in Stockholm, seven hours after the reading. */
const NOW = (TODAY + 7 * 3600) * 1000

/** The real response from the morning this was written, ten days of extreme fear. */
function response(values = [9, 6, 13, 12, 12, 19, 11, 10, 12, 11], first = TODAY) {
  return {
    name: 'Fear and Greed Index',
    data: values.map((value, index) => ({
      value: String(value),
      value_classification: value < 25 ? 'Extreme Fear' : value < 47 ? 'Fear' : value < 55 ? 'Neutral' : value < 76 ? 'Greed' : 'Extreme Greed',
      timestamp: String(first - index * DAY)
    })),
    metadata: { error: null }
  }
}

test('a good response reads as today, yesterday and the range', () => {
  const reading = readFearGreedResponse(response(), NOW)
  assert.equal(reading.state, 'ok')
  if (reading.state !== 'ok') return
  assert.equal(reading.value, 9)
  assert.equal(reading.classification, 'Extreme Fear')
  assert.equal(reading.at, TODAY * 1000)
  assert.equal(reading.previous, 6)
  assert.deepEqual(reading.range, { low: 6, high: 19, days: 10 })
  assert.equal(reading.extreme, true)
})

test('the emphasis starts below 20 and above 80, and not on either number', () => {
  assert.equal(isExtreme(19), true)
  assert.equal(isExtreme(20), false)
  assert.equal(isExtreme(50), false)
  assert.equal(isExtreme(80), false)
  assert.equal(isExtreme(81), true)
  assert.equal(isExtreme(0), true)
  assert.equal(isExtreme(100), true)

  const calm = readFearGreedResponse(response([50, 48]), NOW)
  assert.equal(calm.state === 'ok' && calm.extreme, false)
})

test('a missing day is not called yesterday', () => {
  // Today and three days ago: the change is over three days, and the line must
  // not present it as one.
  const body = response([9, 30])
  body.data[1].timestamp = String(TODAY - 3 * DAY)
  const reading = readFearGreedResponse(body, NOW)
  assert.equal(reading.state === 'ok' && reading.previous, null)
})

test('a broken response is unavailable, never a number', () => {
  /** @type {[string, unknown][]} */
  const cases = [
    ['not an object', 'Fear and Greed'],
    ['null', null],
    ['no data', { data: [] }],
    ['data not a list', { data: { value: '9' } }],
    ['publisher error', { ...response(), metadata: { error: 'rate limited' } }],
    ['value over 100', response([101])],
    ['negative value', { data: [{ ...response().data[0], value: '-3' }] }],
    ['fractional value', { data: [{ ...response().data[0], value: '9.5' }] }],
    ['value missing', { data: [{ ...response().data[0], value: undefined }] }],
    ['unknown label', { data: [{ ...response().data[0], value_classification: 'Panic' }] }],
    ['timestamp not a number', { data: [{ ...response().data[0], timestamp: 'today' }] }],
    ['dates out of order', { data: [...response([9, 6]).data].reverse() }],
    ['a bad day further back', { data: [response().data[0], { ...response().data[1], value: 'n/a' }] }]
  ]
  for (const [label, body] of cases) {
    const reading = readFearGreedResponse(body, NOW)
    assert.equal(reading.state, 'unavailable', label)
    assert.equal('value' in reading, false, `${label}: no number may come through`)
    assert.ok(reading.state === 'unavailable' && reading.reason.length > 0, `${label}: says why`)
  }
})

test('a stale reading is unavailable rather than passed off as today', () => {
  // The publisher stopped updating two days ago.
  const stale = readFearGreedResponse(response([9, 6], TODAY - 2 * DAY), NOW)
  assert.equal(stale.state, 'unavailable')
  assert.match(stale.state === 'unavailable' ? stale.reason : '', /2 days old/)

  // A reading dated tomorrow is a clock or a publisher problem, not a reading.
  const future = readFearGreedResponse(response([9], TODAY + DAY), NOW)
  assert.equal(future.state, 'unavailable')

  // Just before the publisher's next update, yesterday's stamp is still today's
  // reading as far as anyone can know.
  const late = readFearGreedResponse(response(), (TODAY + 23 * 3600) * 1000)
  assert.equal(late.state, 'ok')
})

test('the reading survives the trip through brief.json, and the gap does too', () => {
  const reading = readFearGreedResponse(response(), NOW)
  const back = parseGauge(JSON.parse(JSON.stringify(gaugeForBrief(reading))), NOW)
  assert.deepEqual(back, reading)

  const gap = parseGauge(gaugeForBrief({ state: 'unavailable', reason: 'the publisher answered 503' }), NOW)
  assert.deepEqual(gap, { state: 'unavailable', reason: 'the publisher answered 503' })
})

test('brief.json is a boundary too: a hand-edited or missing reading is unavailable', () => {
  const good = gaugeForBrief(readFearGreedResponse(response(), NOW))
  /** @type {[string, unknown][]} */
  const cases = [
    ['absent', undefined],
    ['a string', '9'],
    ['value as a string', { ...good, value: '9' }],
    ['value out of range', { ...good, value: 140 }],
    ['unknown label', { ...good, classification: 'Very Scared' }],
    ['no date', { ...good, at: undefined }],
    ['yesterday out of range', { ...good, previous: -1 }],
    ['a range that does not hold today', { ...good, range: { low: 20, high: 30, days: 10 } }]
  ]
  for (const [label, raw] of cases) {
    assert.equal(parseGauge(raw, NOW).state, 'unavailable', label)
  }

  // Measured against when the brief was written: a reading three days older
  // than its own brief was already stale that morning.
  assert.equal(parseGauge({ ...good, at: (TODAY - 3 * DAY) * 1000 }, NOW).state, 'unavailable')

  // A brief can claim a reading is extreme; the window works it out again.
  const relabelled = parseGauge({ ...good, value: 50, classification: 'Neutral', range: null, extreme: true }, NOW)
  assert.equal(relabelled.state === 'ok' && relabelled.extreme, false)

  // And the link is the publisher's, whatever the file says.
  const moved = parseGauge({ ...good, source: 'https://example.com/elsewhere' }, NOW)
  assert.equal(moved.state === 'ok' && moved.source, 'https://alternative.me/crypto/fear-and-greed-index/')
})

test('a brief without the field says unavailable rather than leaving the line out', () => {
  const { brief } = parseBrief({ date: '2026-12-05', generatedAt: NOW }, '2026-12-05', NOW)
  assert.equal(brief.gauges?.cryptoFearGreed.state, 'unavailable')
})

test('the fetch turns every way the network can fail into a gap', async () => {
  /** @param {any} result @returns {typeof fetch} */
  const fake = (result) => /** @type {any} */ (async () => {
    if (result instanceof Error) throw result
    return result
  })
  const timeout = Object.assign(new Error('timed out'), { name: 'TimeoutError' })

  const offline = await fetchCryptoFearGreed({ fetcher: fake(new TypeError('fetch failed')), now: NOW })
  assert.equal(offline.state, 'unavailable')
  const slow = await fetchCryptoFearGreed({ fetcher: fake(timeout), now: NOW })
  assert.match(slow.state === 'unavailable' ? slow.reason : '', /in time/)
  const down = await fetchCryptoFearGreed({ fetcher: fake(new Response('busy', { status: 503 })), now: NOW })
  assert.match(down.state === 'unavailable' ? down.reason : '', /503/)
  const html = await fetchCryptoFearGreed({ fetcher: fake(new Response('<html>', { status: 200 })), now: NOW })
  assert.equal(html.state, 'unavailable')

  const good = await fetchCryptoFearGreed({ fetcher: fake(Response.json(response())), now: NOW })
  assert.equal(good.state === 'ok' && good.value, 9)
})

test('the fetch sends nothing: one fixed URL, no body', async () => {
  /** @type {any[]} */
  const calls = []
  /** @type {any} */
  const spy = async (/** @type {any[]} */ ...args) => {
    calls.push(args)
    return Response.json(response())
  }
  await fetchCryptoFearGreed({ fetcher: spy, now: NOW })
  assert.equal(calls.length, 1)
  assert.equal(calls[0][0], 'https://api.alternative.me/fng/?limit=10')
  assert.equal(calls[0][1].body, undefined)
  assert.equal(calls[0][1].method ?? 'GET', 'GET')
})

test('stamping replaces whatever the judge wrote and leaves the rest alone', () => {
  const dir = mkdtempSync(join(tmpdir(), 'brief-gauge-'))
  const judged = {
    date: '2026-12-05',
    generatedAt: NOW,
    world: { needsYou: [], worthKnowing: [{ headline: 'Något med å, ä och ö' }] },
    gauges: { cryptoFearGreed: { value: 44, classification: 'Fear', at: TODAY * 1000 } }
  }
  writeFileSync(join(dir, 'brief.json'), JSON.stringify(judged), 'utf8')

  assert.deepEqual(stampGauge(dir, readFearGreedResponse(response(), NOW), '2026-12-05'), { ok: true })
  const after = JSON.parse(readFileSync(join(dir, 'brief.json'), 'utf8'))
  assert.equal(after.gauges.cryptoFearGreed.value, 9, "the model's copy does not survive")
  assert.equal(after.world.worthKnowing[0].headline, 'Något med å, ä och ö')

  stampGauge(dir, { state: 'unavailable', reason: 'the publisher could not be reached' }, '2026-12-05')
  const gap = JSON.parse(readFileSync(join(dir, 'brief.json'), 'utf8'))
  assert.deepEqual(gap.gauges.cryptoFearGreed, { unavailable: 'the publisher could not be reached' })

  assert.equal(stampGauge(mkdtempSync(join(tmpdir(), 'brief-gauge-')), readFearGreedResponse(response(), NOW), '2026-12-05').ok, false, 'no brief, nothing stamped')

  // Yesterday's brief left in place by a judge that wrote nothing today.
  const before = readFileSync(join(dir, 'brief.json'), 'utf8')
  const refused = stampGauge(dir, readFearGreedResponse(response(), NOW), '2026-12-06')
  assert.equal(refused.ok, false)
  assert.equal(readFileSync(join(dir, 'brief.json'), 'utf8'), before, 'an old brief is not touched')
})
