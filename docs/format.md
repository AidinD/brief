# `brief.json` — the contract

Brief does not fetch anything. Something else writes `brief.json` into the data
directory and the window notices within a fraction of a second. That is the
whole integration: a file, and a watcher. No server, no port, nothing to
authenticate against.

This document is what a generator has to produce. `scripts/write-sample.mjs`
writes a valid one you can read alongside it.

## Where

`brief.json` in the data directory: `BRIEF_DATA_DIR` if it is set, otherwise
Electron's userData folder. `npm run dev` prints the resolved path at startup,
and the app's own empty state shows it.

Write to a temporary file in the same directory and rename it into place. The
window is watching, and a plain write is visible half-finished.

## Shape

```json
{
  "version": 1,
  "date": "2026-08-24",
  "generatedAt": 1787512345678,
  "world": {
    "needsYou": [ { "id": "...", "headline": "...", "why": "...", "anchor": "...", "sources": [ { "title": "...", "url": "https://..." } ] } ],
    "worthKnowing": [ "...same shape..." ]
  },
  "behind": [ { "id": "...", "headline": "...", "why": "...", "anchor": "..." } ],
  "week": {
    "summary": "One paragraph.",
    "moments": [ { "id": "...", "when": "Monday", "text": "..." } ]
  },
  "confirm": [ { "id": "...", "kind": "decision", "text": "...", "why": "...", "evidence": "..." } ],
  "lesson": { "id": "note-...", "title": "...", "line": "...", "source": "...", "why": "..." },
  "learn": { "id": "git-worktrees", "title": "...", "line": "...", "why": "..." },
  "dueSoon": { "items": [ { "id": "jot:...", "text": "...", "due": "2026-12-24", "source": "jot", "anchor": "Work", "status": "open" },
                 { "id": "calendar:...", "text": "...", "due": "2026-12-23", "time": "09:30", "source": "calendar", "anchor": "Work" },
                 { "id": "slack:...", "text": "...", "promised": "2026-12-21", "source": "slack", "anchor": "#team" } ],
               "more": 2, "withinDays": 3, "gaps": [], "ran": "claude-sonnet-5" },
  "gauges": { "cryptoFearGreed": { "value": 9, "classification": "Extreme Fear", "at": 1796428800000,
                                   "previous": 6, "range": { "low": 6, "high": 19, "days": 10 } } },
  "provenance": { "fetch": "claude-haiku-4-5-20251001", "judge": "claude-sonnet-5" },
  "notes": ["Anything the generator wants to say about itself."]
}
```

| Field | Required | Notes |
| --- | --- | --- |
| `date` | yes | `YYYY-MM-DD`, **local** date. A brief whose date is not today is shown with a warning across the top. |
| `id` | no | Generated if absent, but supply stable ones: the confirm section remembers answers by id, and an id that changes between runs asks the same question twice. |
| `headline` | yes | One plain sentence. An item without one is dropped rather than rendered blank. |
| `why` | no | Why it reaches *this* person. This is the part that is worth writing well. |
| `anchor` | no | What it attaches to: a Jot category, a duty, a person. Rendered as a small tag. |
| `sources` | no | A source with no `url` is dropped; a link that goes nowhere is worse than no link. Only `http` and `https` open. |
| `kind` | no | One of `decision`, `story`, `delegation`, `person`. Anything else is read as `decision` and reported. In practice write only the first two - the other two are what `behind` is for, and are still parsed so that an older brief still renders. |
| `dueSoon` | **never from a generator** | Written by the morning run after the judge, from Jot, the calendar and Slack. See below. |
| `gauges` | **never from a generator** | Written by the morning run after the judge, from the publisher's API. See below. |
| `provenance` | **yes in practice** | Which model produced each half. Absent counts as a failure and the window says so - see below. |

Unknown fields are ignored. Missing sections read as empty. A file that is not
valid JSON leaves the previous brief on screen and warns.

## Limits, which are enforced

| Section | Cap |
| --- | --- |
| `world.needsYou` | 5 |
| `world.worthKnowing` | 7 |
| `behind` | 3 |
| `dueSoon.items` | 5 across all sources, and the rest are only counted in `more` |
| `lesson` | 1, by shape - it is an object, not a list |
| `learn` | 1, same way |
| `week.moments` | 6 |
| `confirm` | 5 |

