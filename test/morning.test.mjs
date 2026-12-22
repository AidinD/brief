/*
 * The whole morning run, with the three Claude sessions played by a stand-in.
 *
 * It exists for one promise: what is left for other apps (`commitments.json`) can
 * fail in any way it likes and the brief is still written, and the log says so.
 * That is only true of the stages in order, so no single function can prove it.
 *
 * `spawn` is replaced before `run.js` is loaded, so nothing here can start a real
 * session. Every folder is a temporary one.
 */

import { test } from 'node:test'
import assert from 'node:assert/strict'
import childProcess from 'node:child_process'
import { EventEmitter } from 'node:events'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { syncBuiltinESMExports } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { localDate } from 'keel/commitments'

const today = localDate(Date.now())
const later = new Date(Date.now() + 86400000)
later.setHours(9, 0, 0, 0)

/** Where the stand-in writes; set by each run. */
let dataDir = ''
/** What the calendar and Slack session prints. */
let printed = ''

/** @param {string} command @param {string[]} args */
function standIn(command, args) {
  assert.equal(command, 'claude', `the morning run started something else: ${command}`)
  const child = /** @type {any} */ (new EventEmitter())
  child.stdout = new EventEmitter()
  child.stderr = new EventEmitter()
  const prompt = String(args.at(-1))
  setTimeout(() => {
    if (prompt.includes('Print ONE JSON object')) {
      child.stdout.emit('data', Buffer.from(printed))
    } else if (existsSync(join(dataDir, 'world.json'))) {
      writeFileSync(join(dataDir, 'brief.json'), JSON.stringify({ version: 1, date: today, world: { needsYou: [], worthKnowing: [] } }))
    } else {
      writeFileSync(join(dataDir, 'world.json'), '{}')
    }
    child.emit('close', 0)
  }, 5)
  return child
}
childProcess.spawn = /** @type {any} */ (standIn)
syncBuiltinESMExports()
globalThis.fetch = /** @type {any} */ (async () => {
  throw new Error('no network in a test')
})
const { runMorning } = await import('../src/service/run.js')

/** @param {(dir: string) => void} [prepare] */
async function morning(prepare = () => {}) {
  dataDir = mkdtempSync(join(tmpdir(), 'brief-morning-'))
  writeFileSync(join(dataDir, 'interests.json'), JSON.stringify({ interests: [{ term: 'gardening', why: 'invented' }] }))
  prepare(dataDir)
  const result = await runMorning({ dataDir, jotDir: join(dataDir, 'no-jot'), nibDir: join(dataDir, 'no-nib'), repoDir: dataDir })
  const read = (/** @type {string} */ name) => readFileSync(join(dataDir, name), 'utf8')
  return { result, read }
}

const answer = JSON.stringify({
  model: 'claude-sonnet-5',
  calendar: { ok: true, events: [{ title: 'Pruning', start: later.toISOString(), end: new Date(later.getTime() + 3600000).toISOString(), calendar: 'Garden' }] },
  slack: { ok: false, reason: 'signed out' }
})

test('the run writes the brief and leaves the reading beside it', async () => {
  printed = answer
  const { result, read } = await morning()
  assert.deepEqual(result, { ok: true })
  assert.equal(JSON.parse(read('brief.json')).dueSoon.items[0].text, 'Pruning')
  const left = JSON.parse(read('commitments.json'))
  assert.equal(left.date, today)
  assert.deepEqual(left.calendar, { status: 'read', meetings: [{ start: later.getTime(), end: later.getTime() + 3600000 }] })
  assert.deepEqual(left.slack, { status: 'failed', reason: 'signed out' })
  assert.match(read('morning.log'), /commitments: calendar read, slack failed/)
})

test('a file that cannot be written costs a log line and not the brief', async () => {
  printed = answer
  // A folder of that name: the rename onto it fails however often it is retried.
  const { result, read } = await morning((dir) => mkdirSync(join(dir, 'commitments.json')))
  assert.deepEqual(result, { ok: true })
  assert.equal(JSON.parse(read('brief.json')).dueSoon.items[0].text, 'Pruning')
  assert.match(read('morning.log'), /commitments: not written/)
})

test('a session that answers nonsense is told as failed, never as a free day', async () => {
  printed = 'I could not do that.'
  const { result, read } = await morning()
  assert.deepEqual(result, { ok: true })
  assert.equal(JSON.parse(read('commitments.json')).calendar.status, 'failed')
})
