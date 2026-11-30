'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const ROOT = path.resolve(__dirname, '..');

function read(rel) { return fs.readFileSync(path.join(ROOT, rel), 'utf8'); }
function fail(msg) { console.error('FAIL: ' + msg); process.exitCode = 1; }
function ok(msg) { console.log('OK  ' + msg); }

// 1. 严格 JSON
const jsonFiles = ['app.json', 'project.config.json', 'sitemap.json', 'pages/index/index.json', '.workbuddy/miniprogram-scaffold.json'];
jsonFiles.forEach(function (f) {
  try { JSON.parse(read(f)); ok('JSON ' + f); }
  catch (e) { fail('JSON ' + f + ' -> ' + e.message); }
});
const appJson = JSON.parse(read('app.json'));
if (!appJson.pages || !appJson.pages.length) fail('app.json pages 为空');
if (appJson.lazyCodeLoading !== 'requiredComponents') fail('缺少 lazyCodeLoading');
appJson.pages.forEach(function (p) {
  ['js', 'wxml'].forEach(function (ext) {
    if (!fs.existsSync(path.join(ROOT, p + '.' + ext))) fail('缺少页面文件 ' + p + '.' + ext);
  });
});
ok('app.json pages / lazyCodeLoading / 页面文件齐全');

// 2. JS 语法
const jsFiles = ['app.js', 'pages/index/index.js', 'utils/game-data.js', 'utils/game-engine.js', 'utils/ai.js'];
jsFiles.forEach(function (f) {
  const src = read(f);
  try { new Function(src); ok('JS 语法 ' + f); }
  catch (e) { fail('JS 语法 ' + f + ' -> ' + e.message); }
});

// 3. WXML 标签平衡
const wxml = read('pages/index/index.wxml');
const tagRe = /<\/?([a-zA-Z][\w-]*)([^>]*?)(\/?)>/g;
const stack = [];
let m;
const VOID = [];
while ((m = tagRe.exec(wxml)) !== null) {
  const full = m[0];
  const name = m[1];
  const selfClose = m[3] === '/' || /\/\s*$/.test(full);
  if (full.startsWith('</')) {
    if (stack.length === 0 || stack[stack.length - 1] !== name) {
      fail('WXML 标签闭合不匹配，遇到 </' + name + '>，栈顶=' + (stack[stack.length - 1] || '空'));
      break;
    }
    stack.pop();
  } else if (!selfClose) {
    stack.push(name);
  }
}
if (stack.length) fail('WXML 存在未闭合标签: ' + stack.join(','));
else ok('WXML 标签闭合平衡');

