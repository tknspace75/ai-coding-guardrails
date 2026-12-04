/**
 * Capture Queue - fail-closed local spool for memory captures.
 *
 * When the memory service is unreachable, hook payloads are appended to
 * the capture queue file instead of being silently dropped. The file is
 * $MEMORY_CAPTURE_QUEUE if set, else ~/.claude/memory-capture/capture-queue.jsonl
 * (in the user's own profile, not a shared folder).
 * On the next successful hook run, queued entries are flushed (drained)
 * back to the memory service. Entries that fail MAX_ATTEMPTS drains, and
 * queue lines that cannot be parsed, are moved to a dead-letter file
 * (never silently discarded).
 *
 * Needs memory-client.js from mcp-memory-service's hooks (not in this repo).
 *
 * Queue entry shape (one JSON object per line):
 *   { queued_at, content, memory_type, tags, metadata, attempts }
 *
 * @module capture-queue
 * @version 1.0.0
 */

'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const { MemoryClient } = require('./memory-client');   // upstream mcp-memory-service hooks utility
const { redactSecrets } = require('./secret-redactor');

const QUEUE_FILE = process.env.MEMORY_CAPTURE_QUEUE ||
    path.join(os.homedir(), '.claude', 'memory-capture', 'capture-queue.jsonl');
const DEAD_FILE = QUEUE_FILE.replace(/\.jsonl$/, '') + '.dead.jsonl';
const LOCK_FILE = QUEUE_FILE + '.lock';
const LOCK_STALE_MS = 120000;             // treat a lock older than 2 min as abandoned
const WRITE_LOCK_FILE = QUEUE_FILE + '.wlock';
const WRITE_LOCK_WAIT_MS = 2000;          // an append waits at most this long for a write in progress
const WRITE_LOCK_STALE_MS = 10000;        // a write lock this old was left by a crashed process
const MAX_DRAIN_PER_RUN = 25;             // keep hook latency bounded
const DRAIN_BUDGET_MS = 15000;            // stop starting new stores after this; 25 x MemoryClient's 20 s request timeout (upstream)
                                          // could pass the timeout set for this hook in settings.json
const MAX_ATTEMPTS = 10;                  // after this many failed drains -> dead-letter file
const MAX_QUEUE_BYTES = 50 * 1024 * 1024; // 50 MB hard cap - enqueue throws beyond this

/**
 * Append one capture payload to the queue file.
 * THROWS on failure - the caller MUST surface the error loudly (fail-closed:
 * a throw here means the capture could not be preserved anywhere).
 * The content is masked by secret-redactor BEFORE the write, so a key is never
 * spooled to disk; if masking throws, nothing is written.
 */
function enqueueCapture(payload) {
    const safePayload = Object.assign({}, payload, { content: redactSecrets(payload.content) });
    fs.mkdirSync(path.dirname(QUEUE_FILE), { recursive: true });

    let size = 0;
    try {
        size = fs.statSync(QUEUE_FILE).size;
    } catch (err) {
        if (err.code !== 'ENOENT') throw err;
    }
    if (size > MAX_QUEUE_BYTES) {
        throw new Error('capture queue exceeds ' + MAX_QUEUE_BYTES + ' bytes; refusing to grow further');
    }

    const entry = Object.assign({ queued_at: new Date().toISOString() }, safePayload);
    withWriteLock(function () {
        fs.appendFileSync(QUEUE_FILE, JSON.stringify(entry) + '\n', 'utf8');
    });
}

/**
 * Short lock around every write to the queue file: an append, and the drain's final re-read and
 * rewrite. Without it, a capture appended between that re-read and the rename would be overwritten.
 * Held for one file write only. THROWS if it stays busy past WRITE_LOCK_WAIT_MS. @private
 */
