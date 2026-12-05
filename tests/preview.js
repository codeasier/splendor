'use strict';

/** 在 Node 里用最小 DOM 执行自包含预览页，验证编译产物可真实渲染与交互 */
const fs = require('fs');
const vm = require('vm');
const path = require('path');
const assert = require('assert');

const ROOT = path.resolve(__dirname, '..');
const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
const scripts = Array.from(html.matchAll(/<script>([\s\S]*?)<\/script>/g)).map((m) => m[1]);
assert(scripts.length === 2, '应有 2 个内联 script');

function makeHost() {
  return {
    innerHTML: '',
    addEventListener: function () {},
    attributes: [],
    getAttribute: function () { return null; }
  };
}

function run(width, height) {
  const host = makeHost();
  const sandbox = {
    console: console,
    setTimeout: setTimeout,
    clearTimeout: clearTimeout,
    document: {
      getElementById: function (id) { return id === 'host' ? host : null; },
      body: { innerHTML: '' }
    },
    innerWidth: width,
    innerHeight: height,
    confirm: function () { return true; },
    addEventListener: function () {}
  };
  sandbox.window = sandbox;
  const ctx = vm.createContext(sandbox);
  scripts.forEach((s, i) => {
    try { vm.runInContext(s, ctx, { filename: 'inline-' + i + '.js' }); }
    catch (e) { throw new Error('script[' + i + '] 运行失败: ' + e.stack); }
  });
  return { host: host, page: sandbox.__splendorPage, sandbox: sandbox };
}

// 1) 横屏桌面窗口
const a = run(1280, 720);
assert(a.page, 'Page 实例应已挂载');

// 1.1 入口界面（默认首屏）
const homeHtml = a.host.innerHTML;
console.log('入口界面 HTML 长度:', homeHtml.length);
assert(a.page.data.screen === 'home', '默认应停在入口界面');
// 大厅入口文案。旧断言里的「快速开始」是过时项 —— 界面早已改成「开始人机对局」，
// 「快速开始」只存在于注释与函数名里，之前靠副标题含「人机对战」侥幸通过。
// 现在按实际可见文案断言，并明确要求副标题这类重复说明不得回归。
['经典对局', '开始人机对局', '创建房间', '加入房间', '天梯榜', '对局战绩', '游戏规则', '对局设置'].forEach(function (label) {
  assert(homeHtml.indexOf(label) > 0, '商会大厅入口缺失：' + label);
});
['快速开始 · 人机对战 · 可选 2–4 人', '只想看牌？可免席位观战', '金币', '钻石'].forEach(function (noise) {
  assert(homeHtml.indexOf(noise) < 0, '大厅不应有冗余说明或假功能：' + noise);
});
['guild-scenery', 'guild-panel', 'guild-nav'].forEach(function (cls) {
  assert(homeHtml.indexOf('class="' + cls + '"') > 0, '场景式大厅结构缺失：' + cls);
});
['onOpenProfile', 'onOpenRecords', 'onShowRules', 'onQuickStart'].forEach(function (handler) {
  assert((homeHtml.match(new RegExp('data-tap="' + handler + '"', 'g')) || []).length === 1,
    '大厅入口应保留且不重复：' + handler);
});
// 「筹备中」不再是首屏禁词：大厅常驻模式卡片会灰显轮抽 / 双人协作，
// 与设置弹层口径一致（第五十九轮起）。仍禁止旧版 mode-bar 与配置表单噪声。
['mode-bar', 'lobby-stats', 'lobby-recent', '本机账号', 'count-chip', 'timer-chip', '<input', 'home-notice'].forEach(function (noise) {
  assert(homeHtml.indexOf(noise) < 0, '首屏不应常驻说明或配置表单：' + noise);
});
// 真机胶囊避让：货币栏删除后，大厅已无常驻元素会被右上角胶囊压住，
// 所以大厅不再消费 topRightTop —— 这里改为断言「大厅不消费」，
// 避免有人把已删的货币栏或新的右上角常驻元素加回来却忘了避让。
a.page.setData({ topRightTop: 110 });
assert(a.host.innerHTML.indexOf('top:110px;') < 0,
  '大厅右上角已无常驻元素，不应再消费 topRightTop 避让（货币栏已删）');
a.page.setData({ topRightTop: 10 });
assert(homeHtml.indexOf('undefined') < 0, '入口界面含 undefined');
assert(homeHtml.indexOf('{{') < 0, '入口界面存在未求值的模板表达式');
assert(homeHtml.indexOf('wx:') < 0, '入口界面残留 wx: 指令');

