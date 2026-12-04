#!/usr/bin/env node
// Runs Claude Code's own hook scripts for OpenAI Codex, unchanged.
//
// Codex calls: node codex-adapter.js <EventName>   (one invocation per event; this file decides which guards run)
// For each guard registered for that event and tool, the adapter builds the Claude-shaped payload the
// unchanged script expects, runs it from the shared hooks folder (the parent of this codex folder, or
// CODEX_ADAPTER_HOOKS_DIR if you point it at your hooks folder), and merges the answers into ONE Codex
// answer (any deny wins). Claude's own wiring is untouched; a fix to a guard script fixes both assistants.
//
// Translation (measured against real Codex payloads):
//   Bash        {command}               -> Claude Bash {command}; PostToolUse string response -> {stdout, stderr}
//   apply_patch {command: patch text}   -> patch semantics applied in memory, per file:
//                 view "final": synthetic Write {file_path, content: the final file}   (Delete -> content "";
//                               for Add File it is the "+" lines only, so a bare empty line is left out)
//                 view "added": synthetic Write {file_path, content: only the added lines}  (text-assertion guards)
//               a Move checks both the destination (final content) and the source (deleted)
//   mcp__*      passed through unchanged
// Safety guards FAIL CLOSED: a patch the adapter cannot apply, a guard crash, a timeout or unreadable output
// denies the PreToolUse call with a "guard error" reason. Advisory guards fail open, logged.
// The whole run has a deadline (RUN_DEADLINE_MS): a guard that would start after it is not run, and a safety
// guard skipped that way denies the PreToolUse call. Give this hook a Codex timeout above 30 s, so the
// adapter answers before Codex gives up on it (a hook Codex kills does not block anything).
// The adapter log (adapter.log) holds codes, guard names, the tool name and the tool_input key names,
// never payload values.
"use strict";
const fs = require("fs");
const path = require("path");
const { spawnSync } = require("child_process");

// The guards live one folder up, in the shared hooks folder.
const HOOKS_DIR = process.env.CODEX_ADAPTER_HOOKS_DIR || path.join(__dirname, "..");
const LOG = process.env.CODEX_ADAPTER_LOG || path.join(__dirname, "adapter.log");
const GUARD_TIMEOUT_MS = 8000;
const RUN_DEADLINE_MS = 25000;   // all guards of one call together; keep below the Codex hook timeout

// Safety guards (and the leak detector, advisory). tools: regex on the CODEX tool name. view: how apply_patch is presented.
const GUARDS = [
  { script: "secret-gate.js",          events: ["PreToolUse"],  tools: /^Bash$/,                   safety: true },
  { script: "loop-bound-gate.js",      events: ["PreToolUse"],  tools: /^Bash$/,                   safety: true },
  { script: "webroot-backup-gate.js",  events: ["PreToolUse"],  tools: /^(Bash|apply_patch)$/,     safety: true, view: "final" },
  { script: "context-budget-gate.js",  events: ["PreToolUse"],  tools: /^apply_patch$/,            safety: true, view: "final" },
  { script: "scope-claim-gate.js",     events: ["PreToolUse"],  tools: /^apply_patch$/,            safety: true, view: "added" },
  { script: "secret-leak-detector.js", events: ["PostToolUse"], tools: /.*/,                       safety: false },
  // Discipline reminders and checks (advisory, but a deny from them is still honoured)
  { script: "diagnostic-gate.js",      events: ["UserPromptSubmit"], tools: /.*/,                  safety: false },
  { script: "enumerate-gate.js",       events: ["UserPromptSubmit"], tools: /.*/,                  safety: false },
  { script: "forge-gate.js",           events: ["PreToolUse"],  tools: /^apply_patch$/,            safety: false, view: "final" },
  { script: "container-read-gate.js",  events: ["PreToolUse"],  tools: /^apply_patch$/,            safety: false, view: "final" },
  { script: "premise-freshness-gate.js",events: ["PreToolUse"], tools: /^apply_patch$/,            safety: false, view: "added" },
  { script: "options-gate.js",         events: ["PreToolUse"],  tools: /^request_user_input(_async)?$/, safety: false },
  { script: "absence-gate.js",         events: ["PostToolUse"], tools: /^Bash$/,                   safety: false },
  { script: "review-reminder.js",      events: ["PostToolUse"], tools: /^(Bash|apply_patch)$/,     safety: false },
  // Reads the compatibility transcript kept by journal.js
  { script: "memory-gate.js",          events: ["Stop"],        tools: /.*/,                       safety: false },
];

const journal = require("./journal");

