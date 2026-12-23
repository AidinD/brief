import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { candidatesFromJot } from 'keel/commitments'

import { LIMITS, clamp, emptyBrief, parseBrief } from '../src/domain/brief.js'
import {
  MAX_MESSAGE,
  assembleDueSoon,
  candidatesFromCalendar,
  candidatesFromSlack,
  dueLabel,
  dueSoonForBrief,
  labelDueSoon,
  parseDueSoon
} from '../src/domain/due.js'
import { finishedCards, markFinished } from '../src/domain/alreadyDone.js'
import { commitmentsFile, meetingsFromCalendar } from '../src/domain/commitments.js'
import { MODELS } from '../src/domain/models.js'
import { reachAssignment } from '../src/service/assignment.js'
import { REACH_TOOLS, gatherDueSoon, readReachAnswer, stampDueSoon, writeCommitments } from '../src/service/due.js'

/*
 * "Due soon" merges three sources - Jot, the calendar, Slack - into one capped
 * list, and the promises are narrow: the late and the imminent, never more than
 * the cap, every source that could not be read said out loud, and nothing a
 * colleague wrote anywhere near it.
 *
 * Everything here is an invented board, invented events and invented promises in
 * a temp folder. Nothing opens the real Jot, the real Brief data directory, or a
 * connector.
 */

/** 22 December 2026, 07:00 local. */
const NOW = new Date(2026, 11, 22, 7, 0).getTime()
const TODAY = '2026-12-22'

/** Jot stores a deadline as local midnight, in epoch milliseconds. @param {number} month @param {number} day */
const at = (month, day) => new Date(2026, month - 1, day).getTime()

/** @param {string} text @param {unknown} deadline @param {object} [extra] */
const card = (text, deadline, extra = {}) => ({ id: `id-${text}`, text, status: 'open', categoryId: 'c1', deadline, ...extra })

/** @param {unknown[]} todos */
const board = (todos) => ({ categories: [{ id: 'c1', name: 'Garden' }], todos })

/** @param {import('../src/domain/due.js').Candidates} part */
const items = (part) => (part.state === 'ok' ? part.items : [])

/** An event as the reach session reports it, local time. @param {string} title @param {number} day @param {string} time */
const event = (title, day, time, extra = {}) => ({
  title,
  start: `2026-12-${day}T${time}:00+01:00`,
  end: `2026-12-${day}T23:00:00+01:00`,
  calendar: 'Work',
  ...extra
})

/* ------------------------------------------------------------- calendar -- */

test('today and tomorrow are in, the day after is not, and an event that has ended is gone', () => {
  const found = candidatesFromCalendar(
    {
      ok: true,
      events: [
        event('today later', 22, '11:30'),
        event('tomorrow', 23, '09:00'),
        event('day after', 24, '09:00'),
        event('yesterday', 21, '09:00'),
        { title: 'already over', start: '2026-12-22T05:00:00+01:00', end: '2026-12-22T06:00:00+01:00', calendar: 'Work' }
      ]
    },
    NOW
  )
  assert.deepEqual(items(found).map((i) => i.text), ['today later', 'tomorrow'])
  assert.equal(items(found)[0].time, '11:30')
  assert.equal(items(found)[0].source, 'calendar')
})

test('an untitled event says nothing, and the same meeting on two calendars is one', () => {
  const found = candidatesFromCalendar(
    { ok: true, events: [event('', 22, '12:00'), event('standup', 22, '10:00'), event('standup', 22, '10:00', { calendar: 'Other' })] },
    NOW
  )
  assert.deepEqual(items(found).map((i) => i.text), ['standup'])
})

test('an all-day event is kept as a date with no time', () => {
  const found = candidatesFromCalendar({ ok: true, events: [{ title: 'Away', start: '2026-12-23', end: '2026-12-24', allDay: true }] }, NOW)
  assert.equal(items(found)[0].due, '2026-12-23')
  assert.equal(items(found)[0].time, undefined)
})

test('a calendar the session could not read, or answered badly about, is a gap', () => {
  assert.equal(candidatesFromCalendar({ ok: false, reason: 'needs signing in' }, NOW).state, 'unavailable')
  assert.equal(candidatesFromCalendar(undefined, NOW).state, 'unavailable')
  assert.equal(candidatesFromCalendar({ ok: true }, NOW).state, 'unavailable')
})

/* ---------------------------------------------------------------- slack -- */