Over the cap, the extras are **dropped and the drop is shown**. This is not a
rendering nicety. A brief has a bottom - that is the product - and a generator
that keeps overflowing has a filter problem, not a length problem. Hiding the
overflow would hide the only signal that says so.

`confirm` is the tightest for the same reason it is the most valuable: it turns
remembering into reviewing, and a queue of thirty mediocre suggestions is worse
than no queue, because people learn to clear it without reading.

## Writing a good one

**`needsYou` means something changes for them.** A decision they now have to
make, a number in a plan, a deadline, a competitor doing the thing they were
about to do. "Important in general" is `worthKnowing` at best.

**Name the anchor or leave the item out.** If you cannot say which piece of
their work a story touches, it is a topic match, and topic matches are what
makes a filter useless.

**`behind` is what you owe, and it carries no buttons.** Commitments past their
interval and people who have gone unspoken to, taken from Tend, which is what
tracks them. It renders as its own section above the world and counts towards the
masthead sentence, because it needs you in exactly the sense that sentence means.

It exists because those items were arriving in `confirm`, where the only two
answers are keep and reject and neither one is true of something you are behind
on: keeping files a status that is stale within the month, and rejecting says it
does not matter, when it does. The cap is three, the tightest in the app.
Everything overdue at once is a backlog, and a backlog on a morning page is what
this app exists not to be. Tend holds the rest and keeps counting.

Same item shape as a world story, deliberately - a headline, why it reaches you,
what it hangs off - because a second shape would only mean a second renderer.

**`lesson` is one principle, and the only thing on the page that asks for
nothing.** It comes from the library in Nib - every note tagged `Principle`,
whichever category it sits in, since some come from a book and some were written
straight down - and is rendered last, immediately above the closing rule. That position
is the point: everything above it is the day making demands, and reaching the
bottom should be worth something rather than merely being the end.

`title` and `line` are the note's own title and opening sentence, **as written**.
They were written by hand, and the value of a library you wrote yourself is
recognising the sentence a second time - which a paraphrase destroys while
looking like an improvement. Both are required; a title with no sentence is a
heading and a sentence with no title is a fortune cookie, and either one teaches
you to skip the bottom of the page.

`why` names what on today's page brought it up, in one short clause, and only
when that connection is true. It is never a rebuke: it says what raised the
principle, never what the reader did wrong. Omitting `lesson` entirely is
correct on a morning when the library cannot be read or everything in it is too
recent. An invented one is worse than none.

Repeats are avoided through `lessons.jsonl` in the data directory, one line per
morning, which the generator reads before choosing and appends to after. Thirty
days is the target, not a rule: once the library is smaller than that the least
recently seen one comes round again, because going silent after showing
everything once is the wrong failure. A principle worth keeping is worth meeting
twice.

**`learn` is one thing to learn, and it is the only part of the brief that has a
second file behind it.** It sits directly above the principle, the same size,
and the two are a pair: the principle is something already known coming round
again, and this is something not known yet. It exists because the reader directs
models for a living and writes less of the code than they used to - the point is
that the craft does not quietly go stale.

The card is four fields and is rendered like the principle:

```json
"learn": {
  "id": "git-worktrees",
  "title": "Git worktrees",
  "line": "One or two sentences worth reading even if the page is never opened.",
  "why": "optional - what on today's page brought it up"
}
```

`id` is a **slug**: lowercase letters, digits and hyphens, at most 64
characters. It is not decoration - it names the article file, so anything else
is refused and the whole card is dropped. A card whose button could not work is
worse than no card.

`line` is not a teaser. Somebody who reads only the card should come away
knowing one true thing; a sentence that withholds the point to make you click is
the shape of a feed, and this app is not one.

**The article lives in `learn/<id>.json`, not in the brief.** Six hundred words
of explainer inlined into the morning page would be the first thing that took
away its bottom. One click and one window away keeps the page the length it was.

