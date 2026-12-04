// Compatibility transcript for the Codex adapter (codex-adapter.js).
// Codex's own transcript is not Claude's format, so the adapter keeps a Claude-shaped JSONL per Codex session and
// passes ITS path as transcript_path to Claude's unchanged transcript-reading guards and capture code.
//
// Lines written (each one JSON object, Claude envelope shape):
// (The envelope matches text the Claude Code app inserts; it can change between versions.)
//   human prompt   {"message":{"role":"user","content":[{"type":"text","text":...}]}}         (UserPromptSubmit)
//   continuation   same, plus "isSidechain":true when the prompt is a Stop-hook continuation, never a human
//   tool call      {"message":{"role":"assistant","content":[{"type":"tool_use","name":...,"input":...}]}}
//   tool result    {"message":{"role":"user","content":[{"type":"tool_result","content":[{"type":"text",...}]}]}}
//   reply          {"message":{"role":"assistant","content":[{"type":"text","text":...}]}}         (Stop)
// Every text goes through Claude's secret redactor first (fail closed: nothing written if the redactor fails),
// is capped per line, and the file keeps only its newest part (cut to 8 MB once it passes 16 MB). Journal and
// state files untouched for MAX_AGE_MS (30 days) are deleted, checked once per adapter run.
// Location: CODEX_HOOK_STATE_DIR if set, else %LOCALAPPDATA%\codex-hook-state (by default a non-roaming local
// folder; point CODEX_HOOK_STATE_DIR elsewhere if your backup or sync covers it). Appends are single appendFileSync calls of one line; the state file is replaced
// atomically (temp + rename).
"use strict";
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

const DIR = process.env.CODEX_HOOK_STATE_DIR
  || path.join(process.env.LOCALAPPDATA || path.join(require("os").homedir(), "AppData", "Local"), "codex-hook-state");
const MAX_TEXT = 64 * 1024;
const MAX_FILE = 16 * 1024 * 1024;
const KEEP_FILE = 8 * 1024 * 1024;
const MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;

let redact = null;
try { redact = require(path.join(__dirname, "..", "utilities", "secret-redactor.js")).redactSecrets; } catch (e) { redact = null; }

function sid(sessionId) {
  return crypto.createHash("sha256").update(String(sessionId || "no-session")).digest("hex").slice(0, 16);
}
function journalPath(sessionId) { return path.join(DIR, sid(sessionId) + ".jsonl"); }
function statePath(sessionId) { return path.join(DIR, sid(sessionId) + ".state.json"); }

function clean(text) {
  if (typeof text !== "string") text = text === undefined || text === null ? "" : JSON.stringify(text);
  if (!redact) throw new Error("E_NO_REDACTOR");
  const r = redact(text);
  if (typeof r !== "string") throw new Error("E_REDACTOR_OUTPUT");
  return r.length > MAX_TEXT ? r.slice(0, MAX_TEXT) + "\n[...truncated]" : r;
}

function cleanValue(v, depth) {
  if (depth > 5) return "...";
  if (typeof v === "string") return clean(v);
  if (Array.isArray(v)) return v.slice(0, 50).map((x) => cleanValue(x, depth + 1));
  if (v && typeof v === "object") {
    const o = {};
    for (const k of Object.keys(v)) o[k] = cleanValue(v[k], depth + 1);
    return o;
  }
  return v;
}

function rotate(p) {
  try {
    const st = fs.statSync(p);
    if (st.size <= MAX_FILE) return;
    const fd = fs.openSync(p, "r");
    const buf = Buffer.alloc(KEEP_FILE);
    try { fs.readSync(fd, buf, 0, KEEP_FILE, st.size - KEEP_FILE); } finally { fs.closeSync(fd); }
    const s = buf.toString("utf8");
    const tail = s.slice(s.indexOf("\n") + 1);
    const tmp = p + ".tmp-" + process.pid;
    fs.writeFileSync(tmp, tail);
    fs.renameSync(tmp, p);
  } catch (e) { /* missing file or race: the next append recreates it */ }
}

