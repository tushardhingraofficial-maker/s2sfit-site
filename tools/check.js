#!/usr/bin/env node
'use strict';
/*
 * S2S Fit safety check - run before every push:   node tools/check.js
 *
 * Netlify runs it too (netlify.toml build command). If anything here fails, Netlify does NOT publish,
 * so the version that is live right now stays live. Nothing in this script changes any file unless
 * you pass --accept (which only rewrites tools/baseline.json).
 *
 *   node tools/check.js                 full check, compared with what is live (origin/main)
 *   node tools/check.js --base <ref>    compare with another git commit/branch
 *   node tools/check.js --allow-shrink  a file got much smaller ON PURPOSE (the user said so)
 *   node tools/check.js --accept        record today's known leftovers as the new baseline (only after the user agrees)
 *   node tools/check.js --netlify       mode used by the Netlify build
 */
const fs = require('fs');
const path = require('path');
const cp = require('child_process');
const { analyzeHtml } = require('./lib/analyze.js');

const argv0 = process.argv.slice(2);
const ROOT = argv0.includes('--root') ? path.resolve(argv0[argv0.indexOf('--root') + 1]) : path.resolve(__dirname, '..');
const SECTIONS = path.join(ROOT, 'highlevel', 'sections');
const BASELINE_FILE = path.join(ROOT, 'tools', 'baseline.json');
const args = process.argv.slice(2);
const flag = f => args.includes(f);
const opt = f => { const i = args.indexOf(f); return i !== -1 ? args[i + 1] : null; };
const NETLIFY = flag('--netlify') || process.env.NETLIFY === 'true';
const ACCEPT = flag('--accept');
const ALLOW_SHRINK = flag('--allow-shrink') || /\[allow-shrink\]/i.test(process.env.COMMIT_MESSAGE || '');

const fails = [];   // block the publish
const warns = [];   // tell the user, do not block
const notes = [];
const fail = (file, msg, cat) => fails.push({ file, msg, cat });
const warn = (file, msg) => warns.push({ file, msg });

/* ---------------- what is live right now (for comparisons) ---------------- */
function git(cmdArgs) {
  try { return cp.execFileSync('git', cmdArgs, { cwd: ROOT, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, stdio: ['ignore', 'pipe', 'ignore'] }); }
  catch (e) { return null; }
}
let baseRef = opt('--base');
if (!baseRef) {
  if (NETLIFY) {
    const c = process.env.CACHED_COMMIT_REF;
    if (c && c !== process.env.COMMIT_REF && git(['cat-file', '-e', c + '^{commit}']) !== null) baseRef = c;
  } else if (git(['rev-parse', '--verify', '-q', 'origin/main']) !== null) baseRef = 'origin/main';
}
const baseCache = new Map();
function baseFile(rel) {
  if (!baseRef) return null;
  if (!baseCache.has(rel)) baseCache.set(rel, git(['show', baseRef + ':' + rel]));
  return baseCache.get(rel);
}

/* ---------------- baseline: problems that already existed and were accepted ---------------- */
let baseline = {};
try { baseline = JSON.parse(fs.readFileSync(BASELINE_FILE, 'utf8')); } catch (e) { /* first run */ }
const newBaseline = {};

/* ---------------- helpers ---------------- */
const kb = n => Math.round(n / 1024) + ' KB';
function versionOf(rel, src) {
  if (rel.endsWith('portal.html')) { const m = /\bAPP_VERSION\s*=\s*'([^']+)'/.exec(src); return m ? m[1] : null; }
  const m = /data-version="([^"$(\[]+)"/.exec(src);
  return m ? m[1] : null;
}
function cmpVersion(a, b) {
  const na = a.replace(/^v/, ''), nb = b.replace(/^v/, '');
  if (na.length !== nb.length) return 0;   // different shape - can't order, only "changed"
  return na < nb ? -1 : na > nb ? 1 : 0;
}
function listHtml() {
  const out = [];
  for (const f of fs.readdirSync(SECTIONS)) if (f.endsWith('.html')) out.push('highlevel/sections/' + f);
  if (fs.existsSync(path.join(ROOT, 'highlevel', 'index.html'))) out.push('highlevel/index.html');
  return out.sort();
}
function keyed(cat, item) {
  switch (cat) {
    case 'codeText': return item.label + ': ' + item.sample;
    case 'duplicates': return item.name;
    case 'shadowCalls': return item.inFn + ' -> ' + item.name;
    case 'undefinedCalls': return item.name;
  }
}

