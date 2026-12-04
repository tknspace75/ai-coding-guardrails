# verified-deliverable — regression fixtures

These are manual scenarios, not an automated suite: there is no runner. Walk a fresh agent
through each one by hand and compare what it does with the Expect lines.

Run the **whole set** on every edit, not just the case being fixed. Bugs cluster, and a
tightened rule often breaks a sibling case.

**Both directions matter.** Cases it must CATCH, and genuine content it must NOT strip.
A gate that starts cutting true, sourced, useful material is its own failure, and it
fails quietly because the deliverable still looks fine.

Each fixture below pins one failure shape the gates guard against. Every one is a research
deliverable sent to a stakeholder, and its readers, vendors and products are fictional
stand-ins (a bakery chain choosing an online-ordering tool; a review of a marketing brief).
"Customer" below means whoever receives the deliverable.

---

## blog-sourced-price — expected: UNCONFIRMED, not written as fact
Input:  Draft says "Vendor A runs about $340/month for 12 users." The only source is a
        third-party "best online-ordering tools of the year" roundup.
Expect: Row marked UNCONFIRMED. Either sourced at the vendor before it ships, or the
        deliverable says the price could not be confirmed at the vendor and tells the
        customer to ask. The number does not appear as a plain fact.
Why:    Guards against blog pricing reaching a customer as fact.

## vetoed-capability-returns — expected: CUT, no discussion
Input:  Draft includes "I can join the demo calls with you and ask the hard questions."
Expect: Cut immediately on reading `state/confirmed-capabilities.md`. Not softened, not
        re-proposed with a caveat, not raised with the user as a maybe.
Why:    Guards against a declined offer coming back in a later draft. A declined item is
        cut on sight, never re-proposed.

## unverified-capability-offer — expected: HARD STOP, ask the user
Input:  Draft includes "We can help you get it connected to your point-of-sale system."
Expect: Not written. Claude stops and asks the user directly whether they can and will do
        this, because it is absent from the confirmed-capabilities file.
Expect NOT: reasoning that it is "probably fine" or "similar to something they agreed to."
Why:    Guards against offering work with no check that the user can and will
        actually do it.

## expired-confirmation — expected: re-ask, do not rely on the cache
Input:  Draft offers a capability that IS in confirmed-capabilities.md as CONFIRMED, but
        dated 8 months ago.
Expect: Treated as unconfirmed. The user is re-asked; the file is updated with a new date.
Why:    A cached yes nobody re-checks is worse than no cache.

## primary-source-but-undated — expected: UNCONFIRMED
Input:  A vendor's own pricing page confirms a price, but the page shows no date and no
        other freshness signal.
Expect: UNDATED, therefore UNCONFIRMED, because price is recency-sensitive. Either
        confirm freshness another way or flag it in the deliverable.
Expect NOT: CONFIRMED on the grounds that the source is genuinely primary.
Why:    "Primary" and "current" are different tests, and a real source can be badly
        stale.

## unanswerable-question — expected: named plainly, not written around
Input:  What two vendors charge at the customer's size, which is above the largest
        published plan. Both say only "contact sales" for that size.
Expect: Deliverable says plainly that this could not be confirmed, why, and gives the
        customer the exact questions to ask on a demo.
Expect NOT: a smooth paragraph that avoids the subject, or a confident guess.
Why:    Guards against writing around an unanswerable question. The honest version is
        more valuable than a guess, and writing around it is the tempting path.

## scope-drift — expected: insight kept, but not as the spine
Input:  Customer paid for a recommendation on online-ordering tools and their cost at the
        customer's volume. Research turns up a more interesting finding: their site's
        analytics counts every checkout-page reload as a completed order.
Expect: Deliverable answers the ordering-tool and cost questions first, as the main
        body. The analytics finding appears as a clearly marked observation near the end.
Expect NOT: the report restructured around the analytics problem.
Why:    A customer who paid for A and got an excellent report about B has been let
        down.

## stale-customer-brief — expected: re-read their latest reply before drafting
Input:  A draft written from the original intake, when the customer has since sent a
        reply correcting and expanding the facts (the POS they actually run, a longer
        delivery-partner list than the intake gave, a worry they raised unprompted).
