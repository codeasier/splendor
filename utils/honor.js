'use strict';

/**
 * 荣誉名册 —— 给特定玩家挂头像框。
 *
 * 设计要点（第七十三轮）：
 *   1. **优先按 uid 匹配**。uid 稳定且唯一，改昵称、改头像都不影响；
 *      按昵称匹配会被「改个名就规避」和「两人重名」两个问题同时击穿。
 *   2. **纯本地配置，不读云端**。头像框是运营层面的荣誉，不需要同步请求，
 *      也不该让玩家通过改自己的云端资料伪造。
 *   3. **未命中静默降级**。名册里没有的人返回 null，调用方按普通样式渲染，
 *      绝不能因为名册缺项让页面报错。
 *
 * 两种名册（按优先级从高到低）：
 *   HONORS_BY_UID      —— 正式做法。uid 形如 `wx:AbCdEf123`，改昵称照样生效
 *   HONORS_BY_NICKNAME —— 临时兜底。只给「还没拿到 uid」的情况用，
 *                          **一旦玩家改昵称就会失效**，所以有条件就该迁到上表
 *
 * 注意 uid 只在当前小程序内有效，不是微信号，也无法反查真实身份。
 */

/**
 * 头像框样式定义。新增框只需在这里加一项 + 在 index.wxss 里补对应 class。
 * tone 决定视觉语言：
 *   gold    —— 运营荣誉（初代、冠军）
 *   jade    —— 成就（长期玩家、收藏家）
 *   violet  —— 特殊身份（内测、共创）
 *   clown   —— 专属定制框（位图渲染，中心挖空 PNG 叠加，见 .avatar-frame-clown）
 */
const FRAMES = {
  /* 初代：项目最早的参与者，暗金细边，低调但认得出 */
  founder: { tone: 'gold', label: '初代' },
  /* 冠军：赛季第一，亮金 + 光晕 */
  champion: { tone: 'gold', label: '冠军' },
  /* 元老：陪伴很久，青玉色 */
  veteran: { tone: 'jade', label: '元老' },
  /* 共创：参与设计/反馈，紫罗兰 */
  creator: { tone: 'violet', label: '共创' },
  /* 初代专属定制框：小丑条纹相框（位图，中心挖空） */
  jester: { tone: 'clown', label: '初代' }
};

/**
 * 正式名册：uid → 头像框 id。
 * uid 取自 splendor_players.uid，形如 `wx:AbCdEf123`。
 * 加人时从这里加 —— 玩家改昵称、改头像都不影响。
 */
const HONORS_BY_UID = {
  /* 宝石之王初代目：专属小丑相框。按 uid 绑定，
     改昵称 / 改头像 / 换设备都不影响。 */
  'wx:on29V439CtPAzuw1Nh0awCmTnVUk': 'jester'
};

/**
 * 兜底名册：昵称 → 头像框 id。
 *
 * ⚠️ 明确限制：**玩家改昵称后就匹配不到了**，与「改昵称也生效」的要求相悖。
 * 正式发框一律走 HONORS_BY_UID；此表只在「确实拿不到 uid」的临时场景下用。
 * 目前为空 —— 唯一需要配的人已迁入 uid 表。
 */
const HONORS_BY_NICKNAME = {};

/**
 * 解析头像框。
 *
 * 查找顺序：uid 命中优先 → 再退回昵称。
 * 一旦玩家有 uid 且已在正式名册里登记，改昵称不会影响结果。
 *
 * @param {string} uid      玩家 uid（可能为空，未登录时是设备随机串）
 * @param {string} nickname 当前昵称（仅作兜底）
 * @returns {string|null}  头像框 id，未命中返回 null
 */
function resolveFrame(uid, nickname) {
  const id = String(uid || '').trim();
  if (id && Object.prototype.hasOwnProperty.call(HONORS_BY_UID, id)) {
    return HONORS_BY_UID[id] || null;
  }
  const name = String(nickname || '').trim();
  if (name && Object.prototype.hasOwnProperty.call(HONORS_BY_NICKNAME, name)) {
    return HONORS_BY_NICKNAME[name] || null;
  }
  return null;
}

/**
 * 取头像框的样式类名。未命中返回空串 —— 直接拼进 class 不会产生副作用。
 * @returns {string} 形如 'avatar-frame avatar-frame-gold'
 */
function frameClass(frameId) {
  const def = FRAMES[frameId];
  if (!def) return '';
  return 'avatar-frame avatar-frame-' + def.tone;
}

/** 头像框的中文标签，用于详情弹层显示「初代」这类说明 */
function frameLabel(frameId) {
  const def = FRAMES[frameId];
  return def ? def.label : '';
}

module.exports = {
  FRAMES: FRAMES,
  HONORS_BY_UID: HONORS_BY_UID,
  HONORS_BY_NICKNAME: HONORS_BY_NICKNAME,
  resolveFrame: resolveFrame,
  frameClass: frameClass,
  frameLabel: frameLabel
};