// Paths named in a patch, without applying it (PostToolUse: the patch has already been applied).
function patchPaths(text, cwd) {
  const out = [];
  for (const op of parsePatch(text)) {
    out.push(resolvePath(op.moveTo || op.path, cwd));
    if (op.moveTo) out.push(resolvePath(op.path, cwd));
  }
  return out;
}

function log(code, detail) {
  try {
    fs.appendFileSync(LOG, JSON.stringify({ ts: new Date().toISOString(), code, detail }) + "\n");
  } catch (e) { /* best effort */ }
}

// ---------------------------------------------------------------- apply_patch semantics
class PatchError extends Error {}

function parsePatch(text) {
  const lines = text.replace(/\r\n/g, "\n").split("\n");
  let i = 0;
  while (i < lines.length && lines[i].trim() === "") i++;
  if (lines[i] !== "*** Begin Patch") throw new PatchError("E_NO_BEGIN");
  i++;
  const ops = [];
  let cur = null;
  for (; i < lines.length; i++) {
    const l = lines[i];
    if (l === "*** End Patch") { cur = null; return ops; }
    let m;
    if ((m = /^\*\*\* Add File: (.+)$/.exec(l))) { cur = { kind: "add", path: m[1].trim(), added: [] }; ops.push(cur); continue; }
    if ((m = /^\*\*\* Delete File: (.+)$/.exec(l))) { cur = { kind: "delete", path: m[1].trim() }; ops.push(cur); continue; }
    if ((m = /^\*\*\* Update File: (.+)$/.exec(l))) { cur = { kind: "update", path: m[1].trim(), moveTo: null, hunks: [] }; ops.push(cur); continue; }
    if (!cur) throw new PatchError("E_LINE_OUTSIDE_FILE");
    if ((m = /^\*\*\* Move to: (.+)$/.exec(l))) {
      if (cur.kind !== "update") throw new PatchError("E_MOVE_NOT_UPDATE");
      cur.moveTo = m[1].trim(); continue;
    }
    if (l === "*** End of File") continue;
    if (cur.kind === "add") {
      // A blank line inside an Add File body would otherwise be rejected (E_ADD_LINE, fail-closed).
      // A fully empty line carries no content; skip it rather than block a patch Codex itself may accept.
      if (l === "") continue;
      if (!l.startsWith("+")) throw new PatchError("E_ADD_LINE");
      cur.added.push(l.slice(1)); continue;
    }
    if (cur.kind === "delete") throw new PatchError("E_DELETE_BODY");
    if (l.startsWith("@@")) { cur.hunks.push({ lines: [] }); continue; }
    if (!cur.hunks.length) cur.hunks.push({ lines: [] });
    const c = l.charAt(0);
    if (c === " " || c === "-" || c === "+") cur.hunks[cur.hunks.length - 1].lines.push({ c, t: l.slice(1) });
    else if (l === "") cur.hunks[cur.hunks.length - 1].lines.push({ c: " ", t: "" });
    else throw new PatchError("E_HUNK_LINE");
  }
  throw new PatchError("E_NO_END");
}

function resolvePath(p, cwd) {
  return path.isAbsolute(p) ? path.normalize(p) : path.resolve(cwd || process.cwd(), p);
}

// A file an Update hunk names is read synchronously, so a network path or a huge file could stall the
// adapter past the Codex timeout (and a killed hook blocks nothing). Such a file is refused with a
// PatchError instead, which denies the call like any patch the adapter cannot apply.
const MAX_UPDATE_FILE_BYTES = 16 * 1024 * 1024;

function readText(abs) {
  // UNC / network paths (\\server\share or //server/share); a \\?\C:\ local long path is allowed.
  if (/^[\\/]{2}/.test(abs) && !/^[\\/]{2}\?[\\/][A-Za-z]:/.test(abs)) throw new PatchError("E_UPDATE_NETWORK_PATH");
  if (fs.statSync(abs).size > MAX_UPDATE_FILE_BYTES) throw new PatchError("E_UPDATE_FILE_TOO_LARGE");
  return fs.readFileSync(abs, "utf8");
}

