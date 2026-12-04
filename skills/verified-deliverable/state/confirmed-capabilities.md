# Confirmed capabilities — what the user has actually said yes or no to

Gate 4 reads this file before allowing any offer of the user's time, skill, or service
into a customer-facing deliverable.

**How to use it:**
- Offer appears in a draft → look here first.
- **Found, `CONFIRMED`, and dated within 90 days** → it may stay.
- **Found, `DECLINED`** → cut it, and do not re-propose it. A declined item coming back
  puts an offer the user already refused in front of a customer.
- **Not found, or `CONFIRMED` but older than 90 days** → stop and ask the user.

**Why the 90-day expiry:** a cached "yes" nobody re-checks is worse than no cache at
all. The user's schedule, tooling, and appetite change. A stale yes is invisible; an
expired one gets re-asked.

**Only the user's own words go in this file.** Never an inference from something they said
about a different task, and never Claude's read of what they'd probably agree to.

> This public copy ships as a TEMPLATE. The two entries below are made-up examples of the
> format; a real install starts empty and fills in as gate 4 asks.
>
> Do not record real answers in this tracked copy. Copy it to a private location that
> is not under version control (for example a skills folder under your user profile)
> and let gate 4 write there, so the user's answers and the `.lock` file never end up in
> a commit.

---

## DECLINED — do not offer these, do not re-propose

### Example: weekend on-call support
- **Status:** DECLINED
- **Date:** YYYY-MM-DD
- **The user's words:** *"`<their exact words, quoted>`"*
- **Scope:** any arrangement that requires being reachable on weekends to respond to
  production alerts.
- **What they WILL do instead:** `<the alternative they named, if any>`

---

## CONFIRMED — may be offered while the date is within 90 days

### Example: remote setup of an online-ordering widget on the customer's existing site
- **Status:** CONFIRMED
- **Date:** YYYY-MM-DD
- **The user's words:** *"`<their exact words, quoted>`"*
- **Scope and limits:** `<what is included, what is not, any access the customer must grant>`
