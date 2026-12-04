// Folders whose chats are never auto-captured into long-term memory (mcp-memory-service; the path
// below is an example: list your own private folders). Used by every automatic capture path: core/auto-capture-hook.js (PostToolUse) and
// core/session-end.js (SessionEnd) (mcp-memory-service hooks, not in this repo; changed by
// patches/mcp-memory-service-hooks.patch), core/stop-capture-hook.js (Stop) and codex/codex-capture.js (Codex Stop).
// A chat is skipped when its working folder is one of these folders or inside one, OR when its Claude Code chat
// record lives in that folder's project record folder (so a chat that later changes folder with cd stays skipped).
// The record-folder match is lossy: the folder name turns every non-letter, non-digit into '-', so it can also skip
// sibling folders whose names share the prefix (C:\work\private-notes, C:\work.private). That errs toward skipping.
// Deliberate saves (memory_store) are not affected; the folder's CLAUDE.md governs those.
'use strict';
const path = require('path');

const NO_CAPTURE_DIRS = ['C:\\work\\private'];

function norm(p) {
    let s = String(p || '').trim().replace(/\//g, '\\').toLowerCase();
    while (s.length > 3 && s.endsWith('\\')) s = s.slice(0, -1);
    return s;
}

// Claude Code names a chat's record folder from its starting folder: every character that is not a letter or
// digit becomes '-' (C:\work\notes -> C--work-notes). This matches how the Claude Code app names the folder; it
// can change between versions. Both sides are lowercased here, so the match ignores case (c--work-notes).
function recordKey(dir) {
    return dir.replace(/[^A-Za-z0-9]/g, '-').toLowerCase();
}

// The chat's project record folder: the path part right after "projects" (a helper agent's record sits deeper, in
// <project>\<session>\subagents\), else the record file's parent folder.
function recordFolder(transcriptPath) {
    if (!transcriptPath) return '';
    const parts = String(transcriptPath).split(/[\\/]+/);
    const i = parts.map(p => p.toLowerCase()).lastIndexOf('projects');
    if (i >= 0 && i + 1 < parts.length - 1) return parts[i + 1].toLowerCase();
    return path.basename(path.dirname(String(transcriptPath))).toLowerCase();
}

function isNoCaptureChat({ cwd, transcriptPath } = {}) {
    const c = norm(cwd);
    const folder = recordFolder(transcriptPath);
    for (const d of NO_CAPTURE_DIRS) {
        const nd = norm(d);
        if (c && (c === nd || c.startsWith(nd + '\\'))) return true;
        const key = recordKey(d);
        if (folder && (folder === key || folder.startsWith(key + '-'))) return true;
    }
    return false;
}

module.exports = { NO_CAPTURE_DIRS, isNoCaptureChat };
