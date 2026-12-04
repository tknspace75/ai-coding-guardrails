/**
 * Secret Redactor - masks credential-shaped strings before any text reaches the long-term
 * memory store (mcp-memory-service) or the on-disk capture queue.
 *
 * WHY: without a masking step between the capture hooks and the memory store, nothing stops a key.
 * The hooks copy chat TEXT, never tool output, and Claude keeps keys out of its prose, but a key
 * the user pastes, or one Claude repeats back, would be stored verbatim, then copied into every
 * downstream copy (backups, exports).
 * The memory store's delete is soft, so a stored key never leaves the disk on its own.
 *
 * WHAT: redactSecrets(text, { literals }) replaces every match with [REDACTED:<label>].
 *   - Rule labels follow a common SECRET_PATTERNS naming, so a companion scanner that uses the
 *     same names can check parity (tests/secret-redactor.run.js checks the 10 core names).
 *   - The other rules cover shapes that list misses, aligned with secret-leak-detector.js:
 *     vendor prefixes it omits, bearer headers, passwords inside URLs, and unbranded
 *     "field: value" secrets.
 *   - literals: exact credential values the caller already holds (the memory server's API key).
 *
 * ORDER MATTERS: exact literals first, then structured tokens (PEM, JWT, OAuth tokens, bearer
 * values, URL passwords), then vendor prefixes, then the generic field rule last. A vendor
 * prefix run first could mask a slice of a JWT and leave the rest of it unmatched.
 *
 * SAFETY: pure function, no I/O, never logs. Non-strings pass through unchanged. Idempotent:
 * a [REDACTED:...] token matches no rule. Callers MUST fail closed: if this throws, store
 * nothing and spool nothing.
 *
 * SELF-TRIGGER CHECK: no regex source below contains a key-shaped run of characters, so
 * reading this file does not trip secret-leak-detector.js.
 */

'use strict';

const MIN_LITERAL_LENGTH = 8;
const TAG = (label) => `[REDACTED:${label}]`;

const PLACEHOLDER_WORDS = ['xxxx', 'example', 'your', 'placeholder', 'redacted', 'dummy', 'changeme'];

/** A generic "value" is a secret only if it could not be a name, a reference or a placeholder. */
function looksLikeTokenValue(v) {
    if (/^[A-Z][A-Z0-9_]*$/.test(v)) return false;              // an env var NAME, never a value
    const low = v.toLowerCase();
    if (PLACEHOLDER_WORDS.some((w) => low.includes(w))) return false;
    if (!/[0-9]/.test(v) || !/[A-Za-z]/.test(v)) return false;  // real tokens mix letters and digits
    return new Set(v).size >= 8;
}

/** A URL password may be all letters, so only references and placeholders are exempt. */
function looksLikeUrlPassword(v) {
    if (/[${}<>\[\]]/.test(v)) return false;                    // ${DB_PASSWORD}, <password>, [YOUR-PASSWORD]
    if (/^[A-Z][A-Z0-9_]*$/.test(v)) return false;
    const low = v.toLowerCase();
    if (['password', 'passwd', 'pass', 'pwd', 'secret', 'changeme'].includes(low)) return false;
    return !['xxxx', '****', 'your'].some((w) => low.includes(w));
}

const B64_LINE = '[A-Za-z0-9+\\/=]';
const NEWLINE = '(?:\\r?\\n|\\\\n)';                           // a real line break or an escaped "\n"