```json
{
  "id": "git-worktrees",
  "title": "Git worktrees",
  "standfirst": "One sentence saying what you will know by the end.",
  "sections": [
    { "heading": "...", "blocks": [
      { "kind": "text", "text": "One paragraph." },
      { "kind": "list", "items": ["...", "..."] },
      { "kind": "code", "language": "bash", "code": "git worktree add ../hotfix main" },
      { "kind": "aside", "text": "For the gotcha. Once per article at most." }
    ]}
  ],
  "takeaways": ["Three or four sentences worth remembering."],
  "sources": [{ "title": "...", "url": "https://..." }]
}
```

**Values, never markup.** Brief renders this into HTML itself and escapes
everything, so a `<script>` in a string arrives as visible angle brackets. That
is deliberate twice over: a model writing markup writes different markup every
day, and nobody builds a reading habit on a page that keeps moving - and a file
written as raw HTML by a model, then opened in a browser, is a file that can
contain anything a browser will run. "It would not write a script tag" is a
hope, not a boundary.

Three to five sections and roughly 500 to 700 words. **The reading time on the
button is measured off the page**, never taken from the file: a card claiming
three minutes over a twelve-minute article is a small lie about somebody's
morning, and small lies about the morning are how a page stops being opened.

Write the article **before** `brief.json`. The window redraws the moment the
brief lands, and a card whose page has not been written yet renders without its
button.

Three rules for what a topic may be:

- **Never news.** It has to be something still true in five years - git as it
  actually works, the event loop, what `contextIsolation` isolates, why
  `useEffect` runs twice in StrictMode. Anything drawn from this week is the
  world section again, in the one place immune to it.
- **Never about the reader's own code.** A generator cannot read their repos
  from where it runs, and a confident paragraph about an API it has not seen is
  the same class of mistake as a "needs you" that needs somebody else. Write the
  general mechanism instead.
- **It asks for nothing.** No exercise, no homework, no "try this in your
  project". It is a read.

Repeats are avoided through `learned.jsonl`, one line per morning, the same
mechanism as `lessons.jsonl` - except that nothing ever comes round again.
The library of principles is a fixed set and rotates; topics are not, so a
repeat means the generator did not look.

**`dueSoon` is not yours to write either.** It is what comes up soon in the
reader's own commitments, from three places: Jot cards that are not done and whose
deadline falls within three days, or passed no more than seven days ago (a card eight days late no longer counts - it is not soon any more, and Jot still holds it); events on their calendars today
and tomorrow; and things they said in Slack that they would do and have not
visibly done. The morning run gathers all three after the judge and stamps the
section into `brief.json`. Whatever a generator put there is replaced.

Jot is read by code, from `todos.json` in `JOT_DATA_DIR`, read-only. The calendar
and Slack are read by a third headless session that holds read tools only, by
their full names, and answers by printing JSON rather than writing a file - so
nothing it read in Slack exists anywhere but here and in `commitments.json` below,
which alone holds the message itself. No model ever sees the Jot
board.

| Field | Notes |
| --- | --- |
| `items[].text` | A card as written; an event's title; for Slack, the session's paraphrase of the promise, at most 160 characters. Never a quotation, and never anything a colleague said. |
| `items[].source` | `jot`, `calendar` or `slack`. |
| `items[].due` | `YYYY-MM-DD`, local. Required for Jot and calendar. For Slack only when the promise named a day. |
| `items[].time` | `HH:MM` local, for a calendar event that has a time. |
| `items[].promised` | `YYYY-MM-DD` the promise was made. Required for Slack. |
| `items[].anchor` | The Jot category, the calendar's name, or where in Slack: `#channel`, `DM with <first name>`, `Group chat`. |
| `items[].maybeDone` | Something suggests a Slack promise is done already: `slack` for something later in the same place, `jot` for a finished card with much the same words. Absent when nothing does. A mark and never a reason to leave it out. |
| `items[].status` | A Jot card's status: `open`, `in-progress` or `review`. `done` never appears. |
| `more` | How many did not fit under the cap of five. The window says "+N more". |
| `withinDays` | How far ahead a Jot deadline reached. 3 today. |
| `gaps` | `[{ source, reason }]` for each source that could not be read. Drawn beside the list. |
| `ran` | The model the reach session says it ran as. The window warns if it is the wrong tier. |

