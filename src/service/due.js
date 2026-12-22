/**
 * Reading Jot's board for what is due soon, and stamping it into today's brief.
 *
 * Local only, and read-only: this opens Jot's `todos.json`, never writes it, and
 * nothing it reads goes anywhere but `brief.json` on the same machine. It runs
 * after the judge, so no model ever sees it - a board carries internal project
 * names and, on the private side, someone's personal projects, which is why
 * `holdings.js` is not the search filter either. See "The privacy line" in
 * CLAUDE.md.
 *
 * Never throws. A morning whose board could not be read is still a morning; the
 * brief records the gap so the window can say so instead of showing an empty
 * list that reads as "nothing due".
 *
 * Same stamping discipline as `gauges.js`: today's brief only, temporary file
 * and rename, so the watching window never sees a half-written one.
 */

import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { stripBom } from 'keel/storage';

import { LIMITS } from '../domain/brief.js';
import { dueSoonForBrief, dueSoonFromJot } from '../domain/due.js';

/**
 * @param {string} jotDir
 * @param {number} now
 * @returns {import('../domain/due.js').DueSoon}
 */
export function readDueSoon(jotDir, now) {
  const path = join(jotDir, 'todos.json');
  if (!existsSync(path)) {
    return { state: 'unavailable', reason: 'there is no Jot board where Brief looks for one' };
  }
  let data;
  try {
    data = JSON.parse(stripBom(readFileSync(path, 'utf8')));
  } catch {
    return { state: 'unavailable', reason: 'the Jot board could not be read as JSON' };
  }
  return dueSoonFromJot(data, now, { limit: LIMITS.dueSoon });
}

/**
 * @param {string} dataDir
 * @param {import('../domain/due.js').DueSoon} dueSoon
 * @param {string} date `YYYY-MM-DD`, local - the day the brief is for.
 * @returns {{ ok: true } | { ok: false, reason: string }}
 */
export function stampDueSoon(dataDir, dueSoon, date) {
  const path = join(dataDir, 'brief.json');
  let brief;
  try {
    brief = JSON.parse(stripBom(readFileSync(path, 'utf8')));
  } catch (err) {
    return { ok: false, reason: `brief.json could not be read: ${err instanceof Error ? err.message : String(err)}` };
  }
  if (brief === null || typeof brief !== 'object' || Array.isArray(brief)) {
    return { ok: false, reason: 'brief.json is not an object' };
  }
  if (brief.date !== date) {
    return { ok: false, reason: `brief.json is for ${String(brief.date)}, not ${date}` };
  }
  brief.dueSoon = dueSoonForBrief(dueSoon);
  const tmp = join(dataDir, `brief.json.${process.pid}.tmp`);
  writeFileSync(tmp, JSON.stringify(brief, null, 2), 'utf8');
  renameSync(tmp, path);
  return { ok: true };
}
