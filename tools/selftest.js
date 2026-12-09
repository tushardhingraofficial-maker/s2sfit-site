#!/usr/bin/env node
'use strict';
/*
 * Proves the safety checks still catch the kinds of mistakes that broke the portal before.
 * It copies this folder somewhere temporary, breaks the copy on purpose in each way below, and
 * checks the safety check blocks it. Your real files are never touched.
 *
 *   node tools/selftest.js            static check cases (about 1 minute)
 *   node tools/selftest.js --smoke    also the click-through cases (a few minutes more)
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const cp = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 's2s-selftest-'));
const P = 'highlevel/sections/portal.html';
const WITH_SMOKE = process.argv.includes('--smoke');

console.log('Copying the repo to a temporary folder...');
cp.execFileSync('cp', ['-a', ROOT + '/.', TMP]);
fs.rmSync(path.join(TMP, 'tools', '.smoke'), { recursive: true, force: true });
const original = {};
for (const f of [P, 'highlevel/sections/version.txt', 'highlevel/sections/sw.js', 'highlevel/_headers', 'highlevel/sections/coach-7k9x2m.html']) original[f] = fs.readFileSync(path.join(ROOT, f), 'utf8');
const read = f => fs.readFileSync(path.join(TMP, f), 'utf8');
const write = (f, s) => fs.writeFileSync(path.join(TMP, f), s);
function reset() { for (const f in original) write(f, original[f]); }
function bump() {   // a correct version bump, as CLAUDE.md asks for every change
  const s = read(P);
  const m = /APP_VERSION = '([^']+)'/.exec(s);
  const next = m[1] + 'z';
  write(P, s.replace(m[0], `APP_VERSION = '${next}'`));
  write('highlevel/sections/version.txt', next + '\n');
  write('highlevel/sections/sw.js', read('highlevel/sections/sw.js').replace(/(CACHE\s*=\s*['"])[^'"]+(['"])/, `$1s2s-portal-${next}$2`));
}
function edit(f, from, to) {
  const s = read(f);
  if (typeof from === 'string' ? !s.includes(from) : !from.test(s)) throw new Error('selftest setup: text not found in ' + f + ': ' + from);
  write(f, s.replace(from, to));
}
function run(script, extra = []) {
  try { return { code: 0, out: cp.execFileSync('node', [path.join(TMP, 'tools', script), '--root', TMP, ...extra], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 32 * 1024 * 1024 }) }; }
  catch (e) { return { code: e.status, out: (e.stdout || '') + (e.stderr || '') }; }
}

const STATIC_CASES = [
  ['a clean, correctly versioned change passes', () => { bump(); edit(P, 'Back to the dashboard', 'Back to the dashboard (home)'); }, null],
  ['a typo that breaks the JavaScript (one bracket deleted)', () => { bump(); edit(P, 'function admGoDash(){', 'function admGoDash(){{'); }, /syntax error/i],
  ['CSS pasted outside its <style> block (the 9 Dec "styling code at the top of every screen" bug)', () => { bump(); edit(P, /(<body[^>]*>)/, '$1\n.md-h2row{display:flex;align-items:center;gap:10px}'); }, /CSS rules is sitting in the page/],
  ["icon code left in plain HTML (the 28 Nov \"'+eicon(...)+' showing as text\" bug)", () => { bump(); edit(P, ' Call logs</button>', " '+eicon('phone')+' Call logs</button>"); }, /string-building code is sitting in the page/],
  ['a function name re-used as a local number (the 28 Nov workout-panel crash)', () => { bump(); edit(P, 'function admGoDash(){', "function selftestRows(list){return list.map((row,eicon)=>'<li>'+eicon('check')+row+'</li>').join('');}\nfunction admGoDash(){"); }, /is called but "eicon" there is a local array index/],
  ['a feature deleted while its button still calls it', () => { bump(); edit(P, 'function openChurn(){', 'function openChurnOld(){'); }, /a button calls openChurn\(\)|code calls openChurn\(\)/],
  ['a second function with the same name as an existing one (silent override)', () => { bump(); edit(P, 'function admGoDash(){', 'function navGo(sec){}\nfunction admGoDash(){'); }, /two functions are both called "navGo"/],
  ['a <div> opened but never closed', () => { bump(); edit(P, '<nav id="bottom-nav">', '<div class="oops"><nav id="bottom-nav">'); }, /<div> tags opened but/],
  ['a half-written file (cut off at the end)', () => { bump(); const s = read(P); write(P, s.slice(0, Math.floor(s.length * 0.97))); }, /looks cut off|syntax error|never closed/i],
  ['change published without bumping the version', () => { edit(P, 'Back to the dashboard', 'Back to the dashboard (home)'); }, /version is still/],
  ['version.txt not matching the portal', () => { bump(); write('highlevel/sections/version.txt', '2026-01-01aa\n'); }, /version\.txt.*must match exactly/],
  ['an older copy pasted over newer work', () => { edit(P, /APP_VERSION = '([^']+)'/, "APP_VERSION = '2026-08-04aa'"); write('highlevel/sections/version.txt', '2026-08-04aa\n'); write('highlevel/sections/sw.js', read('highlevel/sections/sw.js').replace(/(CACHE\s*=\s*['"])[^'"]+/, '$1s2s-portal-2026-08-04aa')); }, /version goes BACKWARDS/],
  ['live portal accidentally switched to demo mode', () => { bump(); edit(P, /const API_URL\s*=\s*'[^']*'/, "const API_URL = ''"); }, /drops into demo mode/],
  ['a big chunk deleted by mistake', () => { bump(); const s = read(P); const a = s.indexOf('function gwcOpen('); write(P, s.slice(0, a) + s.slice(a + 900000).replace(/^[^\n]*\n/, '')); }, /shrank|syntax error/i],
  ['a secret key pasted into the public repo', () => { bump(); edit(P, '</body>', '<!-- ' + ['sk', 'live', '51Habcdefghijklmnopqrstuvwxyz'].join('_') + ' -->\n</body>'); }, /Stripe secret key/],
  ['CORS header removed (every HighLevel page would go blank)', () => { bump(); write('highlevel/_headers', '/*\n  Cache-Control: no-cache\n'); }, /Access-Control-Allow-Origin/],
];

const SMOKE_CASES = [
  ['a clean, correctly versioned change passes the click-through', () => { bump(); }, null],
  ['a screen that crashes when it opens (Rewards)', () => { bump(); edit(P, 'function gwcOpen(tab){', 'function gwcOpen(tab){selftestMissing.x=1;'); }, /coach tool - Rewards.*JavaScript error/],
  ['a client section that crashes (Nutrition)', () => { bump(); edit(P, 'function navGo(sec){', "function navGo(sec){if(sec==='nutrition')null.x;"); }, /client section - nutrition.*JavaScript error/],
  ['code visible on a client screen', () => { bump(); edit(P, 'function navGo(sec){', "function navGo(sec){setTimeout(function(){var d=document.createElement('div');d.textContent='.card{display:flex;gap:4px}';document.body.appendChild(d);},0);"); }, /code visible on screen/],
];

let failed = 0;
function exec(cases, script, extra) {
  for (const [name, setup, expect] of cases) {
    reset();
    try { setup(); } catch (e) { console.log(`  ?  ${name}: ${e.message}`); failed++; continue; }
    const r = run(script, extra);
    const ok = expect ? (r.code === 1 && expect.test(r.out.replace(/\n/g, ' '))) : r.code === 0;
    console.log(`  ${ok ? 'ok' : 'XX'} ${expect ? 'caught: ' : ''}${name}`);
    if (!ok) { failed++; console.log(r.out.split('\n').slice(-25).map(l => '       ' + l).join('\n')); }
  }
}
console.log('\nSafety check (tools/check.js):');
exec(STATIC_CASES, 'check.js', ['--base', 'origin/main']);
if (WITH_SMOKE) { console.log('\nClick-through (tools/smoke.js):'); exec(SMOKE_CASES, 'smoke.js', []); }
fs.rmSync(TMP, { recursive: true, force: true });
console.log(failed ? `\n${failed} case(s) NOT caught - the checks need fixing.` : '\nAll cases caught.');
process.exit(failed ? 1 : 0);
