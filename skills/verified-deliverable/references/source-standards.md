# What counts as a source, and what only looks like one

## Contents
- The test
- Primary — use these
- Not sources — these are leads, not evidence
- The recency problem
- Evidence for an ABSENCE
- Count from the source, never by eye
- Two honest outs
- Recording it

Read this before your first sourcing pass in gate 3. The distinction below is less
obvious than it sounds, and getting it wrong is the exact failure this skill exists to
prevent.

## The test

**Would the customer, following your citation, land on the party who actually decides
this fact?**

A vendor decides its own pricing. A contract decides its own terms. A database decides
what is in it. A blogger decides nothing — they are reporting, possibly accurately,
possibly from another blog, possibly from a page that changed last quarter.

## Primary — use these

| Source | Good for |
|---|---|
| The vendor's own pricing page, docs, feature page, help center | Price, tiers, what the product does |
| The vendor's own press release or changelog | Launches, acquisitions, dates |
| The actual signed contract or order form | Terms, rates, obligations |
| Live data you queried yourself (the DB, the API, the dashboard) | Anything about the user's own systems |
| A regulator or official registry | Licensing, eligibility, compliance |
| The customer's own words, quoted | What they said they need |

## Not sources — these are leads, not evidence

| Looks authoritative | Why it isn't |
|---|---|
| Comparison / "best tools of the year" roundups | Often affiliate-driven, frequently stale, and they copy each other |
| Review aggregators (G2, Capterra, etc.) for **facts** | Fine for sentiment, unreliable for current pricing or features |
| A competitor's comparison page | Structurally motivated to be unflattering and out of date |
| Your own memory or training data | Cannot be dated, cannot be cited, cannot be checked |
| Another AI's answer | Same problem, one layer removed |
| An inference from two other facts | May be sound, but it is reasoning, not evidence — mark it as reasoning |
| People-search / data-broker sites | They scrape each other, go stale for years, and routinely merge two different people who share a name. Nobody there decides any fact. |
| A search tool's own summary of its results (the WebSearch tool's synthesized answer, an "AI Overview") | It is an AI's paraphrase of pages you have not opened, so it is the row above wearing a vendor's URL. It merges sources, drops qualifiers and invents specifics. A primary-looking link in the result list is still unread until you open it. The risk: a finding reported as sourced from a vendor's own docs when only the summaries were read, while the pages themselves qualify or contradict it. |

**A lead is still useful.** A roundup naming a vendor is a fine way to *find* the vendor.
Then go to the vendor and cite them. What is not allowed is citing the roundup, or
citing nothing and repeating its number.

## The recency problem

A genuine primary source can be badly stale. This is the failure mode people miss
because the source "checks out."

**Treat as recency-sensitive:**
- Any price, fee, or tier
- What a product currently does (features ship and get pulled)
- Partner / integration lists
- Anything with "new" or a year in the name
- Company ownership and acquisitions
- Availability in a given region or state

For these, **the source needs a visible date**. A vendor pricing page with no date and
no other signal of freshness is `UNDATED`, and undated plus recency-sensitive means
unconfirmed, not confirmed.

**Not recency-sensitive**, and safe to cite from an older source: regulation that hasn't
changed, historical events, definitions, the customer's own quoted words.

## Evidence for an ABSENCE

Gate 3b sends you here. A negative claim — *"I couldn't find X"* — has no URL to cite,
because there is no page for a thing that is not there. Its evidence is instead **the
set you searched, and how you knew that set was complete.**

**The general rule, whatever the subject:** name the set, say how you got the full list
of it, and say what you searched it for. **If you cannot describe how you knew the list
was complete, you did not enumerate — you sampled**, and a sample cannot support a
negative.

