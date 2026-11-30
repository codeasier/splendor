# -*- coding: utf-8 -*-
"""
璀璨宝石 · 大厅第二轮精修（v4）素材重制
====================================================================
解决的问题（全部来自 headless Chrome / 逐像素实测，不是估算）：

  P0 卡片透明空洞：`kit/card_186x247.png` 的中心与底部像素 alpha=0
  —— 它只是九宫格的「边框」，中间本来就是空的。原型 demo.html 用
  `border-image: url(panel_parchment.png) 10 fill stretch` 的 **fill**
  把中间填成羊皮纸；我们离线扩展 9-slice 时丢了 fill，于是卡片变成
  空心框，插画 51.1% + 悬浮小铭牌 55px 之外，底部 61px 全透出场景。
  本脚本重制的卡框中间为**全不透明羊皮纸**，从素材层堵死空洞。

  P1 按钮像网页纯色矩形：原始素材 64x28 / 约 310B，只有一条细棕边。
  本脚本按统一 2px 网格重绘：像素倒角、深色外描边、顶部受光、
  底部厚度、暗面阴影、normal/pressed 两套实体差异。

  P1 导航语义错配：原映射 rules->nav_bag(袋子)、settings->
  nav_achievement(成就)、records->nav_cards(卡牌)。素材包其实自带
  icons/book.png / icons/settings.png / decor/scroll.png，本脚本按
  统一 64x64 画布、统一视觉尺寸重新导出，修正语义。

设计约束：
  * 统一 2px 像素网格，统一光源（左上暖烛）
  * 所有文字仍由程序渲染，素材不含任何文字
  * 带 alpha 通道；组件成品尺寸 == CSS 显示尺寸（运行时零插值）
  * 源素材来自素材包 ../tmp/rena/assets；产物写到工程外
    ../splendor-assets/lobby2/，由 build-lobby-inline.py 内联

运行：/usr/bin/python3 preview/prepare-lobby-v4-kit.py
      （脚本会自动寻找带 Pillow 的解释器，不依赖调用方环境）
"""
import os
import sys


