// End-to-end runner: the capture hooks must never send or spool a secret.
// Usage: node tests/secret-redactor.e2e.run.js <hooks-root>
// hooks-root must be mcp-memory-service's claude-hooks (v10.61.0) with patches/mcp-memory-service-hooks.patch
// applied and this repo's core/ and utilities/ files copied in: this repo alone does not hold their hooks.
// Without one (the default is this repo's hooks folder), the runner says what is missing and exits 1.
//
// Copies core/ and utilities/ from the hooks root under test into a throwaway temp tree,
// writes a FAKE config.json there (the real one is never read), points it at a fake memory
// server in this process, and runs the REAL hook scripts as child processes. The queue file is
// redirected with MEMORY_CAPTURE_QUEUE so the real capture queue is never touched.
// Every credential is SYNTHETIC, minted at runtime. Prints PASS/FAIL and names only.
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const crypto = require('crypto');
const { spawn } = require('child_process');

const ROOT = path.resolve(process.argv[2] || path.join(__dirname, '..'));
const NEEDED = ['core/auto-capture-hook.js', 'core/session-end.js', 'utilities/auto-capture-patterns.js', 'utilities/memory-client.js'];
const missing = NEEDED.filter((f) => !fs.existsSync(path.join(ROOT, f)));
if (missing.length) {
    console.error(`secret-redactor.e2e: ${ROOT} is not a full memory-capture install (missing: ${missing.join(', ')}).`);
    console.error('Pass the claude-hooks folder described at the top of this file.');
    process.exit(1);
}
// The real queue's location (set REAL_CAPTURE_QUEUE to yours; the default is a placeholder in the home folder).
const REAL_QUEUE = process.env.REAL_CAPTURE_QUEUE || process.env.MEMORY_CAPTURE_QUEUE || path.join(os.homedir(), '.claude', 'memory-capture', 'capture-queue.jsonl');
// Size, mtime and hash of the real queue, or 'absent': any create, append or truncate changes it.
function queueSnapshot() {
    try {
        const st = fs.statSync(REAL_QUEUE);
        return st.size + ':' + st.mtimeMs + ':' + crypto.createHash('sha256').update(fs.readFileSync(REAL_QUEUE)).digest('hex');
    } catch {
        return 'absent';
    }
}

const ALNUM = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
function rnd(n, chars = ALNUM) {
    const b = crypto.randomBytes(n);
    let s = '';
    for (let i = 0; i < n; i++) s += chars[b[i] % chars.length];
    return s;
}
const b64url = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');

const FAKE = {
    memKey: rnd(40),
    anthropic: 'sk-' + 'ant-api03-' + rnd(60),
    stripe: 'sk_' + 'live_' + rnd(24),
    jwt: b64url({ alg: 'HS256', typ: 'JWT' }) + '.' + b64url({ role: 'service_role', ref: rnd(20) }) + '.' + rnd(43),
    groq: 'gs' + 'k_' + rnd(52),
    twilioHex: rnd(30, '0123456789abcdef') + 'a1',
    pemCut: '-----BEGIN ' + 'PRIVATE KEY-----\n' + Array.from({ length: 4 }, () => rnd(64)).join('\n'),
    legacy: 'sk-' + 'proj-' + rnd(48),
};
const ALL_FAKES = Object.values(FAKE);
const EXPECTED_TAGS = ['[REDACTED:openai/anthropic-style key]', '[REDACTED:stripe key]', '[REDACTED:jwt]',
    '[REDACTED:groq key]', '[REDACTED:credential value]', '[REDACTED:private-key-block]', '[REDACTED:known credential]'];

let pass = 0;
let fail = 0;
function check(ok, name) {
    if (ok) pass++; else fail++;
    console.log(`${ok ? 'PASS' : '**FAIL**'}  ${name}`);
}
const noFakes = (s) => ALL_FAKES.every((f) => !String(s).includes(f));

