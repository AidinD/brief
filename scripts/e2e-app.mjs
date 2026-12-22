#!/usr/bin/env node
/**
 * Drive the real app, without touching the mouse.
 *
 * Talks to the running renderer over the Chrome DevTools Protocol: it reads the
 * DOM and dispatches real clicks on elements it found by selector. Moving the
 * pointer would fight whoever is using the machine, steal focus, and every
 * coordinate would be a guess that goes stale the moment a layout shifts.
 *
 * Two rules, both learned the hard way in the sibling apps:
 *
 *   It launches its OWN Electron instance and kills only that PID. Never by
 *   name - other Electron apps are often running and a broad kill closes
 *   whatever someone is working in.
 *
 *   It always points BRIEF_DATA_DIR at a scratch folder. A brief is assembled
 *   out of real work and, in the confirm section, real colleagues.
 *
 *   node scripts/e2e-app.mjs [--keep] [--packaged]
 *
 * `--packaged` runs against dist/win-unpacked/Brief.exe. Worth its own mode:
 * Brief ships its source unbuilt, so the packaged app resolves the preload, the
 * renderer and keel from inside an asar archive, and a path that works in
 * development can fail there with nothing but a blank window.
 */

import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..');
const PORT = 9413;
const keep = process.argv.includes('--keep');
const packaged = process.argv.includes('--packaged');
const scratch = mkdtempSync(join(tmpdir(), 'brief-app-'));
const jotScratch = mkdtempSync(join(tmpdir(), 'brief-app-jot-'));

let failures = 0;
let checks = 0;

/** @param {number} ms */
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

/** @param {string} label @param {() => void} fn */
function check(label, fn) {
  checks += 1;
  try {
    fn();
    console.log(`  ok   ${label}`);
  } catch (err) {
    failures += 1;
    console.error(`  FAIL ${label}`);
    console.error(`       ${err instanceof Error ? err.message : String(err)}`);
  }
}

/** @param {string} label */
function step(label) {
  console.log(`\n  — ${label}`);
}

async function findPage() {
  for (let attempt = 0; attempt < 60; attempt += 1) {
    try {
      const response = await fetch(`http://127.0.0.1:${PORT}/json/list`);
      const targets = /** @type {any[]} */ (await response.json());
      const page = targets.find((t) => t.type === 'page');
      if (page) {
        return page;
      }
    } catch {
      // Port not up yet.
    }
    await sleep(250);
  }
  throw new Error('The renderer never appeared on the debugging port');
}

/** @param {string} url */
async function connect(url) {
  const socket = new WebSocket(url);
  await new Promise((done, fail) => {
    socket.addEventListener('open', () => done(undefined), { once: true });
    socket.addEventListener('error', () => fail(new Error('CDP socket failed')), { once: true });
  });

  let nextId = 1;
  /** @type {Map<number, { done: (v: any) => void, fail: (e: Error) => void }>} */
  const pending = new Map();

  socket.addEventListener('message', (event) => {
    const message = JSON.parse(String(event.data));
    const waiter = pending.get(message.id);
    if (!waiter) {
      return;
    }
    pending.delete(message.id);
    if (message.error) {
      waiter.fail(new Error(message.error.message));
    } else {
      waiter.done(message.result);
    }
  });

  /** @param {string} method @param {object} [params] */
  const send = (method, params = {}) =>
    new Promise((done, fail) => {
      const id = nextId++;
      pending.set(id, { done, fail });
      socket.send(JSON.stringify({ id, method, params }));
    });

  /** @param {string} expression */
  const evaluate = async (expression) => {
    const result = /** @type {any} */ (
      await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })
    );
    if (result.exceptionDetails) {
      throw new Error(result.exceptionDetails.exception?.description ?? 'page threw');
    }
    return result.result.value;
  };

  /** @param {string} expression @param {string} label */
  const waitFor = async (expression, label) => {
    for (let attempt = 0; attempt < 60; attempt += 1) {
      if (await evaluate(expression)) {
        return;
      }
      await sleep(150);
    }
    throw new Error(`Timed out waiting for ${label}`);
  };

  /** @param {string} selector */
  const click = async (selector) => {
    const clicked = await evaluate(
      `(() => { const el = document.querySelector(${JSON.stringify(selector)});
        if (!el) { return false; } el.click(); return true; })()`
    );
    if (!clicked) {
      throw new Error(`Nothing matched ${selector}`);
    }
    await sleep(250);
  };

  const text = async (/** @type {string} */ selector) =>
    String(
      await evaluate(`(document.querySelector(${JSON.stringify(selector)}) || {}).textContent || ""`)
    );

  const texts = async (/** @type {string} */ selector) =>
    /** @type {string[]} */ (
      JSON.parse(
        String(
          await evaluate(
            `JSON.stringify([...document.querySelectorAll(${JSON.stringify(selector)})].map(n => n.textContent))`
          )
        )
      )
    );

  const count = async (/** @type {string} */ selector) =>
    Number(await evaluate(`document.querySelectorAll(${JSON.stringify(selector)}).length`));

  return { evaluate, waitFor, click, text, texts, count, close: () => socket.close() };
}

/**
 * A brief with one of everything, written straight to the scratch directory.
 *
 * @param {string} date @param {Record<string, any>} [extra]
 */
