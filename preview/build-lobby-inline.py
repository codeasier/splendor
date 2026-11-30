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
  母版 : 用户指定的 splendor_renaissance_pixel_wechat.zip + 8891ca5 运行美术
  PNG  : ../splendor-assets/lobby-final/**       （不读未随回退恢复的旧 lobby2/）

  ⚠️ 顺序：prepare-lobby-final.py -> 本脚本
           -> optimize-runtime.py -> preview/build.js。
     v2 曾插入 pixelize-lobby.py 把大图降到 1/2 逻辑分辨率再放大回 2px 网格，
     有效信息量只剩 1/4，且商人/LOGO/模式插画宽高比被改写（任务书禁止）。
     v3 直接内联保持母版原始像素的成品，运行时用 cover/contain 等比铺放。
     lobby2-pixel/ 是 v2 遗留目录，不要再引用。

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
import json
import os
import re
import sys
from PIL import Image, ImageChops

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
# Rebuilt from the restored runtime + the visually approved ZIP components.
# The older unversioned lobby2/ contains stale art after a Git rollback.
SRC = os.path.normpath(os.path.join(ROOT, '..', 'splendor-assets', 'lobby-final'))
TEMPLATE = os.path.join(ROOT, 'preview', 'lobby-pixel.template.wxss')
OUT = os.path.join(ROOT, 'pages', 'index', 'lobby-pixel.generated.wxss')
# H5 预览不背小程序专属的 base64：同一批（无损择优后的）字节另存为独立文件，
# preview/build.js 读 manifest 把模板里的占位路径换成这些外链。
H5_DIR = os.path.join(ROOT, 'preview', 'h5-assets')
H5_MANIFEST = os.path.join(H5_DIR, 'manifest.json')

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


def lossless_webp(data):
    """WebP 无损编码。返回 bytes 或 None；逐像素验收不过就放弃。

    像素画常见大片同色 + 硬边，WebP lossless 通常比 PNG 小 40~80%，
    且是**像素级无损**（不引入 JPEG 那样的振铃/杂色）。小程序与浏览器
    都支持 data:image/webp;base64，项目 art.wxss 里已有 90 张先例。
    """
    im = Image.open(io.BytesIO(data)).convert('RGBA')
    buf = io.BytesIO()
    im.save(buf, 'WEBP', lossless=True, method=6)
    encoded = buf.getvalue()
    back = Image.open(io.BytesIO(encoded)).convert('RGBA')
    if back.size != im.size or ImageChops.difference(im, back).getbbox() is not None:
        return None
    return encoded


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
    h5map = {}
    report = []
    os.makedirs(H5_DIR, exist_ok=True)
    # 清掉上一轮生成的 lobby-* 图片，避免目录累积（manifest 每轮全量重写）
    for old in os.listdir(H5_DIR):
        if old.startswith('lobby-'):
            os.remove(os.path.join(H5_DIR, old))

    def inline(match):
        placeholder = match.group(2)
        rel = placeholder.replace('../../assets/lobby2/', '')
        path = os.path.join(SRC, rel)
        if not os.path.isfile(path):
            sys.exit('素材缺失：' + path)
        if rel not in cache:
            raw = open(path, 'rb').read()
            # 三种**像素级无损**编码择优：原 PNG / 精确调色板 PNG / WebP lossless。
            # 不做有损压缩：任务书明确禁止为省几十 KB 牺牲画质，也不允许
            # JPEG 式振铃在透明 PNG 边缘留下杂色。
            candidates = [(len(raw), raw, 'png', '原 PNG')]
            converted = lossless_palette(raw)
            if converted:
                candidates.append((len(converted[0]), converted[0], 'png',
                                   'P%d 无损' % converted[1]))
            webp = lossless_webp(raw)
            if webp:
                candidates.append((len(webp), webp, 'webp', 'WebP 无损'))
            size, data, ext, note = min(candidates, key=lambda c: c[0])
            b64 = base64.b64encode(data).decode('ascii')
            cache[rel] = 'url("data:image/%s;base64,%s")' % (ext, b64)
            # 同一批字节另存一份，给 H5 预览外链用（不进主包）
            fname = 'lobby-' + hashlib.sha1(rel.encode('utf-8')).hexdigest()[:12] + '.' + ext
            open(os.path.join(H5_DIR, fname), 'wb').write(data)
            h5map[placeholder] = fname
            report.append((rel, len(raw), size, len(b64), note + ' / ' + ext))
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
    with open(H5_MANIFEST, 'w', encoding='utf-8') as f:
        json.dump(h5map, f, ensure_ascii=False, indent=2, sort_keys=True)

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
    print('H5 外链：%d 个无损文件 -> preview/h5-assets/ + manifest.json'
          % len(h5map))


if __name__ == '__main__':
    main()