| Subject of the negative | How to enumerate it |
|---|---|
| A company's own claims (services, projects, clients, credentials) | Their site's navigation, read **from the page source**, plus `/sitemap.xml` if it exists. Open every page it names. A nav rendered by JavaScript will not appear in the raw HTML — pull the sitemap or use the rendered DOM, and say in the row which one you used. |
| A vendor's capability or integration | The vendor's own docs, integrations page, and changelog. Note that an absence from a vendor's **own** integration list is stronger than "I couldn't find it" — that is CONTRADICTED, not merely absent, and should be written as such. |
| Whether a business appears on a third-party platform or directory (Yelp, BBB, an association roster, an app store) | Search **the platform's own search**, not a web search that happens to index it — coverage differs and a web search can miss a listing the platform shows. Try the business-name variants and **each location and address separately**; a multi-location business is often listed per branch. Absence from the platform's own search is a real finding; absence from a site-restricted web search is much weaker and should be labelled as such. |
| A person's public presence | Name the surfaces you checked, by name (Google Search, Google Maps, a professional-network profile, the company site). Results differ per surface, so the claim is only ever as broad as the surfaces you name. |
| A registry, license, or filing | The official registry's own search. **Read the result COUNT, not the empty-state message** — some registries print "no data available to display" while returning rows. Run a nonsense control search and compare the two counts. *Example: a license search that looks empty can, by the control, turn out to hold a row for an active license.* |
| A market ("nobody offers this") | The weakest kind, and usually not worth making at all — you cannot enumerate a market. Narrow it to something you can: "none of the four tools I checked does this, and here they are." |

**On a LARGE site, enumerate the relevant SECTION completely and say that is what you
did.** "Open every page" is the right rule for a nine-page business site and impossible
for a five-hundred-page one. The standard does not change — name the set and say how you
knew it was complete — only the set does: *"all 14 pages under /services/, from the
sitemap"* is a complete enumeration of a bounded set and an honest claim. What is never
allowed is enumerating a section and writing a sentence about the whole site.

**The failure mode this whole section exists to prevent is a partial read of a SMALL
source.** A large source obviously cannot be read in full, and you know to say so. A
small website feels complete once most of it has been read, returns a fluent and
confident negative, and nothing anywhere signals that a page was missed.

## Count from the source, never by eye

Any number in a deliverable is a claim, and an eyeball count is an estimate wearing a
number's clothes. Count images from the `<img>` tags in the page source, rows from a
query, fields from the DOM, line items from the file itself.

If a number genuinely cannot be counted exactly, write "about 40" **and say why** —
never a precise-looking figure you arrived at by scrolling past things. A count done by
eye can be wrong, and nothing about the wrong number looks wrong.

## Two honest outs

You do not always get a clean answer, and pretending otherwise is the failure. Two
legitimate endings:

**1. "Could not confirm, and here is why."** Some facts genuinely are not public.
Prices for large plans that a vendor quotes only through its sales team are a real example.
Say that plainly, explain the reason, and give the customer the exact question to ask.
This is a good outcome, not a gap.

**2. "This is reasoning, not a fact."** If a conclusion follows from two sourced facts,
that is often worth including — labeled. "Both platforms list X, so Y likely follows,
though I could not confirm it directly" is honest and useful. "Y is true" is not.

## Recording it

In the claim table, record enough that the user or the customer can retrace the step:

```
| 1 | Vendor A paid tier is ~$NN/user/mo | POS | vendor-a.example.com/pricing | vendor page | YYYY-MM-DD | CONFIRMED |
| 2 | Covers partner "X" in region R     | POS | none found                   | —           | —          | UNCONFIRMED |
```

A negative that passed gate 3b has no URL, so **the enumeration goes in the Source
column instead** — the pages and the search terms, specifically enough that someone
could repeat the search:

```
| 3 | Brief's service list has no public source | NEG | site nav read from page source, all 7 pages opened (/, /team/, /what-we-do/, /pricing/, /faq/, /blog/, /get-in-touch/); web search "<company name> <missing service>" | own site + web | | CONFIRMED-ABSENT |
```

**Writing that row is itself the check.** The page list gets written down *before* the
sentence does, and putting "all 7 pages" on paper while having opened fewer is the kind
of thing you notice.

"I found it on their site" is not a record. The URL is the record — and for an
absence, where there is no URL, the enumeration is the record.
