'use strict';

/**
 * 浏览器预览构建器
 *
 * 微信小程序工程（.wxml/.wxss/.json）无法被浏览器直接渲染，而 WorkBuddy 的
 * 应用预览卡是 Web 容器。本脚本把同一份源码编译成单文件自包含 index.html：
 *   - WXML -> JS render 函数（wx:for / wx:if / wx:else / {{}} / bindtap / data-*）
 *   - WXSS + app.wxss -> 内联 CSS（竖屏容器自动旋转为横屏）
 *   - utils/*.js + pages/index/index.js -> CommonJS shim 内的同一份逻辑
 * 因此预览页与小程序共用完全相同的规则引擎、视图模型和事件处理，不是另写一版。
 *
 * 用法：node preview/build.js
 */

const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const write = (p, s) => fs.writeFileSync(path.join(ROOT, p), s, 'utf8');

/* ---------------- WXML 解析 ---------------- */

function tokenize(src) {
  const out = [];
  let i = 0;
  while (i < src.length) {
    const lt = src.indexOf('<', i);
    if (lt < 0) {
      if (i < src.length) out.push({ type: 'text', value: src.slice(i) });
      break;
    }
    if (lt > i) out.push({ type: 'text', value: src.slice(i, lt) });
    let j = lt + 1;
    let quote = null;
    while (j < src.length) {
      const c = src[j];
      if (quote) { if (c === quote) quote = null; }
      else if (c === '"' || c === "'") quote = c;
      else if (c === '>') break;
      j += 1;
    }
    out.push({ type: 'tag', value: src.slice(lt, j + 1) });
    i = j + 1;
  }
  return out;
}

function parseTag(raw) {
  const inner = raw.slice(1, -1).trim();
  if (inner.charAt(0) === '/') return { closing: inner.slice(1).trim().toLowerCase() };
  const head = /^([A-Za-z][\w-]*)/.exec(inner);
  if (!head) return null;
  const rest = inner.slice(head[0].length);
  const attrs = [];
  const re = /([A-Za-z_:][-\w:.]*)\s*=\s*"([^"]*)"|([A-Za-z_:][-\w:.]*)/g;
  let a;
  while ((a = re.exec(rest)) !== null) {
    if (a[1] !== undefined) attrs.push([a[1], a[2]]);
    else attrs.push([a[3], '']);
  }
  return { tag: head[1], attrs: attrs, selfClose: /\/\s*$/.test(rest) };
}

function buildTree(src) {
  const clean = src.replace(/<!--[\s\S]*?-->/g, '');
  const root = { type: 'node', tag: '#root', attrs: [], children: [] };
  const stack = [root];
  tokenize(clean).forEach((t) => {
    if (t.type === 'text') {
      const v = t.value.trim();
      if (v) stack[stack.length - 1].children.push({ type: 'text', value: v });
      return;
    }
    const p = parseTag(t.value);
    if (!p) return;
    if (p.closing) {
      for (let k = stack.length - 1; k > 0; k -= 1) {
        if (stack[k].tag === p.closing) { stack.length = k; break; }
      }
      return;
    }
    const node = { type: 'node', tag: p.tag, attrs: p.attrs, children: [] };
    stack[stack.length - 1].children.push(node);
    if (!p.selfClose) stack.push(node);
  });
  return root;
}

/* ---------------- WXML -> JS ---------------- */

const EXPRS = [];
let uid = 0;
const exprIndex = new Map();
function exprId(text) {
  const key = text.trim();
  if (!exprIndex.has(key)) {
    exprIndex.set(key, EXPRS.length);
    EXPRS.push(key);
  }
  return exprIndex.get(key);
}

function unwrap(v) {
  const m = /^\s*\{\{([\s\S]*?)\}\}\s*$/.exec(v);
  return m ? m[1].trim() : v.trim();
}

/** 把含 {{}} 的属性值编译成字符串拼接表达式 */
function valueExpr(v, scope) {
  const parts = [];
  const re = /\{\{([\s\S]*?)\}\}/g;
  let last = 0;
  let m;
  while ((m = re.exec(v)) !== null) {
    if (m.index > last) parts.push(JSON.stringify(v.slice(last, m.index)));
    parts.push('String(EV(' + exprId(m[1]) + ', ' + scope + '))');
    last = re.lastIndex;
  }
  if (last < v.length) parts.push(JSON.stringify(v.slice(last)));
  if (!parts.length) return JSON.stringify(v);
  return parts.length === 1 ? parts[0] : '(' + parts.join(' + ') + ')';
}

