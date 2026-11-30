#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
大厅位图的「像素网格硬化」——让像素风不依赖运行时插值。

问题
------------------------------------------------------------------
素材包 README 第 5 条要求「按实际显示尺寸选择整数缩放」，但早期为了
省体积，大图成品都做得比 CSS 显示尺寸小：

    bg/hall.png              836x470  -> 显示 1080x560  (放大 1.29x)
    kit/merchant_168x220.png 168x220  -> 显示  253x331  (放大 1.51x)
    kit/logo_200x114.png     200x114  -> 显示  264x132  (放大 1.32x)
    mode/standard.png        159x128  -> 显示  162x146  (放大 1.02x)

放大这一步在浏览器/小程序里是平滑插值，硬边像素块被抹成渐变 —— 这就是
「像素风被削弱」的直接原因。image-rendering:pixelated 只在 H5 生效，
小程序 WXSS 不保证支持，不能当作依赖。

做法
------------------------------------------------------------------
1. 把大图重采样到 **CSS 实际显示尺寸**（1:1，运行时不再缩放）；
2. 在该尺寸上烤进统一 **2px 网格**：BOX 降采样到 1/2 逻辑分辨率
   -> 有限色板量化 -> NEAREST 放大回原尺寸，得到 2x2 硬色块；
3. 9-slice 小件（卡片/面板/按钮/框架条）和小图标不变：它们本来就是
   1px 颗粒的硬边像素画，且 1px 金线经不起降采样。

这样画面在 H5 与小程序端看到的是同一批像素，且大片同色块让 PNG
压缩率显著提高，通常比原图更小。

链路（顺序不能乱）
------------------------------------------------------------------
  preview/prepare-lobby-kit.py      素材包 -> ../splendor-assets/lobby2/**
  preview/pixelize-lobby.py          lobby2/** -> lobby2-pixel/**  （本脚本）
  preview/build-lobby-inline.py      lobby2-pixel/** -> generated.wxss
  node preview/build.js              重建 H5 预览

用法： /usr/bin/python3 preview/pixelize-lobby.py
"""
import os
import shutil
from PIL import Image

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.path.normpath(os.path.join(ROOT, '..', 'splendor-assets', 'lobby2'))
OUT = os.path.normpath(os.path.join(ROOT, '..', 'splendor-assets', 'lobby2-pixel'))

# 逻辑路径 -> (目标宽, 目标高, 网格边长, 铺放方式)
# 目标尺寸必须与 preview/lobby-pixel.template.wxss 的显示尺寸一致；
# 改了 CSS 尺寸要同步改这里，tests/static.js 7.20 会核对。
TARGETS = {
    'bg/hall.png':                (1080, 560, 2, 'cover'),    # .guild-scenery
    'kit/merchant_168x220.png':   (253, 331, 2, 'stretch'),   # .home-screen::before
    'kit/logo_200x114.png':       (264, 132, 2, 'stretch'),   # .guild-brand-title
    'mode/standard.png':          (162, 146, 2, 'stretch'),   # .guild-mode-scene
    'mode/entertain.png':         (162, 146, 2, 'stretch'),
}


def fit(im, w, h, mode):
    """按 CSS 的 background-size 语义铺到目标尺寸。"""
    im = im.convert('RGBA')
    if mode == 'cover':
        scale = max(w / im.width, h / im.height)
        nw, nh = round(im.width * scale), round(im.height * scale)
        big = im.resize((nw, nh), Image.LANCZOS)
        left, top = (nw - w) // 2, (nh - h) // 2
        return big.crop((left, top, left + w, top + h))
    return im.resize((w, h), Image.LANCZOS)


def quantize(im, colors=64):
    """有限色板 + alpha 二值化，去掉渐变中间色。"""
    rgba = im.convert('RGBA')
    rgb = rgba.convert('RGB').quantize(colors=colors, method=Image.FASTOCTREE).convert('RGB')
    alpha = rgba.getchannel('A').point(lambda a: 255 if a > 96 else 0)
    rgb.putalpha(alpha)
    return rgb


def pixelize(im, w, h, k, mode):
    base = fit(im, w, h, mode)
    lw, lh = (w + k - 1) // k, (h + k - 1) // k
    logical = quantize(base.resize((lw, lh), Image.BOX))
    # 先放大到完整的 k 倍网格再裁边：目标宽高是奇数时（如 253x331），
    # 直接 resize 会让最后一列/行错位，破坏 2x2 对齐。
    grid = logical.resize((lw * k, lh * k), Image.NEAREST)
    return grid.crop((0, 0, w, h))


def block_ratio(im):
    """2x2 完全同色块占比，用来验收硬网格确实烤进去了。"""
    im = im.convert('RGB')
    w, h = im.width // 2 * 2, im.height // 2 * 2
    px = im.load()
    same = total = 0
    for y in range(0, h, 2):
        for x in range(0, w, 2):
            a = px[x, y]
            if a == px[x + 1, y] == px[x, y + 1] == px[x + 1, y + 1]:
                same += 1
            total += 1
    return 100.0 * same / total


def main():
    if not os.path.isdir(SRC):
        raise SystemExit('找不到原始素材目录：' + SRC)
    if os.path.isdir(OUT):
        shutil.rmtree(OUT)

    copied = 0
    print('%-40s %14s %9s %9s %8s' % ('素材', '尺寸', '原字节', '新字节', '2x2块率'))
    print('-' * 88)
    for root, _, files in os.walk(SRC):
        for name in sorted(files):
            if not name.lower().endswith('.png'):
                continue
            src_path = os.path.join(root, name)
            rel = os.path.relpath(src_path, SRC).replace(os.sep, '/')
            dst_path = os.path.join(OUT, *rel.split('/'))
            os.makedirs(os.path.dirname(dst_path), exist_ok=True)
            raw = open(src_path, 'rb').read()

            if rel in TARGETS:
                w, h, k, mode = TARGETS[rel]
                im = pixelize(Image.open(src_path), w, h, k, mode)
                im.save(dst_path, 'PNG', optimize=True, compress_level=9)
                ratio = block_ratio(im)
                print('%-40s %14s %9d %9d %7.1f%%' % (
                    rel, '%dx%d k=%d' % (w, h, k), len(raw),
                    os.path.getsize(dst_path), ratio))
            else:
                shutil.copyfile(src_path, dst_path)
                copied += 1

    total_src = sum(os.path.getsize(os.path.join(r, f))
                    for r, _, fs in os.walk(SRC) for f in fs)
    total_dst = sum(os.path.getsize(os.path.join(r, f))
                    for r, _, fs in os.walk(OUT) for f in fs)
    print('-' * 88)
    print('硬化 %d 张，原样复制 %d 张；合计 %.1fKB -> %.1fKB (%+.1fKB)' % (
        len(TARGETS), copied, total_src / 1024, total_dst / 1024,
        (total_dst - total_src) / 1024))


if __name__ == '__main__':
    main()
