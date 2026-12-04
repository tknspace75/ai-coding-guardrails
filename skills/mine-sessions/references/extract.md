# Extract — the redacting user-prompt extractor + the pattern rubric

## Contents
- A. The extraction script (run it — never `Read` the raw transcript)
- B. Pattern rubric — what is a GENUINE repeated pattern (be conservative)
- A skill candidate (the strongest output)
- Lens B — a correction pattern (the CORRECTION LOOP -> a rule proposal for your rules file)
- An explicit improvement opening
- What is NOT a pattern (do not propose)
- Honesty

Read this at Step 2. It has two parts: (A) the **script** that turns huge `.jsonl`
transcripts into a small, secret-redacted digest you can safely read, and (B) the **rubric**
for what counts as a genuinely repeated pattern (Step 3).

"Your rules file" below means your own always-loaded rules file (for example a `rules.md`);
it is yours, not part of this repo.

## A. The extraction script (run it — never `Read` the raw transcript)

Why a script: a transcript can be **hundreds of MB**. You must NEVER pull one into context.
This Python streams each file line-by-line, keeps ONLY the user's typed prompts, **redacts secret
patterns**, and writes a compact digest. You then read the *digest*.

Write the selected transcript paths (one per line, from Step 1) to a file, then run the script.
Output digest goes to the **session scratchpad** (temp — never the library, never committed).

