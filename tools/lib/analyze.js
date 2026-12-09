'use strict';
/*
 * Reads one live HTML file the way a browser would split it up, and reports what could break it.
 * No npm install needed (the JavaScript parser, acorn, is copied into tools/vendor), so Netlify can
 * run it as its build step.
 */
const vm = require('vm');
const acorn = require('../vendor/acorn.js');

const RAW_TEXT = new Set(['script', 'style', 'textarea', 'title', 'xmp', 'noscript']);
const VOID = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'source', 'track', 'wbr']);

function lineAt(src, idx) {
  let n = 1;
  for (let i = src.indexOf('\n'); i !== -1 && i < idx; i = src.indexOf('\n', i + 1)) n++;
  return n;
}

/* Split HTML into tags, raw blocks (script/style/...) and text, the way the browser's tokenizer does. */
function tokenize(src) {
  const out = { tags: [], raw: [], text: [] };
  const lower = src.toLowerCase();
  let i = 0;
  const n = src.length;
  while (i < n) {
    const lt = src.indexOf('<', i);
    if (lt === -1) { out.text.push({ start: i, end: n }); break; }
    if (lt > i) out.text.push({ start: i, end: lt });
    if (src.startsWith('<!--', lt)) {
      const e = src.indexOf('-->', lt + 4);
      i = e === -1 ? n : e + 3;
      continue;
    }
    if (src.startsWith('<!', lt) || src.startsWith('<?', lt)) {
      const e = src.indexOf('>', lt);
      i = e === -1 ? n : e + 1;
      continue;
    }
    const m = /^<(\/?)([a-zA-Z][a-zA-Z0-9-]*)/.exec(src.slice(lt, lt + 64));
    if (!m) { out.text.push({ start: lt, end: lt + 1 }); i = lt + 1; continue; }
    // find the end of the tag, honouring quoted attribute values
    let j = lt + m[0].length, q = null;
    while (j < n) {
      const c = src[j];
      if (q) { if (c === q) q = null; }
      else if (c === '"' || c === "'") q = c;
      else if (c === '>') break;
      j++;
    }
    const tagEnd = Math.min(j + 1, n);
    const name = m[2].toLowerCase();
    const closing = m[1] === '/';
    const attrs = src.slice(lt + m[0].length, j);
    out.tags.push({ name, closing, start: lt, end: tagEnd, attrs, selfClosing: /\/\s*$/.test(attrs) });
    i = tagEnd;
    if (!closing && RAW_TEXT.has(name)) {
      const close = lower.indexOf('</' + name, i);
      const bodyEnd = close === -1 ? n : close;
      out.raw.push({ name, attrs, start: i, end: bodyEnd, tagStart: lt, unclosed: close === -1 });
      i = bodyEnd;
    }
  }
  return out;
}

function attr(attrs, key) {
  const m = new RegExp('(?:^|\\s)' + key + '\\s*=\\s*(?:"([^"]*)"|\'([^\']*)\'|([^\\s>]+))', 'i').exec(attrs);
  return m ? (m[1] ?? m[2] ?? m[3]) : null;
}

