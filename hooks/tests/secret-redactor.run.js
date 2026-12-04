// Regression runner for utilities/secret-redactor.js.
// Usage: node tests/secret-redactor.run.js [hooks-root]   (default: this repo)
// Every credential below is SYNTHETIC: minted at runtime from random bytes and assembled from
// parts, so this file carries no key-shaped literal. Prints PASS/FAIL and case names only,
// never a candidate value.
'use strict';
const path = require('path');
const crypto = require('crypto');

const root = process.argv[2] || path.join(__dirname, '..');
const { redactSecrets, LABELS } = require(path.join(root, 'utilities', 'secret-redactor'));
// truncateContent comes from mcp-memory-service's own hooks (utilities/auto-capture-patterns.js), which this
// repo does not host. With it installed beside these hooks, the cut checks below run; without it they are skipped.
let truncateContent = null;
try { ({ truncateContent } = require(path.join(root, 'utilities', 'auto-capture-patterns'))); } catch (e) { /* not installed */ }

const UPPER = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
const LOWER = 'abcdefghijklmnopqrstuvwxyz';
const DIGITS = '0123456789';
const ALNUM = UPPER + LOWER + DIGITS;
const URLSAFE = ALNUM + '_-';
const HEX = '0123456789abcdef';
const B64 = ALNUM + '+/';

function rnd(n, chars = ALNUM) {
    const b = crypto.randomBytes(n);
    let s = '';
    for (let i = 0; i < n; i++) s += chars[b[i] % chars.length];
    return s;
}
// Generic-rule values must mix letters and digits, like every real token does.
const mixed = (n) => rnd(n - 2) + 'q7';
const b64url = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
const pemLines = (n) => Array.from({ length: n }, () => rnd(64, B64)).join('\n');
const TAG = (label) => `[REDACTED:${label}]`;

const BEGIN_RSA = '-----BEGIN ' + 'RSA PRIVATE KEY-----';
const END_RSA = '-----END ' + 'RSA PRIVATE KEY-----';
const BEGIN_PK = '-----BEGIN ' + 'PRIVATE KEY-----';
const LITERAL = rnd(48);

// [case name, secret value, text around it (FAKE marks the spot), expected label]
const FAKES = {
    anthropic: 'sk-' + 'ant-api03-' + rnd(60, URLSAFE),
    openaiProj: 'sk-' + 'proj-' + rnd(48, URLSAFE),
    stripeLive: 'sk_' + 'live_' + rnd(24),
    stripeRestricted: 'rk_' + 'test_' + rnd(24),
    aws: 'AK' + 'IA' + rnd(16, UPPER + DIGITS),
    githubClassic: 'ghp' + '_' + rnd(36),
    githubPat: 'github' + '_pat_' + rnd(60, ALNUM + '_'),
    slack: 'xox' + 'b-' + rnd(30, ALNUM + '-'),
    googleApi: 'AI' + 'za' + rnd(35, URLSAFE),
    googleOauthSecret: 'GOC' + 'SPX-' + rnd(28, URLSAFE),
    jwt: 'ey' + b64url({ alg: 'HS256', typ: 'JWT' }).slice(2) + '.' +
         b64url({ iss: 'supabase', role: 'service_role', ref: rnd(20) }) + '.' + rnd(43, URLSAFE),
    wallet: '0x' + rnd(64, HEX),
    pemFull: BEGIN_RSA + '\n' + pemLines(10) + '\n' + rnd(24, B64) + '\n' + END_RSA,
    pemTruncated: BEGIN_PK + '\n' + pemLines(5) + '\n' + rnd(10, B64),
    pemEscaped: BEGIN_PK + '\\n' + rnd(64, B64) + '\\n' + rnd(64, B64),
    groq: 'gs' + 'k_' + rnd(52),
    xai: 'x' + 'ai-' + rnd(80),
    resend: 'r' + 'e_' + rnd(8) + '_' + rnd(24),
    supabaseSecret: 'sb_' + 'secret_' + rnd(30, URLSAFE),
    sendgrid: 'S' + 'G.' + rnd(22, URLSAFE) + '.' + rnd(43, URLSAFE),
    notion: 'nt' + 'n_' + rnd(40),
    notionLegacy: 'sec' + 'ret_' + rnd(43),
    twilioSk: 'S' + 'K' + rnd(32, HEX),
    telegram: '7' + rnd(9, DIGITS) + ':' + 'AA' + rnd(33, URLSAFE),
    telegramDash: '7' + rnd(9, DIGITS) + ':' + 'AA' + rnd(32, URLSAFE) + '-',   // fixed last char: no flicker
    telegramLetterEnd: '7' + rnd(9, DIGITS) + ':' + 'AA' + rnd(32, URLSAFE) + 'x',
    googleRefresh: '1' + '//0' + rnd(60, URLSAFE),
    googleAccess: 'ya' + '29.' + rnd(80, URLSAFE),
    bearerValue: mixed(40),
    urlPassword: mixed(20),
    twilioAuthHex: rnd(30, HEX) + 'a1',
    jsonApiKey: mixed(40),
    passwordValue: mixed(24),
};