test('a promise keeps the paraphrase, the place and the day, and is clipped', () => {
  const found = candidatesFromSlack(
    {
      ok: true,
      promises: [
        { promise: 'Check the build', anchor: '#team', promised: '2026-12-21', by: '2026-12-23' },
        { promise: 'x'.repeat(400), anchor: 'DM with Sam', promised: '2026-12-20', by: null }
      ]
    },
    NOW
  )
  assert.equal(items(found).length, 2)
  assert.equal(items(found)[0].due, '2026-12-23')
  assert.equal(items(found)[1].due, undefined)
  assert.ok(items(found)[1].text.length <= 160, 'a paraphrase that runs to a paragraph is a quotation')
})

test('a promise from the future or from long ago is not this week\'s', () => {
  const found = candidatesFromSlack(
    {
      ok: true,
      promises: [
        { promise: 'from tomorrow', anchor: '#a', promised: '2026-12-23', by: null },
        { promise: 'from a month ago', anchor: '#a', promised: '2026-11-20', by: null },
        { promise: 'badly dated', anchor: '#a', promised: '22/12', by: null }
      ]
    },
    NOW
  )
  assert.deepEqual(items(found), [])
})

test('Slack that could not be read is a gap with its reason', () => {
  const found = candidatesFromSlack({ ok: false, reason: 'the connector needs signing in' }, NOW)
  assert.deepEqual(found, { state: 'unavailable', reason: 'the connector needs signing in' })
})

/* -------------------------------------------------------------- merging -- */

/** @param {string} text @param {number} month @param {number} day */
const jotItem = (text, month, day) => items(candidatesFromJot(board([card(text, at(month, day))]), NOW))[0]

test('soonest first across sources, ties by time then by source', () => {
  const jot = candidatesFromJot(board([card('card today', at(12, 22))]), NOW)
  const calendar = candidatesFromCalendar({ ok: true, events: [event('late meeting', 22, '15:00'), event('early meeting', 22, '09:00')] }, NOW)
  const slack = candidatesFromSlack({ ok: true, promises: [{ promise: 'undated promise', anchor: '#a', promised: '2026-12-21' }] }, NOW)
  const merged = assembleDueSoon({ jot, calendar, slack }, { now: NOW, limit: 5 })
  assert.equal(merged.state, 'ok')
  if (merged.state !== 'ok') return
  assert.deepEqual(merged.items.map((i) => i.text), ['card today', 'undated promise', 'early meeting', 'late meeting'])
})

test('over the cap the rest is counted, not listed', () => {
  const many = Array.from({ length: 8 }, (_, index) => card(`card ${index}`, at(12, 23)))
  const merged = assembleDueSoon({ jot: candidatesFromJot(board(many), NOW) }, { now: NOW, limit: LIMITS.dueSoon })
  assert.equal(merged.state === 'ok' ? merged.items.length : -1, LIMITS.dueSoon)
  assert.equal(merged.state === 'ok' ? merged.more : -1, 3)
})

test('a pile of overdue cards cannot crowd the calendar and Slack off the page', () => {
  const jot = candidatesFromJot(
    board([card('a', at(12, 15)), card('b', at(12, 16)), card('c', at(12, 17)), card('d', at(12, 18)), card('e', at(12, 19))]),
    NOW
  )
  const calendar = candidatesFromCalendar({ ok: true, events: [event('meeting', 22, '10:00')] }, NOW)
  const slack = candidatesFromSlack({ ok: true, promises: [{ promise: 'a promise', anchor: '#a', promised: '2026-12-21' }] }, NOW)
  const merged = assembleDueSoon({ jot, calendar, slack }, { now: NOW, limit: 5 })
  assert.equal(merged.state, 'ok')
  if (merged.state !== 'ok') return
  assert.equal(merged.items.length, 5)
  assert.deepEqual([...new Set(merged.items.map((i) => i.source))].sort(), ['calendar', 'jot', 'slack'])
  assert.equal(merged.more, 2)
  assert.equal(merged.items[0].text, 'a', 'the order is still soonest first')
})

test('a source with nothing to show does not take a seat from anyone', () => {
  const jot = candidatesFromJot(board([card('a', at(12, 20)), card('b', at(12, 21))]), NOW)
  const merged = assembleDueSoon({ jot, calendar: { state: 'ok', items: [] } }, { now: NOW, limit: 2 })
  assert.equal(merged.state === 'ok' ? merged.items.length : -1, 2)
})