/* 标签映射：<text> 保留同名标签而不是转成 <span>。
 * WXSS 里有 `.cost-bubble text`、`.noble-req text` 这类元素选择器，
 * 一旦转成 span 就会整批失效，预览里的数字会比真机大一圈（16px 兜底），
 * 预览与真机对不上就没法用截图验收。未知标签在浏览器里同样是 inline，布局等价。 */
const TAGMAP = { view: 'div', text: 'text', image: 'img', block: 'span' };
const SKIP_ATTR = (name) => name.indexOf('wx:') === 0;

function attrsOf(node) {
  const a = {};
  node.attrs.forEach((kv) => { a[kv[0]] = kv[1]; });
  return a;
}

function emitText(node, scope, depth, lines) {
  const pad = '  '.repeat(depth);
  const parts = [];
  const re = /\{\{([\s\S]*?)\}\}/g;
  let last = 0;
  let m;
  while ((m = re.exec(node.value)) !== null) {
    if (m.index > last) parts.push(JSON.stringify(node.value.slice(last, m.index)));
    parts.push('ESC(EV(' + exprId(m[1]) + ', ' + scope + '))');
    last = re.lastIndex;
  }
  if (last < node.value.length) parts.push(JSON.stringify(node.value.slice(last)));
  parts.forEach((p) => lines.push(pad + '$h.push(' + p + ');'));
}

function emitTag(node, A, scope, depth, lines) {
  const pad = '  '.repeat(depth);
  const tag = TAGMAP[node.tag] || node.tag;
  lines.push(pad + '$h.push(' + JSON.stringify('<' + tag) + ');');
  node.attrs.forEach((kv) => {
    const name = kv[0];
    const val = kv[1];
    if (SKIP_ATTR(name)) return;
    if (name === 'bindtap' || name === 'catchtap') {
      const key = name === 'bindtap' ? 'data-tap' : 'data-catchtap';
      lines.push(pad + '$h.push(' + JSON.stringify(' ' + key + '="' + val + '"') + ');');
      return;
    }
    if (/^(?:bind|catch)touch(?:start|move|end|cancel)$/.test(name)) {
      const key = name.startsWith('catch')
        ? ('data-catch' + name.slice(5))
        : ('data-' + name.slice(4));
      lines.push(pad + '$h.push(' + JSON.stringify(' ' + key + '="' + val + '"') + ');');
      return;
    }
    // 表单与原生头像选择：H5 预览里用等价的 DOM 事件委托模拟，
    // 小程序端仍使用原来的 bindinput / bindblur / bindchooseavatar。
    if (name === 'bindinput' || name === 'bindblur' || name === 'bindchange') {
      const key = name === 'bindinput' ? 'data-input'
        : (name === 'bindblur' ? 'data-blur' : 'data-change');
      lines.push(pad + '$h.push(' + JSON.stringify(' ' + key + '="' + val + '"') + ');');
      return;
    }
    if (name === 'bindchooseavatar') {
      lines.push(pad + '$h.push(' + JSON.stringify(' data-avatar="' + val + '"') + ');');
      return;
    }
    lines.push(pad + '$h.push(' + JSON.stringify(' ' + name + '="') + ');');
    lines.push(pad + '$h.push(ESC(' + valueExpr(val, scope) + '));');
    lines.push(pad + '$h.push(' + JSON.stringify('"') + ');');
  });
  lines.push(pad + '$h.push(">");');
  emitChildren(node.children, scope, depth, lines);
  lines.push(pad + '$h.push(' + JSON.stringify('</' + tag + '>') + ');');
}

function emitNode(node, scope, depth, lines) {
  const pad = '  '.repeat(depth);
  if (node.type === 'text') { emitText(node, scope, depth, lines); return; }
  const A = attrsOf(node);
  if (A['wx:for']) {
    const id = ++uid;
    const childScope = '$s' + id;
    const list = '$list' + id;
    const idx = '$i' + id;
    lines.push(pad + 'var ' + list + ' = EV(' + exprId(unwrap(A['wx:for'])) + ', ' + scope + ') || [];');
    lines.push(pad + 'for (var ' + idx + ' = 0; ' + idx + ' < ' + list + '.length; ' + idx + '++) {');
    lines.push(pad + '  var ' + childScope + ' = Object.create(' + scope + ');');
    lines.push(pad + '  ' + childScope + '.item = ' + list + '[' + idx + '];');
    lines.push(pad + '  ' + childScope + '.index = ' + idx + ';');
    if (A['wx:for-item'] && A['wx:for-item'] !== 'item') {
      lines.push(pad + '  ' + childScope + '.' + A['wx:for-item'] + ' = ' + list + '[' + idx + '];');
    }
    if (A['wx:for-index'] && A['wx:for-index'] !== 'index') {
      lines.push(pad + '  ' + childScope + '.' + A['wx:for-index'] + ' = ' + idx + ';');
    }
    emitTag(node, A, childScope, depth + 1, lines);
    lines.push(pad + '}');
  } else {
    emitTag(node, A, scope, depth, lines);
  }
}

