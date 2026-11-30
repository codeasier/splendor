#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
把大厅素材内联进 WXSS，供微信小程序运行时使用。

为什么必须内联
------------------------------------------------------------------
小程序 WXSS 的 url() 只能接受网络图片或 base64，**不接受包内本地图片路径**
（微信开放文档 QA：本地资源图片无法通过 WXSS 获取，可使用网络图片、
base64 或 image 标签）。曾经把大厅换成 ../../assets/lobby2/*.png，
H5 预览（浏览器能解析相对路径）看起来完全正常，但小程序端 36 张图
全部静默失效，只剩纯色块和文字 —— 这是本脚本存在的原因。

产物与来源
------------------------------------------------------------------
  模板 : preview/lobby-pixel.template.wxss        （人写的样式，url 用占位路径）
  原始 : ../splendor-assets/lobby2/**            （prepare-lobby-kit.py 的产出）
  PNG  : ../splendor-assets/lobby2-pixel/**      （pixelize-lobby.py 硬化后的成品，本脚本读这里）
  产出 : pages/index/lobby-pixel.generated.wxss  （入库、进包）

  ⚠️ 顺序：prepare-lobby-kit.py -> pixelize-lobby.py -> 本脚本 -> preview/build.js。
     直接内联 lobby2/ 原始成品会丢掉统一像素网格，小程序端会被插值放大成糊图。

PNG 保留在工程外有两个原因：一是编译器会扫描工程目录，二进制与 base64
同时存在会被双重计费，直接顶破 2MiB 主包上限；二是它们只是可再生的
中间素材，运行时不需要。

编码前会做一次「像素级无损」的调色板转换：把 RGBA 图换成 P 模式 +
单透明索引，颜色表逐色精确重建（不量化、不抖动）。转换后逐像素比对
RGB 与 alpha，有任何差异就回退原字节。kit 里的 logo / 商人立绘能省
约 35KB，且画面 100% 不变。

用法： /usr/bin/python3 preview/build-lobby-inline.py
"""
import base64
import hashlib
import io
import os
import re
import sys
from PIL import Image

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.path.normpath(os.path.join(ROOT, '..', 'splendor-assets', 'lobby2-pixel'))
TEMPLATE = os.path.join(ROOT, 'preview', 'lobby-pixel.template.wxss')
OUT = os.path.join(ROOT, 'pages', 'index', 'lobby-pixel.generated.wxss')

URL_RE = re.compile(r'url\(("|\')(\.\./\.\./assets/lobby2/[^"\']+)\1\)')


def lossless_palette(data):
    """RGBA -> P（精确调色板 + 单透明索引）。返回 (bytes, 颜色数) 或 None。"""
    im = Image.open(io.BytesIO(data)).convert('RGBA')
    pixels = list(im.getdata())
    colors = {}                       # (r,g,b) -> 索引；0 保留给透明
    indices = bytearray(len(pixels))
    for i, (r, g, b, a) in enumerate(pixels):
        if a <= 96:
            indices[i] = 0
            continue
        key = (r, g, b)
        if key not in colors:
            if len(colors) >= 255:
                return None           # 超过 255 色，放弃转换
            colors[key] = len(colors) + 1
        indices[i] = colors[key]

    palette = bytearray((0, 0, 0))
    for rgb in colors:
        palette.extend(rgb)
    palette.extend(bytes(768 - len(palette)))

    out = Image.frombytes('P', im.size, bytes(indices))
    out.putpalette(bytes(palette))
    buf = io.BytesIO()
    out.save(buf, 'PNG', optimize=True, compress_level=9, transparency=0)
    encoded = buf.getvalue()

    # 逐像素验收：不透明像素 RGB 必须一致，透明判定必须一致
    back = Image.open(io.BytesIO(encoded)).convert('RGBA')
    for (r1, g1, b1, a1), (r2, g2, b2, a2) in zip(pixels, back.getdata()):
        if (a1 > 96) != (a2 > 96):
            return None
        if a1 > 96 and (r1, g1, b1) != (r2, g2, b2):
            return None
    return encoded, len(colors)


def main():
    if not os.path.isdir(SRC):
        sys.exit('找不到大厅素材目录：' + SRC)
    template_bytes = open(TEMPLATE, 'rb').read()
    template = template_bytes.decode('utf-8')
    template_sha = hashlib.sha256(template_bytes).hexdigest()
    refs = URL_RE.findall(template)
    if not refs:
        sys.exit('模板里没有待内联的本地图片引用，脚本或模板可能已被改坏')

    cache = {}
    report = []

    def inline(match):
        rel = match.group(2).replace('../../assets/lobby2/', '')
        path = os.path.join(SRC, rel)
        if not os.path.isfile(path):
            sys.exit('素材缺失：' + path)
        if rel not in cache:
            raw = open(path, 'rb').read()
            converted = lossless_palette(raw)
            if converted and len(converted[0]) < len(raw):
                data, colors = converted
                note = 'P%d 无损' % colors
            else:
                data, note = raw, '原 PNG'
            b64 = base64.b64encode(data).decode('ascii')
            cache[rel] = 'url("data:image/png;base64,%s")' % b64
            report.append((rel, len(raw), len(data), len(b64), note))
        return cache[rel]

    css = URL_RE.sub(inline, template)
    if URL_RE.search(css):
        sys.exit('仍有未内联的本地路径')

    header = (
        '/* 由 preview/build-lobby-inline.py 生成，请勿手工编辑。\n'
        '   模板：preview/lobby-pixel.template.wxss\n'
        '   模板 SHA256：' + template_sha + '\n'
        '   原因：小程序 WXSS 不支持 url() 引用包内本地图片，必须内联 base64。\n'
        '   改了模板必须重跑本脚本，tests/static.js 7.19 会核对这个哈希。 */\n'
    )
    open(OUT, 'w', encoding='utf-8').write(header + css)

    print('%-42s %9s %9s %9s  %s' % ('素材', '原始', '编码后', 'base64', '方式'))
    for rel, raw, data, b64, note in sorted(report):
        print('%-42s %9d %9d %9d  %s' % (rel, raw, data, b64, note))
    print('-' * 88)
    print('唯一素材 %d 张，引用 %d 处' % (len(report), len(refs)))
    print('二进制合计 %.1fKB -> %.1fKB，base64 %.1fKB' % (
        sum(r[1] for r in report) / 1024,
        sum(r[2] for r in report) / 1024,
        sum(r[3] for r in report) / 1024))
    print('生成 %s：%.1fKB' % (os.path.relpath(OUT, ROOT), os.path.getsize(OUT) / 1024))


if __name__ == '__main__':
    main()
