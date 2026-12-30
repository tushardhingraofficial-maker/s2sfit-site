#!/usr/bin/env node
'use strict';
/*
 * S2S portal click-through test - runs the REAL portal file, offline, in its built-in demo mode.
 *
 *   node tools/smoke.js                 test the portal in this folder
 *   node tools/smoke.js --compare       also run the live version (origin/main) and flag screens whose look changed
 *   node tools/smoke.js --base <ref>    compare against another git commit instead of origin/main
 *
 * What it does: loads the portal exactly the way HighLevel does (through loaders/portal.html), with
 * API_URL blanked so it runs in demo mode on fake clients. No request ever leaves this machine, so
 * nothing real is read or changed. Then it signs in as the coach, opens every tool in the coach
 * panel and every tab of a client profile, signs in as a client (desktop + iPhone size) and opens
 * every section. It fails if any screen throws a JavaScript error or shows code as text.
 * Screenshots go to tools/.smoke/ (not committed).
 */
const fs = require('fs');
const path = require('path');
const http = require('http');
const cp = require('child_process');
const { chromium, devices } = require('playwright');
const { codeLikeText } = require('./lib/analyze.js');

const args = process.argv.slice(2);
const ROOT = args.includes('--root') ? path.resolve(args[args.indexOf('--root') + 1]) : path.resolve(__dirname, '..');
const OUT = path.join(ROOT, 'tools', '.smoke');
const opt = f => { const i = args.indexOf(f); return i !== -1 ? args[i + 1] : null; };
const COMPARE = args.includes('--compare') || !!opt('--base');
const BASE = opt('--base') || 'origin/main';
const STEP_WAIT = +(opt('--wait') || 350);

const JS_ERROR = /TypeError|ReferenceError|SyntaxError|RangeError|is not a function|is not defined|Cannot read|Cannot set|undefined is not|null is not/;

function demoCopy(src) {
  // demo mode = API_URL empty. Everything else stays byte-for-byte the same.
  const out = src.replace(/const\s+API_URL\s*=\s*'[^']*'/, "const API_URL = ''");
  if (out === src) throw new Error('Could not find API_URL in portal.html to switch it to demo mode.');
  return out;
}

function loaderHost(port) {
  const loader = fs.readFileSync(path.join(ROOT, 'loaders', 'portal.html'), 'utf8')
    .replace(/https:\/\/s2sfit-sections\.netlify\.app\/sections\/portal\.html/, `http://127.0.0.1:${port}/portal-under-test.html`);
  return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>HighLevel page (test)</title><style>body{margin:0}</style></head><body>${loader}</body></html>`;
}

function serve(portalSrc) {
  return new Promise(resolve => {
    const server = http.createServer((req, res) => {
      const u = req.url.split('?')[0];
      if (u === '/' || u === '/host.html') { res.writeHead(200, { 'content-type': 'text/html' }); return res.end(loaderHost(server.address().port)); }
      if (u === '/portal-under-test.html') { res.writeHead(200, { 'content-type': 'text/html', 'access-control-allow-origin': '*' }); return res.end(portalSrc); }
      const f = path.join(ROOT, 'highlevel', path.normalize(u).replace(/^([/\\])+/, ''));
      if (f.startsWith(path.join(ROOT, 'highlevel')) && fs.existsSync(f) && fs.statSync(f).isFile()) { res.writeHead(200); return res.end(fs.readFileSync(f)); }
      res.writeHead(404); res.end();
    });
    server.listen(0, '127.0.0.1', () => resolve(server));
  });
}

async function newContext(browser, port, mobile) {
  const ctx = await browser.newContext({
    ...(mobile ? devices['iPhone 13'] : { viewport: { width: 1440, height: 900 } }),
    serviceWorkers: 'block',
    timezoneId: 'Australia/Adelaide',
    locale: 'en-AU',
  });
  await ctx.route('**/*', route => {
    const u = route.request().url();
    if (u.startsWith(`http://127.0.0.1:${port}/`) || u.startsWith('data:') || u.startsWith('blob:')) return route.continue();
    return route.abort();   // nothing leaves this machine
  });
  return ctx;
}

class Run {
  constructor(label, shotDir) { this.label = label; this.shotDir = shotDir; this.steps = []; this.errors = []; this.cur = 'start'; fs.mkdirSync(shotDir, { recursive: true }); }
  attach(page) {
    page.on('pageerror', e => this.errors.push({ step: this.cur, msg: (e && e.message) || String(e) }));
    page.on('console', m => { if (m.type() === 'error' && JS_ERROR.test(m.text())) this.errors.push({ step: this.cur, msg: m.text() }); });
    page.on('dialog', d => d.dismiss().catch(() => {}));
  }
}

async function settle(page, ms) { await page.waitForTimeout(ms || STEP_WAIT); }

async function visibleCode(page) {
  const text = await page.evaluate(() => document.body ? document.body.innerText : '');
  const lines = text.split('\n');
  for (const l of lines) { const hit = codeLikeText(l); if (hit) return hit.label + ': "' + hit.sample + '"'; }
  return null;
}

async function step(run, page, name, fn, opts = {}) {
  run.cur = name;
  const before = run.errors.length;
  let threw = null;
  const stuck = setTimeout(() => { console.error('STUCK: "' + name + '" (' + run.label + ') did not finish in 60 s'); process.exit(3); }, 60000);   // a screen that hangs says so instead of using up the whole run
  try { await fn(); } catch (e) { threw = e.message.split('\n')[0]; }
  await settle(page, opts.wait);
  clearTimeout(stuck);
  const code = await visibleCode(page).catch(() => null);
  const wide = opts.mobile ? await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth).catch(() => 0) : 0;
  const file = name.replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '').toLowerCase() + '.png';
  await page.screenshot({ path: path.join(run.shotDir, file) }).catch(() => {});
  const errors = run.errors.slice(before).map(e => e.msg);
  // opening the screen threw straight back at us (same as a crash when a person taps it)
  if (threw && JS_ERROR.test(threw)) { errors.push(threw.replace(/^page\.evaluate:\s*/, '')); threw = null; }
  const s = { name, file, errors, code, threw, wide: wide > 4 ? wide : 0 };
  run.steps.push(s);
  return s;
}