function emitChildren(children, scope, depth, lines) {
  const pad = '  '.repeat(depth);
  for (let i = 0; i < children.length; i += 1) {
    const c = children[i];
    if (c.type === 'text') { emitNode(c, scope, depth, lines); continue; }
    const A = attrsOf(c);
    if (A['wx:if']) {
      lines.push(pad + 'if (EV(' + exprId(unwrap(A['wx:if'])) + ', ' + scope + ')) {');
      emitNode(c, scope, depth + 1, lines);
      while (i + 1 < children.length) {
        const next = children[i + 1];
        if (!next || next.type !== 'node') break;
        const NA = attrsOf(next);
        if (NA['wx:elif']) {
          lines.push(pad + '} else if (EV(' + exprId(unwrap(NA['wx:elif'])) + ', ' + scope + ')) {');
          emitNode(next, scope, depth + 1, lines);
          i += 1;
        } else if (NA['wx:else'] !== undefined) {
          lines.push(pad + '} else {');
          emitNode(next, scope, depth + 1, lines);
          i += 1;
          break;
        } else {
          break;
        }
      }
      lines.push(pad + '}');
    } else if (A['wx:elif'] || A['wx:else'] !== undefined) {
      // 已由前一个 wx:if 链消费
    } else {
      emitNode(c, scope, depth, lines);
    }
  }
}

function compileWxml(wxml) {
  const tree = buildTree(wxml);
  const lines = [];
  emitChildren(tree.children, '$s', 1, lines);
  const body = '  var $h = [];\n  var $s = data;\n' + lines.join('\n') + '\n  return $h.join("");';
  // 用 new Function 在构建期做一次语法校验，确保生成的渲染函数可执行
  try { new Function('data', 'EV', 'ESC', body); }
  catch (err) { throw new Error('编译后的 render 函数语法错误: ' + err.message + '\n' + body); }
  return {
    exprs: EXPRS.slice(),
    body: compactRenderBody(body)
  };
}

/**
 * 无损压缩 render 函数体：只删缩进与换行，不碰任何字符串内容。
 * ------------------------------------------------------------------
 * wcc 风格的产物是逐行 `$h.push(...)`，光缩进和换行就占 100KB+。
 * 这里做的是**语法感知**的空白折叠：先扫描出字符串字面量区间，
 * 只在区间之外动手，因此 `$h.push("  ")` 这类含空格的文本节点不受影响。
 *
 * 不做标识符重命名、不做语句合并 —— 那会改变栈帧行号、让线上报错难定位，
 * 而且收益远小于风险。
 */