function withWriteLock(fn) {
    const until = Date.now() + WRITE_LOCK_WAIT_MS;
    for (;;) {
        try {
            fs.writeFileSync(WRITE_LOCK_FILE, String(process.pid), { flag: 'wx' });
            break;
        } catch (err) {
            if (err.code !== 'EEXIST') throw err;
            try {
                if (Date.now() - fs.statSync(WRITE_LOCK_FILE).mtimeMs > WRITE_LOCK_STALE_MS) {
                    fs.unlinkSync(WRITE_LOCK_FILE);   // left by a crashed process
                    continue;
                }
            } catch (statErr) {
                continue;                             // released meanwhile: try again
            }
            if (Date.now() > until) throw new Error('capture queue write lock busy');
            Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 10);   // 10 ms
        }
    }
    try {
        return fn();
    } finally {
        try { fs.unlinkSync(WRITE_LOCK_FILE); } catch (err) { /* already gone */ }
    }
}

/**
 * Number of pending entries in the queue (0 if file missing/unreadable).
 */
function queueSize() {
    try {
        const content = fs.readFileSync(QUEUE_FILE, 'utf8');
        return content.split('\n').filter(function (l) { return l.trim(); }).length;
    } catch (err) {
        return 0;
    }
}

/** Advisory lock so concurrent hook processes do not double-drain. @private */
function acquireLock() {
    try {
        fs.writeFileSync(LOCK_FILE, String(process.pid), { flag: 'wx' });
        return true;
    } catch (err) {
        if (err.code === 'EEXIST') {
            try {
                const age = Date.now() - fs.statSync(LOCK_FILE).mtimeMs;
                if (age > LOCK_STALE_MS) {
                    fs.unlinkSync(LOCK_FILE);
                    fs.writeFileSync(LOCK_FILE, String(process.pid), { flag: 'wx' });
                    return true;
                }
            } catch (raceErr) {
                // Lost the race to another process - fine, it will drain.
            }
        }
        return false;
    }
}

/** @private */
function releaseLock() {
    try { fs.unlinkSync(LOCK_FILE); } catch (err) { /* already gone */ }
}

/**
 * Flush queued captures to the memory service. Never throws.
 *
 * @param {object} memoryServiceConfig - config.memoryService from the mcp-memory-service hooks config.json
 *        (upstream; not in this repo)
 *        (uses .http.endpoint and .http.apiKey)
 * @param {object} [options]
 * @param {number} [options.maxEntries] - max entries to attempt this run
 * @param {number} [options.budgetMs] - stop starting new stores after this many ms (default DRAIN_BUDGET_MS)
 * @param {function} [options.log] - debug logger (default: no-op)
 * @returns {Promise<{attempted:number, stored:number, remaining:number, deadLettered:number, error?:string, skipped?:string}>}
 */
