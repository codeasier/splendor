'use strict';

/**
 * 局内快捷聊天：斗地主式预设短语 + 互动表情。
 *
 * 纯本地，不落库（重要）
 * ------------------------------------------------------------------
 * 聊天只在各端本地渲染：发出去的快捷语/表情只有自己看得到气泡与动画，
 * 机器人照常在本地回应。不再写云端、不再轮询拉取、不做跨设备同步。
 *
 * 曾经有过一条云端通道（splendor_chat 表 + 1.5s 轮询），已按用户决定移除：
 *   1) 收益与成本不匹配 —— 气泡寿命只有 2.8s、拉取窗口 60s，却为每条消息
 *      做一次 upsert；
 *   2) 全项目没有任何清理机制 —— WINDOW_MS 只过滤查询结果，行会永久留存，
 *      长期运行表持续膨胀；
 *   3) 隐私 —— from_uid + from_name + target_seat 组合可还原「谁在何时对
 *      谁发了什么」，属于社交行为数据，没有删除机制就是隐患。
 * 若将来要恢复联机聊天，正确做法是走实时通道（WebSocket / 实时数据库推送），
 * 且必须配套到期清理，而不是继续往业务表里堆。
 *
 * 为什么不开放自由输入
 * ------------------------------------------------------------------
 * 审核合规要求「用户可发布违规信息」必须接入内容安全检测（msgSecCheck），
 * 而本项目没有云函数 / 自建服务端，前端拿不到可用的调用通道。所有可发送
 * 的内容都从下面两张白名单出，客户端伪造 id 也只会拿到预设文案，从根上
 * 规避 UGC 风险。（平台规则以微信官方最新审核规范为准）
 *
 * 表情用系统 emoji 字体渲染，不引图片、不动 art.wxss 与包体积。
 */

// 依赖必须在模块顶部 require：写在 module.exports 之后虽然在本文件里能跑通
// （函数调用时才解析 Nick），但 H5 预览的 __def 是立即执行，模块末尾的
// require 一旦被后续改动挪位就会变成 module not found。
const Nick = require('./nickname.js');
const BUBBLE_TTL_MS = 2800;   // 气泡停留时长
const FLY_TTL_MS = 1600;      // 大表情飞入动画时长（旧版全屏效果，保留兼容）
const PROJECTILE_TTL_MS = 1500; // 定向表情飞行 + 命中动画时长
const MAX_LOCAL = 24;         // 本机消息队列上限

/* 切换防误触：面板换一批内容后，短时间内不接收点选。
 * ------------------------------------------------------------------
 * 真机上「想切 tab，结果发出去一条快捷语」「刚点完表情，第二下就投给了
 * 某个玩家」都是同一个原因：新内容在手指抬起前就长到了指尖下。
 * 两道短缓冲比让用户「点准一点」更可靠：
 *   TAB_DWELL_MS    — 切 tab 后，忽略内容区的点选（tab 本身已加大热区）
 *   TARGET_DWELL_MS — 进入「选目标」后，忽略目标点选（防止连点直接投出去）
 * 320ms 小于人的连点间隔上限（约 300~400ms），正常操作感知不到，
 * 但足以跨过「内容替换 → 重新渲染」这段窗口。 */
const TAB_DWELL_MS = 220;
const TARGET_DWELL_MS = 320;

/* 常用短语：语气偏娱乐，不含挑衅 / 诱导分享 / 博彩暗示 */
const QUICK_TEXTS = [
  { id: 't1', text: '快点吧，等到花儿都谢了' },
  { id: 't2', text: '你的牌打得也太好了' },
  { id: 't3', text: '这波稳了，别急' },
  { id: 't4', text: '哎呀，手气不错' },
  { id: 't5', text: '承让承让' },
  { id: 't6', text: '再来一局，我还没打够' },
  { id: 't7', text: '别催，容我想想' },
  { id: 't8', text: '好牌！佩服' }
];

/* 互动表情：icon 由系统字体画，tone 决定动画类型。
 * aim='throw' 是投掷类（西红柿 / 鸡蛋 / 砖 / 炸弹），要飞到目标头像上砸开；
 * aim='gift' 是递送类（茶 / 花 / 鼓掌…），飘到目标头像外圈亮一下。
 * 两类都必须选一名目标玩家，不允许「对着空气发」。 */
