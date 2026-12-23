# Decisions

Newest first. Each entry: the date, what was decided, what else was considered,
and why this won.

## 2026-12-23 - A promise can be traced back, and says when it may be kept already

**Why.** A promise shown in another app cannot be recognised by a paraphrase alone.
Twelve words without the place or the message are too little, and there was nothing
to open.

**Decided.** Each promise in `commitments.json` also carries who it was to, the link
to its message and that one message, capped at 600 characters. `brief.json` gets none
of the three: it is kept as a record, the other file is replaced every run.

**This moves a line drawn on 2026-12-22**, that no Slack message rests on disk. It is
moved as little as answers the question: the reader's own message only, never a
colleague's, one per promise.

**A link is copied or missing.** The session is a model, so code believes a link only
when its digits are the timestamp of the same message.

**Three answers instead of two to "is it done".** Clearly kept is left out and counted
in the log. Pointing that way is kept with a mark. Otherwise open. The session now
reads what came after, others' replies too, when the reader's own messages do not
settle it. A general "everything is done" is a mark and not proof: the later message has
to be about the same thing. Finished Jot cards are compared by code, by words in common, and can only
mark: the board is still never shown to a model.

**Rejected.** Leaving out what looks finished on the board: words in common are a
hint, and a promise dropped wrongly is one nobody is told about.

## 2026-12-22 (last) - The reading behind "Due soon" is left for other apps, and the Jot rule moves to keel

**Decided.** The morning run also writes `commitments.json`: the times that are taken
today and tomorrow, and every open promise before the cut to five. The rule for
which Jot cards count, with its limits and tests, is now `keel/commitments`. The
section on the page is unchanged; the same fixtures give the same section before
and after, byte for byte.

**Why.** Pip offers one thing at a time through the day and has to stay silent in
meetings. The section cannot tell it that: five lines across three sources, and no
end times. A second session reading the calendar and Slack would cost minutes and a
second set of rules, so one reading serves both.

**As little as answers the question.** Meetings carry no title, because knowing that
a time is taken is enough. The Jot board is left out, because it is a local file
and a copy from the morning would offer a card closed at ten.

**A calendar with a hole in it is failed.** An event without a usable start or end
fails the whole calendar in that file. The section still shows the rest: a missing
line on a page is a small fault, a missing meeting is an interruption.

**Promises are identified by their message.** The paraphrase differs every morning,
so an id made of it could not carry "not this one again" to the next day. The
session now copies the message's timestamp too.

**Asked of the session, new:** untitled events (dropped from the section by code, as
before), `free` on timed events, and the timestamp.

**First real run.** One reading into a scratch folder: calendar and Slack both read,
every timed event with a usable start and end, and a usable timestamp on every
promise. `test/morning.test.mjs` runs the whole morning with stand-in sessions and
shows that a file that cannot be written costs a log line and not the brief.

**Rejected.** Adding the uncut lists to `brief.json`: it has a bottom, and a second
app's needs would grow it. Writing it only when everything was read: a file saying
"failed, because" is what lets a reader tell a fault from a free day.

## 2026-12-22 (later) - Calendar and Slack join "Due soon", read by a third session that can only read

**Decided.** The section now has three sources. Jot as before (overdue or within
three days). The calendar: events today and tomorrow, across every calendar that
is not a holiday, week-number or imported one. Slack: the reader's own messages
from the last seven days in which they committed themselves to doing something
and have not visibly closed it since. The whole section is capped at five,
soonest first, the rest a count. The reader's words were "Mina egna löften" - only
what they promised, not what others asked of them.

**How.** A third headless session after the judge, with `ToolSearch` and six
read tools by full name and nothing else, so it cannot post, react, schedule,
create or delete however it is prompted. It prints one JSON object instead of
writing a file, so a Slack paraphrase never rests on disk. The code checks every
field again (`candidatesFromCalendar`, `candidatesFromSlack`) and merges.

**Closed means a later message of theirs in the same place that delivers or
answers.** When it cannot be told, the promise counts as open: the reader prefers
a false positive to a miss, which is the same line this app takes with a `behind`
item.

**The default calendar is empty.** The first probe of the connector read the
primary calendar and found nothing for the whole month, because the reader's events
live on several others (work, private and so on). A read of "the calendar" has to
list calendars first.

**Sonnet, not Haiku.** Haiku was tried first and it missed. Against a week of real
messages with two known open promises: Haiku read 60 of 98 messages and found one
promise on one run and the other on the next; Sonnet read all 98 and found both,
plus one older. A missed promise is the failure this exists to prevent. It costs a
Sonnet session of about four minutes each morning. `MODELS.reach` carries the
reasoning, and a test refuses the largest tier.

**Each source gets a seat.** Strictly soonest-first on the real board put three
long-overdue Jot cards ahead of everything and filled most of five places, so the
calendar and Slack - the point of this change - would rarely show. After the cut,
a source with candidates but none shown takes the last place held by a source with
more than one. Order is still soonest-first. This departs from "soonest first, cap
five" as asked and is one function (`assembleDueSoon`) to remove if the reader
prefers the strict version.