const POSITIVE = [
    ['anthropic key in prose', FAKES.anthropic, 'the key FAKE was pasted', 'openai/anthropic-style key'],
    ['openai project key', FAKES.openaiProj, 'OPENAI key is FAKE ok', 'openai/anthropic-style key'],
    ['stripe live secret', FAKES.stripeLive, 'stripe FAKE end', 'stripe key'],
    ['stripe restricted test', FAKES.stripeRestricted, 'rk FAKE end', 'stripe key'],
    ['aws access key id', FAKES.aws, 'aws FAKE end', 'aws access key'],
    ['github classic token', FAKES.githubClassic, 'gh FAKE end', 'github token'],
    ['github fine-grained pat', FAKES.githubPat, 'gh FAKE end', 'github token'],
    ['slack bot token', FAKES.slack, 'slack FAKE end', 'slack token'],
    ['google api key', FAKES.googleApi, 'maps FAKE end', 'google api key'],
    ['google oauth client secret', FAKES.googleOauthSecret, 'oauth FAKE end', 'google oauth secret'],
    ['supabase service-role jwt', FAKES.jwt, 'jwt FAKE end', 'jwt'],
    ['0x + 64 hex private key', FAKES.wallet, 'hex FAKE end', 'wallet private key (0x + 64 hex)'],
    ['pem full block', FAKES.pemFull, 'key:\nFAKE\nend', 'private-key-block'],
    ['pem cut before END (4000-char cap)', FAKES.pemTruncated, 'key:\nFAKE\n[truncated]', 'private-key-block'],
    ['pem with escaped \\n (JSON)', FAKES.pemEscaped, '"private_key": "FAKE"', 'private-key-block'],
    ['groq key', FAKES.groq, 'groq FAKE end', 'groq key'],
    ['xai key', FAKES.xai, 'xai FAKE end', 'xai key'],
    ['resend key', FAKES.resend, 'resend FAKE end', 'resend key'],
    ['supabase secret key', FAKES.supabaseSecret, 'sb FAKE end', 'supabase secret key'],
    ['sendgrid key', FAKES.sendgrid, 'sg FAKE end', 'sendgrid key'],
    ['notion token', FAKES.notion, 'notion FAKE end', 'notion token'],
    ['notion legacy token', FAKES.notionLegacy, 'notion FAKE end', 'notion token'],
    ['twilio api key sid', FAKES.twilioSk, 'twilio FAKE end', 'twilio api key'],
    ['telegram bot token', FAKES.telegram, 'bot FAKE end', 'telegram bot token'],
    ['telegram bot token ending in -', FAKES.telegramDash, 'bot FAKE end', 'telegram bot token'],
    ['telegram bot token inside a /bot URL', FAKES.telegram, 'https://api.telegram.org/botFAKE/sendMessage', 'telegram bot token'],
    ['telegram bot token followed by -word', FAKES.telegramLetterEnd, 'id FAKE-suffix end', 'telegram bot token'],
    ['google refresh token', FAKES.googleRefresh, 'refresh=FAKE end', 'google refresh token'],
    ['google access token', FAKES.googleAccess, 'access FAKE end', 'google access token'],
    ['bearer header value', FAKES.bearerValue, 'Authorization: Bearer FAKE', 'bearer token'],
    ['password inside a postgres URL', FAKES.urlPassword,
        'postgres://postgres.' + rnd(12, LOWER) + ':FAKE@aws-0.pooler.supabase.com:6543/postgres', 'password inside a URL'],
    ['unbranded env assignment (32 hex)', FAKES.twilioAuthHex, 'TWILIO_AUTH_TOKEN=FAKE', 'credential value'],
    ['unbranded json field', FAKES.jsonApiKey, '{"apiKey": "FAKE"}', 'credential value'],
    ['unbranded password field', FAKES.passwordValue, 'password: FAKE', 'credential value'],
    ['exact literal (memory-service API key)', LITERAL, 'x-api-key FAKE sent', 'known credential'],
];

// Text that must come back byte-identical.
const NEGATIVE = [
    ['env var NAME after secret:', 'Signing secret: ' + 'STRIPE_' + 'WEBHOOK_' + 'SECRET'],
    ['reference, not a value', 'apiKey: process.env.RESEND_API_KEY and token: "${SUPABASE_TOKEN}"'],
    ['URL placeholder passwords', 'postgres://user:password@host/db and postgres://u:${DB_PASSWORD}@h/db and https://u:[YOUR-PASSWORD]@db.example'],
    ['too short to be keys', 'sk-short AKIA123 0x1234 gsk_abc Bearer token auth is used here'],
    ['near-miss field names', 'max_tokens: 4096 and access_token_url: https://oauth2.example/token'],
    ['a regex source, not a key', 'the pattern sk-[A-Za-z0-9_\\-]{20,} matches keys'],
    ['ordinary engineering prose', 'Captured 12 PostToolUse and 3 Stop memories; commit abc1234 raised the limit to 1,000.'],
    ['identifier-like field value', 'token: getTokenFromEnvironment'],
];