/* Remember which full-screen layers are showing on the "home" screen, so after each step we can close
   whatever the step opened (pop-ups, side panels) the way the app itself does: drop "open", press the
   backdrop's own close handler, or add the app's "hidden" class. */
async function markHome(page) {
  await page.evaluate(() => {
    const big = e => { const s = getComputedStyle(e); if (s.position !== 'fixed' || s.display === 'none' || s.visibility === 'hidden' || +s.opacity < 0.05) return false; const r = e.getBoundingClientRect(); return r.width * r.height > innerWidth * innerHeight * 0.25; };
    window.__smokeBig = big;
    window.__smokeHome = new Set([...document.querySelectorAll('body *')].filter(big));
  }).catch(() => {});
}
async function closeOverlays(page) {
  await page.evaluate(() => {
    try { if (typeof closeMoreSheet === 'function') closeMoreSheet(); } catch (e) {}
    const big = window.__smokeBig, home = window.__smokeHome || new Set();
    if (!big) return;
    for (let pass = 0; pass < 3; pass++) {
      const extra = [...document.querySelectorAll('body *')].filter(e => big(e) && !home.has(e) && ![...home].some(h => h.contains(e)));
      if (!extra.length) return;
      for (const e of extra) {
        if (e.classList.contains('open')) { e.classList.remove('open'); continue; }
        const oc = e.getAttribute('onclick') || '';
        if (/close|hide/i.test(oc)) { try { e.click(); } catch (x) {} continue; }
        const x = e.querySelector('.icon-x, [onclick*="close" i]');
        if (x && pass === 0) { try { x.click(); } catch (er) {} continue; }
        e.classList.add('hidden');
        if (pass === 2) e.style.display = 'none';
      }
    }
  }).catch(() => {});
}