**Privacy.** No Slack message text is stored. The section carries the reader's
own promise in the session's paraphrase (clipped to 160 characters), the day, and
where it was said - a channel, or "DM with" a first name. The session is told never
to quote anyone and never to put a colleague's words in a promise, and the answer
is clipped in code so a paraphrase cannot run to a paragraph. Calendar titles do
appear, as in any calendar: they are the reader's own and stay in `brief.json`.

**A source can fail alone.** A timeout, a connector signed out, or a bad answer is
stated beside the list ("Calendar could not be read: ..."), Jot is still stamped,
and only when all three fail is the section unavailable. The session has seven
minutes; the fetch and the judge twelve each against a scheduled task that is ended
at thirty, so all three running to their limits would overrun it.

**First real runs.** A full `morning.mjs --force` into a scratch data directory: the
first time the session had seven minutes and gave up, after reading nothing the run
could use (it took four minutes alone), which proved the gap path and showed the
budget was wrong. It now starts before the fetch and is collected after the judge
(`runMorning` holds an `AbortController` so an early exit ends it), with ten
minutes. The second run read all 98 of the reader's messages, no gaps, and stamped
five items plus eight more. The log records only counts: messages read, open
promises found, events ahead.

**A known weakness, now fixed.** Three Jot cards were 21 to 112 days overdue and sorted
first every morning, so a typical morning was three old cards, one Slack promise and
one calendar event. The reader's decision ("räkna bort Jot-kort som är försenade mer
än en vecka"): a Jot card more than 7 days past its deadline no longer counts as due
soon (`JOT_LATE_DAYS`). **7 days late is in, 8 is out** - the boundary is on the side
of showing it, the eighth day is the first it vanishes, and a test pins 6, 7 and 8.
The card is not hidden anywhere that matters: Jot still holds it, and it is no longer
soon, it is a decision somebody keeps not making. The per-source seats stay.

**Rejected.** Letting the session write a file: the paraphrases would sit on disk
in a Dropbox folder. Running it in parallel with the fetch: a failed fetch returns
early and would leave a session running with nobody to read it. Searching Slack
for phrases ("jag kollar"): there is no semantic search on this connector, and a
phrase list misses everything it does not name; reading the week and judging is
the only version that can be wrong in the direction the reader prefers.

## 2026-12-22 - A "due soon" section, read from Jot by code; Calendar and Slack wait

*Superseded for Calendar and Slack by the entry above; the Jot half stands.*

**Decided.** The brief gets a section, "Due soon", between "Behind" and "The
world": the reader's own Jot cards that are not done and whose deadline has
passed or falls within three days, soonest first, at most five. Anything over is
a count, "+N more in Jot". The morning run reads `todos.json` itself after the
judge and stamps the section into `brief.json`, the same way as the gauge. The
window draws it always: a gap says "Unavailable: why" and an empty list says
"Nothing is due in the next 3 days".

**Why.** The reader asked for "my todos from Slack, Jot and the calendar that
are about to expire" as the one thing that might belong here. Jot is local and
deterministic, so it needs no model and no connector. "Soon" and the cap of five
were proposed defaults, not yet confirmed; both are one constant each
(`DUE_WITHIN_DAYS`, `LIMITS.dueSoon`).

**Reached by code, not a session.** Every other half of the page is written by a
headless `claude -p`. This one is not, for the privacy line in CLAUDE.md: a
board carries codenames and private projects, and a session that reads it is a
session that may send it. Stamping after the judge means no model sees it.

**Not counted in "N things need you".** A deadline is something the reader
already knows about; the masthead sentence stays about what is new or owed.
Revisit if overdue cards turn out to be the thing people act on first.

**A review card counts, a done card does not.** Review is finished work waiting
for its owner to check it: still a promise standing.

**Calendar and Slack are not built.** Proved on 2026-12-22 that a headless
`claude -p` can reach both connectors (a real calendar read and a real Slack
channel search), but only if `ToolSearch` and the exact `mcp__claude_ai_*`
tool names are in `--allowedTools`; today's two sessions grant neither. The
smallest route is a third read-only Haiku session writing a small file that the
run merges. The item shape already has `source: calendar | slack`. Left for a
decision because Slack is the work workspace and what counts as the reader's
own promise there is not settled.

**How the morning run works, and what the probe showed.** A Windows scheduled
task "Brief morning" (daily 07:00 plus logon, StartWhenAvailable) runs
`node scripts\morning.mjs`, which starts two headless `claude -p` sessions in
`src/service/run.js` and logs to `morning.log`. The probe was a real read from
a headless Haiku session started the same way: Google Calendar `list_events`
returned real events, and Slack `slack_search_channels` returned #general in
the thegang-dev workspace. Slack shows "pending" in the session's init and
connects in time. Both tools are deferred, hence the `ToolSearch` requirement
above.