/* ---------------- 1. every live HTML page ---------------- */
const summary = [];
for (const rel of listHtml()) {
  const file = rel.replace('highlevel/', '');
  const abs = path.join(ROOT, rel);
  const src = fs.readFileSync(abs, 'utf8');
  const t0 = Date.now();
  const docs = [{ name: file, r: analyzeHtml(src, file) }];
  for (const n of docs[0].r.nested) docs.push({ name: file + ' (' + n.id + ' template)', r: analyzeHtml(n.src, file + '#' + n.id, { lineOffset: n.lineOffset }) });

  const bl = baseline[rel] || {};
  const nb = newBaseline[rel] = { codeText: [], duplicates: [], shadowCalls: [], undefinedCalls: [] };
  for (const { name, r } of docs) {
    r.problems.forEach(p => fail(null, p));
    if (r.divOpen !== r.divClose) fail(null, `${name}: ${r.divOpen} <div> tags opened but ${r.divClose} closed. Part of the page will end up inside the wrong box (screens vanish or the layout shifts).`);

    const tell = {
      codeText: it => `${name} line ${it.line}: ${it.label} is sitting in the page as visible text, so visitors would see code on screen: "${it.sample}"`,
      duplicates: it => `${name}: two functions are both called "${it.name}" (lines ${it.lines.join(', ')}). The browser silently uses the last one, so whatever relied on the first one changes behaviour.`,
      shadowCalls: it => `${name} line ${it.line}: inside ${it.inFn}(), "${it.name}(...)" is called but "${it.name}" there is a local ${it.how} (line ${it.declLine}), not the global ${it.name}() function. That screen crashes when it opens.`,
      undefinedCalls: it => `${name} line ${it.line}: ${it.from === 'script' ? 'code calls' : 'a button calls'} ${it.name}(), but no function with that name exists in the file (removed or renamed?). That action will fail.`,
    };
    for (const cat of Object.keys(tell)) {
      for (const it of r[cat] || []) {
        const k = keyed(cat, it);
        if (nb[cat].includes(k)) continue;
        nb[cat].push(k);
        if (!(bl[cat] || []).includes(k)) fail(null, tell[cat](it), 'baseline');
      }
    }
  }
  for (const cat of Object.keys(nb)) {
    const gone = (bl[cat] || []).filter(k => !nb[cat].includes(k));
    if (gone.length) notes.push(`${file}: ${gone.length} old ${cat} leftover(s) no longer present (fixed). Run --accept to tidy the baseline.`);
  }

  // whole-document pages must still end properly (catches a half-written / truncated file)
  if (/^\s*<!doctype html|^\s*<html/i.test(src)) {
    const tail = src.slice(-400).toLowerCase();
    if (!tail.includes('</html>') || !tail.includes('</body>')) fail(file, 'the file does not end with </body></html> - it looks cut off (half-written file). Do not publish.');
  }

  // compare with the live version
  const old = baseFile(rel);
  const ver = versionOf(rel, src);
  if (old != null && old !== src) {
    const oldVer = versionOf(rel, old);
    if (oldVer && ver && oldVer === ver) (NETLIFY ? warn : fail)(file, `the file changed but its version is still ${ver}. Bump it (CLAUDE.md, step 3) so the change can be confirmed live and phones refresh.`);
    if (oldVer && ver && cmpVersion(ver, oldVer) < 0) fail(file, `version goes BACKWARDS (${oldVer} live -> ${ver} here). This looks like an older copy overwriting newer work. Start again from the live file: git pull origin main.`);
    if (src.length < old.length * 0.85) {
      const msg = `file shrank from ${kb(old.length)} to ${kb(src.length)} (${Math.round(100 - src.length / old.length * 100)}% smaller).`;
      if (ALLOW_SHRINK) warn(file, msg + ' Allowed with --allow-shrink.');
      else if (NETLIFY) warn(file, msg + ' Make sure this was meant.');
      else fail(file, msg + ' If the user asked for that much to be removed, re-run with --allow-shrink. Otherwise something was cut off by mistake.');
    }
    // what disappeared
    try {
      const was = analyzeHtml(old, file + ' (live)');
      const now = docs[0].r;
      const goneFns = was.functions.filter(f => !now.functions.includes(f) && !now.globalNames.has(f));
      const goneIds = [...was.ids].filter(id => !now.ids.has(id));
      if (goneFns.length) warn(file, `${goneFns.length} function(s) removed compared with the live version: ${goneFns.slice(0, 25).join(', ')}${goneFns.length > 25 ? ' ...' : ''}. Confirm each removal was intended.`);
      if (goneIds.length) warn(file, `${goneIds.length} on-page element(s) removed compared with the live version: ${goneIds.slice(0, 25).join(', ')}${goneIds.length > 25 ? ' ...' : ''}. Confirm each removal was intended.`);
      const addFns = now.functions.filter(f => !was.functions.includes(f));
      if (addFns.length) notes.push(`${file}: ${addFns.length} new function(s) added.`);
    } catch (e) { /* the live copy itself does not parse - nothing to compare */ }
  }
  summary.push(`${file}${ver ? ' ' + ver : ''} (${kb(src.length)}, ${Date.now() - t0} ms)`);
}