function compactRenderBody(body) {
  const out = [];
  let i = 0;
  const n = body.length;
  // 收集「可安全删除」的空白位置：字符串与正则字面量之外
  const kill = new Uint8Array(n);
  while (i < n) {
    const ch = body[i];
    if (ch === '"' || ch === "'" || ch === '`') {
      const quote = ch;
      i += 1;
      while (i < n) {
        if (body[i] === '\\') { i += 2; continue; }
        if (body[i] === quote) { i += 1; break; }
        i += 1;
      }
      continue;
    }
    if (ch === '/' && body[i + 1] === '/') {
      while (i < n && body[i] !== '\n') { kill[i] = 1; i += 1; }
      continue;
    }
    if (ch === '/' && body[i + 1] === '*') {
      kill[i] = 1; kill[i + 1] = 1; i += 2;
      while (i < n && !(body[i] === '*' && body[i + 1] === '/')) { kill[i] = 1; i += 1; }
      if (i < n) { kill[i] = 1; kill[i + 1] = 1; i += 2; }
      continue;
    }
    // 行首缩进：render 体里缩进纯装饰，整段删。
    // （不能只看「空白后是否紧跟换行」—— 缩进后面跟的是代码，
    //   只按那个条件判断会漏掉绝大部分缩进。）
    if (ch === ' ' || ch === '\t') {
      let j = i;
      while (j < n && (body[j] === ' ' || body[j] === '\t')) j += 1;
      // 只删「行首」缩进：前一个字符是换行或串首
      if (i === 0 || body[i - 1] === '\n') {
        for (let k = i; k < j; k += 1) kill[k] = 1;
      } else if (body[j] === '\n') {
        // 行尾空白
        for (let k = i; k < j; k += 1) kill[k] = 1;
      }
      i = j;
      continue;
    }
    // 换行：render 体里每条语句独立成行，删掉换行前需保证不断词
    if (ch === '\n') {
      // 下一行若以 . 或 ( 开头，说明是续行，保留换行（保险）
      let j = i + 1;
      while (j < n && (body[j] === ' ' || body[j] === '\t')) j += 1;
      const next = body[j];
      if (next === '.' || next === '(' || next === '[') { i += 1; continue; }
      kill[i] = 1;
      i += 1;
      continue;
    }
    i += 1;
  }
  for (let k = 0; k < n; k += 1) if (!kill[k]) out.push(body[k]);
  const compact = out.join('');
  // 压缩后必须仍然可执行，否则宁可放弃压缩
  try { new Function('data', 'EV', 'ESC', compact); }
  catch (err) {
    console.warn('[build] render 压缩后语法校验失败，回退到未压缩版本：' + err.message);
    return body;
  }
  return compact;
}

/* ---------------- 组装单文件 HTML ---------------- */

const wxml = read('pages/index/index.wxml');
const compiled = compileWxml(wxml);

// nickname 必须排在最前：__def 是立即执行（不是惰性注册），
// 其余模块在函数体顶部就 require 它，排在后面会 module not found。
const moduleFiles = [
  ['nickname', 'utils/nickname.js'],
  ['game-data', 'utils/game-data.js'],
  // game-engine 依赖 entertainment，故 entertainment 必须排在它前面；
  // 而 entertainment 依赖 game-data，已满足。顺序错会 module not found。
  ['entertainment', 'utils/entertainment.js'],
  ['game-engine', 'utils/game-engine.js'],
  ['ai', 'utils/ai.js'],
  ['theme', 'utils/theme.js'],
  ['room', 'utils/room.js'],
  ['wechat-auth', 'utils/wechat-auth.js'],
  ['user', 'utils/user.js'],
  ['friend', 'utils/friend.js'],
  ['chat', 'utils/chat.js'],
  // honor 零依赖纯数据映射，但 leaderboard 现在依赖它（天梯榜头像框），
  // __def 是立即执行，必须排在 leaderboard 前面，否则 module not found。
  ['honor', 'utils/honor.js'],
  ['leaderboard', 'utils/leaderboard.js'],
  // 零依赖纯数据层，放最后即可；__def 是立即执行，若它 require 了别的模块，
  // 那些模块必须排在它前面（nickname 当初就是因为排末尾才报 module not found）
  ['reset-vote', 'utils/reset-vote.js'],
  // 音效引擎零依赖；H5 预览里 wx 是空壳、没有 createWebAudioContext，
  // sound.js 会自动静默降级，不留任何报错
  ['sound', 'utils/sound.js']
];

const moduleDefs = moduleFiles.map(([name, file]) => (
  '__def(' + JSON.stringify(name) + ', function (module, exports, require) {\n' +
  read(file).replace(/^'use strict';?\s*/, '') + '\n});'
)).join('\n');

const pageCode = read('pages/index/index.js').replace(/^'use strict';?\s*/, '');

const renderRuntime = `
var EXPR_TEXTS = ${JSON.stringify(compiled.exprs)};
var EXPR_CACHE = {};
function EV(id, scope) {
  var fn = EXPR_CACHE[id] || (EXPR_CACHE[id] = new Function('$s', 'with ($s) { return (' + EXPR_TEXTS[id] + '); }'));
  return fn(scope);
}
function ESC(v) {
  if (v === null || v === undefined) return '';
  return String(v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}
window.renderStage = function (data) {
${compiled.body}
};
`;

const bundle = `
(function () {
  var __modules = {};
  function __resolve(p) { return p.split('/').pop().replace(/\\.js$/, ''); }
  function __require(p) {
    var k = __resolve(p);
    if (!__modules[k]) throw new Error('module not found: ' + p);
    return __modules[k];
  }
  function __def(name, fn) {
    var m = { exports: {} };
    fn(m, m.exports, __require);
    __modules[name] = m.exports;
  }

${moduleDefs}

${renderRuntime}

  window.__pageConfig = null;
  function Page(cfg) { window.__pageConfig = cfg; }
  (function (module, exports, require) {
${pageCode}
  })({ exports: {} }, {}, __require);
})();
`.replace(/<\/script/gi, '<\\/script');