**Rejected.** Letting the judge write the section from a Jot dump: a date a
model copied is a date nobody can vouch for, and it sends the board to a model.
Showing the section only when something is due: a section that is sometimes
absent teaches that absence means nothing.

## 2026-12-05 - The Crypto Fear & Greed reading is copied by code, not by a model

**Decided.** The morning run reads the Crypto Fear & Greed Index from
`api.alternative.me` itself, validates it, and stamps it into `brief.json`
after the judge. The window draws it as one line, first under "Worth knowing":
the value, the publisher's label, the change since yesterday and the range over
the ten days fetched. Below 20 or above 80 the line is drawn louder. When there
is no trustworthy reading it says "unavailable" and why.

**What went wrong.** The interest asking for the reading every day had been in
the list since August. The fetch turned it into headlines like "Crypto Fear &
Greed Index: standing gauge" with no number in them, and the judge reasonably
dropped those. On 5 December the index was at 9, after ten days between 6 and
19, and the page said nothing. The reader noticed it missing.

**Why code and not a better prompt.** The value is one integer the publisher
serves as JSON. Routing it through a search on Haiku and prose on Sonnet gives
two chances to copy it wrong and no way to tell afterwards, in a line about
money. A deterministic read is right or visibly absent; a model's copy is right
or invisibly wrong.

**Why this does not break "no network code in the app".** The rule exists so the
window never becomes a scraper. This call is on the writing side, in
`service/run.js`'s path, which lives in `src/` only because the packaged app
ships `src/` and the "write today's" button has to reach it. The window never
calls it. It is a keyless GET to a fixed URL with no body: nothing about the
reader leaves, so it needs no entry in `outbound.json`. CLAUDE.md names it as
the one exception, so a second one has to be decided here rather than copied.

**Unavailable beats stale.** The response is a boundary and so is `brief.json`:
both are checked with the same rules - whole numbers 0 to 100, one of the five
labels, dates in order, the newest under 36 hours old. Any failure makes the
whole line "unavailable", never a partial number. "Yesterday" is only said when
the day before is actually in the series. And the line is never simply left
out, because a line that is sometimes missing teaches the reader that its
absence means nothing.

**Still a fact, never a signal.** The words are the publisher's number and
label and a comparison with recent days. The emphasis at the extremes is a
border and a larger number, never a word; the needs-you accent is not used,
because a market figure in that column is the app telling somebody to trade.

**The page does not get longer.** One line, by shape - an object, not a list.
The fetch is told not to search for this index and the judge not to write a
story about it, so it replaces the story that used to try to carry it.

**Rejected.** A second vendor call for the CNN index alongside it: it has no
documented public API, and scraping a page is the thing the rule above forbids.
It stays a search interest. Putting the number in the judge's input and letting
it copy it across: still a model's copy.

## 2026-09-03 - A thing to learn each morning, with the long half in a second file

**Decided.** One topic a day sits directly above the principle, the same size:
a title, a sentence, and a "Learn more" button. The three minutes behind the
button live in `learn/<id>.json`, are written as values rather than as HTML, and
are rendered by the app into a standalone page that opens in the browser.

**What was asked.** Most of the day now goes on directing models rather than
writing the code, and the worry is the craft going quietly stale - what a
worktree is, how Electron is actually put together, what `useEffect` really does.
So: something small every morning, and somewhere to go deeper on the days there
is time.

**Why it sits beside the principle rather than anywhere else.** The two are a
pair and they say so by being the same size: the principle is something already
known coming round again, and this is something not known yet. Everything above
them is the day making demands, and this is the second thing on the page that
does not.

**The button is not a question, which is why nothing is counted.** The confirm
section's buttons ask something that goes stale if ignored. This one opens a
page and can be ignored forever with nothing going wrong, so it stays out of the
"N things need you" sentence, exactly like the principle.

**Why the article is a second file.** Six hundred words inlined into the morning
page is the first item that takes away its bottom, and the bottom is the whole
product. One click and one window away leaves the page the length it was. The
browser rather than a second window in the app, for the same reason: an in-app
reader is how a page with an end grows a second screen.

**Why the app renders the page and the generator does not.** Two reasons, and
either alone would have settled it. A model writing markup writes *different*
markup every day, and nobody builds a reading habit on a page that keeps moving.
And a file written as raw HTML by a model, then opened in a browser, is a file
that can contain anything a browser will run - "it would not write a script tag"
is a hope, not a boundary. So the generator writes paragraphs, lists and code as
values, and `service/article.js` escapes all of it. `test/learn.test.mjs` fires a
script tag and an `onerror` at it and checks they come out as visible text.

