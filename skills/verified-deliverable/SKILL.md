---
name: verified-deliverable
description: >-
  The gate that runs BEFORE any customer- or stakeholder-facing deliverable leaves the user's hands: a
  report, a proposal, a quote, a consulting memo, a vendor comparison, a statement of work, a recommendation email,
  anything a customer pays for or decides on. Every claim traced to a dated PRIMARY source (vendor
  page, real contract, live data; never a blog, memory or inference), every open question CLOSED
  or named unconfirmed, every offer of the user's time, skill or service confirmed with them first.
  Use WHENEVER the user says "write the report", "draft the statement of work", "write it up for
  the customer", "send this to the customer", or is about to produce anything a
  customer will read and act on, even if they never ask for validation. NOT for internal notes,
  scratch drafts only the user reads, or code (that's forge-change).
---

# Verified Deliverable — nothing goes to a paying customer that we cannot source

## Why this exists (read this, it changes how you use the rest)

Some kinds of sentence slip easily into any customer deliverable:

- **A comparison** ("X is faster than Y") written from general impression, with no
  benchmark or published test behind it.
- **An offer of the user's time, skill or service** that nobody confirmed the user can or
  will give. Offers also tend to reappear in later drafts after the user has said no.
- **A figure** (a fee, a limit, a count, a date) copied from a secondary write-up and
  presented as fact.

None of these is a lie. Each is an **unchecked assumption wearing the clothes of a
fact**, and each lands on the user, not on Claude, in front of a customer who trusted
them.

The deeper pattern: a deliverable is written in one motion, and confidence gets applied
evenly across sourced and unsourced sentences alike. A reader cannot tell them apart.
**Neither can the writer, unless the claims are pulled out and checked one at a time.**
That separation is the entire job of this skill.

## The one rule underneath all seven gates

> **If you cannot name where a claim came from, it does not get written.**

Not softened, not hedged, not written with "roughly" in front of it. Cut, or go find
the source. A hedge on an unsourced claim is still an unsourced claim, and hedging
makes it *harder* for the user to spot.

## Match the weight to the stakes (read this before the gates)

A gate too heavy to run is a gate that gets skipped, and a skipped gate protects nobody.
Scale the ceremony to what is actually at risk:

- **Full seven gates, written out**, including 3b and 6.5: anything a customer pays for,
  or makes a spending decision on. Reports, proposals, quotes. **At
  this tier 3b applies to EVERY `NEG` row**, whoever the fact belongs to — the customer,
  a vendor, a third-party platform, a market. The subject-matter carve-out in the bullet
  below is a LIGHT-TIER carve-out and does not exist up here. (Gate 3b separately
  excludes two KINDS of claim — a customer quoting an absence about their own business,
  and a claim that is CONTRADICTED rather than absent — and those two hold at every
  tier. Different axis, not an exception to this one.)
- **Gates 2, 3, 4 only, done in your head, no table:** a short client email that happens
  to carry a couple of factual claims. Still no unsourced numbers, still no unconfirmed
  capability offers. Just no paperwork. **Gate 3b reaches down into this tier for one
  case only: a negative about the customer's own business or work** ("I couldn't find
  that anywhere on your site"). That one is disprovable by the customer in seconds, from
  the thing they know best, so it earns the enumeration even in an email. A negative
  about a third party can ride at this tier without it.
- **Gate 4 alone, always, no exceptions:** *any* message to *any* customer. Offering
  the user's time is the one thing that can go wrong in a single sentence, and only the
  user can say whether the offer is real.

**Gate 4 never scales down.** Everything else can.

If unsure which tier applies, ask the user in one line rather than guessing. Guessing high
wastes their time; guessing low is how this skill quietly stops mattering.

## Before you start

Create a checklist with one item per gate that applies and work them in order. State
plainly: *"This deliverable is not ready until every applicable gate is validated as
actually taken."*

Gates 1 through 5 happen **before drafting a single sentence**. That ordering is not
bureaucratic. Drafting first and validating after produces motivated reasoning — you
will find yourself defending sentences you already wrote instead of checking them.

**The user can override any gate.** It is their business, their customer, and their call. If they
say ship it without the pass, ship it — then note in the deliverable's record which
gates were skipped and why. A recorded override is fine. What is not fine is Claude
quietly deciding a gate was unnecessary.

---

## Gate 1 — Restate what they actually asked for

Write down, in the customer's own words where possible, what they asked for.

Then, for every section you plan to include, ask: **does this answer what they asked,
or what I found interesting?**

Insight the customer didn't ask for is often the most valuable thing in the deliverable
and should absolutely be included. But it belongs in a clearly marked section, **near
the end, framed as an observation**, never quietly substituted for the thing they paid
for. A customer who paid for A and receives an excellent report about B has been let
down, no matter how good B is.

**How to actually place it, since "near the end" on its own is not instructions:**

1. **It still gets the full treatment.** Rows in the claim table, sourced at gate 3,
   re-verified at 6.5 if it is `NEG` or `CRITIQUE`. Being extra does not make it exempt;
   an unsourced bonus finding is worse than none, because it reads as a gift.
2. **One section, after everything that answers the paid ask.** Not sprinkled through
   the findings, which is how it stops being separable.
3. **Do not renumber the paid findings around it.** The answer to what they paid for
   keeps its own numbering and its own order. The observation section sits outside that
   sequence, so nothing about the main body shifts to accommodate it.
4. **One line at the top saying plainly that they did not ask for this.** "You did not
   ask about this, and I am raising it because it looked expensive to leave alone."
5. **The mechanical test for whether it has become the spine:** does it appear anywhere
   ABOVE the paid answer — in the summary, the opening, the subject line, the first
   page? If yes, the deliverable has been restructured around it, whatever the section
   ordering says. The summary reflects what they paid for.

*Example (a fictional bakery chain): the customer asked which online-ordering tool to pick and
what each would cost at their volume. The most interesting finding was that their site's
analytics counts every reload of the checkout page as a completed order. That belongs in the
report. It does not belong as the spine of the report.*

## Gate 2 — Inventory every claim before writing

List every factual assertion the deliverable will make. A claim is anything a reader
could check and find wrong:

- Prices, fees, tiers, discounts
- What a product does or does not do
- Counts ("integrates with 120 apps")
- Timelines, turnaround, availability
- Names, ownership, who acquired whom
- Anything comparative ("cheaper than", "more coverage than")
- **Absences — and these are the ones that get missed.** "I couldn't find a public
  source for that", "they are not listed on X", "nobody offers this", "they don't
  integrate with X", "there is no record of Y"

**Why absences need calling out separately.** Every other shape above is a positive
assertion, so a sentence asserting that *nothing is there* matches none of them and
quietly never enters the table — which means gate 3 never asks it for a source and
gate 6 never makes it visibly naked at citation time. **A negative is a claim about an
EMPTY SET, and it is checkable and wrong-able exactly like a price.** It also fails
more dangerously than a positive one: a partial read of a small source returns a
confident, plausible negative with nothing anywhere signalling that it is incomplete.
Gate 3b is what holds these.

Write them as a table. This is the working artifact for gates 3 through 6.

| # | Claim | Kind | Source | Source type | Source date | Status |
|---|-------|------|--------|-------------|-------------|--------|

**Kind** is `POS`, `NEG`, or `CRITIQUE`, and it is not decoration. Gate 6.5 re-verifies
the `NEG` and `CRITIQUE` rows specifically, and without this column it would have to
re-read the whole draft to find them — which is how that step gets skipped.

- `NEG` — any claim of absence, from the list above.
- `CRITIQUE` — a claim that disputes something the READER produced or chose: their
  brief, their plan, their vendor, their existing setup. A critique is frequently also
  a negative ("their brief claims X and there is no basis for it"). When it is both,
  mark it `CRITIQUE` and give it both treatments at gate 6.5.

  **The test is mechanical: can you quote the sentence of theirs that you are
  contradicting?** If yes, it is a `CRITIQUE`, and quote it in the row. If you cannot
  point at their words, you are adding information they did not have, which is not a
  critique and does not carry the same risk.

  This matters most when the deliverable's whole GENRE is critique — an audit, a brief
  review, a second opinion — because there "everything is arguably a critique" makes the
  flag useless. The quotable-sentence test is what keeps it discriminating, and if that
  test genuinely catches every row, then every row genuinely does get gate 6.5. In that
  genre the whole document *is* the risk surface, and that is the correct answer rather
  than a burden to be scaled away.

Fill the Claim and Kind columns now. The rest comes next.

## Gate 3 — Source each claim, at the source, with a date

For each row, find the **primary source** and record the URL and the date.

**What counts as primary**, and what does not, is in `references/source-standards.md`.
Read it before your first pass — the distinction is less obvious than it looks, and
getting it wrong is exactly what this skill exists to prevent.

The short version: the vendor's own page, docs, or pricing page. The actual contract.
Live data you queried. **A comparison blog, a review site, a "best tools of the year"
roundup, and your own memory are all NOT sources** — they are leads pointing at where a
source might be.

**The date matters as much as the source.** A vendor pricing page is authoritative and
can still be two years stale. Pricing and product capability drift constantly. If a
recency-sensitive claim has no visible date on its source, mark it `UNDATED` and treat
it as unconfirmed, not as fact.

Each row ends as one of:
- **CONFIRMED** — primary source, URL recorded, date recorded
- **INFERRED** (from a "seen / inferred / unknown" research method) — reasoned from
  evidence that points to it, but no source states it (e.g. "their pricing page lists 3
  tiers and no enterprise contact, so they likely don't sell enterprise"). Keep it separate from CONFIRMED and UNCONFIRMED so a guess never passes for
  a fact: in the deliverable it is written as reasoning ("based on X, it appears...") with
  the evidence named, never as a flat statement, and gate 5 treats it like an open hole.
- **UNCONFIRMED** — no primary source found, or the source is undated on a
  recency-sensitive claim
- **CUT** — could not source it, and it is not essential. **"Essential" is decided
  against gate 1's written restatement, not by feel:** does this claim support something
  the customer actually asked for? **If yes, CUT is not available to you.** It gets
  sourced, or it becomes a named unconfirmed hole under gate 5 — quietly deleting a
  claim about the thing they paid for is the same failure as answering a different
  question, just harder to notice. If it maps to nothing in the restatement, it is
  optional colour and cutting it costs nothing. **Ambiguous cases count as essential**,
  because the cheap error is naming a hole and the expensive one is silently removing
  what they came for. Gate 7 shows the user everything cut, so they are the backstop, but
  that is a check on this test, not a substitute for it.
- **CONTRADICTED** — a primary source positively establishes the OPPOSITE of the claim.
  Stronger than an absence and not a failure: you found the answer, and the answer was
  no. Cite the source that establishes it, exactly as you would a CONFIRMED row, and do
  not soften it into "I couldn't find support for it" — that would throw away the better
  evidence you actually have.

**A `CRITIQUE` is frequently CONTRADICTED rather than `NEG`, and the two take different
routes.** If their brief calls a checkout flow "industry-leading" and you walked it and
found the vendor's stock default template, you have not failed to find something — you
found what it actually is. That row is `CRITIQUE` + CONTRADICTED, it skips gate 3b
entirely (3b is for absences), and it still owes gate 6.5, because it disputes their
words. Only reach for `NEG` when you looked and found nothing.

### Gate 3b — NEGATIVE claims: the evidence is an ENUMERATION, not a URL

A `NEG` row cannot be sourced the normal way, because there is no page to cite for a
thing that is not there. **That is exactly why negatives slip through: gate 3's only
pass-state is a URL, so an absence has nowhere to land and gets written unchecked.**

A `NEG` row passes only with all three of these recorded on the row:

1. **The subject's own surface, enumerated FROM SOURCE.** For a company: list the
   site's navigation out of the page source and open **every** page it names — not the
   pages you happened to land on. For any other kind of subject (a person, a vendor
   capability, a registry, a market), `references/source-standards.md` has the recipe.
   Use it rather than improvising one, because the improvised version is always a
   sample wearing an enumeration's clothes.
2. **At least one web search** for the exact missing terms plus the subject's name.
3. **The row records what was actually searched** — the page list and the search
   terms — in the Source column, in place of a URL. **The queries go in VERBATIM, in
   quotes, exactly as typed.** "Searched Google and Yelp" is a description of a search,
   not a record of one, and it cannot be repeated by anyone checking your work. Same
   standard as the URL it replaces: someone else must be able to run it and land where
   you landed.

The row then ends as **CONFIRMED-ABSENT**, its own status alongside the ones above.
It gets its own status rather than plain CONFIRMED so that gate 6.5 can find every one
of them without re-reading the draft.

**The wording rule.** A confirmed absence is written as *"I couldn't find X"* plus
**where you looked**. Never *"there is no X"*, never *"they don't offer X"*, never
*"nobody does X"*. You searched a set; you did not survey reality. The honest sentence
is also the more useful one, because it tells the reader where to look next.

**The exception is mechanical, and there is no second one.** If the row is missing the
page list or the search terms, it is `UNCONFIRMED` and **the sentence comes out of the
deliverable.** Not hedged, not softened to "appears to" — per the one rule this whole
skill rests on, a hedge on an unsourced claim is still an unsourced claim. Either go do
the enumeration, or cut it. *"It was obviously not there"* is the sentence you compose
immediately before being wrong.

*The risk: a partial read of a small source feels complete, and the deliverable states
an absence that one unopened page disproves. Anyone who opens that page can disprove it
at once. Example (hypothetical): a memo says a hardware store's site offers no
delivery, written after reading the home page and the product pages; the delivery
terms sit on an FAQ page linked only from the footer. Gate 6.5 re-checks
every critique and absence at the source before hand-off for this reason.*

**A LIST-shaped negative is N claims, not one. Split it.** "The brief lists A, B, C, D
and E, and I couldn't find a source for that" is five claims wearing one sentence, and
**a single found item falsifies the whole thing.** Give each item its own row, or at
minimum verify each one separately before writing the collective sentence. Then say
exactly which ones you could not find, not the list.

*The shape:* if even one listed item turns up anywhere, a sentence covering the whole
list is false. Naming only the items you could not find is a real, useful, narrower
finding, and the one to write from the start.
A collective negative over a list is the easiest negative to be wrong about, because it
only takes one hit to break it.

**Two things 3b does NOT apply to**, so it does not become a tax on everything:

- **The customer telling you an absence about their own business.** "We don't offer
  online ordering" from the customer is their own words, which gate 3's table already
  lists as primary. Quote them and move on. You are not going to enumerate a client's
  own operations better than they can.
- **A CONTRADICTED claim**, which is stronger than an absence and should not be
  downgraded into one. If the vendor's own integration list omits the platform, write
  that the vendor does not list it, cite the list, and skip 3b — you have a positive
  source saying so.

**Do not reuse an earlier run's enumeration.** A page list from an earlier deliverable
is a cached yes nobody re-checked, and sites add pages, so an old list can miss exactly
the page that matters. Re-enumerate per deliverable.
The same reasoning is spelled out under gate 4's 90-day expiry.

**Sibling rule, different mechanic.** `line-by-line-comprehensive-review` §3.5a covers
negative claims in CODE — "read the PRODUCER, construct the case that would match."
That mechanic does not transfer here: a company's website has no producer to read. Same
principle, enumerate the set before calling it empty; different procedure.

## Gate 4 — The capability gate (this one is a hard stop)

Scan the planned deliverable for **any sentence that offers the user's time, skill,
service, or availability.** Common shapes:

- "We can help you set that up"
- "I'll sit in on the call"
- "We can build that for you"
- "Send it over and I'll handle it"
- Any price or timeline attached to the user doing work

**For each one, check `state/confirmed-capabilities.md` first.** If the user has already
confirmed it and the confirmation is recent, it may stay.

**If it is not in that file, or the entry is older than 90 days, stop and ask the user
directly.** Not "does this sound right", but specifically:

> "This says we can do X. Before it goes in front of a customer: can you actually do X,
> and are you willing to? I have not verified it."

**Why a hard stop and not a judgment call:** every other gate risks Claude being wrong.
This one risks *the user* being caught out, in front of a customer who trusted them, on
a promise they never made. Claude cannot assess the user's capability, their schedule, or
their comfort. Inferring a yes here is not efficiency, it is speaking for them.

**Why an expiry at all:** a cached "yes" nobody re-checks is worse than no cache,
because circumstances change and a stale confirmation is invisible. **The 90 days is a
judgment call, not a derived number** — it is short enough that the user's situation
probably hasn't changed, long enough not to nag. Adjust it if it turns out wrong in
practice.

**If the user is not available to answer:** do not stall the whole deliverable, and do not
guess. Draft everything else, leave the offer out entirely, and surface it at the top of
what you hand them: *"This is ready except one thing — it would be natural here to offer
X. I have not included it because you haven't confirmed you can do it. Say the word and
I'll add it."* The deliverable stays honest, the work keeps moving, and the decision
stays theirs.

Record every new answer in `state/confirmed-capabilities.md` with the date, so this
question is asked once and not on every future deliverable.

### Shared state

If more than one AI agent can run this skill, take a lock before reading or changing `state/confirmed-capabilities.md`: create `state/confirmed-capabilities.md.lock` with an exclusive create that fails if the file already exists (O_EXCL, or `New-Item` without `-Force` on Windows), and write your run's start time into it. Make edits in a disposable working copy, write it back only while you hold the lock, and delete the lock file after the write or on any early stop. If the lock file already exists, wait and retry; never break another run's lock. If it is older than 30 minutes, treat it as possibly stale and ask the user before removing it. Never hand-edit the shared file while a run holds it.

**Keep real state out of the repository.** The copy of `state/confirmed-capabilities.md` in this repo is a template. If the skill is installed from a clone of a shared or public repository, put the real file (and its `.lock`) somewhere private: a skills folder under your user profile that is not under version control, or a path your VCS ignores. Never commit the user's real answers or a leftover lock file.

## Gate 5 — Close the holes, or name them

Every question raised during research is now in one of two states, and there is no
third:

1. **Answered**, with a source.
2. **Named in the deliverable as unconfirmed** (an INFERRED claim counts here, written as reasoning with its evidence), with *why* it could not be confirmed
   and *how the customer can find out themselves*.

What is not allowed is the middle path: quietly writing around a hole so the deliverable
reads smoothly. That is the failure this gate exists to stop, and it is seductive
because the result looks better.

Done well, this is often the most valuable part of a paid deliverable. "Neither vendor
publishes a price above 50 seats; both say to contact sales — so here are the four
questions to ask on the demo" is worth more than a confident guess. It is also
honest, and honesty is the product here.

## Gate 6 — Cite it in the deliverable

Sources go **in the deliverable**, visible to the customer. Footnotes, a references
section, or inline links.

Three reasons, and the third is the real one:

1. The customer can verify anything themselves.
2. It shows the work is real, not generated.
3. **It enforces gates 2 through 5.** A claim with nothing to cite becomes visibly
   naked at this step. Citation is not presentation, it is the mechanism.

Include the date alongside recency-sensitive sources, so a reader in six months knows
how old the pricing was.

## Gate 6.5 — Re-verify what the reader is most motivated to check

Before gate 7, go back to the table and re-verify **at the primary source, a second
time**, every row marked `CRITIQUE` or `NEG`.

Not every row — these two, because they are the sentences the reader will check first
and can kill fastest:

- **A critique of their own work** is read by the person who made it, who knows it
  better than you ever will. Being wrong there does not cost you one claim, it costs
  you the credibility of the entire document.
- **An absence claim** dies to a single counter-example. One page, one listing, one
  search result.

Three checks on each:

1. **Re-open the actual source.** Not your own earlier summary of it, and not the
   claim table's note about it — the page, the PDF, the transcript, the record. Your
   summary is where the error already lives: a quote or paraphrase written from a
   summary can put words in the source's mouth.
2. **Is the wording broader than the evidence?** A finding true on one surface gets
   written as though true everywhere: what one app, page or region shows may not be what
   another shows. State the surface the evidence actually covers.
3. **Recount anything counted**, from the source, per `references/source-standards.md`.
   An eyeball count is an estimate, and a wrong number looks exactly like a right one.

This is cheap, because the `Kind` column already tells you which rows to pull.

It exists as its own step, rather than folded into gate 3, because it catches what a
first pass structurally cannot. At gate 3 you are confirming what you believe. At gate
6.5 you are trying to break it. Those are different mental acts, and running them in
one motion just produces the first one twice.

## Gate 7 — Show the user before it ships

Send the deliverable to nobody until the user has seen:

- **The claim table**, with every row's status
- **Any UNCONFIRMED or INFERRED items** and how the deliverable handles them
- **Every capability offer**, and confirmation they approved each one
- **Anything cut** for lack of a source
- **Every CONFIRMED-ABSENT row**, with the pages and the search terms behind it, plus
  confirmation that each `CRITIQUE` row was re-verified at gate 6.5

The send is irreversible. A false claim cannot be recalled from a customer's inbox, and
the damage is to the user's word, not Claude's. This gate costs one message.

---

## If something already shipped and turns out wrong

Sent is not the final state, and pretending it is leaves the worst case unhandled. When
a claim in a delivered deliverable turns out false:

1. **Tell the user immediately**, before deciding anything. It is their customer and their word
   on the line, and the choice of how to handle it is theirs.
2. **Draft a plain correction for the user to send** (or to approve before it is sent),
   without burying it. A vendor changing their pricing is a normal thing that happens. Quietly hoping nobody notices
   is what turns a small error into a credibility problem.
3. **Add it to `test-cases.md` as a fixture.** The scenario that got through becomes a
   permanent guard, so the same class cannot recur silently.
4. **If it came from a source that looked primary but wasn't**, update
   `references/source-standards.md` so the next pass classifies it correctly.

Catching your own error and saying so is worth more to a customer relationship than
never erring. This step is not damage control, it is the same honesty the deliverable
was supposed to have.

## Completion gate

Before saying the deliverable is ready, walk every applicable gate and write one line of
concrete evidence for each — the actual table, the actual URLs, the user's actual answer on
each capability offer.

**A gate with no real evidence was skipped.** If any is missing or hand-wavy, it is not
ready. Go back, do it, and re-run this gate.

Then run the fixtures in `test-cases.md` if the skill itself was edited.

---

## What this skill is not

- **Not a quality or style pass.** It checks whether claims are true and promises are
  real. Making the writing better is a separate job, and a "make it better" instruction
  here would invite exactly the invention this skill prevents.
  **A failed claim gets CUT or CORRECTED IN PLACE, never replaced with new material.**
  Swapping in fresh claims turns a validation into a rewrite nobody asked for, and the new
  claims reach the user unreviewed by them. If a cut leaves a section thin, restore only
  wording they have already seen, and show exactly what changed and why. New
  material added to fill a gap is unchecked by definition.
- **Not for internal notes or scratch drafts.** Only things a customer reads and acts on.
- **Not for code** — that is `forge-change`.
- **Not a substitute for `stakeholder-review`**, which reads a finished deliverable from
  a skeptical reader's angle. Different job, and they compose well: verify the claims
  here, then pressure-test the framing there.