/* ------------- the walkthrough ------------- */
async function walk(browser, port, label, shotRoot) {
  const results = [];

  // 1) coach panel + client profile (desktop)
  {
    const ctx = await newContext(browser, port, false);
    const page = await ctx.newPage();
    const run = new Run(label + ' coach (desktop)', path.join(shotRoot, 'coach'));
    run.attach(page);
    await step(run, page, 'boot - sign-in screen', async () => {
      await page.goto(`http://127.0.0.1:${port}/host.html`);
      await page.waitForSelector('#login, #admin-login', { state: 'attached', timeout: 30000 });
      await page.waitForFunction(() => typeof DB !== 'undefined' && typeof seedDemo === 'function', null, { timeout: 30000 });
    }, { wait: 1500 });
    await step(run, page, 'coach sign-in', async () => {
      await page.evaluate(async () => { await seedDemo(); });
      await page.evaluate(() => showAdminLogin());
      await page.fill('#admin-login-pass', 'demo-only');
      await page.evaluate(() => doAdminLogin());
      await page.waitForFunction(() => { const a = document.getElementById('admin'); return a && (a.classList.contains('open') || getComputedStyle(a).display !== 'none'); }, null, { timeout: 15000 });
    }, { wait: 1500 });

    await markHome(page);
    const tools = await page.evaluate(() => {
      const seen = new Set();
      return [...document.querySelectorAll('#admin .adash-side button[onclick]')].map(b => ({
        label: (b.textContent || b.title || '').replace(/\s+/g, ' ').trim().slice(0, 40), onclick: b.getAttribute('onclick') }))
        .filter(t => !seen.has(t.onclick) && seen.add(t.onclick));
    });
    for (const t of tools) {
      if (/logout|signout|sign out|libAdd|save/i.test(t.onclick)) continue;   // never press save/add buttons - only open screens
      await step(run, page, 'coach tool - ' + (t.label || t.onclick), async () => {
        await page.evaluate(oc => { const b = [...document.querySelectorAll('#admin .adash-side button[onclick]')].find(x => x.getAttribute('onclick') === oc); if (b) b.click(); else throw new Error('button gone'); }, t.onclick);
      });
      await closeOverlays(page);
      await page.evaluate(() => { try { admGoDash(); } catch (e) {} }).catch(() => {});
    }

    // New foods to check: the owner's "Try it" on made-up foods, then the live path with a pretend server (nothing leaves the page)
    await step(run, page, 'coach - new foods list', async () => {
      const bad = await page.evaluate(async () => {
        if (typeof nfcOpen !== 'function') return '';
        const wait = ms => new Promise(k => setTimeout(k, ms)), $$ = q => [...document.querySelectorAll('#nfc-ov ' + q)], no = [];
        const ok = (c, m) => { if (!c) no.push(m); };
        ok(nfcMdLine() === '' || NFC_LIVE, 'My Day line shows while off');
        INGREDIENTS.push({ name: 'Paneer', units: 'grams', qty: 1, p: .19, carb: .02, f: .26, cal: 3.28, cat: 'Dairy' });
        await nfcOpen(true); await wait(200);
        ok($$('.nfc-row').length === 3, 'rows ' + $$('.nfc-row').length);
        nfcPick('d2'); ok(/about 6|about 7/.test($$('#nfc-warn')[0].textContent), 'no macro warning'); ok($$('#nfc-ok')[0].disabled, 'approve open with no source');
        nfcSrc('b'); ok($$('#nfc-ok')[0].disabled, 'approve open with no label'); $$('#nfc-src')[0].value = 'Test pack'; $$('#nfc-link')[0].value = 'http://x'; nfcSync(); ok($$('#nfc-ok')[0].disabled, 'bad link allowed');
        $$('#nfc-link')[0].value = ''; nfcSync(); ok(!$$('#nfc-ok')[0].disabled, 'approve shut'); await nfcDo('approve'); ok($$('.nfc-row').length === 2, 'approve kept the row');
        nfcPick('d3'); ok($$('.nfc-near button').length > 0, 'no similar food'); $$('#nfc-name')[0].value = 'paneer'; nfcSync(); ok(/already have/.test($$('#nfc-err')[0].textContent) && $$('#nfc-ok')[0].disabled, 'same name allowed');
        await nfcDo('use', 'Paneer|grams'); nfcPick('d1'); await nfcDo('decline'); ok(/All checked/.test($$('.nfc')[0].textContent), 'not empty at the end');
        nfcClose(); ok(!document.getElementById('nfc-ov') && NFC.list === null, 'did not close');
        // live path, pretend server
        const S = { wait: [], calls: [] }, keep = [nfcApi, nfcClientOn, DB.ingredientLibrary, NFC_LIVE, INGREDIENTS, mdDemo];
        try {
          NFC_LIVE = true; nfcClientOn = () => true; mdDemo = () => false;
          nfcApi = async (a, b) => { S.calls.push(a); if (a === 'submit') { S.wait.push({ id: 'x' + S.wait.length, at: new Date().toISOString(), client: 'Test <b>One</b>', coach_id: null, food: b.food }); return { ok: true, data: { ok: true } }; }
            if (a === 'mine') return { ok: true, data: S.wait.map(w => Object.assign({ wait: 1 }, w.food)) }; if (a === 'list') return { ok: true, data: S.wait.slice() };
            if (a === 'decide') { S.last = b; const w = S.wait.find(x => x.id === b.id); S.wait = S.wait.filter(x => x !== w); return { ok: true, data: { food: b.do === 'approve' ? Object.assign({}, b.food, { chk: b.id, src: Object.assign({ cal: b.food.cal, at: 'January 2027' }, b.src) }) : null } }; } };
          const r = await gateFetch('gate:ing', { body: JSON.stringify({ mode: 'add', ingredient: { name: 'Test "food" <i>', units: '100 g', p: 10, carb: 10, f: 0, cal: 80 } }) });
          ok(r.ok && S.calls[0] === 'submit', 'add did not go to the check');
          INGREDIENTS = await nfcJoin([{ name: 'Paneer', units: 'grams', cal: 3.28 }]); ok(INGREDIENTS.length === 2 && foodSrcOf(INGREDIENTS[0]).k === 'W', 'waiting food not in the list'); ok(/coach check/.test(foodSrcLine(INGREDIENTS[0])), 'no waiting mark');
          await nfcLoad(); ok(/1 new food to check/.test(nfcMdLine()), 'no My Day line'); await nfcOpen(); await wait(100); ok(!$$('.nfc-row b b, .nfc-row i, .nfc-row small b').length, 'text ran as HTML');
          nfcPick('x0'); nfcSrc('x'); $$('#nfc-src')[0].value = 'Test table, food'; $$('#nfc-link')[0].value = 'https://example.com/a'; nfcSync(); await nfcDo('approve');
          const f = INGREDIENTS[INGREDIENTS.length - 1]; FOOD_SRC = FOOD_SRC || { foods: {}, checked: 'x' };
          ok(foodSrcOf(f).k === 'A' && /Official food table/.test(foodSrcBox(f)) && /January 2027/.test(foodSrcBox(f)) && /example\.com/.test(foodSrcBox(f)), 'source of the approved food'); ok(foodSrcOf(Object.assign({}, f, { cal: 200 })).k === 'E', 'edited food keeps its source');
          ok(ilNorm(f).src && ilNorm(f).chk === 'x0', 'library save drops the source');
          nfcClose();
        } finally { [nfcApi, nfcClientOn, DB.ingredientLibrary, NFC_LIVE, INGREDIENTS, mdDemo] = keep; NFC.list = null; }
        ok(nfcMdLine() === '', 'My Day line after switching off');
        // fits a phone and a desktop
        await nfcOpen(true); await wait(100); return no.join('; ');
      });
      if (bad) throw new Error('TypeError: new foods: ' + bad);
    });
    for (const [w, h] of [[390, 844], [1280, 800]]) {
      await step(run, page, 'coach - new food card ' + w, async () => {
        const old = page.viewportSize(); await page.setViewportSize({ width: w, height: h });
        const bad = await page.evaluate(() => { if (typeof nfcOpen !== 'function') return ''; nfcPick('d3'); nfcSrc('b'); const s = document.querySelector('#nfc-ov .md-sheet'), r = s.getBoundingClientRect(), out = [];
          if (s.scrollWidth > s.clientWidth + 1) out.push('scrolls sideways ' + s.scrollWidth + '/' + s.clientWidth); if (r.left < 0 || r.right > innerWidth + 1 || r.bottom > innerHeight + 1) out.push('off screen');
          s.querySelectorAll('button,input,b,small,span').forEach(e => { const q = e.getBoundingClientRect(); if (q.width && (q.right > r.right + 1 || q.left < r.left - 1)) out.push('cut: ' + (e.textContent || e.id).slice(0, 30)); if (e.tagName === 'BUTTON' && q.width && q.height < 36) out.push('small button: ' + e.textContent); });
          console.log('NFC layout ' + innerWidth + ' sheet ' + Math.round(r.width) + 'x' + Math.round(r.height) + ' of ' + s.scrollHeight); return out.join('; '); });
        if (bad) throw new Error('TypeError: new food card at ' + w + ': ' + bad);
        await page.setViewportSize(old || { width: 1280, height: 800 });
      });
    }
    await page.evaluate(() => { if (typeof nfcClose === 'function') nfcClose(); }).catch(() => {});

    // This week: the weekly limit, every switch off, and the owner's try of the pop-up (saves nothing)
    if (await page.evaluate(() => typeof cnwGateTry === 'function')) for (const [w, h] of [[390, 844], [1280, 800]]) {
      await step(run, page, 'coach - calls this week ' + w, async () => {
        const old = page.viewportSize(); await page.setViewportSize({ width: w, height: h });
        const bad = await page.evaluate(async () => { const out = [], wait = ms => new Promise(k => setTimeout(k, ms)); localStorage.setItem('s2s_md_demo_as', 'owner'); CNW.me = ''; CNW.at = 0; await openCalls(); await wait(300); CNW.week = null; setCallView('reached'); await wait(400); const g = document.getElementById('calls-host');
          if (g.querySelectorAll('[role=switch]').length !== 8 || g.querySelector('[aria-checked=true]')) out.push('switches ' + g.querySelectorAll('[role=switch]').length); if (!/Weekly limit on calls/.test(g.textContent)) out.push('no limit card');
          const R = g.getBoundingClientRect(); g.querySelectorAll('.cnw *').forEach(e => { const r = e.getBoundingClientRect(); if (r.width && (r.right > R.right + 1 || r.left < R.left - 1)) out.push('cut: ' + e.textContent.slice(0, 24)); });
          cnwGateTry(); await wait(100); const p = document.querySelector('#cnw-gate .cnw-gs'); if (!p || !/Nothing is saved/.test(p.textContent)) out.push('no try'); else { const e = document.elementFromPoint(innerWidth / 2, innerHeight / 2); if (!e || !e.closest('#cnw-gate')) out.push('try is behind'); } cnwGateClose(); closeCalls(); return out.join('; '); });
        if (bad) throw new Error('TypeError: calls this week at ' + w + ': ' + bad); await page.setViewportSize(old || { width: 1280, height: 800 });
      });
    }

    const cid = await page.evaluate(async () => { const c = await DB.listClients(); return c[0] && c[0].id; });
    await step(run, page, 'client profile - open', async () => { await page.evaluate(id => editClient(id), cid); }, { wait: 1200 });
    const tabs = await page.evaluate(() => [...document.querySelectorAll('[data-edtabbtn]')].map(b => b.getAttribute('data-edtabbtn')));
    for (const t of tabs) {
      await step(run, page, 'client profile tab - ' + t, async () => { await page.evaluate(x => edTab(x), t); });
    }
    await step(run, page, 'client profile - back to list', async () => { await page.evaluate(() => backToList()); });
    results.push(run);
    await ctx.close();
  }

  // 2) client app, desktop and iPhone
  for (const mobile of [false, true]) {
    const ctx = await newContext(browser, port, mobile);
    const page = await ctx.newPage();
    const run = new Run(label + ' client (' + (mobile ? 'iPhone' : 'desktop') + ')', path.join(shotRoot, mobile ? 'client-iphone' : 'client-desktop'));
    run.attach(page);
    await step(run, page, 'boot - sign-in screen', async () => {
      await page.goto(`http://127.0.0.1:${port}/host.html`);
      await page.waitForSelector('#login', { state: 'attached', timeout: 30000 });
      await page.waitForFunction(() => typeof DB !== 'undefined' && typeof seedDemo === 'function', null, { timeout: 30000 });
    }, { wait: 1500, mobile });
    await step(run, page, 'client sign-in', async () => {
      await page.evaluate(async () => {
        await seedDemo();
        try { Object.keys(SECTION_LIVE).forEach(k => { SECTION_LIVE[k] = true; }); } catch (e) {}
        showLogin();
      });
      await page.fill('#login-email', 'alex@s2sfit.com');
      await page.fill('#login-pass', 'demo');
      await page.evaluate(() => doLogin());
      await page.waitForFunction(() => { const p = document.getElementById('portal'); return p && !p.classList.contains('hidden'); }, null, { timeout: 15000 });
    }, { wait: 2000, mobile });
    // first-run pop-ups (agreement, welcome guide, what's new) cover the app - close them, then remember the clean screen
    // some pop-ups (rewards thank-you, announcements) arrive on a timer a few seconds after sign-in,
    // so keep closing them for a while - otherwise they land on a random later screenshot
    for (let k = 0; k < 8; k++) {
      await page.evaluate(() => document.querySelectorAll('.overlay.open, .annb-ov.open').forEach(o => o.classList.remove('open'))).catch(() => {});
      await page.waitForTimeout(1000);
    }
    await page.evaluate(() => { window.__smokeBig = null; });
    await markHome(page);
    const secs = await page.evaluate(() => [...document.querySelectorAll('#bottom-nav .bnav-btn[data-sec]')].map(b => b.getAttribute('data-sec')));
    for (const s of secs) {
      await step(run, page, 'client section - ' + s, async () => { await page.evaluate(x => navGo(x), s); await page.waitForTimeout(STEP_WAIT); await closeOverlays(page); }, { mobile });
      await closeOverlays(page);
    }
    // Add food: the mark under each food and, once one is picked, where its numbers come from (sample foods, the real source file from this folder)
    await step(run, page, 'client - Add food sources', async () => {
      const bad = await page.evaluate(async p => {
        if (typeof foodSrcOf !== 'function') return '';
        const j = await (await fetch('http://127.0.0.1:' + p + '/sections/food-sources.json')).json(); FOOD_SRC = j;
        const pick = t => Object.keys(j.foods).find(k => j.foods[k][0] === t);
        window.__fsKeep = INGREDIENTS;
        INGREDIENTS = ['au', 'us', 'b', 'o', 'r', 'x'].map(t => { const k = pick(t), i = k.lastIndexOf('|'), c = j.foods[k][3]; return { name: 'Test ' + t + ' ' + k.slice(0, i), units: k.slice(i + 1), qty: 1, p: 1, carb: 1, f: 1, cal: c, cat: 'Vegetarian', _k: k }; });
        INGREDIENTS.forEach(f => { j.foods[(f.name + '|' + f.units).toLowerCase()] = j.foods[f._k]; });
        INGREDIENTS.push({ name: 'Test new food', units: '100 g', qty: 1, p: 1, carb: 1, f: 1, cal: 100, cat: 'Vegetarian' });
        INGREDIENTS.push(Object.assign({}, INGREDIENTS[0], { cal: INGREDIENTS[0].cal * 2 + 50 }));
        const got = INGREDIENTS.map(f => foodSrcOf(f).k).join('');
        navGo('nutrition'); setNutri('log'); await new Promise(k => setTimeout(k, 600));
        mealAddOpen('m0', 'Breakfast'); document.getElementById('logadd-as').value = 'test'; logAcInput('as');
        const marks = [...document.querySelectorAll('#logac-as .fsr-line')].filter(e => e.offsetWidth).length;
        return got === 'AABORAEE' && marks === 8 ? '' : 'food sources: ' + got + ', ' + marks + ' marks';
      }, port);
      if (bad) throw new Error('TypeError: ' + bad);
    }, { mobile });
    for (const [i, t] of [[0, 'official'], [2, 'label'], [3, 'outlet'], [4, 'recipe'], [6, 'none']]) {
      await step(run, page, 'client - Add food source ' + t, async () => { await page.evaluate(n => { if (typeof foodSrcOf === 'function') { logPick('as', n); if (!document.querySelector('#as-fsrc .fsr-h')) throw new TypeError('no source shown'); } }, i); }, { mobile });
    }
    // sources on foods that are already there: plan foods, the food log, the AI card (saved, before adding) and the swap sheet
    await step(run, page, 'client - Sources on plan foods', async () => {
      const bad = await page.evaluate(async () => {
        if (typeof fsrSpot !== 'function') return '';
        const L = [['Rice', 'grams'], ['Paneer', 'grams'], ['Egg Whites', 'Number'], ['Chai', 'Cup (200 ml)'], ['Yo pro Protein yogurt', 'grams']];
        INGREDIENTS = L.map(x => { const e = FOOD_SRC.foods[(x[0] + '|' + x[1]).toLowerCase()]; return { name: x[0], units: x[1], qty: 1, p: 1, carb: 2, f: 1, cal: e ? e[3] : -1, cat: 'Vegetarian' }; }); ingState = 'live';
        if (INGREDIENTS.some(f => f.cal < 0)) return 'sample foods missing from food-sources.json';
        const by = n => INGREDIENTS.find(f => f.name === n), g = n => ({ id: 'q' + n, name: n, units: '100 g', qty: 1.5, p: 2, carb: 10, f: 1, cal: by(n).cal * 100 });
        window.__plKeep = JSON.stringify(PLAN.dayTypes);
        const dt = dayTypeForDate(PLAN, todayISO());
        dt.meals = [{ id: 'tm1', name: 'Test lunch', time: '1:00 PM', items: [g('Rice'), g('Paneer'), g('Yo pro Protein yogurt'), Object.assign({}, by('Egg Whites'), { qty: 3 }), Object.assign({}, by('Chai')), { name: 'A home dish with quite a long name that is not in the list', units: 'grams', qty: 100, p: .1, carb: .1, f: .1, cal: 1.7 }] }];
        addSheetClose(); selDayType = dt.id; navGo('nutrition'); setNutri('plan'); renderDayTypePlan(); await new Promise(k => setTimeout(k, 500));
        const m = [...document.querySelectorAll('#meals-host .mi .fsr-k')], t = m.map(e => e.textContent).join('|'), want = 'Official data|Official data|Brand label|Official data|Worked out from a recipe|Estimate';
        if (t !== want) return 'plan foods: ' + t;
        if (m.some(e => e.getBoundingClientRect().right > innerWidth)) return 'a mark runs off the plan screen';
        if (document.querySelector('#meals-host .fsr-spot[data-fs]')) return 'a mark was not filled in';
        if (getComputedStyle(m[0].querySelector('b')).color !== 'rgb(15, 122, 61)') return 'the mark has the wrong colour for a white screen: ' + getComputedStyle(m[0].querySelector('b')).color;
        return '';
      });
      if (bad) throw new Error('TypeError: ' + bad);
    }, { mobile });
    await step(run, page, 'client - Source in the swap sheet', async () => {
      const bad = await page.evaluate(async () => { if (typeof fsrSpot !== 'function') return ''; document.querySelector('#meals-host .mi').click(); await new Promise(k => setTimeout(k, 300)); return document.querySelector('#ia-host .fsr-box .fsr-h') ? '' : 'no source in the swap sheet'; });
      if (bad) throw new Error('TypeError: ' + bad);
    }, { mobile });
    await page.evaluate(() => { try { closeIngAction(); } catch (e) {} }).catch(() => {});
    await step(run, page, 'client - Sources in the food log', async () => {
      const bad = await page.evaluate(async () => {
        if (typeof fsrSpot !== 'function') return '';
        setNutri('log'); await new Promise(k => setTimeout(k, 900));
        const by = n => INGREDIENTS.find(f => f.name === n);
        const n = jrNormNutri({ name: 'Rice and paneer', items: [{ name: 'cooked rice', qty: '1 katori (150 g)', cal: 200, p: 4, c: 40, f: 1 }, { name: 'paneer', qty: '100 g', cal: 300, p: 18, c: 4, f: 22 }, { name: 'grilled chicken', qty: '100 g', cal: 170, p: 28, c: 0, f: 6 }, { name: 'boiled egg whites', qty: '3 pieces', cal: 50, p: 10, c: 0, f: 0 }] }, 'ai');
        if (n.items[0].cal !== Math.round(by('Rice').cal * 150) || n.items[3].cal !== Math.round(by('Egg Whites').cal * 3)) return 'the listed numbers were not used: ' + JSON.stringify(n.items);
        if (n.items[2]._lib) return 'chicken took a source it does not have';
        const old = Object.assign({}, n, { items: n.items.map(i => { const c = Object.assign({}, i); delete c._lib; return c; }) });
        DAY_JOURNAL = [{ id: 'tj1', client_id: SESSION.id, date: todayISO(), time: '13:05', meal: 'Test lunch', description: '150 g rice, 100 g paneer, chicken, 3 egg whites', nutrition: jrNutriClean(n) }, { id: 'tj2', client_id: SESSION.id, date: todayISO(), time: '19:05', meal: 'Test lunch', description: 'same', nutrition: jrNutriClean(old) }];
        DAYLOG.items = [{ name: 'Rice', units: 'g', qty: 200, p: .02, carb: .28, f: .002, cal: by('Rice').cal, meal: 'Extra' }]; DAY_MEALS = dayTypeForDate(PLAN, todayISO()).meals; MCD.tab.tj1 = 'foods';
        renderDayLog(); await new Promise(k => setTimeout(k, 500));
        const heads = [...document.querySelectorAll('.mcd .fsr-mh')].map(e => e.textContent).join('|');
        if (heads !== '3 of 4 foods have a source|3 of 4 foods have a source') return 'card line: ' + heads;
        const c = document.querySelector('.mcd'), k = [...c.querySelectorAll('.mcd-f .fsr-k')].map(e => e.textContent).join('|');
        if (k !== 'Official data|Official data|Estimate|Official data') return 'card foods: ' + k;
        c.querySelector('.mcd-f details').open = true;
        if (document.querySelectorAll('.mfood.pl .fsr-k').length !== 6) return 'plan foods in the log: ' + document.querySelectorAll('.mfood.pl .fsr-k').length;
        if (!document.querySelector('.mcd-rows .fsr-k')) return 'an added food has no mark';
        if ([...document.querySelectorAll('#log-sections .fsr-k')].some(e => e.offsetWidth && e.getBoundingClientRect().right > innerWidth)) return 'a mark runs off the food log';
        document.querySelector('.mcd').scrollIntoView();
        return '';
      });
      if (bad) throw new Error('TypeError: ' + bad);
    }, { mobile });
    await step(run, page, 'client - Sources in a new estimate', async () => {
      const bad = await page.evaluate(async () => {
        if (typeof fsrSpot !== 'function') return '';
        const say = '150 g rice, 3 egg whites and 1 cup chai'; if (!lfMeal(say)) return 'typed meal not added up from the list';
        const d = await mealEstimate({ description: say }), n = jrNormNutri(d, 'ai');
        if (!d || n.source !== 'list' || n.items.length !== 3 || n.cal !== Math.round(INGREDIENTS[0].cal * 150) + Math.round(INGREDIENTS[2].cal * 3) + Math.round(INGREDIENTS[3].cal)) return 'typed meal: ' + JSON.stringify(n);
        for (const t of ['a bowl of rice', '150 g rice, some chicken', '100 g yogurt no sugar', 'skipped lunch', '2 rotis with 3 things']) if (lfMeal(t)) return 'should have asked the estimator: ' + t;
        mealAddOpen('m0', 'Test lunch'); addSheetTab('desc'); JR_NUTRI = n; JR_NUTRI_BUSY = false; JR_NUTRI_SKIPPED = false; MCD.pend = 'foods'; MCD.row = 0; jrRenderNutri();
        const q = () => [...document.querySelectorAll('#jr-nutri .mcd-r > button .fsr-k')].map(e => e.textContent).join('|');
        if (q() !== 'Official data|Official data|Worked out from a recipe') return 'edit rows: ' + q();
        jrItemCal(1, 90); if (q() !== 'Official data|Estimate|Worked out from a recipe') return 'after a change: ' + q();
        return '';
      });
      if (bad) throw new Error('TypeError: ' + bad);
    }, { mobile });
    await page.evaluate(() => { try { jrNutriClear(); addSheetClose(); if (window.__plKeep) PLAN.dayTypes = JSON.parse(window.__plKeep); DAY_JOURNAL = []; loadDayLog(); } catch (e) {} }).catch(() => {});
    await page.evaluate(() => { if (window.__fsKeep) INGREDIENTS = window.__fsKeep; addSheetClose(); }).catch(() => {});
    await closeOverlays(page);
    // The call times pop-up: holds the app, real taps, fits this screen and a small phone. Then the notice on Home. Made-up times, switched on only in this demo copy.
    if (await page.evaluate(() => typeof cnwGateOpen === 'function')) {
      const vp = page.viewportSize(); page.setDefaultTimeout(6000);
      const fits = (sel) => page.evaluate(q => { const g = document.querySelector(q), out = []; if (!g) return 'not there'; const lum = c => { const m = (c.match(/[\d.]+/g) || []).map(Number), f = x => { x /= 255; return x <= .03928 ? x / 12.92 : Math.pow((x + .055) / 1.055, 2.4); }; return .2126 * f(m[0]) + .7152 * f(m[1]) + .0722 * f(m[2]); };
        const bg = e => { for (; e; e = e.parentElement) { const c = getComputedStyle(e).backgroundColor; if (!/, 0\)|transparent/.test(c)) return c; } return 'rgb(255,255,255)'; }, R = g.getBoundingClientRect();
        if (R.left < -1 || R.right > innerWidth + 1) out.push('off screen'); if (g.scrollWidth > g.clientWidth + 1) out.push('scrolls sideways');
        g.querySelectorAll('*').forEach(e => { const r = e.getBoundingClientRect(); if (!r.width) return; if (r.right > R.right + 1 || r.left < R.left - 1 || (e.tagName === 'BUTTON' && e.scrollWidth > e.clientWidth + 1)) out.push('cut: ' + e.textContent.slice(0, 24)); if (e.tagName === 'BUTTON' && r.height < 43.5) out.push('small button: ' + e.textContent.slice(0, 24) + ' ' + Math.round(r.height));
          if ([...e.childNodes].some(x => x.nodeType === 3 && x.data.trim())) { const a = lum(getComputedStyle(e).color), z = lum(bg(e)), k = (Math.max(a, z) + .05) / (Math.min(a, z) + .05); if (k < 4.5) out.push('faint: ' + e.textContent.slice(0, 24) + ' ' + k.toFixed(1)); } });
        return out.join('; '); }, sel);
      const must = (ok, what) => { if (!ok) throw new Error('TypeError: call times pop-up: ' + what); };
      await step(run, page, 'client - call times pop-up 1', async () => {
        await page.evaluate(async () => { navGo('home'); TRK_POP_TRIED = true; for (let q = 0; q < 12; q++) { cnwPops().forEach(e => { if (e.matches('.open')) e.classList.remove('open'); else e.remove(); }); document.body.classList.remove('fl-noscroll'); await new Promise(k => setTimeout(k, 400)); } await wfxApi('mine', {}); await cnwApi('mine', {}); WFX_DEMO.on = true; WFX_DEMO.mine.fixed = null; Object.assign(CNW_DEMO, { on: true }); CNW_DEMO.mine = { times: { days: [], b: [] }, given: false, talk_until: null, ask: false, gate: 1, today: null }; if (document.activeElement) document.activeElement.blur(); const o = document.createElement('div'); o.className = 'uip-ov'; o.id = 'smoke-pop'; o.textContent = 'x'; document.body.appendChild(o); await cnwPull(true); await new Promise(k => setTimeout(k, 900)); window.__held = !document.getElementById('cnw-gate'); o.remove(); });
        must(await page.evaluate(() => window.__held), 'it opens over another pop-up');
        await page.waitForSelector('#cnw-gate', { timeout: 15000 }).catch(async () => { throw new Error('TypeError: pop-up did not open: ' + await page.evaluate(() => [cnwPops().map(e => e.id || e.className).join('+'), document.body.className, (document.activeElement || {}).id, cnwWorking()].join(' | '))); });
        const top = await page.evaluate(() => { const e = document.elementFromPoint(innerWidth / 2, 6), n = document.querySelector('#bottom-nav button'), r = n && n.getBoundingClientRect(), b = r && r.width ? document.elementFromPoint(r.left + 5, r.top + 5) : null; return !!(e && e.closest('#cnw-gate')) && (!b || !!b.closest('#cnw-gate')); }); must(top, 'the app behind can be tapped');
        await page.keyboard.press('Escape'); must(await page.$('#cnw-gate'), 'Escape closes it');
        for (const size of [vp, { width: 320, height: 568 }]) { await page.setViewportSize(size); const bad = await fits('.cnw-gs'); must(!bad, size.width + ' step 1: ' + bad); }
        await page.click('#cnw-gate button:has-text("Next")'); must(/at least one day/.test(await page.textContent('#cnw-gate')), 'empty form goes on');
        for (const t of ['Tuesday', 'Wednesday', 'Evening']) await page.click('#cnw-gate button:has-text("' + t + '")'); await page.setViewportSize(vp);
      }, { mobile });
      await step(run, page, 'client - call times pop-up 2', async () => {
        await page.click('#cnw-gate button:has-text("Next")'); await page.waitForSelector('#cnw-gate button:has-text("Save and open my app")', { timeout: 5000 });
        for (const size of [{ width: 320, height: 568 }, vp]) { await page.setViewportSize(size); const bad = await fits('.cnw-gs'); must(!bad, size.width + ' step 2: ' + bad); }
        await page.click('#cnw-gate button:has-text("Save and open my app")'); must(/Pick one of the times/.test(await page.textContent('#cnw-gate')), 'goes on with no time');
      }, { mobile });
      await step(run, page, 'client - call today on Home', async () => {
        await page.click('#cnw-gate .cnw-bs button'); await page.click('#cnw-gate button:has-text("Save and open my app")'); await page.waitForSelector('#cnw-gate', { state: 'detached', timeout: 5000 });
        must(await page.evaluate(() => !document.querySelector('[inert]') && !!WFX_DEMO.mine.fixed), 'app still shut after saving');
        for (const missed of [true, false]) { await page.evaluate(async m => { CNW_DEMO.mine.gate = 0; CNW_DEMO.mine.today = { start: new Date(Date.now() + 2e7).toISOString(), missed: m }; await cnwPull(true); scrollTo(0, 0); }, missed); must(await page.isVisible('#cnw-home .cnw-hm'), 'no notice on Home'); const bad = await fits('#cnw-home'); must(!bad, 'notice: ' + bad); }
      }, { mobile });
      await page.evaluate(async () => { CNW_DEMO.on = false; WFX_DEMO.on = false; WFX_DEMO.mine.fixed = null; await cnwPull(true); });
      await page.setViewportSize(vp); page.setDefaultTimeout(30000);
    }
    await step(run, page, 'client - More menu', async () => { await page.evaluate(() => { const b = document.getElementById('more-btn'); if (b) b.click(); }); }, { mobile });
    await closeOverlays(page);
    results.push(run);
    await ctx.close();
  }
  return results;
}

