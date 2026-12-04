#!/usr/bin/env node
// container-read-gate.js -- PreToolUse hook (Write|Edit): BLOCKS writing a
// container-format extractor that reads ONE named part without enumerating the
// archive, because such a script UNDER-REPORTS and its output looks complete.
//
// WHY THIS EXISTS:
// A source can be reported on after only PART of it was consumed. Two textbook forms:
//   1. An .xlsx is read through wb.active only, and the first sheet is reported as the
//      whole workbook, when other sheets hold the rest of the data.
//   2. A .zip is read by opening one named member, and that member is reported as the
//      whole archive, when other members hold the rest of the data.
//
// THE REASONING BUG THIS TARGETS:
// A partial read of a STRUCTURED source returns a plausible, coherent,
// non-truncated-looking answer. Nothing in the output signals incompleteness. A
// workbook whose first sheet holds a tidy table looks like a complete file, not one
// sheet of several. There is no error, no
// warning, no ellipsis. The only defence is to enumerate the container BEFORE believing
// the part.
//
// WHY A BLOCKING HOOK AND NOT ANOTHER NOTE:
// absence-gate.js (PostToolUse, ADVISORY) covers "EMPTY IS NOT NONEXISTENT" and
// literally says "read the CONTENTS of the candidates". It cannot see either form,
// because there the partial answer comes from Claude's OWN script stdout rather than
// from a shell enumeration it recognises. A memory note cannot stop it either:
// nothing in the output signals that the note applies.
// Per the enforcement ladder, a risk that an ADVISORY layer cannot catch is enforced by
// a BLOCKING one. An advisory layer cannot enforce.
//
// DESIGN:
//   - deny, not ask: if permission prompts are off, "ask" would not stop anything.
//   - fail-OPEN. A bug here must never brick Write/Edit. A crash or a stdin error allows
//     the write with a printed warning, so a broken guard is visible instead of silently
//     missing; the 3-second watchdog allows it silently (exit 0, no output).
//   - NO discretionary escape hatch. Per the ladder, exceptions must be checkable
//     without judgment: the only way past this gate is to ADD AN ENUMERATION CALL,
//     which is exactly the behaviour being enforced. A hatch you can argue your way
//     through is a hole.
//   - never echoes file contents or the written script into any log.
//
// KNOWN GAPS, stated honestly per the ladder:
//   - Only sees Write and Edit. This gate stops Claude AUTHORING an under-reporting
//     extractor in a file; it does not check a script that already exists or a command.
//   - Cannot see a prior turn. If enumeration genuinely happened in an earlier tool call,
//     this still denies. That is deliberate: the cost is one extra line in the script,
//     and re-confirming parts at extraction time is not a burden worth a hatch.
//   - Says nothing about partial reads outside container files, such as a long web page
//     read only at the top. No mechanical trigger exists for "did you reach the bottom of
//     a page"; that case is covered by an auto-loaded written rule instead (your own rules
//     file; not in this repo).
//   - Notebook cells are not checked. Deliberate: widening the matcher widens the blast
//     radius of a DENY gate. If you edit notebooks, add NotebookEdit to the matcher.
//
// The PROSE_EXT guard below reads tool_input.file_path. Other hooks in this repo read the same field on
// Write/Edit (review-reminder.js, harness-sync-reminder.js, control-byte-guard.js,
// context-budget-gate.js), so it is the established input. The fixtures supply file_path themselves, so they cannot prove that on their own.
//   IF THE GUARD EVER STOPS MATCHING: writing documentation that quotes an under-reporting extractor (a
//   CHANGE_LOG entry, a postmortem) would be denied with a message to add namelist() to prose. The fix then
//   is a content-shape check, or dropping the prose carve-out so docs paraphrase code instead of quoting it.
// Keeping the prose carve-out a simple extension check is deliberate: this gate fronts every Write and Edit,
// and a second speculative heuristic written in a hurry is how a worse bug ships.

'use strict';

const path = require('path');

const guard = setTimeout(() => process.exit(0), 3000);

// PROSE IS NOT CODE. Writing DOCUMENTATION that quotes an under-reporting extractor
// (a CHANGE_LOG entry, a postmortem, this hook's own header) must not be denied. Such a
// doc can quote `z.read("xl/worksheets/sheet1.xml")` verbatim with no namelist() call, so
// without this guard the gate would block the write-up of the very bug it exists to
// prevent. Extension check, mechanical, no judgment.
const PROSE_EXT = new Set(['.md', '.mdx', '.txt', '.rst', '.adoc', '.org']);

// A container format is being OPENED for reading.
// python-docx / openpyxl are included deliberately: their everyday use (doc.paragraphs,
// wb.active) reads one part and silently skips the rest, such as other sheets, tables
// and embedded images.
const CONTAINER_OPEN_RE = new RegExp([
  'zipfile\\s*\\.\\s*ZipFile',
  '\\bZipFile\\s*\\(',
  '\\bAdmZip\\s*\\(',
  '\\bJSZip\\b',
  'tarfile\\s*\\.\\s*open',
  'openpyxl\\s*\\.\\s*load_workbook',
  'load_workbook\\s*\\(',
  '\\bdocx\\s*\\.\\s*Document\\s*\\(',
  'from\\s+docx\\s+import',
  'from\\s+pptx\\s+import',
  '\\bPresentation\\s*\\(',
  '\\bPdfReader\\s*\\(',
  '\\bunzip\\b',
].join('|'), 'i');