**The id is a slug because it is a filename.** It is the one place in this app
where a value written by a model becomes a path, so it is checked at the one
place a path is built - `[a-z0-9-]`, nothing else - and a card whose id fails is
dropped whole rather than rendered without a working button. The window can also
ask for exactly one article, today's: `openLearn` takes no argument, so there is
no operation that opens a file of the caller's choosing.

**The reading time is measured, never declared.** `readingMinutes` counts the
words that are actually there. A card claiming three minutes over a
twelve-minute page is a small lie about somebody's morning, and small lies about
the morning are how a page stops being opened at all.

**Three rules for the topic, all in the judge prompt and all asserted in
`test/assignment.test.mjs`.** It is never news - it has to be true in five years,
or it is the world section again in the one place immune to it. It is never about
the reader's own repositories, because the session cannot read them and a
confident paragraph about an unseen API is the same class of mistake as a "needs
you" that needs somebody else. And it asks for nothing: no exercise, no homework,
no "try this in your project".

**What was considered and rejected.** A third session for the writing, rejected
because the morning is deliberately two commands and a third is a third thing to
get wrong. Inlining the article behind a disclosure toggle in the window,
rejected on the bottom. And letting a topic cover keel or the suite itself, which
is the one thing asked for that is not here: the judge runs with the data
directory as its working directory and cannot read `D:\Repo`, so it would have
been writing fiction about an API it has never seen. It writes the general
mechanism instead, and giving the run a readable source directory is a separate
decision if it is ever wanted.

**Repeats never come round.** `learned.jsonl` records what was shown, and unlike
`lessons.jsonl` there is no rotation back to the oldest: the library of
principles is a fixed set, and topics are not. A repeat means the generator did
not look.

## 2026-09-01 - A moment is dated from its timestamp, never from "3 days ago"

**Decided.** The judge prompt now says the week section's `when` comes from the
journal entry's own timestamp, converted in the reader's timezone, and that the
weekday must be checked against the date before it is written.

**What went wrong.** Every moment in the 1 September brief was labelled exactly
one day late. The entry written Wednesday 26 August came out as "Torsdag"; the
one written Friday 28 August came out as "Lördag", three times over. The reader
noticed before the app did, which is the worst way for it to surface.

**The cause is a floor, not a guess.** `tend_journal` returns both `at`, the
epoch millisecond, and `when`, a human phrase. The phrase is floored: the Friday
entry is 3.87 days old on Tuesday morning and reads "3 days ago". Counting
weekdays back from the floored number lands a day after the entry was written,
consistently, for every entry that was not written at the same hour of day. The
timestamp beside it was right the whole time.

**What was considered.** Making the app compute the label from `at` and ignore
whatever the session wrote. Rejected: the moments are prose the session chose,
and the app has no `at` on them - `week.moments` carries `when` and `text` and
nothing to recompute from. Adding a timestamp per moment to `brief.json` would
buy a check the prompt can make for free, and widen the contract for it.

**Why this matters more than a date being off.** The week is the only section the
reader can check from memory. Everything else on the page asks to be believed. A
page that gets their own week wrong has spent the credit it needs for the world
half.

## 2026-08-27 - The daily principle goes in Brief, and the library stays in Nib

**Decided.** One principle a morning, drawn from the notes tagged `Principle` in
Nib, rendered last on the page above the closing rule. Brief displays it; Nib
owns it; Tend is not involved.

**What was asked.** Somewhere to meet a lesson again - a principle from How to
Win Friends, a point from The Manager's Path - and be reminded how to think. The
open question was whether it belonged in Brief or in Tend, and whether a library
needed building first.

**The library already existed.** Thirteen notes tagged `Principle` under `Books`,
split across two sub-categories for the two books, each one with a title, an
opening sentence, and sections for why it works and how it is being practised.
Nothing needed building. `NIB_DATA_DIR` already points at `D:\Dropbox\nib`, so it
is reachable from outside the app, which the comment in `keep.js` still says it
is not. That comment is now out of date and the note there should be revisited.

**Why Brief and not Tend.** Tend is a surface you open when you are about to do
something with a person, and it has the better version of this already: a
principle attached to a named conversation in `tend_prep`, at the moment it
applies. But that is prompted recall, and the request was for the unprompted
kind - the aha on a morning when you were not looking for it. Brief is the one
surface that gets read every day without being sought, so it is the only place an
unprompted reminder can live.

**Why last on the page.** Everything above it is the day making demands. This is
the one item that asks for nothing, and putting it at the bottom makes reaching
the bottom worth something rather than merely being the end. It carries no
buttons and is not counted in "N things need you", for the same reason: a
principle you have to answer is another task.

**What was considered and rejected.** A section of its own with a heading, which
would have made it look like the others and invited a second one. And letting the
generator write the principle in its own words, which is how a library you wrote
yourself stops being yours - the value is recognising the sentence a second time,
and a paraphrase destroys that while looking like an improvement. The title and
the opening sentence are copied verbatim.