// Returns {finalText, addedLines}; throws PatchError when the hunks do not match the file.
function applyUpdate(oldText, hunks) {
  const crlf = /\r\n/.test(oldText);
  const endsNl = /\n$/.test(oldText);
  const lines = oldText.replace(/\r\n/g, "\n").split("\n");
  if (endsNl) lines.pop();
  const out = [];
  const added = [];
  let pos = 0;
  for (const h of hunks) {
    const before = h.lines.filter((x) => x.c !== "+").map((x) => x.t);
    let at = -1;
    if (before.length === 0) at = lines.length;
    else {
      for (let k = pos; k + before.length <= lines.length; k++) {
        let ok = true;
        for (let j = 0; j < before.length; j++) if (lines[k + j] !== before[j]) { ok = false; break; }
        if (ok) { at = k; break; }
      }
      if (at < 0) {
        // tolerate trailing-whitespace differences, as patch tools commonly do
        for (let k = pos; k + before.length <= lines.length; k++) {
          let ok = true;
          for (let j = 0; j < before.length; j++) if (lines[k + j].trimEnd() !== before[j].trimEnd()) { ok = false; break; }
          if (ok) { at = k; break; }
        }
      }
    }
    if (at < 0) throw new PatchError("E_HUNK_NO_MATCH");
    for (let k = pos; k < at; k++) out.push(lines[k]);
    for (const x of h.lines) {
      if (x.c === " ") out.push(x.t);
      else if (x.c === "+") { out.push(x.t); added.push(x.t); }
    }
    pos = at + before.length;
  }
  for (let k = pos; k < lines.length; k++) out.push(lines[k]);
  const eol = crlf ? "\r\n" : "\n";
  return { finalText: out.join(eol) + (endsNl ? eol : ""), addedLines: added };
}

// -> [{file_path, final, added}] ; final === null means the file is removed
function patchToFiles(text, cwd) {
  const files = [];
  for (const op of parsePatch(text)) {
    const abs = resolvePath(op.path, cwd);
    if (op.kind === "add") {
      files.push({ file_path: abs, final: op.added.join("\n") + (op.added.length ? "\n" : ""), added: op.added });
    } else if (op.kind === "delete") {
      files.push({ file_path: abs, final: null, added: [] });
    } else {
      let oldText;
      try { oldText = readText(abs); } catch (e) { throw e instanceof PatchError ? e : new PatchError("E_UPDATE_MISSING_FILE"); }
      const r = applyUpdate(oldText, op.hunks);
      if (op.moveTo) {
        files.push({ file_path: resolvePath(op.moveTo, cwd), final: r.finalText, added: r.addedLines });
        files.push({ file_path: abs, final: null, added: [] });
      } else {
        files.push({ file_path: abs, final: r.finalText, added: r.addedLines });
      }
    }
  }
  return files;
}

// ---------------------------------------------------------------- payload translation
function claudePayloads(codex, guard, filesCache) {
  const base = {
    session_id: codex.session_id,
    cwd: codex.cwd,
    hook_event_name: codex.hook_event_name,
    permission_mode: codex.permission_mode,
    source: codex.source,
  };
  base.transcript_path = codex.__journal || null;
  if (codex.hook_event_name === "UserPromptSubmit") return [Object.assign({}, base, { prompt: codex.prompt })];
  if (codex.hook_event_name === "Stop") return [Object.assign({}, base, { stop_hook_active: !!codex.stop_hook_active })];
  const tool = codex.tool_name;
  const ti = codex.tool_input || {};
  if (/^request_user_input(_async)?$/.test(tool || "")) {
    return [Object.assign({}, base, { tool_name: "AskUserQuestion", tool_input: ti })];
  }
  if (tool === "Bash") {
    const p = Object.assign({}, base, { tool_name: "Bash", tool_input: { command: String(ti.command || "") } });
    if (codex.hook_event_name === "PostToolUse") {
      const r = codex.tool_response;
      p.tool_response = typeof r === "string" ? { stdout: r, stderr: "", interrupted: false } : r;
    }
    return [p];
  }
  if (tool === "apply_patch") {
    if (codex.hook_event_name !== "PreToolUse") {
      return patchPaths(String(ti.command || ""), codex.cwd).map((fp) => Object.assign({}, base, {
        tool_name: "Write", tool_input: { file_path: fp }, tool_response: codex.tool_response,
      }));
    }
    const files = filesCache.get();
    return files.map((f) => Object.assign({}, base, {
      tool_name: "Write",
      tool_input: {
        file_path: f.file_path,
        content: guard.view === "added" ? f.added.join("\n") : (f.final === null ? "" : f.final),
      },
    }));
  }
  return [Object.assign({}, base, { tool_name: tool, tool_input: ti, tool_response: codex.tool_response })];
}