const boot = `
(function () {
  // 竖屏容器由 CSS 旋转 #frame 承担，逻辑窗口恒为横屏，舞台因此始终按横屏比例缩放。
  function logicalSize() {
    var w = window.innerWidth;
    var h = window.innerHeight;
    return w >= h
      ? { windowWidth: w, windowHeight: h }
      : { windowWidth: h, windowHeight: w };
  }
  window.wx = {
    getWindowInfo: logicalSize,
    getSystemInfoSync: logicalSize,
    showModal: function (o) {
      var ok = window.confirm((o.title || '') + '\\n\\n' + (o.content || ''));
      if (o.success) o.success({ confirm: ok, cancel: !ok });
      if (o.complete) o.complete();
    },
    showToast: function () {},
    vibrateShort: function () {},
    // 音效：把小程序 API 映射到浏览器原生 WebAudio，让 H5 预览也能听到声音。
    // 浏览器没有该 API 时返回 undefined，sound.js 会自行降级为静默。
    //
    // 注意：这里刻意不提供 getStorageSync/setStorageSync。
    // utils/room.js 的 backend() 用「三个存储方法是否齐全」判断能否把 wx 当后端，
    // 一旦补上一部分就会抢占 localStorage 分支，反而让 H5 预览拿不到同一份数据。
    // 预览环境的存储继续走 room.js 自己的 localStorage/内存回退。
    createWebAudioContext: (function () {
      var A = window.AudioContext || window.webkitAudioContext;
      if (!A) return undefined;
      var shared = null;
      return function () {
        if (!shared) { try { shared = new A(); } catch (e) { return undefined; } }
        return shared;
      };
    })()
  };

  var cfg = window.__pageConfig;
  if (!cfg) { document.body.innerHTML = '<p style="color:#f6ead8;padding:24px">页面初始化失败：未捕获到 Page 配置</p>'; return; }
  var page = {};
  Object.keys(cfg).forEach(function (k) { page[k] = cfg[k]; });
  page.data = Object.assign({}, cfg.data);

  var host = document.getElementById('host');
  function draw() {
    try { host.innerHTML = window.renderStage(page.data); }
    catch (err) { console.error('[splendor] render failed:', err); }
  }
  page.setData = function (patch) {
    var keys = Object.keys(patch || {});
    keys.forEach(function (k) { this.data[k] = patch[k]; }, this);
    if (keys.length === 1 && keys[0] === 'toast' && !patch.toast) {
      var toastEl = host.querySelector ? host.querySelector('.stage-toast') : null;
      if (toastEl && toastEl.parentNode) toastEl.parentNode.removeChild(toastEl);
      return;
    }
    if (keys.length > 0 && keys.every(function (k) {
      return k === 'floatScoreDeltas' || k === 'floatTokenDeltas';
    }) && (!patch.floatScoreDeltas || !patch.floatScoreDeltas.length) &&
         (!patch.floatTokenDeltas || !patch.floatTokenDeltas.length)) {
      var floatEls = host.querySelectorAll ? host.querySelectorAll('.float-delta') : [];
      for (var fi = 0; fi < floatEls.length; fi += 1) {
        if (floatEls[fi].parentNode) floatEls[fi].parentNode.removeChild(floatEls[fi]);
      }
      return;
    }
    if (keys.length === 1 && keys[0] === 'turnClock' && patch.turnClock && page.data.screen === 'game') {
      var tc = patch.turnClock;
      var clockEl = host.querySelector('.turn-clock');
      var numEl = host.querySelector('.turn-clock-num');
      var fillEl = host.querySelector('.turn-clock-fill');
      if (tc.on && clockEl && numEl && fillEl) {
        clockEl.className = 'turn-clock' + (tc.urgent ? ' is-urgent' : '') + (page.data.isMyTurn ? ' is-mine' : '');
        numEl.textContent = tc.text;
        fillEl.className = 'turn-clock-fill' + (tc.urgent ? ' is-urgent' : '');
        fillEl.style.width = tc.pct + '%';
        return;
      }
    }
    if (keys.length > 0 && keys.every(function (k) {
      return k === 'menuX' || k === 'menuY' || k === 'menuDirClass';
    }) && page.data.screen === 'game') {
      var dockEl = host.querySelector ? host.querySelector('.game-menu-dock') : null;
      if (dockEl) {
        if (patch.menuX !== undefined) dockEl.style.left = patch.menuX + 'px';
        if (patch.menuY !== undefined) dockEl.style.top = patch.menuY + 'px';
        if (patch.menuDirClass !== undefined) {
          dockEl.className = 'game-menu-dock ' + patch.menuDirClass + (page.data.menuOpen ? ' is-open' : '');
        }
        return;
      }
    }
    draw();
  };

  // 事件委托：模拟 bindtap（冒泡）与 catchtap（阻断冒泡）
  host.addEventListener('click', function (e) {
    var el = e.target;
    while (el && el !== host) {
      var fn = el.getAttribute && el.getAttribute('data-tap');
      var isCatch = false;
      if (!fn && el.getAttribute) {
        fn = el.getAttribute('data-catchtap');
        isCatch = !!fn;
      }
      if (fn && typeof page[fn] === 'function') {
        var ds = {};
        for (var i = 0; i < el.attributes.length; i += 1) {
          var a = el.attributes[i];
          if (a.name.indexOf('data-') === 0 &&
              !/^data-(?:tap|catchtap|input|blur|change|avatar|(?:catch)?touch(?:start|move|end|cancel))$/.test(a.name)) {
            var key = a.name.slice(5).replace(/-([a-z])/g, function (_, c) { return c.toUpperCase(); });
            ds[key] = a.value;
          }
        }
        page[fn]({ type: 'tap', currentTarget: { dataset: ds }, target: { dataset: ds } });
        if (isCatch) break;
      }
      el = el.parentNode;
    }
  });

  // 原生 hover-class 的按压反馈也要出现在 H5；不改 tap 业务或页面数据。
  var hoverElement = null;
  var hoverNames = [];
  function clearHover() {
    if (hoverElement && hoverElement.classList) {
      hoverNames.forEach(function (name) { hoverElement.classList.remove(name); });
    }
    hoverElement = null;
    hoverNames = [];
  }
  host.addEventListener('pointerdown', function (e) {
    clearHover();
    var el = e.target;
    while (el && el !== host) {
      var names = el.getAttribute && el.getAttribute('hover-class');
      if (names && names !== 'none' && el.classList) {
        hoverElement = el;
        hoverNames = names.split(' ').filter(Boolean);
        hoverNames.forEach(function (name) { el.classList.add(name); });
        break;
      }
      el = el.parentNode;
    }
  });
  if (typeof document.addEventListener === 'function') {
    document.addEventListener('pointerup', clearHover);
    document.addEventListener('pointercancel', clearHover);
  }

  // 触摸 / 鼠标拖拽委托：模拟 bindtouchstart / catchtouchmove / bindtouchend，支持悬浮菜单拖拽
  function findTouchHost(startEl, attr, catchAttr) {
    var el = startEl;
    while (el && el !== host) {
      if (el.getAttribute && (el.getAttribute(attr) || el.getAttribute(catchAttr))) return el;
      el = el.parentNode;
    }
    return null;
  }
  function dispatchTouch(el, attr, catchAttr, type, pt, e) {
    if (!el || !el.getAttribute) return;
    var fn = el.getAttribute(catchAttr) || el.getAttribute(attr);
    var isCatch = !!el.getAttribute(catchAttr);
    if (fn && typeof page[fn] === 'function') {
      if (isCatch && e && e.preventDefault) e.preventDefault();
      page[fn]({
        type: type,
        touches: [{ clientX: pt.clientX, clientY: pt.clientY }],
        changedTouches: [{ clientX: pt.clientX, clientY: pt.clientY }],
        _rotated90: window.innerWidth < window.innerHeight,
        currentTarget: { dataset: {} },
        target: { dataset: {} }
      });
    }
  }
  var dragAnchor = null;
  host.addEventListener('touchstart', function (e) {
    var pt = e.touches && e.touches[0];
    if (!pt) return;
    var el = findTouchHost(e.target, 'data-touchstart', 'data-catchtouchstart');
    if (!el) return;
    dragAnchor = el;
    dispatchTouch(el, 'data-touchstart', 'data-catchtouchstart', 'touchstart', pt, e);
  }, { passive: true });
  host.addEventListener('touchmove', function (e) {
    var pt = e.touches && e.touches[0];
    if (!pt || !dragAnchor) return;
    dispatchTouch(dragAnchor, 'data-touchmove', 'data-catchtouchmove', 'touchmove', pt, e);
  }, { passive: false });
  host.addEventListener('touchend', function (e) {
    var pt = (e.changedTouches && e.changedTouches[0]) || { clientX: 0, clientY: 0 };
    if (!dragAnchor) return;
    dispatchTouch(dragAnchor, 'data-touchend', 'data-catchtouchend', 'touchend', pt, e);
    dragAnchor = null;
  });
  host.addEventListener('touchcancel', function (e) {
    var pt = (e.changedTouches && e.changedTouches[0]) || { clientX: 0, clientY: 0 };
    if (!dragAnchor) return;
    dispatchTouch(dragAnchor, 'data-touchcancel', 'data-catchtouchcancel', 'touchcancel', pt, e);
    dragAnchor = null;
  });
  host.addEventListener('mousedown', function (e) {
    if (e.button !== 0) return;
    var el = findTouchHost(e.target, 'data-touchstart', 'data-catchtouchstart');
    if (!el) return;
    dragAnchor = el;
    dispatchTouch(el, 'data-touchstart', 'data-catchtouchstart', 'touchstart', e, e);
  });
  if (typeof document.addEventListener === 'function') {
    document.addEventListener('mousemove', function (e) {
      if (!dragAnchor) return;
      dispatchTouch(dragAnchor, 'data-touchmove', 'data-catchtouchmove', 'touchmove', e, e);
    });
    document.addEventListener('mouseup', function (e) {
      if (!dragAnchor) return;
      dispatchTouch(dragAnchor, 'data-touchend', 'data-catchtouchend', 'touchend', e, e);
      dragAnchor = null;
    });
  }

  // 表单事件委托：模拟 bindinput / bindchange（小程序端仍用原生绑定）
  function formEvent(type, attr) {
    host.addEventListener(type, function (e) {
      var el = e.target;
      while (el && el !== host) {
        var fn = el.getAttribute && el.getAttribute(attr);
        if (fn && typeof page[fn] === 'function') {
          page[fn]({
            type: type,
            detail: { value: el.value },
            currentTarget: { dataset: {} },
            target: { dataset: {} }
          });
          break;
        }
        el = el.parentNode;
      }
    });
  }
  formEvent('input', 'data-input');
  formEvent('change', 'data-change');

  // chooseAvatar 是微信原生能力；预览回传空 detail，由页面提示改用预设头像
  host.addEventListener('click', function (e) {
    var el = e.target;
    while (el && el !== host) {
      var fn = el.getAttribute && el.getAttribute('data-avatar');
      if (fn && typeof page[fn] === 'function') {
        page[fn]({ type: 'chooseavatar', detail: {}, currentTarget: { dataset: {} } });
        break;
      }
      el = el.parentNode;
    }
  });

  if (page.onLoad) page.onLoad();
  if (page.onShow) page.onShow();
  window.addEventListener('resize', function () { if (page.onResize) page.onResize(); });
  window.addEventListener('orientationchange', function () { if (page.onResize) page.onResize(); });
  window.__splendorPage = page;
})();
`.replace(/<\/script/gi, '<\\/script');

