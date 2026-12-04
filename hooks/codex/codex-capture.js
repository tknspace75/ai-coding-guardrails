// Automatic long-term memory capture for Codex, the counterpart of Claude's core\stop-capture-hook.js.
// Needs the memory-capture setup: mcp-memory-service's claude-hooks (v10.61.0) with
// patches/mcp-memory-service-hooks.patch applied (core/auto-capture-hook, utilities/auto-capture-patterns and
// utilities/memory-client come from there), plus this repo's utilities beside them.
// Parts follow that project's auto-capture-hook.js (Apache-2.0); license and NOTICE: ../patches/LICENSE-mcp-memory-service
// and ../patches/NOTICE-mcp-memory-service.
// Called by codex-adapter.js on Codex's Stop event with {prompt, reply, cwd}. It reuses Claude's own capture
// machinery unchanged (config, override and low-value filters, pattern detection, secret redaction, the memory
// client and the fail-closed local queue), so both assistants capture by the same rules.
// Differences from Claude, on purpose: Codex's PostToolUse has no assistant text, so Codex captures EVERY turn
// at Stop (Claude splits tool turns to PostToolUse); tags carry source:codex and metadata.source = "codex"
// so the two sources stay apart; a missing reply is never invented (nothing stored).
"use strict";

const HOOKS = require("path").join(__dirname, ".."); // the shared hooks folder
const { loadConfig } = require(HOOKS + "/core/auto-capture-hook");
const P = require(HOOKS + "/utilities/auto-capture-patterns");
const { enqueueCapture, drainQueue, queueSize } = require(HOOKS + "/utilities/capture-queue");
const { redactSecrets } = require(HOOKS + "/utilities/secret-redactor");
const { MemoryClient } = require(HOOKS + "/utilities/memory-client");
const { isNoCaptureChat } = require(HOOKS + "/utilities/no-capture");

async function store(config, content, memoryType, tags) {
  const client = new MemoryClient({
    protocol: "auto",
    preferredProtocol: "http",
    http: { endpoint: config.memoryService.http.endpoint, apiKey: config.memoryService.http.apiKey },
  });
  await client.connect();
  let result;
  try {
    result = await client.storeMemory(content, {
      tags,
      memoryType,
      metadata: { source: "codex", hook: "Stop", captured_at: new Date().toISOString() },
    });
  } finally {
    await client.disconnect();
  }
  if (!result.success && !/duplicate content/i.test(result.message || "")) {
    throw new Error(result.error || result.message || "storeMemory returned success=false");
  }
  return result;
}

// Returns a short status code (never content) for the adapter log.
async function capture({ prompt, reply, cwd }) {
  const config = await loadConfig();
  if (!config.autoCapture.enabled) return "SKIP_DISABLED";
  if (isNoCaptureChat({ cwd: cwd || process.cwd() })) return "SKIP_NO_CAPTURE_FOLDER"; // see utilities/no-capture.js
  if (typeof reply !== "string" || !reply.trim()) return "SKIP_NO_REPLY";
  const userMessage = P.cleanHarnessText(typeof prompt === "string" ? prompt : ""); // same cleaning as Claude
  const overrides = P.hasUserOverride(userMessage);
  if (overrides.forceSkip) return "SKIP_USER";
  if (!overrides.forceRemember && P.isLowValueCapture(userMessage)) return "SKIP_LOW_VALUE";
  let content;
  try {
    content = redactSecrets("User: " + (userMessage || "[no message]") + "\n\nAssistant: " + reply, {
      literals: [config.memoryService && config.memoryService.http && config.memoryService.http.apiKey,
        config.memoryService && config.memoryService.apiKey],
    });
  } catch (e) {
    return "E_REDACT"; // fail closed: nothing stored, nothing queued
  }
  const detection = overrides.forceRemember
    ? { isValuable: true, memoryType: "Context", matchedPattern: "user-override", confidence: 1.0 }
    : P.detectPatterns(content, {
      minLength: config.autoCapture.minLength,
      enabledPatterns: config.autoCapture.patterns,
      debugMode: false,
    });
  if (!detection.isValuable) return "SKIP_NOT_VALUABLE";
  const truncated = P.truncateContent(content, config.autoCapture.maxLength);
  const tags = P.generateTags(detection, P.extractProjectName(cwd || process.cwd()));
  tags.push("source:codex", "stop-capture");
  try {
    await store(config, truncated, detection.memoryType, tags);
  } catch (e) {
    try {
      enqueueCapture({ content: truncated, memory_type: detection.memoryType, tags,
        metadata: { source: "codex", hook: "Stop", captured_at: new Date().toISOString() } });
      return "QUEUED";
    } catch (q) {
      return "E_LOST";
    }
  }
  try { if (queueSize() > 0) await drainQueue(config.memoryService, {}); } catch (e) { /* best effort */ }
  return "STORED";
}

module.exports = { capture };