// 配置按需展开：取消不能误开局；保存人数后快速开始使用同一份选择。
function openHome(kind) {
  a.page.onOpenHomeDialog({ currentTarget: { dataset: { kind: kind } } });
}
openHome('invalid');
assert(a.page.data.home.dialog === '', '非法弹层类型应忽略');
openHome('solo');
assert(a.host.innerHTML.indexOf('人机对战设置') > 0, '人机设置弹层应打开');
assert((a.host.innerHTML.match(/class="count-chip /g) || []).length === 3, '人机设置提供 2/3/4 人');
a.page.onSelectSoloCount({ currentTarget: { dataset: { n: 4 } } });
assert(a.page.data.home.soloCount === 4, '人机人数选择应生效');
a.page.onSaveHomeSettings();
// 副标题「可选 2–4 人」已删：主标题「开始人机对局」已说清意图，
// 人数范围在点击后的弹层里自然可见，不需要在大厅常驻一行小字解释。
assert(a.host.innerHTML.indexOf('可选 2–4 人') < 0, '大厅不应常驻人数范围说明');
assert(a.host.innerHTML.indexOf('guild-dialog"') < 0 && !a.page.state, '保存设置不应误开局');

// 快速开始：先弹人数层，点人数才开局
a.page.onQuickStart();
assert(a.page.data.home.dialog === 'quick', '快速开始应打开人数弹层');
assert(a.host.innerHTML.indexOf('选择对局人数') > 0, '弹层标题应说明是选人数');
assert((a.host.innerHTML.match(/class="seat-pick /g) || []).length === 3, '人数弹层应给 2/3/4 三张大卡');
// 「1 名对手 / 2 名对手 / 3 名对手」副标已删：弹层标题已写「选择对局人数」，
// 卡片上的 2/3/4 就是人数，「2 人 = 1 名对手」是纯算术，不需要再写一行。
// 守卫改为：三个大数字必须可读，且不得把算术解释加回来。
['seat-pick-num">2<', 'seat-pick-num">3<', 'seat-pick-num">4<'].forEach(function (tok) {
  assert(a.host.innerHTML.indexOf(tok) > 0, '人数弹层应显示数字：' + tok);
});
assert(a.host.innerHTML.indexOf('名对手') < 0, '人数弹层不应把人数换算成对手数');
assert(a.page.state === null || !a.page.state, '仅打开弹层不应开局');
// 人数弹层里不该混入与人数无关的云能力提示
assert(a.host.innerHTML.indexOf('暂不可跨设备邀请') < 0, '人数弹层不应出现云能力提示');
a.page.onCloseHomeDialog();
assert(!a.page.state, '取消人数弹层不开局');
openHome('solo');
a.page.onSelectSoloCount({ currentTarget: { dataset: { n: 3 } } });
a.page.onCloseHomeDialog();
assert(a.page.data.home.soloCount === 4, '取消修改应恢复上次已保存的人数');
a.page.onSelectSoloCount({ currentTarget: { dataset: { n: 2 } } });
openHome('create');
assert(a.host.innerHTML.indexOf('回合计时') > 0, '建房时应展示回合计时');
assert(a.host.innerHTML.indexOf('60 秒') > 0 && a.host.innerHTML.indexOf('不限时') > 0, '建房应保留全部计时选项');
assert(a.host.innerHTML.indexOf('未连接云端，暂不可跨设备邀请') > 0, '预览环境应如实说明不可跨设备邀请');
const onlineHomeHtml = a.sandbox.renderStage(Object.assign({}, a.page.data, {
  home: Object.assign({}, a.page.data.home, { cloud: true, cloudHint: '' })
}));
assert(onlineHomeHtml.indexOf('暂不可跨设备邀请') < 0, '云端可用时不应误报离线');
assert(onlineHomeHtml.indexOf('未连接云端') < 0, '云端可用时不应误报离线');

// 实时在线人数：必须真的渲染出「N 人在线」，未就绪时是「—」而不是 0
{
  const pendingHtml = a.host.innerHTML;
  assert(pendingHtml.indexOf('guild-online') > 0, '大厅应渲染在线人数条');
  assert(pendingHtml.indexOf('guild-online is-pending') > 0, '未查到在线人数时应是 pending 态');
  assert(pendingHtml.indexOf('—') > 0, '未就绪时显示「—」，不能谎报 0');
  const readyHtml = a.sandbox.renderStage(Object.assign({}, a.page.data, {
    home: Object.assign({}, a.page.data.home, { onlineReady: true, online: 7, onlineText: '7' })
  }));
  assert(readyHtml.indexOf('guild-online is-ready') > 0, '拿到数据后应切到 ready 态');
  assert(readyHtml.indexOf('人在线') > 0, '应有「人在线」文案');
  assert(readyHtml.indexOf('>7<') > 0, '应渲染真实在线人数 7');
}
a.page.onSelectRoomCount({ currentTarget: { dataset: { n: 4 } } });
assert(a.page.data.home.roomCount === 4, '房间人数选择应生效');
a.page.onSelectRoomCount({ currentTarget: { dataset: { n: 3 } } });
a.page.onSelectTurnLimit({ currentTarget: { dataset: { value: 90 } } });
assert(a.page.data.home.turnLimit === 90, '建房计时选择应生效');
assert(a.page.ui.toast === '', '计时选中态不应产生重复提示');
a.page.onSelectTurnLimit({ currentTarget: { dataset: { value: 0 } } });
a.page.onCloseHomeDialog();
openHome('join');
assert(a.host.innerHTML.indexOf('data-input="onJoinCodeInput"') > 0, '加入弹层应提供房间号输入');
a.page.onJoinFromHome();
assert(a.host.innerHTML.indexOf('class="home-notice"') > 0, '无效房间号应在弹层显示必要错误提示');
assert(a.host.innerHTML.indexOf('房间号为 6 位字母数字') > 0, '房间号格式错误应可见');
a.page.onJoinCodeInput({ detail: { value: 'abc123' } });
assert(a.page.ui.joinCode === 'ABC123', '房间号输入应转为大写');
a.page.onJoinFromHome();
assert(a.host.innerHTML.indexOf('未连接云端') > 0, '离线加入房间应有明确错误反馈');
assert(a.host.innerHTML.indexOf('undefined') < 0, '大厅错误态不得含 undefined');
a.page.onCloseHomeDialog();
assert(a.page.data.home.notice === '' && a.page.data.home.dialog === '', '关闭弹层后不应遗留错误提示');
a.page.onJoinCodeInput({ detail: { value: '' } });
a.page.ui.homeNotice = '房间已结束';
a.page.refresh('');
assert(a.host.innerHTML.indexOf('class="guild-notice"') > 0, '邀请 / 重连结果仍应能在首页展示');
a.page.ui.homeNotice = '';
a.page.refresh('');

// 1.1.1 战绩弹层：空态
a.page.onOpenRecords();
let recHtml = a.host.innerHTML;
assert(a.page.data.showRecords === true, '战绩弹层应打开');
assert(recHtml.indexOf('records-dialog') > 0, '战绩弹层结构缺失');
// 空态文案已压成「暂无对局记录」：原来那句「开一局人机对战或房间牌局，
// 结算后就会自动记一条」是在解释系统行为，空态本身已经说明问题。
assert(recHtml.indexOf('暂无对局记录') > 0, '无战绩时应显示空态引导');
assert(recHtml.indexOf('结算后就会自动记一条') < 0, '空态不应解释系统行为');
assert(recHtml.indexOf('总对局') > 0 && recHtml.indexOf('胜率') > 0, '战绩总览格缺失');
a.page.onCloseRecords();

// 1.1.2 结算自动落一条战绩 → 战绩弹层与大厅数据同步
a.page.state = {
  gameOver: true, winner: 0, turnCount: 40,
  players: [
    { nickname: '珠宝商', name: '珠宝商', points: 15, cards: [{}], reserved: [], tokens: {} },
    { nickname: '机器人 1', name: '机器人 1', points: 9, cards: [{}, {}], reserved: [], tokens: {} }
  ]
};
a.page.mode = 'solo';
a.page.mySeat = 0;
a.page._resultRecorded = false;
a.page.refresh('');
a.page.state = null;
a.page.onOpenRecords();
const recFilled = a.host.innerHTML;
assert(recFilled.indexOf('人机 · 2 人') > 0, '战绩列表应显示对局模式与人数');
assert(recFilled.indexOf('第 1 名') > 0, '战绩列表应显示名次');
// 按钮文案从「清空本机战绩」压成「清空战绩」：「本机」是存储实现细节，
// 用户在战绩面板里点清空，清的就是眼前这些记录。
assert(recFilled.indexOf('清空战绩') > 0, '有战绩时应提供清空入口');
assert(recFilled.indexOf('清空本机战绩') < 0, '按钮不应暴露存储位置');
a.page.onCloseRecords();
assert(a.page.data.home.stats.total === 1, '返回大厅后战绩统计应更新');
assert(a.page.data.home.recent.length === 1, '大厅应显示最近一条战绩');

// 1.2 进入人机对战
a.page.onStartSolo();
const out = a.host.innerHTML;
console.log('横屏渲染 HTML 长度:', out.length);
assert(out.length > 12000, '渲染结果过短，模板可能未展开');
assert(out.indexOf('undefined') < 0, '渲染结果含 undefined');
assert(out.indexOf('NaN') < 0, '渲染结果含 NaN');
assert(out.indexOf('{{') < 0, '存在未求值的模板表达式');
assert(out.indexOf('wx:') < 0, '残留 wx: 指令');
assert(out.indexOf('data-tap="onTapPile"') > 0, '筹码堆点击事件缺失');
assert(out.indexOf('data-lv="1"') > 0, '牌库点击事件缺失');
assert((out.match(/class="card-slot(?:\s|")/g) || []).length === 12, '应有 12 个卡槽');
assert((out.match(/class="card[\s"]/g) || []).length >= 1, '应有发展卡');
assert((out.match(/class="card-photo photo-\d+/g) || []).length >= 12, '市场卡应绑定写实插画素材');
assert(out.indexOf('noble-photo noble-photo-') > 0, '贵族肖像与卡框应分层渲染');
assert(out.indexOf('gem-icon') > 0, '宝石切面图标应渲染');
assert(out.indexOf('coin-face coin-') > 0, '筹码顶面应渲染');
assert(out.indexOf('noble-photo-') > 0, '贵族肖像应渲染');
assert(out.indexOf('deck-stack deck-art-') > 0, '牌库牌背应渲染');
console.log('横屏：12 个卡槽 / 写实卡面 / 宝石 / 筹码 / 贵族 / 牌库 全部正常');
console.log('舞台 transform:', /class="stage" style="([^"]+)"/.exec(out)[1]);
assert(a.page.data.stageRotate === 0, '横屏窗口不应旋转舞台');
assert(/width:1080px;margin-left:-540px/.test(/class="stage" style="([^"]+)"/.exec(out)[1]), '进入对局必须恢复固定1080牌桌，不能沿用大厅扩宽');

// 1.3 成本气泡恒为印刷值 · 绿光/金光分流 · 预留卡上桌
const p3 = a.page;
const GEM_KEYS = ['white', 'blue', 'green', 'red', 'black'];
const lv1Card = p3.state.board[0][0];
const printedCost = {};
GEM_KEYS.forEach(function (g) { printedCost[g] = lv1Card.cost[g] || 0; });
p3.state.players[0].tokens = Object.assign({ gold: 0 }, printedCost);
p3.refresh('');
let optHtml = a.host.innerHTML;
assert(optHtml.indexOf('is-buyable') > 0, '筹码足够的卡应带绿光类名');
assert(optHtml.indexOf('reserved-rail') > 0, '桌面最左侧应有预留区');
assert(optHtml.indexOf('reserved-tag') > 0, '预留区应有竖排「预留」标签');
assert((optHtml.match(/vault-sq/g) || []).length >= 5, '工作台应有 5 个方形永久折扣除');
assert((optHtml.match(/vault-coin/g) || []).length >= 6, '工作台应有 5 色 + 黄金共 6 个圆形筹码格');
assert(optHtml.indexOf('永久折扣') > 0 && optHtml.indexOf('持有筹码') > 0, '两行要各自标注名称');
assert(optHtml.indexOf('我的筹码') > 0, '筹码总量要写明归属「我的筹码」');
assert(optHtml.indexOf('尚无永久红利') < 0, '红利行应固定 5 色，不再用文字占位');
// 号位标注 + 换手全屏提醒
assert(optHtml.indexOf('class="seat-no') > 0, '席位条应带号位徽章');
assert(optHtml.indexOf('portrait-seat') > 0, '本机工作台应标出自己的号位');
assert((optHtml.match(/号位/g) || []).length >= 3, '号位文案应出现在席位 / 工作台 / 状态行');
assert(optHtml.indexOf('turn-flash') > 0, '轮到自己时应弹全屏换手提醒');
assert(optHtml.indexOf('轮到你出牌') > 0, '换手提醒应写明「轮到你出牌」');
// 对手席位卡：三行结构（头像+昵称+号位+声望 / 五色永久折扣 / 五色筹码+黄金+预购）
assert((optHtml.match(/class="seat-row"/g) || []).length === 2, '席位卡应有折扣行与筹码行两行');
// 两行必须等槽数：折扣 5 色 + 1 个空占位 = 6，筹码 5 色 + 黄金 = 6。
// 槽数不等时 flex 等分会给出不同宽度，逐列偏移会一路累积（曾达 33px）。
assert((optHtml.match(/class="seat-sq/g) || []).length === 6, '折扣行应有 6 个槽位（5 色 + 空占位）');
assert((optHtml.match(/seat-sq is-empty-slot/) || []).length >= 1, '折扣行第 6 槽应是空占位');
assert((optHtml.match(/class="seat-coin/g) || []).length === 6, '筹码行应为 5 色 + 黄金共 6 个圆形格');
assert(optHtml.indexOf('seat-row-tag') > 0, '两行应带「折 / 筹」行标');
assert(optHtml.indexOf('seat-res') > 0 && optHtml.indexOf('seat-res-num') > 0, '席位卡应显示预购数');
assert(optHtml.indexOf('seat-score') > 0, '席位卡应有独立声望数字');
// 预购数必须是「第一行内的正常流式元素」，不能绝对定位：
// 卡片内宽仅 ~186px，两行 6 格已铺满，任何角落定位都会压住黄金格或昵称。
{
  const resIdx = optHtml.indexOf('class="seat-res"');
  const topIdx = optHtml.indexOf('class="seat-top"');
  const rowIdx = optHtml.indexOf('class="seat-row"');
  assert(resIdx > 0 && resIdx < rowIdx, '预购数应渲染在第一行内（早于资源行）');
  assert(topIdx > 0 && resIdx > topIdx, '预购数应在 seat-top 容器内');
}
// 折扣方卡与筹码圆格都是深底，不得带 is-light（浅底深墨），否则数字对比度不足
{
  const discSeg = optHtml.slice(optHtml.indexOf('class="seat-row"'));
  const firstCoin = discSeg.indexOf('class="seat-coin');
  const discOnly = discSeg.slice(0, firstCoin);
  assert(discOnly.indexOf('is-light') < 0, '折扣方卡是深底，不应带 is-light');
}

const giveGem = GEM_KEYS.filter(function (g) { return printedCost[g] > 0; })[0];
p3.state.players[0].tokens[giveGem] -= 1;
p3.state.players[0].tokens.gold = 1;
p3.refresh('');
optHtml = a.host.innerHTML;
assert(optHtml.indexOf('is-gold-buy') > 0, '需用黄金补齐的卡应带金光类名');

const deckA = p3.state.decks[0];
const deckB = p3.state.decks[1];
const resA = deckA.pop();
const resB = deckB.pop();
p3.state.players[0].reserved = [resA, resB];
p3.refresh('');
optHtml = a.host.innerHTML;
assert((optHtml.match(/reserved-slot/g) || []).length >= 3, '预留区应有 3 个卡位（2 张卡 + 1 空槽）');
assert((optHtml.match(/reserved-empty/g) || []).length === 1, '剩余 1 个预留位应渲染空槽');
p3.state.players[0].reserved = [];
deckA.push(resA);
deckB.push(resB);
p3.refresh('');
console.log('优化项：印刷成本 / 绿光金光 / 预留卡上桌 / 红利-筹码对齐 全部生效');

// 2) 竖屏容器（CSS 旋转 #frame，逻辑窗口仍为横屏）
const b = run(390, 844);
assert(b.page.data.stageRotate === 0, 'H5 竖屏由 CSS 旋转 frame 承担，舞台自身不旋转');
const bTransform = /class="stage" style="([^"]+)"/.exec(b.host.innerHTML)[1];
console.log('竖屏容器舞台 transform:', bTransform);
assert(/scale\(0\.\d+\)/.test(bTransform), '竖屏容器下舞台应等比缩放');

// 3) 弹层渲染（在初始回合、玩家行动阶段验证）
const page = a.page;
function click(method, dataset) {
  page[method]({ type: 'tap', currentTarget: { dataset: dataset || {} }, target: { dataset: dataset || {} } });
}
// 聊天面板有防误触窗口（TAB_DWELL_MS / TARGET_DWELL_MS）：连续零间隔点击
// 会被正确拦下，那不是 bug。预览里的页面跑在独立 JS 上下文，改宿主 Date.now
// 影响不到它，所以直接把这些时间戳推到过去，等价于「真人等了一会儿再点」。
const C = require(ROOT + '/utils/chat.js');
function passDwell() {
  const past = Date.now() - (C.TAB_DWELL_MS + C.TARGET_DWELL_MS + 500);
  page.ui.chatTabSwitchAt = past;
  page.ui.chatPendingAt = past;
}
click('onShowRules');
assert(a.host.innerHTML.indexOf('玩法速览') > 0, '规则弹层应渲染');
click('onCloseRules');
click('onTapCard', { lv: 2, index: 0 });
assert(a.host.innerHTML.indexOf('逐色实付') > 0, '卡牌详情弹层应渲染成本明细');
click('onCloseDetail');
click('onShowReserved');
assert(a.host.innerHTML.indexOf('我的预留卡') > 0, '预留卡弹层应渲染');
click('onCloseReserved');
console.log('交互链路：规则 / 卡牌详情 / 预留卡 弹层渲染 OK');

// 3.05 好友弹层：必须渲染出「我的账号 ID」与空态说明（预览环境无云端）
{
  click('onOpenFriends');
  const fh = a.host.innerHTML;
  assert(page.data.showFriends === true, '好友弹层应打开');
  assert(fh.indexOf('好友') > 0, '弹层标题应含「好友」');
  assert(fh.indexOf('我的账号 ID') > 0, '必须露出自己的账号 ID 供好友互加');
  assert(fh.indexOf('friends-myid-value') > 0, '账号 ID 值节点应渲染');
  assert(fh.indexOf(' friendships') < 0, '不应出现占位类名');
  // 列表为空时给的是「还没有好友」而不是空白弹层
  assert(fh.indexOf('还没有好友') > 0 || fh.indexOf('正在加载好友') > 0, '空列表应给说明');
  click('onCloseFriends');
  assert(page.data.showFriends === false, '关闭后应收起');

  // 有好友 + 有邀请时的渲染。注意顺序：
  // 必须先 onOpenFriends() 再注入 friendInviteCode —— onOpenFriends 会按「当前是否在房间里」
  // 重置 inviteCode，先设后开会被清掉。
  click('onOpenFriends');
  page.ui.friends = [
    { uid: 'fx-online', nickname: '在线甲', avatar: 'a1' },
    { uid: 'fx-offline', nickname: '离线乙', avatar: 'a2' }
  ];
  page.ui.onlineUids = { 'fx-online': true };
  page.ui.friendsReady = true;
  page.ui.friendInviteCode = 'ABC234';
  page.ui.invites = [{ id: 'iv-x', fromUid: 'fx-online', fromName: '在线甲', roomCode: 'ABC234', at: '' }];
  page.refresh('');
  const fh2 = a.host.innerHTML;
  assert(page.data.friendsPanel.list.length === 2, '两位好友应进入视图模型');
  assert(fh2.indexOf('在线甲') > 0 && fh2.indexOf('离线乙') > 0, '好友行应渲染昵称');
  // 好友面板的反向守卫：以下文案已删，不得回归。
  // 「人在线」与每行绿点重复；「在线/离线」状态文字被绿点替代；
  // 「房间里可邀请」在好友离线时答非所问（用户看到的是离线）。
  assert(fh2.indexOf('人在线') < 0, '头部不应重复统计在线数');
  assert(fh2.indexOf('class="friends-status"') < 0, '好友行不应有状态文字（绿点已表达）');
  assert(fh2.indexOf('房间里可邀请') < 0, '不应有答非所问的邀请提示');
  // 「离线」文字只应出现在真离线的好友行上。
  assert((fh2.match(/>离线</g) || []).length === 1, '只有离线好友才标「离线」');
  assert(fh2.indexOf('· ID') < 0, 'ID 前缀不应带多余间隔号');
  assert(fh2.indexOf('邀请你联机') > 0, '有邀请时应渲染提醒');
  assert(fh2.indexOf('ABC234') > 0, '提醒里应带房间号');
  assert(fh2.indexOf('onAcceptInvite') > 0 || fh2.indexOf('data-tap="onAcceptInvite"') > 0,
    '提醒应有「加入」入口');
  // 邀请提醒必须是舞台级浮层，不能写在某个 screen-layer 里 ——
  // 写在 home-screen 内，进牌桌就收不到；命中深度必须等于 stage 的直接子层。
  {
    const tagOf = /<div class="invite-toast[^"]*"/;
    const at = fh2.search(tagOf);
    assert(at > 0, '邀请提醒节点应渲染');
    let depth = 0;
    const re = /<\/?(?:div|text)\b[^>]*>/g;
    let mm;
    const before = fh2.slice(0, at);
    while ((mm = re.exec(before)) !== null) {
      if (mm[0].startsWith('</')) depth -= 1; else depth += 1;
    }
    // viewport > stage > invite-toast（host 不在 innerHTML 字符串内）
    assert(depth === 2, '邀请提醒必须挂在 stage 下（实际深度 ' + depth + '），否则换屏会消失');
  }
  // 房间里在线好友可邀请，离线的不可以
  const r0 = page.data.friendsPanel.list[0];
  const r1 = page.data.friendsPanel.list[1];
  assert(r0.canInvite === true, '房间内在线的可邀请');
  assert(r1.canInvite === false, '离线不可邀请');
  click('onCloseFriends');
  page.ui.friends = [];
  page.ui.onlineUids = {};
  page.ui.invites = [];
  page.ui.friendInviteCode = '';
  page.refresh('');
  console.log('好友弹层：账号 ID / 空态 / 在线态 / 邀请提醒 OK');
}

// 3.055 悬浮对局菜单：停靠在安全区、带明确中文标签、展开后支持拖拽与全部菜单项
{
  assert(page.ui.screen === 'game', '悬浮菜单用例应在牌桌屏执行');
  let mh = a.host.innerHTML;
  assert(mh.indexOf('class="game-menu-dock') > 0, '应渲染可拖拽悬浮菜单停靠条');
  assert(mh.indexOf('class="top-right') < 0, '旧右上角胶囊冲突工具条不应再存在');
  assert(mh.indexOf('data-catchtouchmove="onMenuTouchMove"') > 0, '停靠条应编译拖拽事件绑定');
  assert(mh.indexOf('>菜单<') > 0 && mh.indexOf('>聊天<') > 0, '停靠条按钮必须有明确中文标签');

  click('onToggleMenu');
  mh = a.host.innerHTML;
  assert(mh.indexOf('class="game-menu-popover"') > 0, '点击菜单应展开悬浮菜单窗');
  ['对局菜单', '快捷聊天', '重新开始', '投降'].forEach(function (label) {
    assert(mh.indexOf(label) > 0, '展开菜单缺少明确项：' + label);
  });
  // 「按住拖动」已删：拖过一次就懂，不需要常驻提示。
  assert(mh.indexOf('按住拖动') < 0, '菜单不应常驻拖拽提示');
  assert(mh.indexOf('game-menu-item-sub') < 0, '菜单项下方不应有小字说明');
  assert(mh.indexOf('onMenuOpenProfile') < 0 && mh.indexOf('onMenuShowRules') < 0,
    '个人资料与游戏规则不应占在对局菜单中');
  click('onCloseMenu');
  assert(a.host.innerHTML.indexOf('class="game-menu-popover"') < 0, '收起后悬浮窗应关闭');

  // 点击自己头像直接打开个人资料，点击对手头像打开对手详情
  click('onTapMyPortrait');
  assert(page.data.showProfile === true, '点击自己头像应直接触发个人资料弹窗');
  click('onCloseProfile');
  assert(page.data.showProfile === false, '个人资料弹窗应能正常关闭');
  console.log('悬浮对局菜单：精简菜单项 / 无小字说明 / 头像触发资料 OK');
}

// 3.06 局内快捷聊天：面板 / 互斥 tab / 预设文案 / 气泡 / 大表情飞入
{
  assert(page.ui.screen === 'game', '聊天用例应在牌桌屏执行');
  click('onToggleChatPanel');
  let ch = a.host.innerHTML;
  assert(ch.indexOf('class="chat-panel"') > 0, '应渲染快捷聊天面板');
  assert(ch.indexOf('class="chat-grid is-text"') > 0, '默认应停在「快捷语」tab');
  assert(ch.indexOf('class="chat-grid is-emoji"') < 0, '两个 tab 必须互斥，不能同时渲染');
  assert(ch.indexOf('快点吧，等到花儿都谢了') > 0, '快捷语应含斗地主式催牌预设');
  // 「仅可发送预设短语与表情，点选后立即发出」已删：面板里只有预设短语格、
  // 没有输入框，这本身就是答案，不需要再用一行字解释「为什么不能打字」。
  // 守卫改为：面板必须真的没有输入框，且不得把那句说明加回来。
  assert(ch.indexOf('<input') < 0 && ch.indexOf('<textarea') < 0,
    '聊天面板不应有自由输入框（只有预设短语）');
  assert(ch.indexOf('仅可发送预设短语') < 0, '面板不应解释为什么不能自由输入');

  click('onSwitchChatTab', { tab: 'emoji' });
  ch = a.host.innerHTML;
  assert(ch.indexOf('class="chat-grid is-emoji"') > 0, '切到表情应渲染表情格');
  assert(ch.indexOf('class="chat-grid is-text"') < 0, '切到表情后快捷语格必须消失');
  assert(ch.indexOf('💣') > 0, '炸弹表情应渲染');
  assert((ch.match(/data-kind="emoji"/g) || []).length >= 8, '应输出至少 8 个表情按钮');

  // 防误触：切完 tab 后紧接着的那一下必须被忽略（真机上手指还没抬起）
  {
    const before = page.ui.chatMessages.length;
    click('onSendQuickChat', { kind: 'emoji', id: 'e9' });
    assert(page.ui.chatMessages.length === before && page.data.chat.isTarget === false,
      '切 tab 后的余波点击必须被防误触窗口拦下');
    assert(page.data.chat.tabLocked === true, 'VM 应暴露切 tab 的防误触锁状态');
    // 推进到窗口之外，才等同于一次真实的新点击
    passDwell();
    page.refresh('');
    assert(page.data.chat.tabLocked === false, '窗口过后锁应释放');
  }

  // 表情必须选一名玩家，动画才会飞到那个头像上
  click('onSendQuickChat', { kind: 'emoji', id: 'e9' });
  ch = a.host.innerHTML;
  assert(page.data.chat.isTarget === true, '选表情后应进入选目标阶段');
  assert(ch.indexOf('class="chat-target"') > 0, '应渲染目标选择面板');
  assert(ch.indexOf('class="chat-grid is-emoji"') < 0, '选目标时表情格必须消失');
  assert(ch.indexOf('🍅') > 0, '应显示已选中的西红柿');
  assert((ch.match(/data-seat="/g) || []).length >= 2, '每个席位都要有可点击的目标');

  // 防误触：进入选目标后紧接着的那一下不得直接投出去（连点误发）
  {
    const before = page.ui.chatMessages.length;
    click('onPickChatTarget', { seat: 1 });
    assert(page.ui.chatMessages.length === before && page.data.chat.open === true,
      '进入选目标后的余波点击不得把表情投出去');
    passDwell();
  }

  click('onPickChatTarget', { seat: 1 });
  ch = a.host.innerHTML;
  assert(page.data.chat.open === false, '选定目标后面板应自动收起');
  assert(ch.indexOf('class="chat-feed"') > 0, '收起后应显示气泡层');
  assert(ch.indexOf('class="chat-bubble') > 0, '应渲染聊天气泡');
  assert(ch.indexOf('class="chat-projectile-layer"') > 0, '应渲染定向飞行动画层');
  assert(ch.indexOf('class="chat-splat"') > 0, '投掷类应渲染命中溅开特效');
  assert(ch.indexOf('--dx:') > 0, '动画样式必须带位移变量');

  // 白名单必须在页面侧也生效：伪造 id / 非法 kind 不得产生任何消息或用户文本
  // （重新打开面板会刷新一次防误触窗口，先推进时间再点）
  const n0 = page.ui.chatMessages.length;
  click('onToggleChatPanel');
  passDwell();
  click('onSendQuickChat', { kind: 'text', id: '随便打的一句话' });
  click('onSendQuickChat', { kind: 'bogus', id: 't1' });
  assert(page.ui.chatMessages.length === n0, '伪造 id / 非法 kind 应整条丢弃');
  assert(a.host.innerHTML.indexOf('随便打的一句话') < 0, '自由输入文本不得出现在页面上');

  click('onSendQuickChat', { kind: 'text', id: 't1' });
  assert(a.host.innerHTML.indexOf('快点吧，等到花儿都谢了') > 0, '合法快捷语应渲染到气泡');

  // 聊天层必须挂在舞台内，否则缩放后位置漂移；整层 pointer-events:none 由 WXSS 保证
  const layerAt = a.host.innerHTML.indexOf('class="chat-layer"');
  assert(layerAt > 0, '聊天层应渲染在编译产物里');
  const stageAt = a.host.innerHTML.indexOf('class="stage"');
  assert(stageAt >= 0 && layerAt > stageAt, '聊天层应在舞台之内');

  // 清干净：否则气泡 TTL / 机器人回应 / 飞入动画的真实 setTimeout
  // 会在后续用例执行时异步重绘，污染 innerHTML 断言
  page.stopChatPolling();
  page.ui.chatMessages = [];
  page.ui.chatFly = null;
  page.ui.chatPanelOpen = false;
  page.refresh('');
  console.log('局内快捷聊天：互斥 tab / 预设白名单 / 气泡 / 大表情飞入 OK');
}

// 3.07 天梯榜：舞台级全局弹层，牌桌屏也必须能打开；六项指标、综合评分口径、
//      本机行与离线说明都要真的渲染出来，而不是只把数据挂到 VM 上。
{
  // 榜单只收「联机 + 真人≥2」的对局，且榜首需要脱离观察期（≥3 局）。
  // H5 沙箱里的 user 模块与 Node 侧 require 不是同一份存储，写记录进不去，
  // 所以这里直接按 rowsVM 的真实契约构造榜单数据 —— 本节要验的是「渲染」，
  // 准入与评分规则由 tests/leaderboard.js 单独覆盖。
  // 与 rowsVM 的真实产物同形：带 section / rankText / sectionHead。
  // 1 号为正式榜（冠军），2 号本机也在正式榜，3 号为观察期 —— 覆盖分段边界。
  const rows = [
    {
      section: 'official', rankText: '1', rank: 1, sectionHead: '正式榜', sectionSub: '满 3 局',
      uid: 'u-champ', name: '珠宝大亨', initial: '珠', frameClass: 'avatar-frame avatar-frame-gold',
      avatarUrl: '', isMe: false, isChampion: true, championLabel: '榜首',
      provisional: false, rating: 512, ratingText: '512',
      wins: 9, winsText: '9', bestWinScore: 18, bestWinText: '18',
      avgScoreText: '15.2', avgCardsText: '10.5', avgNoblesText: '1.2',
      avgTurnText: '4.8s', gamesText: '12', winRateText: '75%', winRateFullText: '75%(9/12)'
    },
    {
      section: 'official', rankText: '2', rank: 2, sectionHead: '', sectionSub: '',
      uid: 'u-me', name: '本机玩家', initial: '本', frameClass: '',
      avatarUrl: '', isMe: true, isChampion: false, championLabel: '',
      provisional: false, rating: 430, ratingText: '430',
      wins: 6, winsText: '6', bestWinScore: 16, bestWinText: '16',
      avgScoreText: '13.4', avgCardsText: '9.1', avgNoblesText: '0.8',
      avgTurnText: '5.6s', gamesText: '8', winRateText: '75%', winRateFullText: '75%(6/8)'
    },
    {
      section: 'trial', rankText: '1', rank: 1, sectionHead: '观察期', sectionSub: '满 3 局后晋级正式榜',
      uid: 'u-new', name: '新人', initial: '新', frameClass: '',
      avatarUrl: '', isMe: false, isChampion: false, championLabel: '',
      provisional: true, rating: 120, ratingText: '120',
      wins: 1, winsText: '1', bestWinScore: 15, bestWinText: '15',
      avgScoreText: '15.0', avgCardsText: '7.0', avgNoblesText: '0.0',
      avgTurnText: '6.2s', gamesText: '1', winRateText: '100%', winRateFullText: '100%(1/1)'
    }
  ];
  page.ui.showLeaderboard = false;
  page.ui.leaderboard = null;
  assert(page.ui.screen === 'game', '天梯榜用例在牌桌屏执行，验证全局弹层不依赖大厅');
  click('onOpenLeaderboard');
  // onOpenLeaderboard 会先把「仅本机行」的同步视图写进 ui.leaderboard；
  // 预览环境离线，loadLeaderboard 直接返回，不会覆盖。这里在它之后换成
  // 一份含榜首的完整榜单，模拟「云端拉回后的稳定态」再重绘验渲染。
  page.ui.leaderboard = {
    rows: rows, myRow: rows[1], myRank: 2, mySection: 'official', hasMe: true,
    provisional: false, needText: '', empty: false,
    officialCount: 2, trialCount: 1, hasChampion: true, championName: '珠宝大亨',
    officialEmpty: false, trialHint: '1 人处于观察期，暂列下方',
    source: 'local', sourceText: '云端未连接 · 仅展示本机战绩',
    sourceLine: '云端未连接 · 仅展示本机战绩', myRankText: '第 2 名 · 综合 430 分',
    formulaText: '综合分 = 胜率 220 + 最高胜场声望 90 + 场均声望 120 + 场均发展卡 60 + 场均贵族 60 + 回合速度 50 + 活跃度 80（归一化后加权）。胜率一项按局数折算可信度：局数少时向 50% 收敛，避免「打一局全胜」直接拿满；表中胜率仍显示真实值。'
  };
  page.refresh('');
  const lb = a.host.innerHTML;
  assert(page.data.showLeaderboard === true, '应打开天梯榜弹层');
  assert(lb.indexOf('class="dialog leaderboard-dialog"') > 0, '应渲染天梯榜弹层结构');
  assert(page.data.leaderboard.rows.length >= 1, '至少展示本机一行');
  assert(page.data.leaderboard.hasMe === true, '应能定位自己的行');
  // 不能精确匹配 class="leaderboard-row is-me"：本机可能同时是榜首，
  // class 会带上 is-champion。这里只要求 class 里含 is-me。
  assert(/class="leaderboard-row[^"]*\bis-me\b/.test(lb), '本机行应高亮');
  // 用户点名要的指标 + 名次/玩家/综合分，一个都不能少。
  // 胜场已合并进胜率列（显示为「50%(2/4)」），所以单独检查「胜率」而不检查「胜场」。
  ['名次', '玩家', '综合分', '胜率', '最高胜场声望', '场均声望', '场均发展卡', '场均贵族', '回合平均耗时']
    .forEach(function (head) {
      assert(lb.indexOf('>' + head + '<') > 0, '榜单缺指标列：' + head);
    });
  // 胜场列必须已移除：它和胜率并存时，横向空间被两份高度相关的数据占用
  assert(lb.indexOf('>胜场<') < 0, '胜场列应已移除（合并进胜率）');
  // 胜率列格式：50%(2/4) —— 百分比 + 分子/分母，让人看清样本基础
  {
    assert(lb.indexOf('>胜率<') > 0, '表头必须有「胜率」列');
    const merged = lb.match(/lb-c-rate[^"]*">\s*(\d+)%\((\d+)\/(\d+)\)/g) || [];
    assert(merged.length >= 3, '三行都应显示「胜率%(胜场/局数)」，实际匹配 ' + merged.length);
    // 具体校验第一行（珠宝大亨 12 局 9 胜 = 75%）
    assert(lb.indexOf('75%(9/12)') > 0, '应显示 75%(9/12)，实际未见');
  }
  assert(lb.indexOf('class="leaderboard-row is-head"') > 0, '应有独立表头行');
  // 评分公式已从界面移除：7 项权重归一化是实现细节。反向守卫不得回归。
  assert(lb.indexOf('leaderboard-formula') < 0, '不应展示综合评分公式');
  assert(lb.indexOf('胜率 220') < 0 && lb.indexOf('活跃度 80') < 0, '不应展示各项权重数字');
  assert(lb.indexOf('云端未连接') > 0, '预览离线应如实说明数据来源，不能谎称全站榜单');
  // 准入规则保留但压缩：打了人机局的玩家看到「还差 3 局」会以为成绩没记上，
  // 实际是这类对局本就不进榜 —— 这句必须留，一句话即可。
  assert(lb.indexOf('仅联机对局计入榜单') > 0, '界面应说明入榜条件');
  assert(lb.indexOf('真人不少于 2 人') > 0, '准入文案要写清真人数要求');
  assert(lb.indexOf('人机对战不计') > 0, '准入文案要写清人机局不计入');
  assert(lb.indexOf('观察期') > 0, '不足 3 局应标注观察期');
  assert(lb.indexOf('undefined') < 0, '榜单不得含 undefined');
  assert(lb.indexOf('NaN') < 0, '榜单不得含 NaN');
  assert(lb.indexOf('{{') < 0, '榜单不得残留未求值模板');
  // 分段渲染：正式榜与观察期各自独立编号，分组标题必须真的渲染出来。
  // 这三行注入数据里 1 号是满 3 局的、2/3 号是观察期，正好覆盖分段边界。
  {
    const sections = page.data.leaderboard.rows.map(function (r) { return r.section; });
    assert(sections.indexOf('official') >= 0, '注入数据应含正式榜');
    assert(sections.indexOf('trial') >= 0, '注入数据应含观察期');
    assert(lb.indexOf('lb-section-head') > 0, '应渲染分组标题容器');
    assert(lb.indexOf('正式榜') > 0, '应渲染「正式榜」标题');
    assert(lb.indexOf('观察期') > 0, '应渲染「观察期」标题');
    // 观察期行要带独立样式，与正式榜拉开层次
    assert(/class="leaderboard-row[^"]*\bis-trial\b/.test(lb), '观察期行应有独立样式');
    // 分组标题各自只出现一次
    assert((lb.match(/lb-section-head is-official/g) || []).length === 1, '正式榜标题只出现 1 次');
    assert((lb.match(/lb-section-head is-trial/g) || []).length === 1, '观察期标题只出现 1 次');
  }
  // 公式文案必须写清胜率可信度修正：否则玩家会问「我胜率 100% 为什么不如 70% 的人」
  {
    const f = page.data.leaderboard.formulaText;
    assert(f.indexOf('局数少时向 50% 收敛') > 0, '公式应说明胜率按局数折算可信度');
    assert(f.indexOf('表中胜率仍显示真实值') > 0, '要说明列表里的胜率是真实值');
  }
  // 榜首专属头像框：必须有真实的 DOM 节点与皇冠，不能只给了 class 没渲染内容
  {
    const champRows = page.data.leaderboard.rows.filter(function (r) { return r.isChampion; });
    assert(champRows.length === 1, '应恰好有 1 名榜首');
    assert(lb.indexOf('class="lb-avatar-crown"') > 0, '榜首应渲染专属头像框容器');
    // 榜首头像：既有原有金冠样式 is-champion，也有荣誉头像框 class（可为空）
    assert(/class="lb-avatar is-champion[^"]*"/.test(lb), '榜首头像应带专属样式');
    // 荣誉头像框注入后，冠军行的头像也应带上 frameClass（天梯榜是第五个渲染点）
    assert(/class="lb-avatar is-champion[^"]*avatar-frame/.test(lb), '榜首头像应支持荣誉头像框');
    assert(lb.indexOf('class="lb-crown"') > 0, '榜首应渲染皇冠');
    assert(lb.indexOf('♛') > 0, '皇冠图形符号应存在');
    assert(lb.indexOf('class="lb-crown-glow"') > 0, '榜首应有背后辉光层');
    assert(lb.indexOf('class="lb-champion"') > 0, '榜首应有专属标签');
    assert(/class="leaderboard-row[^"]*\bis-champion\b/.test(lb), '榜首行应有专属底色');
    // 非榜首行不得出现皇冠，避免「人人有框」
    const crowns = (lb.match(/class="lb-crown"/g) || []).length;
    assert(crowns === 1, '皇冠只能出现 1 次，实际 ' + crowns);
    // 冠军行只能有一个头像：WXML 的 wx:elif/wx:else 链在部分编译路径下不互斥，
    // 曾导致冠军行同时渲染专属框和一个多余的空头像圈（截图可见两个圆圈）。
    {
      // class 后面可能跟荣誉头像框（avatar-frame ...），所以不能要求紧跟引号；
      // 用 [^"]* 吞掉剩余部分，只锁「一个头像节点」这个结构意图。
      // 只数头像本体：lb-avatar-crown 是冠军的外层容器，不是头像节点，必须排除，
      // 否则每有 1 名冠军就多算 1 个（曾经因此把 3 个误算成 4 个）。
      const _found = (lb.match(/class="lb-avatar(?: is-champion| is-preset)?"?[^"]*"/g) || [])
        .filter(function (c) { return c.indexOf('lb-avatar-crown') < 0; });
      const avatars = _found.length;
      // 3 行数据、每行 1 个头像 = 3
      assert(avatars === 3, '每行应只有 1 个头像，3 行共 3 个，实际 ' + avatars);
    }
  }
  // 与好友邀请提醒同理：弹层必须是 stage 的直接子层，否则不随舞台缩放会 1:1 出屏
  {
    const at = lb.indexOf('class="overlay" data-tap="onCloseLeaderboard"');
    assert(at > 0, '天梯榜 overlay 节点应渲染');
    let depth = 0;
    const re = /<\/?(?:div|text)\b[^>]*>/g;
    let mm;
    const before = lb.slice(0, at);
    while ((mm = re.exec(before)) !== null) {
      if (mm[0].startsWith('</')) depth -= 1; else depth += 1;
    }
    // viewport > stage > overlay（host 不在 innerHTML 字符串内）
    assert(depth === 2, '天梯榜弹层必须挂在 stage 下（实际深度 ' + depth + '）');
  }
  click('onCloseLeaderboard');
  assert(page.data.showLeaderboard === false, '天梯榜可关闭');
  assert(a.host.innerHTML.indexOf('leaderboard-dialog') < 0, '关闭后弹层节点应消失');
  console.log('天梯榜：六项指标 / 综合评分口径 / 本机行 / 牌桌屏全局弹层 OK');
}

// 3.1 预留卡可购买时，弹层必须渲染出购买按钮（本轮 bug 回归）
//     买得起：只有「购买此卡（实付 n 枚）」+「返回牌桌」，不得出现「预留此卡」
{
  const st = page.state;
  st.current = 0;
  st.pendingDiscard = 0;
  st.pendingNoble = null;
  st.players[0].reserved = [
    { gem: 'blue', points: 1, cost: { white: 0, blue: 4, green: 0, red: 0, black: 0 }, name: '暗河渡口', level: 1, art: 0 }
  ];
  st.players[0].tokens = { white: 0, blue: 5, green: 0, red: 0, black: 0, gold: 0 };
  page.refresh('');
  click('onTapReservedCard', { index: 0 });
  const html = a.host.innerHTML;
  assert(page.data.detail.canBuy === true, '预览环境：预留卡应判定可购买');
  assert(html.indexOf('购买此卡（实付 4 枚）') > 0, '弹层必须渲染带实付的购买按钮');
  assert(html.indexOf('预留此卡') < 0, '可购买时不应同时渲染「预留此卡」');
  assert(html.indexOf('确认后立即获得该卡的红利与声望') > 0, '弹层应给出动作后果说明');
  click('onCloseDetail');

  // 买不起：不给假的主操作，只留返回 + 缺口说明
  st.players[0].tokens = { white: 0, blue: 1, green: 0, red: 0, black: 0, gold: 0 };
  page.refresh('');
  click('onTapReservedCard', { index: 0 });
  const html2 = a.host.innerHTML;
  assert(page.data.detail.canBuy === false, '预览环境：筹码不足应判为不可购买');
  assert(html2.indexOf('购买此卡（实付') < 0, '买不起时不应渲染购买主按钮');
  assert(html2.indexOf('筹码不足，可稍后再来购买') > 0, '买不起时应说明可稍后再买');
  click('onCloseDetail');
  console.log('预留卡详情：可购买渲染主按钮 / 买不起只留返回 OK');
}

// 4.0 选篮门禁与「-」放回按钮（编译产物必须真的渲染出 catchtap 节点）
click('onTapPile', { key: 'white' });
assert(page.data.canConfirm === false, '只选 1 枚不可确认');
assert(a.host.innerHTML.indexOf('data-catchtap="onRemovePile"') > 0, '已选筹码堆应渲染「-」按钮');
assert(a.host.innerHTML.indexOf('class="pile-minus"') > 0, '「-」按钮样式类应渲染');
const bankAtSelect = page.state.bank.white;
click('onConfirmTake');
assert(page.state.bank.white === bankAtSelect, '未凑满时误触确认不应扣筹码');
click('onRemovePile', { key: 'white' });
assert(page.ui.selectedGems.length === 0, '「-」应放回已选筹码');
assert(a.host.innerHTML.indexOf('data-catchtap="onRemovePile"') < 0, '放回后「-」按钮应消失');
click('onTapPile', { key: 'white' });
click('onTapPile', { key: 'blue' });
assert(page.data.canConfirm === false, '2 个不同色不可确认');
click('onTapPile', { key: 'green' });
assert(page.data.canConfirm === true, '凑满 3 色才可确认');
click('onCancelSelection');
console.log('交互链路：选篮门禁 / 「-」放回 / 3 色放行 OK');

// 4.05 待确认摘要：勾选后以宝石色点 + 「确认后 n/10 → m/10」呈现，不重复文字明细
click('onTapPile', { key: 'white' });
click('onTapPile', { key: 'blue' });
let summaryHtml = a.host.innerHTML;
assert(summaryHtml.indexOf('pick-kind') > 0, '工作台应有待确认摘要区');
assert(summaryHtml.indexOf('class="pick-dot ') > 0, '选中后应显示已选宝石色点');
assert(summaryHtml.indexOf('本次拿取') < 0, '不应再输出冗余的「本次拿取」文字明细');
assert(summaryHtml.indexOf('确认后') > 0, '摘要应给出确认后的总量');
assert(summaryHtml.indexOf('pick-total-num is-next') > 0, '应并排显示变化后的数值');
assert(summaryHtml.indexOf('pick-delta') > 0, '应有独立的 +n 增量标记');
assert(summaryHtml.indexOf('确认拿取 2 枚') < 0, '未凑满时按钮文案不应谎报可提交');
click('onCancelSelection');
summaryHtml = a.host.innerHTML;
assert(summaryHtml.indexOf('class="pick-dot ') < 0 && summaryHtml.indexOf('pick-delta is-idle') > 0,
  '清除后摘要应回到空态');
console.log('交互链路：待确认摘要 · 色点 / 确认后总量 / 清除回空态 OK');

// 4) 模拟真实点击：选取筹码 -> 确认拿取
const before = page.state.bank.white;
click('onTapPile', { key: 'white' });
assert(page.ui.selectedGems.length === 1, '点击筹码应加入待选');
click('onTapPile', { key: 'blue' });
click('onTapPile', { key: 'green' });
click('onConfirmTake');
assert(page.state.bank.white < before, '确认后应扣除银行筹码');
console.log('交互链路：选 3 色筹码 -> 确认拿取 OK，玩家筹码 =', page.state.players[0].tokens);
assert(a.host.innerHTML.indexOf('data-tap="onTapPile"') > 0, '交互后应重新渲染');

// 4.1 房间准备流（本机适配器：空席改机器人后由房主开始）
click('onLeaveRoom');
assert(a.page.data.screen === 'home', '离开牌局回到入口界面');
assert((a.host.innerHTML.match(/data-tap="onOpenLeaderboard"/g) || []).length === 1,
  '返回大厅后应保留唯一的天梯榜入口');
click('onCreateRoom');
assert(a.page.data.screen === 'room', '创建房间进入房间界面');
const roomHtml = a.host.innerHTML;
assert(roomHtml.indexOf('房间号') > 0, '房间界面应显示房间号');
// 「已加入 N 人」已删（席位卡直接可见），只留准备进度。
assert(roomHtml.indexOf('已准备') > 0, '房间界面应显示准备进度');
assert(roomHtml.indexOf('已加入 ') < 0, '不应重复显示加入人数');
assert(roomHtml.indexOf('等待玩家准备') > 0, '有未就绪席位时房主不可开始');
assert(roomHtml.indexOf('data-catchtap="onRoomToggleBot"') > 0, '空席应可改成机器人');
assert(roomHtml.indexOf('data-tap="onRoomSeatTap"') > 0, '整张席位卡应可点选');

// 4.1.1 好友入席但未点准备：人数 / 准备数 / 提示须实时反映
const origSeat1 = a.page.room.seats[1];
a.page.room.seats[1] = Object.assign({}, origSeat1, {
  joined: true, uid: 'guest-preview', name: '群友乙', nickname: '群友乙', ready: false
});
a.page.refresh('');
const guestHtml = a.host.innerHTML;
assert(guestHtml.indexOf('已准备 1/3') > 0, '应实时显示已准备 1/3');
// room-tip 整行已删：未准备状态由席位卡的「未准备」标签和顶部「已准备 x/y」表达。
assert(guestHtml.indexOf('还有 1 位玩家未准备') < 0, '不应再有一整行文字提示');
assert(guestHtml.indexOf('未准备') > 0, '席位卡应标出未准备');
assert(guestHtml.indexOf('未准备') > 0, '席位胶囊应显示「未准备」');
assert(guestHtml.indexOf('群友乙') > 0, '席位应显示好友昵称');
assert(guestHtml.indexOf('等待玩家准备') > 0, '有人未准备时开始按钮不可用');
assert(guestHtml.indexOf('data-catchtap="onRoomToggleBot"') > 0, '剩余空席仍可改成机器人');

// 好友点准备后，房主端准备数 +1
a.page.room.seats[1].ready = true;
a.page.refresh('');
const readyHtml = a.host.innerHTML;
assert(readyHtml.indexOf('已准备 2/3') > 0, '好友准备后计数应变为 2/3');
assert(readyHtml.indexOf('还有 1 个空席位') < 0, '空席缺口由席位卡「空席」标签表达');
assert(readyHtml.indexOf('空席') > 0, '席位卡应标出空席');

// 还原空席，继续原「空席→机器人」链路
a.page.room.seats[1] = origSeat1;
a.page.refresh('');
assert(a.host.innerHTML.indexOf('已准备 1/3') > 0, '还原空席后回到只剩房主就绪');

// 4.1.2 房主移出：按钮只在「房主 + 大厅 + 已入席真人」出现，点击后释放空席
a.page.room.seats[1] = Object.assign({}, origSeat1, {
  joined: true, uid: 'kick-preview-guest', name: '待移出', nickname: '待移出', ready: false
});
a.page.refresh('');
const kickHtml = a.host.innerHTML;
assert(kickHtml.indexOf('data-catchtap="onRoomKick"') > 0, '房主应看到「移出」按钮');
assert(kickHtml.indexOf('is-kick') > 0, '移出按钮应使用危险色样式');
assert(kickHtml.indexOf('移出') > 0, '移出按钮文案应渲染出来');

const savedKickSeat = a.page.mySeat;
a.page.mySeat = 2;
a.page.refresh('');
assert(a.host.innerHTML.indexOf('data-catchtap="onRoomKick"') === -1, '非房主不应看到移出按钮');
a.page.mySeat = savedKickSeat;
const savedKickStatus = a.page.room.status;
a.page.room.status = 'playing';
a.page.refresh('');
assert(a.host.innerHTML.indexOf('data-catchtap="onRoomKick"') === -1, '牌局进行中不应显示移出按钮');
a.page.room.status = savedKickStatus;
a.page.refresh('');

click('onRoomKick', { index: 1 });
assert(a.page.room.seats[1].uid === '' && a.page.room.seats[1].joined === false,
  'H5 预览点「移出」后席位应释放为空真人席');
assert(a.host.innerHTML.indexOf('data-catchtap="onRoomKick"') === -1, '移出后按钮应消失');
console.log('房间流：房主移出按钮 / 视角门禁 / 席位释放 OK');

// 再次还原，避免影响后续「空席→机器人」链路
a.page.room.seats[1] = origSeat1;
a.page.refresh('');

click('onRoomToggleBot', { index: 1 });
click('onRoomToggleBot', { index: 2 });
assert(a.page.data.roomScreen.canStart === true, '全员就绪后房主可开始');
assert(a.host.innerHTML.indexOf('开始牌局') > 0, '按钮应变为「开始牌局」');
click('onRoomStart');
assert(a.page.data.screen === 'game', '房主开始后进入牌桌');
assert(a.page.state.players.length === 3, '按房间人数开出 3 人局');
console.log('房间流：空席→机器人→全就绪→房主开始 OK');

// 4.2 3 人局：4 张贵族改双列，不再压到工作台下面
assert(a.page.data.nobles.length === 4, '3 人局应有 4 张贵族');
assert(a.page.data.noblesCompact === true, '贵族应切紧凑排布');
assert(a.host.innerHTML.indexOf('is-compact') > 0, '渲染应带紧凑类名');

// 4.2.1 多贵族挑选弹层：本机席位挂起时渲染选择卡；别人挑选时渲染等待横幅
const pnState = a.page.state;
pnState.current = 0;
pnState.players[0].cards = [];
['white', 'blue', 'black'].forEach(function (g) {
  for (let i = 0; i < 4; i++) pnState.players[0].cards.push({ gem: g, points: 0, cost: {}, name: 'x', level: 1, art: i });
});
pnState.players[0].points = 0;
pnState.nobles = [
  { id: 'n1', title: '霜港勋爵', points: 3, claimedBy: -1, req: { white: 4, blue: 4, green: 0, red: 0, black: 0 } },
  { id: 'n2', title: '铸币大臣', points: 3, claimedBy: -1, req: { white: 4, blue: 0, green: 0, red: 0, black: 4 } }
];
pnState.pendingDiscard = 0;
a.page.mySeat = 0;
a.page.applyPlayerAction({ type: 'pass' });
assert(pnState.pendingNoble && pnState.pendingNoble.seat === 0, '3 人局本机满足多贵族应挂起');
const pickHtml = a.host.innerHTML;
assert(pickHtml.indexOf('noble-pick-row') > 0, '应渲染贵族挑选弹层');
assert((pickHtml.match(/noble noble-pick/g) || []).length >= 2, '弹层应列出两张可选贵族');
assert(pickHtml.indexOf('贵族到访 · 挑选 1 张') > 0, '弹层标题应说明规则');
assert(pickHtml.indexOf('undefined') < 0, '挑选弹层不得含 undefined');
// 点击其中一张完成选择
const pickId = pnState.pendingNoble.options[1];
a.page.onChooseNoble({ currentTarget: { dataset: { id: pickId } } });
assert(pnState.pendingNoble === null, '点击后挂起应解除');
assert(pnState.players[0].points === 3, '点击后 +3 声望');
assert(a.host.innerHTML.indexOf('noble-pick-row') < 0, '选择完成弹层应关闭');
// 别人挑选：等待横幅
pnState.current = 1;
pnState.turnCount += 1;
pnState.pendingNoble = { seat: 1, options: ['n1'] };
a.page.refresh('');
const waitHtml = a.host.innerHTML;
assert(waitHtml.indexOf('noble-waiting') > 0, '别人挑选时应渲染等待横幅');
assert(waitHtml.indexOf('正在挑选贵族') > 0, '横幅应写明谁在挑');
assert(waitHtml.indexOf('noble-pick-row') < 0, '别人挑选时不应弹选择卡');
pnState.pendingNoble = null;
pnState.current = 0;
pnState.pendingDiscard = 0;
a.page.refresh('');

// 4.3 预留卡详情：按桌面卡面渲染成本气泡与声望
click('onTapCard', { lv: 0, index: 0 });
click('onReserveFromDetail');
assert(a.page.state.players[0].reserved.length === 1, '预留成功');
a.page.ui.showPlayerDetail = true;
a.page.ui.detailSeat = 0;
a.page.refresh('');
const pdHtml = a.host.innerHTML;
assert(pdHtml.indexOf('pd-cards') > 0, '预留卡应以卡面形式渲染');
assert(pdHtml.indexOf('卡面印刷成本') > 0, '应说明气泡为卡面印刷成本');
assert(pdHtml.indexOf('cost-bubble') > 0, '卡面应带成本气泡');
assert(pdHtml.indexOf('pd-grid') > 0, '详情弹层应渲染 6 列分组');
// 「· 逐色对齐」已删：6 列 × 上下两格本身就是同色对齐的网格，
// 视觉上已经对齐，不需要再用文字声明一遍。守卫改为网格结构必须成立。
assert(pdHtml.indexOf('逐色对齐') < 0, '不应文字声明网格已对齐');
assert((pdHtml.match(/class="pd-chip/g) || []).length === 12, '6 列 × 上下两格应渲染 12 个大字章（对齐靠结构保证）');
a.page.ui.showPlayerDetail = false;
a.page.refresh('');
console.log('牌桌：3 人局贵族双列 / 预留卡卡面详情 OK');

// 4) 完整对局（直接驱动引擎 + AI，验证视图模型不崩）
let steps = 0;
while (!page.state.gameOver && steps < 600) {
  const action = require(path.join(ROOT, 'utils/ai.js')).chooseAction(page.state);
  const res = require(path.join(ROOT, 'utils/game-engine.js')).performAction(page.state, action);
  if (!res.ok) require(path.join(ROOT, 'utils/game-engine.js')).performAction(page.state, { type: 'pass' });
  steps += 1;
}
assert(page.state.gameOver, '对局应能结束');
page.setData({ gameOver: true, resultTitle: '测试', resultDetail: '' });
page.refresh('');
// 结算页 HTML 层反向守卫：result-detail 整行已删；构成行不再带「筹码 N/10」与括号分数。
// 必须 refresh 后再断言 —— setData 只改数据，不触发重绘。
{
  const rh = a.host.innerHTML;
  assert(rh.indexOf('class="result-detail"') < 0, '结算不应再有回合数行');
  assert(rh.indexOf('筹码 ') < 0, '构成行不应重复筹码数（色块已表达）');
  assert(rh.indexOf('分）') < 0, '构成行不应带括号分数');
  // 正向确认：构成行仍要给出发展卡 / 贵族数量。
  assert(rh.indexOf('rank-detail-line') > 0 && rh.indexOf('发展卡') > 0, '构成行仍需显示发展卡数');
}
// 触发一次完整视图模型重绘
const E = require(path.join(ROOT, 'utils/game-engine.js'));
const fresh = E.createGame(2);
page.state = fresh;
page.ui = { selectedGems: [], toast: '', detail: null, showRules: false, showReserved: false };
page.setData({});
assert(a.host.innerHTML.length > 12000, '对局结束后仍应正常渲染');
console.log('完整对局 ' + steps + ' 步 + 结算后重绘 OK');

// Exercise the compiled template/module bundle for every new room theme.
const themesPreview = run(844, 390);
const tp = themesPreview.page;
// 主题清单从 theme.js 动态取，避免每次增删主题都要改测试
const T_MOD = require('../utils/theme.js');
const SELECTABLE = T_MOD.list().filter(function (t) { return t.selectable !== false; }).map(function (t) { return t.id; });
SELECTABLE.forEach(function (id) {
  tp.onOpenHomeDialog({ currentTarget: { dataset: { kind: 'create' } } });
  assert((themesPreview.host.innerHTML.match(/data-tap="onSelectRoomTheme"/g) || []).length === SELECTABLE.length, '建房主题数应与注册表一致（当前 ' + SELECTABLE.length + ' 套）');
  assert(themesPreview.host.innerHTML.indexOf('theme-thumb-pixel') > 0, '建房应展示红白机像素主题入口');
  assert(themesPreview.host.innerHTML.indexOf('theme-thumb-immortal') > 0, '建房应展示凡人修仙传主题入口');
  assert(themesPreview.host.innerHTML.indexOf('theme-thumb-royal') < 0, '皇家商会已从选择器停用');
  assert(themesPreview.host.innerHTML.indexOf('theme-thumb-ai') < 0, 'AI 主题已停用');
  assert(themesPreview.host.innerHTML.indexOf('theme-thumb-cyberpunk') < 0, '赛博朋克主题已暂时停用');
  tp.onSelectRoomTheme({ currentTarget: { dataset: { id: id } } });
  tp.onCreateRoom();
  assert(themesPreview.host.innerHTML.indexOf('viewport theme-' + id) > 0, '房间根容器应应用所选主题');
  // 「本房间固定」已删：房间界面只显示主题名。主题由房主在建房时选定、
  // 房间内不可改，这一点不需要用文字声明（界面里也没有改主题的入口）。
  assert(themesPreview.host.innerHTML.indexOf('本房间固定') < 0, '不应文字声明主题范围');
  assert(themesPreview.host.innerHTML.indexOf('room-theme') > 0, '房间应显示主题名');
  tp.onRoomCount({ currentTarget: { dataset: { n: 2 } } });
  tp.onRoomToggleBot({ currentTarget: { dataset: { index: 1 } } });
  tp.onRoomStart();
  assert.equal(tp.state.themeId, id);
  // 开局先手已改为随机，房主不一定先动；而 onTapCard 要求轮到自己才开详情。
  // 本用例验的是「主题化卡名渲染」，与先后手无关，所以把回合钉到房主再点卡。
  tp.state.current = tp.mySeat;
  tp.refresh('');
  const theme = require(path.join(ROOT, 'utils/theme.js'));
  tp.state.board.forEach(function (row) {
    row.forEach(function (card) {
      assert(themesPreview.host.innerHTML.indexOf(theme.cardName(id, card)) > 0, '卡面主标题应使用主题名称');
      assert(themesPreview.host.innerHTML.indexOf(card.name) < 0, '新主题不应残留皇家商会卡名');
    });
  });
  tp.onTapCard({ currentTarget: { dataset: { lv: 0, index: 0 } } });
  const name = theme.cardName(id, tp.state.board[0][0]);
  assert.equal(tp.data.detail.card.name, name);
  assert(themesPreview.host.innerHTML.indexOf(name) > 0, '详情标题也应使用主题名称');
  assert(themesPreview.host.innerHTML.indexOf('theme-card-caption') < 0, '主标题改名后不再叠加重复角色标签');
  assert(themesPreview.host.innerHTML.indexOf('undefined') < 0, '主题渲染不得包含 undefined');
  tp.onLeaveRoom();
  assert(themesPreview.host.innerHTML.indexOf('viewport theme-royal') > 0, '退房恢复大厅默认主题');
});
tp.onUnload();
console.log('三主题入口 / 三套主题房间与牌桌 / 退房恢复 OK');

/* ---------- 随机 1 号位：渲染层号位随锚点一起换 ---------- */
{
  const b = run(1280, 720);
  const ENode = require(path.join(ROOT, 'utils/game-engine.js'));
  b.page.onStartSolo();                       // 人机局默认 startSeat = 0
  assert(b.host.innerHTML.indexOf('1 号位') > 0, '默认锚点下应显示 1 号位');
  b.page.state.startSeat = 1;
  b.page.state.current = 1;
  b.page.refresh('');
  const rotated = b.host.innerHTML;
  const mine = ENode.seatNoOf(b.page.state, b.page.mySeat || 0) + ' 号位';
  assert(b.page.data.meSeatLabel === mine, '工作台按新锚点换算号位：' + b.page.data.meSeatLabel);
  assert(b.page.data.meSeatLabel === '2 号位', '2 人局锚点换到索引 1 后本机应显示 2 号位');
  assert(rotated.indexOf(mine) > 0, '换算后的号位要真的渲染进 HTML');
  assert(rotated.indexOf('{{') < 0, '换锚点后不能残留未求值表达式');
  // 结算排名表也必须显示预算好的 seatLabel，而不是 WXML 里写死的 index+1
  b.page._resultRecorded = true;              // 避免这里顺带落一条战绩
  b.page.state.gameOver = true;
  b.page.state.winner = 0;
  b.page.refresh('');
  const resultHtml = b.host.innerHTML;
  assert(resultHtml.indexOf('rank-seat') > 0, '结算排名表应渲染');
  assert(resultHtml.indexOf('1 号位') > 0 && resultHtml.indexOf('2 号位') > 0,
    '结算表应按本局号位显示两名玩家');
  assert(resultHtml.indexOf('{{') < 0, '结算表不能有未求值表达式');
  b.page.onUnload();
  console.log('渲染层 · 随机 1 号位号位随锚点一起换 / 结算表 seatLabel OK');
}

/* ---------- UI/UX 规范：防回弹、胶囊避让、非法态暗化、浮动增量 ---------- */
{
  const c = run(1280, 720);
  assert(c.host.innerHTML.indexOf('data-catchtouchmove="noop"') > 0, '最外层 viewport 应绑定 catchtouchmove="noop" 防回弹');
  c.page.mode = 'room';
  c.page.openRoom();
  c.page.setData({ topRightTop: 64 });
  assert(c.host.innerHTML.indexOf('padding-top:64px;') > 0, '房间页顶部应随 topRightTop 动态下移避让胶囊');
  c.page.onStartSolo();
  c.page.onTapPile({ currentTarget: { dataset: { key: 'white' } } });
  c.page.onTapPile({ currentTarget: { dataset: { key: 'white' } } });
  assert(c.host.innerHTML.indexOf('is-illegal') > 0, '已选同色 2 枚时其他筹码堆应渲染 is-illegal 暗化');
  c.page.onConfirmTake();
  assert(c.host.innerHTML.indexOf('float-delta is-vault is-plus') > 0, '确认拿取后应渲染浮动增量飘字');
  c.page.onUnload();
  console.log('渲染层 · UI/UX 规范（防回弹 / 房间避让胶囊 / 非法暗化 / 浮动增量） OK');
}

/* ---------- 重开投票：H5 预览里真的渲染出来，不只是数据算对 ---------- */
{
  const d = run(1280, 720);
  const p = d.page;
  p.mode = 'room';
  p.mySeat = 0;
  p._cloudCode = '';
  p.room = {
    code: 'VOTE02', mode: 'room', backend: 'local', status: 'lobby',
    playerCount: 3, turnLimit: 0,
    seats: [
      { index: 0, uid: p.profile.uid, name: '房主', nickname: '房主', isAI: false, joined: true, ready: true, type: 'self' },
      { index: 1, uid: 'guest-a', name: '甲', nickname: '甲', isAI: false, joined: true, ready: true, type: 'remote' },
      { index: 2, uid: 'guest-b', name: '乙', nickname: '乙', isAI: false, joined: true, ready: true, type: 'remote' }
    ]
  };
  p.beginRoomGame();
  p._menuSuppressTapUntil = 0;
  // 预览沙箱没有 wx.showModal，走「降级直接执行」的同一条菜单接线
  p.onMenuRestart();
  const times = function (s, sub) { return s.split(sub).length - 1; };
  let html = d.host.innerHTML;
  assert(html.indexOf('reset-vote-dialog') > 0, '发起投票后应真实渲染弹层');
  assert(html.indexOf('房主提议重新开始') > 0, '弹层标题应渲染');
  assert(times(html, 'reset-vote-row') === 3, '三位在场真人各一行票态');
  assert(times(html, 'reset-vote-row is-agree') === 1, '发起人自动赞成（票态行 class）');
  assert(times(html, 'reset-vote-row is-pending') === 2, '其余两人等待投票');
  assert(html.indexOf('data-catchtap="onResetVoteAgree"') === -1,
    '已投过票的房主不应再看到同意按钮');
  assert(html.indexOf('data-catchtap="onCloseResetVote"') > 0, '弹层应可收起');

  // 换到第二位真人：同意 / 不同意两个按钮都该出现
  const realUid = p.profile.uid;
  p.mySeat = 1;
  p.profile.uid = 'guest-a';
  p.refresh('');
  html = d.host.innerHTML;
  assert(html.indexOf('data-catchtap="onResetVoteAgree"') > 0, '未投票真人应看到同意按钮');
  assert(html.indexOf('data-catchtap="onResetVoteReject"') > 0, '未投票真人应看到不同意按钮');

  // 否决 → 结果态重新弹出（收起 key 含 status，不会被旧 key 吞掉）
  p.onCloseResetVote();
  assert(d.host.innerHTML.indexOf('reset-vote-dialog') === -1, '收起后弹层隐藏');
  p.onResetVoteReject();
  assert(d.host.innerHTML.indexOf('重开已取消') > 0, '否决结果应重新弹出并渲染');
  p.mySeat = 0;
  p.profile.uid = realUid;
  p.refresh('');
  assert(d.host.innerHTML.indexOf('data-catchtap="onResetVoteRestart"') > 0, '房主应看到重新发起');

  // 结算弹层出现时投票弹层不与之叠加
  p.state.gameOver = true;
  p.refresh('');
  assert(d.host.innerHTML.indexOf('reset-vote-dialog') === -1, '结算时不应再叠一层投票弹层');
  d.page.onUnload();
  console.log('渲染层 · 重开投票（票态 / 按钮门禁 / 否决 / 收起 / 不与结算叠加） OK');
}

// 娱乐模式：模式入口 / 增益选择弹层 / 技能面板渲染
{
  const e = run(1280, 720);
  const p = e.page;
  // 模式选择器在配置弹层内，先打开人机设置弹层
  p.onOpenHomeDialog({ currentTarget: { dataset: { kind: 'solo' } } });
  assert(e.host.innerHTML.indexOf('对局模式') > 0, '配置弹层应渲染对局模式选择');
  assert(e.host.innerHTML.indexOf('娱乐模式') > 0, '模式列表应含娱乐模式');
  p.onSelectMode({ currentTarget: { dataset: { key: 'entertainment' } } });
  p.onStartSolo();
  // 增益选择弹层
  assert(e.host.innerHTML.indexOf('选择开局增益') > 0, '娱乐开局应渲染增益选择弹层');
  assert(e.host.innerHTML.indexOf('富矿') > 0 && e.host.innerHTML.indexOf('黄金运') > 0, '增益弹层列出具体选项');
  assert((e.host.innerHTML.match(/class="buff-choice /g) || []).length === 3, '三个增益选项');
  p.onPickBuff({ currentTarget: { dataset: { id: 'rich' } } });
  assert(e.host.innerHTML.indexOf('选择开局增益') < 0, '选完增益后弹层关闭');
  // 技能面板：设回本机回合再打开
  p.state.current = 0;
  p.state.pendingDiscard = 0; p.state.pendingNoble = null;
  p.onOpenSkillPanel();
  assert(e.host.innerHTML.indexOf('主动技能') > 0, '可打开技能面板');
  assert(e.host.innerHTML.indexOf('窃取') > 0 && e.host.innerHTML.indexOf('侦察') > 0, '列出窃取与侦察');
  p.onSelectSkill({ currentTarget: { dataset: { id: 'scout' } } });
  assert(e.host.innerHTML.indexOf('选择技能目标') > 0, '选技能后进入目标选择');
  assert(e.host.innerHTML.indexOf('data-seat=') > 0, '目标选择渲染席位按钮');
  p.onUnload();
  console.log('渲染层 · 娱乐模式（模式入口 / 增益 / 技能面板） OK');
}

// 大厅常驻模式入口：不打开任何弹层，首屏即可见并切换模式
{
  const e = run(1280, 720);
  const p = e.page;
  // 首屏默认在大厅，模式卡片应直接渲染，无需点「对局设置」
  assert(p.ui.screen === 'home', '测试起点应在大厅');
  assert(e.host.innerHTML.indexOf('guild-modes') > 0, '大厅首屏应常驻模式选择卡片');
  assert(e.host.innerHTML.indexOf('对局模式') > 0, '常驻卡片应标注「对局模式」');
  assert(e.host.innerHTML.indexOf('娱乐模式') > 0, '常驻卡片应列出娱乐模式');
  // 直接在大厅点选娱乐模式，状态与开局同源
  p.onSelectMode({ currentTarget: { dataset: { key: 'entertainment' } } });
  assert(p.ui.lobbyMode === 'entertainment', '大厅常驻卡片可切换娱乐模式');
  // 卡片可能带额外语义 class（如 is-standard 用于挂字标），
  // 不能要求 is-active 紧跟在 guild-mode-chip 后面。
  assert(/class="guild-mode-chip[^"]*is-active/.test(e.host.innerHTML), '选中态应渲染');
  // 筹备中的模式给出提示但不切换
  p.onSelectMode({ currentTarget: { dataset: { key: 'draft' } } });
  assert(p.ui.lobbyMode === 'entertainment', '筹备中模式不可被选中');
  p.onUnload();
  console.log('渲染层 · 大厅常驻模式入口（首屏可见 / 直接切换 / 筹备门禁） OK');
}

console.log('\nALL PREVIEW TESTS PASSED');
process.exit(0);