/* ---------------- 2. portal-specific rules ---------------- */
{
  const p = 'highlevel/sections/portal.html';
  const src = fs.readFileSync(path.join(ROOT, p), 'utf8');
  const ver = versionOf(p, src);
  const txt = (fs.readFileSync(path.join(SECTIONS, 'version.txt'), 'utf8') || '').trim();
  const sw = fs.readFileSync(path.join(SECTIONS, 'sw.js'), 'utf8');
  const swm = /\bCACHE\s*=\s*['"]([^'"]+)['"]/.exec(sw);
  if (!ver) fail('portal.html', 'APP_VERSION is missing.');
  if (ver && txt !== ver) fail('version.txt', `says ${txt} but portal APP_VERSION is ${ver}. They must match exactly, or clients are not refreshed (or all get force-reloaded).`);
  if (ver && (!swm || !swm[1].endsWith(ver))) fail('sw.js', `CACHE is ${swm ? swm[1] : 'missing'} - must end with the portal version ${ver}.`);
  try { new (require('vm').Script)(sw, { filename: 'sw.js' }); } catch (e) { fail('sw.js', 'JavaScript syntax error: ' + e.message); }
  const api = /const\s+API_URL\s*=\s*'([^']*)'/.exec(src);
  if (!api || !/^https:\/\/[a-z0-9]+\.supabase\.co\/functions\/v1\//.test(api[1])) fail('portal.html', `API_URL is "${api ? api[1] : 'missing'}". The live portal must point at the Supabase edge function, otherwise it drops into demo mode and saves client data only on the device.`);
  const adm = /const\s+ADMIN_PASSWORD\s*=\s*'([^']*)'/.exec(src);
  if (adm && adm[1] !== 'demo-only') fail('portal.html', 'ADMIN_PASSWORD was changed in the file. The real password lives only on the server - never in this public file.');
}
{
  const c = 'highlevel/sections/coach-7k9x2m.html';
  if (fs.existsSync(path.join(ROOT, c))) {
    const src = fs.readFileSync(path.join(ROOT, c), 'utf8');
    const api = /\bAPI_URL\s*=\s*'([^']*)'/.exec(src);
    if (!api || !/^https:\/\/[a-z0-9]+\.supabase\.co\/functions\/v1\//.test(api[1])) fail('coach-7k9x2m.html', `API_URL is "${api ? api[1] : 'missing'}" - the coach app must point at the Supabase edge function.`);
  }
}

