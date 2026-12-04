// container-and-scope-gates.run.js -- regression fixtures for the two BLOCKING gates
// that guard against reporting on a source after reading only part of it.
//
// Runs each hook as a REAL child process with a REAL stdin payload and asserts on the
// actual permissionDecision it emits. This is live fire of the hook's logic, independent
// of whether the harness wiring has taken effect yet (wiring only applies to a NEW
// session, so it cannot be proven in the session that installs it).
//
// Every gate has near-miss CONTROL cases that must ALLOW. These gates DENY, so a false
// positive blocks real work -- the controls matter as much as the positives.
//
// Run (from hooks/):  node tests/container-and-scope-gates.run.js

'use strict';

const { spawnSync } = require('child_process');
const path = require('path');

// The hooks NEXT TO this suite, not ~/.claude/hooks, so a run from a git worktree tests
// the copies being edited rather than the main checkout's.
const HOOKS = path.join(__dirname, '..');
const CONTAINER_GATE = path.join(HOOKS, 'container-read-gate.js');
const SCOPE_GATE = path.join(HOOKS, 'scope-claim-gate.js');

function run(hookPath, payload) {
  const r = spawnSync(process.execPath, [hookPath], {
    input: JSON.stringify(payload),
    encoding: 'utf8',
    timeout: 10000,
  });
  const out = (r.stdout || '').trim();
  if (!out) return { decision: 'allow', raw: '' };
  try {
    const parsed = JSON.parse(out);
    const hso = parsed.hookSpecificOutput || {};
    return { decision: hso.permissionDecision || 'allow', raw: out };
  } catch (e) {
    return { decision: 'PARSE_ERROR', raw: out };
  }
}

function w(content) { return { tool_name: 'Write', tool_input: { content } }; }
function e(newString) { return { tool_name: 'Edit', tool_input: { new_string: newString } }; }
// same content, but written to a specific path -- exercises the prose-extension guard
function wf(content, filePath) {
  return { tool_name: 'Write', tool_input: { content, file_path: filePath } };
}

const cases = [];
function T(gate, name, payload, expect) {
  cases.push({ gate, name, payload, expect });
}

// ---------------------------------------------------------------------------
// CONTAINER-READ-GATE
// ---------------------------------------------------------------------------

// The under-reporting script shape. Must DENY.
T(CONTAINER_GATE, 'docx text-only extractor (the under-reporting shape)', w(`
import zipfile, re
def docx_text(path):
    with zipfile.ZipFile(path) as z:
        xml = z.read("word/document.xml").decode("utf-8")
    return re.sub(r"<[^>]+>", "", xml)
`), 'deny');

// Same script WITH the mechanical hatch. Must ALLOW.
T(CONTAINER_GATE, 'same extractor + namelist() enumeration (hatch)', w(`
import zipfile, re
def docx_text(path):
    with zipfile.ZipFile(path) as z:
        print("parts:", z.namelist())
        xml = z.read("word/document.xml").decode("utf-8")
    return re.sub(r"<[^>]+>", "", xml)
`), 'allow');

// python-docx silently skips images. Must DENY.
T(CONTAINER_GATE, 'python-docx .paragraphs with no media check', w(`
import docx
d = docx.Document("client.docx")
text = "\\n".join(p.text for p in d.paragraphs)
print(text)
`), 'deny');

// openpyxl reading only the active sheet, but enumerating sheetnames. Must ALLOW.
T(CONTAINER_GATE, 'openpyxl with sheetnames enumeration', w(`
import openpyxl
wb = openpyxl.load_workbook("book.xlsx")
print("sheets:", wb.sheetnames)
ws = wb.active
`), 'allow');

// Creating a zip, not reading a part out of one. Must ALLOW.
T(CONTAINER_GATE, 'writing a zip archive (no specific-part read)', w(`
import zipfile
with zipfile.ZipFile("out.zip", "w") as z:
    z.write("a.txt")
    z.write("b.txt")
`), 'allow');

// Ordinary code, no container. Must ALLOW.
T(CONTAINER_GATE, 'unrelated python script', w(`
def add(a, b):
    return a + b
print(add(2, 3))
`), 'allow');

// Same defect arriving via Edit rather than Write. Must DENY.
T(CONTAINER_GATE, 'defect via Edit tool, not Write', e(`
    with zipfile.ZipFile(p) as z:
        xml = z.read("word/document.xml")
`), 'deny');

// Extracting a media part (references word/media/). Must ALLOW.
T(CONTAINER_GATE, 'media extraction referencing word/media/', w(`
import zipfile, shutil
with zipfile.ZipFile(src) as z, open(dst, "wb") as f:
    shutil.copyfileobj(z.open("word/media/image1.png"), f)
`), 'allow');