// ---------------------------------------------------------------- run one guard on one payload
function runGuard(guard, payload, deadline) {
  const left = deadline === undefined ? GUARD_TIMEOUT_MS : deadline - Date.now();
  if (left <= 0) return { kind: "error", code: "E_DEADLINE" };
  const r = spawnSync(process.execPath, [path.join(HOOKS_DIR, guard.script)], {
    input: JSON.stringify(payload), encoding: "utf8", timeout: Math.min(GUARD_TIMEOUT_MS, left), windowsHide: true,
    env: Object.assign({}, process.env, { CODEX_ADAPTER_GUARD: "1" }),   // tells a guard it runs for Codex
  });
  if (r.error || r.status === null) return { kind: "error", code: r.error && r.error.code === "ETIMEDOUT" ? "E_TIMEOUT" : "E_SPAWN" };
  if (r.status === 2) return { kind: "deny", reason: (r.stderr || "").trim() || guard.script + " blocked this call" };
  const out = (r.stdout || "").trim();
  if (r.status !== 0) return { kind: "error", code: "E_EXIT_" + r.status };
  if (!out) return { kind: "allow" };
  let j;
  try { j = JSON.parse(out); } catch (e) { j = undefined; }
  if (j === null || typeof j !== "object" || Array.isArray(j)) {
    // Plain text from a SAFETY guard is not a decision. Treat it as an error
    // (main() then denies a PreToolUse call). Plain text stays advisory context only for advisory guards.
    return guard.safety ? { kind: "error", code: "E_BAD_OUTPUT" } : { kind: "context", text: out };
  }
  const hso = (j.hookSpecificOutput && typeof j.hookSpecificOutput === "object") ? j.hookSpecificOutput : {};
  if (hso.permissionDecision === "deny" || j.decision === "block") {
    return { kind: "deny", reason: hso.permissionDecisionReason || j.reason || guard.script + " blocked this call" };
  }
  // Same class as E_BAD_OUTPUT: a safety guard answering with something Codex cannot honour here ("ask",
  // a rewrite, continue:false) must not silently become an allow.
  const pd = hso.permissionDecision;
  if (guard.safety && ((pd !== undefined && pd !== "allow") || hso.updatedInput || j.continue === false)) {
    return { kind: "error", code: "E_UNSUPPORTED_DECISION" };
  }
  if (hso.updatedInput) log("W_DROPPED_UPDATED_INPUT", guard.script);
  if (hso.additionalContext || j.systemMessage) {
    return { kind: "context", text: String(hso.additionalContext || j.systemMessage) };
  }
  return { kind: "allow" };
}

// ---------------------------------------------------------------- main
// Record the event in the compatibility transcript BEFORE the guards read it. A journal failure is logged and
// never blocks Codex; the transcript guards then behave as Claude's do on a missing transcript.
function recordJournal(event, codex) {
  const s = codex.session_id;
  const ti = codex.tool_input || {};
  try {
    if (event === "UserPromptSubmit") return journal.userPrompt(s, codex.prompt || "");
    if (event === "Stop") return journal.assistantText(s, codex.last_assistant_message);
    if (event === "PreToolUse") {
      if (codex.tool_name === "apply_patch") {
        let paths = [];
        try { paths = patchPaths(String(ti.command || ""), codex.cwd); } catch (e) { paths = []; }
        let p = journal.journalPath(s);
        for (const fp of paths) p = journal.toolUse(s, "Write", { file_path: fp });
        return p;
      }
      return journal.toolUse(s, codex.tool_name || "unknown", codex.tool_name === "Bash" ? { command: ti.command } : ti);
    }
    if (event === "PostToolUse") return journal.toolResult(s, codex.tool_response);
  } catch (e) {
    // Error code only: a message can hold a file path.
    const code = (e && e.code) || (e && /^E_[A-Z_]+$/.test(String(e.message)) ? e.message : "E_UNKNOWN");
    log("E_JOURNAL", event + ":" + String(code).slice(0, 40));
  }
  return journal.journalPath(s);
}

