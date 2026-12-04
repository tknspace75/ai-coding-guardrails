# 0.5 Backup before write (when project convention requires it)

Moved from `line-by-line-comprehensive-review/SKILL.md` (Anthropic skill best practices: keep
SKILL.md under 500 lines; load detail when the step needs it). SKILL.md says when to read this.

Check project CLAUDE.md / AGENTS.md for a backup convention. If the
project uses `backups/[descriptive-name]-[YYYYMMDD]/` (a common pattern) or
any similar discipline:

```bash
mkdir -p "<project>/backups/<descriptive-name>-$(date +%Y%m%d)"
cp <source-file> "<project>/backups/<descriptive-name>-$(date +%Y%m%d)/"
```

Copy the source file BEFORE the first Edit call. No backup = no edit.

For projects without this convention (some use git history instead),
skip this section but ensure your branch is clean enough that a revert
is one `git reset` away.

**Windows `.bat` / `.cmd` / `.ps1` are CRLF — edit them binary-safe.** `sed` and
line-based tools strip CRLF → cmd.exe then can't find its `goto :label`s, and a live
script can fail mid-run. Edit via Python `read_bytes`/`replace`/`write_bytes`, and verify
endings with `file` (reports "CRLF line terminators") — `grep $'\r'` is unreliable.