/* ------------- screenshot comparison (no extra packages: the browser does the pixel maths) ------------- */
async function diffShots(browser, dirA, dirB) {
  const page = await browser.newPage();
  const out = [];
  for (const sub of ['coach', 'client-desktop', 'client-iphone']) {
    const a = path.join(dirA, sub), b = path.join(dirB, sub);
    if (!fs.existsSync(a) || !fs.existsSync(b)) continue;
    for (const f of fs.readdirSync(b)) {
      if (!fs.existsSync(path.join(a, f))) { out.push({ screen: sub + '/' + f, changed: 'new screen' }); continue; }
      const pa = 'data:image/png;base64,' + fs.readFileSync(path.join(a, f)).toString('base64');
      const pb = 'data:image/png;base64,' + fs.readFileSync(path.join(b, f)).toString('base64');
      const pct = await page.evaluate(async ([x, y]) => {
        const load = s => new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = no; i.src = s; });
        const [ia, ib] = await Promise.all([load(x), load(y)]);
        if (ia.width !== ib.width || ia.height !== ib.height) return 100;
        const c = document.createElement('canvas'); c.width = ia.width; c.height = ia.height;
        const g = c.getContext('2d');
        g.drawImage(ia, 0, 0); const da = g.getImageData(0, 0, c.width, c.height).data;
        g.clearRect(0, 0, c.width, c.height); g.drawImage(ib, 0, 0); const db = g.getImageData(0, 0, c.width, c.height).data;
        let diff = 0;
        for (let i = 0; i < da.length; i += 4) if (Math.abs(da[i] - db[i]) + Math.abs(da[i + 1] - db[i + 1]) + Math.abs(da[i + 2] - db[i + 2]) > 60) diff++;
        return Math.round(diff / (da.length / 4) * 1000) / 10;
      }, [pa, pb]);
      if (pct >= 3) out.push({ screen: sub + '/' + f, changed: pct + '% of the screen looks different' });
    }
    for (const f of fs.readdirSync(a)) if (!fs.existsSync(path.join(b, f))) out.push({ screen: sub + '/' + f, changed: 'screen no longer reached' });
  }
  await page.close();
  return out;
}