// Delete this folder's journal, state and leftover temp files untouched for MAX_AGE_MS. Once per process,
// best effort; only names this module writes are touched.
let pruned = false;
function pruneOld() {
  if (pruned) return;
  pruned = true;
  try {
    const now = Date.now();
    for (const name of fs.readdirSync(DIR)) {
      if (!/^[0-9a-f]{16}\.(jsonl|state\.json)(\.tmp-[0-9-]+)?$/.test(name)) continue;
      const p = path.join(DIR, name);
      try { if (now - fs.statSync(p).mtimeMs > MAX_AGE_MS) fs.unlinkSync(p); } catch (e) { /* gone or in use */ }
    }
  } catch (e) { /* unreadable folder: try again next run */ }
}

function append(sessionId, obj) {
  fs.mkdirSync(DIR, { recursive: true });
  pruneOld();
  const p = journalPath(sessionId);
  fs.appendFileSync(p, JSON.stringify(obj) + "\n", "utf8");
  rotate(p);
  return p;
}

function readState(sessionId) {
  try { return JSON.parse(fs.readFileSync(statePath(sessionId), "utf8")); } catch (e) { return {}; }
}
function writeState(sessionId, st) {
  fs.mkdirSync(DIR, { recursive: true });
  const p = statePath(sessionId);
  const tmp = p + ".tmp-" + process.pid + "-" + Date.now();
  fs.writeFileSync(tmp, JSON.stringify(st));
  fs.renameSync(tmp, p);
}

function userPrompt(sessionId, prompt) {
  const st = readState(sessionId);
  // A Stop-hook "block" makes Codex continue with the block reason as a user-style prompt. That is NOT the user.
  const continuation = typeof st.pendingContinuation === "string" && String(prompt).trim() === st.pendingContinuation.trim();
  if (continuation) { delete st.pendingContinuation; writeState(sessionId, st); }
  const line = { message: { role: "user", content: [{ type: "text", text: clean(prompt) }] } };
  if (continuation) line.isSidechain = true;
  return append(sessionId, line);
}
function toolUse(sessionId, name, input) {
  return append(sessionId, { message: { role: "assistant", content: [{ type: "tool_use", name: String(name), input: cleanValue(input || {}, 0) }] } });
}
function toolResult(sessionId, response) {
  return append(sessionId, { message: { role: "user", content: [{ type: "tool_result", content: [{ type: "text", text: clean(response) }] }] } });
}
function assistantText(sessionId, text) {
  if (typeof text !== "string" || !text) return journalPath(sessionId);
  return append(sessionId, { message: { role: "assistant", content: [{ type: "text", text: clean(text) }] } });
}
function markContinuation(sessionId, reason) {
  const st = readState(sessionId);
  st.pendingContinuation = String(reason || "");
  writeState(sessionId, st);
}

// The last prompt the human typed (Stop-hook continuations skipped), for capturing the just-finished turn.
function lastHumanPrompt(sessionId) {
  let raw = "";
  try { raw = fs.readFileSync(journalPath(sessionId), "utf8"); } catch (e) { return ""; }
  const lines = raw.split("\n");
  for (let i = lines.length - 1; i >= 0; i--) {
    let e;
    try { e = JSON.parse(lines[i]); } catch (x) { continue; }
    if (e.isSidechain) continue;
    const m = e.message || {};
    if (m.role === "user" && Array.isArray(m.content) && m.content.some((b) => b.type === "text")) {
      return m.content.filter((b) => b.type === "text").map((b) => b.text).join("\n");
    }
  }
  return "";
}

module.exports = { DIR, journalPath, statePath, userPrompt, toolUse, toolResult, assistantText, markContinuation,
  lastHumanPrompt, readState, writeState, sid };