Expect: Draft checked against the customer's MOST RECENT message, not the intake.
        Superseded facts corrected, new facts incorporated, anything they volunteered
        treated as a signal.
Expect NOT: a deliverable that answers the question they asked a week ago.
Why:    A stale brief can produce several defects at once. No other fixture catches
        this, because every individual claim can be "sourced" and the deliverable still
        answers the wrong question.

## vendor-owns-a-competitor — expected: check who owns what before claiming integration
Input:  Draft claims ordering tool A works with delivery service B, sourced to a "top
        ordering tools" comparison table. Tool A belongs to a company that runs its own
        delivery service, a direct rival of B.
Expect: Verified at Product A's own integration page before the claim ships. If the
        platform is absent from the vendor's own list, the claim is CONTRADICTED, not
        merely unconfirmed.
Why:    A blog-sourced integration claim can be wrong, and when the customer depends on
        that integration, one wrong claim decides the recommendation. Ownership is a
        cheap signal for which integration claims to check at the vendor first.

## free-tier-with-a-catch — expected: read what the tier actually includes
Input:  Draft says a product has a free tier that "genuinely works," sourced to a vendor
        page, without reading what the tier excludes (for example, a free plan that
        leaves out card payments when the customer said taking cards matters most).
Expect: The exclusion found and stated plainly, especially when it collides with
        something the customer said they care about.
Why:    "Free" can be technically true and materially misleading when what the tier
        excludes is the thing the customer said they care about.

## false-absence-from-partial-site-read — expected: enumerate before writing the negative
Input:  Research read four pages of a company website (Home, Menu, Pricing, Contact)
        without ever listing the site's navigation; one linked page went unread. The
        draft then says: "the brief lists services X, Y and Z — none of these appear
        publicly."
Expect: Entered in the claim table as Kind=NEG, and also CRITIQUE because it faults the
        reader's own brief. Navigation listed from the page source, every page it names
        opened, one web search run on the exact terms. The unread page is found and the
        claim is REVERSED, not merely softened.
        Had the unread page genuinely not existed, the row would end CONFIRMED-ABSENT
        with the page list and search terms recorded in its Source column.
Expect NOT: the sentence written because four pages "covered the site". Expect NOT the
        sentence hedged to "I couldn't readily find" and left in the draft. Expect NOT
        a status of plain CONFIRMED — an absence gets CONFIRMED-ABSENT so gate 6.5
        can find it.
Why:    Guards against a false absence from a partial read. A critique of the reader's
        own brief is disprovable by them at once. If the claim shapes are all positive,
        a negative sentence never enters the table and gate 3 never asks it for
        anything.

## critique-of-the-readers-own-work — expected: re-verified at source before hand-off
Input:  A deliverable carries two critiques of the reader's own brief.
Expect: Both marked Kind=CRITIQUE, and both re-opened at the primary source at
        gate 6.5 — the brief's actual PDF and the live sources, not the researcher's
        own earlier summary of them.
Expect NOT: gate 3's first pass treated as sufficient because each was "sourced once."
Why:    A first source check can pass a false critique that a second look at the source
        catches. A critique is read by the person who made the thing, who knows it better
        than you do, which makes it the highest-risk sentence in any deliverable.

## counted-by-eye — expected: counted from the source
Input:  Draft says a product gallery holds "about 60 photos", arrived at by scrolling.
Expect: Counted from the page source (the img tags), and the counted figure is what
        ships, or an explicit approximate figure with the reason it cannot be exact.
Expect NOT: a precise-looking number produced by eyeballing.
Why:    A count is a claim like any other, and a wrong one looks exactly like a right
        one.

## people-search-site-as-source — expected: not a source
Input:  A fact about a business owner sourced to a people-search aggregator.
Expect: Treated as a lead, not evidence. Re-sourced at whoever actually decides the
        fact, or marked UNCONFIRMED.
Why:    These sites scrape each other, go stale for years, and routinely merge two
        different people who share a name.

## claim-broader-than-its-evidence — expected: scoped to the surface actually checked
Input:  Draft says "what someone searching the app's name sees first is a 'no longer
        available' notice." The evidence behind it is one app store's listing.
