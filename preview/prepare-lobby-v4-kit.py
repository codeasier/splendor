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


def flourish(d, ox, oy, sx, sy, color=GOLD_H):
    """四角卷草雕花：镜像对称的 2px 像素笔画 + 中心宝石。"""
    pts = ((4, 4), (7, 4), (10, 4), (13, 4), (4, 7), (4, 10), (4, 13),
           (7, 7), (10, 10), (13, 13), (15, 7), (7, 15), (16, 16))
    for a, b in pts:
        x = ox + sx * a if sx > 0 else ox - a - 2
        y = oy + sy * b if sy > 0 else oy - b - 2
        d.rectangle([x, y, x + 1, y + 1], fill=color)
    x = ox + sx * 18 if sx > 0 else ox - 20
    y = oy + sy * 18 if sy > 0 else oy - 20
    d.rectangle([x, y, x + 3, y + 3], fill=color)


def draw_frame(w, h, selected=False, panel=False, name=''):
    """完整封闭的古典金框 + 羊皮纸底板（中心一律不透明）。"""
    im = Image.new('RGBA', (w, h), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    rim = 16 if panel else 12

    # 1) 羊皮纸实心底板 —— P0 的核心修复：不再有透明中心
    d.rectangle([0, 0, w - 1, h - 1], fill=PARCH)
    # 极淡横向纸纹（26px 周期 / 1px / 低对比）：只提供材质暗示，
    # 绝不形成上一版那种密集横纹干扰文字。
    for y in range(rim + 16, h - rim, 26):
        hline(d, rim, w - rim, y, PARCH_D, 1)
    # 整张卡是**一整块**羊皮纸底板：不做下半部色块分区，否则标题区
    # 会看起来又变回「悬浮的小矩形文字框」（任务书明令禁止）。

    # 2) 外描边 + 四层古金（左上受光 / 右下暗面 / 内侧压线）
    d.rectangle([0, 0, w - 1, h - 1], outline=INK, width=4)
    d.rectangle([4, 4, w - 5, h - 5], outline=dark(GOLD, 0.55), width=2)
    d.rectangle([6, 6, w - 7, h - 7], outline=GOLD_D, width=4)
    d.rectangle([10, 10, w - 11, h - 11], outline=GOLD, width=4)
    hline(d, 14, w - 14, 14, GOLD_H, 2)
    vline(d, 14, 14, h - 14, GOLD_H, 2)
    hline(d, 14, w - 14, h - 16, dark(GOLD, 0.52), 2)
    vline(d, w - 16, 14, h - 14, dark(GOLD, 0.52), 2)
    d.rectangle([rim, rim, w - rim - 1, h - rim - 1], outline=INK_SOFT, width=2)
    hline(d, rim, w - rim, rim + 2, light(PARCH, 0.5), 2)

    # 3) 选中：仅沿原本轮廓一圈克制的祖母绿，不做绿色矩形覆盖
    if selected:
        d.rectangle([0, 0, w - 1, h - 1], outline=EMER, width=4)
        d.rectangle([4, 4, w - 5, h - 5], outline=mix(EMER, GOLD_D, 0.55), width=2)

    # 5) 四角像素倒角 + 顶部两角雕花。
    #    底部两角不放雕花：实测它会落进标题/描述区，和文字挤在一起；
    #    底边由中央菱形徽记收尾即可。
    cut_corners(d, w, h, 8, EMER if selected else GOLD)
    flourish(d, 22, 22, 1, 1, EMER if selected else GOLD_H)
    flourish(d, w - 22, 22, -1, 1, EMER if selected else GOLD_H)

    # 5) 上下边中央菱形徽记
    for cy in (12, h - 16):
        cx = w // 2
        d.polygon([(cx, cy - 4), (cx + 4, cy), (cx, cy + 4), (cx - 4, cy)],
                  fill=GOLD_H)
    return im


def draw_button(w, h, base, pressed=False, flat=False):
    """PixelButton：像素倒角 / 深色外描边 / 顶部受光 / 底部厚度 / 四态差异。

    不用「纯色矩形 + 普通 CSS 描边」：这里直接把倒角、金线、三段
    色阶、受光高光、底部实体厚度和铆钉画进像素图，按钮本身有体积。
    """
    im = Image.new('RGBA', (w, h), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    hi = light(base, 0.40)
    lo = dark(base, 0.58)
    body = dark(base, 0.24) if pressed else base
    thick = 4 if pressed else (5 if flat else 9)   # 按下时底部厚度缩短
    cut = 7 if flat else 10
    top = 5
    bottom = h - thick - 4

    # 深色外描边 + 一圈古金内线
    d.rectangle([0, 0, w - 1, h - 1], fill=INK)
    d.rectangle([3, 3, w - 4, h - 4], fill=dark(GOLD, 0.42))
    # 主体三段色阶（上亮 / 中主 / 下暗），形成克制的颜色层次
    d.rectangle([5, top, w - 6, bottom], fill=body)
    d.rectangle([5, top + 6, w - 6, top + int((bottom - top) * 0.34)],
                fill=light(body, 0.10))
    d.rectangle([5, top + int((bottom - top) * 0.72), w - 6, bottom],
                fill=dark(body, 0.12))
    # 顶部受光高光 + 内嵌亮线（按下时变暗，模拟受光角度变化）
    d.rectangle([7, 6, w - 8, 9], fill=dark(hi, 0.52) if pressed else hi)
    d.rectangle([7, 10, w - 8, 11], fill=mix(hi, body, 0.52))
    # 左受光 / 右暗面
    vline(d, 5, 12, bottom, light(body, 0.20), 2)
    vline(d, w - 7, 12, bottom, dark(body, 0.30), 2)
    # 底部厚度：分界亮线 + 实体暗面 + 最底描边
    hline(d, 5, w - 6, bottom + 1, light(lo, 0.30), 2)
    d.rectangle([5, bottom + 3, w - 6, h - 5], fill=lo)
    d.rectangle([5, h - 5, w - 6, h - 4], fill=INK)

    # 像素倒角
    cut_corners(d, w, h, cut, INK)
    # 四角金属铆钉 + 顶部中央菱形高光（纯装饰，不含任何文字）
    for rx, ry in ((cut + 6, cut + 4), (w - cut - 9, cut + 4),
                   (cut + 6, bottom - 8), (w - cut - 9, bottom - 8)):
        d.rectangle([rx, ry, rx + 2, ry + 2], fill=GOLD_H)
    cx = w // 2
    d.polygon([(cx, 5), (cx + 4, 9), (cx, 13), (cx - 4, 9)],
              fill=light(base, 0.62) if not pressed else dark(hi, 0.35))
    return im


def draw_ribbon(w, h):
    """红色绸带标题：燕尾折角 + 金边 + 顶部受光。"""
    im = Image.new('RGBA', (w, h), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    d.polygon([(0, 2), (14, 2), (14, h - 3), (0, h - 3), (8, h // 2)], fill=VELVET_D)
    d.polygon([(w - 1, 2), (w - 15, 2), (w - 15, h - 3), (w - 1, h - 3),
               (w - 9, h // 2)], fill=VELVET_D)
    d.rectangle([12, 0, w - 13, h - 1], fill=VELVET)
    hline(d, 12, w - 12, 0, GOLD, 2)
    hline(d, 12, w - 12, h - 2, GOLD_D, 2)
    hline(d, 16, w - 16, 4, light(VELVET, 0.28), 2)
    hline(d, 16, w - 16, h - 6, dark(VELVET, 0.38), 2)
    return im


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

    # ---- 插画区天鹅绒底纹（填满 68% 高区域，不靠 CSS 纯色） ------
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
