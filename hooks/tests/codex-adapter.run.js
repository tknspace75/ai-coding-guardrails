#!/usr/bin/env node
// Tests for codex/codex-adapter.js. Usage: node tests/codex-adapter.run.js
// Part 1: patch parsing and applying. Part 2: the adapter run as Codex runs it (node codex-adapter.js <Event>, JSON on
// stdin) against a folder of STUB guards, to prove the fail-closed rules. Part 3: a smoke run against this repo's real guards.
// Parts 1-2 stay inside a temp dir (TMP). Part 3 is the one exception: the adapter's own log and state still go to TMP,
// but the real guards run with their normal side effects, so a guard may read or write its own state outside TMP (for
// example under hooks/state/ or in the OS temp dir).
"use strict";
const fs = require("fs");
const os = require("os");
const path = require("path");
const { spawnSync } = require("child_process");

const ADAPTER = path.join(__dirname, "..", "codex", "codex-adapter.js");
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), "codex-adapter-test-"));
const PRIOR_STATE_DIR = process.env.CODEX_HOOK_STATE_DIR;
let pass = 0, fail = 0;
function check(name, ok, info) {
  if (ok) pass++; else { fail++; console.log("FAIL " + name + (info ? " :: " + info : "")); }
}

// Parts 1-3 run inside try/finally so the temp dir is removed and the env restored even if a step throws.
try {

// ---------------------------------------------------------------- part 1: patch semantics
const A = require(ADAPTER);
const target = path.join(TMP, "notes.txt");
fs.writeFileSync(target, "one\ntwo\nthree\n");
{
  const files = A.patchToFiles("*** Begin Patch\n*** Update File: notes.txt\n@@\n one\n-two\n+TWO\n three\n*** End Patch", TMP);
  check("update: final text", files.length === 1 && files[0].final === "one\nTWO\nthree\n", JSON.stringify(files));
  check("update: added lines", JSON.stringify(files[0].added) === '["TWO"]');
}
{
  fs.writeFileSync(path.join(TMP, "crlf.txt"), "a\r\nb\r\n");
  const r = A.applyUpdate(fs.readFileSync(path.join(TMP, "crlf.txt"), "utf8"), [{ lines: [{ c: " ", t: "a" }, { c: "+", t: "x" }, { c: " ", t: "b" }] }]);
  check("update keeps CRLF", r.finalText === "a\r\nx\r\nb\r\n", JSON.stringify(r.finalText));
}
{
  const files = A.patchToFiles("*** Begin Patch\n*** Add File: new.txt\n+hello\n\n+world\n*** End Patch", TMP);
  check("add: blank body line skipped", files[0].final === "hello\nworld\n", JSON.stringify(files[0].final));
}
{
  const files = A.patchToFiles("*** Begin Patch\n*** Update File: notes.txt\n*** Move to: moved.txt\n@@\n-one\n+ONE\n*** End Patch", TMP);
  check("move: destination then deleted source", files.length === 2 && files[0].file_path.endsWith("moved.txt") && files[1].final === null);
}
for (const [label, text, code] of [
  ["no begin", "*** Update File: notes.txt\n", "E_NO_BEGIN"],
  ["no end", "*** Begin Patch\n*** Add File: x.txt\n+a\n", "E_NO_END"],
  ["hunk mismatch", "*** Begin Patch\n*** Update File: notes.txt\n@@\n-nope\n+x\n*** End Patch", "E_HUNK_NO_MATCH"],
  ["missing file", "*** Begin Patch\n*** Update File: gone.txt\n@@\n-a\n+b\n*** End Patch", "E_UPDATE_MISSING_FILE"],
]) {
  let got = "";
  try { A.patchToFiles(text, TMP); } catch (e) { got = e instanceof A.PatchError ? e.message : "other:" + e.message; }
  check("patch error: " + label, got === code, got);
}

// ---------------------------------------------------------------- part 2: stub guards, real process
const STUBS = path.join(TMP, "stub-hooks");
fs.mkdirSync(STUBS);
// The journal needs the real redactor one folder above the adapter's own folder; the stubs only replace the guards.
function stub(name, body) { fs.writeFileSync(path.join(STUBS, name), body); }
function clearStubs() { for (const f of fs.readdirSync(STUBS)) fs.unlinkSync(path.join(STUBS, f)); }
const ALLOW = "process.exit(0);\n";
const SAFETY_PRE_BASH = ["secret-gate.js", "loop-bound-gate.js", "webroot-backup-gate.js"];

function run(event, payload, extraEnv) {
  const r = spawnSync(process.execPath, [ADAPTER, event], {
    input: typeof payload === "string" ? payload : JSON.stringify(payload), encoding: "utf8", timeout: 60000,
    env: Object.assign({}, process.env, {
      CODEX_ADAPTER_HOOKS_DIR: STUBS,
      CODEX_ADAPTER_LOG: path.join(TMP, "adapter.log"),
      CODEX_HOOK_STATE_DIR: path.join(TMP, "state"),
      CODEX_ADAPTER_NO_CAPTURE: "1",
    }, extraEnv || {}),
  });
  const out = (r.stdout || "").trim();
  let j = null;
  try { j = out ? JSON.parse(out) : null; } catch (e) { j = { unparsed: out }; }
  return { status: r.status, out: j };
}
const isDeny = (o) => !!(o && o.hookSpecificOutput && o.hookSpecificOutput.permissionDecision === "deny");
const reason = (o) => (o && o.hookSpecificOutput && o.hookSpecificOutput.permissionDecisionReason) || "";
const bash = (command, extra) => Object.assign({ session_id: "s1", cwd: TMP, hook_event_name: "PreToolUse", tool_name: "Bash", tool_input: { command } }, extra || {});

{ // every guard script missing: safety guards fail CLOSED on PreToolUse
  clearStubs();
  const r = run("PreToolUse", bash("ls"));
  check("missing safety guard -> deny", isDeny(r.out) && /secret-gate\.js failed to run \(E_EXIT_1\)/.test(reason(r.out)), JSON.stringify(r.out));
  check("missing safety guard -> all three named", SAFETY_PRE_BASH.every((s) => reason(r.out).includes(s)));
}
{ // advisory guards missing on PostToolUse: logged, never a deny
  clearStubs();
  const r = run("PostToolUse", Object.assign(bash("ls"), { hook_event_name: "PostToolUse", tool_response: "ok" }));
  check("missing advisory guard -> no output", r.status === 0 && r.out === null, JSON.stringify(r.out));
  check("missing advisory guard -> logged", /"code":"E_EXIT_1","detail":"absence-gate\.js"/.test(fs.readFileSync(path.join(TMP, "adapter.log"), "utf8")));
}
{ // all allow -> no output
  clearStubs();
  for (const s of SAFETY_PRE_BASH) stub(s, ALLOW);
  const r = run("PreToolUse", bash("ls"));
  check("all allow -> no output", r.status === 0 && r.out === null, JSON.stringify(r.out));
}
{ // exit 2 deny wins, with its reason
  stub("secret-gate.js", "process.stderr.write('stub secret deny'); process.exit(2);\n");
  const r = run("PreToolUse", bash("ls"));
  check("exit-2 deny passes through", isDeny(r.out) && reason(r.out) === "stub secret deny", JSON.stringify(r.out));
}
{ // JSON deny
  stub("secret-gate.js", "process.stdout.write(JSON.stringify({hookSpecificOutput:{permissionDecision:'deny',permissionDecisionReason:'json deny'}}));\n");
  check("JSON deny passes through", reason(run("PreToolUse", bash("ls")).out) === "json deny");
}
{ // plain text from a SAFETY guard is not a decision -> deny
  stub("secret-gate.js", "process.stdout.write('hello');\n");
  check("safety plain text -> E_BAD_OUTPUT deny", /E_BAD_OUTPUT/.test(reason(run("PreToolUse", bash("ls")).out)));
}
{ // stdin that parses but is not an object (a literal null) -> deny, never a crash with no output
  const r = run("PreToolUse", "null");
  check("stdin null -> deny (unreadable input)", isDeny(r.out) && /unreadable input/.test(reason(r.out)), JSON.stringify(r));
}
{ // a guard's deny on PostToolUse cannot undo the call: it is passed on as context, never dropped
  clearStubs();
  stub("secret-leak-detector.js", "process.stderr.write('stub output NOT checked'); process.exit(2);\n");
  stub("absence-gate.js", ALLOW); stub("review-reminder.js", ALLOW);
  const r = run("PostToolUse", Object.assign(bash("ls"), { hook_event_name: "PostToolUse", tool_response: "ok" }));
  const ctx = (r.out && r.out.hookSpecificOutput && r.out.hookSpecificOutput.additionalContext) || "";
  check("PostToolUse deny -> context, not a deny", !isDeny(r.out) && ctx.includes("stub output NOT checked"), JSON.stringify(r.out));
}
{ // "ask" from a safety guard cannot be honoured -> deny, never a silent allow
  stub("secret-gate.js", "process.stdout.write(JSON.stringify({hookSpecificOutput:{permissionDecision:'ask'}}));\n");
  check("safety ask -> E_UNSUPPORTED_DECISION deny", /E_UNSUPPORTED_DECISION/.test(reason(run("PreToolUse", bash("ls")).out)));
}
{ // a crash and a timeout both fail closed
  stub("secret-gate.js", "throw new Error('boom');\n");
  check("safety crash -> deny", /E_EXIT_1/.test(reason(run("PreToolUse", bash("ls")).out)));
  stub("secret-gate.js", "setTimeout(() => {}, 20000);\n");
  check("safety timeout -> deny", /E_TIMEOUT/.test(reason(run("PreToolUse", bash("ls")).out)));
  stub("secret-gate.js", ALLOW);
}
{ // an unreadable patch denies when a safety guard needs it
  for (const s of ["webroot-backup-gate.js", "context-budget-gate.js", "scope-claim-gate.js", "forge-gate.js", "container-read-gate.js", "premise-freshness-gate.js"]) stub(s, ALLOW);
  const r = run("PreToolUse", { session_id: "s1", cwd: TMP, hook_event_name: "PreToolUse", tool_name: "apply_patch", tool_input: { command: "not a patch" } });
  check("bad patch -> deny E_NO_BEGIN", isDeny(r.out) && /E_NO_BEGIN/.test(reason(r.out)), JSON.stringify(r.out));
}
{ // apply_patch views: "added" guard sees only the added lines, "final" guard sees the whole final file
  stub("scope-claim-gate.js", "let s='';process.stdin.on('data',c=>s+=c).on('end',()=>{const p=JSON.parse(s);" +
    "if(p.tool_name==='Write'&&p.tool_input.content==='TWO'){process.stderr.write('added view ok');process.exit(2);}process.exit(0);});\n");
  stub("context-budget-gate.js", "let s='';process.stdin.on('data',c=>s+=c).on('end',()=>{const p=JSON.parse(s);" +
    "if(p.tool_input.content==='one\\nTWO\\nthree\\n'){process.stderr.write('final view ok');process.exit(2);}process.exit(0);});\n");
  const r = run("PreToolUse", { session_id: "s1", cwd: TMP, hook_event_name: "PreToolUse", tool_name: "apply_patch",
    tool_input: { command: "*** Begin Patch\n*** Update File: notes.txt\n@@\n one\n-two\n+TWO\n three\n*** End Patch" } });
  check("patch views reach the guards", reason(r.out).includes("added view ok") && reason(r.out).includes("final view ok"), reason(r.out));
}
{ // advisory context: plain text and additionalContext both reach Codex as context
  stub("diagnostic-gate.js", "process.stdout.write('remember the checklist');\n");
  stub("enumerate-gate.js", "process.stdout.write(JSON.stringify({hookSpecificOutput:{additionalContext:'list them first'}}));\n");
  const r = run("UserPromptSubmit", { session_id: "s1", cwd: TMP, hook_event_name: "UserPromptSubmit", prompt: "hi" });
  const ctx = (r.out && r.out.hookSpecificOutput && r.out.hookSpecificOutput.additionalContext) || "";
  check("advisory context merged", ctx.includes("remember the checklist") && ctx.includes("list them first"), JSON.stringify(r.out));
}
{ // Stop block -> the continuation prompt is journaled as a sidechain, never as the user
  stub("memory-gate.js", "process.stdout.write(JSON.stringify({decision:'block',reason:'save the fact first'}));\n");
  const r = run("Stop", { session_id: "s2", cwd: TMP, hook_event_name: "Stop", last_assistant_message: "done" });
  check("Stop block passes through", r.out && r.out.decision === "block" && r.out.reason === "save the fact first", JSON.stringify(r.out));
  stub("diagnostic-gate.js", ALLOW); stub("enumerate-gate.js", ALLOW);
  run("UserPromptSubmit", { session_id: "s2", cwd: TMP, hook_event_name: "UserPromptSubmit", prompt: "save the fact first" });
  run("UserPromptSubmit", { session_id: "s2", cwd: TMP, hook_event_name: "UserPromptSubmit", prompt: "real question" });
  process.env.CODEX_HOOK_STATE_DIR = path.join(TMP, "state");
  delete require.cache[require.resolve("../codex/journal")];
  const J = require("../codex/journal");
  const lines = fs.readFileSync(J.journalPath("s2"), "utf8").trim().split("\n").map((l) => JSON.parse(l));
  const cont = lines.find((l) => l.message.role === "user" && l.message.content[0].text === "save the fact first");
  check("continuation marked isSidechain", cont && cont.isSidechain === true);
  check("last human prompt skips the continuation", J.lastHumanPrompt("s2") === "real question", J.lastHumanPrompt("s2"));
}
{ // unreadable stdin on PreToolUse -> deny
  const r = spawnSync(process.execPath, [ADAPTER, "PreToolUse"], { input: "{not json", encoding: "utf8", timeout: 60000,
    env: Object.assign({}, process.env, { CODEX_ADAPTER_HOOKS_DIR: STUBS, CODEX_ADAPTER_LOG: path.join(TMP, "adapter.log"),
      CODEX_HOOK_STATE_DIR: path.join(TMP, "state"), CODEX_ADAPTER_NO_CAPTURE: "1" }) });
  check("bad stdin -> deny", isDeny(JSON.parse(r.stdout || "{}")));
}
{ // the adapter log never holds payload text
  const log = fs.readFileSync(path.join(TMP, "adapter.log"), "utf8");
  check("log holds no payload text", !/real question|save the fact first|notes\.txt|remember the checklist/.test(log));
}

// ---------------------------------------------------------------- part 3: this repo's real guards
{
  const r = run("PreToolUse", bash("ls"), { CODEX_ADAPTER_HOOKS_DIR: path.join(__dirname, "..") });
  check("real guards: plain ls allowed", r.status === 0 && !isDeny(r.out), JSON.stringify(r.out));
}
{ // every guard the adapter lists ships in this repo
  const missing = A.GUARDS.map((g) => g.script).filter((s) => !fs.existsSync(path.join(__dirname, "..", s)));
  check("every listed guard exists", missing.length === 0, missing.join(", "));
}

} finally {
  fs.rmSync(TMP, { recursive: true, force: true });
  if (PRIOR_STATE_DIR === undefined) delete process.env.CODEX_HOOK_STATE_DIR;
  else process.env.CODEX_HOOK_STATE_DIR = PRIOR_STATE_DIR;
}
console.log((fail ? "FAILED " : "") + pass + "/" + (pass + fail) + " passed");
process.exit(fail ? 1 : 0);