(async () => {
  const t0 = Date.now();
  fs.rmSync(OUT, { recursive: true, force: true });
  const browser = await chromium.launch();
  const portal = fs.readFileSync(path.join(ROOT, 'highlevel', 'sections', 'portal.html'), 'utf8');
  const server = await serve(demoCopy(portal));
  const runs = await walk(browser, server.address().port, 'this version', path.join(OUT, 'new'));
  server.close();

  let changes = null;
  if (COMPARE) {
    let live = null;
    try { live = cp.execFileSync('git', ['show', BASE + ':highlevel/sections/portal.html'], { cwd: ROOT, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 }); } catch (e) {}
    if (live && live !== portal) {
      const s2 = await serve(demoCopy(live));
      const liveRuns = await walk(browser, s2.address().port, 'live version', path.join(OUT, 'live'));
      s2.close();
      changes = await diffShots(browser, path.join(OUT, 'live'), path.join(OUT, 'new'));
      // errors that already happen on the live version are not caused by this change
      const liveErr = new Set(liveRuns.flatMap(r => r.steps.flatMap(s => s.errors.map(e => r.label.replace('live version', '') + '|' + s.name + '|' + e))));
      for (const r of runs) for (const s of r.steps) s.preexisting = s.errors.filter(e => liveErr.has(r.label.replace('this version', '') + '|' + s.name + '|' + e));
    } else changes = [];
  }
  await browser.close();

  // ---------- report ----------
  let bad = 0;
  const lines = [];
  for (const r of runs) {
    lines.push(`\n${r.label}: ${r.steps.length} screens`);
    for (const s of r.steps) {
      const pre = new Set(s.preexisting || []);
      const fresh = s.errors.filter(e => !pre.has(e));
      const probs = [];
      if (fresh.length) probs.push('JavaScript error: ' + [...new Set(fresh)].slice(0, 3).join(' / '));
      if (pre.size) probs.push('(already on live: ' + [...pre].slice(0, 2).join(' / ') + ')');
      if (s.code) probs.push('code visible on screen: ' + s.code);
      if (s.threw) probs.push('could not open: ' + s.threw);
      if (s.wide) probs.push(`wider than the phone screen by ${s.wide}px`);
      const blocking = fresh.length || s.code || (s.threw && /boot|sign-in/.test(s.name));
      if (blocking) bad++;
      if (probs.length) lines.push(`  ${blocking ? 'x' : '!'} ${s.name}: ${probs.join('; ')}`);
    }
  }
  console.log('S2S portal click-through (demo mode, offline)' + lines.join('\n'));
  if (changes) {
    if (changes.length) {
      console.log('\nSCREENS THAT LOOK DIFFERENT FROM THE LIVE VERSION (check these are the intended changes):');
      changes.forEach(c => console.log(`  ! ${c.screen}: ${c.changed}`));
      console.log(`  Before/after screenshots: tools/.smoke/live/ and tools/.smoke/new/`);
    } else console.log('\nNo screen looks different from the live version.');
  }
  fs.writeFileSync(path.join(OUT, 'report.json'), JSON.stringify({ runs: runs.map(r => ({ label: r.label, steps: r.steps })), changes }, null, 2));
  console.log(`\n${bad ? 'FAILED - ' + bad + ' screen(s) broken. Do not publish.' : 'PASSED - every screen opened without errors.'} (${Math.round((Date.now() - t0) / 1000)} s)`);
  process.exit(bad ? 1 : 0);
})().catch(e => { console.error('Click-through could not run: ' + (e.stack || e)); process.exit(2); });