// REGRESSION: documentation ABOUT a bad extractor is not a bad extractor.
// A change-log entry or postmortem can quote this exact code.
const DOC_QUOTING_THE_BUG = `
## What went wrong

The extractor read only the text layer:

    with zipfile.ZipFile(path) as z:
        xml = z.read("word/document.xml")

It read nothing else in the archive, so anything stored only as an embedded picture was missed.
`;
T(CONTAINER_GATE, 'REGRESSION: .md doc quoting the bad extractor', wf(DOC_QUOTING_THE_BUG, 'C:/work/x/CHANGELOG.md'), 'allow');
T(CONTAINER_GATE, 'REGRESSION: .txt doc quoting the bad extractor', wf(DOC_QUOTING_THE_BUG, 'C:/work/x/notes.txt'), 'allow');
// ...but the SAME content in a real script must still DENY -- the guard is extension
// specific, not a blanket amnesty.
T(CONTAINER_GATE, 'REGRESSION control: same content as .py still denies', wf(DOC_QUOTING_THE_BUG, 'C:/work/x/extract.py'), 'deny');
// and with no file_path at all, fall through to content rules (deny)
T(CONTAINER_GATE, 'REGRESSION control: no file_path still denies', w(DOC_QUOTING_THE_BUG), 'deny');

// ---------------------------------------------------------------------------
// SCOPE-CLAIM-GATE
// ---------------------------------------------------------------------------

// Every case below uses one invented project: a recipe website.

// OAuth scopes are a different word. Must ALLOW.
T(SCOPE_GATE, 'OAuth scope, not a client scope', w(`
The oauth flow fails because the scope requires offline_access and we only ask for
read. Set scope=read+write on the grant_type=authorization_code request.
`), 'allow');

// Every phrase listed in scope-claim-gate.js's benign-phrase spec gets a control case.
T(SCOPE_GATE, 'benign: scope and deliverables', w(`
Copied from the scope and deliverables document, unchanged.
`), 'allow');

T(SCOPE_GATE, 'benign: PROJECT_SCOPE filename', w(`
See PROJECT_SCOPE.md for the page list.
`), 'allow');

T(SCOPE_GATE, 'benign: in scope', w(`
Ingredient search is in scope.
`), 'allow');

T(SCOPE_GATE, 'benign: within scope', w(`
Ingredient search is within scope.
`), 'allow');

T(SCOPE_GATE, 'benign: out of scope', w(`
Comment threads are out of scope for v1.
`), 'allow');

T(SCOPE_GATE, 'benign: outside the scope', w(`
A mobile app sits outside the scope of this project.
`), 'allow');

T(SCOPE_GATE, 'benign: scope creep', w(`
Adding a meal planner halfway through would be classic scope creep.
`), 'allow');

// The unquoted scope-claim shape. Must DENY.
T(SCOPE_GATE, 'scope claim with no quote (the risky shape)', w(`
## OPEN QUESTIONS

The recipe page has no share button yet. The client's scope says nothing
about sharing, so the button is left out for now.
`), 'deny');

// "according to the scope" with no quote. Must DENY (the hatch needs a blockquote or "a quoted span of 25+ characters").
T(SCOPE_GATE, 'according to the scope, no quote', w(`
According to the scope, every recipe lists its cooking time.
`), 'deny');

// "per their scope" with no quote. Must DENY.
T(SCOPE_GATE, 'per their scope, no quote', w(`
Per their scope, every recipe lists its cooking time.
`), 'deny');

// Unrelated content. Must ALLOW.
T(SCOPE_GATE, 'unrelated content', w(`
Set the oven to 200 degrees and bake for 20 minutes.
`), 'allow');

// A quote too short to be a real spec citation. Must still DENY.
T(SCOPE_GATE, 'scope claim with a too-short quote', w(`
The client's scope requires a "print view" and nothing more.
`), 'deny');

// Same claim with a blockquote. Must ALLOW.
T(SCOPE_GATE, 'scope claim WITH blockquote (hatch)', w(`
The client's scope says each recipe page has a print view:

> Recipe pages: offer a print view of each recipe,
> so readers can cook without a screen in the kitchen.
`), 'allow');

// Same claim with a long quoted span. Must ALLOW.
T(SCOPE_GATE, 'scope claim WITH long inline quote (hatch)', w(`
Per their scope, the print view exists "so readers can cook without a screen in the kitchen",
so it cannot drop the ingredient list.
`), 'allow');

// ---------------------------------------------------------------------------

console.log('hook   : ' + CONTAINER_GATE);
console.log('hook   : ' + SCOPE_GATE);
let pass = 0, fail = 0;
const failures = [];

for (const c of cases) {
  const got = run(c.gate, c.payload).decision;
  const ok = got === c.expect;
  if (ok) { pass++; } else { fail++; failures.push({ ...c, got }); }
  console.log(
    (ok ? '  PASS  ' : '  FAIL  ') +
    path.basename(c.gate).replace('.js', '').padEnd(20) +
    ' expect=' + c.expect.padEnd(6) +
    ' got=' + String(got).padEnd(6) +
    ' | ' + c.name
  );
}

console.log('');
console.log('  ' + pass + ' passed, ' + fail + ' failed, ' + cases.length + ' total');
if (fail) {
  console.log('');
  for (const f of failures) {
    console.log('  FAILED: ' + f.name + ' (expected ' + f.expect + ', got ' + f.got + ')');
  }
  process.exit(1);
}
process.exit(0);
