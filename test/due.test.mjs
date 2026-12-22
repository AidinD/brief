import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { LIMITS, clamp, emptyBrief, parseBrief } from '../src/domain/brief.js'
import { daysUntil, dueLabel, dueSoonForBrief, dueSoonFromJot, parseDueSoon } from '../src/domain/due.js'
import { readDueSoon, stampDueSoon } from '../src/service/due.js'

/*
 * Due soon is read from a Jot board by code and drawn by the window, and the
 * promise is narrow: the cards that are late or about to be, never more than the
 * cap, and "unavailable" rather than a short list when the board cannot be read.
 *
 * Everything here is an invented board in a temp folder. Nothing opens the real
 * Jot or the real Brief data directory.
 */

/** 22 December 2026, 07:00 local. */
const NOW = new Date(2026, 11, 22, 7, 0).getTime()
const TODAY = '2026-12-22'

/** Jot stores a deadline as local midnight, in epoch milliseconds. */
/** @param {number} month @param {number} day */
const at = (month, day) => new Date(2026, month - 1, day).getTime()

/** @param {string} text @param {unknown} deadline @param {object} [extra] */
const card = (text, deadline, extra = {}) => ({
  id: `id-${text}`,
  text,
  status: 'open',
  categoryId: 'c1',
  deadline,
  ...extra
})

/** @param {unknown[]} todos */
const board = (todos) => ({ categories: [{ id: 'c1', name: 'Garden' }], todos })

test('late cards and cards inside the window are in, later ones are not', () => {
  const result = dueSoonFromJot(
    board([
      card('late', at(12, 18)),
      card('today', at(12, 22)),
      card('edge', at(12, 25)),
      card('past the edge', at(12, 26)),
      card('next month', at(13, 30))
    ]),
    NOW,
    { limit: 5 }
  )
  assert.equal(result.state, 'ok')
  if (result.state !== 'ok') return
  assert.deepEqual(result.items.map((i) => i.text), ['late', 'today', 'edge'])
  assert.equal(result.more, 0)
})

test('a done card is not a commitment, a review card still is', () => {
  const result = dueSoonFromJot(
    board([
      card('finished', at(12, 20), { status: 'done' }),
      card('awaiting a check', at(12, 21), { status: 'review' }),
      card('under way', at(12, 23), { status: 'in-progress' })
    ]),
    NOW,
    { limit: 5 }
  )
  assert.equal(result.state, 'ok')
  if (result.state !== 'ok') return
  assert.deepEqual(result.items.map((i) => i.text), ['awaiting a check', 'under way'])
})

test('a card with no deadline, or one that is not a date, never shows up', () => {
  const result = dueSoonFromJot(
    board([card('no date', null), card('text date', '2026-12-23'), card('nan', Number.NaN), card('', at(12, 23))]),
    NOW,
    { limit: 5 }
  )
  assert.equal(result.state, 'ok')
  if (result.state !== 'ok') return
  assert.deepEqual(result.items, [])
})

test('soonest first, ties broken by text, and the category is the anchor', () => {
  const result = dueSoonFromJot(board([card('b', at(12, 24)), card('c', at(12, 20)), card('a', at(12, 24))]), NOW, { limit: 5 })
  assert.equal(result.state, 'ok')
  if (result.state !== 'ok') return
  assert.deepEqual(result.items.map((i) => i.text), ['c', 'a', 'b'])
  assert.equal(result.items[0].anchor, 'Garden')
  assert.equal(result.items[0].source, 'jot')
})

test('over the cap the rest is counted, not listed', () => {
  const many = Array.from({ length: 8 }, (_, index) => card(`card ${index}`, at(12, 23), {}))
  const result = dueSoonFromJot(board(many), NOW, { limit: LIMITS.dueSoon })
  assert.equal(result.state, 'ok')
  if (result.state !== 'ok') return
  assert.equal(result.items.length, LIMITS.dueSoon)
  assert.equal(result.more, 3)
})

test('a board without todos is unavailable, not empty', () => {
  for (const bad of [null, 'text', {}, { todos: 'no' }]) {
    const result = dueSoonFromJot(bad, NOW, { limit: 5 })
    assert.equal(result.state, 'unavailable')
  }
})