// Each rule: label, regex (global), and either nothing (mask the whole match) or
// { group, keep } where `group` is the capture to mask, `keep` the captures kept in front of it,
// plus an optional `accept(value)` filter.
const RULES = [
    // --- structured tokens first (a vendor-prefix rule could otherwise mask only a slice) ---
    { label: 'private-key-block',
      re: /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]{0,12000}?-----END [A-Z ]*PRIVATE KEY-----/g },
    // An END-less block: the 4,000-char capture cut can remove the END marker. Mask the marker
    // and any key-body lines after it; prose after a bare marker is left alone.
    { label: 'private-key-block',
      re: new RegExp(`-----BEGIN [A-Z ]*PRIVATE KEY-----(?:\\s*(?:\\\\n)?${B64_LINE}{16,}(?:${NEWLINE}${B64_LINE}{16,})*(?:${NEWLINE}${B64_LINE}{1,15}(?!${B64_LINE}))?)?`, 'g') },
    { label: 'jwt', re: /\beyJ[A-Za-z0-9_\-]{20,}\.eyJ[A-Za-z0-9_\-]{20,}\.[A-Za-z0-9_\-]*/g },
    { label: 'google refresh token', re: /(?<![A-Za-z0-9_\/])1\/\/0[A-Za-z0-9_\-]{30,}/g },
    { label: 'google access token', re: /\bya29\.[A-Za-z0-9_\-]{30,}/g },
    { label: 'bearer token', re: /\b(Bearer\s+)([A-Za-z0-9_\-.=+\/]{20,})/gi,
      group: 2, keep: [1], accept: looksLikeTokenValue },
    { label: 'password inside a URL', re: /\b([a-z][a-z0-9+.\-]{1,15}:\/\/[^\s:\/@'"]{1,64}:)([^\s:\/@'"]{6,2048})(?=@)/g,   // bounded: no slow backtracking
      group: 2, keep: [1], accept: looksLikeUrlPassword },

    // --- vendor prefixes (the SECRET_PATTERNS names, then the extra vendors) ---
    { label: 'openai/anthropic-style key', re: /\bsk-[A-Za-z0-9_\-]{20,}/g },
    { label: 'stripe key', re: /\b[sr]k_(?:live|test)_[A-Za-z0-9]{10,}/g },
    { label: 'aws access key', re: /\bAKIA[0-9A-Z]{16}\b/g },
    { label: 'github token', re: /\b(?:ghp|gho|ghs|ghr)_[A-Za-z0-9]{30,}|\bgithub_pat_[A-Za-z0-9_]{30,}/g },
    { label: 'slack token', re: /\bxox[abp]-[A-Za-z0-9\-]{10,}/g },
    { label: 'google api key', re: /\bAIza[0-9A-Za-z_\-]{30,}/g },
    { label: 'google oauth secret', re: /\bGOCSPX-[A-Za-z0-9_\-]{20,}/g },
    { label: 'groq key', re: /\bgsk_[A-Za-z0-9]{40,}/g },
    { label: 'xai key', re: /\bxai-[A-Za-z0-9]{40,}/g },
    { label: 'resend key', re: /\bre_[A-Za-z0-9]{6,}_[A-Za-z0-9]{12,}/g },
    { label: 'supabase secret key', re: /\bsb_secret_[A-Za-z0-9_\-]{20,}/g },
    { label: 'sendgrid key', re: /\bSG\.[A-Za-z0-9_\-]{20,}\.[A-Za-z0-9_\-]{20,}/g },
    { label: 'notion token', re: /\bntn_[A-Za-z0-9]{30,}|\bsecret_[A-Za-z0-9]{40,}/g },
    { label: 'twilio api key', re: /\bSK[a-f0-9]{32}\b/g },
    { label: 'telegram bot token', re: /(?<![0-9])\d{8,10}:AA[A-Za-z0-9_\-]{33}(?![A-Za-z0-9_])/g },   // not \b at either end: a token may end in '-', and /bot<id>: puts a letter right before the id
    { label: 'wallet private key (0x + 64 hex)', re: /\b0x[0-9a-fA-F]{64}\b/g },

    // --- unbranded last: a key-like field name, then a long opaque value ---
    { label: 'credential value',
      re: /(["'`]?(?:api[_-]?key|apikey|secret[_-]?key|client[_-]?secret|auth[_-]?token|access[_-]?token|refresh[_-]?token|bot[_-]?token|access[_-]?key|private[_-]?key|password|passwd|secret|token)["'`]?\s*[:=]\s*["'`]?)([A-Za-z0-9_\-+\/]{16,})/gi,
      group: 2, keep: [1], accept: looksLikeTokenValue },
];

const LABELS = [...new Set(RULES.map((r) => r.label))];

/**
 * Mask every credential-shaped string in `text`.
 * @param {*} text - anything; non-strings are returned unchanged
 * @param {{literals?: Array<*>}} [options] - exact known credential values to mask
 * @returns {*} the masked string (or the untouched non-string)
 */
function redactSecrets(text, options = {}) {
    if (typeof text !== 'string' || text.length === 0) return text;
    let out = text;

    const literals = Array.isArray(options.literals) ? options.literals : [];
    for (const lit of literals) {
        if (typeof lit === 'string' && lit.length >= MIN_LITERAL_LENGTH && out.includes(lit)) {
            out = out.split(lit).join(TAG('known credential'));
        }
    }

    for (const rule of RULES) {
        rule.re.lastIndex = 0;
        if (!rule.group) {
            out = out.replace(rule.re, () => TAG(rule.label));
            continue;
        }
        out = out.replace(rule.re, (...m) => {
            const value = m[rule.group];
            if (rule.accept && !rule.accept(value)) return m[0];
            return rule.keep.map((i) => m[i]).join('') + TAG(rule.label);
        });
    }
    return out;
}

module.exports = { redactSecrets, LABELS };

// CLI for tests and for non-Node callers: text on stdin, masked text on stdout.
// `--labels` prints the rule labels as JSON. Never echoes input on failure.
if (require.main === module) {
    if (process.argv.includes('--labels')) {
        process.stdout.write(JSON.stringify(LABELS));
    } else {
        const chunks = [];
        process.stdin.on('data', (c) => chunks.push(c));
        process.stdin.on('end', () => {
            try {
                process.stdout.write(redactSecrets(Buffer.concat(chunks).toString('utf8')));
            } catch (e) {
                process.stderr.write(`secret-redactor: failed (${(e && e.name) || 'Error'})\n`);
                process.exit(2);
            }
        });
    }
}
