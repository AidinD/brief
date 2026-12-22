#!/usr/bin/env node
/**
 * Gather what is due soon and stamp it into today's brief.json.
 *
 * The morning run does this by itself after the judge. This is for a brief
 * written the other way, and for looking at what the section would say without
 * running the whole morning.
 *
 *   node scripts/due.mjs               gather everything, stamp today's brief
 *   node scripts/due.mjs --print       gather and show, write nothing
 *   node scripts/due.mjs --jot-only    skip the calendar and Slack session
 *
 * Jot is read-only. The calendar and Slack are read by one headless session that
 * has read tools only; it costs one Haiku session, a few minutes.
 */

import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { labelDueSoon } from '../src/domain/due.js';
import { requireDataDir, resolveJotDir } from '../src/domain/paths.js';
import { localDate } from '../src/domain/time.js';
import { gatherDueSoon, stampDueSoon, writeCommitments } from '../src/service/due.js';

const repoDir = join(dirname(fileURLToPath(import.meta.url)), '..');
const now = Date.now();
const today = localDate(now);

const { dueSoon: gathered, commitments } = await gatherDueSoon({
  jotDir: resolveJotDir().dir,
  repoDir,
  now,
  report: (stage, message) => console.log(`[${stage}] ${message}`),
  reach: !process.argv.includes('--jot-only')
});
const dueSoon = labelDueSoon(gathered, today);

if (dueSoon.state === 'ok') {
  for (const item of dueSoon.items) {
    console.log(`${(item.label ?? '').padEnd(20)} ${item.text}  [${item.source}${item.anchor ? ` / ${item.anchor}` : ''}]`);
  }
  console.log(dueSoon.more > 0 ? `+${dueSoon.more} more` : `${dueSoon.items.length} shown, nothing more`);
  for (const gap of dueSoon.gaps) {
    console.log(`could not read ${gap.source}: ${gap.reason}`);
  }
  if (dueSoon.ran) {
    console.log(`reach session says it ran as ${dueSoon.ran}`);
  }
} else {
  console.log(`due soon unavailable: ${dueSoon.reason}`);
}

if (!process.argv.includes('--print')) {
  const stamped = stampDueSoon(requireDataDir(), gathered, today);
  if (!stamped.ok) {
    console.error(`not written: ${stamped.reason}`);
    process.exit(1);
  }
  console.log('stamped into brief.json');
  if (commitments !== null) {
    const left = writeCommitments(requireDataDir(), commitments);
    console.log(left.ok ? 'wrote commitments.json' : `commitments.json not written: ${left.error}`);
  }
}