/**
 * 修正 WXSS 内 url() 的相对路径。
 * ------------------------------------------------------------------
 * WXSS 里的相对路径以「该 wxss 文件所在目录」为基准，但预览把所有样式
 * 内联进根目录的 index.html，基准目录变了，路径就会 404。
 * 这里把每个文件里的 ../ 前缀按它相对项目根的深度换算成预览页可用的路径。
 *
 * 例：pages/index/lobby-pixel.wxss 里的 ../../assets/x.png
 *     → 文件在 pages/index（深度 2），../../ 正好回到根，结果为 assets/x.png
 */
/**
 * H5 预览专用：把大厅素材内联成 base64 data URI。
 * ------------------------------------------------------------------
 * 曾经这里走 preview/h5-assets/ 相对路径外链，理由是「省体积，避免单文件
 * >2MB」。那是错的：应用预览卡是 Web 容器，只保证 index.html 这一个文件
 * 自包含，同级目录的相对路径在容器里全部 404 —— 大厅 52 张像素素材一张
 * 都加载不出来，只剩文字和细线边框。
 *
 * 这个缺陷长期被掩盖：index.wxss 里 55 个旧 guild-* 定义是纯 CSS 渐变、
 * 不依赖图片，它们覆盖像素版后「看起来有样式」（旧版拟物大厅）。删除这些
 * 旧定义后像素版 CSS 生效，图片缺失才暴露出来。
 *
 * 现在直接内联，与小程序端 pages/index/lobby-pixel.generated.wxss 用的是
 * **同一批字节**（都由 build-lobby-inline.py 产出），H5 与小程序所见一致。
 * 实测 index.html 约 1.98MiB，仍在 2MiB 单文件上限内。
 */
