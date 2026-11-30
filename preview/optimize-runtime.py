#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
运行时样式/模板的无损精简（源 -> 产物）。

为什么需要
------------------------------------------------------------------
小程序主包 2MiB 是硬上限。v3 大厅恢复母版分辨率后，大厅素材内联体积
上升；把 600KB+ 的 CSS 注释、缩进、空行原样打进包里没有意义。
本脚本做**纯语法级无损**精简：删注释 / 折叠空白 / 压缩选择器分隔符，
不动任何属性值、不动 base64 内容、不删任何规则。

可维护性：手写文件的可读源放在 preview/wxss-src/（不计入主包，
size-guard 只统计 pages/ + utils/ + app.*）。改代码改这里，然后重跑
本脚本；产物 pages/index/* 每次由源重新生成，可重复运行、幂等。

生成型文件（art.wxss / lobby-pixel.generated.wxss / theme-*.generated.wxss）
由各自脚本重建后由本脚本原地精简 —— 它们的「源」本来就在 preview/ 里。

⚠️ generated 头部注释必须保留：tests/static.js 7.19 依赖其中的模板 SHA256。

用法： /usr/bin/python3 preview/optimize-runtime.py
"""
import os
import re
import shutil

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC_DIR = os.path.join(ROOT, 'preview', 'wxss-src')
DST_DIR = os.path.join(ROOT, 'pages', 'index')

# 手写：可读源在 preview/wxss-src/，产物写到 pages/index/
HANDWRITTEN = ['index.wxss', 'theme-picker.wxss', 'index.wxml']
# 生成型：原地精简（每次由 art.js / build-lobby-inline.py / theme 脚本重建）
GENERATED = [
    'art.wxss',
    'lobby-pixel.generated.wxss',
    'theme-pixel.generated.wxss',
    'theme-immortal.generated.wxss',
    'theme-genshin.generated.wxss',
]


def minify_css(text, keep_header=True):
    """CSS 无损精简。保留首个注释块（generated 的 SHA256 头）。"""
    header = ''
    if keep_header:
        m = re.match(r'\s*/\*[\s\S]*?\*/', text)
        if m:
            header = m.group(0).strip() + '\n'
            text = text[m.end():]
    text = re.sub(r'/\*[\s\S]*?\*/', '', text)
    text = re.sub(r'[ \t]+', ' ', text)
    # 只压缩 CSS 结构分隔符周围的空白；calc() 内部的 " - " 不受影响
    text = re.sub(r'\s*([{}:;,])\s*', r'\1', text)
    text = re.sub(r'\s*\n\s*', '\n', text)
    text = text.replace('\n', '')
    return header + text.strip() + '\n'


def minify_wxml(text):
    """WXML 无损精简：删注释 + 折叠标签之间的「换行 + 缩进」。

    只匹配 `>\\s*\\n\\s*<` 形态，也就是由换行分隔的纯空白：
      * 保留同行空格，`<text>A</text> <text>B</text>` 的空格不会被吞；
      * 不进入任何标签内部，text 节点里的字符逐字不变。
    WXML 中标签之间的换行不产生可见文本节点，折叠后渲染结果一致，
    但 1600 余行的缩进可以为主包省下约 10KB —— 这是纯语法级收益，
    不删规则、不降画质、不压素材。
    """
    text = re.sub(r'<!--[\s\S]*?-->', '', text)
    return re.sub(r'>\s*\n\s*<', '><', text)


def main():
    os.makedirs(SRC_DIR, exist_ok=True)
    print('%-44s %10s %10s %9s' % ('产物', '源字节', '产物字节', '省'))
    print('-' * 78)
    total = 0

    for name in HANDWRITTEN:
        src_path = os.path.join(SRC_DIR, name)
        dst_path = os.path.join(DST_DIR, name)
        if not os.path.exists(src_path):
            # 首次运行：把工程内当前可读版本搬进 preview/ 作为源
            shutil.copyfile(dst_path, src_path)
        raw = open(src_path, 'rb').read()
        text = raw.decode('utf-8')
        out = minify_wxml(text) if name.endswith('.wxml') else minify_css(text, False)
        open(dst_path, 'w', encoding='utf-8').write(out)
        a, b = len(raw), len(out.encode('utf-8'))
        total += a - b
        print('%-44s %10d %10d %7.1fKB' % (name + ' (源->产物)', a, b, (a - b) / 1024))

    for name in GENERATED:
        dst_path = os.path.join(DST_DIR, name)
        if not os.path.exists(dst_path):
            continue
        raw = open(dst_path, 'rb').read()
        out = minify_css(raw.decode('utf-8'), True)
        open(dst_path, 'w', encoding='utf-8').write(out)
        a, b = len(raw), len(out.encode('utf-8'))
        total += a - b
        print('%-44s %10d %10d %7.1fKB' % (name + ' (原地)', a, b, (a - b) / 1024))

    print('-' * 78)
    print('无损精简合计省 %.1fKB；可读源：preview/wxss-src/' % (total / 1024))


if __name__ == '__main__':
    main()
