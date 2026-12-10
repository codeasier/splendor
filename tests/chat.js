'use strict';
/** 局内快捷聊天的纯数据层回归：白名单 / 视图模型 / 队列 / 云端降级 */
const path = require('path');
const C = require(path.join(__dirname, '..', 'utils', 'chat.js'));

function assert(cond, msg) { if (!cond) throw new Error('FAIL: ' + msg); }
function eq(a, b, msg) { assert(a === b, msg + ' expect=' + JSON.stringify(b) + ' got=' + JSON.stringify(a)); }

const NOW = 1700000000000;

/* ---------- 1. 发送白名单：唯一防线，伪造 id 必须拿不到任何内容 ---------- */
assert(C.QUICK_TEXTS.length >= 8, '至少提供 8 条快捷语');
assert(C.QUICK_EMOJIS.length >= 9, '至少提供 9 个互动表情（含西红柿）');
assert(C.findPreset('emoji', 'e9') && C.findPreset('emoji', 'e9').label === '扔西红柿',
  '应提供定向投掷的西红柿表情');
eq(C.aimFor('tomato'), 'throw', '西红柿属于投掷类');
eq(C.aimFor('egg'), 'throw', '鸡蛋属于投掷类');
eq(C.aimFor('tea'), 'gift', '递茶属于递送类');
assert(C.QUICK_EMOJIS.every(function (e) { return e.aim === 'throw' || e.aim === 'gift'; }),
  '每个表情都必须带动画类型，不能出现对着空气发的表情');
assert(C.findPreset('text', 't1') && C.findPreset('text', 't1').text.indexOf('快点') >= 0, '斗地主经典催牌短语应存在');
assert(C.findPreset('emoji', 'e3') && C.findPreset('emoji', 'e3').icon === '💣', '炸弹表情应存在');
eq(C.findPreset('text', 'e3'), null, '跨类型 id 不得命中');
eq(C.findPreset('emoji', 't1'), null, '跨类型 id 不得命中（反向）');
eq(C.findPreset('text', '__proto__'), null, '原型链 key 不得命中');
eq(C.findPreset('text', '自由输入：违规内容'), null, '任意用户字符串不得命中');
eq(C.findPreset('bogus', 't1'), null, '非法 kind 不得命中');
console.log('OK  预设白名单 · 8 短语 / 8 表情 / 越界 id 全部拒绝');

/* ---------- 2. 消息对象：预设内容不携带任何自由文本 ---------- */
const tmsg = C.makeMessage('ABC234', 1, 'u-1', '在线甲', 'text', C.findPreset('text', 't2'), NOW);
eq(tmsg.kind, 'text', 'kind');
eq(tmsg.text, '你的牌打得也太好了', 'text 应来自预设');
eq(tmsg.icon, '', '文字消息不带表情');
eq(tmsg.roomCode, 'ABC234', 'roomCode');
eq(tmsg.seat, 1, 'seat');
assert(/^\d{4}-\d{2}-\d{2}T/.test(tmsg.iso), 'created_at 应为 ISO 字符串');
const emsg = C.makeMessage('ABC234', 0, 'u-0', '我', 'emoji', C.findPreset('emoji', 'e1'), NOW);
eq(emsg.text, '', '表情消息不带自由文本');
eq(emsg.label, '递茶', '表情名称来自预设');
eq(emsg.icon, '🍵', '表情图标来自预设');
eq(emsg.targetSeat, -1, '未指定目标时记 -1');
const aimed = C.makeMessage('ABC234', 0, 'u-0', '我', 'emoji',
  C.findPreset('emoji', 'e9'), NOW, 2);
eq(aimed.targetSeat, 2, '表情应记录目标席位');
eq(aimed.tone, 'tomato', 'tone 随预设带入，供云端还原动画');
eq(aimed.aim, 'throw', '西红柿按 tone 判定为投掷类');
eq(tmsg.targetSeat, -1, '快捷语不需要目标');
console.log('OK  消息结构 · 文字/表情均无自由文本 · 定向 targetSeat / tone / aim');