let pass = 0;
let fail = 0;
function check(ok, name) {
    if (ok) pass++; else fail++;
    console.log(`${ok ? 'PASS' : '**FAIL**'}  ${name}`);
}

for (const [name, secret, around, label] of POSITIVE) {
    const [before, after] = around.split('FAKE');
    const input = before + secret + after;
    const opts = label === 'known credential' ? { literals: [LITERAL] } : {};
    const out = redactSecrets(input, opts);
    check(!out.includes(secret), `${name}: value gone`);
    check(out.includes(TAG(label)), `${name}: labelled ${label}`);
    check(out.startsWith(before) && out.endsWith(after), `${name}: surrounding text kept`);
    check(redactSecrets(out, opts) === out, `${name}: idempotent`);
}

for (const [name, text] of NEGATIVE) {
    check(redactSecrets(text) === text, `negative, unchanged: ${name}`);
}

// A bare PEM marker in prose: the marker is masked, the words after it are kept.
const prose = BEGIN_PK + ' is the header line.\n\nThe next paragraph explains it.';
check(redactSecrets(prose) === TAG('private-key-block') + ' is the header line.\n\nThe next paragraph explains it.',
    'bare pem marker: masked, following prose kept');

// Several secrets in one text, in both orders around a JWT (a prefix rule must not slice it).
const multi = `a ${FAKES.jwt} b ${FAKES.anthropic} c ${FAKES.stripeLive} d TWILIO_AUTH_TOKEN=${FAKES.twilioAuthHex}`;
const multiOut = redactSecrets(multi);
check([FAKES.jwt, FAKES.anthropic, FAKES.stripeLive, FAKES.twilioAuthHex].every((s) => !multiOut.includes(s)),
    'four secrets in one text: all gone');
check(!/eyJ[A-Za-z0-9_\-]{8,}/.test(multiOut), 'no JWT fragment left behind');

// Non-strings and empty input pass through untouched.
const obj = {};
check(redactSecrets(undefined) === undefined && redactSecrets(null) === null && redactSecrets(42) === 42 &&
    redactSecrets(obj) === obj && redactSecrets('') === '', 'non-strings and empty string pass through');
check(redactSecrets('x ' + LITERAL, { literals: [undefined, null, 7, 'short'] }).includes(LITERAL),
    'junk literals ignored (only strings of 8+ chars are masked)');

// Parity names: the 10 core label names below must stay stable, so anything that reads the
// [REDACTED:<label>] tags keeps naming the same 10 core key types the same way.
const PARITY = ['private-key-block', 'openai/anthropic-style key', 'stripe key', 'aws access key', 'github token',
    'slack token', 'google api key', 'google oauth secret', 'jwt', 'wallet private key (0x + 64 hex)'];
check(PARITY.every((n) => LABELS.includes(n)), 'all 10 core parity names are labels');

// Masking runs BEFORE the 4,000-char cut, so a key straddling the cut leaves no fragment.
if (!truncateContent) console.log('SKIP  4 cut checks: needs mcp-memory-service\'s utilities/auto-capture-patterns.js');
for (const pad of truncateContent ? [3960, 3980, 3990, 3998] : []) {
    const long = 'x'.repeat(pad) + ' ' + FAKES.anthropic + ' tail';
    const stored = truncateContent(redactSecrets(long), 4000);
    let fragment = false;
    for (let i = 0; i + 8 <= FAKES.anthropic.length; i++) {
        if (stored.includes(FAKES.anthropic.slice(i, i + 8))) { fragment = true; break; }
    }
    check(!fragment, `key straddling the cut at ${pad}: no 8-char fragment stored`);
}

// Latency: the hook runs on every Edit/Write/Bash in every session.
function timed(bytes) {
    const words = [];
    let size = 0;
    const keys = [FAKES.anthropic, FAKES.jwt, FAKES.stripeLive, 'TWILIO_AUTH_TOKEN=' + FAKES.twilioAuthHex];
    let k = 0;
    while (size < bytes) {
        const w = (words.length % 200 === 0) ? keys[k++ % keys.length] : rnd(1 + (size % 9), LOWER);
        words.push(w);
        size += w.length + 1;
    }
    const text = words.join(' ');
    const t0 = process.hrtime.bigint();
    const out = redactSecrets(text);
    const ms = Number(process.hrtime.bigint() - t0) / 1e6;
    return { ms, clean: keys.every((s) => !out.includes(s)) };
}
const small = timed(20000);
const big = timed(1024 * 1024);
console.log(`      timing: 20 KB ${small.ms.toFixed(1)} ms, 1 MB ${big.ms.toFixed(1)} ms`);
check(small.clean && big.clean, 'timing inputs fully masked');
check(small.ms < 50, '20 KB (a typical capture) masks in under 50 ms');
check(big.ms < 2000, '1 MB masks in under 2 s');

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
