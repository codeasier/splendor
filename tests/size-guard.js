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
 * ⚠️ assets/ 的处理（第七十七轮调整）
 * ------------------------------------------------------------------
 * 历史上 assets/ 是「素材中间产物」的落脚点（13MB 总览图、11MB PDF），
 * 一律禁止是对的。但从第七十七轮起，大厅改成像素素材包驱动，
 * **小程序的图片必须放在工程内才能被打包**（微信无法引用工程外文件），
 * 所以 assets/lobby/ 是运行时必需资源，不能一律禁止。
 *
 * 判定改为按体积：assets/ 合计超过 ASSETS_LIMIT 才报错。这样既保留
 * 「防止中间产物回流」的原始意图，又允许必要的小图。
 * assets/ 同时计入 runtimeBytes —— 否则加了图片包体仍显示「很空」，
 * 守卫会失去意义。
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
// assets/ 不再一律禁止（运行时图片必须留在工程内才能打包），改为体积判定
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