function writeBrief(date, extra = {}) {
  const brief = {
    version: 1,
    date,
    generatedAt: Date.now(),
    provenance: { fetch: 'claude-haiku-4-5-20251001', judge: 'claude-sonnet-5' },
    world: {
      needsYou: [
        {
          id: 'n1',
          headline: 'Something you have to answer',
          why: 'It lands on work already on the board.',
          anchor: 'Northwind',
          sources: [{ title: 'Primary source', url: 'https://example.com/one' }]
        }
      ],
      worthKnowing: [{ id: 'k1', headline: 'Något värt att veta med å, ä och ö', why: 'Ingen åtgärd.' }]
    },
    week: {
      summary: 'En vecka som mest handlade om sviten.',
      moments: [{ id: 'm1', when: 'Monday', text: 'Släppte en version.' }]
    },
    confirm: [
      { id: 'c1', kind: 'decision', text: 'A decision worth logging', why: 'Because it will be forgotten.' },
      { id: 'c2', kind: 'story', text: 'A story worth keeping' }
    ],
    ...extra
  };
  writeFileSync(join(scratch, 'brief.json'), JSON.stringify(brief, null, 2), 'utf8');
  return brief;
}

/** Today, in local time - the same way the app computes it. */
function todayLocal() {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
}

console.log(`Scratch data: ${scratch}`);
console.log(`Scratch Jot:  ${jotScratch}\n`);

// A small board, so the holdings reader has something real to read.
writeFileSync(
  join(jotScratch, 'todos.json'),
  JSON.stringify({
    categories: [{ id: 'c1', name: 'Northwind', domain: 'work' }],
    todos: [{ id: 't1', text: 'Ship the thing', status: 'in-progress', categoryId: 'c1' }]
  }),
  'utf8'
);

// One interest, so the interests list has a row to edit. Its `why` is set
// because the rename check below exists to prove a rename does not lose it.
writeFileSync(
  join(scratch, 'interests.json'),
  JSON.stringify({
    interests: [{ term: 'Gold and other metals', why: 'A reason that must survive a rename.', send: true }]
  }),
  'utf8'
);

const devElectron =
  process.platform === 'win32'
    ? join(root, 'node_modules', 'electron', 'dist', 'electron.exe')
    : join(root, 'node_modules', '.bin', 'electron');
const packagedExe = join(root, 'dist', 'win-unpacked', 'Brief.exe');

const exe = packaged ? packagedExe : devElectron;
if (packaged && !existsSync(exe)) {
  console.error(`No packaged build at ${exe}. Run \`npm run package\` first.`);
  process.exit(1);
}

const args = packaged ? [`--remote-debugging-port=${PORT}`] : [root, `--remote-debugging-port=${PORT}`];
console.log(packaged ? 'Mode: packaged build' : 'Mode: development');

const child = spawn(exe, args, {
  cwd: root,
  env: {
    ...process.env,
    BRIEF_DATA_DIR: scratch,
    JOT_DATA_DIR: jotScratch,
    ELECTRON_ENABLE_LOGGING: '0'
  },
  stdio: ['ignore', 'pipe', 'pipe']
});

/** @type {string[]} */
const mainOutput = [];
child.stdout?.on('data', (d) => mainOutput.push(String(d)));
child.stderr?.on('data', (d) => mainOutput.push(String(d)));

/** @type {Awaited<ReturnType<typeof connect>> | null} */
let page = null;

