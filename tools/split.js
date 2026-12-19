#!/usr/bin/env node
'use strict';
/*
 * hd (20 Dec 2026, speed): the app's code moves out of portal.html into portal.js AT PUBLISH TIME.
 *
 * Why: phones re-compile a script that sits inline in the HTML on every open (about 1 s on a mid-range phone for
 * this app). A script loaded from its own file is compiled once and the compiled code is kept with the cached
 * file, so the app opens noticeably faster from the second open onwards. Nothing else changes: the code is the
 * same bytes, run at the same point in the page.
 *
 * The source of truth stays ONE file (S2S_Transformation_Portal.html -> highlevel/sections/portal.html in git).
 * tools/check.js checks that single file as before. Netlify runs this script AFTER the check (netlify.toml), so
 * only the published copy is split. Running it twice is harmless (it does nothing when the page is already split).
 *
 *   node tools/split.js                      splits highlevel/sections/portal.html in place (Netlify build)
 *   node tools/split.js <in.html> <outDir>   writes <outDir>/portal.html + <outDir>/portal.js (tests)
 */
const fs = require('fs');
const path = require('path');

function split(html) {
  if (/<script[^>]*\ssrc=["']portal\.js\?v=/.test(html)) return null;                 // already split
  // every <script ...> ... </script>; the code keeps any "<\/script>" inside strings escaped, so this is exact
  const tags = [];
  const re = /<script(\s[^>]*)?>/gi; let m;
  while ((m = re.exec(html))) {
    const open = m.index, bodyStart = open + m[0].length, close = html.indexOf('</script>', bodyStart);
    if (close < 0) throw new Error('unterminated <script> at ' + open);
    tags.push({ open, bodyStart, close, end: close + '</script>'.length, attrs: m[1] || '' });
    re.lastIndex = close;
  }
  const inline = tags.filter(t => !/\ssrc=|\stype=/.test(t.attrs));
  if (!inline.length) throw new Error('no inline script found');
  const big = inline.reduce((a, b) => (b.close - b.bodyStart) > (a.close - a.bodyStart) ? b : a);
  const code = html.slice(big.bodyStart, big.close);
  if (code.length < 1024 * 1024) throw new Error('largest inline script is only ' + code.length + ' bytes - not the app');
  const vm = /\bAPP_VERSION\s*=\s*'([^']+)'/.exec(code);
  if (!vm) throw new Error('APP_VERSION not found in the app script');
  const ver = vm[1];
  if (!/^[0-9A-Za-z-]+$/.test(ver)) throw new Error('odd APP_VERSION ' + ver);
  if (/<\/script/i.test(code)) throw new Error('the app script contains a raw </script>');
  const tag = '<!-- APP_VERSION = \'' + ver + '\' (the app code is in portal.js, split at publish by tools/split.js) -->\n' +
    '<script src="portal.js?v=' + ver + '"></script>';
  const out = html.slice(0, big.open) + tag + html.slice(big.end);
  const js = '/* S2S Fit Transformation Portal ' + ver + ' - app code (from portal.html, split at publish by tools/split.js) */\n' + code;
  return { html: out, js, ver, kb: Math.round(code.length / 1024) };
}

if (require.main === module) {
  const ROOT = path.resolve(__dirname, '..');
  const inFile = process.argv[2] && !process.argv[2].startsWith('--') ? path.resolve(process.argv[2]) : path.join(ROOT, 'highlevel', 'sections', 'portal.html');
  const outDir = process.argv[3] ? path.resolve(process.argv[3]) : path.dirname(inFile);
  const html = fs.readFileSync(inFile, 'utf8');
  const r = split(html);
  if (!r) { console.log('split.js: portal.html is already split - nothing to do'); process.exit(0); }
  fs.mkdirSync(outDir, { recursive: true });
  // write the code first: if anything fails here, the page still has nothing pointing at a missing file
  fs.writeFileSync(path.join(outDir, 'portal.js'), r.js);
  fs.writeFileSync(path.join(outDir, 'portal.html'), r.html);
  // read back and prove the page points at the file that exists with the same version
  const back = fs.readFileSync(path.join(outDir, 'portal.html'), 'utf8');
  const jsBack = fs.readFileSync(path.join(outDir, 'portal.js'), 'utf8');
  if (!back.includes('src="portal.js?v=' + r.ver + '"') || !jsBack.includes("APP_VERSION = '" + r.ver + "'")) { console.error('split.js: verification failed'); process.exit(1); }
  console.log('split.js: ' + r.ver + ' -> portal.html ' + Math.round(back.length / 1024) + ' KB + portal.js ' + r.kb + ' KB');
}
module.exports = { split };
