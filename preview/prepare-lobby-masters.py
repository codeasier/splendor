#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
大厅素材 v3：恢复正确宽高比，让成品尺寸 == CSS 显示尺寸。

为什么要重做
------------------------------------------------------------------
v2 链路里 `pixelize-lobby.py` 把 5 张大图先 LANCZOS 缩放到 CSS 尺寸、
BOX 降到 1/2 逻辑分辨率、64 色量化、NEAREST 放大回 2px 网格。有效信息量
只剩显示面积的 1/4，且宽高比被改写：

    merchant_hero  401x296 (ar 1.355) -> 168x220 (0.764) -> 253x331
    title_logo     228x151 (ar 1.510) -> 200x114 (1.754) -> 264x132
    standard_art   159x128 (ar 1.242) -> 162x146 (1.110)

商人被横向裁掉 44% 的宽高比，就是「人物狭长」的根因；LOGO 被拉宽 16%。
这属于「降低渲染分辨率 + 放大低清位图 + 非等比拉伸」，任务书明令禁止。

v3 做法（素材包 README 第 5 条）
------------------------------------------------------------------
母版分辨率高于实际显示尺寸，所以把角色 / LOGO 用 **Nearest Neighbor
等比缩小到 CSS 显示尺寸**，成品与显示尺寸严格 1:1：
  - 运行时零插值（浏览器不再对图片做任何缩放）；
  - 宽高比偏差 < 0.1%；
  - 这是「缩小到显示尺寸」，不是 v2 的「降到低分辨率再放大回去」；
  - 中间阶段不做量化、不烤网格，保留母版全部色阶。

其余素材（背景 836x470、模式插画 159x128 / 154x127）在 lobby2/ 里
本来就与母版逐像素相同（无损 P 模式压缩），直接复用，不重复打包。

**不生成任何字标位图**：README 明写「文本与数值由程序渲染」，
v2 的 21 张 txt_*.png 全部下线。

用法： /usr/bin/python3 preview/prepare-lobby-masters.py
产出： ../splendor-assets/lobby2/kit/{merchant_full,logo_full}.png
"""
import io
import os
from PIL import Image, ImageChops

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PACK = os.path.normpath(os.path.join(ROOT, '..', 'tmp', 'rena', 'assets'))
OUT = os.path.normpath(os.path.join(ROOT, '..', 'splendor-assets', 'lobby2'))

# (母版相对路径, 产出相对路径, 母版尺寸, CSS 显示尺寸)
# CSS 显示尺寸与 preview/lobby-pixel.template.wxss 一一对应，
# tests/static.js 7.20 会双向核对，改一处必须改三处。
JOBS = [
    ('character/merchant_hero.png', 'kit/merchant_full.png', (401, 296), (240, 177)),
    ('brand/title_logo.png', 'kit/logo_full.png', (228, 151), (210, 139)),
]


def main():
    if not os.path.isdir(PACK):
        raise SystemExit('找不到素材包母版目录：' + PACK)
    os.makedirs(os.path.join(OUT, 'kit'), exist_ok=True)
    print('%-34s %14s %14s %9s' % ('产出', '母版', '成品=CSS 1:1', '字节'))
    print('-' * 76)
    for src_rel, dst_rel, master_size, display in JOBS:
        src = os.path.join(PACK, src_rel)
        dst = os.path.join(OUT, dst_rel)
        im = Image.open(src).convert('RGBA')
        if im.size != master_size:
            raise SystemExit('母版尺寸与预期不符：%s = %s，预期 %s' % (src_rel, im.size, master_size))

        ar_src = im.width / im.height
        ar_dst = display[0] / display[1]
        if abs(ar_dst / ar_src - 1) > 0.002:
            raise SystemExit('%s 显示尺寸宽高比偏差过大：%.4f vs %.4f' % (dst_rel, ar_dst, ar_src))

        # 等比缩小 + 最近邻：硬边像素不被平滑，且成品与显示尺寸 1:1
        out = im.resize(display, Image.NEAREST)
        out.save(dst, 'PNG', optimize=True, compress_level=9)

        # 逐像素验收：确认落盘的 PNG 与内存中的最近邻结果完全一致
        back = Image.open(dst).convert('RGBA')
        assert back.size == display and ImageChops.difference(out, back).getbbox() is None
        print('%-34s %5dx%-5d %5dx%-5d ar%+.2f%% %8d' % (
            dst_rel, im.width, im.height, display[0], display[1],
            (ar_dst / ar_src - 1) * 100, os.path.getsize(dst)))

    print('-' * 76)
    print('验收通过：%d 张，宽高比偏差 <0.2%%，成品 == CSS 显示尺寸，运行时零插值' % len(JOBS))


if __name__ == '__main__':
    main()
