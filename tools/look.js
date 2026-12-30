// test only: measures the Call now screens (made-up clients) at computer and phone size
const { chromium } = require('playwright');const path = require('path');
(async () => { const b = await chromium.launch(); const out = [];
  for (const [w, h] of [[1280, 900], [390, 844], [320, 640]]) for (const v of ['off', 'week', 'how', 'after', 'sheet', 'client', 'first']) {
    const p = await b.newPage({ viewport: { width: w, height: h } }); await p.goto('file://' + path.resolve('highlevel/sections/look-call-now.html') + '#' + v, { waitUntil: 'domcontentloaded' }); await p.waitForTimeout(150);
    out.push(w + ' ' + v + ': ' + await p.evaluate(() => { const r = document.querySelector('.snp:not([hidden])'), W = innerWidth, bad = [];
      const lum = c => { const m = (c.match(/[\d.]+/g) || []).map(Number), f = x => { x /= 255; return x <= .03928 ? x / 12.92 : Math.pow((x + .055) / 1.055, 2.4); }; return .2126 * f(m[0]) + .7152 * f(m[1]) + .0722 * f(m[2]); };
      const bg = e => { for (; e; e = e.parentElement) { const c = getComputedStyle(e).backgroundColor; if (!/, 0\)|transparent/.test(c)) return c; } return 'rgb(255,255,255)'; };
      let n = 0, minc = 99, mint = 99, mc = '', mt = ''; r.querySelectorAll('.cnw *, .cnw').forEach(e => { const q = e.getBoundingClientRect(); if (!q.width) return; n++;
        if (q.right > W + 1 || q.left < -1) bad.push('out ' + e.className + ' ' + Math.round(q.right)); if (e.scrollWidth > e.clientWidth + 2 && getComputedStyle(e).display !== 'inline' && !e.matches('.cnw-sw')) bad.push('clip ' + (e.className || e.tagName) + ' ' + e.scrollWidth + '/' + e.clientWidth);
        if ([...e.childNodes].some(x => x.nodeType === 3 && x.data.trim())) { const a = lum(getComputedStyle(e).color), z = lum(bg(e)), k = (Math.max(a, z) + .05) / (Math.min(a, z) + .05); if (k < minc) { minc = k; mc = e.textContent.slice(0, 24); } }
        if (e.tagName === 'BUTTON' && !e.matches('.cnw-sw') && q.height < mint) { mint = q.height; mt = e.textContent.slice(0, 18); } });
      const hero = r.querySelector('.cnw-nx'), hr = hero && hero.getBoundingClientRect(), two = r.querySelector('.cnw-two'), col = two ? getComputedStyle(two).gridTemplateColumns.split(' ').length : 0, nx = r.querySelector('.cnw-nx h3');
      return n + ' els, cols ' + col + ', contrast ' + minc.toFixed(1) + ' (' + mc + '), button ' + Math.round(mint) + ' (' + mt + ')' + (hr ? ', hero ' + [hr.left, hr.top, hr.width, hr.height].map(Math.round) + ' h3 ' + getComputedStyle(nx).fontSize + ' ' + getComputedStyle(nx).color : '') + (bad.length ? ' BAD ' + [...new Set(bad)].slice(0, 6).join('; ') : ' fine'); })); await p.close(); }
  for (let i = 0; i < out.length; i += 7) console.log('::notice title=look' + i / 7 + '::' + out.slice(i, i + 7).join('%0A')); await b.close(); })();