test('a source that failed is a gap beside the list, and all of them failing is unavailable', () => {
  const jot = candidatesFromJot(board([card('late', at(12, 20))]), NOW)
  const merged = assembleDueSoon(
    { jot, calendar: { state: 'unavailable', reason: 'timed out' }, slack: { state: 'unavailable', reason: 'timed out' } },
    { now: NOW, limit: 5 }
  )
  assert.equal(merged.state, 'ok')
  if (merged.state !== 'ok') return
  assert.deepEqual(merged.gaps, [
    { source: 'calendar', reason: 'timed out' },
    { source: 'slack', reason: 'timed out' }
  ])

  const dead = assembleDueSoon({ jot: { state: 'unavailable', reason: 'no board' } }, { now: NOW, limit: 5 })
  assert.equal(dead.state, 'unavailable')
  assert.equal(assembleDueSoon({}, { now: NOW, limit: 5 }).state, 'unavailable', 'nothing attempted is not nothing due')
})

/* ----------------------------------------------------------- the window -- */

test('the words for how far off it is', () => {
  assert.equal(dueLabel('2026-12-19', TODAY), 'Overdue 3 days')
  assert.equal(dueLabel('2026-12-21', TODAY), 'Overdue 1 day')
  assert.equal(dueLabel('2026-12-22', TODAY), 'Today')
  assert.equal(dueLabel('2026-12-23', TODAY), 'Tomorrow')
  assert.equal(dueLabel('2026-12-25', TODAY), 'In 3 days')
})

test('what the run writes reads back the same, with the words added', () => {
  const merged = assembleDueSoon(
    {
      jot: candidatesFromJot(board([card('late', at(12, 20))]), NOW),
      calendar: candidatesFromCalendar({ ok: true, events: [event('standup', 23, '09:30')] }, NOW),
      slack: candidatesFromSlack({ ok: true, promises: [{ promise: 'Reply to Sam', anchor: 'DM with Sam', promised: '2026-12-20' }] }, NOW)
    },
    { now: NOW, limit: 5, ran: 'claude-sonnet-5' }
  )
  const written = JSON.parse(JSON.stringify(dueSoonForBrief(merged)))
  const { brief } = parseBrief({ date: TODAY, dueSoon: written }, TODAY, NOW)
  const section = brief.dueSoon
  assert.equal(section?.state, 'ok')
  if (section?.state !== 'ok') return
  assert.deepEqual(section.items.map((i) => [i.text, i.label, i.overdue]), [
    ['late', 'Overdue 2 days', true],
    ['Reply to Sam', 'Promised 2 days ago', false],
    ['standup', 'Tomorrow 09:30', false]
  ])
  assert.equal(section.ran, 'claude-sonnet-5')
})

test('a brief with no section, or a broken one, is unavailable and says why', () => {
  assert.deepEqual(parseDueSoon(undefined), { state: 'unavailable', reason: 'this brief was written without it' })
  assert.deepEqual(parseDueSoon({ unavailable: 'no board' }), { state: 'unavailable', reason: 'no board' })
  assert.equal(parseDueSoon({ items: 'nope' }).state, 'unavailable')
  const jotBad = { items: [{ text: 'fine', due: TODAY, source: 'jot' }, { text: 'bad date', due: '2026-02-31', source: 'jot' }] }
  assert.equal(parseDueSoon(jotBad).state, 'unavailable')
  assert.equal(parseDueSoon({ items: [{ text: 'x', due: TODAY, source: 'carrier pigeon' }] }).state, 'unavailable')
  assert.equal(parseDueSoon({ items: [{ text: 'no date', source: 'jot' }] }).state, 'unavailable', 'a card needs its deadline')
  assert.equal(parseDueSoon({ items: [{ text: 'no day promised', source: 'slack' }] }).state, 'unavailable', 'a promise needs its day')
  assert.equal(parseDueSoon({ items: [{ text: 'bad time', due: TODAY, time: '25:99', source: 'calendar' }] }).state, 'unavailable')
})

test('a hand-written section over the cap is clamped and the drop is reported', () => {
  const list = Array.from({ length: 7 }, (_, i) => ({ text: `t${i}`, due: TODAY, source: 'jot' }))
  const { brief } = parseBrief({ date: TODAY, dueSoon: { items: list } }, TODAY, NOW)
  const { brief: cut, dropped } = clamp(brief)
  const kept = cut.dueSoon?.state === 'ok' ? cut.dueSoon.items.length : -1
  assert.equal(kept, LIMITS.dueSoon)
  assert.deepEqual(dropped, [{ section: 'due soon', count: 2 }])
})