**The two rules that keep it from turning into a nag.** The `why` names what
raised the principle, never what the reader did wrong. And no principle at all is
a correct answer on a morning when the library cannot be read or everything in it
was seen recently; `lessons.jsonl` records what was shown so the same one does
not come round for thirty days.

## 2026-08-25 - What you owe gets its own section, because confirm cannot answer it

**Decided.** A fourth section, `behind`, holding commitments past their interval
and people who have gone unspoken to. It renders above the world, counts towards
the masthead sentence, and carries no buttons. Cap of three, the tightest in the
app.

**What went wrong.** The first brief whose generator reached Tend put three items
in `confirm`: feedback rounds 62 weeks overdue, project check-ins 30 weeks
overdue, six of nine people unspoken to this month. Every one of them true and
worth knowing. The reader looked at them and did not know what to do, which is
the correct reaction: the section offers keep and reject, and neither is an
answer. Keeping appends the item to `kept.md`, a permanent append-only record -
so it files a status that is stale within the month. Rejecting writes a line
teaching the generator not to suggest it again, which is a lie about something
that matters.

**Why the existing rule did not catch it.** The contract already said a decision
that already has a home is not a candidate, and Tend is emphatically the home for
a duty Tend is tracking. But the rule named `DECISIONS.md` specifically, so the
generator read it as being about repos. The rule is now stated generally, with
Tend and Jot named, and joined by a second one that is easier to apply: a
candidate must be answerable by keep or reject.

**What else was considered.** Dropping the duties from Brief entirely, on the
grounds that Tend and Helm own them - correct about ownership, but it throws away
the one moment in the day when the reader is actually looking. And putting them
in `world.needsYou`, which the format arguably anticipated, since `anchor` is
documented as "a Jot category, a duty, a person". That was rejected on the same
grounds as the bug fixed earlier the same day: `world.needsYou` renders under the
heading "The world", and a duty Tend is tracking did not come from the world. A
true item under a false heading is the failure that was just removed from the
staleness warning, and it would have been reintroduced eight hours later.

**Why it counts towards the masthead.** "Three things need you" is the most
useful line on the page, and something overdue needs you in exactly the sense
that sentence means. Counting only the news would make the sentence quietly
wrong on the mornings it matters most.

**Why the cap is three.** Everything you are behind on, listed, is a backlog, and
a backlog on a morning page is the thing this app exists not to be. Over three,
the generator is told to write one item saying how many and pointing at Tend.
Tend keeps the rest and keeps counting; that is its job, not this one's.

## 2026-08-25 - A date in a title is a name, not a publication date

**Decided.** When a source's title repeats the ISO date that is in its URL, the
staleness check ignores that date rather than treating it as when the piece was
published.

**What went wrong.** The staleness check shipped in the morning and produced a
false positive the same day. The MCP blog names its posts after the spec
revision: `blog.modelcontextprotocol.io/posts/2026-07-28/`, titled "The
2026-07-28 Specification". The post went up that morning. The window said it
cited a source published 28 days ago.

**Why that is worse than it looks.** The warning exists to be believed. A check
that fires on a story that is fine teaches you to skim past it, and the next time
it fires it will be on the 2023 layoff story it was built for. A false positive
costs the whole feature, not one line.

**What else was considered.** Requiring a date segment to be followed by a slug,
on the theory that `/2026/03/23/spotify-layoffs` is a publication path while
`/posts/2026-07-28/` is a name. It fails immediately: real publishers put the
date last too, as in `/news/financial-forex-market-recap-2026-08-24`. Also
considered asking the fetch to record a published date per source, which moves
the check onto the model's memory - the exact thing the URL heuristic exists to
avoid.

**Why the title works.** The ISO form is the tell. A publisher stating when it
published writes prose - "August 24, 2026" - and only a designation gets carried
around as `2026-07-28`. So a title repeating the URL's date verbatim is naming
something. A genuinely old link beside a named revision still counts, and is
still reported.

## 2026-08-25 - Market levels get in. Predictions do not.

**Decided.** Brief reports published market figures - a sentiment gauge, a
commodity at a multi-month extreme, a large move over a stated window - and is
forbidden from carrying any view about where they are going.

**What was asked for.** Whether Brief could "predict" world news in a way that
helps with investing: a nudge when tensions rise so oil is worth a look, or when
crypto sentiment turns.

**Why the prediction half is refused.** No model forecasts markets, and a tool
that appears to would be worse than nothing here: it reads as confident exactly
when it is wrong, and real money is on the other side of it. The line runs
through the middle of the request itself. "Tensions between the US and Iran rose"
is observable. "So look at oil" is the conclusion, and it belongs to the reader.

**What that means concretely.** The fetch prompt now names forecasts, price
targets, analyst ratings and buy/sell recommendations as excluded, and requires a
level to arrive as a number with its unit, window and comparison point - "Gold
2,480 USD, highest close since April 2024" rather than "gold is rallying". A
geopolitical event goes in as the event, never paired with a price conclusion.
`test/assignment.test.mjs` asserts each of those against the built prompt, so a
future rewrite of the surrounding prose cannot quietly drop them.

