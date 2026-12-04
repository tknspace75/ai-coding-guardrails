#!/usr/bin/env node
/**
 * Claude Code Stop Capture Hook
 *
 * Closes the gap left by capturing only on PostToolUse: a PURE-CONVERSATION turn
 * (a strategic/brainstorm exchange with NO tool use) never triggers PostToolUse,
 * so PostToolUse alone never captures it. This hook fires on the Stop event (turn complete)
 * and captures that complete turn -- BUT ONLY IF NO TOOL RAN in it. If a tool ran,
 * PostToolUse already captured the turn, so this hook SKIPS to avoid near-duplicate
 * memories. The proven PostToolUse path is left completely untouched.
 *
 * Trigger: Stop (main agent finished responding)
 * Input: JSON via stdin with transcript_path + cwd
 *
 * Built on mcp-memory-service's auto-capture-hook.js (v10.61.0, Apache-2.0); this file is a changed
 * version of that work. License and NOTICE: ../patches/LICENSE-mcp-memory-service and
 * ../patches/NOTICE-mcp-memory-service.
 * It does not run on its own: it needs mcp-memory-service's hook files (core/auto-capture-hook.js and
 * utilities/auto-capture-patterns.js, which are not in this repo) installed next to it.
 *
 * @module stop-capture-hook
 * @version 1.0.0
 */

'use strict';

const fs = require('fs').promises;

// Reuse the proven PostToolUse machinery -- do NOT re-implement it.
const { loadConfig, parseTranscript, storeMemory, captureOverrides } = require('./auto-capture-hook');
const {
    detectPatterns,
    isLowValueCapture,
    generateTags,
    truncateContent,
    extractProjectName
} = require('../utilities/auto-capture-patterns');
const { enqueueCapture, drainQueue, queueSize, QUEUE_FILE } = require('../utilities/capture-queue');
const { redactSecrets } = require('../utilities/secret-redactor');
const MT = require('../utilities/machine-text');
const { isNoCaptureChat } = require('../utilities/no-capture');

/**
 * Read input from stdin (mirrors auto-capture-hook's reader).
 */
async function readStdin() {
    return new Promise((resolve) => {
        let data = '';
        const timeout = setTimeout(() => resolve(data || '{}'), 1000);
        process.stdin.setEncoding('utf8');
        process.stdin.on('data', chunk => data += chunk);
        process.stdin.on('end', () => { clearTimeout(timeout); resolve(data); });
        process.stdin.on('error', () => { clearTimeout(timeout); resolve(data || '{}'); });
        process.stdin.resume();
    });
}

/**
 * Did a tool run in the just-finished turn?
 *
 * Walks the JSONL transcript BACKWARD to the start of the turn with the gates' shared walk
 * (utilities/machine-text.js lastTurnPrompt) and notes any tool call on the way. A walk that stops at
 * ANY user-slot text would cut the turn short when a helper's report or a background-task notice lands
 * mid-turn: a tool turn would look tool-free, and this hook would save a second copy of what PostToolUse
 * saved. Request copies (lines that repeat old tool calls) and helper-agent lines are skipped by that
 * walk. It matches text the Claude Code app inserts; it can change between versions.
 *
 * Returns true if a tool ran this turn (=> PostToolUse owns it, we skip).
 * Fails safe to `false` (let the capture-flow decide) on any read/parse trouble.
 *
 * @param {string} transcriptPath
 * @returns {Promise<boolean>}
 */
async function lastTurnUsedTool(transcriptPath) {
    let raw;
    try {
        raw = await fs.readFile(transcriptPath, 'utf8');
    } catch {
        return false;
    }
    let toolSeen = false;
    MT.lastTurnPrompt(raw.split(/\r?\n/), (content) => {
        if (content.some(b => b && typeof b === 'object' && b.type === 'tool_use')) toolSeen = true;
    });
    return toolSeen;
}

/**
 * Best-effort flush of any queued captures (mirrors auto-capture-hook).
 */
async function maybeDrainQueue(config) {
    if (queueSize() > 0) {
        const drained = await drainQueue(config.memoryService, {
            log: config.autoCapture.debugMode ? console.log : undefined
        });
        if (drained.stored > 0) {
            console.error(`[stop-capture] Flushed ${drained.stored} queued capture(s); ${drained.remaining} remaining.`);
        }
    }
}

