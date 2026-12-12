'use strict';

/**
 * 一键回归：node tests/run-all.js
 *
 * 先重建矢量美术与浏览器预览页，再检查本次产物的工程体积（单文件 <2MB），
 * 最后依次跑：
 *   静态校验 / 规则引擎 120 局 / 多人房间适配层 / 用户系统与战绩 /
 *   重开投票数据层 / 页面运行时模拟 / H5 预览页渲染与交互。
 * 全部使用工程内的相对路径，不依赖任何临时目录或本机绝对路径。
 */

const { execFileSync } = require('child_process');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');

function run(rel) {
  return execFileSync(process.execPath, [path.join(ROOT, rel)], {
    cwd: ROOT,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe']
  });
}

// 精简脚本是 Python（Pillow 链路的一部分）；Windows 用 python，其余用 python3，
// 也允许用 PYTHON 环境变量指定解释器，保证 Linux / macOS 都能跑。
function runPy(rel) {
  const py = process.env.PYTHON || (process.platform === 'win32' ? 'python' : 'python3');
  return execFileSync(py, [path.join(ROOT, rel)], {
    cwd: ROOT,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe']
  });
}

const steps = [
  ['重建矢量美术', 'preview/art.js'],
  // art.js 会重建 art.wxss 与 theme-*.generated.wxss，必须在构建预览前
  // 重新做一次无损精简，否则主包体积会回弹、产物与源文件不一致。
  ['精简运行时样式（无损）', 'preview/optimize-runtime.py'],
  ['构建浏览器预览', 'preview/build.js'],
  ['工程体积守卫（2MB 上限）', 'tests/size-guard.js'],
  ['静态校验', 'tests/static.js'],
  ['规则引擎 120 局对战', 'tests/engine.js'],
  ['多人模式与房间适配层', 'tests/multiplayer.js'],
  ['多主题选择与房间同步', 'tests/themes.js'],
  ['用户系统与战绩', 'tests/user.js'],
  ['微信登录与账号隔离', 'tests/wechat-login.js'],
  ['好友体系与邀请', 'tests/friend.js'],
  ['局内快捷聊天', 'tests/chat.js'],
  ['天梯榜指标与排名', 'tests/leaderboard.js'],
  ['重开投票数据层', 'tests/reset-vote.js'],
  ['娱乐模式逻辑（增益 / 技能 / 守恒）', 'tests/entertainment.js'],
  ['音效引擎（合成 / 静音 / 释放）', 'tests/sound.js'],
  ['荣誉头像框（uid 匹配 / 降级）', 'tests/honor.js'],
  ['页面运行时模拟', 'tests/page-runtime.js'],
  ['联机并发与回合边界', 'tests/room-runtime.js'],
  ['H5 预览页渲染与交互', 'tests/preview.js']
];

let failed = 0;
steps.forEach(function (step) {
  const label = step[0];
  try {
    const out = (step[1].endsWith('.py') ? runPy(step[1]) : run(step[1]))
      .trim().split('\n');
    const summary = out[out.length - 1] || '';
    console.log('PASS  ' + label + (summary ? '  · ' + summary : ''));
  } catch (e) {
    failed += 1;
    console.error('FAIL  ' + label);
    console.error(((e.stdout || '') + (e.stderr || '')).trim());
  }
});

console.log('');
if (failed > 0) {
  console.error(failed + ' / ' + steps.length + ' 步失败');
  process.exit(1);
}
console.log(steps.length + ' / ' + steps.length + ' 步全部通过');