def _ensure_pil():
    try:
        import PIL  # noqa: F401
        return
    except ImportError:
        pass
    import subprocess
    for cand in ('/usr/bin/python3', '/opt/homebrew/bin/python3',
                 '/usr/local/bin/python3', '/usr/bin/python'):
        if not os.path.exists(cand):
            continue
        r = subprocess.run([cand, '-c', 'import PIL'],
                           stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        if r.returncode == 0:
            os.execv(cand, [cand] + sys.argv)
    raise SystemExit('需要 Pillow（Pillow not found in any known python）')


_ensure_pil()
from PIL import Image, ImageDraw  # noqa: E402

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
WORKSPACE = os.path.normpath(os.path.join(ROOT, '..'))
SRC = os.path.join(WORKSPACE, 'tmp', 'rena', 'assets')
DST = os.path.normpath(os.path.join(ROOT, '..', 'splendor-assets', 'lobby2'))

# ---- 统一色板（与模板设计令牌一致）----------------------------------
INK = (46, 18, 9, 255)          # 深色外描边
INK_SOFT = (90, 48, 24, 255)
GOLD_D = (122, 80, 28, 255)     # 暗面古金
GOLD = (217, 178, 92, 255)      # 主金
GOLD_H = (255, 230, 168, 255)   # 顶部受光
PARCH = (246, 230, 196, 255)    # 暖色羊皮纸
PARCH_L = (255, 242, 214, 255)
PARCH_D = (240, 222, 186, 255)   # 极淡纸纹：只比底色暗一点，不干扰文字
EMER = (61, 212, 156, 255)      # 克制的祖母绿选中
VELVET = (150, 34, 46, 255)
VELVET_D = (92, 18, 30, 255)
RED = (230, 69, 53, 255)
BLUE = (25, 117, 191, 255)
GREEN = (25, 137, 66, 255)
CREAM = (255, 231, 179, 255)
GOLD_BTN = (255, 194, 56, 255)


def mix(a, b, t):
    return tuple(int(a[i] * (1 - t) + b[i] * t) for i in range(3)) + (255,)


def light(c, t=0.30):
    return mix(c, (255, 255, 255, 255), t)


def dark(c, t=0.42):
    return mix(c, (0, 0, 0, 255), t)


def hline(d, x1, x2, y, color, t=2):
    d.rectangle([x1, y, x2, y + t - 1], fill=color)


def vline(d, x, y1, y2, color, t=2):
    d.rectangle([x, y1, x + t - 1, y2], fill=color)


def cut_corners(d, w, h, size, edge):
    """像素倒角：四角切掉等边直角三角形，再补一条斜边描边。"""
    for cx, cy, sx, sy in ((0, 0, 1, 1), (w - 1, 0, -1, 1),
                           (0, h - 1, 1, -1), (w - 1, h - 1, -1, -1)):
        d.polygon([(cx, cy), (cx + sx * size, cy), (cx, cy + sy * size)],
                  fill=(0, 0, 0, 0))
        d.line([(cx + sx * size, cy), (cx, cy + sy * size)], fill=edge, width=2)


def grid(d, x, y, color, s=2):
    """严格 2px 网格像素点：所有雕花落在同一像素栅格上。"""
    d.rectangle([x, y, x + s - 1, y + s - 1], fill=color)


def fleur(d, cx, cy, hi=GOLD_H, mid=GOLD, lo=GOLD_D):
    """文艺复兴鸢尾花（fleur-de-lis）角饰：20x20 像素、严格 2px 网格。

    实心花瓣 + 左上受光 / 右下暗面 + 中心祖母绿宝石。
    上一版只在角上点 13 个 2x2 噪点，肉眼看不出是雕花；这里改成
    有轮廓、有体积、有金属明暗的真实角饰，四个角共用同一笔形。
    """
    rows = {
        -5: [(0, 0)],
        -4: [(-1, 1)],
        -3: [(-2, -1), (1, 2)],
        -2: [(-3, 3)],
        -1: [(-2, 2)],
         0: [(-5, 5)],
         1: [(-4, 4)],
         2: [(-2, 2)],
         3: [(-1, 1)],
         4: [(0, 0)],
         5: [(-4, 4)],
    }
    for gy, spans in rows.items():
        for a, b in spans:
            for gx in range(a, b + 1):
                if gx < 0 or gy < 0:
                    c = hi                      # 左上受光
                elif gx > 0 or gy > 0:
                    c = lo                      # 右下暗面
                else:
                    c = mid
                grid(d, cx + gx * 2, cy + gy * 2, c)
    # 中心宝石：暗托 + 祖母绿亮面
    d.rectangle([cx - 2, cy - 2, cx + 2, cy + 2], fill=dark(EMER, 0.55))
    d.rectangle([cx - 1, cy - 1, cx + 1, cy + 1], fill=EMER)
    grid(d, cx - 1, cy - 1, GOLD_H, 1)


def guilloche_h(d, x0, x1, y, color, period=16):
    """上下边连续菱形绳纹（guilloche）：2px 硬边，不抗锯齿。"""
    x = x0
    while x + period <= x1:
        d.line([(x, y), (x + period // 2, y - 3), (x + period, y),
                (x + period // 2, y + 3), (x, y)], fill=color, width=2)
        x += period


def guilloche_v(d, x, y0, y1, color, period=16):
    """左右边连续菱形绳纹（竖版）。"""
    y = y0
    while y + period <= y1:
        d.line([(x, y), (x + 3, y + period // 2), (x, y + period),
                (x - 3, y + period // 2), (x, y)], fill=color, width=2)
        y += period


def draw_frame(w, h, selected=False, panel=False, name=''):
    """完整封闭的古典金框 + 一整块连续羊皮纸底板。

    卡片（panel=False）在素材里就画好上部 68% 的深色画框区：
    插画落在画框里，标题与描述直接落在同一张羊皮纸的下半部，
    两者之间只有金线与卷草分隔，绝不再出现「悬浮小矩形文字框」。
    """
    im = Image.new('RGBA', (w, h), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    rim = 20

    # 1) 连续羊皮纸实心底板（中心一律不透明，P0 不变式）
    d.rectangle([0, 0, w - 1, h - 1], fill=PARCH)
    for y in range(rim + 18, h - rim, 22):
        hline(d, rim, w - rim, y, PARCH_D, 1)

    # 2) 卡片：上部 68% 是带金内框的深色画框（插画区）
    if not panel:
        # CSS 里 .guild-mode-art 是 margin-top:20px + height:68%，
        # 所以画框底边必须落在 rim + 68%*h，才能让插画区与素材画框
        # 在 1080x560 下逐像素贴合；只写 68%*h 会差整整 20px。
        ab = rim + int(h * 0.68)
        d.rectangle([rim, rim, w - rim - 1, ab], fill=VELVET_D)
        for x in range(rim + 8, w - rim, 18):
            vline(d, x, rim + 6, ab - 6, mix(VELVET_D, VELVET, 0.30), 1)
        d.rectangle([rim, rim, w - rim - 1, ab], outline=GOLD_D, width=2)
        d.rectangle([rim + 4, rim + 4, w - rim - 5, ab - 4],
                    outline=dark(GOLD, 0.32), width=2)
        for rx, ry in ((rim + 8, rim + 8), (w - rim - 12, rim + 8),
                       (rim + 8, ab - 12), (w - rim - 12, ab - 12)):
            d.rectangle([rx, ry, rx + 3, ry + 3], fill=GOLD_H)
        # 画框与羊皮纸之间：金线 + 中央菱形 + 卷草，不闭合成矩形框
        hline(d, rim, w - rim, ab, GOLD, 2)
        hline(d, rim, w - rim, ab + 2, dark(GOLD, 0.58), 2)
        cx = w // 2
        d.polygon([(cx, ab - 5), (cx + 7, ab + 1), (cx, ab + 7), (cx - 7, ab + 1)],
                  fill=GOLD)
        d.polygon([(cx, ab - 2), (cx + 4, ab + 1), (cx, ab + 4), (cx - 4, ab + 1)],
                  fill=GOLD_H)
        for s in (-1, 1):
            d.line([(cx + s * 12, ab + 1), (cx + s * 26, ab - 3),
                    (cx + s * 34, ab + 1), (cx + s * 26, ab + 5)],
                   fill=GOLD_D, width=2)

    # 3) 20px 古金边框：外描边 / 暗面 / 主金带 / 内压线 + 左上受光右下暗面
    d.rectangle([0, 0, w - 1, h - 1], outline=INK, width=4)
    d.rectangle([4, 4, w - 5, h - 5], outline=dark(GOLD, 0.58), width=4)
    d.rectangle([8, 8, w - 9, h - 9], outline=GOLD, width=10)
    hline(d, 8, w - 8, 8, GOLD_H, 2)
    vline(d, 8, 8, h - 8, GOLD_H, 2)
    hline(d, 8, w - 8, h - 10, dark(GOLD, 0.62), 2)
    vline(d, w - 10, 8, h - 8, dark(GOLD, 0.62), 2)
    d.rectangle([18, 18, w - 19, h - 19], outline=INK_SOFT, width=2)

    # 4) 金属带上的连续绳纹（四边贯通，是纹样不是 CSS 边框）
    guilloche_h(d, 26, w - 26, 13, dark(GOLD, 0.24))
    guilloche_h(d, 26, w - 26, h - 14, dark(GOLD, 0.24))
    guilloche_v(d, 13, 26, h - 26, dark(GOLD, 0.24))
    guilloche_v(d, w - 14, 26, h - 26, dark(GOLD, 0.24))

    # 5) 四角鸢尾花雕花：压在金带上，形成真正的雕花边角
    for cx, cy in ((15, 15), (w - 15, 15), (15, h - 15), (w - 15, h - 15)):
        fleur(d, cx, cy,
              hi=mix(EMER, GOLD_H, 0.35) if selected else GOLD_H,
              mid=EMER if selected else GOLD,
              lo=dark(EMER, 0.48) if selected else GOLD_D)

    # 6) 选中：只沿原本轮廓一圈克制祖母绿，不用绿色矩形覆盖整卡
    if selected:
        d.rectangle([0, 0, w - 1, h - 1], outline=EMER, width=4)
        d.rectangle([4, 4, w - 5, h - 5], outline=mix(EMER, GOLD_D, 0.55), width=2)

    cut_corners(d, w, h, 6, EMER if selected else GOLD)
    return im


def draw_button(w, h, base, pressed=False, flat=False):
    """PixelButton：像素倒角 / 深色外描边 / 顶部受光 / 底部厚度 / 四态差异。

    与卡框共用同一套美术体系：古金滚边、菱形绳纹、四角铆钉、
    左上受光右下暗面。按下时整体压暗并缩短底部厚度，是实体按压
    而不是改一个 CSS opacity。
    """
    im = Image.new('RGBA', (w, h), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    hi = light(base, 0.46)
    lo = dark(base, 0.62)
    body = dark(base, 0.26) if pressed else base
    thick = 4 if pressed else (5 if flat else 9)
    cut = 6 if flat else 9
    top = 6
    bottom = h - thick - 4

    # 深色外描边 + 双层古金滚边（不再是「纯色矩形 + CSS 描边」）
    d.rectangle([0, 0, w - 1, h - 1], fill=INK)
    d.rectangle([3, 3, w - 4, h - 4], fill=dark(GOLD, 0.56))
    d.rectangle([5, 5, w - 6, h - 6], fill=GOLD_D)

    # 主体三段色阶（上亮 / 中主 / 下暗）
    d.rectangle([7, top, w - 8, bottom], fill=body)
    d.rectangle([7, top + 6, w - 8, top + int((bottom - top) * 0.34)],
                fill=light(body, 0.12))
    d.rectangle([7, top + int((bottom - top) * 0.72), w - 8, bottom],
                fill=dark(body, 0.14))
    # 顶部受光高光带 + 内嵌亮线（按下时受光角度改变）
    d.rectangle([9, 7, w - 10, 10], fill=dark(hi, 0.55) if pressed else hi)
    d.rectangle([9, 11, w - 10, 12], fill=mix(hi, body, 0.55))
    vline(d, 7, 13, bottom, light(body, 0.24), 2)
    vline(d, w - 9, 13, bottom, dark(body, 0.32), 2)

    # 底部实体厚度：分界亮线 + 暗面 + 最底描边
    hline(d, 7, w - 8, bottom + 1, light(lo, 0.34), 2)
    # pressed 态厚度缩到 4px，44px 高的次按钮上这条带可能完全消失；
    # 只在真正还有空间时绘制，避免 Pillow 抛 y1 < y0。
    if bottom + 3 <= h - 6:
        d.rectangle([7, bottom + 3, w - 8, h - 6], fill=lo)
    d.rectangle([7, h - 6, w - 8, h - 5], fill=INK)

    # 四角金属铆钉（暗托 + 亮面），与卡框四角鸢尾同一光源
    for rx, ry in ((cut + 7, 10), (w - cut - 10, 10),
                   (cut + 7, bottom - 7), (w - cut - 10, bottom - 7)):
        d.rectangle([rx + 1, ry + 1, rx + 3, ry + 3], fill=dark(GOLD, 0.62))
        d.rectangle([rx, ry, rx + 2, ry + 2], fill=GOLD_H)

    # 顶部中央菱形 + 两侧菱形绳纹（金带上的连续纹样）
    cx = w // 2
    d.polygon([(cx, 6), (cx + 5, 10), (cx, 14), (cx - 5, 10)],
              fill=dark(hi, 0.34) if pressed else light(base, 0.62))
    if cx > 40:
        guilloche_h(d, 18, cx - 14, 9, dark(GOLD, 0.34), period=12)
        guilloche_h(d, cx + 14, w - 18, 9, dark(GOLD, 0.34), period=12)

    # 像素倒角（斜切 + 2px 金属斜边）
    cut_corners(d, w, h, cut, INK)
    return im


def draw_ribbon(w, h):
    """红色绸带标题：燕尾折角 + 金滚边 + 左上受光 + 折角暗面。"""
    im = Image.new('RGBA', (w, h), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    # 燕尾：先画暗一层形成折叠阴影，再叠主体
    d.polygon([(0, 4), (18, 4), (18, h - 3), (0, h - 3), (8, h // 2)],
              fill=dark(VELVET_D, 0.35))
    d.polygon([(w - 1, 4), (w - 19, 4), (w - 19, h - 3), (w - 1, h - 3),
               (w - 9, h // 2)], fill=dark(VELVET_D, 0.35))
    d.polygon([(0, 2), (14, 2), (14, h - 5), (0, h - 5), (8, h // 2)],
              fill=VELVET_D)
    d.polygon([(w - 1, 2), (w - 15, 2), (w - 15, h - 5), (w - 1, h - 5),
               (w - 9, h // 2)], fill=VELVET_D)
    d.rectangle([12, 0, w - 13, h - 1], fill=VELVET)
    # 金色滚边 + 顶部受光 / 底部暗面
    hline(d, 12, w - 12, 0, GOLD_H, 2)
    hline(d, 12, w - 12, 2, GOLD, 2)
    hline(d, 12, w - 12, h - 4, GOLD_D, 2)
    hline(d, 12, w - 12, h - 2, dark(GOLD, 0.55), 2)
    hline(d, 16, w - 16, 6, light(VELVET, 0.30), 2)
    hline(d, 16, w - 16, h - 8, dark(VELVET, 0.40), 2)
    # 两端各一枚金铆钉
    for rx in (20, w - 24):
        d.rectangle([rx, h // 2 - 2, rx + 3, h // 2 + 1], fill=GOLD_H)
    return im


def extend_art(src, rel, w=160, h=214):
    """把横版主题插画重制成竖版卡面插画。

    原画按 1:1 像素居中（不缩放 / 不裁切 / 不拉伸），上下补同色系
    织纹 + 金色菱形绳纹 + 中央徽记，让 68% 高的插画区被完整构图
    填满，而不是像上一轮那样露出两条约 45px 的无意义纯色空带。
    """
    im = Image.open(src).convert('RGBA')
    iw, ih = im.size
    out = Image.new('RGBA', (w, h), VELVET_D)
    d = ImageDraw.Draw(out)
    for x in range(0, w, 16):
        vline(d, x, 0, h, mix(VELVET_D, VELVET, 0.22), 1)
    pad = (h - ih) // 2
    for cy in (pad // 2, h - pad // 2):
        guilloche_h(d, 10, w - 10, cy, dark(GOLD, 0.40), period=16)
        cx = w // 2
        d.polygon([(cx, cy - 6), (cx + 6, cy), (cx, cy + 6), (cx - 6, cy)],
                  fill=GOLD)
        d.polygon([(cx, cy - 3), (cx + 3, cy), (cx, cy + 3), (cx - 3, cy)],
                  fill=GOLD_H)
    out.paste(im, ((w - iw) // 2, pad), im)
    d = ImageDraw.Draw(out)
    d.rectangle([0, 0, w - 1, h - 1], outline=GOLD_D, width=2)
    save(out, rel)


def normalize_icon(src, dst, size=48, content=34):
    """统一透明画布 + 统一视觉尺寸 + 最近邻，修正图标像素密度不一致。

    显示尺寸 30px，48x48 画布里放 34px 内容仍高于 1:1，不会糊；
    画布不虚胖到 64x64，避免为纯透明边距付主包体积。
    """
    im = Image.open(src).convert('RGBA')
    w, h = im.size
    k = content / float(max(w, h))
    nw = max(4, int(round(w * k / 2.0)) * 2)
    nh = max(4, int(round(h * k / 2.0)) * 2)
    im = im.resize((nw, nh), Image.NEAREST)
    out = Image.new('RGBA', (size, size), (0, 0, 0, 0))
    out.paste(im, ((size - nw) // 2, (size - nh) // 2), im)
    os.makedirs(os.path.dirname(dst), exist_ok=True)
    out.save(dst, 'PNG', optimize=True, compress_level=9)


def tiled_velvet(src, dst, w, h):
    """天鹅绒底纹平铺（纯纹理，不改写宽高比、不烘焙文字）。"""
    t = Image.open(src).convert('RGBA')
    out = Image.new('RGBA', (w, h), (0, 0, 0, 0))
    for y in range(0, h, t.height):
        for x in range(0, w, t.width):
            out.paste(t, (x, y))
    out.save(dst, 'PNG', optimize=True, compress_level=9)


def save(im, rel):
    dst = os.path.join(DST, rel)
    os.makedirs(os.path.dirname(dst), exist_ok=True)
    im.save(dst, 'PNG', optimize=True, compress_level=9)
    back = Image.open(dst).convert('RGBA')
    assert back.size == im.size
    # 逐像素验收：落盘结果必须与内存结果完全一致
    from PIL import ImageChops
    assert ImageChops.difference(im.convert('RGBA'), back).getbbox() is None, rel
    return dst


def main():
    if not os.path.isdir(SRC):
        raise SystemExit('找不到素材包原始资源：' + SRC)

    # ---- 卡片 / 面板：完整封闭实体 -------------------------------
    save(draw_frame(186, 300, False), 'kit/card_solid_186x300.png')
    save(draw_frame(186, 300, True), 'kit/card_solid_selected_186x300.png')
    save(draw_frame(364, 314, False, panel=True), 'kit/panel_v4_364x314.png')
    save(draw_ribbon(232, 42), 'kit/ribbon_v4_232x42.png')

    # ---- 按钮：3 色 x normal/pressed；选中/禁用由状态类表达 -------
    for name, base, w, h in (('red', RED, 328, 62),
                             ('blue', BLUE, 160, 44),
                             ('green', GREEN, 160, 44)):
        save(draw_button(w, h, base, False), 'kit/btn_%s_%dx%d.png' % (name, w, h))
        save(draw_button(w, h, base, True), 'kit/btn_%s_pressed_%dx%d.png' % (name, w, h))
    save(draw_button(82, 40, CREAM, False, flat=True), 'kit/count_v4_82x40.png')
    save(draw_button(82, 40, GOLD_BTN, False, flat=True), 'kit/count_v4_selected_82x40.png')
    save(draw_button(140, 50, GOLD_BTN, False, flat=True), 'kit/nav_selected_140x50.png')

    # ---- 导航图标：语义修正 + 统一密度 ---------------------------
    icons = {
        'nav_home': 'icons/home.png',
        'nav_records': 'decor/scroll.png',      # 对局战绩 -> 卷轴
        'nav_rules': 'icons/book.png',          # 游戏规则 -> 书籍
        'nav_settings': 'icons/settings.png',   # 对局设置 -> 齿轮
        'nav_ranking': 'icons/ranking.png',
        'nav_friends': 'icons/friends.png',
        'nav_more': 'icons/more.png',
        'btn_create': 'icons/plus.png',
    }
    for name, rel in icons.items():
        small = name.startswith('btn_')
        normalize_icon(os.path.join(SRC, rel),
                       os.path.join(DST, 'ui4', name + '.png'),
                       size=32 if small else 48,
                       content=24 if small else 34)

    # ---- 竖版主题插画：修掉 contain 居中留下的两条纯色空带 ----
    # 源用 prepare-lobby-kit.py 的量化成品；全新环境尚未生成时回退到母版。
    for name, master in (('standard', 'standard_art.png'),
                         ('entertain', 'entertainment_art.png')):
        src = os.path.join(DST, 'mode', name + '.png')
        if not os.path.exists(src):
            src = os.path.join(SRC, 'mode', master)
        extend_art(src, 'mode/%s_v5_160x214.png' % name)

    # ---- 插画区天鹅绒底纹（备用纹理，不参与卡片画框填充） ------
    tiled_velvet(os.path.join(SRC, 'mode', 'velvet_blue.png'),
                 os.path.join(DST, 'mode', 'velvet_blue_160x214.png'), 160, 214)
    tiled_velvet(os.path.join(SRC, 'mode', 'velvet_red.png'),
                 os.path.join(DST, 'mode', 'velvet_red_160x214.png'), 160, 214)

    # ---- 验收：卡片/面板/按钮中心必须完全不透明 ------------------
    for rel in ('kit/card_solid_186x300.png',
                'kit/card_solid_selected_186x300.png',
                'kit/panel_v4_364x314.png',
                'kit/btn_red_328x62.png'):
        im = Image.open(os.path.join(DST, rel)).convert('RGBA')
        center = im.getpixel((im.width // 2, im.height // 2))
        bottom = im.getpixel((im.width // 2, int(im.height * 0.88)))
        assert center[3] == 255 and bottom[3] == 255, \
            rel + ' 中心/底部仍透明，P0 未修复：%s %s' % (center, bottom)
        print('  %-44s %s center=%s bottom=%s' %
              (rel, im.size, center, bottom))

    # ---- 验收：卡框/面板不得退回「几层纯色矩形」 ----------------
    # 第二轮实测教训：上一版 1.4KB 的卡框只有 8 种颜色、四角无高光，
    # 视觉上就是多层直角色块，任务书 P0 的雕花/金属明暗根本没做。
    # 这里把「有真实纹样」变成可回归的像素级断言。
    for rel in ('kit/card_solid_186x300.png',
                'kit/card_solid_selected_186x300.png',
                'kit/panel_v4_364x314.png'):
        im = Image.open(os.path.join(DST, rel)).convert('RGBA')
        colors = len(set(im.getdata()))
        assert colors >= 12, \
            rel + ' 只有 %d 种颜色，疑似回退成纯色矩形（需 >=12）' % colors
        corner = im.crop((0, 0, 30, 30))
        bright = sum(1 for p in corner.getdata()
                     if p[3] == 255 and sum(p[:3]) > 480)
        assert bright >= 24, \
            rel + ' 左上角只有 %d 个高光像素，雕花/宝石缺失（需 >=24）' % bright
        # 金带中线（y=13）必须存在菱形绳纹造成的周期性明暗交替；
        # 纯色矩形在这一行是单色，transitions 接近 0。
        row = [im.getpixel((x, 13)) for x in range(26, im.width - 26)]
        transitions = sum(1 for i in range(1, len(row)) if row[i] != row[i - 1])
        assert transitions >= 12, \
            rel + ' 金带缺少连续绳纹（y=13 只有 %d 次明暗变化，需 >=12）' % transitions
        print('  %-44s colors=%d cornerHi=%d guilloche=%d' %
              (rel, colors, bright, transitions))

    n = 0
    for base, _, files in os.walk(DST):
        for f in files:
            if f.startswith(('card_solid', 'panel_v4', 'ribbon_v4', 'btn_',
                             'count_v4', 'nav_selected', 'velvet_')) or \
               os.path.basename(base) == 'ui4':
                n += 1
    print('v4 素材已生成：%d 个文件，输出目录 %s' % (n, DST))


if __name__ == '__main__':
    main()