async function main() {
    try {
        const config = await loadConfig();
        if (!config.autoCapture.enabled) process.exit(0);

        const stdinData = await readStdin();
        let input = {};
        try { input = JSON.parse(stdinData); } catch { process.exit(0); }

        const transcriptPath = input.transcript_path || input.transcriptPath;
        const cwd = input.cwd || process.cwd();
        if (!transcriptPath) process.exit(0);
        // Never capture chats from a no-capture folder (see utilities/no-capture.js)
        if (isNoCaptureChat({ cwd, transcriptPath })) process.exit(0);

        // If a tool ran this turn, PostToolUse already captured it -> skip (no near-dup).
        if (await lastTurnUsedTool(transcriptPath)) {
            if (config.autoCapture.debugMode) {
                console.log('[stop-capture] Tool ran this turn -> PostToolUse owns it; skipping');
            }
            process.exit(0);
        }

        const transcript = await parseTranscript(transcriptPath);
        if (!transcript) process.exit(0);

        const overrides = captureOverrides(transcript);
        if (overrides.forceSkip) process.exit(0);

        // Same harness-junk filter as PostToolUse (an explicit #remember still wins).
        if (!overrides.forceRemember && isLowValueCapture(transcript.userMessage)) {
            await maybeDrainQueue(config);
            process.exit(0);
        }

        // Mask secret-shaped strings before anything else touches the text (same rule and
        // reasons as auto-capture-hook.js). Fail CLOSED: nothing stored, nothing queued.
        let content;
        try {
            content = redactSecrets(transcript.combined, {
                literals: [config.memoryService?.http?.apiKey, config.memoryService?.apiKey],  // new and old config layouts
            });
        } catch (redactError) {
            console.error(`[stop-capture] ERROR: secret redaction failed (${(redactError && redactError.name) || 'Error'}). Capture skipped: nothing stored, nothing queued.`);
            process.exit(1);
        }

        let detection;
        if (overrides.forceRemember) {
            detection = { isValuable: true, memoryType: 'Context', matchedPattern: 'user-override', confidence: 1.0 };
        } else {
            detection = detectPatterns(content, {
                minLength: config.autoCapture.minLength,
                enabledPatterns: config.autoCapture.patterns,
                debugMode: config.autoCapture.debugMode
            });
        }

        if (!detection.isValuable) {
            await maybeDrainQueue(config);
            process.exit(0);
        }

        const truncatedContent = truncateContent(content, config.autoCapture.maxLength);
        const projectName = extractProjectName(cwd);
        const tags = generateTags(detection, projectName);
        tags.push('stop-capture'); // distinguish conversation-turn captures from PostToolUse ones

        try {
            await storeMemory(config, truncatedContent, detection.memoryType, tags);
        } catch (storeError) {
            // FAIL-CLOSED: do not drop a capture silently: spool it locally, and if that also fails, say so loudly.
            try {
                enqueueCapture({
                    content: truncatedContent,
                    memory_type: detection.memoryType,
                    tags,
                    metadata: { source: 'stop-capture', hook: 'Stop', captured_at: new Date().toISOString() }
                });
                console.error(`[stop-capture] WARNING: memory service unreachable (${redactSecrets(String((storeError && storeError.message) || storeError)).slice(0, 200)}). Capture queued to ${QUEUE_FILE} (${queueSize()} pending).`);
                process.exit(1);
            } catch (queueError) {
                console.error(`[stop-capture] CRITICAL: store failed (${redactSecrets(String((storeError && storeError.message) || storeError)).slice(0, 200)}) AND queue write failed (${redactSecrets(String((queueError && queueError.message) || queueError)).slice(0, 200)}) - THIS CAPTURE WAS LOST.`);
                // Exit 2 makes Claude continue with this warning. If this Stop already follows such a
                // continuation (stop_hook_active), warn only (exit 1) so a lasting failure cannot loop.
                process.exit(input.stop_hook_active ? 1 : 2);
            }
        }

        await maybeDrainQueue(config);
        process.exit(0);
    } catch (error) {
        // A parse error message can quote the config or input (which may hold a key): name only.
        // Anything else is masked like the other error paths.
        let detail = (error && error.name) || 'Error';
        if (!(error instanceof SyntaxError)) {
            try { detail = redactSecrets(String((error && error.message) || error)).slice(0, 200); } catch { /* keep the name */ }
        }
        console.error('[stop-capture] Error:', detail);
        process.exit(1);
    }
}

if (require.main === module) {
    main();
}

module.exports = { main, lastTurnUsedTool };