Soonest first, which means most overdue first. A card in `review` still counts:
it is finished work waiting for its owner to check it, which is a promise still
standing. An undated Slack promise is open now and sorts as today. After the cut
each source that has something but nothing shown takes the last place held by a
source with more than one, so a few cards four months late cannot hide the
calendar and Slack entirely - the order stays soonest-first and only who is on
the list changes.

A Slack promise is the reader's own message committing themselves to something
("jag kollar", "I'll get back to you"), from the last seven days, that nothing later
in the same channel, thread or DM clearly delivers, answers or confirms. When
something only points that way it stays and is marked `maybeDone`; when nothing does
it is open. A line too many beats a miss, and `morning.log` says how many were left
out as kept.

The session never sees the board, so the cards are compared here, by code: a card
finished on or after the day of the promise, with at least two telling words and half
of the promise's in common, marks it.

When every source failed the run writes `{ "unavailable": "why" }`, and a brief
with no `dueSoon` at all shows the same. The words ("Overdue 2 days", "Tomorrow
09:00", "Promised yesterday") are derived on read from the brief's own date and
never stored. The section is always drawn - "nothing due" and "could not read the
calendar" must look different - and is not counted in "N things need you": a
deadline is something the reader already knows about. `npm run due` gathers and
stamps it into today's brief after the fact, `npm run due -- --print` shows what it
would say without writing anything, and `--jot-only` skips the session.

### `commitments.json`: the same reading, for other apps

Not part of the brief and not drawn by Brief. The morning run writes it beside
`brief.json`, to a temporary file and then a rename, so that another app can know
which times are taken and what was promised without a second session reading the
calendar and Slack. Pip reads it.

```json
{
  "version": 1,
  "date": "2026-12-22",
  "readAt": 1797919584905,
  "calendar": { "status": "read", "meetings": [ { "start": 1797926400000, "end": 1797930000000 } ] },
  "slack": { "status": "failed", "reason": "the session did not finish" }
}
```

| Field | Notes |
| --- | --- |
| `version` | 1. Raised when an older reader would misunderstand the file. |
| `date` | The local day it was read for. A reader must treat any other day's file as no file. |
| `readAt` | Epoch milliseconds. Nothing after it is known: a meeting booked at noon is not here. |
| `calendar.status`, `slack.status` | `read` or `failed`, each on its own. `failed` carries `reason` and nothing else. An empty list is a real answer and `failed` is not one. |
| `calendar.meetings` | Every timed event today and tomorrow, as epoch milliseconds. No title and no calendar name. Untitled and finished events are in; all-day and free ones are not. One event that cannot be placed makes the calendar `failed`. |
| `slack.promises` | Every promise not known to be kept, before the cut to five: `id`, `text`, `promised`, and the fields below when there is something to say. |
| `promises[].due`, `.anchor`, `.maybeDone` | As in `dueSoon`. |
| `promises[].to` | First name of whoever it was promised to. |
| `promises[].link` | The message in Slack, copied from the tool and never built. Left out unless its digits are the message's own timestamp, so absent means there is none to open. |
| `promises[].message` | The one message the promise was made in, as its author, the reader, wrote it. At most 600 characters, then ` [...]`. |

**This file holds the text of Slack messages.** Only the reader's own, only the one a
promise came from, capped, and nowhere else: not in `brief.json`, not in the log. The
file is replaced whole at every run, so no message outlives the next one. It sits in
the data directory, which may be a synced folder.

The four fields `to`, `link`, `message` and `maybeDone` came later than the rest.
The version is still 1: a file without them is a file where they are not known, and a
reader from before them ignores them.

The `id` of a promise is built on its message's timestamp when the session gave
one, so it is the same tomorrow although the paraphrase is not. The Jot board is
not in the file: `keel/commitments` holds the rule, and a reader applies it to the
board as it is now. Failing to write the file is logged in `morning.log` as
`commitments: not written` and never costs the brief. `npm run due` writes it too,
except with `--print` or `--jot-only`.

**`gauges` is not yours to write.** It holds one reading, the Crypto Fear &
Greed Index, and the morning run stamps it into `brief.json` after the judge
has finished, straight from `api.alternative.me`. Whatever a generator put there
is replaced. A number that passes through two models on its way to the page is
a number nobody can vouch for, and this one is about money.

| Field | Notes |
| --- | --- |
| `value` | Whole number, 0 to 100. |
| `classification` | The publisher's own label: `Extreme Fear`, `Fear`, `Neutral`, `Greed` or `Extreme Greed`. Anything else is refused. |
| `at` | The day the reading is for, epoch ms (the publisher stamps 00:00 UTC). Older than 36 hours against `generatedAt` is refused. |
| `previous` | The value one day before `at`, or `null` when that day is missing - a gap is never called "yesterday". |
| `range` | `{ low, high, days }` over the days fetched, or `null`. |

When the run could not get a good reading it writes `{ "unavailable": "why" }`
instead, and the window shows the line as unavailable with that reason. A brief
with no `gauges` at all - one written by hand from `npm run plan` - shows the
same; `npm run gauge` stamps today's brief after the fact. Any field that fails
its check makes the whole line unavailable. Never a stale or partial number.

The line sits first under "Worth knowing", because market figures never need
you. It is drawn louder below 20 and above 80, and the words do not change.

**The confirm section is the point of the whole app.** Candidate decisions worth
logging and candidate stories worth keeping: things with nowhere else to live,
where writing them down is the whole of what needs doing. Few, and specific.

A delegation that wants checking in on and a person who is drifting used to be
listed here too. They are `behind` now, for the reason above - the section can
only offer keep or reject, and neither answers them.

Four rules for it, the first three learned by getting four out of five wrong on
the first real day:

**It must be about the reader, not about you.** Three of those five were the
assistant's own mistakes and reversals - a bug chased from the wrong side, a
typing decision undone. A story bank holds stories its owner can tell in the
first person. "My agent got confused for five hours" answers no question anybody
will ever ask them, however good the lesson is. Put that lesson in `CLAUDE.md`
and leave the brief alone.

**Every candidate must be answerable by keep or reject.** If the honest response
is "yes, and now I have to go and do something", it is work rather than a
candidate, and it belongs in `behind` or in the system that tracks it.

**A decision that already has a home is not a candidate.** This is not only about
repos: a duty in Tend and a task in Jot have homes too, and the copy here cannot
be updated when the original moves. Two of the five were
already in a repo's `DECISIONS.md`, in more detail, with the alternatives that
lost. A second copy is worse than none, because copies drift. What belongs here
is the decision with nowhere to live: an agreement between people, a thing the
team stopped doing, a call someone will ask you to justify a year from now.

**Generate from what lacks a record, not from what was recently written.** The
failure was mechanical: the generator swept the last day's commits and
DECISIONS entries, which is a list of things that by definition already have a
record. Recency is not the same as needing to be kept.

A first run at one useful suggestion in five is survivable. A steady rate of one
in five is a section that costs more attention than it returns, and the
rejections are how you can tell - they are recorded for exactly this.

**Swedish keeps its å, ä and ö.** Write in whatever language the person thinks
in; the file is UTF-8 and the window renders it as-is.

## What happens to answers

Accepting or rejecting a candidate appends a line to `confirmed.jsonl`. The
brief itself is **not** edited - it is the record of what was proposed, and
rewriting it would destroy the only evidence of what the generator suggested.

Rejections are recorded too. A generator whose suggestions are always turned
down has a bad filter, and there is no way to see that from the acceptances.

## The world half

`npm run plan` prints the assignment for the fetch step: the interests to search,
the context to judge against, and the `world.json` shape to write. It calls
nothing itself.

`world.json` is a pool - unsorted, unjudged, in whatever language the sources
were in. It is not a brief. The judge step reads it, decides what needs you
versus what is worth knowing, writes the prose and writes `brief.json`.

`npm run morning` prints both commands with their model flags.

Two things about it are worth knowing before you write a generator:

- The fetch sends **only** the interests and whatever is ticked in
  `outbound.json`. Not your board. See `README.md`.
- Record `provenance`. A brief that does not say which model produced it is
  treated as a failure, not as a pass.

## `provenance`

```json
"provenance": { "fetch": "claude-haiku-4-5-20251001", "judge": "claude-sonnet-5" }
```

The fetch step records itself in `world.json`; the judge step copies that across
and adds its own. The window warns when either is the wrong tier for its job,
and warns when there is nothing recorded at all - a configured model says nothing
about what actually ran.