try {
  const target = await findPage();
  page = await connect(target.webSocketDebuggerUrl);
  // Null-safe: the page target exists on the debugging port before the document
  // does, so the first few polls run against an empty document.
  await page.waitFor("((document.querySelector('#page') || {}).textContent || '').trim() !== ''", 'the first paint');
  console.log('App is up.');

  /* ------------------------------------------------------- no brief -- */

  step('Before there is a brief');

  check('uses the scratch data directory, not the real one', () => {
    if (!mainOutput.join('').includes(scratch)) {
      throw new Error(`main never reported the scratch dir: ${mainOutput.join('').slice(0, 300)}`);
    }
  });

  const hasButton = await page.count('[data-make]');
  check('offers to write one, for a machine with no scheduled task', () => {
    if (hasButton !== 1) {
      throw new Error('no button to write a brief');
    }
  });

  const empty = await page.text('.empty');
  check('says nothing is wrong, because nothing is', () => {
    if (!/No brief for today/.test(empty)) {
      throw new Error(`expected the empty state, saw "${empty.slice(0, 200)}"`);
    }
    if (/error|failed|problem/i.test(empty)) {
      throw new Error(`the empty state reads as a fault: ${empty.slice(0, 200)}`);
    }
  });

  /* ------------------------------------------------- a brief appears -- */

  step('A brief appears while the window is open');

  // The whole integration story: something else writes a file, the window
  // notices. No refresh button, no port, nothing to authenticate against.
  writeBrief(todayLocal());
  await page.waitFor("document.querySelector('.item') !== null", 'the brief to arrive on its own');

  const headlines = await page.texts('.item-headline');
  check('both sections rendered, and Swedish kept its å, ä and ö', () => {
    if (headlines.length !== 2) {
      throw new Error(`expected two world items, saw ${headlines.length}`);
    }
    if (!headlines.some((h) => /å, ä och ö/.test(h))) {
      throw new Error(`Swedish characters were mangled: ${headlines.join(' | ')}`);
    }
  });

  const needs = await page.count('.item.needs');
  check('only the needs-you item carries the emphasis', () => {
    if (needs !== 1) {
      throw new Error(`expected exactly one emphasised item, saw ${needs}`);
    }
  });

  const modelWarning = await page.count('.problems.models');
  check('a brief made by the right models says nothing about them', () => {
    // The note is a warning, not a status readout. If it appears when nothing is
    // wrong, it becomes furniture and stops being read when something is.
    if (modelWarning !== 0) {
      throw new Error('the model warning showed for a correctly-produced brief');
    }
  });

  const written = await page.text('.written');
  check('and says when it was written and by what', () => {
    // "Is this fresh" is the first question on opening the window, and the date
    // does not answer it.
    if (!/Written .* by haiku then sonnet/.test(written)) {
      throw new Error(`expected a written-at line naming both models, saw "${written.trim()}"`);
    }
  });

  const noButtonNow = await page.count('[data-make]');
  check('and stops offering to write one, because today is written', () => {
    if (noButtonNow !== 0) {
      throw new Error('the write button is still there with a brief already in place');
    }
  });

  const end = await page.text('.end-note');
  check('and the brief ends, visibly', () => {
    if (!/That is the brief/.test(end)) {
      throw new Error(`no bottom: "${end}"`);
    }
  });

  const badges = await page.count('.badge, .unread, [data-count]');
  check('nothing on the page counts unread things at you', () => {
    if (badges !== 0) {
      throw new Error(`found ${badges} counter-ish elements`);
    }
  });

  /* --------------------------------------------------------- confirm -- */

  step('Confirming things');

  await page.click('[data-answer="accepted"]');
  await page.waitFor("document.querySelector('.candidate.answered') !== null", 'the answer to land');

  const verdict = await page.text('.verdict');
  check('answering a candidate sticks, and says which way it went', () => {
    if (!/kept/.test(verdict)) {
      throw new Error(`expected "kept", saw "${verdict}"`);
    }
  });

  const keptLine = await page.text('.kept-so-far');
  check('and the window says where what you kept actually went', () => {
    // The button used to grey a row out and do nothing visible, which made it
    // read as a no-op. A count and a file you can open is the difference.
    if (!/1 thing kept so far/.test(keptLine)) {
      throw new Error(`no confirmation of where it went: "${keptLine.trim()}"`);
    }
    if (!/kept\.md/.test(keptLine)) {
      throw new Error('the file it went into is not named');
    }
  });

  const remaining = await page.count('.candidate');
  check('and the candidate stays on the page rather than vanishing', () => {
    // The brief is the record of what was proposed. Removing an answered item
    // would destroy the evidence of what the generator suggested.
    if (remaining !== 2) {
      throw new Error(`expected both candidates still listed, saw ${remaining}`);
    }
  });

  /* ----------------------------------------------------------- stale -- */

  step('A brief from another day');

  writeBrief('2020-01-02');
  await page.waitFor("document.querySelector('.problems.stale') !== null", 'the stale warning');

  const stale = await page.text('.problems.stale');
  check('says so, and names the year, so it cannot be mistaken for this January', () => {
    if (!/2 January 2020/.test(stale)) {
      throw new Error(`expected the old date named in full, saw "${stale.slice(0, 200)}"`);
    }
  });

  // The warning is the one place a fetch button belongs. Everywhere else a
  // button that fetches is the first step towards a feed - but a window showing
  // yesterday's brief has already failed at its one job, and the fix should not
  // be a command typed in another window. It only exists while the warning does.
  const staleButton = await page.evaluate(
    "(() => { const b = document.querySelector('.problems.stale [data-make]'); return b === null ? null : b.textContent.trim(); })()"
  );
  check('carries a button to fetch today, right there in the warning', () => {
    if (staleButton === null) {
      throw new Error('no [data-make] button inside the stale warning');
    }
    if (!/today/i.test(staleButton)) {
      throw new Error(`the button should say what it fetches, saw "${staleButton}"`);
    }
  });

  writeBrief(todayLocal());
  await page.waitFor("document.querySelector('.problems.stale') === null", 'the warning to clear');

  const buttonWhenFresh = await page.count('.problems.stale [data-make]');
  check('and the button is gone once the brief is current, not merely disabled', () => {
    if (buttonWhenFresh !== 0) {
      throw new Error(`expected no fetch button on a fresh brief, saw ${buttonWhenFresh}`);
    }
  });

  /* -------------------------------------------------------- overflow -- */

  step('A brief that is over its limit');

  writeBrief(todayLocal(), {
    world: {
      needsYou: Array.from({ length: 9 }, (_, i) => ({ id: `x${i}`, headline: `Item ${i}`, why: '' })),
      worthKnowing: []
    }
  });
  await page.waitFor("document.querySelector('.problems.overflow') !== null", 'the overflow note');

  const overflow = await page.text('.problems.overflow');
  const shown = await page.count('.item');
  check('cuts it and says what was cut, rather than scrolling further', () => {
    if (shown !== 5) {
      throw new Error(`expected the cap of 5 items, saw ${shown}`);
    }
    if (!/4 from needs you/.test(overflow)) {
      throw new Error(`the overflow was not reported: "${overflow.slice(0, 200)}"`);
    }
  });

  /* ------------------------------------------------------- the send list -- */

  step('Deciding what may leave the machine');

  await page.click('#view-toggle');
  await page.waitFor("document.querySelector('.empty, .send-row') !== null", 'the send list');

  const untouched = await page.text('#page');
  check('nothing is cleared to send before anyone has looked', () => {
    if (!/Nothing to review yet|Nothing is cleared to send/.test(untouched)) {
      throw new Error(`expected an empty send list, saw "${untouched.slice(0, 200)}"`);
    }
  });

  await page.click('[data-refresh]');
  await page.waitFor("document.querySelectorAll('.send-row').length > 0", 'the board to be read in');

  const rows = await page.count('.send-row');
  const ticked = await page.count('.send-row input:checked');
  check('the board arrives as rows, every one of them switched off', () => {
    if (rows !== 2) {
      throw new Error(`expected two rows from the fixture board, saw ${rows}`);
    }
    if (ticked !== 0) {
      throw new Error(`${ticked} row(s) arrived already ticked - the default must be off`);
    }
  });

  const noAllowAll = await page.evaluate(
    "document.querySelectorAll('[data-allow-all], .allow-all').length === 0"
  );
  check('and there is no button that ticks all of them at once', () => {
    if (noAllowAll !== true) {
      throw new Error('found an allow-everything control');
    }
  });

  // Tick one, give it an alias, and check the window quotes what would leave -
  // not the label it came from.
  await page.click('.send-row input[type="checkbox"]');
  await page.waitFor("document.querySelector('.sending-list') !== null", 'the preview');

  await page.evaluate(`(() => {
    const box = document.querySelector('.send-as');
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(box, 'a neutral description');
    box.dispatchEvent(new Event('change', { bubbles: true }));
    return true;
  })()`);
  await page.waitFor(
    "/a neutral description/.test((document.querySelector('.sending-list') || {}).textContent || '')",
    'the alias to reach the preview'
  );

  const preview = await page.text('.sending-list');
  check('the preview quotes what would be sent, not the name behind it', () => {
    if (!/a neutral description/.test(preview)) {
      throw new Error(`the alias never reached the preview: "${preview}"`);
    }
    if (/Northwind/.test(preview)) {
      throw new Error(`the real label leaked into the preview: "${preview}"`);
    }
  });

  /* ---------------------------------------------------------- lesson -- */

  step('One principle from the library');

  await page.click('#view-toggle');
  await page.waitFor("document.querySelector('.end-note') !== null", 'the brief again');

  writeBrief(todayLocal(), {
    lesson: {
      id: 'note-sample',
      title: '1.1 · Kritisera inte - fråga i stället',
      line: 'Kritik får nästan alltid mottagaren att försvara sitt beslut i stället för att ompröva det.',
      source: 'How to Win Friends and Influence People',
      why: 'Fyra feedbackrundor väntar'
    }
  });
  await page.waitFor("document.querySelector('.lesson') !== null", 'the lesson');

  const lesson = await page.text('.lesson');
  check('the principle arrives in the wording it was written in, å ä ö intact', () => {
    // The value of a library you wrote yourself is recognising the sentence a
    // second time, which a reflow or a stray entity destroys.
    if (!/1\.1 · Kritisera inte - fråga i stället/.test(lesson)) {
      throw new Error(`the title did not survive: "${lesson.slice(0, 200)}"`);
    }
    if (!/ompröva/.test(lesson)) {
      throw new Error(`the sentence did not survive: "${lesson.slice(0, 200)}"`);
    }
    if (!/How to Win Friends/.test(lesson)) {
      throw new Error(`the source is missing: "${lesson.slice(0, 200)}"`);
    }
  });

  const lessonPosition = await page.evaluate(
    "(() => { const l = document.querySelector('.lesson'); const e = document.querySelector('.end'); return l === null || e === null ? -1 : (l.compareDocumentPosition(e) & Node.DOCUMENT_POSITION_FOLLOWING) ? 1 : 0; })()"
  );
  check('and it is the last thing on the page, so reaching the bottom is worth something', () => {
    if (lessonPosition !== 1) {
      throw new Error('the lesson is not immediately before the closing rule');
    }
  });

  const lessonButtons = await page.count('.lesson button');
  const lessonCount = await page.text('.masthead-title');
  check('it asks nothing: no buttons, and it is not counted as needing you', () => {
    if (lessonButtons !== 0) {
      throw new Error(`the lesson offered ${lessonButtons} buttons`);
    }
    if (!/^One thing needs you/.test(lessonCount)) {
      throw new Error(`the lesson changed the count, saw "${lessonCount}"`);
    }
  });

  writeBrief(todayLocal(), { lesson: { title: 'A heading with nothing under it', line: '   ' } });
  await page.waitFor("document.querySelector('.lesson') === null", 'the half-filled lesson to be refused');

  const halfFilled = await page.count('.lesson');
  check('half a lesson is no lesson, because a title alone is not a thought', () => {
    if (halfFilled !== 0) {
      throw new Error('a lesson with no sentence was rendered anyway');
    }
  });

  /* ----------------------------------------------------------- learn -- */

  step('One thing to learn');

  const anArticle = {
    id: 'git-worktrees',
    title: 'Git worktrees',
    standfirst: 'Vad en worktree faktiskt är.',
    sections: [
      {
        heading: 'Vad det är',
        blocks: [
          { kind: 'text', text: 'En till arbetskatalog kopplad till samma .git-databas.' },
          { kind: 'code', language: 'bash', code: 'git worktree add ../hotfix main' }
        ]
      }
    ],
    takeaways: ['Databasen delas, arbetskatalogen gör det inte.'],
    sources: [{ title: 'git-worktree', url: 'https://git-scm.com/docs/git-worktree' }]
  };

  mkdirSync(join(scratch, 'learn'), { recursive: true });
  writeFileSync(join(scratch, 'learn', 'git-worktrees.json'), JSON.stringify(anArticle), 'utf8');

  writeBrief(todayLocal(), {
    lesson: {
      id: 'note-sample',
      title: '1.1 · Kritisera inte - fråga i stället',
      line: 'Kritik får nästan alltid mottagaren att försvara sitt beslut.'
    },
    learn: {
      id: 'git-worktrees',
      title: 'Git worktrees',
      line: 'En worktree är ännu en arbetskatalog kopplad till samma .git-mapp.',
      why: 'Två agenter i samma repo i veckan'
    }
  });
  await page.waitFor("document.querySelector('.learn') !== null", 'the topic');

  const learn = await page.text('.learn');
  check('the topic reads on its own, so a card nobody opens still said something', () => {
    if (!/Git worktrees/.test(learn)) {
      throw new Error(`the title is missing: "${learn.slice(0, 200)}"`);
    }
    if (!/ännu en arbetskatalog/.test(learn)) {
      throw new Error(`the sentence did not survive: "${learn.slice(0, 200)}"`);
    }
  });

  const learnButtons = await page.count('.learn button');
  const learnLabel = await page.text('.learn-more');
  check('and offers exactly one way in, with the real length on it', () => {
    if (learnButtons !== 1) {
      throw new Error(`expected one button, saw ${learnButtons}`);
    }
    // Measured off the article, never taken from the brief: a card claiming
    // three minutes over a twelve-minute page is a small lie about somebody's
    // morning.
    if (!/Learn more · \d+ min/.test(learnLabel)) {
      throw new Error(`expected a reading time on the button, saw "${learnLabel}"`);
    }
  });

  const learnPosition = await page.evaluate(
    "(() => { const l = document.querySelector('.learn'); const p = document.querySelector('.lesson'); return l === null || p === null ? -1 : (l.compareDocumentPosition(p) & Node.DOCUMENT_POSITION_FOLLOWING) ? 1 : 0; })()"
  );
  const learnCounted = await page.text('.masthead-title');
  check('it sits above the principle and still asks for nothing', () => {
    if (learnPosition !== 1) {
      throw new Error('the topic is not directly above the principle');
    }
    // A button is not a question. This one opens a page and can be ignored
    // forever without anything going stale, which is why it is not counted.
    if (!/^One thing needs you/.test(learnCounted)) {
      throw new Error(`the topic changed the count, saw "${learnCounted}"`);
    }
  });

  // Deliberately not clicked. The button hands the page to the operating
  // system, and a test run that opens a browser window fights whoever is using
  // the machine - the same reason nothing here moves the pointer. What the
  // window is responsible for is the button being there only when the page is.
  rmSync(join(scratch, 'learn', 'git-worktrees.json'), { force: true });
  writeBrief(todayLocal(), {
    learn: { id: 'git-worktrees', title: 'Git worktrees', line: 'En worktree är ännu en arbetskatalog.' }
  });
  await page.waitFor("document.querySelector('.learn-more') === null", 'the button to go');

  const orphaned = await page.count('.learn');
  check('with no page written, the card stays and the button does not', () => {
    // A "Learn more" that opens nothing is the one way this section is worse
    // than absent - the same rule as a story source with a dead link.
    if (orphaned !== 1) {
      throw new Error('the card went away with its article, losing what it did say');
    }
  });

  writeBrief(todayLocal());
  await page.waitFor("document.querySelector('.learn') === null", 'a morning with no topic');

  const noTopic = await page.count('.learn');
  check('and a morning with no topic shows nothing at all, rather than an empty slot', () => {
    if (noTopic !== 0) {
      throw new Error('an empty topic card was left on the page');
    }
  });

  /* ------------------------------------------------ the crypto gauge -- */

  step('The Crypto Fear & Greed line');

  // A brief written before the run stamps a reading has none, and the line has
  // to say so rather than vanish. writeBrief() writes no gauges.
  const gapLine = await page.text('.gauge');
  const gapCount = await page.count('.gauge.unavailable');
  check('a brief without a reading says unavailable rather than leaving the line out', () => {
    if (gapCount !== 1 || !/Crypto Fear & Greed\s*Unavailable/.test(gapLine)) {
      throw new Error(`expected one unavailable line, saw ${gapCount}: "${gapLine}"`);
    }
    if (/\d/.test(gapLine)) {
      throw new Error(`an unavailable line must carry no number: "${gapLine}"`);
    }
  });

  const utcMidnight = (() => {
    const d = new Date();
    return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
  })();
  writeBrief(todayLocal(), {
    gauges: {
      cryptoFearGreed: {
        value: 9,
        classification: 'Extreme Fear',
        at: utcMidnight,
        previous: 6,
        range: { low: 6, high: 19, days: 10 }
      }
    }
  });
  await page.waitFor("document.querySelector('.gauge.extreme') !== null", 'the reading to arrive');

  const readingLine = await page.text('.gauge');
  const readingPlace = await page.evaluate(`(() => {
    const gauge = document.querySelector('.gauge');
    const prev = gauge.previousElementSibling;
    return JSON.stringify({ prev: prev && prev.textContent.trim(), inNeeds: gauge.closest('.item.needs') !== null });
  })()`);
  check('the reading shows the value, its label and the change, louder at an extreme', () => {
    for (const part of ['Crypto Fear & Greed', '9', 'Extreme Fear', '6 yesterday, +3', '6 to 19 over 10 days']) {
      if (!readingLine.includes(part)) {
        throw new Error(`missing "${part}" in "${readingLine}"`);
      }
    }
  });
  check('and it sits first under "Worth knowing", never with what needs you', () => {
    const place = JSON.parse(readingPlace);
    if (place.prev !== 'Worth knowing' || place.inNeeds) {
      throw new Error(`the line is in the wrong place: ${readingPlace}`);
    }
  });
  check('and it says nothing about what to do with the number', () => {
    if (/\b(buy|sell|signal|should|opportunity)\b/i.test(readingLine)) {
      throw new Error(`the line carries advice: "${readingLine}"`);
    }
  });

  writeBrief(todayLocal(), {
    gauges: { cryptoFearGreed: { value: 50, classification: 'Neutral', at: utcMidnight, previous: 50, range: null } }
  });
  await page.waitFor("document.querySelector('.gauge') !== null && document.querySelector('.gauge.extreme') === null", 'a calm reading');
  const calmLine = await page.text('.gauge');
  check('a reading in the middle is drawn quietly', () => {
    if (!/50\s*Neutral/.test(calmLine) || !calmLine.includes('unchanged from yesterday')) {
      throw new Error(`unexpected calm line: "${calmLine}"`);
    }
  });

  writeBrief(todayLocal());
  await page.waitFor("document.querySelector('.gauge.unavailable') !== null", 'the line to go back to unavailable');

  /* ------------------------------------------------------- due soon -- */

  step('What is due soon');

  // Written before the run stamps a section, and drawn anyway: "nothing due" and
  // "could not say" must not look alike. writeBrief() writes no dueSoon.
  const dueGap = await page.text('.due-soon');
  check('a brief without the section says unavailable rather than leaving it out', () => {
    if (!/Due soon/.test(dueGap) || !/Unavailable/.test(dueGap)) {
      throw new Error(`expected an unavailable section, saw "${dueGap}"`);
    }
  });

  const shift = (/** @type {number} */ days) => {
    const d = new Date();
    d.setDate(d.getDate() + days);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  };
  writeBrief(todayLocal(), {
    dueSoon: {
      items: [
        { id: 'jot:a', text: 'Svara på hyresvärden', due: shift(-3), source: 'jot', anchor: 'Privat', status: 'open' },
        { id: 'jot:b', text: 'Skicka fakturan', due: shift(0), source: 'jot', anchor: 'Work', status: 'in-progress' },
        { id: 'calendar:c', text: 'Möte om resan', due: shift(0), time: '13:30', source: 'calendar', anchor: 'Work' },
        { id: 'slack:d', text: 'Återkoppla om bygget', promised: shift(-1), source: 'slack', anchor: '#team' },
        { id: 'calendar:e', text: 'Tandläkaren', due: shift(1), time: '09:00', source: 'calendar' }
      ],
      more: 2,
      withinDays: 3,
      gaps: [{ source: 'calendar', reason: 'it needs signing in again' }]
    }
  });
  await page.waitFor("document.querySelectorAll('.due-item').length === 5", 'the due list to arrive');

  const dueText = await page.text('.due-soon');
  const duePlace = await page.evaluate(`(() => {
    const headings = Array.from(document.querySelectorAll('.section-heading')).map((h) => h.textContent.trim());
    return JSON.stringify({ headings, title: document.querySelector('.masthead-title').textContent.trim() });
  })()`);
  check('late and soon cards read as words, soonest first, with their anchor', () => {
    const order = ['Overdue 3 days', 'Today', 'Today 13:30', 'Promised yesterday', 'Tomorrow 09:00'].map((w) => dueText.indexOf(w));
    if (order.some((i) => i === -1) || order.some((v, i) => i > 0 && v < order[i - 1])) {
      throw new Error(`wrong labels or order: "${dueText}"`);
    }
    for (const part of ['Svara på hyresvärden', 'Jot · Privat', 'Calendar · Work', 'Slack · #team', 'Tandläkaren']) {
      if (!dueText.includes(part)) {
        throw new Error(`missing "${part}" in "${dueText}"`);
      }
    }
  });
  check('the overflow is a count, never a longer list', () => {
    if (!dueText.includes('+2 more')) {
      throw new Error(`no overflow note in "${dueText}"`);
    }
  });
  check('a source that could not be read is named, so a short list is not mistaken for a quiet week', () => {
    if (!/Calendar could not be read: it needs signing in again/.test(dueText)) {
      throw new Error(`the gap is not stated: "${dueText}"`);
    }
  });
  check('the section sits above the world and is not counted as needing you', () => {
    const place = JSON.parse(duePlace);
    if (place.headings.indexOf('Due soon') === -1 || place.headings.indexOf('Due soon') > place.headings.indexOf('The world')) {
      throw new Error(`wrong place: ${duePlace}`);
    }
    if (!/^One thing needs you\./.test(place.title)) {
      throw new Error(`the masthead counted the due list: "${place.title}"`);
    }
  });

  writeBrief(todayLocal(), { dueSoon: { items: [], more: 0, withinDays: 3 } });
  await page.waitFor("document.querySelector('.due-soon .quiet') && /Nothing is due/.test(document.querySelector('.due-soon .quiet').textContent)", 'the empty list');
  const dueEmpty = await page.text('.due-soon');
  check('nothing due is said in words, and is not the same as unavailable', () => {
    if (!/Nothing is due in the next 3 days/.test(dueEmpty) || /Unavailable/.test(dueEmpty) || dueEmpty.includes('more')) {
      throw new Error(`unexpected empty section: "${dueEmpty}"`);
    }
  });

  writeBrief(todayLocal());
  await page.waitFor("/Unavailable/.test(document.querySelector('.due-soon').textContent)", 'the section to go back to unavailable');

  /* ---------------------------------------------------------- behind -- */

  step('What you are behind on');

  writeBrief(todayLocal(), {
    behind: [
      {
        id: 'b1',
        headline: 'Feedbackrundan har aldrig gjorts för fyra personer',
        why: 'Målet är var 90:e dag. Äldsta är 62 veckor försenad.',
        anchor: 'Tend: feedback rounds'
      }
    ]
  });
  await page.waitFor(
    "Array.from(document.querySelectorAll('.section-heading')).some((h) => h.textContent.trim() === 'Behind')",
    'the behind section'
  );

  const behindHeadings = await page.evaluate(
    "JSON.stringify(Array.from(document.querySelectorAll('.section-heading')).map((h) => h.textContent.trim()))"
  );
  check('an overdue duty gets its own section, not a slot under "The world"', () => {
    const order = JSON.parse(behindHeadings);
    const behind = order.indexOf('Behind');
    const world = order.indexOf('The world');
    if (behind === -1) {
      throw new Error(`no Behind heading, saw ${behindHeadings}`);
    }
    // A duty Tend is tracking did not come from the news, and rendering it under
    // "The world" would be the same class of lie as announcing that a readable
    // brief could not be read.
    if (behind > world) {
      throw new Error(`Behind should come before The world, saw ${behindHeadings}`);
    }
  });

  const mastheadWithBehind = await page.text('.masthead-title');
  check('and it counts towards the sentence, because it does need you', () => {
    // One world item plus one overdue duty.
    if (!/^2 things need you/.test(mastheadWithBehind)) {
      throw new Error(`expected the duty counted, saw "${mastheadWithBehind}"`);
    }
  });

  const behindAnswers = await page.count('.section.behind [data-answer]');
  const behindItems = await page.count('.section.behind .item');
  check('what you owe carries no keep-or-reject buttons, because neither answer is true', () => {
    // The bug this section exists to fix: Tend's overdue list arrived in the
    // confirm section, where keeping files a status that is stale within the
    // month and rejecting says it does not matter, when it does.
    if (behindItems !== 1) {
      throw new Error(`expected the duty rendered, saw ${behindItems} items`);
    }
    if (behindAnswers !== 0) {
      throw new Error(`the duty offered ${behindAnswers} answers it cannot honour`);
    }
  });

  writeBrief(todayLocal());
  await page.waitFor("document.querySelector('.section.behind') === null", 'the section to disappear');

  const caughtUp = await page.text('.masthead-title');
  const behindWhenCaughtUp = await page.count('.section.behind');
  check('and the section is absent, not empty, on a morning you are caught up', () => {
    // An empty "Behind" heading standing there every day is a badge with extra
    // steps, and this app does not have badges.
    if (behindWhenCaughtUp !== 0) {
      throw new Error('an empty behind section was left on the page');
    }
    if (!/^One thing needs you/.test(caughtUp)) {
      throw new Error(`the count should drop back with it, saw "${caughtUp}"`);
    }
  });

  /* ----------------------------------------------------- a dated source -- */

  writeBrief(todayLocal(), {
    world: {
      needsYou: [],
      worthKnowing: [
        {
          id: 'old',
          headline: 'Something reported months ago',
          why: 'because',
          anchor: 'https://example.com/2024/01/15/old-story',
          sources: [{ title: 'x', url: 'https://example.com/2024/01/15/old-story' }]
        }
      ]
    }
  });
  await page.waitFor("document.querySelector('.problems.doubtful') !== null", 'the doubt');

  const doubt = await page.text('.problems.doubtful');
  check('an old source is called out, in words that say what is actually wrong', () => {
    if (!/worth checking/i.test(doubt)) {
      throw new Error(`expected a "worth checking" lead, saw "${doubt.slice(0, 160)}"`);
    }
    // The bug this replaced: it announced that the brief could not be READ,
    // about a story it had read exactly right, sending you after a parsing bug
    // instead of at the date.
    if (/could not be read/i.test(doubt)) {
      throw new Error('a dated source is still being reported as an unreadable file');
    }
    if (!/days ago/.test(doubt)) {
      throw new Error(`the age is missing: "${doubt.slice(0, 160)}"`);
    }
  });

  const unreadable = await page.count('.problems.unreadable');
  check('and the unreadable-file warning stays out of it', () => {
    if (unreadable !== 0) {
      throw new Error('a readable brief raised a parse problem');
    }
  });

  await page.click('#view-toggle');
  await page.waitFor("document.querySelector('.send-row, .topic') !== null", 'the send list again');

  /* ------------------------------------------------------- interests -- */

  // The wording of an interest IS the search, so it has to be editable in place.
  // It used to be a static span, and the only way to reword one was to remove it
  // and add it again - which threw away the `why` that makes it work.
  const termIsField = await page.evaluate(
    "(() => { const el = document.querySelector('.topic-term'); return el === null ? 'missing' : el.tagName; })()"
  );
  check('the interest wording is a field, not a label', () => {
    if (termIsField !== 'INPUT') {
      throw new Error(`expected an editable input, saw ${termIsField}`);
    }
  });

  const renamed = await page.evaluate(`(() => {
    const field = document.querySelector('.topic-term');
    if (field === null) {
      return 'no interest to rename';
    }
    const before = field.value;
    field.value = before + ' (reworded)';
    field.dispatchEvent(new Event('change', { bubbles: true }));
    return before;
  })()`);
  await page.waitFor(
    "Array.from(document.querySelectorAll('.topic-term')).some((el) => / \\(reworded\\)$/.test(el.value))",
    'the rename to come back from disk'
  );

  const keptWhy = await page.evaluate(`(() => {
    const field = Array.from(document.querySelectorAll('.topic-term')).find((el) => / \\(reworded\\)$/.test(el.value));
    const row = field.closest('.topic');
    return { why: row.querySelector('.topic-why').value, send: row.querySelector('input[type=checkbox]').checked };
  })()`);
  check('renaming keeps the why and the send flag, which remove-and-add did not', () => {
    if (keptWhy.why.trim() === '') {
      throw new Error(`the reason was lost in the rename (was renaming "${renamed}")`);
    }
    if (keptWhy.send !== true) {
      throw new Error('the send flag was reset by the rename');
    }
  });

  await page.click('#view-toggle');
  await page.waitFor("document.querySelector('.end-note') !== null", 'the brief again');

  /* --------------------------------------------------------- scrolling -- */

  step('Scrolling');

  // Put a full brief back, so there is genuinely more than one screen of it.
  writeBrief(todayLocal());
  await page.waitFor("document.querySelectorAll('.candidate').length === 2", 'the full brief again');

  // The header is the window's only drag handle and carries its only close
  // button. It scrolled away with the page once, which loses control of the
  // window - so the scroller is the main element and the body must never grow.
  const scrolled = JSON.parse(
    String(
      await page.evaluate(`(() => {
        const box = document.querySelector('.app-scroll');
        box.scrollTop = box.scrollHeight;
        const header = document.querySelector('.app-header').getBoundingClientRect();
        return JSON.stringify({
          headerTop: Math.round(header.top),
          bodyOverflows: document.body.scrollHeight > document.body.clientHeight + 1,
          boxScrolled: box.scrollTop > 0
        });
      })()`)
    )
  );

  check('the page scrolls inside the window, and the header stays put', () => {
    // The scroll container is keel's .app-scroll now, so this also proves the
    // shared stylesheet loaded - out of the asar, in the packaged run.
    if (!scrolled.boxScrolled) {
      throw new Error('the brief was not long enough to scroll, so this proved nothing');
    }
    if (scrolled.headerTop !== 0) {
      throw new Error(`the header moved to ${scrolled.headerTop}px - it scrolled with the page`);
    }
    if (scrolled.bodyOverflows) {
      throw new Error('the body itself overflows, which is what takes the header with it');
    }
  });

  /* --------------------------------------------------- window chrome -- */

  step('The title bar buttons');

  // These come from keel rather than from Brief's own operation whitelist,
  // which means the preload has to resolve a bare specifier out of node_modules
  // - and in the packaged app, out of an asar archive. A resolution failure
  // there is silent from the outside: the buttons simply stop doing anything.
  const missing = JSON.parse(
    String(
      await page.evaluate(
        "JSON.stringify(['minimizeWindow','toggleMaximizeWindow','closeWindow'].filter((k) => typeof window.brief[k] !== 'function'))"
      )
    )
  );
  check('the window controls reached the renderer from keel', () => {
    if (missing.length > 0) {
      throw new Error(`the preload did not expose: ${missing.join(', ')}`);
    }
  });

  const before = await page.evaluate('window.outerWidth');
  await page.click('[data-window="maximize"]');
  await sleep(400);
  const maximised = await page.evaluate('window.outerWidth');
  await page.click('[data-window="maximize"]');
  await sleep(400);
  const restored = await page.evaluate('window.outerWidth');

  check('clicking maximise actually resizes the window, and again restores it', () => {
    if (!(Number(maximised) > Number(before))) {
      throw new Error(`width went ${before} -> ${maximised}; the click did not reach main`);
    }
    if (Number(restored) !== Number(before)) {
      throw new Error(`width came back as ${restored}, not ${before}`);
    }
  });

  /* ------------------------------------------------------------- end -- */

  step('Finishing up');

  const rendererErrors = await page.evaluate("JSON.stringify(window.__errors ?? ['__errors missing'])");
  check('no uncaught renderer errors anywhere in that', () => {
    const list = JSON.parse(String(rendererErrors));
    if (list.length > 0) {
      throw new Error(list.join('; '));
    }
  });
} catch (err) {
  failures += 1;
  console.error(`\nHarness failed: ${err instanceof Error ? err.message : String(err)}`);
  if (mainOutput.length) {
    console.error(`\nApp output:\n${mainOutput.join('').slice(0, 2000)}`);
  }
} finally {
  page?.close();
  if (!keep) {
    // Only this PID. Never by name.
    child.kill();
    await sleep(400);
    rmSync(scratch, { recursive: true, force: true });
    rmSync(jotScratch, { recursive: true, force: true });
  } else {
    console.log(`\nLeft running (pid ${child.pid}), data in ${scratch}`);
  }
}

console.log(
  failures === 0 ? `\nAll ${checks} app checks passed.` : `\n${failures} of ${checks} check(s) failed.`
);
process.exit(failures === 0 ? 0 : 1);