// ---------------------------------------------------------------- fixtures
function startServer() {
    const posts = [];
    const server = http.createServer((req, res) => {
        let body = '';
        req.on('data', (c) => { body += c; });
        req.on('end', () => {
            res.setHeader('Content-Type', 'application/json');
            if (req.method === 'GET' && req.url.startsWith('/api/health')) return res.end('{"status":"healthy"}');
            if (req.method === 'POST' && req.url === '/api/memories') {
                posts.push({ body, apiKeyHeader: req.headers['x-api-key'] });
                return res.end(JSON.stringify({ success: true, content_hash: 'h' + posts.length, message: 'Memory stored successfully' }));
            }
            if (req.method === 'POST' && req.url.startsWith('/api/quality/')) return res.end('{"success":false}');
            res.statusCode = 404;
            return res.end('{}');
        });
    });
    return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve({ server, posts, port: server.address().port })));
}

function closedPort() {
    return new Promise((resolve) => {
        const s = http.createServer();
        s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => resolve(p)); });
    });
}

function makeTree() {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mem-redact-e2e-'));
    fs.cpSync(path.join(ROOT, 'core'), path.join(dir, 'core'), { recursive: true });
    fs.cpSync(path.join(ROOT, 'utilities'), path.join(dir, 'utilities'), { recursive: true });
    return dir;
}

function writeConfig(dir, port) {
    const cfg = {
        memoryService: { http: { endpoint: `http://127.0.0.1:${port}`, apiKey: FAKE.memKey },
                         enableSessionConsolidation: true, defaultTags: ['claude-code'] },
        autoCapture: { enabled: true, minLength: 300, maxLength: 4000, debugMode: false,
                       patterns: ['decision', 'error', 'learning', 'implementation', 'important', 'code'] },
        sessionAnalysis: { extractTopics: true, extractDecisions: true, extractInsights: true,
                           extractCodeChanges: true, extractNextSteps: true, minSessionLength: 100 },
    };
    fs.writeFileSync(path.join(dir, 'config.json'), JSON.stringify(cfg, null, 2));
}

function writeTranscript(dir, name) {
    const user = `Someone pasted this by mistake: ${FAKE.groq} and the memory-service API key ${FAKE.memKey}. Please continue carefully.`;
    const assistant = [
        `We decided to implement the fix and use ${FAKE.anthropic} for the call.`,
        `Stripe secret ${FAKE.stripe} and the service JWT ${FAKE.jwt} were in the config.`,
        `Env: TWILIO_AUTH_TOKEN=${FAKE.twilioHex}`,
        `Key file (cut): ${FAKE.pemCut}`,
        'This is important: never store these values. '.repeat(4),
    ].join('\n');
    const lines = [
        { type: 'user', message: { role: 'user', content: user } },
        { type: 'assistant', message: { role: 'assistant', content: [{ type: 'text', text: assistant }] } },
    ];
    const p = path.join(dir, name);
    fs.writeFileSync(p, lines.map((l) => JSON.stringify(l)).join('\n') + '\n');
    return p;
}

function runHook(dir, script, transcript, extraEnv = {}) {
    return new Promise((resolve) => {
        const env = Object.assign({}, process.env, { MEMORY_CAPTURE_QUEUE: path.join(dir, 'queue.jsonl') }, extraEnv);
        const child = spawn(process.execPath, [path.join(dir, 'core', script)], { cwd: dir, env });
        let stdout = '';
        let stderr = '';
        child.stdout.on('data', (c) => { stdout += c; });
        child.stderr.on('data', (c) => { stderr += c; });
        const killer = setTimeout(() => child.kill(), 45000);
        child.on('close', (code) => { clearTimeout(killer); resolve({ code, stdout, stderr }); });
        child.stdin.end(JSON.stringify({ transcript_path: transcript, cwd: dir, session_id: 'e2e', reason: 'other' }));
    });
}

const queuePath = (dir) => path.join(dir, 'queue.jsonl');
const readQueue = (dir) => (fs.existsSync(queuePath(dir)) ? fs.readFileSync(queuePath(dir), 'utf8') : null);
const contentOf = (post) => { try { return JSON.parse(post.body).content || ''; } catch { return ''; } };
const allTagged = (s) => EXPECTED_TAGS.every((t) => s.includes(t));

