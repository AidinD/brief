#!/usr/bin/env node
/**
 * Read Jot's board and stamp what is due soon into today's brief.json.
 *
 * The morning run does this by itself after the judge. This is for a brief
 * written the other way, and for looking at what the section would say without
 * spending two sessions on it. Reads Jot, writes only brief.json.
 *
 *   node scripts/due.mjs            stamp today's brief
 *   node scripts/due.mjs --print    show what it found, write nothing
 */

import { requireDataDir, resolveJotDir } from '../src/domain/paths.js';
import { dueLabel } from '../src/domain/due.js';
import { localDate } from '../src/domain/time.js';
import { readDueSoon, stampDueSoon } from '../src/service/due.js';

const now = Date.now();
const today = localDate(now);
const dueSoon = readDueSoon(resolveJotDir().dir, now);

if (dueSoon.state === 'ok') {
  for (const item of dueSoon.items) {
    console.log(`${dueLabel(item.due, today).padEnd(16)} ${item.text}${item.anchor ? `  [${item.anchor}]` : ''}`);
  }
  console.log(dueSoon.more > 0 ? `+${dueSoon.more} more in Jot` : `${dueSoon.items.length} due, nothing more`);
} else {
  console.log(`due soon unavailable: ${dueSoon.reason}`);
}

if (!process.argv.includes('--print')) {
  const stamped = stampDueSoon(requireDataDir(), dueSoon, today);
  if (!stamped.ok) {
    console.error(`not written: ${stamped.reason}`);
    process.exit(1);
  }
  console.log('stamped into brief.json');
}