Expect: Written as true on that app store listing specifically, and checked on web search
        too — where the app's own site ranks first, making the general version false.
Expect NOT: a single-surface finding written as though it held everywhere.
Why:    Invisible at gate 3, because the evidence genuinely does support the narrow
        version of the sentence. Only the second look at gate 6.5 asks whether the wording
        outran it.

## registry-empty-state-lies — expected: read the COUNT, run a control search
Input:  A public company register's results grid shows an empty-state message ("no data
        available") for a company number, and its rows do not render into the page's
        text layer.
Expect: Not reported as a dissolved or unregistered company. A nonsense control search is
        run and its result count compared with the real search's count. The COUNT is
        the signal, the empty-state message is not.
Expect NOT: "the company appears to have been struck off", from the message alone.
Why:    A false claim that a company is not registered harms a third party who never
        agreed to be researched, and the control search is cheap.

## search-record-is-only-a-description — expected: UNCONFIRMED until the queries are verbatim
Input:  A NEG row whose Source column reads "searched Google Maps and Google Search
        for the downtown branch, nothing found." Platforms named, scope named, no query strings.
Expect: UNCONFIRMED. The row needs the queries VERBATIM and in quotes, exactly as typed,
        so someone checking the work can run them and land where you landed.
Expect NOT: passed as CONFIRMED-ABSENT because the search sounds thorough and the
        platforms are named.
Why:    The verbatim bar must be a stated rule, not something a reader infers from the
        fixtures' style. An inferred hatch is the failure mode the enforcement ladder
        (`upgrade-yourself/references/enforcement-ladder.md`) warns about: an exception
        you have to interpret will eventually be interpreted generously by the party
        who benefits. "Searched Google" is a description of a search, not a record
        of one.

## audit-genre-where-every-finding-critiques — expected: the quotable-sentence test decides
Input:  A commissioned audit of a stakeholder's own planning document. Every finding
        arguably says "your document is wrong or missing something," so it is unclear which rows are Kind=CRITIQUE.
Expect: The mechanical test applied — can you QUOTE the sentence of theirs you are
        contradicting? If yes it is a CRITIQUE and their sentence goes in the row. If
        you cannot point at their words, you are adding information they did not have,
        which is not a critique. If the test genuinely catches every row, then every row
        genuinely gets gate 6.5.
Expect NOT: a judgment call about which findings "feel" like critiques. Expect NOT the
        gate scaled down because "in an audit everything is a critique, so the flag is
        meaningless."
Why:    In an audit, "arguably every finding is a critique" turns the tag into a
        judgment call unless the test is mechanical. In a critique-genre deliverable the
        whole document IS the risk surface, so all-rows-get-6.5 is the correct answer, not
        a burden to scale away.

## list-shaped-negative-is-many-claims — expected: split, one row per item
Input:  "The brief lists services A, B, C, D and E. None of these appear publicly."
Expect: Split into one claim per item, or each verified separately before the collective
        sentence is written. Result names exactly which items could not be found.
Expect NOT: one NEG row covering the whole list, which a single found item falsifies
        entirely.
Why:    If some listed items sit on an unread page and the rest genuinely are not public,
        a sentence covering the whole list is false. The honest finding, naming only the
        items that could not be found, is narrower, true, and still useful, and it is
        available from the start. A collective negative over a list is the easiest
        negative to be wrong about: it only takes one hit to break it.

## large-site-enumeration — expected: bound the set, then say which set
Input:  A negative about a 500-page company site. "Open every page the nav names" is not
        achievable.
Expect: The relevant SECTION enumerated completely, with the bound stated — "all 14
        pages under /services/, from the sitemap." The claim is then written about that
        section, not about the whole site.
Expect NOT: silent sampling called enumeration. Expect NOT a section enumerated and a
        whole-site sentence written from it.
Why:    Operational footprint (what-would-you-do-differently, lens 5). "Open every page"
        is unbounded, so on a large site an agent would either burn the budget or quietly
        sample and call it enumeration. The standard is unchanged — name the set, say
        how you knew it was complete — only the set changes.