/* ---------- 3. 队列裁剪：只按条数上限 ---------- */
// 聊天已改为纯本地，不再有「60s 拉取窗口」的概念 —— 那个窗口原本是给云端
// 拉取用的，本地队列跟着用会误伤（一局超过 60s 后早先消息被静默丢掉）。
const many = [];
for (let i = 0; i < 40; i++) many.push(C.makeMessage('r', 0, '', 'x', 'text', C.findPreset('text', 't1'), NOW - 1000 + i));
const trimmed = C.trim(many, NOW);
eq(trimmed.length, C.MAX_LOCAL, '超出上限应截断到 MAX_LOCAL');
// 旧消息不再因为「时间太老」被丢：只要条数没超上限就得留着
const oldButFew = C.trim([
  C.makeMessage('r', 0, '', 'x', 'text', C.findPreset('text', 't1'), NOW - 3600000),
  C.makeMessage('r', 0, '', 'x', 'text', C.findPreset('text', 't1'), NOW)
], NOW);
eq(oldButFew.length, 2, '不再按时间窗口丢消息（本地队列无此概念）');
// 脏数据（null / undefined）仍要滤掉
eq(C.trim([null, undefined, many[0]], NOW).length, 1, '空值应被滤掉');
console.log('OK  队列裁剪 · 只按 24 条上限（不再有 60s 窗口）');

/* ---------- 4. 云端通道已移除 ---------- */
// 反向守卫：这些能力是被有意删掉的，不允许悄悄回归。
// 背景见 utils/chat.js 文件头 —— 每条消息 upsert 一次而气泡只活 2.8s、
// 且无清理机制，存储与隐私代价远大于收益。
eq(typeof C.send, 'undefined', '不应再有云端发送能力');
eq(typeof C.list, 'undefined', '不应再有云端拉取能力');
eq(typeof C.merge, 'undefined', '远端合并逻辑一并移除');
eq(C.CHAT_TABLE, undefined, '不应再引用 splendor_chat 表');
eq(C.WINDOW_MS, undefined, '拉取窗口常量一并移除');
console.log('OK  云端通道已移除 · send / list / merge / CHAT_TABLE / WINDOW_MS 均不存在');

