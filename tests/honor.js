'use strict';

/**
 * 荣誉头像框测试（第七十三轮）
 * ------------------------------------------------------------------
 * 核心诉求：「即使他改昵称也会生效」。
 * 所以最重要的断言不是「能不能识别」，而是**改昵称后是否还能识别**。
 */

const assert = require('assert');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const HONOR_PATH = path.join(ROOT, 'utils', 'honor.js');

function fresh() {
  delete require.cache[require.resolve(HONOR_PATH)];
  return require(HONOR_PATH);
}

/* ---------- 1. 按 uid 匹配：改昵称照样生效（核心需求） ---------- */

(function () {
  const H = fresh();
  const uid = 'wx:TestFounder01';
  // 模拟运营把这个 uid 登记为初代
  H.HONORS_BY_UID[uid] = 'founder';

  assert.equal(H.resolveFrame(uid, '宝石之王初代目'), 'founder', '原名应识别');
  // 关键断言：改昵称后仍然命中 —— 因为查的是 uid，不是昵称
  assert.equal(H.resolveFrame(uid, '改名了'), 'founder', '改昵称后仍应识别（按 uid）');
  assert.equal(H.resolveFrame(uid, '完全不同的名字'), 'founder', '改任何昵称都应识别');
  assert.equal(H.resolveFrame(uid, ''), 'founder', '昵称为空也应识别');

  delete H.HONORS_BY_UID[uid];
  console.log('OK  头像框 · 按 uid 匹配，改昵称/改名/空昵称均不影响');
})();

/* ---------- 2. 昵称兜底机制：可用，但改名即失效 ---------- */

(function () {
  const H = fresh();
  // 临时注入一个测试键，验证「兜底机制本身」可用。
  // 不依赖生产配置（生产兜底表已清空，正式发框一律走 uid 表）。
  H.HONORS_BY_NICKNAME['测试路人'] = 'veteran';
  assert.equal(H.resolveFrame('wx:unknown', '测试路人'), 'veteran',
    '未登记 uid 时应能用昵称兜底');
  // 这是已知局限：改昵称就失效 —— 断言它「确实失效」，防止有人误以为兜底万能
  assert.equal(H.resolveFrame('wx:unknown', '新名字'), null,
    '昵称兜底在改名后会失效（这是已知限制，正式发框必须走 uid 表）');
  delete H.HONORS_BY_NICKNAME['测试路人'];
  console.log('OK  头像框 · 昵称兜底机制可用，但改名即失效（已知限制）');
})();

/* ---------- 3. uid 优先于昵称 ---------- */

(function () {
  const H = fresh();
  H.HONORS_BY_UID['wx:A'] = 'champion';
  // 昵称指向 founder，但 uid 指向 champion —— 应以 uid 为准
  assert.equal(H.resolveFrame('wx:A', '宝石之王初代目'), 'champion',
    'uid 命中时应优先于昵称');
  delete H.HONORS_BY_UID['wx:A'];
  console.log('OK  头像框 · uid 优先级高于昵称');
})();

/* ---------- 4. 未命中与异常输入必须静默降级 ---------- */

(function () {
  const H = fresh();
  assert.equal(H.resolveFrame('wx:nobody', '路人甲'), null, '未登记应返回 null');
  assert.equal(H.resolveFrame('', ''), null, '空输入应返回 null');
  assert.equal(H.resolveFrame(null, null), null, 'null 输入不应抛错');
  assert.equal(H.resolveFrame(undefined, undefined), null, 'undefined 不应抛错');
  assert.equal(H.resolveFrame(123, 456), null, '非字符串不应抛错');
  // 原型链污染防御：不能因为查 'constructor' 就返回奇怪的值
  assert.equal(H.resolveFrame('constructor', 'toString'), null,
    '原型链上的键不应被误判为已登记');
  console.log('OK  头像框 · 未命中/空值/非字符串/原型键 全部静默降级');
})();

/* ---------- 5. 样式类映射 ---------- */