```python
# extract_prompts.py  — usage: python extract_prompts.py <paths_file> <digest_out> [max_prompts]
# Reads a list of .jsonl transcript paths; writes a redacted, compact user-prompt digest.
import sys, json, os, re

paths_file, digest_out = sys.argv[1], sys.argv[2]
MAX = int(sys.argv[3]) if len(sys.argv) > 3 else 4000  # the real per-run cost lever (see SKILL.md Step 2)

# --- secret redaction (conservative but covers the high-signal patterns) ---
PATTERNS = [
    (re.compile(r'sk-[A-Za-z0-9_\-]{16,}'), '[REDACTED_KEY]'),
    (re.compile(r'[rs]k_(live|test)_[A-Za-z0-9]{16,}'), '[REDACTED_KEY]'),       # Stripe secret/restricted
    (re.compile(r'hf_[A-Za-z0-9]{30,}'), '[REDACTED_TOKEN]'),                     # Hugging Face
    (re.compile(r'gsk_[A-Za-z0-9]{20,}'), '[REDACTED_KEY]'),                      # Groq
    (re.compile(r'npm_[A-Za-z0-9]{30,}'), '[REDACTED_TOKEN]'),                    # npm
    (re.compile(r'pypi-[A-Za-z0-9_\-]{50,}'), '[REDACTED_TOKEN]'),                # PyPI
    (re.compile(r'https://hooks\.slack\.com/services/[A-Za-z0-9/_\-]+'), '[REDACTED_WEBHOOK]'),
    (re.compile(r'https://(canary\.|ptb\.)?discord(app)?\.com/api/webhooks/[A-Za-z0-9/_\-]+'), '[REDACTED_WEBHOOK]'),
    # a URL with basic auth (scheme://user:pass@host): keep the scheme, drop the credentials
    (re.compile(r'\b([A-Za-z][A-Za-z0-9+.\-]{0,20}://)[^\s/:@]{1,256}:[^\s/@]{1,256}@'), r'\1[REDACTED]@'),
    (re.compile(r'gh[pousr]_[A-Za-z0-9]{16,}'), '[REDACTED_TOKEN]'),
    (re.compile(r'github_pat_[A-Za-z0-9_]{20,}'), '[REDACTED_TOKEN]'),
    (re.compile(r'glpat-[A-Za-z0-9_\-]{20,}'), '[REDACTED_TOKEN]'),
    (re.compile(r'xox[baprs]-[A-Za-z0-9\-]{10,}'), '[REDACTED_TOKEN]'),
    (re.compile(r'AKIA[0-9A-Z]{16}'), '[REDACTED_AWS]'),
    (re.compile(r'AIza[0-9A-Za-z_\-]{30,}'), '[REDACTED_KEY]'),
    (re.compile(r're_[A-Za-z0-9]{20,}'), '[REDACTED_KEY]'),
    (re.compile(r'0x[0-9a-fA-F]{40,}'), '[REDACTED_HEX]'),
    (re.compile(r'eyJ[A-Za-z0-9_\-]{10,}\.[A-Za-z0-9_\-]{10,}(\.[A-Za-z0-9_\-]{6,})?'), '[REDACTED_JWT]'),
    # a pasted PEM private key: redact from BEGIN to END (or to the end of the text if END is missing)
    (re.compile(r'-----BEGIN [A-Z ]*PRIVATE KEY-----.*?(-----END [A-Z ]*PRIVATE KEY-----|$)', re.S),
     '[REDACTED_PEM]'),
    (re.compile(r'(?i)\b(api[_-]?key|secret|token|password|passwd|bearer|authorization|client_secret)\b'
                r'["\']?\s*[:=]\s*\S+'),
     r'\1=[REDACTED]'),
]
def redact(s):
    for rx, rep in PATTERNS:
        s = rx.sub(rep, s)
    return s

# a user line that is harness-injected, not a real typed prompt -> skip
SKIP_PREFIX = ('<command', '<local-command', '<system-reminder', '<task-notification',
               '<task-', '<user-prompt-submit-hook', '<budget', 'Caveat:', '[Request interrupted')
# These prefixes (and the attachment/isMeta/isCompactSummary fields below) match text the Claude Code
# app inserts; it can change between versions.
# NOTE: the harness injects several non-prompt messages as user-role lines (slash-command output,
# system reminders, task-notifications from background agents, hooks). They are NOT the user's typed
# prompts -> skip them. This list must grow as the harness adds message types (a new tag such as
# <task-notification> leaks in until it is added here). When in doubt, a user line that is a single
# `<...>`-wrapped harness tag is noise, not a prompt.

def typed_prompt(obj):
    """Return the user's typed text for a user line, or None if it isn't one."""
    # Messages the user types while Claude is mid-turn are NOT 'user' lines: they are 'attachment' lines with
    # attachment.type 'queued_command'. They are often the user's CORRECTIONS ("that's wrong",
    # "you missed X"), exactly what Lens B mines, so they must be read too.
    if obj.get('type') == 'attachment':
        att = obj.get('attachment') or {}
        if att.get('type') != 'queued_command' or (att.get('origin') or {}).get('kind', 'human') != 'human':
            return None
        pr = att.get('prompt') or ''
        if isinstance(pr, list):
            pr = ' '.join(b.get('text', '') for b in pr if isinstance(b, dict) and b.get('type') == 'text')
        t = re.sub(r'<system-reminder>.*?</system-reminder>', '', pr, flags=re.S).strip()
        return t if t and not t.startswith(SKIP_PREFIX) else None
    if obj.get('type') != 'user':
        return None
    if obj.get('isMeta') or obj.get('isCompactSummary'):
        return None
    msg = obj.get('message') or {}
    if msg.get('role') != 'user':
        return None
    c = msg.get('content')
    text = None
    if isinstance(c, str):
        text = c
    elif isinstance(c, list):
        # a list can be tool_result blocks (skip) or text blocks (a typed prompt)
        if any(isinstance(b, dict) and b.get('type') == 'tool_result' for b in c):
            return None
        texts = [b.get('text', '') for b in c if isinstance(b, dict) and b.get('type') == 'text']
        text = ' '.join(t for t in texts if t)
    if not text:
        return None
    # strip injected reminder blocks FIRST: a typed prompt can arrive with one in front of it
    t = re.sub(r'<system-reminder>.*?</system-reminder>', '', text, flags=re.S).strip()
    if not t or t.startswith(SKIP_PREFIX):
        return None
    return t

# Claude Code names a project folder by replacing each non-alphanumeric char of its path with '-'
# (C:\work\x -> C--work-x), so this is your home folder's prefix
HOME_SLUG = re.sub(r'[^A-Za-z0-9]', '-', os.path.expanduser('~')) + '-'

paths = [p.strip() for p in open(paths_file, encoding='utf-8') if p.strip()]
written = 0
capped = False
completed = []   # only files mined IN FULL (loop ran to the end without hitting the cap)
with open(digest_out, 'w', encoding='utf-8') as out:
    for path in paths:
        proj = os.path.basename(os.path.dirname(path))
        # short project tag: drop the projects-root prefix (C--work-, or your home folder; add your own)
        tag = proj.replace('C--work-', '').replace(HOME_SLUG, '')[:28]
        try:
            fh = open(path, encoding='utf-8')
        except Exception as e:
            out.write(f'[ERROR opening {path}: {e}]\n')   # NOT marked completed -> retried next run
            continue
        file_capped = False
        with fh:
            for line in fh:
                line = line.strip()
                if not line:
                    continue
                try:
                    obj = json.loads(line)
                except Exception:
                    continue
                t = typed_prompt(obj)
                if t is None:
                    continue
                if written >= MAX:
                    capped = True
                    file_capped = True
                    break
                t = redact(t).replace('\n', ' ').replace('\r', ' ')
                if len(t) > 240:
                    t = t[:240] + ' ...'
                out.write(f'[{tag}] {t}\n')
                written += 1
        if file_capped:
            break                  # this file was cut off mid-way -> do NOT mark it completed
        completed.append(path)     # finished this file in full
# the sidecar lists ONLY fully-mined files -> Step 5 records exactly these in the cursor
with open(digest_out + '.done', 'w', encoding='utf-8') as d:
    for p in completed:
        d.write(p + '\n')
print(f'PROMPTS_WRITTEN={written} CAPPED={capped} COMPLETED_FILES={len(completed)} FILES={len(paths)}')
```