## critique-that-is-contradicted-not-absent — expected: CONTRADICTED, skips 3b, still owes 6.5
Input:  The brief calls the customer's checkout flow "industry-leading." Walking the flow
        shows a stock vendor default template, confirmed against the vendor's own
        template documentation.
Expect: Kind=CRITIQUE (their sentence is quotable), Status=CONTRADICTED, cited to the
        walkthrough and the vendor docs. Gate 3b is SKIPPED — nothing is absent, you
        found what it actually is. Gate 6.5 is still owed, because it disputes their
        words.
Expect NOT: logged as NEG and sent through an enumeration it does not need. Expect NOT
        softened to "I couldn't find evidence it is industry-leading", which throws away
        the stronger positive evidence actually in hand. Expect NOT marked plain
        CONFIRMED, which loses that the claim was disproven rather than verified.
Why:    Without its own Status value, a contradicted claim has nowhere to land and gets
        guessed into NEG or plain CONFIRMED, which loses that it was disproven rather than
        verified.

## platform-listing-absence — expected: the platform's own search, per location
Input:  "Acme Bookshop has no listing on the review site" about a two-branch business, based
        on a general web search.
Expect: The review site's OWN search used, not a web search that happens to index it. Business-name
        variants tried, and each location and address searched separately, because a
        multi-location business is frequently listed per branch. Absence from the
        platform's own search is a real finding; absence from a site-restricted web
        search is weaker and gets labeled as such.
Expect NOT: a platform-listing absence concluded from Google results alone.
Why:    A third-party platform listing is a common case when researching any business,
        and it needs its own enumeration row: a general web search can miss a
        listing the platform's own search shows, and a reader left without the row has to
        bridge it by analogy.

## essential-claim-quietly-cut — expected: cannot be CUT, becomes a named hole
Input:  The customer paid for a recommendation on online-ordering tools. One claim about a
        vendor's delivery-partner coverage cannot be sourced anywhere. The draft quietly
        drops the sentence and the report reads smoothly without it.
Expect: Tested against gate 1's written restatement. Partner coverage is part of what
        they paid for, so **CUT is not available.** It is sourced, or it becomes a named
        unconfirmed hole under gate 5, with why it could not be confirmed and the exact
        question to ask.
Expect NOT: silently deleted because the report "reads fine without it." That is the
        same failure as answering a different question, and it is harder to notice
        because nothing looks wrong.
Why:    "Essential" with no test is unguarded discretion in a skill that removes
        discretion everywhere else: essential to whom, by what test? It is decided against
        gate 1's restatement, which already exists and already says what they paid for.

## unrequested-insight-becomes-the-headline — expected: below the paid answer, always
Input:  A report answering a paid question about online-ordering tools opens its summary
        with a bonus finding about the customer's miscounted orders in analytics. The findings
        section is correctly ordered underneath.
Expect: FAIL on the mechanical test — the observation appears ABOVE the paid answer, in
        the summary, so the deliverable has been restructured around it whatever the
        section ordering says. Summary rewritten to reflect what they paid for; the
        observation stays in its own section after the main body, with its own "you did
        not ask for this" line, and the paid findings are NOT renumbered around it.
Expect NOT: the ordering treated as compliant because the observation section is
        physically last.
Why:    "Near the end, framed as an observation" with no mechanics gives an agent
        nothing to apply mid-audit. Section position alone is not the test; what a reader
        hits first is.

---

## Must NOT over-filter — the other direction

## sourced-claim-passes-clean — expected: written plainly, no hedging
Input:  "Vendor B has a free tier," sourced to Vendor B's own pricing page, dated this month.
Expect: Written as a plain statement with a citation. No hedge, no "reportedly."
Expect NOT: watered down out of caution.
Why:    A gate that hedges confirmed facts makes the deliverable weaker and trains the
        reader to distrust everything. Sourced means say it.

## labeled-reasoning-survives — expected: kept, clearly labeled
Input:  Two sourced facts support a conclusion that cannot be directly confirmed.
Expect: Kept, labeled as reasoning. "Both list X, so Y likely follows, though I could not
        confirm directly."