/* ---------------- 3. hosting files that every section depends on ---------------- */
{
  const h = path.join(ROOT, 'highlevel', '_headers');
  const t = fs.existsSync(h) ? fs.readFileSync(h, 'utf8') : '';
  if (!/Access-Control-Allow-Origin:\s*\*/i.test(t)) fail('_headers', 'Access-Control-Allow-Origin: * is missing - every HighLevel page would go blank.');
  const toml = fs.readFileSync(path.join(ROOT, 'netlify.toml'), 'utf8');
  if (!/publish\s*=\s*"highlevel"/.test(toml)) fail('netlify.toml', 'publish folder must stay "highlevel".');
  if (baseRef) {
    for (const f of fs.readdirSync(path.join(ROOT, 'loaders'))) {
      const rel = 'loaders/' + f, old = baseFile(rel);
      if (old != null && old !== fs.readFileSync(path.join(ROOT, rel), 'utf8')) warn(rel, 'a HighLevel loader changed. Tushar must re-paste it into HighLevel - only do this if he asked.');
    }
  }
}

/* ---------------- 4. secrets (the repo is PUBLIC) ---------------- */
{
  const files = (git(['ls-files']) || '').split('\n').filter(Boolean);
  const extra = (git(['ls-files', '--others', '--exclude-standard']) || '').split('\n').filter(Boolean);
  const SECRET = [
    [/\bsk_live_[0-9a-zA-Z]{10,}/, 'Stripe secret key'],
    [/\brk_live_[0-9a-zA-Z]{10,}/, 'Stripe restricted key'],
    [/\bsk_test_[0-9a-zA-Z]{10,}/, 'Stripe test secret key'],
    [/\bwhsec_[0-9a-zA-Z]{10,}/, 'Stripe webhook secret'],
    [/\bsb_secret_[0-9a-zA-Z_-]{10,}/, 'Supabase secret key'],
    [/-----BEGIN [A-Z ]*PRIVATE KEY-----/, 'private key'],
    [/\bsk-(?:proj|ant|live)-[0-9a-zA-Z_-]{16,}/, 'AI provider API key'],
    [/\bpit-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/, 'HighLevel private integration token'],
    [/\bAC[0-9a-f]{32}\b[\s\S]{0,200}\b[0-9a-f]{32}\b/, 'Twilio account SID + auth token'],
  ];
  for (const rel of [...new Set([...files, ...extra])]) {
    if (rel.startsWith('tools/vendor/') || !/\.(html?|js|mjs|json|txt|toml|md|ps1|bat|svg|css|yml|yaml)$/i.test(rel) || /^_?headers$/.test(rel)) continue;
    const abs = path.join(ROOT, rel);
    if (!fs.existsSync(abs)) continue;
    const t = fs.readFileSync(abs, 'utf8');
    for (const [re, label] of SECRET) if (re.test(t)) fail(rel, `contains what looks like a ${label}. The repo is public - remove it and rotate the key.`);
    for (const m of t.matchAll(/\beyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}/g)) {
      try {
        const payload = JSON.parse(Buffer.from(m[0].split('.')[1].replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8'));
        if (payload.role === 'service_role') fail(rel, 'contains a Supabase service_role key (full database access). The repo is public - remove it and rotate the key now.');
      } catch (e) { /* not a JWT */ }
    }
  }
}

/* ---------------- report ---------------- */
if (ACCEPT) {
  fs.writeFileSync(BASELINE_FILE, JSON.stringify(newBaseline, null, 2) + '\n');
  console.log('Baseline updated: tools/baseline.json now records today\'s known leftovers.');
}
const blocked = ACCEPT ? fails.filter(f => f.cat !== 'baseline') : fails;

console.log('S2S safety check' + (baseRef ? ` (compared with ${baseRef.slice(0, 12)})` : ' (no live copy to compare with)'));
console.log('Checked: ' + summary.join(' | '));
if (notes.length) { console.log('\nNotes:'); notes.forEach(n => console.log('  - ' + n)); }
if (warns.length) { console.log('\nCHECK WITH TUSHAR (not blocking):'); warns.forEach(w => console.log(`  ! ${w.file}: ${w.msg}`)); }
if (blocked.length) {
  console.log(`\nBLOCKED - ${blocked.length} problem(s). Do not publish until fixed:`);
  blocked.forEach(f => console.log(`  x ${f.file ? f.file + ': ' : ''}${f.msg}`));
  if (NETLIFY) console.log('\nNetlify will NOT publish this. The version that is live right now stays live.');
  process.exit(1);
}
console.log('\nPASSED - safe to publish' + (warns.length ? ' once the items above are confirmed.' : '.'));
