// shot.js — the rendered-verification screenshotter for font-consistency section 8.6.
//
// WHY THIS EXISTS: every other check in font-consistency reads SOURCE CODE. None of them
// look at the built result. A heading the wrong size or text too faint to read can
// pass a code audit and still be obvious to the eye. A model that cannot see its rendered
// output has to imagine it, and imagination is where "my smaller heading is probably fine" lives.
//
// PATH NOTE: a hardcoded fallback to a local node_modules/playwright path does
// not survive a machine rebuild (node_modules is gitignored, so a migration never carries
// it), and any script that depends on it breaks. This script tries a normal
// require('playwright') first, then falls back to the GLOBAL npm root, with no hardcoded path.
//
// SCOPE: public URLs only (production sites, unprotected previews). For anything behind a
// login or deployment protection, do NOT use this — if a browser MCP is available (e.g.
// chrome-devtools / claude-in-chrome) and the user agrees, drive their real Chrome with it,
// because that keeps the user's logged-in sessions. This script has no session and will
// only ever photograph the login wall.
//
// Usage (run from anywhere):
//   node ".../shot.js" <url> <prefix> [outDir] [cssSelector]
//   node ".../shot.js" "https://example.com/careers" careers-hero
//   node ".../shot.js" "https://example.com/careers" careers-hero . "section:first-of-type"
//
// Shoots BOTH mobile (430x932) and desktop (1440x900) because the failures it targets are
// scale/typography problems, and typography breaks differently per breakpoint. Prints the
// absolute PNG paths, so the caller can cite the saved file. Exits with code 2 if any
// viewport is non-200 or its PNG is missing.
//
// 🔴 NEVER USE fullPage FOR A VERIFICATION SHOT. A long homepage's fullPage mobile view
// comes back tens of thousands of pixels tall. The image pipeline scales a tall image to fit
// a height budget, so it arrives as a sliver a few dozen pixels wide with every word illegible. It LOOKS like a
// successful verification and verifies nothing. That is strictly worse than no check,
// because it manufactures confidence. The readable artifact is the VIEWPORT (what a human actually sees at once),
// or a single element clipped to its own box. Optional 4th arg = a CSS selector to scroll to
// and clip, which is the sharpest option when auditing one component.

const fs = require('fs');
const os = require('os');
const path = require('path');
const { execSync } = require('child_process');

function resolveChromium() {
  try { return require('playwright').chromium; } catch {}
  try {
    const globalRoot = execSync('npm root -g', { encoding: 'utf8' }).trim();
    return require(path.join(globalRoot, 'playwright')).chromium;
  } catch (e) {
    console.error('FATAL: playwright not resolvable. Install a pinned version: npm i -g playwright@<version> && npx playwright install chromium (use the version you tested with)');
    process.exit(1);
  }
}

const URL_ARG = process.argv[2];
const PREFIX = process.argv[3];
if (!URL_ARG || !PREFIX) {
  console.error('usage: node shot.js <url> <prefix> [outDir] [cssSelector]');
  process.exit(1);
}

const OUT_DIR = path.resolve(process.argv[4] || path.join(os.tmpdir(), 'font-consistency-shots'));
const SELECTOR = process.argv[5] || null;
fs.mkdirSync(OUT_DIR, { recursive: true });

const VIEWPORTS = [
  { name: 'mobile', width: 430, height: 932, scale: 2,
    ua: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1' },
  { name: 'desktop', width: 1440, height: 900, scale: 1, ua: null },
];

(async () => {
  const chromium = resolveChromium();
  const browser = await chromium.launch();
  const results = [];

  // Everything below runs inside try/finally so a mid-run throw still closes the browser.
  // Without it, a failure leaves an orphaned headless chromium alive on Windows, and
  // repeated failed runs stack them up invisibly.
  try {
    for (const vp of VIEWPORTS) {
      const ctxOpts = {
        viewport: { width: vp.width, height: vp.height },
        deviceScaleFactor: vp.scale,
      };
      if (vp.ua) ctxOpts.userAgent = vp.ua;

      const ctx = await browser.newContext(ctxOpts);
      const page = await ctx.newPage();
      let status = 0;
      try {
        const resp = await page.goto(URL_ARG, { waitUntil: 'networkidle', timeout: 60000 });
        status = resp ? resp.status() : 0;
      } catch (e) {
        console.log(`GOTO_ERROR ${vp.name}: ${e.message.slice(0, 160)}`);
      }
      await page.waitForTimeout(2500);

      const out = path.join(OUT_DIR, `${PREFIX}-${vp.name}.png`);

      // Viewport-only by default. fullPage is BANNED here — see the header note: a tall page
      // produces an image so tall it arrives illegible, which fakes a passing check.
      let shotMode = 'viewport';
      if (SELECTOR) {
        try {
          const el = page.locator(SELECTOR).first();
          await el.scrollIntoViewIfNeeded({ timeout: 5000 });
          await page.waitForTimeout(600);
          await el.screenshot({ path: out });
          shotMode = `element(${SELECTOR})`;
        } catch (e) {
          // Flatten first: Playwright errors carry a multi-line "Call log:" block, and slicing
          // it raw spills 3 lines of internals per viewport and buries the actual reason.
          const why = String(e.message).replace(/\s+/g, ' ').slice(0, 100);
          console.log(`SELECTOR_MISS ${vp.name}: ${why} — falling back to viewport`);
          await page.screenshot({ path: out });
        }
      } else {
        await page.screenshot({ path: out });
      }

      // Report the real on-disk size, not the intended one. If a screenshot silently failed
      // we must NOT print a path that isn't there — a reported path that doesn't resolve is
      // the same class of lie as an unreadable image. So a missing file prints MISSING in
      // place of the path.
      let sizeNote = '';
      let missing = false;
      try {
        const bytes = fs.statSync(out).size;
        sizeNote = `, ${Math.round(bytes / 1024)}KB`;
      } catch {
        missing = true;
      }

      results.push({ viewport: vp.name, status, png: missing ? null : out, mode: shotMode });
      const shown = missing ? 'MISSING (no file written)' : out;
      console.log(`${vp.name.toUpperCase()}_PNG ${shown}  (HTTP ${status}, ${shotMode}${sizeNote})`);
      await ctx.close();
    }
  } finally {
    await browser.close();
  }

  // A non-200 means you photographed an error or a login wall, not your change.
  const bad = results.filter((r) => r.status !== 200);
  if (bad.length) {
    console.log('\nWARNING: non-200 on ' + bad.map((b) => b.viewport).join(', ') +
      ' — you may have shot a 404, an error page, or a login wall. Check before comparing.');
  }
  const missingShots = results.filter((r) => !r.png);
  if (missingShots.length) {
    console.log('\nWARNING: no PNG written for ' + missingShots.map((m) => m.viewport).join(', ') + '.');
  }
  // Non-zero exit so a caller checking the exit code does not read a bad run as success.
  if (bad.length || missingShots.length) process.exitCode = 2;
  console.log('\nThese PNGs are the gate. READ them (Read tool) and write the comparison. ' +
    'Producing the file is not the check; looking at it is.');
})().catch((e) => {
  console.error('FATAL ' + e.message);
  process.exit(1);
});