// A SPECIFIC named part is being pulled out, rather than the whole archive surveyed.
const SPECIFIC_PART_RE = new RegExp([
  'word/document\\.xml',
  'word/[a-z_]+\\.xml',
  'xl/worksheets',
  'xl/sharedStrings',
  'ppt/slides',
  'docProps/',
  'content\\.xml',
  // The first class excludes '/' so the split at the first slash is fixed (no quadratic backtracking).
  '\\.read\\s*\\(\\s*[\'"][^\'"/]*/[^\'"]*[\'"]',
  '\\.open\\s*\\(\\s*[\'"][^\'"/]*/[^\'"]*[\'"]',
  '\\.paragraphs\\b',
  '\\.active\\b',
].join('|'), 'i');

// THE ONLY WAY PAST THIS GATE: prove the container was surveyed, not just sampled.
// Any one of these is enough. All are one line of code.
const ENUMERATION_RE = new RegExp([
  'namelist\\s*\\(',
  'infolist\\s*\\(',
  'getnames\\s*\\(',
  'getmembers\\s*\\(',
  '\\bfilelist\\b',
  '\\blistdir\\b',
  '\\bsheetnames\\b',
  // Not right after '/', so the part path "xl/worksheets/..." does not count as enumeration.
  '(?<!/)\\bworksheets\\b',
  'inline_shapes',
  'package\\s*\\.\\s*parts',
  '\\bpart\\s*\\.\\s*related_parts',
  '\\bmedia/',
  '\\bimage[0-9]',
  '\\bentries\\b',
  '\\bslide_layouts\\b',
].join('|'), 'i');

const DENY_REASON =
  'container-read-gate: BLOCKED. This script opens a container format (docx/xlsx/pptx/' +
  'zip/tar/pdf) and pulls out a SPECIFIC part, but never enumerates what else is inside.\n' +
  '\n' +
  'WHY THIS IS BLOCKED: a partial read of a structured file returns a plausible, ' +
  'coherent, non-truncated-looking answer. Nothing in the output tells you it is ' +
  'incomplete. An .xlsx read through wb.active shows one sheet as if it were the whole ' +
  'workbook, and a .docx read paragraph by paragraph skips its tables and images.\n' +
  '\n' +
  'THE FIX, one line, no exceptions: enumerate the container before reporting on it.\n' +
  '  Python zip   : print(z.namelist())  -- or iterate z.infolist() and show sizes\n' +
  '  python-docx  : that library SKIPS IMAGES. Open the .docx as a zip and list ' +
  'word/media/ yourself.\n' +
  '  openpyxl     : wb.sheetnames, not just wb.active\n' +
  '  tar          : t.getnames()\n' +
  '\n' +
  'There is deliberately NO discretionary escape hatch here. Add the enumeration and ' +
  're-send. If you are composing an argument for why THIS file does not need it, that ' +
  'argument IS the thing the gate exists to stop.';

function deny(reason) {
  process.stdout.write(JSON.stringify({
    hookSpecificOutput: {
      hookEventName: 'PreToolUse',
      permissionDecision: 'deny',
      permissionDecisionReason: reason,
    },
  }));
  clearTimeout(guard);
  process.exit(0);
}

function allow() {
  clearTimeout(guard);
  process.exit(0);
}

// FAIL OPEN so a bug here can never brick Write/Edit, but LOUDLY, so a broken guard
// is visible instead of silently missing.
function failOpenLoud() {
  try {
    process.stdout.write(JSON.stringify({
      hookSpecificOutput: {
        hookEventName: 'PreToolUse',
        additionalContext:
          'WARNING: container-read-gate.js ERRORED and is NOT protecting this call ' +
          '(failing open by design so it cannot brick the session). Partial-read ' +
          'protection is DOWN for this tool call. Tell the user, and enumerate any ' +
          'container format by hand before reporting what it contains.',
      },
    }));
  } catch (e2) { /* nothing left to do */ }
  clearTimeout(guard);
  process.exit(0);
}

let raw = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', (d) => { raw += d; });
process.stdin.on('error', () => failOpenLoud());
process.stdin.on('end', () => {
  try {
    const input = JSON.parse(raw || '{}');
    const tool = input.tool_name || '';
    const ti = input.tool_input || {};

    let text = '';
    if (tool === 'Write') text = typeof ti.content === 'string' ? ti.content : '';
    else if (tool === 'Edit') text = typeof ti.new_string === 'string' ? ti.new_string : '';
    else return allow();

    if (!text) return allow();

    // Documentation about a bad extractor is not a bad extractor.
    const fp = typeof ti.file_path === 'string' ? ti.file_path : '';
    if (fp && PROSE_EXT.has(path.extname(fp).toLowerCase())) return allow();

    // Must be BOTH opening a container AND pulling a specific part out of it.
    if (!CONTAINER_OPEN_RE.test(text)) return allow();
    if (!SPECIFIC_PART_RE.test(text)) return allow();

    // The mechanical hatch: enumeration present anywhere in the same write.
    if (ENUMERATION_RE.test(text)) return allow();

    return deny(DENY_REASON);
  } catch (e) {
    failOpenLoud();
  }
});