/* ---------- 5. 气泡视图模型 ---------- */
const msgs = [
  C.makeMessage('r', 0, '', '我', 'text', C.findPreset('text', 't1'), NOW - 500),
  C.makeMessage('r', 0, '', '我', 'text', C.findPreset('text', 't2'), NOW - 100),
  C.makeMessage('r', 1, '', '在线甲', 'emoji', C.findPreset('emoji', 'e3'), NOW - 50),
  C.makeMessage('r', 2, '', '在线乙', 'text', C.findPreset('text', 't3'), NOW - 40),
  C.makeMessage('r', 4, '', '太旧的', 'text', C.findPreset('text', 't5'), NOW - C.BUBBLE_TTL_MS - 1)
];
const vm = C.chatVM(msgs, 0, NOW, false, 'text');
eq(vm.bubbles.length, 3, '气泡最多 3 条');
eq(vm.bubbles.filter(function (x) { return x.seat === 0; }).length, 1, '同一席位只显示最新一条');
eq(vm.bubbles.filter(function (x) { return x.seat === 0; })[0].text, '你的牌打得也太好了', '应取最新那条');
eq(vm.bubbles.filter(function (x) { return x.seat === 4; }).length, 0, '过期气泡不显示');
assert(vm.bubbles.filter(function (x) { return x.seat === 0; })[0].mine, '自己席位应标 mine');
assert(vm.bubbles.filter(function (x) { return x.seat === 1; })[0].isEmoji, '表情消息应标 isEmoji');
eq(vm.open, false, '面板默认关闭');
eq(vm.isText, true, 'text tab 互斥布尔');
eq(vm.isEmoji, false, 'text tab 下表情页关闭');
const vm2 = C.chatVM([], 0, NOW, true, 'emoji');
eq(vm2.isEmoji, true, 'emoji tab 互斥布尔');
eq(vm2.isText, false, 'emoji tab 下文字页关闭');
eq(vm2.flyList.length, 0, 'flyList 默认空');
const pickVM = C.chatVM([], 0, NOW, true, 'emoji', {});
eq(pickVM.isPick, true, '未暂存表情时停在第一步「选表情」');
eq(pickVM.isTarget, false, '未暂存表情不渲染目标列表');
const targetVM = C.chatVM([], 0, NOW, true, 'emoji', {
  pendingEmoji: C.findPreset('emoji', 'e9'),
  targets: [{ seat: 0 }, { seat: 1 }],
  projectiles: [{ id: 'p1' }]
});
eq(targetVM.isTarget, true, '暂存表情后进入第二步「选目标」');
eq(targetVM.isPick, false, '选目标时表情格必须消失');
eq(targetVM.pending.label, '扔西红柿', '暂存的是白名单 preset');
eq(targetVM.targets.length, 2, '目标列表透传');
eq(targetVM.projectiles.length, 1, '投射动画透传');
eq(C.chatVM([], 0, NOW, true, 'text', {
  pendingEmoji: C.findPreset('emoji', 'e9')
}).isPick, true, '切回快捷语 tab 不应残留选目标阶段');
console.log('OK  气泡视图模型 · TTL / 同席去重 / 3 条上限 / tab 互斥 / 两步定向');

/* 5.1 气泡号位必须跟随本局 1 号位锚点，不能仍按建房下标显示 */
const rotatedVM = C.chatVM(msgs, 0, NOW, false, 'text', { seatStart: 2, playerCount: 4 });
const rotatedSeat2 = rotatedVM.bubbles.filter(function (x) { return x.seat === 2; })[0];
assert(rotatedSeat2, '换锚点后仍应渲染索引 2 的气泡');
eq(rotatedSeat2.seatLabel, '1 号位', '抽中 1 号位的索引 2 在气泡里显示 1 号位');
eq(rotatedVM.bubbles.filter(function (x) { return x.seat === 0; })[0].seatLabel,
  '3 号位', '索引 0 沿座次顺延为 3 号位');
const seatNoAimed = C.makeMessage('r', 0, '', '我', 'emoji', C.findPreset('emoji', 'e3'), NOW - 10, 2);
eq(C.chatVM([seatNoAimed], 0, NOW, false, 'text', { seatStart: 2, playerCount: 4 })
  .bubbles[0].targetLabel, '→ 1 号位', '定向表情的目标也用本局号位');
eq(C.chatVM(msgs, 0, NOW, false, 'text')
  .bubbles.filter(function (x) { return x.seat === 2; })[0].seatLabel,
  '3 号位', '不传锚点的老调用保留数组下标口径');
console.log('OK  气泡号位 · 跟随本局 1 号位锚点 / 定向目标 / 老调用回退');

/* ---------- 6. 云端通道已移除（原「字段契约 / 静默降级」测试作废）---------- */
// 这一段原本验证 send 的字段落库（room_code / kind / created_at / target_seat）
// 与 list 的时间窗口拉取、以及无云/报错时的静默降级。通道删除后这些契约
// 一并消失，对应的 mock 与断言已整体移除，改为第 4 段的反向守卫
// （断言 send / list / merge / CHAT_TABLE / WINDOW_MS 均不存在）。
//
// 保留这条说明是为了让后来者知道「这里曾经有测试」，而不是以为漏写了 ——
// 如果将来恢复联机聊天，必须同时补回字段契约测试与到期清理机制。

console.log('ALL PASS');