const QUICK_EMOJIS = [
  { id: 'e1', icon: '🍵', label: '递茶', tone: 'tea', aim: 'gift' },
  { id: 'e2', icon: '🌹', label: '送花', tone: 'rose', aim: 'gift' },
  { id: 'e3', icon: '💣', label: '炸弹', tone: 'boom', aim: 'throw' },
  { id: 'e4', icon: '🧱', label: '拍砖', tone: 'brick', aim: 'throw' },
  { id: 'e5', icon: '👏', label: '鼓掌', tone: 'clap', aim: 'gift' },
  { id: 'e6', icon: '😂', label: '大笑', tone: 'laugh', aim: 'gift' },
  { id: 'e7', icon: '😭', label: '哭哭', tone: 'cry', aim: 'gift' },
  { id: 'e8', icon: '🥚', label: '扔鸡蛋', tone: 'egg', aim: 'throw' },
  { id: 'e9', icon: '🍅', label: '扔西红柿', tone: 'tomato', aim: 'throw' }
];

/* tone → aim 的唯一映射。云端消息只存 tone（白名单字段），
 * 播放端据此还原动画类型，不信任客户端自报的 aim。 */
const THROW_TONES = ['boom', 'brick', 'egg', 'tomato'];
function aimFor(tone) {
  return THROW_TONES.indexOf(tone) >= 0 ? 'throw' : 'gift';
}

/* 人机局里机器人的回应池，确定性轮转，测试可复现 */
const BOT_REPLIES = ['e1', 'e5', 'e6', 'e2'];

function makeId() {
  return Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8);
}

/** 唯一的发送白名单校验入口：非法 kind / id 一律拒绝，不拼任何用户字符串 */
function findPreset(kind, id) {
  const src = kind === 'emoji' ? QUICK_EMOJIS : (kind === 'text' ? QUICK_TEXTS : null);
  if (!src) return null;
  for (let i = 0; i < src.length; i++) if (src[i].id === id) return src[i];
  return null;
}

/**
 * targetSeat 是「这条表情投给谁」的全局席位号；-1 表示无目标（快捷语、
 * 或旧版机器人回应）。只有 emoji 才需要目标，且由页面在发送前校验合法性。
 */
function makeMessage(roomCode, seat, uid, name, kind, preset, at, targetSeat) {
  const ts = typeof at === 'number' ? at : Date.now();
  const tone = kind === 'emoji' ? preset.tone : '';
  const ts2 = (typeof targetSeat === 'number' && isFinite(targetSeat))
    ? Math.floor(targetSeat) : -1;
  return {
    id: makeId(),
    roomCode: roomCode || '',
    seat: Number(seat) || 0,
    uid: uid || '',
    // 聊天昵称与局内快捷聊天共用一个显示名，统一在这里过滤
    name: Nick.maskName(String(name || '').slice(0, 12)),
    kind: kind,
    text: kind === 'text' ? preset.text : '',
    icon: kind === 'emoji' ? preset.icon : '',
    label: kind === 'emoji' ? preset.label : '',
    tone: tone,
    aim: kind === 'emoji' ? aimFor(tone) : '',
    targetSeat: ts2,
    at: ts,
    iso: new Date(ts).toISOString()
  };
}

/**
 * 本机队列裁剪：按条数截断，防止一局下来无限增长。
 *
 * 注意：这里不再按时间窗口过滤。原来的 60s 窗口是为云端拉取设计的，
 * 本地队列跟着用会误伤 —— 一局打超过 60 秒后，早先的消息会被静默丢掉，
 * 虽然气泡早就过期了，但本地队列留着它们没有任何成本。
 */
function trim(messages) {
  const out = (messages || []).filter(function (m) { return !!m; });
  return out.length > MAX_LOCAL ? out.slice(-MAX_LOCAL) : out;
}

/**
 * 聊天气泡视图模型。
 * 同一席位只显示最新一条：连点表情时不能把自己刷成一屏气泡。
 * 最多 3 条，且全部 pointer-events:none，绝不拦截牌桌操作。
 */