// Swap in a stub redactor that throws on the listed call numbers (1 = hook, 2 = client, 3 = queue).
function installFailingStub(dir) {
    const u = path.join(dir, 'utilities');
    fs.renameSync(path.join(u, 'secret-redactor.js'), path.join(u, 'secret-redactor.real.js'));
    fs.writeFileSync(path.join(u, 'secret-redactor.js'), [
        "'use strict';",
        "const real = require('./secret-redactor.real.js');",
        "const failOn = String(process.env.REDACTOR_STUB_FAIL_ON || '').split(',').filter(Boolean).map(Number);",
        'let calls = 0;',
        'module.exports = Object.assign({}, real, {',
        '    redactSecrets(text, options) {',
        '        calls += 1;',
        "        if (failOn.includes(calls)) throw new TypeError('stub failure');",
        '        return real.redactSecrets(text, options);',
        '    },',
        '});',
    ].join('\n'));
}

// ---------------------------------------------------------------- scenarios
(async () => {
    const realQueueBefore = queueSnapshot();
    const dir = makeTree();
    const t = writeTranscript(dir, 'transcript.jsonl');
    try {
        // A. PostToolUse hook, server up
        let srv = await startServer();
        writeConfig(dir, srv.port);
        let r = await runHook(dir, 'auto-capture-hook.js', t);
        let c = srv.posts.map(contentOf);
        check(r.code === 0, 'A PostToolUse: hook exits 0');
        check(srv.posts.length === 1, 'A PostToolUse: exactly one store sent');
        check(c.length === 1 && noFakes(c[0]), 'A PostToolUse: no secret in the stored content');
        check(c.length === 1 && allTagged(c[0]), 'A PostToolUse: every secret replaced by its [REDACTED:...] tag');
        check(srv.posts.length === 1 && srv.posts[0].apiKeyHeader === FAKE.memKey, 'A PostToolUse: auth header still sent (literal masking touches content only)');
        check(readQueue(dir) === null, 'A PostToolUse: nothing spooled');

        // B. Stop hook (a turn with no tool use), server up
        srv.posts.length = 0;
        r = await runHook(dir, 'stop-capture-hook.js', t);
        c = srv.posts.map(contentOf);
        check(r.code === 0 && srv.posts.length === 1, 'B Stop: hook exits 0 and sends one store');
        check(c.length === 1 && noFakes(c[0]) && allTagged(c[0]), 'B Stop: stored content masked');
        await new Promise((res) => srv.server.close(res));

        // C. Server down: the capture is spooled, masked
        writeConfig(dir, await closedPort());
        r = await runHook(dir, 'auto-capture-hook.js', t);
        const spooled = readQueue(dir);
        check(r.code === 1, 'C server down: hook exits 1 (visible, non-blocking)');
        check(spooled !== null && noFakes(spooled), 'C server down: spooled line holds no secret');
        check(spooled !== null && allTagged(spooled), 'C server down: spooled line is masked');
        check(noFakes(r.stderr), 'C server down: stderr holds no secret');

        // D. A raw (unmasked) entry already in the queue is masked when it drains
        fs.appendFileSync(queuePath(dir), JSON.stringify({ queued_at: new Date().toISOString(),
            content: `legacy raw capture with ${FAKE.legacy} inside, stored before masking existed`,
            memory_type: 'Context', tags: ['auto-captured'], metadata: { source: 'auto-capture' } }) + '\n');
        srv = await startServer();
        writeConfig(dir, srv.port);
        r = await runHook(dir, 'auto-capture-hook.js', t);
        c = srv.posts.map(contentOf);
        check(r.code === 0, 'D drain: hook exits 0');
        check(srv.posts.length === 3, 'D drain: new capture plus both queued entries sent');
        check(c.length > 0 && c.every(noFakes), 'D drain: no secret in any sent content, legacy entry included');
        check(c.some((x) => x.includes('legacy raw capture') && x.includes('[REDACTED:openai/anthropic-style key]')), 'D drain: legacy entry masked on the way out');
        check(readQueue(dir) === null, 'D drain: queue emptied');

        // E. session-end (a store path with no hook-level masking): the client safety net masks it
        srv.posts.length = 0;
        r = await runHook(dir, 'session-end.js', t);
        c = srv.posts.map(contentOf);
        check(srv.posts.length === 1, 'E session-end: one consolidation sent');
        check(c.length === 1 && noFakes(c[0]) && c[0].includes('[REDACTED:'), 'E session-end: consolidation masked by the client safety net');

        // F. Old flat config layout (memoryService.apiKey, no http block, as in the upstream
        // mcp-memory-service claude-hooks/config.template.json; not in this repo): the store cannot run,
        // but the spooled text is still masked,
        // including the exact memory-service API key read from the flat layout.
        fs.writeFileSync(path.join(dir, 'config.json'), JSON.stringify({
            memoryService: { endpoint: `http://127.0.0.1:${srv.port}`, apiKey: FAKE.memKey },
            autoCapture: { enabled: true, minLength: 300, maxLength: 4000, debugMode: false,
                           patterns: ['decision', 'error', 'learning', 'implementation', 'important', 'code'] },
        }));
        r = await runHook(dir, 'auto-capture-hook.js', t);
        const flat = readQueue(dir);
        check(flat !== null && noFakes(flat) && flat.includes('[REDACTED:known credential]'), 'F old config layout: spooled text masked, exact memory-service API key included');
        fs.rmSync(queuePath(dir), { force: true });
        writeConfig(dir, srv.port);

        // G. Fail closed. Stub throws on call 1 (hook-level masking).
        installFailingStub(dir);
        srv.posts.length = 0;
        r = await runHook(dir, 'auto-capture-hook.js', t, { REDACTOR_STUB_FAIL_ON: '1' });
        check(r.code === 1 && srv.posts.length === 0 && readQueue(dir) === null, 'G1 hook masking fails: nothing sent, nothing spooled, exit 1');
        check(/secret redaction failed \(TypeError\)/.test(r.stderr) && noFakes(r.stderr), 'G1 hook masking fails: error names the type only');
        r = await runHook(dir, 'stop-capture-hook.js', t, { REDACTOR_STUB_FAIL_ON: '1' });
        check(r.code === 1 && srv.posts.length === 0 && readQueue(dir) === null, 'G2 Stop hook masking fails: nothing sent, nothing spooled');

        // Client-level masking fails (call 2): nothing sent; the queue masks what it spools.
        r = await runHook(dir, 'auto-capture-hook.js', t, { REDACTOR_STUB_FAIL_ON: '2' });
        const q2 = readQueue(dir);
        check(srv.posts.length === 0, 'G3 client masking fails: nothing sent');
        check(q2 !== null && noFakes(q2) && allTagged(q2), 'G3 client masking fails: spooled line masked');
        fs.rmSync(queuePath(dir), { force: true });

        // Client AND queue masking fail (calls 2 and 3): the capture is dropped loudly, never raw.
        r = await runHook(dir, 'auto-capture-hook.js', t, { REDACTOR_STUB_FAIL_ON: '2,3' });
        check(r.code === 2 && srv.posts.length === 0 && readQueue(dir) === null, 'G4 client and queue masking fail: nothing sent, nothing spooled, exit 2');
        check(/LOST/.test(r.stderr) && noFakes(r.stderr), 'G4: loss reported, no secret in stderr');
        await new Promise((res) => srv.server.close(res));
    } finally {
        fs.rmSync(dir, { recursive: true, force: true });
    }
    check(queueSnapshot() === realQueueBefore, 'real capture queue untouched by this test (not created, appended or truncated; a live capture running at the same time can also trip this)');
    console.log(`\n${pass} passed, ${fail} failed`);
    process.exit(fail ? 1 : 0);
})();