function h5LobbyCss() {
  const tpl = fs.readFileSync(path.join(ROOT, 'preview/lobby-pixel.template.wxss'), 'utf8');
  const manifest = JSON.parse(fs.readFileSync(
    path.join(ROOT, 'preview/h5-assets/manifest.json'), 'utf8'));
  return tpl.replace(/url\("(\.\.\/\.\.\/assets\/lobby2\/[^"]+)"\)/g, function (whole, key) {
    const f = manifest[key];
    if (!f) throw new Error('h5-assets manifest 缺少映射：' + key);
    const buf = fs.readFileSync(path.join(ROOT, 'preview/h5-assets', f));
    return 'url("data:image/webp;base64,' + buf.toString('base64') + '")';
  });
}

function resolveWxssUrls(rel, depth) {
  const src = read(rel);
  if (depth > 4) return src;
  const dirDepth = path.posix.dirname(rel).split('/').filter(function (p) { return p && p !== '.'; }).length;
  const fix = function (text) {
    return text.replace(/url\((["']?)((?:\.\.\/)+)([^)"']+)\1\)/g, function (whole, q, dots, rest) {
      // 每个 ../ 消掉一层目录
      const layers = (dots.match(/\.\.\//g) || []).length;
      if (layers !== dirDepth) return whole;      // 深度不一致说明不是从根算的，保持原样
      return 'url(' + q + rest + q + ')';
    });
  };
  const out = fix(src);
  return out.replace(/@import\s+["']([^"']+)["']\s*;/g, function (_, f) {
    const child = path.posix.join(path.posix.dirname(rel), f);
    if (child === 'pages/index/lobby-pixel.generated.wxss') {
      return '\n/* H5: 大厅图片内联 base64 —— 应用卡容器只保证 index.html 自包含 */\n'
        + h5LobbyCss() + '\n';
    }
    return '\n/* ' + child + ' */\n' + resolveWxssUrls(child, depth + 1) + '\n';
  });
}

const wxss = resolveWxssUrls('app.wxss', 0) + '\n' + resolveWxssUrls('pages/index/index.wxss', 0);

const css = `
html, body {
  margin: 0;
  padding: 0;
  width: 100%;
  height: 100%;
  overflow: hidden;
  background: #1c0e16;
  color: #f6ead8;
  font-family: -apple-system, BlinkMacSystemFont, "PingFang SC", "Helvetica Neue", sans-serif;
}
#frame {
  position: absolute;
  left: 0;
  top: 0;
  width: 100vw;
  height: 100vh;
  overflow: hidden;
}
#host, #host * { box-sizing: border-box; }
#host { width: 100%; height: 100%; }
/* 竖屏手机框：把整个横屏画布顺时针旋转 90° 并交换宽高，精确铺满容器。
   用 transform-origin: top left + rotate/translate 组合，避免 translate(-50%,-50%)
   的百分比基准在旋转坐标系下产生偏移。 */
@media (orientation: portrait) {
  #frame {
    width: 100vh;
    height: 100vw;
    left: 0;
    top: 0;
    transform-origin: top left;
    transform: rotate(90deg) translate(0, -100%);
  }
}
`;
// 必须放在 WXSS 之后：原始 .viewport 是 height:100vh，竖屏旋转后容器高度只有 100vw，
// 若不覆盖，舞台会按 100vh 居中而整体下移，底部资产栏被裁到容器外。
const cssOverride = `
#host .viewport { width: 100%; height: 100%; }
`;

const html = `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no, viewport-fit=cover">
<title>璀璨宝石 · 横屏牌桌预览</title>
<style>
${css}
${wxss}
${cssOverride}
</style>
</head>
<body>
<div id="frame"><div id="host"></div></div>
<script>${bundle}</script>
<script>${boot}</script>
</body>
</html>
`;

write('index.html', html);

// 同时输出一份可独立检查的渲染函数，便于排错
write('preview/render.generated.js', renderRuntime);

console.log('已生成 index.html（' + (Buffer.byteLength(html) / 1024).toFixed(1) + ' KB）');
console.log('WXML 表达式 ' + compiled.exprs.length + ' 个，render 函数 ' + compiled.body.split('\n').length + ' 行');