function chatVM(messages, mySeat, now, panelOpen, tab, opts) {
  const o = opts || {};
  const t = typeof now === 'number' ? now : Date.now();
  // 防误触窗口：now 与最近一次切换时刻的差值小于阈值时，内容区暂时不接收点选。
  // 判定放在 VM 里（而不是页面的事件里），H5 预览与真机走同一份逻辑。
  const tabLocked = typeof o.tabSwitchAt === 'number' && (t - o.tabSwitchAt) < TAB_DWELL_MS;
  const targetLocked = typeof o.pendingAt === 'number' && (t - o.pendingAt) < TARGET_DWELL_MS;
  // 气泡里的号位必须跟牌桌同一套编号：本局 1 号位由 startSeat 随机抽出，
  // 沿数组索引顺延。没传锚点（老调用 / 非牌桌屏）时退回原来的 index+1。
  function seatNo(i) {
    const n = Number(o.playerCount) || 0;
    if (!n || typeof o.seatStart !== 'number') return Number(i) + 1;
    return ((Number(i) - o.seatStart) % n + n) % n + 1;
  }
  const sorted = (messages || []).slice().sort(function (a, b) { return a.at - b.at; });
  const seen = {};
  const bubbles = [];
  for (let i = sorted.length - 1; i >= 0; i--) {
    const m = sorted[i];
    if (!m || t - m.at > BUBBLE_TTL_MS) continue;
    if (seen[m.seat]) continue;
    seen[m.seat] = true;
    bubbles.unshift({
      id: m.id,
      seat: m.seat,
      seatLabel: seatNo(m.seat) + ' 号位',
      name: Nick.maskName(m.name) || (seatNo(m.seat) + ' 号位'),
      mine: m.seat === mySeat,
      text: m.kind === 'emoji' ? (m.label || '') : m.text,
      icon: m.kind === 'emoji' ? m.icon : '',
      isEmoji: m.kind === 'emoji',
      tone: m.tone || '',
      targetLabel: (typeof m.targetSeat === 'number' && m.targetSeat >= 0)
        ? ('→ ' + seatNo(m.targetSeat) + ' 号位') : ''
    });
    if (bubbles.length >= 3) break;
  }
  const isEmoji = tab === 'emoji';
  // 表情必须两步：先挑表情，再挑目标玩家。isPick / isTarget 是互斥布尔，
  // WXML 用它们做 wx:if，不能用字符串比较（H5 预览编译器不支持）。
  const pending = (isEmoji && o.pendingEmoji) ? o.pendingEmoji : null;
  const isTarget = !!pending;
  return {
    open: !!panelOpen,
    tab: isEmoji ? 'emoji' : 'text',
    isText: !isEmoji,
    isEmoji: isEmoji,
    isPick: !isTarget,
    isTarget: isTarget,
    pending: pending,
    // 两个防误触锁分别门禁「内容区点选」与「目标点选」，
    // WXML 用它加 is-locked 类做半透明提示（可选），事件里用它短路
    tabLocked: tabLocked,
    targetLocked: targetLocked,
    texts: QUICK_TEXTS,
    emojis: QUICK_EMOJIS,
    targets: o.targets || [],
    bubbles: bubbles,
    flyList: [],
    projectiles: o.projectiles || []
  };
}

module.exports = {
  BUBBLE_TTL_MS: BUBBLE_TTL_MS,
  FLY_TTL_MS: FLY_TTL_MS,
  PROJECTILE_TTL_MS: PROJECTILE_TTL_MS,
  MAX_LOCAL: MAX_LOCAL,
  TAB_DWELL_MS: TAB_DWELL_MS,
  TARGET_DWELL_MS: TARGET_DWELL_MS,
  QUICK_TEXTS: QUICK_TEXTS,
  QUICK_EMOJIS: QUICK_EMOJIS,
  BOT_REPLIES: BOT_REPLIES,
  makeId: makeId,
  findPreset: findPreset,
  aimFor: aimFor,
  makeMessage: makeMessage,
  trim: trim,
  chatVM: chatVM
};