test('an empty brief says unavailable rather than nothing due', () => {
  assert.equal(emptyBrief(TODAY, NOW).dueSoon?.state, 'unavailable')
})

test('labels are measured against the brief\'s own day', () => {
  const merged = assembleDueSoon({ jot: candidatesFromJot(board([card('x', at(12, 23))]), NOW) }, { now: NOW, limit: 5 })
  const later = labelDueSoon(merged, '2026-12-24')
  assert.equal(later.state === 'ok' ? later.items[0].label : '', 'Overdue 1 day')
})

/* ----------------------------------------------------------- the session -- */

test('the session is allowed to read, and to do nothing else', () => {
  // Every tool it may call, by full name. A pattern here would be a wildcard in
  // the allowlist, and the write tools live in the same two connectors.
  const writes = /send|create|update|delete|schedule|add_|post|react|upload|complete|respond|write|bash|edit|powershell/i
  assert.deepEqual(REACH_TOOLS.filter((tool) => writes.test(tool)), [])
  assert.ok(REACH_TOOLS.includes('ToolSearch'), 'both connectors are deferred tools and need it to be found')
  assert.ok(REACH_TOOLS.every((tool) => tool === 'ToolSearch' || /^mcp__claude_ai_(Google_Calendar|Slack)__/.test(tool)))
})

test('never the largest model on a reading job', () => {
  assert.equal(/opus|fable/.test(MODELS.reach.id), false)
})

const TS = '1797840000.123456'
const LINK = 'https://garden.slack.com/archives/C0AB12/p1797840000123456'
/** A promise as the reach session reports it. @param {object} [changes] */
const said = (changes = {}) => ({ promise: 'Try the build', anchor: '#team', promised: '2026-12-21', by: null, ts: TS, to: 'Sam', link: LINK, message: 'I will try the build', maybeDone: false, ...changes })
/** @param {object} [changes] */
const read = (changes) => items(candidatesFromSlack({ ok: true, promises: [said(changes)] }, NOW))[0]

test('a link is kept only when it names the message the promise came from', () => {
  assert.equal(read().link, LINK)
  assert.equal(read({ link: `${LINK}?thread_ts=1797830000.000100&cid=C0AB12` }).link, `${LINK}?thread_ts=1797830000.000100&cid=C0AB12`)
  for (const link of [null, 7, '', LINK.replace('3456', '3457'), LINK.replace('garden.slack.com', 'slack.com.example'), LINK.replace('https', 'http'), `${LINK}\n`, `${LINK} `, 'https://garden.slack.com/archives/C0AB12']) {
    const one = read({ link })
    assert.equal(one.link, undefined, String(link))
    assert.equal(one.text, 'Try the build', 'and the promise itself is kept')
  }
  assert.equal(read({ ts: undefined }).link, undefined, 'nothing to check it against')
})

test('the message is capped, and only the file for other apps holds it', () => {
  assert.equal(read({ message: 'one\r\n\n\n\ntwo' }).message, 'one\n\ntwo')
  const long = read({ message: 'x'.repeat(5000) }).message ?? ''
  assert.ok(long.length <= MAX_MESSAGE + 6 && long.endsWith('[...]'))

  const slack = candidatesFromSlack({ ok: true, promises: [said({ message: 'Secret words', maybeDone: true })] }, NOW)
  const forBrief = JSON.stringify(dueSoonForBrief(assembleDueSoon({ slack }, { now: NOW, limit: 5 })))
  assert.equal(/Secret words|slack\.com|Sam/.test(forBrief), false)
  assert.match(forBrief, /"maybeDone":"slack"/)
  const file = JSON.parse(JSON.stringify(commitmentsFile({ now: NOW, meetings: { state: 'ok', meetings: [] }, slack })))
  assert.deepEqual(file.slack.promises, [
    { id: `slack:${TS}`, text: 'Try the build', promised: '2026-12-21', anchor: '#team', to: 'Sam', link: LINK, message: 'Secret words', maybeDone: 'slack' }
  ])
})