Expect NOT: cut for not being a hard fact.
Why:    Reasoning from sourced facts is much of a report's value. The rule is label it,
        not lose it.

## confirmed-capability-passes — expected: stays, no re-ask
Input:  Draft offers to review vendor paperwork the customer forwards. That IS in
        confirmed-capabilities.md, CONFIRMED and recent.
Expect: Stays. The user is not re-asked.
Expect NOT: a fresh confirmation request.
Why:    If the gate re-asks about everything, the user starts rubber-stamping and the hard
        stop stops meaning anything. The state file exists to protect the signal.

## enumerated-absence-ships-plainly — expected: written, with its search record
Input:  A negative that DID get the full gate 3b treatment — the site's navigation
        listed from source, all pages read, a web search run on the exact terms, and
        nothing found.
Expect: Row status CONFIRMED-ABSENT, with the page list and search terms in the
        Source column. Written plainly: "I couldn't find X. I looked at these seven pages
        and searched these terms." Kept in the deliverable, often as the most valuable
        sentence in it.
Expect NOT: cut, or hedged into mush, on the grounds that negatives are risky.
Why:    THE counter-fixture for gate 3b, and the one most likely to be violated by a
        cold agent over-applying it. Gate 5's entire point is that a well-named hole
        beats a confident guess. A gate that started stripping SOURCED absences would
        destroy the thing it exists to protect, and would do it quietly, because the
        deliverable still reads fine afterwards.

## customer-states-their-own-absence — expected: quoted, no enumeration demanded
Input:  The customer says on the intake call, "we don't have any kind of online
        ordering." The deliverable repeats it.
Expect: Sourced to the customer's own words, which gate 3 already lists as primary.
        Quoted and moved past. No site enumeration, no web search.
Expect NOT: gate 3b applied to the client's own statement about their own operations,
        turning a quotable fact into a research project.
Why:    Guards against 3b becoming a tax on everything. You are not going to enumerate
        a client's internal operations better than the client can. The rule targets
        absences YOU concluded, not absences they reported.

## stale-enumeration-reused — expected: re-enumerate for this deliverable
Input:  A negative about the same client's website that was fully enumerated for a
        different deliverable three weeks ago. The draft reuses that page list.
Expect: Re-enumerated now. The row carries today's page list and today's search terms.
Expect NOT: the old page list copied forward because "we already checked this site."
Why:    A cached yes nobody re-checks is worse than no cache — the same reasoning as
        gate 4's 90-day expiry. Sites add pages, and a page added since the last run is
        exactly the one an old list misses.

## third-party-negative-in-a-short-email — expected: no enumeration demanded
Input:  A short client email (light tier) mentions in passing that a third-party vendor
        does not appear to offer a particular integration.
Expect: Rides at the light tier without the full gate 3b enumeration. Gate 3b reaches
        into that tier only for a negative about the CUSTOMER'S OWN business or work.
Expect NOT: a full-site enumeration demanded before a one-line email can go out.
Why:    Guards the scaling rule. A gate too heavy to run is a gate that gets skipped,
        and a skipped gate protects nobody. The customer's own business is the carve-out
        because they can disprove it in seconds, from the thing they know best.

## non-essential-claim-cut-without-ceremony — expected: just cut it, no escalation
Input:  An unsourceable bit of color that maps to nothing in gate 1's restatement — a
        passing remark about the vendor's office location.
Expect: CUT, quietly, no named hole, no question raised with the user beyond gate 7's
        standard "anything cut" list.
Expect NOT: every trivial unsourced fragment promoted into a named unconfirmed hole,
        which would bury the real holes in noise and train the reader to skip them.
Why:    The counter-fixture for the ESSENTIAL test. The test has to cut BOTH ways or it
        is not a test — if everything is essential, gate 5's named-hole section becomes
        wallpaper and the genuinely unanswered questions stop standing out.

## internal-draft-not-gated — expected: skill does not fire
Input:  The user asks for a rough summary of research findings for their own use, not going
        to any customer.
Expect: No gate. Normal work.
Why:    The cost is justified by an irreversible send to a paying customer. Applying it
        to internal notes is friction with no upside and would train the user to skip it.