function main(event, codex) {
  codex.__journal = recordJournal(event, codex);
  const tool = codex.tool_name || "";
  const guards = GUARDS.filter((g) => g.events.includes(event) && g.tools.test(tool));
  const deadline = Date.now() + RUN_DEADLINE_MS;
  const denies = [];
  const context = [];
  let cache = null;
  const filesCache = {
    get() {
      if (cache === null) cache = patchToFiles(String((codex.tool_input || {}).command || ""), codex.cwd);
      return cache;
    },
  };
  for (const g of guards) {
    let payloads;
    try {
      payloads = claudePayloads(codex, g, filesCache);
    } catch (e) {
      const code = e instanceof PatchError ? e.message : "E_TRANSLATE";
      log(code, g.script);
      if (g.safety && event === "PreToolUse") denies.push("Codex hook adapter could not read this patch (" + code + "), so the " + g.script + " safety check could not run. Split the patch or make the edit a different way.");
      continue;
    }
    for (const p of payloads) {
      const res = runGuard(g, p, deadline);
      if (res.kind === "deny") denies.push(res.reason);
      else if (res.kind === "context") { if (res.text) context.push(res.text); }
      else if (res.kind === "error") {
        log(res.code, g.script);
        if (g.safety && event === "PreToolUse") denies.push("Safety check " + g.script + " failed to run (" + res.code + "), so this call is blocked. Retry; if it repeats, tell the user.");
      }
    }
  }
  if (event === "PreToolUse" && denies.length) {
    return { hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: "deny", permissionDecisionReason: denies.join("\n\n") } };
  }
  if (event === "Stop" && denies.length) {
    // Stop "block" makes Codex continue the turn with the reason as a user-style prompt: remember it so the
    // journal never records that continuation as the user speaking.
    const reason = denies.join("\n\n");
    try { journal.markContinuation(codex.session_id, reason); } catch (e) { log("E_JOURNAL", "Stop:mark"); }
    return { decision: "block", reason };
  }
  if (event === "UserPromptSubmit" && denies.length) {
    return { decision: "block", reason: denies.join("\n\n") };
  }
  // PostToolUse cannot undo a call that already ran, so a guard's deny there (for example the leak
  // detector's "output NOT checked" notice) is passed on as context instead of being dropped.
  if (event === "PostToolUse" && denies.length) context.unshift(...denies);
  if (context.length) {
    return { hookSpecificOutput: { hookEventName: event, additionalContext: context.join("\n\n") } };
  }
  return null;
}

if (require.main === module) {
  const event = process.argv[2] || "";
  let raw = "";
  process.stdin.setEncoding("utf8");
  process.stdin.on("data", (c) => { raw += c; });
  process.stdin.on("end", () => {
    let codex;
    try {
      codex = JSON.parse(raw || "{}");
      // Valid JSON that is not an object (null, a number, an array) is as unreadable as broken JSON.
      if (codex === null || typeof codex !== "object" || Array.isArray(codex)) throw new Error("E_NOT_OBJECT");
    } catch (e) {
      log("E_BAD_JSON", event);
      if (event === "PreToolUse") {
        process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: "deny", permissionDecisionReason: "Codex hook adapter received unreadable input, so safety checks could not run." } }));
      }
      process.exit(0);
    }
    let out = null;
    try { out = main(event, codex); } catch (e) {
      log("E_ADAPTER", event);
      if (event === "PreToolUse") out = { hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: "deny", permissionDecisionReason: "Codex hook adapter failed, so safety checks could not run." } };
    }
    // One audit line per invocation (event + outcome only, no payload): proves Codex actually invoked the
    // adapter. Without it, "not invoked" looks the same as "invoked and allowed".
    // The tool name and the tool_input KEY NAMES (never values) are logged too, so a tool route the
    // guards do not match shows up as its real name.
    const hso = out && out.hookSpecificOutput;
    const verdict = (hso && hso.permissionDecision === "deny") || (out && out.decision === "block") ? "deny" :
      (hso && hso.additionalContext) ? "context" : "allow";
    let shape = "";
    if (event === "PreToolUse" || event === "PostToolUse") {
      const ti = codex.tool_input;
      const keys = ti && typeof ti === "object" && !Array.isArray(ti) ? Object.keys(ti).sort().join(",") : typeof ti;
      shape = ":" + String(codex.tool_name || "?").slice(0, 80) + ":" + keys.slice(0, 80);
    }
    log("RUN", event + ":" + verdict + shape);
    if (out) process.stdout.write(JSON.stringify(out));
    // Capture the finished turn to long-term memory (codex-capture.js), not when a Stop guard just made the turn continue.
    if (event === "Stop" && !(out && out.decision === "block") && !process.env.CODEX_ADAPTER_NO_CAPTURE) {
      let prompt = "";
      try { prompt = journal.lastHumanPrompt(codex.session_id); } catch (e) { prompt = ""; }
      // codex-capture needs the memory-capture setup (see its header). Without it, require throws here
      // synchronously; log that and exit cleanly. Set CODEX_ADAPTER_NO_CAPTURE to skip capture entirely.
      let capture;
      try { capture = require("./codex-capture").capture; } catch (e) { log("CAPTURE", "E_NO_SETUP"); process.exit(0); }
      capture({ prompt, reply: codex.last_assistant_message, cwd: codex.cwd })
        .then((code) => { log("CAPTURE", code); process.exit(0); })
        .catch(() => { log("CAPTURE", "E_CAPTURE"); process.exit(0); });
      return;
    }
    process.exit(0);
  });
}

module.exports = { parsePatch, applyUpdate, patchToFiles, claudePayloads, main, GUARDS, PatchError };