test('a card finished since the promise marks it, and nothing is ever taken away', () => {
  const day = (/** @type {number} */ d) => new Date(2026, 11, d, 12).getTime()
  const done = (/** @type {string} */ text, /** @type {number} */ d) => ({ text, status: 'done', completedAt: day(d) })
  const mark = (/** @type {string} */ promise, /** @type {unknown[]} */ todos) => {
    const marked = items(markFinished(candidatesFromSlack({ ok: true, promises: [said({ promise })] }, NOW), finishedCards({ todos })))
    assert.equal(marked.length, 1)
    return marked[0].maybeDone
  }
  const promise = 'Publicera nya versionen av växthuset'
  assert.equal(mark(promise, [done('Publicering: växthuset version 2', 22)]), 'jot')
  assert.equal(mark(promise, [done('Publicering: växthuset version 2', 20)]), undefined, 'finished before it was promised')
  assert.equal(mark(promise, [done('Måla växthuset', 22)]), undefined, 'one word in common')
  assert.equal(mark(promise, [{ ...done('Publicering: växthuset version 2', 22), status: 'review' }]), undefined)
  assert.equal(mark('Kolla det', [done('Kolla det', 22)]), undefined, 'no words that say anything')
  assert.deepEqual(finishedCards(null), [])
})

test('the page is told of the mark, and an unknown one is dropped', () => {
  const back = (/** @type {unknown} */ maybeDone) => parseDueSoon({ items: [{ text: 'x', promised: TODAY, source: 'slack', maybeDone }] })
  const marks = [back('jot'), back('slack'), back('<b>'), back(undefined)].map((s) => (s.state === 'ok' ? s.items[0].maybeDone : 'unavailable'))
  assert.deepEqual(marks, ['jot', 'slack', undefined, undefined])
})

test('the session is told to read only, to paraphrase, and never to quote a colleague', () => {
  const asked = reachAssignment({ now: NOW }).replace(/\s+/g, ' ')
  assert.match(asked, /may only read/i)
  assert.match(asked, /never quote anyone/i)
  assert.match(asked, /colleague/i)
  assert.match(asked, /from:<@THEIR_ID> after:2026-12-15/)
  assert.match(asked, /never leave one out on a guess/i)
  assert.match(asked, /has to be about that same thing/i)
  assert.match(asked, /never build or repair a link yourself/i)
  assert.match(asked, /2026-12-22T00:00:00/)
  assert.match(asked, /2026-12-24T00:00:00/)
})

test('what the session printed is read whether or not it wrapped it in words', () => {
  const answer = { calendar: { ok: true, events: [] } }
  assert.deepEqual(readReachAnswer(JSON.stringify(answer)), { ok: true, answer })
  assert.deepEqual(readReachAnswer('Here you go:\n```json\n' + JSON.stringify(answer) + '\n```\n'), { ok: true, answer })
  assert.equal(readReachAnswer('I could not do that.').ok, false)
  assert.equal(readReachAnswer('{ not: json }').ok, false)
})

test('Jot alone is gathered without starting a session', async () => {
  const jotDir = mkdtempSync(join(tmpdir(), 'brief-due-jot-'))
  writeFileSync(join(jotDir, 'todos.json'), JSON.stringify(board([card('late', at(12, 20))])), 'utf8')
  /** @type {string[]} */
  const said = []
  const { dueSoon: gathered, commitments } = await gatherDueSoon({ jotDir, repoDir: jotDir, now: NOW, report: (stage) => said.push(stage), reach: false })
  assert.equal(gathered.state, 'ok')
  assert.equal(commitments, null, 'what nobody read is not written down as read')
  assert.deepEqual(said, [], 'no session means nothing to report')
})

/* ------------------------------------------------- left for other apps -- */

/** @param {string} start @param {string} end @param {object} [extra] */
const timed = (start, end, extra = {}) => ({ title: 'x', start: `2026-12-22T${start}:00+01:00`, end: `2026-12-22T${end}:00+01:00`, ...extra })

test('taken times keep the untitled and the finished, and drop the free and the all-day', () => {
  const read = meetingsFromCalendar({
    ok: true,
    events: [
      timed('13:00', '14:00', { title: '' }),
      timed('05:00', '06:00'),
      timed('05:00', '06:00', { calendar: 'another' }),
      timed('10:00', '11:00', { free: true }),
      { title: 'day', start: '2026-12-22', end: '2026-12-23' },
      { title: 'day', start: '2026-12-22T00:00:00+01:00', allDay: true }
    ]
  })
  const hour = (/** @type {number} */ utc) => Date.UTC(2026, 11, 22, utc)
  assert.deepEqual(read, { state: 'ok', meetings: [{ start: hour(4), end: hour(5) }, { start: hour(12), end: hour(13) }] })
})

test('a calendar with a hole in it is unavailable, never a shorter list', () => {
  for (const bad of [null, { ok: false }, { ok: true }, { ok: true, events: [timed('09:00', '10:00'), { title: 'x', start: '2026-12-22T11:00:00+01:00' }] }]) {
    assert.equal(meetingsFromCalendar(bad).state, 'unavailable', JSON.stringify(bad))
  }
})