test('the words for how far off it is', () => {
  assert.equal(dueLabel('2026-12-19', TODAY), 'Overdue 3 days')
  assert.equal(dueLabel('2026-12-21', TODAY), 'Overdue 1 day')
  assert.equal(dueLabel('2026-12-22', TODAY), 'Today')
  assert.equal(dueLabel('2026-12-23', TODAY), 'Tomorrow')
  assert.equal(dueLabel('2026-12-25', TODAY), 'In 3 days')
})

test('day counts do not drift over a daylight-saving change', () => {
  assert.equal(daysUntil('2027-03-29', '2027-03-26'), 3)
  assert.equal(daysUntil('2026-10-27', '2026-10-24'), 3)
})

test('what the run writes reads back the same, with the words added', () => {
  const found = dueSoonFromJot(board([card('late', at(12, 20)), card('soon', at(12, 24))]), NOW, { limit: 5 })
  const written = JSON.parse(JSON.stringify(dueSoonForBrief(found)))
  const { brief } = parseBrief({ date: TODAY, dueSoon: written }, TODAY, NOW)
  const section = brief.dueSoon
  assert.equal(section?.state, 'ok')
  if (section?.state !== 'ok') return
  assert.deepEqual(section.items.map((i) => [i.text, i.label, i.overdue]), [
    ['late', 'Overdue 2 days', true],
    ['soon', 'In 2 days', false]
  ])
})

test('a brief with no section, or a broken one, is unavailable and says why', () => {
  assert.deepEqual(parseDueSoon(undefined), { state: 'unavailable', reason: 'this brief was written without it' })
  assert.deepEqual(parseDueSoon({ unavailable: 'no board' }), { state: 'unavailable', reason: 'no board' })
  assert.equal(parseDueSoon({ items: 'nope' }).state, 'unavailable')
  const oneBad = { items: [{ text: 'fine', due: TODAY, source: 'jot' }, { text: 'bad date', due: '2026-02-31', source: 'jot' }] }
  assert.equal(parseDueSoon(oneBad).state, 'unavailable')
  assert.equal(parseDueSoon({ items: [{ text: 'x', due: TODAY, source: 'carrier pigeon' }] }).state, 'unavailable')
})

test('a hand-written section over the cap is clamped and the drop is reported', () => {
  const items = Array.from({ length: 7 }, (_, i) => ({ text: `t${i}`, due: TODAY, source: 'jot' }))
  const { brief } = parseBrief({ date: TODAY, dueSoon: { items } }, TODAY, NOW)
  const { brief: cut, dropped } = clamp(brief)
  const kept = cut.dueSoon?.state === 'ok' ? cut.dueSoon.items.length : -1
  assert.equal(kept, LIMITS.dueSoon)
  assert.deepEqual(dropped, [{ section: 'due soon', count: 2 }])
})

test('an empty brief says unavailable rather than nothing due', () => {
  assert.equal(emptyBrief(TODAY, NOW).dueSoon?.state, 'unavailable')
})

test('reading the board never changes it', () => {
  const jotDir = mkdtempSync(join(tmpdir(), 'brief-due-jot-'))
  const path = join(jotDir, 'todos.json')
  writeFileSync(path, JSON.stringify(board([card('late', at(12, 20))])), 'utf8')
  const before = readFileSync(path)
  const result = readDueSoon(jotDir, NOW)
  assert.equal(result.state, 'ok')
  assert.deepEqual(readFileSync(path), before)
})

test('a missing or unreadable board is a stated gap', () => {
  const jotDir = mkdtempSync(join(tmpdir(), 'brief-due-jot-'))
  assert.equal(readDueSoon(jotDir, NOW).state, 'unavailable')
  writeFileSync(join(jotDir, 'todos.json'), '{ not json', 'utf8')
  assert.equal(readDueSoon(jotDir, NOW).state, 'unavailable')
})

test('stamping writes into today\'s brief and refuses another day\'s', () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'brief-due-data-'))
  const path = join(dataDir, 'brief.json')
  writeFileSync(path, JSON.stringify({ date: TODAY, world: { needsYou: [], worthKnowing: [] } }), 'utf8')
  const found = dueSoonFromJot(board([card('late', at(12, 20))]), NOW, { limit: 5 })

  assert.deepEqual(stampDueSoon(dataDir, found, TODAY), { ok: true })
  const written = JSON.parse(readFileSync(path, 'utf8'))
  assert.equal(written.dueSoon.items[0].text, 'late')
  assert.deepEqual(written.world, { needsYou: [], worthKnowing: [] })

  const refused = stampDueSoon(dataDir, found, '2026-12-23')
  assert.equal(refused.ok, false)
})
