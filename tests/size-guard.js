'use strict';

/**
 * 工程体积守卫：node tests/size-guard.js
 * ------------------------------------------------------------------
 * 小程序预览编译器与上传链路会扫描工程目录并拒绝单个 >2MB 的文件。
 * 素材流水线历史上曾把 13MB 总览 PNG、11MB 打印 PDF 写进 assets/out/，
 * 导致预览编译失败且改动被 .gitignore 掩盖（git status 完全干净）。
 *
 * 现在可再生素材统一放在工程外的 ../splendor-assets/ 与
 * ../splendor-assets-preview/；本守卫在重建后检查实际产物，防止再次复发。
 *
 * 校验：工程内单文件或原生运行文件合计 >2MiB 即失败。
 * 排除 .git / .workbuddy。
 *
 * ⚠️ assets/ 的处理（第七十七轮调整 / 第八十轮修正）
 * ------------------------------------------------------------------
 * 历史上 assets/ 是「素材中间产物」的落脚点（13MB 总览图、11MB PDF），
 * 一律禁止是对的。第七十七轮曾把大厅 PNG 放进工程内、让 WXSS 用
 * url() 引用 —— 那是错的：小程序 WXSS 不接受包内本地图片路径，
 * 这些图在小程序端全部静默失效，而 H5 预览的浏览器能解析相对路径，
 * 所以错误一直没被发现。
 *
 * 现在大厅素材已由 preview/build-lobby-inline.py 内联成 base64，写进
 * pages/index/lobby-pixel.generated.wxss；成品 PNG 移到工程外的
 * ../splendor-assets/lobby2/，避免二进制与 base64 双重计费顶破 2MiB。
 * 工程内 assets/ 不应再出现运行时图片，下面的体积判定与
 * runtimeBytes 计入逻辑保留，专门用来拦「中间产物回流」。
 *
 * ⚠️ 不排除 node_modules：平台预览编译器直接扫目录树，不读 .gitignore，
 * 也不读 packOptions.ignore。云 SDK 已装进工程，必须让守卫用与预览编译器
 * 相同的口径扫描，才能提前拦住「被忽略的大文件导致预览失败」这类问题。
 */

const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const LIMIT = 2 * 1024 * 1024;
const SKIP_DIRS = ['.git', '.workbuddy', '.agents', '.worktrees'];

const oversized = [];
let total = 0;
let runtimeBytes = 0;
// assets/ 单独累计：既用于「是否回流了中间产物」的体积判定，也计入主包预算
let assetsBytes = 0;
/**
 * assets/ 体积上限。运行时图片（大厅背景、模式插画、UI 九宫格）本身就占 100KB 上下，
 * 给到 400KB 足够容纳未来两三个主题的图片；超过这个量级基本可以断定是把
 * 未压缩母版或中间产物塞回来了。
 */
const ASSETS_LIMIT = 400 * 1024;

function walk(dir) {
  fs.readdirSync(dir, { withFileTypes: true }).forEach(function (entry) {
    if (SKIP_DIRS.indexOf(entry.name) >= 0) return;
    const abs = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walk(abs);
    } else if (entry.isFile()) {
      const size = fs.statSync(abs).size;
      total += size;
      const rel = path.relative(ROOT, abs).split(path.sep).join('/');
      // assets/ 必须计入：它是真实会打进小程序的运行时图片（大厅背景等）
      if (/^(pages\/|utils\/|assets\/|app\.(js|json|wxss)$|sitemap\.json$)/.test(rel)) runtimeBytes += size;
      if (/^assets\//.test(rel)) assetsBytes += size;
      if (size > LIMIT) oversized.push({ rel: path.relative(ROOT, abs), size: size });
    }
  });
}
walk(ROOT);

const problems = [];
oversized.forEach(function (f) {
  problems.push('  - ' + f.rel + '  ' + (f.size / 1024 / 1024).toFixed(1) + 'MB（超过 2MB 上限）');
});
// assets/ 不再一律禁止（历史上放过运行时图片），改为体积判定；现在运行时图片已内联，这里只防回流
if (assetsBytes > ASSETS_LIMIT) {
  problems.push('  - assets/ 合计 ' + (assetsBytes / 1024).toFixed(1) + 'KB，超过 '
    + (ASSETS_LIMIT / 1024) + 'KB 上限（是否把未压缩母版或中间产物放回来了？）');
}
if (runtimeBytes > LIMIT) {
  problems.push('  - 原生运行文件合计 ' + (runtimeBytes / 1024).toFixed(1) + 'KB（超过主包 2MiB 预算）');
}

if (problems.length) {
  console.error('FAIL  工程体积守卫：');
  console.error(problems.join('\n'));
  process.exit(1);
}

console.log('单文件均 < 2MB，工程合计 ' + (total / 1024 / 1024).toFixed(1) + 'MB，素材目录在工程外');
console.log('原生运行文件合计 ' + (runtimeBytes / 1024).toFixed(1) + 'KB（不含预览、测试和文档）');