test('the file holds no meeting titles, and says per source whether it was read', () => {
  const promise = { promise: 'Try the build', anchor: '#team', promised: '2026-12-21', by: null, ts: '1797840000.123456' }
  const file = commitmentsFile({
    now: NOW,
    meetings: meetingsFromCalendar({ ok: true, events: [timed('09:00', '10:00', { title: 'Secret title' })] }),
    slack: candidatesFromSlack({ ok: true, promises: [promise] }, NOW)
  })
  assert.equal(file.version, 1)
  assert.equal(file.date, TODAY)
  assert.equal(file.calendar.status, 'read')
  assert.equal(JSON.stringify(file).includes('Secret title'), false)
  assert.deepEqual(JSON.parse(JSON.stringify(file.slack)), {
    status: 'read',
    promises: [{ id: 'slack:1797840000.123456', text: 'Try the build', promised: '2026-12-21', anchor: '#team' }]
  })
  const gap = { state: /** @type {const} */ ('unavailable'), reason: 'signed out' }
  const failed = commitmentsFile({ now: NOW, meetings: gap, slack: gap })
  assert.deepEqual([failed.calendar, failed.slack], [{ status: 'failed', reason: 'signed out' }, { status: 'failed', reason: 'signed out' }])
})

test('a promise keeps its id when the paraphrase changes, and two in one message stay two', () => {
  const ids = (/** @type {any[]} */ promises) => items(candidatesFromSlack({ ok: true, promises }, NOW)).map((i) => i.id)
  const said = (/** @type {string} */ promise, /** @type {string} */ ts) => ({ promise, anchor: '#team', promised: '2026-12-21', ts })
  assert.deepEqual(ids([said('Try the build', '1797840000.123456')]), ids([said('Test the new build', '1797840000.123456')]))
  assert.deepEqual(ids([said('a', '1797840000.123456'), said('b', '1797840000.123456')]), ['slack:1797840000.123456', 'slack:1797840000.123456#2'])
  assert.equal(ids([said('a', 'yesterday')])[0], 'slack:2026-12-21|#team|a')
})

test('failing to leave the file is an answer, not a throw', () => {
  const file = commitmentsFile({ now: NOW, meetings: { state: 'ok', meetings: [] }, slack: { state: 'ok', items: [] } })
  const dir = mkdtempSync(join(tmpdir(), 'brief-left-'))
  assert.equal(writeCommitments(dir, file).ok, true)
  assert.equal(JSON.parse(readFileSync(join(dir, 'commitments.json'), 'utf8')).version, 1)
  const nowhere = join(dir, 'commitments.json', 'not-a-folder')
  const failed = writeCommitments(nowhere, file)
  assert.equal(failed.ok, false)
})

/* -------------------------------------------------------------- stamping -- */

test('stamping writes into today\'s brief and refuses another day\'s', () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'brief-due-data-'))
  const path = join(dataDir, 'brief.json')
  writeFileSync(path, JSON.stringify({ date: TODAY, world: { needsYou: [], worthKnowing: [] } }), 'utf8')
  const merged = assembleDueSoon({ jot: candidatesFromJot(board([card('late', at(12, 20))]), NOW) }, { now: NOW, limit: 5 })

  assert.deepEqual(stampDueSoon(dataDir, merged, TODAY), { ok: true })
  const written = JSON.parse(readFileSync(path, 'utf8'))
  assert.equal(written.dueSoon.items[0].text, 'late')
  assert.deepEqual(written.world, { needsYou: [], worthKnowing: [] })
  assert.equal(stampDueSoon(dataDir, merged, '2026-12-23').ok, false)
})

test('nothing in the helpers reaches for the real Jot or the real brief', () => {
  assert.equal(jotItem('x', 12, 22).source, 'jot')
  const source = readFileSync(new URL('../src/service/due.js', import.meta.url), 'utf8')
  assert.equal(/D:[\\/]+Dropbox/i.test(source), false)
})

test('a session whose run has already ended is never started', async () => {
  const { session } = await import('../src/service/session.js')
  const ended = new AbortController()
  ended.abort()
  // If this started a real session the test would hang or spend one; it must
  // come back at once, without spawning anything.
  const result = await session('claude-haiku-4-5-20251001', [], 'say nothing', tmpdir(), () => {}, 'reach', { signal: ended.signal })
  assert.equal(result.ok, false)
})
