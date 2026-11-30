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
    """四角阶梯雕花 + 中心宝石：12×12 像素、严格 2px 网格。

    v6 把它从 20×20 收到 12×12 —— 上一轮的鸢尾花压在 14px 细框上
    会盖住边框自身，看起来像「边角异常」。现在只作角标，不侵入内容。
    """
    # 阶梯式倒角（左上受光 / 右下暗面），比曲线更好读也更省像素
    steps = ((0, 0, 2), (2, 2, 4), (4, 4, 2))
    for off, span, length in steps:
        grid(d, cx - 6 + off, cy - 6 + off, hi, 2)
        grid(d, cx - 6 + off, cy - 6 + off + length, mid, 2)
        grid(d, cx - 6 + off + length, cy - 6 + off, mid, 2)
        grid(d, cx - 6 + off + length, cy - 6 + off + length, lo, 2)
    # 中心宝石：暗托 + 祖母绿亮面
    d.rectangle([cx - 3, cy - 3, cx + 3, cy + 3], fill=dark(EMER, 0.58))
    d.rectangle([cx - 2, cy - 2, cx + 2, cy + 2], fill=EMER)
    grid(d, cx - 2, cy - 2, GOLD_H, 1)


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
    """单层古金像素雕花外框 + 一整块连续羊皮纸底板。

    v6 任务书明确要求「彻底简化」：
      · 一层外框，不再嵌内金框 / 内压线 / 四角铆钉；
      · 边框上不再画连续绳纹（上一轮 guilloche 正是被判定为
        「重复花纹」的来源，顶部尤其明显）；
      · 卡片上半部的插画区不再预画深色底板（上一轮那层红色 VELVET_D
        就是「插画外部多余的红色底板边缘」），改由插画自己铺满；
      · 四角只留一个克制的阶梯雕花 + 中心宝石，尺寸受控不侵入内容。
    """
    im = Image.new('RGBA', (w, h), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    rim = 14                      # 单层外框 14px，比上一轮 20px 更薄

    # 1) 连续羊皮纸实心底板（整卡一整块，中心与底部一律不透明）
    d.rectangle([0, 0, w - 1, h - 1], fill=PARCH)

    # 2) 单层古金外框：外描边 -> 暗面 -> 主金 -> 顶部受光
    d.rectangle([0, 0, w - 1, h - 1], outline=INK, width=3)
    d.rectangle([3, 3, w - 4, h - 4], outline=dark(GOLD, 0.52), width=3)
    d.rectangle([6, 6, w - 7, h - 7], outline=GOLD, width=8)
    # 左上受光 / 右下暗面：只在这两条边上做 2px 明暗，不铺满整圈
    hline(d, 6, w - 7, 6, GOLD_H, 2)
    vline(d, 6, 6, h - 7, GOLD_H, 2)
    hline(d, 6, w - 7, h - 8, dark(GOLD, 0.58), 2)
    vline(d, w - 8, 6, h - 7, dark(GOLD, 0.58), 2)
    d.rectangle([rim, rim, w - rim - 1, h - rim - 1], outline=INK_SOFT, width=2)

    # 3) 四角：阶梯雕花 + 中心宝石（唯一装饰，不再有绳纹）
    for cx, cy in ((16, 16), (w - 16, 16), (16, h - 16), (w - 16, h - 16)):
        fleur(d, cx, cy,
              hi=mix(EMER, GOLD_H, 0.35) if selected else GOLD_H,
              mid=EMER if selected else GOLD,
              lo=dark(EMER, 0.48) if selected else GOLD_D)

    # 4) 选中：沿原有外框轮廓的细祖母绿高亮，不做厚重绿色矩形覆盖
    if selected:
        d.rectangle([0, 0, w - 1, h - 1], outline=EMER, width=3)

    cut_corners(d, w, h, 5, EMER if selected else GOLD)
    return im


def draw_button(w, h, base, pressed=False, flat=False):
    """PixelButton：深色外轮廓 / 阶梯倒角 / 顶部高光 / 干净填充 / 底部厚度。

    v6 任务书要求「按钮主要质感应来自光影和实体轮廓，而不是密集装饰」：
    删掉上一轮的金色滚边、四角铆钉与顶部菱形绳纹，只保留
    外轮廓 -> 顶部 2px 受光 -> 中间干净纯色 -> 底部暗面与实体厚度。
    按下时整体压暗 + 底部厚度 9px->4px，是真实的实体位移。
    """
    im = Image.new('RGBA', (w, h), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    hi = light(base, 0.34)
    lo = dark(base, 0.56)
    body = dark(base, 0.22) if pressed else base
    thick = 4 if pressed else (5 if flat else 9)
    cut = 5 if flat else 8
    top = 3
    bottom = h - thick - 3

    # 单层深色外轮廓（不再叠金色滚边）
    d.rectangle([0, 0, w - 1, h - 1], fill=INK)

    # 中间干净的单色填充
    d.rectangle([2, top, w - 3, bottom], fill=body)

    # 顶部受光：一条 2px 亮带 + 一条过渡线，不画花纹
    d.rectangle([4, top, w - 5, top + 1], fill=hi)
    d.rectangle([4, top + 2, w - 5, top + 2], fill=mix(hi, body, 0.62))

    # 左受光 / 右暗面（2px，构成实体体积）
    vline(d, 2, top + 2, bottom, light(body, 0.16), 2)
    vline(d, w - 4, top + 2, bottom, dark(body, 0.24), 2)

    # 底部实体厚度：分界亮线 -> 暗面 -> 最底描边
    hline(d, 2, w - 3, bottom + 1, light(lo, 0.26), 2)
    if bottom + 3 <= h - 4:
        d.rectangle([2, bottom + 3, w - 3, h - 4], fill=lo)
    d.rectangle([2, h - 4, w - 3, h - 3], fill=INK)

    # 四角像素阶梯倒角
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


def extend_art(src, rel, w=168, h=252):
    """把横版主题插画重制成竖版卡面插画。

    v6 任务书要求「删除插画上下重复出现的金色花纹」「删除插画外部多余的
    红色底板边缘」，所以这里不再补绳纹和徽记：原画按 1:1 居中，
    上下只用与画内同色系的天鹅绒渐变过渡（无图案、无边框），
    让插画直接占满插画区，视觉上是一张完整图片而不是「图片 + 装饰条」。
    """
    im = Image.open(src).convert('RGBA')
    iw, ih = im.size
    out = Image.new('RGBA', (w, h), VELVET_D)
    d = ImageDraw.Draw(out)
    # 竖向柔和过渡：越靠近原画越接近画内夜色，越远越深，无任何图案
    pad = max(0, (h - ih) // 2)
    for y in range(0, h):
        if pad and y < pad:
            t = 1.0 - (y / float(pad))
        elif pad and y >= h - pad:
            t = 1.0 - ((h - y) / float(pad))
        else:
            t = 0.0
        c = mix(VELVET_D, dark(VELVET_D, 0.42), t * 0.75)
        hline(d, 0, w - 1, y, c, 1)
    out.paste(im, ((w - iw) // 2, pad), im)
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
        extend_art(src, 'mode/%s_v6_168x252.png' % name)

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

    # ---- 验收：单层外框 + 真实光影，且不得出现重复花纹 --------------
    # v5 的旧断言（颜色数 >=12、金带绳纹明暗 >=12 次）是把「装饰密度」
    # 当成质量，方向错了：v6 任务书明确要求「按钮主要质感应来自光影和
    # 实体轮廓，而不是密集装饰」，所以这里改为验收：
    #   1) 边框上确实有光影（颜色 >=8 且左上角有高光）——不是一坨纯色；
    #   2) 边框金属带（y=13）必须是稳定的单色扫描线，不允许周期性花纹。
    for rel in ('kit/card_solid_186x300.png',
                'kit/card_solid_selected_186x300.png',
                'kit/panel_v4_364x314.png'):
        im = Image.open(os.path.join(DST, rel)).convert('RGBA')
        colors = len(set(im.getdata()))
        assert colors >= 8, \
            rel + ' 只有 %d 种颜色，缺光影层次（需 >=8）' % colors
        corner = im.crop((0, 0, 26, 26))
        bright = sum(1 for p in corner.getdata()
                     if p[3] == 255 and sum(p[:3]) > 480)
        assert bright >= 16, \
            rel + ' 左上角只有 %d 个受光像素（需 >=16）' % bright
        # 反面对照：外框金属带上不得有高频重复花纹（v6 的简化要求）
        row = [im.getpixel((x, 9)) for x in range(26, im.width - 26)]
        transitions = sum(1 for i in range(1, len(row)) if row[i] != row[i - 1])
        assert transitions <= 8, \
            rel + ' 外框仍残留 %d 次高频花纹（v6 要求单层干净，需 <=8）' % transitions
        print('  %-44s colors=%d cornerHi=%d frameNoise=%d' %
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