async function drainQueue(memoryServiceConfig, options) {
    const opts = options || {};
    const maxEntries = opts.maxEntries || MAX_DRAIN_PER_RUN;
    const log = opts.log || function () {};

    if (queueSize() === 0) {
        return { attempted: 0, stored: 0, remaining: 0, deadLettered: 0 };
    }
    if (!acquireLock()) {
        return { attempted: 0, stored: 0, remaining: queueSize(), deadLettered: 0, skipped: 'locked' };
    }

    try {
        const snapshot = fs.readFileSync(QUEUE_FILE, 'utf8');
        const entries = [];
        const corrupt = [];
        for (const line of snapshot.split('\n')) {
            if (!line.trim()) continue;
            try {
                entries.push(JSON.parse(line));
            } catch (parseErr) {
                corrupt.push(line); // moved verbatim to the dead-letter file when the queue is rewritten
            }
        }

        const client = new MemoryClient({
            protocol: 'auto',
            preferredProtocol: 'http',
            http: {
                endpoint: memoryServiceConfig.http.endpoint,
                apiKey: memoryServiceConfig.http.apiKey,
            },
        });

        try {
            await client.connect();
        } catch (connectErr) {
            return { attempted: 0, stored: 0, remaining: entries.length, deadLettered: 0, error: 'connect failed: ' + connectErr.message };
        }

        const failed = [];
        let stored = 0;
        let attempted = 0;
        const started = Date.now();
        const budgetMs = opts.budgetMs || DRAIN_BUDGET_MS;
        try {
            for (const entry of entries) {
                if (attempted >= maxEntries || Date.now() - started > budgetMs) {
                    failed.push(entry); // not attempted - no attempts increment
                    continue;
                }
                attempted++;
                try {
                    const result = await client.storeMemory(entry.content, {
                        tags: entry.tags || [],
                        memoryType: entry.memory_type || entry.memoryType || 'Context',
                        metadata: Object.assign({}, entry.metadata || {}, {
                            drained_from_queue: true,
                            queued_at: entry.queued_at,
                        }),
                    });
                    const isDuplicate = result && /duplicate content/i.test(result.message || '');
                    if (result && (result.success || isDuplicate)) {
                        // duplicate = the content is already in the DB (an earlier attempt
                        // actually landed) -- that IS success for drain purposes; without
                        // this, duplicates requeue forever until dead-letter.
                        stored++;
                    } else {
                        failed.push(Object.assign({}, entry, { attempts: (entry.attempts || 0) + 1 }));
                    }
                } catch (storeErr) {
                    failed.push(Object.assign({}, entry, { attempts: (entry.attempts || 0) + 1 }));
                }
            }
        } finally {
            await client.disconnect();
        }

        // Partition: entries past MAX_ATTEMPTS go to the dead-letter file (preserved, not dropped)
        const keep = [];
        const dead = [];
        for (const entry of failed) {
            if ((entry.attempts || 0) >= MAX_ATTEMPTS) {
                dead.push(entry);
            } else {
                keep.push(entry);
            }
        }
        // Unparseable queue lines go there too, verbatim, so nothing is lost when the queue is rewritten.
        const deadLines = dead.map(function (e) { return JSON.stringify(e); }).concat(corrupt);
        // They are written only after the queue rewrite below succeeds, inside the same lock, so a
        // failed rewrite (lock busy) cannot dead-letter the same entries twice.

        // Preserve any entries appended by other processes while we drained. The write lock keeps
        // new appends out between this re-read and the rewrite, so none can be overwritten.
        const tail = withWriteLock(function () {
            let appended = '';
            try {
                const current = fs.readFileSync(QUEUE_FILE, 'utf8');
                if (current.length > snapshot.length) {
                    appended = current.slice(snapshot.length);
                }
            } catch (tailErr) {
                // Queue file vanished - nothing to preserve.
            }

            const remainingLines = keep.map(function (e) { return JSON.stringify(e); });
            const newContent = remainingLines.join('\n') + (remainingLines.length ? '\n' : '') + appended;

            if (newContent.trim()) {
                const tmp = QUEUE_FILE + '.tmp';
                fs.writeFileSync(tmp, newContent, 'utf8');
                fs.renameSync(tmp, QUEUE_FILE);
            } else {
                try { fs.unlinkSync(QUEUE_FILE); } catch (unlinkErr) { /* already gone */ }
            }
            if (deadLines.length > 0) {
                fs.appendFileSync(DEAD_FILE, deadLines.join('\n') + '\n', 'utf8');
            }
            return appended;
        });

        const tailCount = tail ? tail.split('\n').filter(function (l) { return l.trim(); }).length : 0;
        const remaining = keep.length + tailCount;
        const deadLettered = dead.length + corrupt.length;   // corrupt lines included
        log('[capture-queue] drained ' + stored + '/' + attempted + ', ' + remaining + ' remaining, ' + deadLettered + ' dead-lettered');
        return { attempted: attempted, stored: stored, remaining: remaining, deadLettered: deadLettered };
    } catch (err) {
        return { attempted: 0, stored: 0, remaining: queueSize(), deadLettered: 0, error: err.message };
    } finally {
        releaseLock();
    }
}

module.exports = { QUEUE_FILE, DEAD_FILE, enqueueCapture, queueSize, drainQueue };
