# Diagnostic Discipline: seven rules for a wrong diagnosis

Load this when the incident class is **wrong-diagnosis**. These are the standard
rules of differential diagnosis applied to software troubleshooting; each one
guards against a common way of reaching a confident cause without proof. Check
every wrong-diagnosis root cause in P2 against this list. Most map to one of
these seven.

## 0. No blind retries — two failures means STOP and diagnose
Re-running a failed operation is a test only the FIRST time. The second
identical failure is information: the failure is deterministic, and retry #3
onward is pure waste that also delays diagnosis. After two identical failures,
stop, capture the full un-suppressed error output, and start the differential
(rule 1). Never change settings around the failure (retry counts, cache sizes, version
pins) before reading what the operation actually reported.

*The risk: each blind retry costs a full run or timeout, and the cause is often
already printed in the full error output that nobody has read yet.*

## 1. Differential first — enumerate ALL suspects before concluding
Never jump from a symptom to a favored cause. Write the full suspect list for
the failing operation, ordered by base rate: **the failing program itself
FIRST** (bugs in the code you are running are far more common than faults in
the layers beneath it), its libraries, its config, the runtime, the OS, and
**the platform underneath LAST**. A lower layer is never reached by elimination
alone ("I ruled out everything I thought of" always hides unknown-unknowns) —
only by **positive evidence**: that layer's own diagnostics or logs reporting a
fault, or failures that cross multiple unrelated programs.

*The risk: a correct observation ("it started failing right after the update")
gets read as proof of the favorite cause, skipping the suspect list. Example
(hypothetical): a test suite starts failing now and then after a CI image
update, and the image is blamed; the real cause is a test in the suite that
depends on the order tests run in. When every failure stays inside one program
while everything around it works, that program is suspect #1.*

## 2. The common-factor test
When every observed failure shares one component, that component is suspect #1.
The decisive experiment is a **different implementation of the same
operation**: if program A gets a wrong result that implementation B gets right
from the same input in the same environment, the fault is in A, not in the
environment.

*Example (hypothetical): a build that is slow on one runner is fast when a
different build tool compiles the same code on that same runner. The first
tool's setup is suspect, not the runner. One step settles it, so run it early.*

## 3. Extreme results mean "check the harness," not "sound the alarm"
Near-total failure rates **on a system that otherwise works** are almost never
real: a fault that severe would stop the system from working at all. Before
reporting an extreme result: re-derive it with an independent method, and
re-read your own test for confounds.

*Typical sources of a false alarm: a comparison against the wrong reference
(today's output checked against a baseline recorded before an intended change),
or a test that varies two things at once (a new input file run on a different
machine, say). Escalating either to the user costs their time and trust.*

## 4. One variable per test
Every test must vary exactly one thing. Input, code version, settings and
environment are easy to confound. To separate a code change from an environment
change, run the old and new code in the same environment, then the same code in
both environments: a fault that follows the code is not in the environment.

## 5. Confidence must scale with the cost of the recommendation
Before advising the user to spend time or money (a purchase, a long manual test,
downtime on a system others depend on), the hypothesis must have survived a
**falsification test** — a test that would have failed if the hypothesis were
wrong. List the cheap, user-free tests still un-run; run them FIRST. The bar
rises with their cost: a free, quick suggestion needs plausibility; anything that
takes the user's time or a working system offline needs a passed differential;
anything that costs money needs positive proof.

*The risk: the user spends time or money on a test or fix while a cheap test
that needs nothing from them sits un-run.*

## 6. The anchoring check — audit your own corroboration
Before adding "supporting evidence" to a theory, ask: **is this evidence
already explained by something else — especially by my own earlier finding?**
Recruiting an already-explained event into a new narrative is motivated
reasoning, and it manufactures false confidence.

*Example (hypothetical): a slow page load was already traced to a cold cache
after a deploy. Later, while chasing a database theory, that same slow load is
cited as "more evidence" for the database. It is one event counted twice, and
confidence rises with no new evidence.*

## The language rule that binds them all

"Found it" / "the cause is X" is earned ONLY by a passed falsification test.
Until then, every diagnosis ships with its confidence and its untested
alternatives: "leading hypothesis: X; untested: Y, Z; the test that would
settle it: T." A string of confident announcements that turn out wrong costs
more trust than one honest "here are three candidates and the cheapest decisive
test."