**Standing gauges are the one exception to the 48-hour rule.** Everything else in
the brief has to be a change from the last two days. A gauge is a state, not an
event, so that rule silently dropped it on every ordinary day - which is why the
Fear & Greed interest was in the list and producing nothing. An interest that
names a gauge now gets today's value whatever it reads, because "normal" is an
answer to "how does it look".

**Always worthKnowing, never needsYou.** A number asks for judgement, not for
action today. Brief's existing rule is that a wrong "needs you" costs more trust
than a missed story; a market figure there would be the app telling somebody to
trade, which is a different and worse failure.

**The portfolio stays out.** The scan is of the market at large, deliberately not
tied to holdings. That was the user's own framing and it is also what keeps the
privacy line intact: holdings live in Jot and Börslabbet, `sendable()` decides
what may leave, and a portfolio is not on that list. A version of this feature
that personalised on holdings would have to send them somewhere.

**Alternative rejected - scoring or ranking the signals.** A "conviction" number
or a sorted list of what looks most interesting is a recommendation wearing a
statistic's clothes. The figures are reported flat, and the reader ranks them.

## 2026-08-24 - The mark is a cup, because the old one was furniture

**Decided.** Brief's mark is a cup: a tapered body and a handle, one stroke
weight, still periwinkle. The three ragged lines and the heavier rule under them
are gone.

**What was wrong with the old one.** Not the argument, which held up. The rule
was wider than the text so it could not read as a hamburger menu, and the gap
above it was nearly twice the line spacing. The picture lost anyway. Set beside
the family at 76px and at 16px, Brief was the only app drawing a piece of
interface rather than an object, and the only one with no curve in it. Jot draws
a tick, Nib a nib, Loom a thread, Nudge a ring and an arrow, PomPom a tomato,
Tend four tally marks, Helm a ship's wheel. A reader who has not read the
generator's header comment sees a list-alignment icon, and the header comment is
not shipped.

**Eleven candidates, and two findings worth more than any of them.**

*Paper collapses at icon size.* A sheet is a rectangle, and every rectangle is
already spoken for: the file glyph, a window, a phone with a home button. A
briefcase read perfectly and was rejected on meaning rather than on drawing, a
folded note came out a window, a sealed dispatch came out a phone, and a rolled
scroll came out a snail.

*A disc plus anything horizontal is a finished glyph you did not choose.* Disc on
a bar is a bowler hat. Disc above a curve is an avatar, head and shoulders. Disc
inside a broken line is a slider handle. That was three attempts at the same
sunrise idea, each landing on a different meaning that was not sunrise, and the
semantics were the best of any candidate.

**Why a cup wins.** The suite's surviving marks all share one structure: a closed
form and one small distinguishing element. Ring and tick, ring and arrow, outline
and slit, body and calyx. A cup is that shape of idea, and it survives 16px
without any part being dropped, which the old mark could not do. The precedent
for the object is PomPom, which draws a tomato rather than a timer: the ritual,
not the mechanics. Brief is what you read once, early, before the day gets loud.

**The known objection**, recorded because it will come back: a cup can be read as
"a coffee app", and it says morning rather than briefing. The alternative that
said briefing was a pilcrow, which is crisp at every size and is also the "show
formatting" button in every word processor, so it fails the same way the old mark
did. Meaning was traded for not being furniture.

**What the handle costs.** Below 32px the body widens, the stroke thickens and
the handle grows, because a handle at full-size proportions has its counter close
up at 16px and a cup with a filled handle is a bucket. Same silhouette either
way. Nib's generator is the warning against going further than that: it once drew
a genuinely different mark for the small frames, and Windows showed one logo in
the taskbar and another in search.

The geometry exists twice, as it did before: `scripts/generate-icon.mjs` and the
inline SVG in `src/renderer/index.html`, which is the SMALL drawing. The arc in
the SVG was checked numerically against the generator rather than by eye: its
large-arc and sweep flags resolve to centre (64, 47.5), r 14.5, running 255 to
105 degrees clockwise, which is `SMALL.handle`.

## 2026-08-24 — One vendor, two models, and the check is on the artefact

**Decided.** Gemini is gone. A Claude session does the whole world half, in two
steps on two different models, and `brief.json` records which model actually ran.

**What killed the Gemini half.** Search grounding on the Gemini API is
**paid-tier only** — $35 per 1000 grounded prompts. It is free in AI Studio's web
interface, which is where the earlier claim of "a few thousand free grounded
prompts a month" came from, and it does not transfer to the API. Measured rather
than argued: plain `generateContent` returned **200** and every call carrying
`google_search` returned **429**, across four models. Without grounding a model
answers about the last 48 hours from training data, which is worse than no answer
because it is confidently stale.

Two smaller findings from the same session, both worth keeping:

- **A retired model still appears in the models listing.** `gemini-2.5-flash`
  answered 404 with "no longer available to new users" while `/models` happily
  listed it. Nothing short of a real call revealed it.
- **Pin nothing by default.** The failure mode of a pinned model is that the
  brief goes silent one morning for a reason unrelated to the brief. An alias
  cannot go stale; the version can still be pinned when you want it pinned.

**Why one vendor is better, not merely cheaper.** The thing that writes the brief
was always going to be a Claude session — it reads Nib and Tend for the other two
sections. Giving it the world half too removes a key, a billing relationship and
a second privacy surface. The line in the previous entry ("Gemini for the world,
Claude for your notes") existed to keep private notes away from an extra vendor;
with no extra vendor it is satisfied trivially rather than carefully.

**Two models, and the split is the point.** The fetch is volume work — read pages,
extract what happened — and belongs on the cheap tier. Judgement and the Swedish
prose are the product and belong on a good one. The expensive mistake is the
easy one to make by accident, because a session inherits whatever model it was
launched with, so the morning run is **two commands with explicit `--model`
flags** rather than one session doing both.

**Configuration is intent; provenance is fact.** A configured model tells you
nothing about what ran — a flag can be lost, a default can move, and the output
looks identical either way. So `brief.json` carries `provenance.fetch` and
`provenance.judge`, the window warns when either is the wrong tier, and **absent
provenance is a failure rather than a pass**. Same principle as everywhere else
here: check the artefact, not the instruction that was supposed to produce it.

The first brief written this way records `claude-opus-5` for both halves and the
window says so, which is correct and is the mechanism working.

**And a filter lesson.** That first brief led with a Roblox Creator Store deadline
as "needs you". Aidin does not publish to Roblox and has no developer account, so
it needed somebody else entirely. An interest in a platform is not evidence that
you ship on it, and inferring a role produces the one failure that costs real
trust. The fetch prompt now says so outright, and the fix at the data level is
the `why` on an interest carrying the constraint.

## 2026-08-24 — The data directory is a real path, never `userData`

**Decided.** `BRIEF_DATA_DIR` points at `D:\Dropbox\brief`, and the default
`userData` location is treated as unusable rather than as a reasonable fallback.

**Why, and it is not about syncing.** An agent session runs in a sandbox that
redirects writes under `%APPDATA%` into a private per-process overlay. A brief
written to `userData` therefore lands somewhere only that session can see. The
app the user launches reads the true path and correctly reports no brief.

**What makes this expensive is that it is invisible from one side.** The session
can list the file, read it, parse it through the app's own store, watch
`fs.watch` fire on it, launch the development build and watch it render, and
launch the *packaged* binary and watch that render too - because every process
it spawns inherits the same overlay. Five independent confirmations, all worth
nothing. The user's own window reported `missing: true` throughout and was
right every time.

**The diagnostic rule this earns:** when the user's instance and yours disagree
about whether a file exists, the disagreement *is* the finding. Stop gathering
evidence from your own side, because more of it will keep agreeing with itself.
Jot's notes already said this - verify against the user's own app instance,
never one you spawned - and the reason it had to be learned twice is that the
first time it was filed as a fact about corruption claims rather than as a fact
about where data may live.

Files written on `D:` cross the boundary normally. The installer built there
reached the user in the same minutes the brief did not, which was the evidence
sitting in plain sight the whole time.

## 2026-08-23 — Derived locally, sent only on purpose

**Decided.** Brief works out what you are holding by reading your Jot board, and
**none of that is allowed to leave the machine**. What may be sent to a third
party lives in `outbound.json`, opt-in per item, and an empty list makes the
fetch refuse rather than fall back to everything.

**This was very nearly the opposite.** The design that reads best — and the one
written into the original idea — is that relevance is *derived* rather than
configured: your board already says what you are carrying, so use it as the
search filter and there is nothing to keep up to date. The first version did
exactly that, and the dry run printed 51 items headed for Google. Among them:
four internal project codenames from the work side, and from the private side
someone's personal projects and what they are reading.

Nothing was wrong with the derivation. What was wrong was treating "Brief knows
this" and "Brief may send this" as the same fact. They are one line apart in the
code and a long way apart in consequence.

**Considered and rejected: filter by Jot's `domain` field.** Categories are
already tagged `work` or `private`, so sending only the work half is one line.
It is worse, not better: the work half is exactly where the internal codenames
are. A filter that looks principled and leaks the more sensitive half is worse
than no filter, because it stops anyone looking again.

**Considered and rejected: a warning.** Print what is about to be sent, ask for
confirmation, proceed. A default that leaks is not fixed by a warning — it is
fixed by not being the default. The prompt gets acknowledged on the second
morning and read on none of them.

**`as` is what makes the opt-in usable.** An entry can carry a neutral
description to be sent in place of its label. `Kestrel` goes out as
"AI-assisted content pipelines": the search is as good and the codename stays
here. Without it the honest choice would often be to send nothing, and a privacy
control that costs the whole feature gets switched off.

**The generated list arrives switched off**, and re-running the draft after the
board changes keeps every decision already made. A generated file that arrives
ticked is a file nobody reads, and this one exists to be read. A ticked item
that later leaves the board keeps its tick, because deleting a task in Jot is
not a decision about what may be searched for.

## 2026-08-23 — Gemini for the world, Claude for your notes

**Decided.** The world section is fetched with Gemini. Sections two and three —
your week, and the things to confirm — are assembled by Claude and never leave
for another vendor.

**Why Gemini at all.** Reading a lot of source text is the cheap, high-volume
half of this, and the AI Studio free tier covers a brief a day many times over.
Judgement and prose are the expensive half and stay where the rest of the
reasoning is.

**Why the line is where it is, and why it is not about cost.** Sections two and
three come out of Nib notes and the Tend store, and the Tend store holds
assessments of **named colleagues**. Sending that to an additional vendor is a
decision about other people's privacy, made on their behalf, without them. The
world section is public news and carries none of that.

The reason this is written down rather than left as an obvious constraint: it
will look like a cost optimisation to a future session counting quota, and it is
not one. Do not move it.

**A Gemini subscription is not API access.** They are separate products; the
subscription grants nothing here. `GEMINI_API_KEY` is a free AI Studio key.

**Two calls, not one, and that is the API's choice.** Gemini rejects a
`responseSchema` alongside the `google_search` tool — "controlled generation is
not supported with google_search tool". So the fetch searches freely for prose,
then shapes that prose into JSON in a second call with no tools. The shaping
call is told to add nothing, because the obvious failure of a
turn-this-into-JSON step is a model that helpfully invents the source URL a
story was missing.

**Grounding metadata is kept, but not trusted as the durable link.** The URLs it
returns are `vertexaisearch.cloud.google.com` redirects that expire. Both those
and whatever the model wrote inline are stored.

## 2026-08-23 — A brief has a bottom, and the caps are code

**Decided.** Five items that need you, seven worth knowing, six moments, five
things to confirm. Over the cap, the extras are dropped **and the drop is shown**.

**Why not a guideline.** Every reading surface that lost its bottom lost it the
same way: not by deciding to become infinite, but by letting one more item in, a
hundred times. A limit in a document is a limit that loses that argument. A
limit in `clamp()` with a test on it does not.

**Why the overflow is reported rather than trimmed silently.** A brief that
quietly truncates looks like a short day, and the generator never gets
corrected. The overflow is the only signal that says the filter is wrong, and it
belongs on screen.

**`confirm` is the tightest cap and the most valuable section.** A queue of
thirty mediocre suggestions is worse than no queue: people learn to clear it
without reading, and then the two that mattered go with the rest.

**What is deliberately absent:** no unread count, no badge, no infinite scroll,
no refresh button. A button that fetches is the first step towards a feed.

## 2026-08-23 — The app renders, something else writes

**Decided.** Brief has no scrapers, no scheduler and no network code in the app.
A generator writes `brief.json` into the data directory; the main process
watches the directory and tells the window.

**Considered and rejected: fetching in the app.** It would mean a scheduler, a
retry policy, credential storage, and source-specific parsers that rot. All of
that lives better in a session that runs once a morning, and swapping a source
then costs nothing here.

**The directory is watched, not the file.** `brief.json` is replaced by a
rename, and a watch on the file itself stops firing after the first write — the
watcher is still holding the old inode. Debounced, because a rename produces two
events on Windows.

**Answers do not edit the brief.** Accepting or rejecting appends to
`confirmed.jsonl`. The brief is the record of what was *proposed*, and editing an
answered item out of it would destroy the only evidence of what the generator
suggested. Rejections are recorded for the same reason: a generator whose
suggestions are always turned down has a bad filter, and the acceptances alone
never show that.

## 2026-08-23 — Plain DOM, no build step, keel for the shared parts

**Decided.** Same stack as Tend: plain ESM with JSDoc types, `checkJs`, and
electron-builder packing `src/**` directly. `keel/window` for the title bar,
`keel/icon` for the icon.

**Why not React, like Jot and Nib.** Brief is a page of prose with three buttons
on it. One render function and one delegated click handler is the whole
renderer; a component tree and a bundler would be more machinery than product.

**keel is a real `dependency`, not a devDependency.** Jot bundles, so its copy is
inlined at build time. Brief ships its source unbuilt, so the import survives
into the asar and electron-builder has to pack it. A preload that fails to
resolve a bare specifier fails *silently* — the window buttons simply stop doing
anything — so `test:app -- --packaged` clicks maximise and asserts the window
resized.

**The renderer's type for the bridge is derived from keel's declaration**, not
written out again. Restating a shape you do not own is how a compiler starts
lying to you; keel generates its own declarations for exactly that reason.
