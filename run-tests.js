#!/usr/bin/env node
// Runs every test suite in this repo with one command:  node run-tests.js
//
// Suites are found on disk, so a new one is picked up without editing this file:
//   hooks/tests/*.run.js and *.run.py   each suite runs on its own
//   hooks/tests/*.cases.jsonl           run through tests/secret-gate.run.js against the hook named
//                                       by the file's first word (unless a .run.js of its own reads it)
//   hooks/*.js with --self-test         each hook's built-in self-test
//   skills/**/test_*.py, run_tests.py   the skills' Python tests
//
// Each suite must exit 0. A failed suite prints the last lines of its output. The run exits 1 if any
// suite fails or if no suites are found. Set PYTHON to choose the Python (default: python).
// Not run here: tests/secret-redactor.e2e.run.js (needs the memory-capture setup, see README) and the
// mods' tests (they need the desktop app's claude engine, see README).

'use strict';
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = __dirname;
const HOOKS = path.join(ROOT, 'hooks');
const TESTS = path.join(HOOKS, 'tests');
const PYTHON = process.env.PYTHON || 'python';
const NEEDS_SETUP = new Set(['secret-redactor.e2e.run.js']);
const DRIVER = 'secret-gate.run.js';
const TIMEOUT_MS = 5 * 60 * 1000;
const TAIL_LINES = 25;

function list(dir) {
  try { return fs.readdirSync(dir).sort(); } catch { return []; }
}

function walk(dir, out = []) {
  for (const name of list(dir)) {
    if (name === 'node_modules' || name === '__pycache__' || name.startsWith('.')) continue;
    const p = path.join(dir, name);
    if (fs.statSync(p).isDirectory()) walk(p, out);
    else out.push(p);
  }
  return out;
}

function findSuites() {
  const suites = [];
  const skipped = [];
  const testFiles = list(TESTS);
  // The driver itself names the case files in its usage notes, so it is left out of this check.
  const runJsText = testFiles.filter((f) => f.endsWith('.run.js') && f !== DRIVER)
    .map((f) => fs.readFileSync(path.join(TESTS, f), 'utf8')).join('\n');

  for (const f of testFiles) {
    if (f === DRIVER) continue;
    if (NEEDS_SETUP.has(f)) { skipped.push(`hooks/tests/${f} (needs the memory-capture setup)`); continue; }
    if (f.endsWith('.run.js')) suites.push({ name: `hooks/tests/${f}`, cmd: 'node', args: [`tests/${f}`], cwd: HOOKS });
    else if (f.endsWith('.run.py')) suites.push({ name: `hooks/tests/${f}`, cmd: PYTHON, args: [`tests/${f}`], cwd: HOOKS });
  }

  for (const f of testFiles.filter((x) => x.endsWith('.cases.jsonl') || x.endsWith('-cases.jsonl'))) {
    if (runJsText.includes(f)) continue; // a suite of its own reads this file
    const hook = f.split('.')[0] + '.js';
    if (!fs.existsSync(path.join(HOOKS, hook))) { skipped.push(`hooks/tests/${f} (no hooks/${hook})`); continue; }
    suites.push({ name: `hooks/tests/${f} -> ${hook}`, cmd: 'node', args: [`tests/${DRIVER}`, `tests/${f}`, hook], cwd: HOOKS });
  }

  for (const f of list(HOOKS).filter((x) => x.endsWith('.js'))) {
    if (fs.readFileSync(path.join(HOOKS, f), 'utf8').includes("argv.includes('--self-test')")) {
      suites.push({ name: `hooks/${f} --self-test`, cmd: 'node', args: [f, '--self-test'], cwd: HOOKS });
    }
  }

  for (const p of walk(path.join(ROOT, 'skills'))) {
    const base = path.basename(p);
    if (/^test_.*\.py$/.test(base) || base === 'run_tests.py') {
      const rel = path.relative(ROOT, p).split(path.sep).join('/');
      suites.push({ name: rel, cmd: PYTHON, args: [rel], cwd: ROOT });
    }
  }
  return { suites, skipped };
}

function main() {
  // A missing test folder would otherwise drop its suites without a word.
  for (const dir of [HOOKS, TESTS, path.join(ROOT, 'skills')]) {
    if (!fs.existsSync(dir)) {
      console.log(`Missing folder: ${path.relative(ROOT, dir) || dir}`);
      process.exit(1);
    }
  }
  const { suites, skipped } = findSuites();
  if (suites.length === 0) {
    console.log('No test suites found.');
    process.exit(1);
  }
  const env = { ...process.env, PYTHONIOENCODING: 'utf-8', PYTHONDONTWRITEBYTECODE: '1' };
  const failed = [];
  for (const s of suites) {
    const t0 = Date.now();
    const r = spawnSync(s.cmd, s.args, { cwd: s.cwd, env, encoding: 'utf8', timeout: TIMEOUT_MS, windowsHide: true });
    const secs = ((Date.now() - t0) / 1000).toFixed(1);
    if (r.status === 0) {
      console.log(`PASS  ${s.name}  (${secs}s)`);
      continue;
    }
    const why = r.error ? r.error.message : (r.signal ? `killed by ${r.signal}` : `exit ${r.status}`);
    console.log(`FAIL  ${s.name}  (${why}, ${secs}s)`);
    // Show the suite's own failure lines first (a long suite's failure can sit far above its last
    // line), then its last lines for the summary.
    const lines = `${r.stdout || ''}${r.stderr || ''}`.trimEnd().split(/\r?\n/);
    const failLines = lines.filter((l) => /\bFAIL/.test(l)).slice(0, TAIL_LINES);
    for (const l of failLines) console.log(`      ${l}`);
    if (failLines.length) console.log('      ...');
    for (const l of lines.slice(-TAIL_LINES)) console.log(`      ${l}`);
    failed.push(s.name);
  }
  for (const s of skipped) console.log(`SKIP  ${s}`);
  console.log(`\n${suites.length - failed.length} of ${suites.length} suites passed, ${failed.length} failed, ${skipped.length} skipped.`);
  process.exit(failed.length ? 1 : 0);
}

main();