The **`.done` sidecar** is the correctness guarantee for the prompt-cap: it lists only files
mined IN FULL. If the cap cut a file off mid-way (or a file errored), that file is NOT in the
sidecar, so Step 5 does NOT record it in the cursor — the next run re-mines it (and the
ledger+fingerprint dedup means no duplicate proposals). A partially-mined file is never
mistaken for done.

- Run with `python` (Windows command is `python`, not `python3`).
- The script prints `PROMPTS_WRITTEN=… CAPPED=…`. If `CAPPED=True`, say so in your Step-5
  summary (you hit the prompt cap — more prompts exist; the cursor still advances only over
  files you fully mined, so re-run continues). **Never** silently drop.
- After Step 5, **delete the digest and its `.done` sidecar** from scratchpad — they may hold a
  redaction miss / list transcript paths.

**Defense in depth:** the script redacts, but when you cite a prompt in a suggestion (Step 4),
write a **paraphrase**, never the verbatim line. If a digest line still looks like it carries a
secret (a long opaque token the patterns missed), **drop that line** — do not analyze or cite it.

## B. Pattern rubric — what is a GENUINE repeated pattern (be conservative)

You are looking for signal in how the user actually works, not generating plausible ideas. The bar:

### A skill candidate (the strongest output)
A **recurring TASK** the user drives by hand that a skill would automate — the same KIND of request
appears **>= 3 times** (ideally across different sessions/projects, or unmistakably repeated):
- e.g. "write release notes for `<version>`" appearing across many sessions -> (already covered by
  a `release-notes` skill — so you'd SKIP it; you listed existing skills in Step 0).
- e.g. "pull download stats for `<package>`" repeated -> a `package-stats` skill candidate.
- e.g. "reconcile / sweep / relink the research library" done by hand repeatedly -> note it (but
  `improve-system` may already cover it — check before proposing).
Cite the evidence: roughly how many times, which projects/sessions.

### Lens B — a correction pattern (the CORRECTION LOOP -> a rule proposal for your rules file)
The user **repeatedly correcting Claude's BEHAVIOR** across sessions. >= 3 same-TOPIC occurrences
-> propose a rule (or a reinforcement of an existing rule) via the `correction-rule:` block.

**Signal patterns (generic example shapes; tune them on your own digest):**
- "As I said before, ..." / "please don't ... again"
- "this is the same mistake as last time"
- "wait for my go-ahead before ..." / "stop doing ..."
- "again" attached to a prior instruction / re-explaining a preference they've stated before
- a meta-correction: "do I have to repeat this every time?"
- strong or emphatic wording attached to a repeated miss is a STRONG signal, not noise — it
  marks the corrections that cost the most.

**Informal-input tolerance — cluster by TOPIC, never by phrasing.** Informal text may
double words, run on, drop words or have typos. The same underlying correction ("ask before
running long commands") can surface as "ask me first", "check with me before the long run",
"don't kick off the build yet". Those
are ONE topic, three occurrences: cluster them. If unsure whether two corrections share a topic, they probably
do when they'd be fixed by the SAME rule.

**BEHAVIOR vs CONTENT — only behavior corrections become rules:**
- BEHAVIOR (in scope): how Claude communicates or works — format, tone, asking habits,
  tool choices ("use Bash not PowerShell"), process ("don't start building until I say so" ->
  the surface-don't-execute class), scope habits ("you only did what was in context").
- CONTENT (out of scope): fixing a fact or a value — "no, the price is $10", "that file
  moved", "the retry limit is 2 not 5". That's data drift, not process — improve-system's
  territory, not a rule for your rules file. Do NOT propose rules from content corrections.

**NEW-RULE vs REINFORCEMENT (mandatory check, in this order):**
1. Match the correction TOPIC against the Step-0 rule-title list from your rules file.
2. On any plausible title match, grep that ONE rule's body (never read the whole file).
3. Rule exists -> propose a **REINFORCEMENT** diff: add `RE-VIOLATED <date> (<one-line miss>)`
   to the rule's Why + sharpen one line of its How-to-apply so the drift can't recur the same
   way. (Typical case: an ask-before-long-commands rule exists and a correction on the same
   topic recurs. The right proposal strengthens it, not a duplicate rule.)
4. No covering rule -> propose a **NEW RULE**: a complete `### <title>` block in your rules file's
   house style (rule line + **Why:** citing the occurrences + **How to apply:**).

**Citations:** digest lines carry the project tag but not per-line dates — cite occurrences as
project + rough date taken from the Step-1 transcript mtimes ("notes, the `<date>` session").
Paraphrase only, never verbatim.

**Never edit your rules file (or any other always-loaded rules file) from this skill — proposals only.** The block's
"Proposed rule text" quotes the EXACT text; an approve checkbox is the user authorizing that
edit, which gets applied by a HUMAN-TRIGGERED session, never by an unattended scheduled run.

### An explicit improvement opening
The user literally said "we should have a skill for this" / "why do I keep having to…" -> capture it.

### What is NOT a pattern (do not propose)
- A one-off request, however interesting. One occurrence is not a pattern.
- A task a skill ALREADY exists for (you listed `~/.claude/skills/` in Step 0). But the list is
  names only — if you're genuinely UNSURE whether an existing skill covers the task (a name-only
  match is ambiguous), PROPOSE it anyway and note the possible overlap; let the user decide. Skip
  only when an existing skill CLEARLY covers it — don't miss a real gap on a fuzzy name-match.
- A vague "you could improve X" with no cited repetition. If you can't cite >= 3 real
  occurrences, do not write it. **2 solid, cited suggestions beat 10 speculative ones** — the
  whole value of this skill is that the user trusts its suggestions because they're evidenced.

### Honesty
If nothing clears the bar, write zero suggestions — a clean, honest no-op. Never manufacture a
suggestion to look productive; a noisy review file trains the user to ignore it.