// 3.1 舞台必须包住全部屏幕层与弹层。
// 顶层只有 [viewport] 一个节点、其次是 [stage]。任何一个 </view> 写多了，
// 后面的 room-screen / 所有 overlay 就会掉出 .stage —— 它们不再被
// transform:scale() 缩放，按 1080px 逻辑坐标 1:1 渲染，手机屏宽 844px，
// 弹窗右边直接出屏（2026-11-10 好友弹窗事故）。标签仍然「平衡」，上面的
// 检查抓不到，必须单独断言结构。
//
// ⚠️ v6 例外：大厅层（home-screen）是**刻意**移出 .stage 的。
// 它不再用 1080px 逻辑坐标，而是 width/height:100% 铺满真实视口，
// 由 clamp() 令牌跟随视口调尺寸。它出屏的条件本来就不成立，
// 但必须同时满足「确实是 100% 铺满」且「不引用 stageScale」，
// 下面这段单独校验，避免这个例外被滥用成「随便移出去」。
(function () {
  const tagRe2 = /<\/?view\b((?:[^>"']|"[^"]*"|'[^']*')*?)(\/?)>/g;
  const stack2 = [];
  let m2;
  let rootCount = 0;
  let stageDepth = -1;
  const stray = [];
  while ((m2 = tagRe2.exec(wxml)) !== null) {
    const attrs = m2[1];
    const full = m2[0];
    if (full.startsWith('</')) {
      if (!stack2.length) break;
      stack2.pop();
      continue;
    }
    if (!stack2.length) {
      rootCount += 1;
      if (!/class="viewport(?:\s[^"]*)?"/.test(attrs)) stray.push('根节点不是 .viewport');
    } else if (stack2.length === 1 && /\bclass="stage\b/.test(attrs)) {
      stageDepth = 2;
    }
    stack2.push(attrs);
  }
  if (rootCount !== 1) stray.push('根节点数量=' + rootCount + '，应为 1');
  if (stageDepth < 0) stray.push('.stage 不是 .viewport 的第二层');
  // 每个屏幕层 / 弹层都必须在 .stage 内，即深度 ≥ 3
  const deepRe = /<view\b((?:[^>"']|"[^"]*"|'[^']*')*?class="(?:screen-layer|overlay)[^"]*"(?:[^>"']|"[^"]*"|'[^']*')*?)>/g;
  let dm2;
  const depths = [];
  while ((dm2 = deepRe.exec(wxml)) !== null) {
    // 统计该位置之前未闭合的 view 数
    let d = 0;
    const before = wxml.slice(0, dm2.index);
    const re3 = /<\/?view\b(?:[^>"']|"[^"]*"|'[^']*')*?>/g;
    let m3;
    while ((m3 = re3.exec(before)) !== null) {
      if (m3[0].startsWith('</')) d -= 1; else if (!/\/>$/.test(m3[0])) d += 1;
    }
    depths.push({ cls: (dm2[1].match(/class="([^"]*)"/) || [])[1], depth: d });
  }
  // v6：大厅层是唯一允许位于 .stage 之外的屏幕层，前提是它真的铺满视口。
  const V6_VIEWPORT_LAYERS = ['screen-layer home-screen'];
  const out = depths.filter(function (x) {
    if (x.depth >= 2) return false;
    const cls = x.cls || '';
    const exempt = V6_VIEWPORT_LAYERS.some(function (k) { return cls.indexOf(k) >= 0; });
    return !exempt;
  });
  if (stray.length) fail('WXML 舞台结构异常: ' + stray.join('; '));
  else if (out.length) fail('有屏幕层/弹层掉出 .stage（不再随舞台缩放，会 1:1 出屏）: ' + out.map(function (x) { return x.cls; }).join(', '));
  else ok('WXML 舞台完整包住屏幕层与弹层 (' + depths.length + ' 个，大厅为视口级豁免)');
})();

// 3.2 新增 utils 模块必须同时注册进 H5 预览编译器：只改页面 require 而漏了
// moduleFiles，预览里拿到的会是空对象，真机正常、H5 白屏，极难排查。
(function () {
  const buildJs = read('preview/build.js');
  ['chat', 'leaderboard', 'entertainment'].forEach(function (name) {
    const decl = "['" + name + "', 'utils/" + name + ".js']";
    if (buildJs.indexOf(decl) < 0) fail('preview/build.js 未注册模块: ' + name);
  });
  ok('H5 预览模块注册表覆盖新增 utils');
})();

// 3.3 昵称脱敏：展示层不得直接读 .nickname 拼进视图模型。
// 第四十六轮只覆盖了 3 个出口，实测还漏了 8 处（大厅 / 回合提示 / 结算标题 /
// 终局提示 / 贵族等待 / 对手卡 / 设置页首字 / 分享卡片）。逐处改完后，
// 这里锁住「不许再出现裸读」，新增展示位时会被立刻拦下。
(function () {
  const pageSrc = read('pages/index/index.js');
  // 允许的例外：写入 state / 上云 / 建好友关系时保留原值（展示层统一出口负责过滤）、
  // 设置页输入框按设计显示原字、profileDraft 编辑态、注释行。
  const allowed = [
    /const src = \(p && \(p\.nickname \|\| p\.name\)\)/,   // displayName 本体
    /nickname: draft\.nickname \|\| ''/,                    // 设置页输入框
    /nickname: nickname,/,                                  // saveProfile 写入
    /name: that\.profile\.nickname, nickname: that\.profile\.nickname/,  // 登录后写席位
    /p\.nickname = that\.profile\.nickname/,                // 同上
    /p\.name = that\.profile\.nickname/,                    // 同上
    /me\.nickname = name;/,                                 // applySelfProfileToState
    /seat\.nickname = name;/,                               // 同上
    /const name = p\.nickname \|\| '珠宝商';/,               // 同上：写入 state 用原值，
                                                            // 所有展示位在 VM 出口统一过滤
    /L\.entryOf\(p\.uid, p\.nickname/,                      // 榜单上云：存原值，展示层过滤
    /F\.addFriend\(me, found\.uid, found\.nickname\)/,       // 好友关系存原值，列表出口过滤
    /^\s*\*/,                                               // 注释行
    /profileDraft\.nickname/,                               // 编辑草稿
    /const nickname = String\(d\.nickname/                  // 保存前清洗
  ];
  const bad = [];
  pageSrc.split('\n').forEach(function (line, i) {
    if (!/\.nickname\b/.test(line)) return;
    if (allowed.some(function (re) { return re.test(line); })) return;
    // 已经走 displayName / Nick.maskName 的行是安全的
    if (/displayName\(|maskName\(/.test(line)) return;
    bad.push((i + 1) + ': ' + line.trim().slice(0, 90));
  });
  if (bad.length) fail('展示层存在未脱敏的昵称直读（请改用 displayName()）:\n    ' + bad.join('\n    '));
  else ok('昵称脱敏 · 展示层无裸读 .nickname');

  // 分享卡片 desc 会直接展示给别人，也必须过滤
  const roomSrc = read('utils/room.js');
  if (!/desc: Nick\.maskName\(p\.nickname\)/.test(roomSrc)) {
    fail('分享卡片 desc 未脱敏 —— 会把自己的敏感字昵称发给所有人');
  } else ok('昵称脱敏 · 分享卡片 desc');
})();

// 4. 事件绑定必须存在对应 JS 方法
const pageJs = read('pages/index/index.js');
const handlers = new Set();
let hm;
const bindRe = /\b(?:bind|catch)(?:tap|touch|longpress|input|change)="([A-Za-z_$][\w$]*)"/g;
while ((hm = bindRe.exec(wxml)) !== null) handlers.add(hm[1]);
handlers.forEach(function (name) {
  const re = new RegExp('(^|\\n)\\s*' + name + '\\s*\\(', 'm');
  if (!re.test(pageJs)) fail('WXML 绑定了不存在的处理函数: ' + name);
});
ok('WXML 事件处理函数全部存在 (' + handlers.size + ' 个)');

// 5. WXML 顶层数据字段必须在 buildViewModel 返回值 / data 中
const vm = read('pages/index/index.js');
const vmSection = vm.slice(vm.indexOf('function buildViewModel'));
const returnSection = vmSection.slice(vmSection.indexOf('return {'));
const declaredFields = new Set(['item', 'index', 'card', 'cost', 'row', 'req', 'cell', 'ri', 'ci', 'true', 'false']);
let dm;
const fieldRe = /^\s{4}([A-Za-z_$][\w$]*)\s*:/gm;
while ((dm = fieldRe.exec(returnSection)) !== null) declaredFields.add(dm[1]);
// 页面初始 data
['stageScale'].forEach(function (f) { declaredFields.add(f); });

const roots = new Set();
let rm;
const mustacheRe = /\{\{([\s\S]*?)\}\}/g;
while ((rm = mustacheRe.exec(wxml)) !== null) {
  // 去掉字符串字面量和属性访问，只保留根变量
  const expr = rm[1].replace(/'[^']*'|"[^"]*"/g, ' ').replace(/\.\s*[A-Za-z_$][\w$]*/g, ' ');
  const idRe = /[A-Za-z_$][\w$]*/g;
  let im;
  while ((im = idRe.exec(expr)) !== null) roots.add(im[0]);
}
const missing = [];
roots.forEach(function (r) { if (!declaredFields.has(r)) missing.push(r); });
if (missing.length) fail('WXML 引用了未在视图模型中声明的根变量: ' + missing.join(', '));
else ok('WXML 根变量均有对应视图模型声明 (' + roots.size + ' 个)');

// 6. WXSS 括号平衡
const wxss = read('pages/index/index.wxss');
let depth = 0;
for (let i = 0; i < wxss.length; i++) {
  if (wxss[i] === '{') depth += 1;
  if (wxss[i] === '}') depth -= 1;
  if (depth < 0) { fail('WXSS 多余的 }'); break; }
}
if (depth !== 0) fail('WXSS 大括号不平衡，剩余 ' + depth);
else ok('WXSS 大括号平衡');

// 7. 天梯榜布局守卫：这几条约束是反复调试后才稳定的，改坏会导致
//    表格压住公式文字、说明文字被裁、或提示条与半截行重叠。
{
  const rules = [
    // 提示条必须在 body 里作为独立行，不能在 wrap 内绝对定位覆盖
    [/\.leaderboard-scroll-hint\s*\{[^}]*position:\s*static/, '提示条应为独立行（position: static），不能覆盖表格'],
    // wrap 必须与表格同高写死，否则塌陷后提示条上提到表格内部
    [/\.leaderboard-table-wrap\s*\{[^}]*height:\s*\d+px/, 'wrap 必须写死高度，否则塌陷导致提示条错位'],
    // body 必须允许滚动，写 hidden 会静默裁掉说明文字
    // body 的滚动约束由下方「overflow: hidden」独立检查负责（正则跨行匹配不稳）
    // 表格高度上限要留出三行文字的空间
    [/\.leaderboard-table\s*\{[^}]*max-height:\s*\d+px/, '表格需有 max-height 上限'],
  ];
  let bad = [];
  rules.forEach(function (pair) {
    if (!pair[0].test(wxss)) bad.push(pair[1]);
  });
  if (bad.length) fail('天梯榜布局守卫: ' + bad.join('；'));
  else ok('天梯榜布局守卫（提示条独立行 / wrap 定高 / body 可滚 / 表格限高）');

  // 同一条规则里不能同时出现 overflow: hidden 与 overflow-y: auto（后者会被覆盖）
  const bodyRule = /\.leaderboard-body\s*\{([^}]*)\}/.exec(wxss);
  if (bodyRule && /overflow:\s*hidden/.test(bodyRule[1])) {
    fail('leaderboard-body 内不得写 overflow: hidden（会覆盖 overflow-y: auto 并裁掉文字）');
  }
}

// 7.5 房主移出按钮：必须 catchtap，否则冒泡触发整张席位卡的 onRoomSeatTap
if (/bindtap="onRoomKick"/.test(wxml)) {
  fail('移出按钮必须用 catchtap，bindtap 会冒泡到席位卡触发准备 / 机器人切换');
} else if (!/catchtap="onRoomKick"/.test(wxml)) {
  fail('房间席位卡缺少房主「移出」按钮');
} else {
  ok('房主移出按钮使用 catchtap（不冒泡触发整卡）');
}

// 7.6 超时「立即」：旧实现让倒计时归 0 后房主还要再等 12 秒才代打，
// 代码与规则文案必须同时把这段宽限去掉，否则又会变成「算对了但没生效」。
if (/over\s*<\s*12/.test(pageJs)) {
  fail('超时路径不得再保留 12 秒二次宽限，倒计时归 0 必须立即代打');
} else if (/宽限\s*12\s*秒/.test(wxml)) {
  fail('规则文案仍在描述「宽限 12 秒后接管」，与代码不一致');
} else {
  ok('超时立即代打 · 无 12 秒宽限 / 规则文案同步');
}

// 7.6 聊天面板防误触：三态（快捷语 / 表情 / 选目标）必须共用定高容器，
// 否则切换瞬间面板骤缩骤长，手指还停在原位时新条目就长到指尖下，
// 抬手误触到别的条目甚至下面的牌桌。
(function () {
  const wxss = read('pages/index/index.wxss');
  // 运行时 wxss 由 optimize-runtime.py 无损精简过，选择器与 { 之间可能没有空格，
  // 用正则取规则块，不能依赖 '.chat-panel {' 这种精确字符串。
  const panelRule = /\.chat-panel\s*\{([^}]*)\}/.exec(wxss);
  const panelBody = panelRule ? panelRule[1] : '';
  if (!/\.chat-body\s*\{[^}]*height:\s*\d+px/.test(wxss)) {
    fail('聊天面板缺少定高容器 .chat-body —— 三个 tab 高度不一致会导致切换误触');
  } else if (!/animation:\s*chatPanelIn/.test(wxss) || /animation:\s*dialogIn/.test(panelBody)) {
    fail('聊天面板不得再用带位移的 dialogIn —— 入场时元素自己还在移动，抬手会落到邻居上');
  } else {
    ok('聊天面板 · 定高容器 + 无位移入场');
  }
  const chatWxml = wxml;
  const bodyOpen = chatWxml.indexOf('class="chat-body"');
  if (bodyOpen < 0) {
    fail('WXML 未使用 .chat-body 包裹三种面板状态');
  } else {
    // 三个状态的 wx:if 都必须在 .chat-body 之后、其闭合之前
    const after = chatWxml.slice(bodyOpen);
    const okAll = after.indexOf('chat-grid is-text') > 0 &&
      after.indexOf('chat-grid is-emoji') > 0 &&
      after.indexOf('chat-target"') > 0;
    if (!okAll) fail('三态内容未全部放进 .chat-body');
    else ok('聊天面板 · 三态共用定高容器');
  }
})();

// 7.6.1 防误触时间戳必须同时被页面写入与 VM 消费，缺一边等于没锁
(function () {
  const pageSrc2 = read('pages/index/index.js');
  const chatSrc = read('utils/chat.js');
  if (!/tabSwitchAt:\s*ui\.chatTabSwitchAt/.test(pageSrc2) || !/pendingAt:\s*ui\.chatPendingAt/.test(pageSrc2)) {
    fail('页面未把防误触时间戳传给 chatVM');
  } else if (!/TAB_DWELL_MS/.test(chatSrc) || !/TARGET_DWELL_MS/.test(chatSrc)) {
    fail('utils/chat.js 缺少防误触窗口常量');
  } else if (!/Date\.now\(\) - \(this\.ui\.chatTabSwitchAt/.test(pageSrc2) ||
             !/Date\.now\(\) - \(this\.ui\.chatPendingAt/.test(pageSrc2)) {
    fail('页面事件未按防误触窗口短路 —— 常量定义了但没人用');
  } else {
    ok('聊天防误触 · 常量 / VM 判定 / 事件短路三处齐全');
  }
})();

// 7.7 重开投票：弹层按钮必须 catchtap，且预览构建必须注册这个新模块
// （__def 是立即执行，漏注册会在浏览器预览里直接报 module not found）。
if (!/wx:if="\{\{resetVote/.test(wxml)) fail('WXML 缺少重开投票弹层');
['onResetVoteAgree', 'onResetVoteReject', 'onResetVoteRestart', 'onCloseResetVote']
  .forEach(function (name) {
    if (!new RegExp('catchtap="' + name + '"').test(wxml)) {
      fail('投票弹层缺少 ' + name + ' 的 catchtap 绑定');
    }
  });
if (!/catchtap="onMenuRestart"/.test(wxml) && !/onMenuRestart/.test(wxml)) {
  fail('对局菜单缺少「重新开始」入口');
}
const buildJs = read('preview/build.js');
if (!/\['reset-vote',\s*'utils\/reset-vote\.js'\]/.test(buildJs)) {
  fail('preview/build.js 未注册 reset-vote 模块（预览会报 module not found）');
}
ok('重开投票 · 弹层渲染 / catchtap 绑定 / 预览模块已注册');

// 7.9 娱乐模式：模式入口 / 事件处理器 / 技能走引擎分支 / buff 弹层渲染。
// 这类功能最容易漏的是「WXML 加了按钮但 JS 没处理器」和「技能只改数据不结束回合」，
// 这里把两条链路都锁住。
(function () {
  const userSrc = read('utils/user.js');
  const entSrc = read('utils/entertainment.js');
  const engineSrc = read('utils/game-engine.js');
  const wxml = read('pages/index/index.wxml');
  // 模式目录必须注册娱乐模式且可用
  if (!/key:\s*'entertainment'[^}]*available:\s*true/.test(userSrc)) {
    fail('utils/user.js 必须注册可用的 entertainment 模式');
  }
  // 引擎必须有 skill 分支，且调用 endTurn（技能消耗整回合）
  if (!/case\s*'skill'/.test(engineSrc) || !/Ent\.isEntertainment\(state\)/.test(engineSrc)) {
    fail('game-engine 缺少娱乐模式 skill 分支');
  }
  // 娱乐数据层必须拦截「满 10 枚仍窃取」，否则 endTurn 会带 11 枚破坏守恒
  if (!/tokenTotal\(me\)\s*>=\s*10/.test(entSrc)) {
    fail('entertainment.js 缺少「满 10 枚禁止窃取」的守恒保护');
  }
  // WXML 弹层与事件处理器齐全
  ['onPickBuff', 'onOpenSkillPanel', 'onSelectSkill', 'onPickSkillTarget', 'onDismissSkillResult'].forEach(function (fn) {
    if (wxml.indexOf(fn) < 0) fail('娱乐模式 WXML 缺少事件: ' + fn);
    if (pageJs.indexOf(fn + '(') < 0) fail('页面缺少娱乐模式处理器: ' + fn);
  });
  if (wxml.indexOf('buffPick.open') < 0 || wxml.indexOf('skill.open') < 0) {
    fail('娱乐模式弹层未渲染');
  }
  ok('娱乐模式 · 模式注册 / 引擎分支 / 守恒保护 / 事件与弹层齐全');
})();

// 7.10 大厅常驻模式入口：模式选择必须在首页主界面直接可见、可点，
//      而不是只藏在「对局设置」弹层里。与弹层共用 onSelectMode / home.modes。
(function () {
  const wxml = read('pages/index/index.wxml');
  const wxss = read('pages/index/index.wxss');
  // 大厅主界面（screen === 'home'，非弹层）需有 guild-modes 常驻卡片
  const homeBlock = wxml.slice(
    wxml.indexOf("screen === 'home'"),
    wxml.indexOf("screen === 'room'")
  );
  if (homeBlock.indexOf('guild-modes') < 0) {
    fail('大厅主界面缺少常驻模式选择卡片 guild-modes');
  }
  if (homeBlock.indexOf('onSelectMode') < 0 || homeBlock.indexOf('home.modes') < 0) {
    fail('大厅常驻模式卡片必须绑定 onSelectMode 并渲染 home.modes');
  }
  if (!/\.guild-modes\b/.test(wxss)) {
    fail('index.wxss 缺少 .guild-modes 样式');
  }
  ok('大厅常驻模式入口 · 首屏可见 / 绑定 onSelectMode / 样式齐全');
})();

// 7.11 REMOTE_ART 开关：默认必须关闭（内联），且只在 HTTPS 基址下才允许生成外链。
//      开关做错的后果是「H5 正常、真机全白」，所以把默认值与协议校验都锁住。
(function () {
  const artSrc = read('preview/art.js');
  // 默认基址必须为空：保证不设环境变量时行为与历史完全一致（全内联）
  if (!/const REMOTE_ART_BASE = '';/.test(artSrc)) {
    fail('art.js 的 REMOTE_ART_BASE 默认值必须为空字符串（默认走内联）');
  }
  // 非 HTTPS 基址必须拒绝，避免 http 外链在真机被拦
  if (!/\^https:\\\/\\\//.test(artSrc) && artSrc.indexOf('^https:\\/\\/') < 0) {
    fail('art.js 缺少 REMOTE_ART 的 HTTPS 协议校验');
  }
  // 当前产物应当是内联的：一旦误提交远程产物，主包与真机都会出问题
  const artWxss = read('pages/index/art.wxss');
  if (/url\("https:\/\//.test(artWxss)) {
    fail('art.wxss 含网络图片外链：REMOTE_ART 未正式启用前不应提交远程产物');
  }
  if (artWxss.indexOf('data:image/webp;base64,') < 0) {
    fail('art.wxss 缺少内联 webp：默认模式应保持内联');
  }
  ok('美术资源 · REMOTE_ART 默认关闭 / HTTPS 校验 / 产物为内联');
})();

// 7.12 音效引擎：必须零音频文件、必须有生命周期释放、必须有降级。
//      用代码合成就意味着绝不能偷偷塞 mp3 进包 —— 一旦有人改成音频文件，
//      138KB 的余量会直接触顶，这条守卫负责拦住。
(function () {
  const soundSrc = read('utils/sound.js');
  const pageSrc = read('pages/index/index.js');

  // 合成方案的前提：用 WebAudio，不是 InnerAudioContext + 音频文件
  if (soundSrc.indexOf('createWebAudioContext') < 0) {
    fail('sound.js 必须用 wx.createWebAudioContext 合成音效（零包体）');
  }
  // 不能引入音频文件路径
  if (/\.(mp3|m4a|wav|aac|ogg)['"]/i.test(soundSrc)) {
    fail('sound.js 不应引用音频文件（会吃掉包体余量）');
  }
  // 静音开关必须持久化
  if (soundSrc.indexOf('setStorageSync') < 0) {
    fail('sound.js 必须持久化静音偏好');
  }
  // 包络：没有 exponentialRampToValueAtTime 会有爆音
  if (soundSrc.indexOf('exponentialRampToValueAtTime') < 0) {
    fail('sound.js 缺少包络（会导致爆音）');
  }
  // 页面必须接入初始化与释放，否则音频上下文泄漏
  if (pageSrc.indexOf('Sound.init()') < 0) {
    fail('index.js 必须在 onLoad 调 Sound.init()');
  }
  const unloadIdx = pageSrc.indexOf('onUnload()');
  if (unloadIdx < 0 || pageSrc.indexOf('Sound.destroy()', unloadIdx) < 0) {
    fail('index.js 必须在 onUnload 调 Sound.destroy()（官方要求显式释放）');
  }
  const hideIdx = pageSrc.indexOf('onHide()');
  if (hideIdx < 0 || pageSrc.indexOf('Sound.destroy()', hideIdx) < 0) {
    fail('index.js 必须在 onHide 释放音频（后台不该继续占用）');
  }
  // 预览构建必须注册 sound 模块，否则 H5 预览 require 失败
  const buildSrc = read('preview/build.js');
  if (buildSrc.indexOf("['sound', 'utils/sound.js']") < 0) {
    fail('preview/build.js 未注册 sound 模块');
  }

  // 音效名必须存在：ACTION_SOUND / TAP_SOUND 里引用的名字一旦写错，
  // Sound.play 会静默跳过 —— 玩家听到的是「某些操作没声音」，很难定位。
  // 这条守卫把引用完整性钉死（第七十轮就是因为删 tap 定义导致 discard/pass 失声）。
  const defined = (soundSrc.match(/^\s{2}([a-zA-Z]+):\s*\{\s*steps:/gm) || [])
    .map(function (line) { return line.trim().replace(/:.*$/, ''); });
  if (defined.length < 15) fail('sound.js 音效定义少于 15 个，实际 ' + defined.length);
  const definedSet = {};
  defined.forEach(function (k) { definedSet[k] = true; });

  function checkRefs(tableName) {
    const m = new RegExp('const ' + tableName + ' = \\{([\\s\\S]*?)\\n\\};').exec(pageSrc);
    if (!m) { fail('index.js 缺少 ' + tableName + ' 映射表'); return 0; }
    const names = (m[1].match(/:\s*'([a-zA-Z]+)'/g) || [])
      .map(function (s) { return s.replace(/:\s*'/, '').replace(/'$/, ''); });
    names.forEach(function (n) {
      if (!definedSet[n]) fail(tableName + ' 引用了未定义的音效: ' + n);
    });
    return names.length;
  }
  const actionCount = checkRefs('ACTION_SOUND');
  const tapCount = checkRefs('TAP_SOUND');
  if (tapCount < 60) fail('TAP_SOUND 覆盖过少（' + tapCount + ' 个），应覆盖主要交互入口');

  // BGM 音量必须「单层控制」，且实际振幅落在合理区间。
  //
  // 早期守卫只检查 level ≤ 0.08，结果漏掉了一个真实 bug：level=0.045 与
  // 每音 gain=0.028 相乘后实际只有 0.00126（-58dB），真机上完全听不见，
  // 而 level 本身看起来「很合规」。所以这里必须校验乘积，而不是单看一层。
  const levelMatch = /level:\s*([0-9.]+)/.exec(soundSrc);
  if (!levelMatch) { fail('sound.js 缺少 BGM.level'); }
  const bgmLevel = Number(levelMatch[1]);
  if (bgmLevel > 1) fail('BGM.level 不应超过 1.0（它是 bgmGain 系数，不是绝对音量）');

  const gainsMatch = /gains:\s*\{\s*bass:\s*([0-9.]+),\s*arp:\s*([0-9.]+),\s*sparkle:\s*([0-9.]+)/.exec(soundSrc);
  if (!gainsMatch) { fail('sound.js 缺少 BGM.gains（bass/arp/sparkle 三个绝对增益）'); }
  const ampArp = bgmLevel * Number(gainsMatch[2]);
  const ampBass = bgmLevel * Number(gainsMatch[1]);
  // 下限：<0.01（-40dB）在手机上基本听不见
  if (ampArp < 0.01) {
    fail('BGM 实际振幅 ' + ampArp.toFixed(4) + ' 过低（<0.01 真机听不到，检查是否被双层衰减）');
  }
  // 上限：琶音不超过音效主音量（0.14），否则会盖住操作反馈
  if (ampBass > 0.14) {
    fail('BGM 低音振幅 ' + ampBass.toFixed(3) + ' 过高（不应超过音效主音量 0.14）');
  }
  // 和弦必须有多个，单和弦循环听起来像卡带
  const progMatch = /progression:\s*\[([\s\S]*?)\n  \]/.exec(soundSrc);
  if (!progMatch || (progMatch[1].match(/bass:/g) || []).length < 4) {
    fail('BGM 和弦进行至少 4 个，否则循环周期太短');
  }
  // 音效与音乐开关必须分开持久化
  if (soundSrc.indexOf('sfx_muted') < 0 || soundSrc.indexOf('bgm_muted') < 0) {
    fail('音效与音乐开关必须分开持久化（sfx_muted / bgm_muted）');
  }
  // BGM 必须真的被页面调用，否则开关点了没声音
  if (pageSrc.indexOf('Sound.startBgm') < 0) {
    fail('index.js 未调用 Sound.startBgm（BGM 不会响）');
  }

  ok('音效引擎 · WebAudio 合成 / 无音频文件 / 双开关 / 音效名引用完整（' +
    actionCount + ' 动作 + ' + tapCount + ' 交互）/ BGM 实际振幅 ' + ampArp.toFixed(3) + ' 合规（单层控制）');
})();

// 7.13 席位超时回收：心跳必须密于判定窗口，否则正常玩家会被误踢。
//      这是最容易在调参时搞反的一对数字，锁死两者关系。
(function () {
  const roomSrc = read('utils/room.js');
  const userSrc = read('utils/user.js');
  const pageSrc = read('pages/index/index.js');

  const staleMatch = /HEARTBEAT_STALE_MS = (\d+) \* 1000/.exec(roomSrc);
  if (!staleMatch) fail('room.js 缺少 HEARTBEAT_STALE_MS 定义');
  const staleMs = Number(staleMatch[1]) * 1000;

  const hbMatch = /HEARTBEAT_MS = (\d+) \* 1000/.exec(userSrc);
  if (!hbMatch) fail('user.js 缺少 HEARTBEAT_MS 定义');
  const hbMs = Number(hbMatch[1]) * 1000;

  // 核心不变量：心跳间隔必须明显小于回收窗口。
  // 若心跳 45s / 窗口 30s，正常玩家必然在两次心跳之间被误判掉线。
  if (hbMs >= staleMs) {
    fail('心跳间隔 ' + (hbMs / 1000) + 's 必须小于回收窗口 ' + (staleMs / 1000) + 's（否则会误踢正常玩家）');
  }
  if (staleMs / hbMs < 2) {
    fail('回收窗口应至少容纳 2 个心跳周期才能容忍偶发丢包（当前 ' + (staleMs / hbMs).toFixed(1) + ' 倍）');
  }

  // 三个环节必须都在：判定 → 回收顺延 → 页面接线
  if (roomSrc.indexOf('function isSeatStale') < 0) fail('room.js 缺少 isSeatStale');
  if (roomSrc.indexOf('function reapStaleSeats') < 0) fail('room.js 缺少 reapStaleSeats');
  if (roomSrc.indexOf('function stampSeatActivity') < 0) fail('room.js 缺少 stampSeatActivity');
  if (pageSrc.indexOf('reapSeatsIfNeeded(') < 0) fail('index.js 未接线房主席位回收');
  if (pageSrc.indexOf('releaseMySeat()') < 0) fail('index.js 未实现主动离房清席位');

  // 主动离房必须真的清席位，而不是只做本机状态清理
  const leaveIdx = pageSrc.indexOf('onLeaveRoom()');
  if (leaveIdx < 0 || pageSrc.indexOf('this.releaseMySeat()', leaveIdx) < 0) {
    fail('onLeaveRoom 必须在离房时调用 releaseMySeat（否则席位会一直占着）');
  }
  // 席位回收只能房主执行，否则多端并发写房间行会互相冲突
  if (!/mySeat === 0[^\n]*reapSeatsIfNeeded|reapSeatsIfNeeded[\s\S]{0,400}mySeat === 0/.test(pageSrc)) {
    // 反向检查：调用点附近必须有房主判断
    const callIdx = pageSrc.indexOf('that.reapSeatsIfNeeded(');
    if (callIdx < 0) fail('index.js 未调用 reapSeatsIfNeeded');
    const around = pageSrc.slice(Math.max(0, callIdx - 400), callIdx);
    if (around.indexOf('mySeat === 0') < 0) {
      fail('reapSeatsIfNeeded 必须在房主端调用（避免多端并发写冲突）');
    }
  }

  ok('席位回收 · 心跳 ' + (hbMs / 1000) + 's < 窗口 ' + (staleMs / 1000) + 's（' +
    (staleMs / hbMs).toFixed(1) + ' 个周期）/ 房主顺延 / 主动离房即刻清席位');
})();

// 7.14 荣誉头像框：必须按 uid 匹配（改昵称不能失效），且不能污染其他渲染。
(function () {
  const honorSrc = read('utils/honor.js');
  const pageSrc = read('pages/index/index.js');
  const wxml = read('pages/index/index.wxml');
  const wxss = read('pages/index/index.wxss');

  // 核心：必须有 uid 名册。只有昵称表就等于「改个名就没了」，与需求相悖。
  if (honorSrc.indexOf('HONORS_BY_UID') < 0) {
    fail('honor.js 必须有按 uid 匹配的 HONORS_BY_UID（否则改昵称会失效）');
  }
  // resolveFrame 必须优先查 uid 表，且顺序在昵称之前
  const resolveBody = /function resolveFrame\([^)]*\)\s*\{([\s\S]*?)\n\}/.exec(honorSrc);
  if (!resolveBody) fail('honor.js 缺少 resolveFrame');
  const uidIdx = resolveBody[1].indexOf('HONORS_BY_UID');
  const nickIdx = resolveBody[1].indexOf('HONORS_BY_NICKNAME');
  if (uidIdx < 0) fail('resolveFrame 未查 uid 名册');
  if (nickIdx >= 0 && nickIdx < uidIdx) {
    fail('resolveFrame 必须先查 uid 再查昵称（顺序反了会让昵称覆盖 uid）');
  }
  // 必须防御原型链键（查 'constructor' 不该命中）
  if (honorSrc.indexOf('hasOwnProperty') < 0) {
    fail('honor.js 必须用 hasOwnProperty 查找，防止原型链键被误判');
  }
  // 页面必须真的调用，否则配了也不显示
  if (pageSrc.indexOf('Honor.resolveFrame') < 0) {
    fail('index.js 未调用 Honor.resolveFrame（头像框不会显示）');
  }
  // 正式名册不能为空，且键必须是 wx: 开头的 uid（昵称键放进来等于白配）
  const HonorMod = require('../utils/honor.js');
  const uidKeys = Object.keys(HonorMod.HONORS_BY_UID);
  if (!uidKeys.length) fail('HONORS_BY_UID 为空，头像框不会显示在任何玩家身上');
  uidKeys.forEach(function (k) {
    if (!/^wx:/.test(k)) fail('HONORS_BY_UID 的键必须是 wx: uid，当前: ' + k);
  });
  // 渲染点覆盖 6 类位置（牌桌席位 / 我方 / 大厅 / 房间 / 结算排名 / 天梯榜）。
  // 注意：天梯榜一条就有 3 个 wx:if 分支（冠军 / 有头像 / 预设），所以
  // WXML 里的 frameClass 出现次数是 8 而不是 6，这里按 ≥6 兜底。
  const wxmlHits = (wxml.match(/frameClass/g) || []).length;
  if (wxmlHits < 6) {
    fail('头像框只在 ' + wxmlHits + ' 处渲染，应覆盖牌桌席位/我方/大厅/房间/结算排名/天梯榜');
  }
  // 天梯榜行由 leaderboard.js 的 rowsVM 装配，绕过它就不会有 frameClass
  const lbSrc = read('utils/leaderboard.js');
  if (lbSrc.indexOf("require('./honor.js')") < 0) {
    fail('leaderboard.js 未引入 honor.js（天梯榜头像框不会显示）');
  }
  if (lbSrc.indexOf('row.frameClass') < 0) {
    fail('leaderboard.js 未给榜单行注入 frameClass');
  }
  // 样式类必须存在，否则框画不出来
  ['avatar-frame-gold', 'avatar-frame-jade', 'avatar-frame-violet', 'avatar-frame-clown'].forEach(function (c) {
    if (wxss.indexOf('.' + c) < 0) fail('index.wxss 缺少 .' + c + ' 样式');
  });
  // 语义色板守卫：不能出现属性选择器（WXSS 不支持，已在 7.x 全局检查里覆盖）
  if (/avatar-frame\[/.test(wxss)) fail('头像框样式不得使用属性选择器');

  ok('荣誉头像框 · uid 优先匹配（改昵称生效）/ 昵称兜底 / ' + wxmlHits + ' 处渲染 / 四色板齐全');
})();

// 8. 本地引用检查（require 路径）
const reqRe = /require\(['"]([^'"]+)['"]\)/g;
// 7.15 创建房间弹层：横屏高度必须受控，否则底部按钮被 overflow:hidden 裁掉。
//      背景：舞台固定 1080x560，弹层是它的绝对定位子层。曾因模式卡无样式
//      （退化成 4 行纯文本）导致弹层实测 756px，底部按钮完全看不见。
(function () {
  const picker = read('pages/index/theme-picker.wxss');
  const pageWxml = read('pages/index/index.wxml');

  // 必须给创建弹层设高度上限，且是可收缩的 flex 列
  if (!/\.guild-dialog\.is-create\s*\{[^}]*max-height/.test(picker)) {
    fail('创建房间弹层缺少 max-height（内容会撑破 560px 舞台，底部按钮被裁）');
  }
  if (!/overflow-y:\s*auto/.test(picker)) {
    fail('创建房间弹层主体必须可滚动，否则内容超出时静默丢失');
  }
  // flex 子项必须允许收缩，否则 max-height 形同虚设
  if (!/min-height:\s*0/.test(picker)) {
    fail('滚动主体必须写 min-height:0，否则 flex 子项不收缩、max-height 失效');
  }

  // 模式卡必须有真实样式：无样式会退化成块级文本行，4 个模式各占满一行
  ['mode-choices', 'mode-choice', 'mode-choice-name', 'mode-choice-desc'].forEach(function (c) {
    if (picker.indexOf('.' + c) < 0) {
      fail('theme-picker.wxss 缺少 .' + c + ' 样式（模式卡会退化成一整行纯文本）');
    }
  });
  // 模式与主题都必须固定两列网格：用 flex-wrap 时宽容器会挤成 3 列，
  // 第 4 张单独换行，白占一整行高度
  const gridCount = (picker.match(/grid-template-columns:\s*1fr\s+1fr/g) || []).length;
  if (gridCount < 2) {
    fail('对局模式与房间主题都必须固定 2 列网格（当前只找到 ' + gridCount + ' 处）');
  }
  // WXML 侧：描述必须与 tag 并排，分成两行会把卡片撑高约 20px
  if (pageWxml.indexOf('mode-choice-sub') < 0) {
    fail('模式卡的 tag 与描述应并排一行（mode-choice-sub），分两行会撑高弹层');
  }

  ok('创建房间弹层 · 高度上限 / 可滚动 / 2 列网格 / 模式卡样式齐全');
})();

// 7.16 联机建房默认值：30 秒计时 + 观战开启。
//      两项都是产品决策，且容易被「顺手改回安全默认」的重构推翻，必须显式锁死。
(function () {
  const roomSrc = read('utils/room.js');
  const pageJs = read('pages/index/index.js');
  const fails = [];
  function bad(m) { fails.push(m); }

  // 常量必须存在且为 30，且必须被导出（页面要复用它，避免两处硬编码漂移）
  const m = /const DEFAULT_TURN_LIMIT = (\d+);/.exec(roomSrc);
  if (!m) bad('room.js 缺少 DEFAULT_TURN_LIMIT 常量');
  else if (Number(m[1]) !== 30) bad('默认回合计时应为 30 秒，当前 ' + m[1]);
  if (roomSrc.indexOf('DEFAULT_TURN_LIMIT: DEFAULT_TURN_LIMIT') < 0) {
    bad('room.js 必须导出 DEFAULT_TURN_LIMIT（页面与房间层要共用同一来源）');
  }
  // 房间层：缺省走 30，且必须用 === undefined 判断，否则显式传 0（不限时）会被吃掉
  if (roomSrc.indexOf('cfg.turnLimit === undefined') < 0) {
    bad('createRoom 必须用 cfg.turnLimit === undefined 判断缺省，否则显式「不限时(0)」会被默认值覆盖');
  }
  // 观战缺省开启，同样必须用 === undefined 判断，保证显式 false 能生效
  if (roomSrc.indexOf('cfg.allowSpectate === undefined') < 0) {
    bad('createRoom 的 allowSpectate 缺省应为 true，且用 === undefined 判断');
  }
  // 页面层：默认值必须引用常量，不能自己写死 30
  if (pageJs.indexOf('R.DEFAULT_TURN_LIMIT') < 0) {
    bad('页面默认计时必须引用 R.DEFAULT_TURN_LIMIT，不能硬编码');
  }
  if (pageJs.indexOf('c.allowSpectate === undefined') < 0) {
    bad('页面 ui 的 allowSpectate 缺省应为 true，且用 === undefined 判断');
  }
  // 门禁：默认开启后建房弹层必须有可见的开关，否则房主不知道自己在开观战
  const pageWxml = read('pages/index/index.wxml');
  if (pageWxml.indexOf('onToggleAllowSpectate') < 0) {
    bad('默认开启观战后，建房弹层必须保留可见的观战开关');
  }

  if (fails.length) { fails.forEach(fail); return; }
  ok('联机建房默认值 · 计时 30s / 观战开启 / 显式值不被覆盖 / 开关可见');
})();

// 7.17 未开放玩法：收进「更多玩法」二级弹层，条目零事件。
//      v4 移除了大厅里那一排占位格，把中部空间还给玩法卡片；
//      「更多玩法」仍是真入口（现位于底栏第 7 格），打开的是
//      如实列出 available:false 模式的弹层 —— 不是假功能。
//      区分两种格子：
//        .guild-nav-item.nav-more  「更多玩法」= 真实入口，必须绑定
//        .guild-more-item          未开放玩法 = 纯展示，禁止绑定
(function () {
  const pageWxml = read('pages/index/index.wxml');
  const pageJs = read('pages/index/index.js');
  const userJs = read('utils/user.js');
  const fails = [];
  function bad(m) { fails.push(m); }

  // 数据源必须来自 available:false，而不是硬编码在模板里
  if (pageJs.indexOf('upcomingModes') < 0) {
    bad('页面未提供 upcomingModes（未开放玩法应从 MODES 的 available:false 派生）');
  }
  if (!/modes\.filter\(function \(m\) \{ return !m\.available; \}\)/.test(pageJs)) {
    bad('upcomingModes 必须从 available:false 筛选，不能写死清单');
  }
  if (userJs.indexOf('available: false') < 0) {
    bad('utils/user.js 里应保留 available:false 的未开放模式定义');
  }

  // 从 WXML 里按 class token 切出某个容器块（做 view 配对）。
  // 不能要求 class 属性恰好等于 cls：格子可能带额外语义 class
  // （如 up-draft 用于挂点阵字标），那样会误报「缺少未开放玩法格」。
  function grab(cls) {
    const classRe = /class="([^"]*)"/g;
    let at = -1, hit;
    while ((hit = classRe.exec(pageWxml)) !== null) {
      if (hit[1].split(/\s+/).indexOf(cls) >= 0) { at = hit.index; break; }
    }
    if (at < 0) return '';
    const open = pageWxml.lastIndexOf('<view', at);
    let depth = 0, k = open;
    while (k < pageWxml.length) {
      if (pageWxml.startsWith('<view', k)) { depth++; k += 5; continue; }
      if (pageWxml.startsWith('</view>', k)) {
        depth--; k += 7;
        if (depth === 0) return pageWxml.slice(open, k);
        continue;
      }
      k++;
    }
    return '';
  }

  // 大厅核心空间不得再有占位排
  if (/class="guild-upcoming/.test(pageWxml)) {
    bad('大厅仍有 guild-upcoming 占位排 —— 未开放玩法应收进「更多玩法」弹层');
  }
  // 弹层必须存在、由 home.moreOpen 驱动、可关闭
  if (!/wx:if="\{\{home\.moreOpen\}\}"\s+class="guild-more-overlay"/.test(pageWxml)) {
    bad('缺少由 home.moreOpen 驱动的「更多玩法」弹层');
  }
  if (!/moreOpen:\s*!!ui\.moreOpen/.test(pageJs)) {
    bad('lobbyVM 未把 moreOpen 暴露给模板');
  }
  if (pageJs.indexOf('onCloseMoreModes()') < 0) {
    bad('缺少 onCloseMoreModes（弹层必须能关闭）');
  }

  // 「更多玩法」是真入口，必须可点
  const moreTag = /<view class="guild-nav-item nav-more"[^>]*>/.exec(pageWxml);
  if (!moreTag) {
    bad('缺少「更多玩法」入口');
  } else if (moreTag[0].indexOf('bindtap="onOpenMoreModes"') < 0) {
    bad('「更多玩法」应绑定 onOpenMoreModes（它是真实入口，不接事件就成了死按钮）');
  }

  // 未开放玩法条目：禁止任何事件绑定
  const item = grab('guild-more-item');
  if (!item) {
    bad('缺少更多玩法弹层的未开放条目');
  } else {
    const taps = item.match(/(bind|catch)(tap|longpress|touchstart|touchend)\s*=/g);
    if (taps) {
      bad('未开放玩法条目出现事件绑定 ' + taps.join(',') + ' —— 那属于假功能');
    }
    if (item.indexOf('敬请期待') < 0) {
      bad('未开放玩法条目必须标注「敬请期待」');
    }
  }

  if (fails.length) { fails.forEach(fail); return; }
  ok('未开放玩法 · 收纳进弹层 / 更多玩法可点 / 条目零事件 / 标注敬请期待');
})();

// 7.18 底栏 7 格：合并两个零事件展示格为「更多玩法」真入口，
//      并锁死图标语义、选中像素底板与小屏热区下限。
(function () {
  const wxml = read('pages/index/index.wxml');
  const tpl = read('preview/lobby-pixel.template.wxss');
  const fails = [];
  function bad(m) { fails.push(m); }

  const navAt = wxml.indexOf('<view class="guild-nav">');
  if (navAt < 0) { fail('WXML 缺少 guild-nav 底栏'); return; }
  const endAt = wxml.indexOf('<!-- 人数、回合计时', navAt);
  const section = wxml.slice(navAt, endAt < 0 ? wxml.length : endAt);
  const tags = section.match(/<view class="guild-nav-item[^"]*"[^>]*>/g) || [];
  if (tags.length !== 7) {
    bad('底栏应为 7 格（移除两个零事件展示格、合并为「更多玩法」），实际 ' + tags.length + ' 格');
  }
  const locked = tags.filter(function (t) { return t.indexOf('nav-locked') >= 0; });
  if (locked.length) bad('底栏不应再有零事件展示格，实际 ' + locked.length + ' 个');
  tags.forEach(function (t) {
    if (t.indexOf('nav-home') >= 0) return;   // 当前页不需要事件
    if (!/(bind|catch)tap\s*=/.test(t)) bad('底栏格缺少真实事件绑定：' + t.slice(0, 70));
  });

  // 图标语义修正：战绩=卷轴 / 规则=书籍 / 设置=齿轮
  [['nav-records', 'nav_records.png'], ['nav-rules', 'nav_rules.png'],
   ['nav-settings', 'nav_settings.png']].forEach(function (p) {
    const re = new RegExp('\\.' + p[0] + '\\s+\\.guild-icon\\s*\\{[^}]*' + p[1]);
    if (!re.test(tpl)) bad('底栏图标语义错误：' + p[0] + ' 应指向 ' + p[1]);
  });
  // 小屏横向滚动而不是压缩文字与触控热区
  const navItem = /\.guild-nav-item\s*\{([^}]*)\}/.exec(tpl);
  if (!navItem || !/min-width:\s*118px/.test(navItem[1])) {
    bad('底栏格必须 min-width:118px（小屏横向滚动，不压缩文字与热区）');
  }
  // 选中态必须是完整暖金像素底板，不是 CSS 渐变矩形
  const current = /\.guild-nav-item\.is-current\s*\{([^}]*)\}/.exec(tpl);
  if (!current || !/nav_selected_140x50\.png/.test(current[1])) {
    bad('主页选中态必须用完整暖金像素底板素材');
  }

  if (fails.length) { fails.forEach(fail); return; }
  ok('底栏 7 格 · 语义图标 / 全部真入口 / 118px 热区 / 像素选中底板');
})();

// 7.19 大厅素材必须内联成 base64。
//      小程序 WXSS 的 url() 不接受包内本地图片路径（官方文档 QA：本地资源
//      图片无法通过 WXSS 获取，只能用网络图 / base64 / image 组件）。
//      H5 预览的浏览器能解析 ../../assets/...，所以这种错误在预览里完全
//      看不出来，小程序端却是整屏图片静默丢失。此守卫同时锁死三件事：
//      运行时 WXSS 无本地路径、generated 产物确实生成、@import 指向它。
(function () {
  const fails = [];
  function bad(m) { fails.push(m); }

  const wxssFiles = fs.readdirSync(path.join(ROOT, 'pages/index'))
    .filter(function (f) { return /\.wxss$/.test(f); })
    .map(function (f) { return 'pages/index/' + f; })
    .concat(['app.wxss']);
  // 内容限 ASCII 且不含空白：既能匹配真实路径，也不会把中文注释里的
  // 「url() 不接受…」这类说明文字误判成图片引用。
  const urlRe = /url\(\s*(["']?)([^\s"')]+)\1\s*\)/g;
  // 但注释里出现的 ASCII 文件名仍会被误判（实测：generated 头部保留了
  // 说明 9-slice 为何失败的注释，里面写了 url(panel_parchment.png)）。
  // 正确做法是先剥掉注释再扫描，而不是放宽正则放过真引用。
  function stripCssComments(s) {
    return s.replace(/\/\*[\s\S]*?\*\//g, '');
  }
  wxssFiles.forEach(function (rel) {
    const src = stripCssComments(read(rel));
    let m;
    while ((m = urlRe.exec(src)) !== null) {
      const u = m[2];
      if (/^(data:|https?:\/\/|#)/.test(u)) continue;
      bad(rel + ' 的 url() 引用了包内本地图片：' + u.slice(0, 80)
        + ' —— 小程序 WXSS 只接受 base64 / 网络图 / image 组件');
    }
  });

  const gen = 'pages/index/lobby-pixel.generated.wxss';
  if (!fs.existsSync(path.join(ROOT, gen))) {
    bad('缺少 ' + gen + '，请先跑 preview/build-lobby-inline.py');
  } else {
    const body = read(gen);
    const inlineCount = (body.match(/data:image\/(png|webp);base64,/g) || []).length;
    if (inlineCount < 30) {
      bad(gen + ' 只有 ' + inlineCount + ' 处内联图片（应 >= 30），产物可能被清空');
    }
    // 内联的 WebP 必须是 VP8L 无损编码：任务书禁止为省几十 KB 引入
    // 有损压缩在硬边/透明边缘留下的振铃与杂色。VP8 / VP8X 一律拒绝。
    const webpRe = /data:image\/webp;base64,([A-Za-z0-9+/=]+)/g;
    let wm;
    while ((wm = webpRe.exec(body)) !== null) {
      const buf = Buffer.from(wm[1], 'base64');
      if (buf.length < 20 || buf.slice(0, 4).toString() !== 'RIFF'
          || buf.slice(8, 12).toString() !== 'WEBP') continue;
      if (buf.slice(12, 16).toString() !== 'VP8L') {
        bad(gen + ' 含非无损 WebP（chunk=' + buf.slice(12, 16).toString()
          + '）—— 只允许 VP8L 无损');
        break;
      }
    }
    // 模板与产物同步：改了模板却忘了重跑生成脚本，小程序端会拿到旧样式
    const tplPath = path.join(ROOT, 'preview/lobby-pixel.template.wxss');
    if (!fs.existsSync(tplPath)) {
      bad('缺少模板 preview/lobby-pixel.template.wxss');
    } else {
      const sha = crypto.createHash('sha256')
        .update(fs.readFileSync(tplPath)).digest('hex');
      if (body.indexOf('模板 SHA256：' + sha) < 0) {
        bad('模板已改动但 generated 未重建 —— 请跑 preview/build-lobby-inline.py');
      }
    }
  }
  const indexWxss = read('pages/index/index.wxss');
  if (!/@import\s+"lobby-pixel\.generated\.wxss"/.test(indexWxss)) {
    bad('index.wxss 必须 @import 内联版 lobby-pixel.generated.wxss');
  }
  if (/@import\s+"lobby-pixel\.wxss"/.test(indexWxss)) {
    bad('index.wxss 仍 @import 模板版 lobby-pixel.wxss（小程序端图片会全空）');
  }
  // v3：内联脚本必须读保持母版分辨率的 lobby2/，不能再读降分辨率的硬化目录
  const inlineScript = read('preview/build-lobby-inline.py');
  const srcLine = /SRC\s*=\s*os\.path\.normpath\([^)]*\)/.exec(inlineScript);
  if (!srcLine || /lobby2-pixel/.test(srcLine[0]) || !/'lobby2'/.test(srcLine[0])) {
    bad('build-lobby-inline.py 的 SRC 必须指向 lobby2（母版分辨率成品），'
      + '不能是 lobby2-pixel 降分辨率硬化目录');
  }
  // H5 预览外链清单：保证 H5 与小程序看到的是同一批字节
  const manifestPath = path.join(ROOT, 'preview/h5-assets/manifest.json');
  if (!fs.existsSync(manifestPath)) {
    bad('缺少 preview/h5-assets/manifest.json，H5 预览会回退到 2MB+ 的内联 base64');
  } else {
    const tplSrc = read('preview/lobby-pixel.template.wxss');
    const keys = (tplSrc.match(/\.\.\/\.\.\/assets\/lobby2\/[^"')]+\.png/g) || []);
    const uniq = Array.from(new Set(keys));
    const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
    const missing = uniq.filter(function (k) { return !manifest[k]; });
    if (missing.length) {
      bad('H5 外链清单缺 ' + missing.length + ' 项，例如 ' + missing[0]);
    }
  }

  if (fails.length) { fails.forEach(fail); return; }
  ok('大厅素材内联 · 无损 PNG/WebP / 链路指向母版目录 / H5 外链清单完整');
})();

// 7.20 大厅视觉品质约束（v3）：禁止降分辨率硬化 / 位图文字 / 非等比拉伸 /
//      过小字号。对应任务书第二、三节与素材包 README「文本与数值由程序渲染」。
//      v2 曾把大图降到 1/2 逻辑分辨率再放大回 2px 网格、把 21 处文字
//      烘焙成点阵 PNG、把商人/LOGO/插画宽高比改写 —— 这些做法一律锁死。
(function () {
  const fails = [];
  function bad(m) { fails.push(m); }

  const tpl = read('preview/lobby-pixel.template.wxss');
  const mastersPath = path.join(ROOT, 'preview/prepare-lobby-masters.py');
  const masters = fs.existsSync(mastersPath) ? read('preview/prepare-lobby-masters.py') : '';

  // 1) 文字必须程序渲染：不得引用字标位图，不得大面积 font-size:0 隐藏文字。
  //    允许 3 处图标占位：LOGO 艺术字、头像首字（用图片头像）、勾选符号。
  if (/assets\/lobby2\/text\//.test(tpl)) {
    bad('模板引用了 text/ 字标位图 —— 文字必须程序渲染，禁止烘焙成图片');
  }
  const hidden = (tpl.match(/font-size:\s*0(?:px)?\s*;/g) || []).length;
  if (hidden > 3) {
    bad('模板有 ' + hidden + ' 处 font-size:0，超过允许的 3 处图标占位 —— 静态文字被位图化');
  }

  // 2) 分级字体：最小 12px。v2 的 9/10/11px 在舞台 transform 缩放后只剩 6~8px。
  const sizes = [];
  const fsRe = /font-size:\s*(\d+)px/g;
  let fm;
  while ((fm = fsRe.exec(tpl)) !== null) sizes.push(Number(fm[1]));
  const tiny = sizes.filter(function (n) { return n > 0 && n < 12; });
  if (tiny.length) {
    bad('模板出现小于 12px 的字号：' + tiny.join(',') + 'px —— 文字必须是最清晰的部分');
  }

  // 3) 禁止非等比拉伸：背景 cover、玩法插画 contain（母版 159x128 / 154x127）。
  const scenery = /\.guild-scenery\s*\{([^}]*)\}/.exec(tpl);
  if (!scenery || !/background-size:\s*cover/.test(scenery[1])) {
    bad('.guild-scenery 必须用 background-size:cover 等比铺放，不能 100% 100% 强拉');
  }
  const sceneRule = /\.guild-mode-scene\.is-standard,\s*\.home-screen \.guild-mode-scene\.is-entertainment\s*\{([^}]*)\}/.exec(tpl);
  if (!sceneRule || !/background-size:\s*contain/.test(sceneRule[1])) {
    bad('玩法插画必须用 background-size:contain 等比显示，禁止 100% 100% 改写宽高比');
  }

  // 4) 角色/LOGO 成品尺寸 == CSS 显示尺寸（运行时零插值、宽高比不变）。
  if (!masters) {
    bad('缺少 preview/prepare-lobby-masters.py（母版 -> 显示尺寸 1:1 成品）');
  } else {
    [
      ['商人立绘', /'kit\/merchant_full\.png',\s*\(\d+,\s*\d+\),\s*\((\d+),\s*(\d+)\)\)/,
        /\.guild-hero-person\s*\{([^}]*)\}/],
      ['LOGO', /'kit\/logo_full\.png',\s*\(\d+,\s*\d+\),\s*\((\d+),\s*(\d+)\)\)/,
        /\.guild-brand-title\s*\{([^}]*)\}/],
    ].forEach(function (item) {
      const target = item[1].exec(masters);
      const rule = item[2].exec(tpl);
      if (!target) { bad('prepare-lobby-masters.py 找不到 ' + item[0] + ' 的显示尺寸'); return; }
      if (!rule) { bad('模板找不到 ' + item[0] + ' 的规则块'); return; }
      const want = 'width:\\s*' + target[1] + 'px;\\s*height:\\s*' + target[2] + 'px';
      if (!new RegExp(want).test(rule[1])) {
        bad(item[0] + ' 的 CSS 尺寸与母版脚本 ' + target[1] + 'x' + target[2]
          + ' 不一致 —— 运行时会被插值缩放');
      }
    });
  }

  // 5) 主体必须是 24/41/35 比例网格，不能退回绝对像素坐标逐个贴图。
  if (!/\.guild-body\s*\{[^}]*display:\s*flex/.test(tpl)
      || !/flex:\s*24\s+1\s+0/.test(tpl) || !/flex:\s*41\s+1\s+0/.test(tpl)
      || !/flex:\s*35\s+1\s+0/.test(tpl)) {
    bad('.guild-body 必须是 24/41/35 弹性比例网格（任务书第七节）');
  }

  // 6) 运行时精简产物必须保留可读源，避免为了压包丢掉可维护性。
  if (!fs.existsSync(path.join(ROOT, 'preview/wxss-src/index.wxss'))) {
    bad('缺少 preview/wxss-src/index.wxss（手写样式的可读源）');
  }

  if (fails.length) { fails.forEach(fail); return; }
  ok('视觉品质 · 程序渲染文字 / 分级字号 / 等比素材 / 24-41-35 网格');
})();

// 7.21 第三轮视觉精修与渲染质量治理（v6）。
//      与 v4 那版的关键差别：不再锁「固定 1080×560 舞台里的像素值」，
//      改为锁「组件已经简化 + 大厅已经真正响应式」这两件本轮的核心不变式。
//      上一轮 7.21 把「颜色数 >=12 / 金带绳纹 >=12 次」当质量指标，
//      方向是错的 —— v6 任务书明确要求删掉重复花纹，装饰密度不是质量。
(function () {
  const fails = [];
  function bad(m) { fails.push(m); }
  const tpl = read('preview/lobby-pixel.template.wxss');
  const wxml = read('preview/wxss-src/index.wxml');
  const kitPath = path.join(ROOT, 'preview/prepare-lobby-v4-kit.py');
  const kit = fs.existsSync(kitPath) ? read('preview/prepare-lobby-v4-kit.py') : '';

  // ---- P0-1/P0-2 组件简化：单层外框，不许残留重复花纹 ----
  if (!/card_solid_186x300\.png/.test(tpl) || !/card_solid_selected_186x300\.png/.test(tpl)) {
    bad('模式卡必须使用封闭羊皮纸卡框（card_solid_*）');
  }
  if (/nameplate_166x52\.png/.test(tpl)) {
    bad('不得再用悬浮小铭牌当文字底板');
  }
  // 外框上不得画连续绳纹：素材脚本里 guilloche 只允许出现在
  // 明确标注「已停用」的注释中，不允许在 draw_frame 里被调用。
  const frameBody = /def draw_frame\([\s\S]*?\n    return im/.exec(kit);
  if (!frameBody) {
    bad('素材脚本缺少 draw_frame 实现');
  } else {
    if (/guilloche_h\(|guilloche_v\(/.test(frameBody[0])) {
      bad('draw_frame 里仍在画连续绳纹 —— v6 要求单层干净外框，这是「装饰重复」的根因');
    }
    if (/fleur\(d, cx, cy/.test(frameBody[0]) === false) {
      bad('draw_frame 必须保留四角克制雕花');
    }
  }
  // 卡片插画区不得再预画深色底板（那层红色就是「插画外部多余底板边缘」）
  if (/d\.rectangle\(\[rim, rim, w - rim - 1, ab\], fill=VELVET_D\)/.test(kit)) {
    bad('卡框素材仍在插画区预画深色底板 —— 插画应直接填充，不再套红色容器');
  }
  // 按钮不得有金色滚边 / 铆钉 / 顶部绳纹
  const btnBody = /def draw_button\([\s\S]*?\n    return im/.exec(kit);
  if (!btnBody) {
    bad('素材脚本缺少 draw_button 实现');
  } else {
    if (/guilloche_h\(/.test(btnBody[0])) {
      bad('按钮仍在画顶部连续花纹 —— v6 要求按钮质感来自光影而非密集装饰');
    }
    if (/rx \+ 1, ry \+ 1/.test(btnBody[0])) {
      bad('按钮仍在画四角铆钉（次级按钮上会挤成异常重复小点）');
    }
  }
  // 插画不得再补金色花纹与描边
  const artBody = /def extend_art\([\s\S]*?\n    save\(out, rel\)/.exec(kit);
  if (artBody && /guilloche_h\(|outline=GOLD_D/.test(artBody[0])) {
    bad('竖版插画仍在上下补金色花纹/描边 —— 任务书要求删除插画上下重复花纹');
  }
  // 素材脚本里的变量名是 transitions（打印时标为 frameNoise），
  // 断言「外框金属带不得有高频花纹」必须用 <= 8。
  if (!/assert transitions <= 8/.test(kit)) {
    bad('素材脚本必须像素级验收「外框无高频花纹」（transitions <= 8）');
  }
  if (!/center\[3\] == 255 and bottom\[3\] == 255/.test(kit)) {
    bad('素材脚本必须逐像素验收卡框中心/底部 alpha=255（防透明空洞回归）');
  }
  // 插画比例落到任务书 68~75%
  const artPct = /--art-ratio:\s*(\d+)%/.exec(tpl);
  if (!artPct || +artPct[1] < 68 || +artPct[1] > 75) {
    bad('插画区比例必须落在 68%~75%（当前 ' + (artPct ? artPct[1] + '%' : '缺失') + '）');
  }

  // ---- P0-3 响应式：大厅必须脱离固定 1080×560 舞台 ----
  // 这是本轮最重要的架构不变式：一旦有人把 home 层塞回 .stage，
  // 844×390 就会重新被 scale(0.696) 整体缩小 —— 留边 + 字号偏小同时复发。
  const homeIdx = wxml.indexOf('screen-layer home-screen');
  const stageOpen = wxml.indexOf('class="stage"');
  if (homeIdx < 0 || stageOpen < 0) {
    bad('WXML 结构异常：找不到 home 层或 stage 层');
  } else {
    // home 必须在 stage 之前出现（即与 stage 平级，位于 .viewport 下）
    if (homeIdx > stageOpen) {
      bad('大厅层被放回了固定 1080×560 舞台内 —— 小屏会被整体 scale 缩小，必须与 .stage 平级');
    }
    // 且 home 块内不得出现 stage 变量
    const homeBlock = wxml.slice(homeIdx, stageOpen > homeIdx ? stageOpen : homeIdx + 20000);
    if (/stageScale|stageRotate/.test(homeBlock)) {
      bad('大厅层仍依赖 stageScale/stageRotate —— 说明它仍在被舞台整体缩放');
    }
  }
  // .home-screen 有多段规则：设计令牌块 + 铺满视口的覆盖块。
  // 后者必须用 .home-screen.screen-layer 双类名（0,2,0），
  // 否则会被基础 index.wxss 的 .screen-layer{width:1080px} 压过。
  const fullRule = /\.home-screen\.screen-layer\s*\{([\s\S]*?)\n\}/.exec(tpl);
  if (!fullRule) {
    bad('缺少 .home-screen.screen-layer 覆盖规则（必须用双类名提高优先级，'
      + '否则基础 .screen-layer 的 1080×560 会压过它）');
  } else {
    const body = fullRule[1];
    // 必须用「最后生效的那条」判断：只要块内还残留固定 1080px/560px，
    // 就可能把它重新钉回固定舞台（故意破坏验证曾漏检过这一点）。
    // 正则要排除 min-width / max-width，否则会抓到 "min-width: 0"。
    const lastW = (body.match(/(?:^|[\s;{])width:\s*([^;]+);/g) || []).pop() || '';
    const lastH = (body.match(/(?:^|[\s;{])height:\s*([^;]+);/g) || []).pop() || '';
    if (/1080px|560px/.test(body)) {
      bad('大厅层不得再出现固定 1080px/560px —— 它必须铺满真实视口');
    }
    if (!/100%/.test(lastW) || !/100%/.test(lastH)) {
      bad('.home-screen 最终生效的 width/height 必须是 100%（实际 '
        + lastW.trim() + ' / ' + lastH.trim() + '）');
    }
  }
  if (!/background-size:\s*cover/.test(tpl)) {
    bad('场景背景必须 cover 等比铺满（允许裁切，不许拉伸）');
  }
  // 尺寸与字号必须随视口分档，而不是钉死一套值。
  // v6 实测：用 clamp(.., vh, ..) 会因 H5 预览 #frame 的 100vh 基准与
  // 真实渲染面不一致，把整列算高约 76px、把导航顶出屏幕，所以改用
  // @media(min-height) 分档的 px 阶梯 —— 同样是「跟随视口」，且不再出错。
  ['--btn-main-h', '--btn-sub-h', '--nav-h', '--header-h', '--fs-mode', '--fs-nav'].forEach(function (k) {
    const re = new RegExp(k.replace(/-/g, '\\-') + ':\\s*([^;]+);');
    if (!re.test(tpl)) bad('缺少设计令牌 ' + k);
  });
  const heightSteps = (tpl.match(/@media \(min-height:\s*\d+px\)/g) || []).length;
  if (heightSteps < 2) {
    bad('必须有 >=2 档 @media (min-height) 视口高度分档（当前 ' + heightSteps + ' 档），'
      + '否则小屏与大屏只能共用一套尺寸');
  }
  // 反向约束：不许再用 vh 驱动高度令牌（会把导航顶出屏幕）
  if (/--(?:btn-main-h|btn-sub-h|nav-h|header-h):\s*clamp\([^)]*vh/.test(tpl)) {
    bad('高度令牌不得用 vh 计算 —— 实测会让整列超出视口 76px、导航被顶出屏幕');
  }
  // 小屏必须收窄商人栏，把空间让给交互区
  if (!/max-width:\s*900px/.test(tpl)) {
    bad('必须有小屏断点收窄商人栏（任务书 P0-3：装饰层不得挤压交互区）');
  }
  // 导航不得再靠 118px 写死宽度硬撑。模板里前后有两段 .guild-nav-item
  // 规则（旧的写死版 + v6 的 flex 覆盖版），检查「最后生效的那一段」。
  {
    const re = /\.home-screen \.guild-nav-item\s*\{([^}]*)\}/g;
    let last = null, m;
    while ((m = re.exec(tpl)) !== null) last = m[1];
    if (!last) {
      bad('缺少 .guild-nav-item 规则');
    } else if (/min-width:\s*118px/.test(last) || !/flex:\s*1 1 0/.test(last)) {
      bad('导航项生效规则必须 flex:1 1 0 均分，不能写死 118px 依赖横滚');
    }
  }

  // ---- P1 字体层级：靠字号/字重区分，不靠描边 ----
  if (!/font-weight:\s*700/.test(tpl)) bad('缺少 700 字重层级');
  // 禁止多重 text-shadow 撑可读性。注意不能按逗号计数——
  // rgba(90,18,13,.9) 里的逗号会被误判成多层阴影。
  // 正确做法：把括号内的逗号先抹掉，再数顶层逗号。
  {
    const shadows = tpl.match(/text-shadow:[^;}]+/g) || [];
    const multi = shadows.filter(function (s) {
      const flat = s.replace(/rgba?\([^)]*\)/g, 'C').replace(/hsla?\([^)]*\)/g, 'C');
      return (flat.match(/,/g) || []).length > 0;
    });
    if (multi.length) {
      bad('存在 ' + multi.length + ' 处多重 text-shadow：' + multi[0].slice(0, 60));
    }
  }
  // 最小字号不得低于 12px
  const sizes = (tpl.match(/font-size:\s*(\d+)px/g) || [])
    .map(function (s) { return +s.replace(/[^0-9]/g, ''); });
  const tiny = sizes.filter(function (n) { return n < 12; });
  if (tiny.length) bad('存在 ' + tiny.length + ' 处小于 12px 的字号：' + tiny.join(','));

  // ---- 组件必须仍然存在且四态齐全 ----
  ['btn_red_pressed_328x62.png', 'btn_blue_pressed_160x44.png',
   'btn_green_pressed_160x44.png', 'count_v4_selected_82x40.png',
   'nav_selected_140x50.png'].forEach(function (f) {
    if (tpl.indexOf(f) < 0) bad('缺少按钮/选择器状态素材引用：' + f);
  });
  const arrow = /\.guild-quick-arrow\s*\{([^}]*)\}/.exec(tpl);
  if (arrow && /position:\s*absolute/.test(arrow[1])) {
    bad('主按钮图标不得绝对定位贴左，应与文字整体居中');
  }

  if (fails.length) { fails.forEach(fail); return; }
  ok('v6 治理 · 单层组件 / 无重复花纹 / 大厅真响应式 / 字号视口驱动 / 四态齐全');
})();

let qm;
while ((qm = reqRe.exec(pageJs)) !== null) {
  const target = path.join(ROOT, 'pages/index', qm[1]);
  if (!fs.existsSync(target)) fail('页面 require 路径不存在: ' + qm[1]);
}
ok('页面 require 路径有效');

if (!process.exitCode) console.log('ALL STATIC CHECKS PASSED');