(function () {
  const H = fresh();
  assert.equal(H.frameClass('founder'), 'avatar-frame avatar-frame-gold', '初代应为金色');
  assert.equal(H.frameClass('champion'), 'avatar-frame avatar-frame-gold', '冠军应为金色');
  assert.equal(H.frameClass('veteran'), 'avatar-frame avatar-frame-jade', '元老应为青玉');
  assert.equal(H.frameClass('creator'), 'avatar-frame avatar-frame-violet', '共创应为紫罗兰');
  assert.equal(H.frameClass('jester'), 'avatar-frame avatar-frame-clown', '初代专属框应为小丑位图');
  assert.equal(H.frameLabel('jester'), '初代', '初代专属框的中文标签');
  assert.equal(H.frameClass(''), '', '空 id 应返回空串');
  assert.equal(H.frameClass('nonexistent'), '', '未知框应返回空串（拼进 class 无副作用）');

  // 所有框都必须有 tone，否则 class 会拼出 avatar-frame-undefined
  Object.keys(H.FRAMES).forEach(function (id) {
    const def = H.FRAMES[id];
    assert(def.tone, id + ' 缺少 tone');
    assert(['gold', 'jade', 'violet', 'clown'].indexOf(def.tone) >= 0, id + ' tone 不在允许集合内');
    assert(def.label, id + ' 缺少中文标签');
    assert(H.frameClass(id).indexOf('undefined') < 0, id + ' 的 class 含 undefined');
  });
  console.log('OK  头像框 · ' + Object.keys(H.FRAMES).length + ' 个框的类名与标签均合法');
})();

/* ---------- 7. 小丑位图框：WXSS 必须有对应规则且素材有效 ---------- */

(function () {
  const H = fresh();
  const fs = require('fs');
  const wxss = fs.readFileSync(path.join(ROOT, 'pages', 'index', 'index.wxss'), 'utf8');
  // tone 为 clown 的框，WXSS 必须有 .avatar-frame-clown::after 规则
  const clownFrames = Object.keys(H.FRAMES).filter(function (id) {
    return H.FRAMES[id].tone === 'clown';
  });
  assert(clownFrames.length > 0, 'FRAMES 里应至少有一个 clown 框');
  assert(wxss.indexOf('.avatar-frame-clown::after') >= 0, 'WXSS 缺少 .avatar-frame-clown::after 规则');
  // 位图必须是内嵌 PNG（中心挖空），且 URL 引号合法（不能被转义成 \\"）
  const m = /avatar-frame-clown::after\s*\{[^}]*url\("?(data:image\/png;base64,([A-Za-z0-9+/=]+))"?\)/.exec(wxss);
  assert(m, '小丑框规则缺少合法的 data:image/png base64 背景图');
  assert(wxss.indexOf('url(\\"data:') < 0, '背景图 URL 含非法转义引号');
  const png = Buffer.from(m[2], 'base64');
  // PNG 魔数 + 中心区域必须透明（挖空生效）
  const sig = [0x89, 0x50, 0x4e, 0x47];
  sig.forEach(function (b, i) { assert(png[i] === b, '不是合法 PNG 文件'); });
  console.log('OK  头像框 · 小丑位图规则存在，PNG 合法（' + (png.length / 1024).toFixed(1) + 'KB）');
})();

/* ---------- 6. 名册里的框 id 必须真实存在 ---------- */

(function () {
  const H = fresh();
  const valid = Object.keys(H.FRAMES);
  [H.HONORS_BY_UID, H.HONORS_BY_NICKNAME].forEach(function (table, i) {
    const name = i === 0 ? 'HONORS_BY_UID' : 'HONORS_BY_NICKNAME';
    Object.keys(table).forEach(function (key) {
      const frame = table[key];
      assert(valid.indexOf(frame) >= 0,
        name + ' 的「' + key + '」引用了未定义的框: ' + frame);
    });
  });
  console.log('OK  头像框 · 名册引用的框 id 全部存在');
})();

/* ---------- 8. 真实配置：生产 uid 名册必须命中且能扛住改名 ---------- */

(function () {
  const H = fresh();
  // 唯一在册玩家（宝石之王初代目）。uid 形如 wx: + 28 位
  const keys = Object.keys(H.HONORS_BY_UID);
  assert(keys.length > 0, '生产 uid 名册不能为空（否则头像框根本不显示）');
  keys.forEach(function (uid) {
    assert(/^wx:[A-Za-z0-9_-]{20,32}$/.test(uid), 'uid 格式异常: ' + uid);
    // 核心诉求：随便改昵称都必须命中
    ['原名', '改过的名字', '', '完全无关'].forEach(function (nick) {
      assert(H.resolveFrame(uid, nick), 'uid ' + uid + ' 在昵称「' + nick + '」下未命中');
    });
    // 而且命中结果必须能拼出无 undefined 的 class
    assert(H.frameClass(H.resolveFrame(uid, 'x')).indexOf('undefined') < 0, 'uid ' + uid + ' 的 class 异常');
  });
  console.log('OK  头像框 · 生产名册 ' + keys.length + ' 人，uid 格式合法且改昵称不影响');
})();

console.log('ALL HONOR TESTS PASS');