/* ---------- CSS ---------- */
function cssBraceProblems(css) {
  // strip comments and strings, then count braces
  const s = css.replace(/\/\*[\s\S]*?\*\//g, '').replace(/"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'/g, '""');
  let depth = 0, minDepth = 0;
  for (const c of s) {
    if (c === '{') depth++;
    else if (c === '}') { depth--; if (depth < minDepth) minDepth = depth; }
  }
  const probs = [];
  if (minDepth < 0) probs.push('a "}" closes something that was never opened');
  if (depth > 0) probs.push(depth + ' "{" never closed (everything after it is ignored by the browser)');
  if (/\/\*(?![\s\S]*\*\/)/.test(css.replace(/\/\*[\s\S]*?\*\//g, ''))) probs.push('a /* comment */ is never closed');
  return probs;
}

/* ---------- visible text that looks like code ---------- */
const CODE_IN_TEXT = [
  [/[#.a-zA-Z\]\)*][^{}<>\n]{0,160}\{\s*[a-z-]+\s*:[^{}]{1,400}\}/, 'CSS rules'],
  [/\bfunction\s*[\w$]*\s*\([^)]*\)\s*\{/, 'JavaScript'],
  [/'\s*\+\s*[\w$.]+\([^)]*\)\s*\+\s*'/, 'JavaScript string-building code'],
  [/\b(?:const|let|var)\s+[\w$]+\s*=\s*[^;\n]{1,120};/, 'JavaScript'],
  [/\b(?:document\.getElementById|addEventListener|innerHTML\s*=|querySelector)\b/, 'JavaScript'],
  [/=>\s*\{/, 'JavaScript'],
];

function codeLikeText(s) {
  for (const [re, label] of CODE_IN_TEXT) {
    const m = re.exec(s);
    if (m) return { label, sample: m[0].slice(0, 120) };
  }
  return null;
}

/* ---------- JavaScript ---------- */
function parseJs(code) {
  return acorn.parse(code, { ecmaVersion: 'latest', sourceType: 'script', locations: true, allowReturnOutsideFunction: false });
}

function topLevelDecls(ast) {
  const decls = [];
  for (const node of ast.body) {
    if (node.type === 'FunctionDeclaration' && node.id) decls.push({ name: node.id.name, kind: 'function', line: node.loc.start.line });
    else if (node.type === 'ClassDeclaration' && node.id) decls.push({ name: node.id.name, kind: 'class', line: node.loc.start.line });
    else if (node.type === 'VariableDeclaration') {
      for (const d of node.declarations) for (const nm of patternNames(d.id)) decls.push({ name: nm, kind: node.kind, line: d.loc.start.line });
    }
  }
  return decls;
}

function patternNames(p, acc = []) {
  if (!p) return acc;
  switch (p.type) {
    case 'Identifier': acc.push(p.name); break;
    case 'ObjectPattern': for (const pr of p.properties) patternNames(pr.type === 'RestElement' ? pr.argument : pr.value, acc); break;
    case 'ArrayPattern': for (const el of p.elements) patternNames(el, acc); break;
    case 'RestElement': patternNames(p.argument, acc); break;
    case 'AssignmentPattern': patternNames(p.left, acc); break;
  }
  return acc;
}

const VALUE_INITS = new Set(['Literal', 'ArrayExpression', 'ObjectExpression', 'BinaryExpression', 'TemplateLiteral', 'UpdateExpression', 'UnaryExpression']);
const INDEX_CALLBACK_METHODS = { forEach: 1, map: 1, filter: 1, some: 1, every: 1, find: 1, findIndex: 1, flatMap: 1, findLast: 1, findLastIndex: 1, reduce: 2, reduceRight: 2 };

/*
 * Finds calls like ei('check') inside a scope where `ei` is a local number/string/array, while a global
 * function called ei() also exists. That is exactly the 2026-11-28 workout-panel crash.
 */
function shadowedCalls(ast, globalFns, freeCalls) {
  const hits = [];
  function newScope(parent, kind, label) { return { parent, kind, label, vars: new Map() }; }
  function declare(scope, name, info) { if (!scope.vars.has(name)) scope.vars.set(name, info); }
  function fnScopeOf(s) { while (s.kind !== 'function' && s.kind !== 'program') s = s.parent; return s; }
  function resolve(scope, name) { for (let s = scope; s; s = s.parent) if (s.vars.has(name)) return { scope: s, info: s.vars.get(name) }; return null; }

  // hoist var + function declarations of one function body (not into nested functions)
  function hoist(body, fscope) {
    (function h(node) {
      if (!node || typeof node.type !== 'string') return;
      if (node.type === 'VariableDeclaration' && node.kind === 'var') {
        for (const d of node.declarations) for (const nm of patternNames(d.id)) declare(fscope, nm, { valueish: d.init ? VALUE_INITS.has(d.init.type) : false, line: d.loc.start.line, how: 'var' });
      }
      if (node.type === 'FunctionDeclaration' || node.type === 'FunctionExpression' || node.type === 'ArrowFunctionExpression' || node.type === 'ClassDeclaration' || node.type === 'ClassExpression') {
        if (node.type === 'FunctionDeclaration' && node.id && node !== body) declare(fscope, node.id.name, { valueish: false, line: node.loc.start.line, how: 'function' });
        return;
      }
      for (const k in node) {
        if (k === 'loc' || k === 'type') continue;
        const v = node[k];
        if (Array.isArray(v)) v.forEach(h); else if (v && typeof v.type === 'string') h(v);
      }
    })(body);
  }

  function walk(node, scope, ctxFn, parentCall, argIndex) {
    if (!node || typeof node.type !== 'string') return;
    switch (node.type) {
      case 'FunctionDeclaration':
      case 'FunctionExpression':
      case 'ArrowFunctionExpression': {
        const label = node.id ? node.id.name : ctxFn;
        const fs = newScope(scope, 'function', label);
        let idxPos = -1;
        if (parentCall && parentCall.callee.type === 'MemberExpression' && !parentCall.callee.computed &&
            argIndex === 0 && Object.prototype.hasOwnProperty.call(INDEX_CALLBACK_METHODS, parentCall.callee.property.name)) {
          idxPos = INDEX_CALLBACK_METHODS[parentCall.callee.property.name];
        }
        node.params.forEach((p, pi) => {
          for (const nm of patternNames(p)) declare(fs, nm, { valueish: true, line: p.loc.start.line, how: pi === idxPos ? 'array index' : 'parameter' });
        });
        if (node.type === 'FunctionExpression' && node.id) declare(fs, node.id.name, { valueish: false, how: 'function' });
        hoist(node.body, fs);
        if (node.body.type === 'BlockStatement') {
          for (const st of node.body.body) {
            if (st.type === 'VariableDeclaration' && st.kind !== 'var') for (const d of st.declarations) for (const nm of patternNames(d.id)) declare(fs, nm, { valueish: d.init ? VALUE_INITS.has(d.init.type) : true, line: d.loc.start.line, how: st.kind });
            if (st.type === 'ClassDeclaration' && st.id) declare(fs, st.id.name, { valueish: false, how: 'class' });
          }
          node.body.body.forEach(st => walk(st, fs, label));
        }
        else walk(node.body, fs, label);
        return;
      }
      case 'BlockStatement':
      case 'StaticBlock': {
        const bs = newScope(scope, 'block', ctxFn);
        for (const st of node.body) {
          if (st.type === 'VariableDeclaration' && st.kind !== 'var') for (const d of st.declarations) for (const nm of patternNames(d.id)) declare(bs, nm, { valueish: d.init ? VALUE_INITS.has(d.init.type) : true, line: d.loc.start.line, how: st.kind });
          if (st.type === 'ClassDeclaration' && st.id) declare(bs, st.id.name, { valueish: false, how: 'class' });
        }
        node.body.forEach(st => walk(st, bs, ctxFn));
        return;
      }
      case 'ForStatement':
      case 'ForInStatement':
      case 'ForOfStatement': {
        const ls = newScope(scope, 'block', ctxFn);
        const init = node.init || node.left;
        if (init && init.type === 'VariableDeclaration' && init.kind !== 'var') {
          for (const d of init.declarations) for (const nm of patternNames(d.id)) declare(ls, nm, { valueish: node.type === 'ForStatement' ? (d.init ? VALUE_INITS.has(d.init.type) : true) : node.type === 'ForInStatement', line: d.loc.start.line, how: 'loop ' + init.kind });
        }
        for (const k of ['init', 'left', 'test', 'update', 'right', 'body']) if (node[k]) walk(node[k], ls, ctxFn);
        return;
      }
      case 'CatchClause': {
        const cs = newScope(scope, 'block', ctxFn);
        if (node.param) for (const nm of patternNames(node.param)) declare(cs, nm, { valueish: true, how: 'catch error' });
        walk(node.body, cs, ctxFn);
        return;
      }
      case 'CallExpression':
      case 'NewExpression': {
        if (node.callee.type === 'Identifier') {
          const nm = node.callee.name;
          const r = resolve(scope, nm);
          if (globalFns.has(nm) && r && r.scope.kind !== 'program' && r.info.valueish) {
            hits.push({ name: nm, inFn: ctxFn || '(top level)', how: r.info.how, line: node.loc.start.line, declLine: r.info.line });
          }
          if ((!r || r.scope.kind === 'program') && freeCalls) {
            if (!freeCalls.has(nm)) freeCalls.set(nm, node.loc.start.line);
          }
        }
        walk(node.callee, scope, ctxFn);
        node.arguments.forEach((a, ai) => walk(a, scope, ctxFn, node, ai));
        return;
      }
      default:
        for (const k in node) {
          if (k === 'loc' || k === 'type') continue;
          const v = node[k];
          if (Array.isArray(v)) v.forEach(c => walk(c, scope, ctxFn)); else if (v && typeof v.type === 'string') walk(v, scope, ctxFn);
        }
    }
  }

  const prog = newScope(null, 'program', null);
  for (const st of ast.body) walk(st, prog, null);
  return hits;
}

/*
 * Analyse one HTML document. Returns { problems:[], warnings:[], info:{} }.
 * `name` is used in messages; `lineOffset` maps template-embedded docs back to the outer file.
 */
function analyzeHtml(src, name, opts = {}) {
  const lineOffset = opts.lineOffset || 0;
  const res = { problems: [], warnings: [], scripts: [], functions: [], ids: new Set(), divOpen: 0, divClose: 0, codeText: [], nested: [] };
  const tok = tokenize(src);
  const L = idx => lineAt(src, idx) + lineOffset;

  for (const r of tok.raw) {
    if (r.unclosed) res.problems.push(`${name} line ${L(r.tagStart)}: <${r.name}> is never closed - everything after it is swallowed.`);
  }

  // static HTML structure
  for (const t of tok.tags) {
    if (t.name === 'div') { if (t.closing) res.divClose++; else res.divOpen++; }
    if (!t.closing) { const id = attr(t.attrs, 'id'); if (id && !/[{}$+'"]/.test(id)) res.ids.add(id); }
  }

  // text the visitor can see that looks like code (CSS/JS sitting outside its block)
  for (const t of tok.text) {
    const s = src.slice(t.start, t.end);
    if (!s.trim()) continue;
    const hit = codeLikeText(s);
    if (hit) res.codeText.push({ line: L(t.start), label: hit.label, sample: hit.sample.replace(/\s+/g, ' ') });
  }

  // style blocks
  for (const r of tok.raw.filter(r => r.name === 'style')) {
    for (const p of cssBraceProblems(src.slice(r.start, r.end))) res.problems.push(`${name} line ${L(r.tagStart)}: <style> block - ${p}.`);
  }

  // script blocks
  for (const r of tok.raw.filter(r => r.name === 'script')) {
    const type = (attr(r.attrs, 'type') || '').toLowerCase();
    const srcAttr = attr(r.attrs, 'src');
    const body = src.slice(r.start, r.end);
    const startLine = L(r.start);
    if (srcAttr) continue;
    if (type === 'text/plain' || type === 'text/html' || type === 'text/template') {
      if (/<html|<body|<script/i.test(body)) {
        const inner = body.replace(/<\\\/script>/gi, '</script>');
        res.nested.push({ id: attr(r.attrs, 'id') || 'template', src: inner, lineOffset: startLine - 1 });
      }
      continue;
    }
    if (type === 'application/json' || type === 'application/ld+json') {
      try { JSON.parse(body); } catch (e) { res.problems.push(`${name} line ${startLine}: JSON block is broken - ${e.message}`); }
      continue;
    }
    if (type === 'module') { res.warnings.push(`${name} line ${startLine}: module script not syntax-checked.`); continue; }
    if (type && !/javascript|ecmascript/.test(type)) continue;

    const entry = { line: startLine, chars: body.length, ast: null, decls: [] };
    // 1) the real engine Chrome uses (V8) - same verdict the browser will give
    try { new vm.Script(body, { filename: name }); }
    catch (e) {
      const m = /:(\d+)/.exec((e.stack || '').split('\n')[0]);
      const at = m ? ` at line ${+m[1] + startLine - 1}` : '';
      res.problems.push(`${name}: JavaScript syntax error in the <script> starting line ${startLine}${at}: ${e.message}. This whole block (${Math.round(body.length / 1024)} KB) would not run.`);
      res.scripts.push(entry);
      continue;
    }
    // 2) acorn, for the structure checks below
    try { entry.ast = parseJs(body); }
    catch (e) {
      const ln = e.loc ? e.loc.line + startLine - 1 : startLine;
      res.problems.push(`${name}: JavaScript syntax error at line ${ln}: ${e.message.replace(/\s*\(\d+:\d+\)$/, '')}.`);
      res.scripts.push(entry);
      continue;
    }
    entry.decls = topLevelDecls(entry.ast).map(d => ({ ...d, line: d.line + startLine - 1 }));
    res.scripts.push(entry);
  }

  // cross-script name clashes (all classic scripts share one global scope)
  const seen = new Map();
  for (const s of res.scripts) for (const d of s.decls) {
    if (!seen.has(d.name)) seen.set(d.name, []);
    seen.get(d.name).push({ ...d, block: s.line });
  }
  res.duplicates = [];
  for (const [nm, list] of seen) {
    if (list.length < 2) continue;
    const lexical = list.filter(d => d.kind === 'let' || d.kind === 'const' || d.kind === 'class');
    const blocks = new Set(list.map(d => d.block));
    if (lexical.length && blocks.size > 1) {
      res.problems.push(`${name}: "${nm}" is declared in two different <script> blocks (lines ${list.map(d => d.line).join(', ')}) and one is let/const/class - the browser refuses to run the later block.`);
    } else if (!lexical.length) {
      res.duplicates.push({ name: nm, kind: list.map(d => d.kind).join('+'), lines: list.map(d => d.line) });
    }
  }

  // global functions + calls that hit a local variable of the same name
  const globalFns = new Set();
  const globalNames = new Set();
  for (const s of res.scripts) for (const d of s.decls) { globalNames.add(d.name); if (d.kind === 'function') globalFns.add(d.name); }
  res.functions = [...globalFns];
  res.shadowCalls = [];
  const freeCalls = new Map();
  for (const s of res.scripts) {
    if (!s.ast) continue;
    const fc = new Map();
    for (const h of shadowedCalls(s.ast, globalFns, fc)) res.shadowCalls.push({ ...h, line: h.line + s.line - 1, declLine: h.declLine ? h.declLine + s.line - 1 : null });
    for (const [k, v] of fc) if (!freeCalls.has(k)) freeCalls.set(k, v + s.line - 1);
    s.ast = null; // free memory
  }

  // names the page makes global some other way: window.X = ..., or guarded with typeof X
  const scriptText = tok.raw.filter(r => r.name === 'script').map(r => src.slice(r.start, r.end)).join('\n');
  for (const m of scriptText.matchAll(/\b(?:window|self|globalThis)\.([A-Za-z_$][\w$]*)\s*=(?!=)/g)) globalNames.add(m[1]);
  for (const m of scriptText.matchAll(/\b(?:window|self|globalThis)\[\s*['"]([A-Za-z_$][\w$]*)['"]\s*\]\s*=(?!=)/g)) globalNames.add(m[1]);
  for (const m of scriptText.matchAll(/(?:^|[;{}\n])\s*([A-Za-z_$][\w$]*)\s*=\s*(?:async\s+)?function\b/g)) globalNames.add(m[1]);
  const guarded = new Set();
  for (const m of src.matchAll(/typeof\s+([A-Za-z_$][\w$]*)/g)) guarded.add(m[1]);
  // functions defined inside code that is itself a string (print/export windows) count for their own buttons
  const definedAnywhere = new Set();
  for (const m of src.matchAll(/function\s+([A-Za-z_$][\w$]*)\s*\(|(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=/g)) definedAnywhere.add(m[1] || m[2]);   // no \b: code inside strings has literal \n before it

  // functions called from onclick="..." style handlers - in static HTML and inside JS-built HTML
  const handlerCalls = new Map();
  for (const m of src.matchAll(/\bon[a-z]{3,20}\s*=\s*\\?["']\s*(?:return\s+|event\.stopPropagation\(\)\s*;\s*|this\.[\w.]+\s*;\s*)?([A-Za-z_$][\w$]*)\s*\(/g)) {
    if (!handlerCalls.has(m[1])) handlerCalls.set(m[1], lineAt(src, m.index) + lineOffset);
  }
  res.globalNames = globalNames;
  res.undefinedCalls = [];
  const known = n => globalNames.has(n) || BROWSER_GLOBALS.has(n) || guarded.has(n) || JS_WORDS.has(n);
  for (const [nm, ln] of freeCalls) if (!known(nm)) res.undefinedCalls.push({ name: nm, line: ln, from: 'script' });
  for (const [nm, ln] of handlerCalls) if (!known(nm) && !definedAnywhere.has(nm) && !freeCalls.has(nm)) res.undefinedCalls.push({ name: nm, line: ln, from: 'button/handler' });
  return res;
}

const JS_WORDS = new Set(['if', 'for', 'while', 'switch', 'return', 'function', 'typeof', 'void', 'new', 'catch', 'with', 'await', 'async']);
const BROWSER_GLOBALS = new Set([
  // libraries the pages load on demand
  'PptxGenJS', 'jspdf', 'jsPDF', 'ZXing', 'supabase', 'Chart', 'html2canvas', 'confetti', 'lottie',
  ...Object.getOwnPropertyNames(globalThis),
  'alert', 'confirm', 'prompt', 'fetch', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'requestAnimationFrame',
  'cancelAnimationFrame', 'requestIdleCallback', 'cancelIdleCallback', 'getComputedStyle', 'matchMedia', 'atob', 'btoa',
  'structuredClone', 'queueMicrotask', 'open', 'close', 'print', 'scrollTo', 'scrollBy', 'scroll', 'focus', 'blur', 'postMessage',
  'Image', 'Audio', 'Option', 'Event', 'CustomEvent', 'KeyboardEvent', 'MouseEvent', 'Blob', 'File', 'FileReader', 'FormData',
  'URL', 'URLSearchParams', 'Headers', 'Request', 'Response', 'AbortController', 'Notification', 'IntersectionObserver',
  'MutationObserver', 'ResizeObserver', 'PerformanceObserver', 'Worker', 'WebSocket', 'XMLHttpRequest', 'DOMParser',
  'XMLSerializer', 'TextEncoder', 'TextDecoder', 'BroadcastChannel', 'MessageChannel', 'EventSource', 'Path2D', 'ImageData',
  'OffscreenCanvas', 'DataTransfer', 'ClipboardItem', 'MediaRecorder', 'MediaStream', 'AudioContext', 'webkitAudioContext',
  'OscillatorNode', 'GainNode', 'SpeechSynthesisUtterance', 'ImageBitmap', 'createImageBitmap', 'FontFace', 'Range', 'Selection',
  'getSelection', 'Touch', 'PointerEvent', 'VideoFrame', 'BarcodeDetector', 'IDBKeyRange', 'indexedDB', 'caches', 'crypto',
  'reportError', 'dispatchEvent', 'addEventListener', 'removeEventListener', 'escape', 'unescape', 'importScripts', 'gtag', 'fbq',
]);

module.exports = { analyzeHtml, tokenize, attr, lineAt, codeLikeText, cssBraceProblems };
