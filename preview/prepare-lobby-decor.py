#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
大厅补齐素材：左下道具组、点阵字标、厚金边卡片、原神主题压缩。

产出全部写到 ../splendor-assets/lobby2/（与 prepare-lobby-kit.py 同一原始
目录），随后由 pixelize-lobby.py -> build-lobby-inline.py 统一硬化并内联。
另把压缩后的原神主题写到 pages/index/theme-genshin.generated.wxss。

为什么需要道具组
------------------------------------------------------------------
参考图左下角有一张铺红绒布的木桌，上面摆着鸢尾徽章牌、白钻、四种筹码堆。
它挡住商人立绘下半身、并把「更多玩法」那一排托起来。之前只贴了商人立绘
（253x331，垂到舞台 y481），与占位排 (x180..292, y420..475) 实打实重叠
112x55px —— 这就是「元素挤压」的来源。补回道具并置于两者之间即可解除。

为什么字要做成 PNG
------------------------------------------------------------------
小程序 WXSS 不能可靠加载本地字体文件，@font-face + base64 字库在 Skyline
下无保证；而项目已有成熟的「模板占位路径 -> 内联 base64」链路。静态文字
统一改成 font-size:0 + background-image，动态数值（人数、昵称、货币）保留
系统字体。字模以 20px 中文渲染 -> 二值化 -> 降采样 1/2 -> NEAREST 放大，
得到 2px 硬网格的点阵字，与其余素材颗粒一致。

用法： /usr/bin/python3 preview/prepare-lobby-decor.py
"""
import base64
import io
import os
import re
from PIL import Image, ImageDraw, ImageFont

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PACK = os.path.normpath(os.path.join(ROOT, '..', 'tmp', 'rena', 'assets'))
ASSETS = os.path.normpath(os.path.join(ROOT, '..', 'splendor-assets', 'lobby2'))
GITHUB_OLD = os.path.normpath(os.path.join(ROOT, '..', 'splendor-assets', 'genshin-source.wxss'))
THEME_OUT = os.path.join(ROOT, 'pages', 'index', 'theme-genshin.generated.wxss')
FONT = '/System/Library/Fonts/Supplemental/Arial Unicode.ttf'


def load(rel):
    return Image.open(os.path.join(PACK, rel)).convert('RGBA')


def save(rel, im):
    p = os.path.join(ASSETS, rel)
    os.makedirs(os.path.dirname(p), exist_ok=True)
    im.save(p, 'PNG', optimize=True, compress_level=9)
    return os.path.getsize(p)


def grid2(im):
    """统一 2px 像素网格：BOX 降采样后 NEAREST 放大，奇数尺寸裁边。"""
    w, h = im.size
    lw, lh = (w + 1) // 2, (h + 1) // 2
    small = im.convert('RGBA').resize((lw, lh), Image.BOX)
    small = quantize(small)
    big = small.resize((lw * 2, lh * 2), Image.NEAREST)
    return big.crop((0, 0, w, h))


def quantize(im, colors=64):
    rgba = im.convert('RGBA')
    rgb = rgba.convert('RGB').quantize(colors=colors, method=Image.FASTOCTREE).convert('RGB')
    rgb.putalpha(rgba.getchannel('A').point(lambda a: 255 if a > 96 else 0))
    return rgb


def paste(dst, src, xy, size=None):
    """把带透明通道的素材按目标尺寸贴到画布上。"""
    s = src.resize(size, Image.NEAREST) if size else src
    dst.alpha_composite(s, (int(xy[0]), int(xy[1])))


# ---------------------------------------------------------------- 道具组
def build_props():
    W, H = 236, 148
    out = Image.new('RGBA', (W, H), (0, 0, 0, 0))

    # 木桌沿 + 红绒桌布：横向铺满，位于底部，负责遮住商人下半身
    wood = load('decor/wood_table.png')
    for x in range(0, W, 118):
        paste(out, wood, (x, H - 26), (118, 26))
    velvet = load('decor/velvet_table.png')
    for x in range(0, W, 112):
        paste(out, velvet, (x, H - 62), (112, 40))

    # 左侧鸢尾徽章牌（蓝底金框 + 金色鸢尾花）
    banner = load('decor/banner_blue.png')
    paste(out, banner, (2, 42), (58, 76))
    fleur = load('decor/fleur_de_lis.png')
    paste(out, fleur, (16, 60), (30, 30))

    # 中间白色大钻石 + 高光
    gem = load('resources/gem_white.png')
    paste(out, gem, (62, 78), (64, 57))
    spk = load('decor/sparkles.png')
    paste(out, spk, (104, 72), (34, 28))

    # 右侧四种筹码堆，错落叠放（金 / 蓝 / 绿 / 红）
    stacks = [('stack_gold', 128, 62), ('stack_blue', 158, 54),
              ('stack_green', 186, 66), ('stack_red', 206, 58)]
    for name, x, y in stacks:
        paste(out, load('resources/' + name + '.png'), (x, y), (44, 52))
    # 散落的单枚筹码与宝石，压在筹码堆前
    for name, x, y in [('chip_white', 138, 112), ('gem_red', 182, 108),
                       ('gem_blue', 214, 106)]:
        paste(out, load('resources/' + name + '.png'), (x, y),
              (30, 27) if name.startswith('gem') else (22, 22))
    return grid2(out)


# ---------------------------------------------------------------- 点阵字标
def pixel_text(text, color, px=18, bold=1):
    """中文字模 -> 硬边点阵字（透明底）。

    不做降采样：20px 以下的中文字降采样到 10px 会让「敬请期待」这类
    多笔画字断笔、糊成一团。改为 18px 渲染 + 1px 描边加粗 + 二值化，
    得到约 2px 粗的硬边笔画，既清晰又与 2px 网格素材同调，且 1:1
    显示不需要运行时插值。
    """
    font = ImageFont.truetype(FONT, px)
    probe = ImageDraw.Draw(Image.new('L', (1, 1)))
    box = probe.textbbox((0, 0), text, font=font, stroke_width=bold)
    w, h = box[2] - box[0] + 6, box[3] - box[1] + 6
    mask = Image.new('L', (w, h), 0)
    d = ImageDraw.Draw(mask)
    d.text((3 - box[0], 3 - box[1]), text, font=font, fill=255,
           stroke_width=bold, stroke_fill=255)
    alpha = mask.point(lambda v: 255 if v > 105 else 0)
    out = Image.new('RGBA', alpha.size, color + (0,))
    out.putalpha(alpha)
    return out


# 标签 -> (文字, 颜色)。颜色与所在容器底色配对。
TEXT_JOBS = {
    'txt_mode_standard':   ('标准模式', (61, 26, 21)),
    'txt_mode_entertain':  ('娱乐模式', (61, 26, 21)),
    'txt_panel_standard':  ('标准模式', (255, 233, 176)),
    'txt_panel_entertain': ('娱乐模式', (255, 233, 176)),
    'txt_quick':           ('开始人机对局', (255, 248, 228)),
    'txt_create':          ('创建房间', (255, 248, 228)),
    'txt_join':            ('加入房间', (255, 248, 228)),
    'txt_more':            ('更多玩法', (255, 233, 176)),
    'txt_up_draft':        ('轮抽模式', (216, 196, 166)),
    'txt_up_team':         ('双人协作', (216, 196, 166)),
    'txt_up_custom':       ('自定义规则', (216, 196, 166)),
    'txt_coming':          ('敬请期待', (190, 170, 145)),
    # 主页是常驻当前项，底色是金色高亮牌，必须用深字才看得清
    'txt_nav_home':        ('主页', (61, 26, 21)),
    'txt_nav_records':     ('对局战绩', (255, 233, 176)),
    'txt_nav_rules':       ('游戏规则', (255, 233, 176)),
    'txt_nav_settings':    ('对局设置', (255, 233, 176)),
    'txt_nav_ranking':     ('天梯榜', (255, 233, 176)),
    'txt_nav_friends':     ('好友', (255, 233, 176)),
    'txt_nav_guild':       ('公会', (255, 233, 176)),
    'txt_nav_activity':    ('活动', (255, 233, 176)),
    'txt_players':         ('对局人数', (91, 58, 40)),
}


# ---------------------------------------------------------------- 卡片材质
def build_card(selected=False):
    """厚金边 + 天鹅绒底 + 四角金饰；选中态换亮绿发光边。"""
    W, H = 186, 247
    im = Image.new('RGBA', (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)

    velvet = load('mode/velvet_red.png' if selected else 'mode/velvet_blue.png')
    for y in range(0, H, 64):
        for x in range(0, W, 64):
            im.alpha_composite(velvet, (x, y))
    # 内区压暗，让插画与标题条更突出
    shade = Image.new('RGBA', (W, H), (24, 8, 14, 92))
    im = Image.alpha_composite(im, shade)
    d = ImageDraw.Draw(im)

    edge = (122, 231, 178) if selected else (255, 217, 138)
    deep = (32, 96, 62) if selected else (138, 84, 28)
    # 三层硬边框：外深棕 / 中亮金 / 内深棕
    for inset, col, width in [(0, deep, 4), (4, edge, 4), (8, deep, 2)]:
        d.rectangle([inset, inset, W - 1 - inset, H - 1 - inset],
                    outline=col, width=width)
    # 四角 12px 金色包角（像素风方块，不用圆角）
    for cx, cy in [(2, 2), (W - 14, 2), (2, H - 14), (W - 14, H - 14)]:
        d.rectangle([cx, cy, cx + 12, cy + 12], fill=edge)
        d.rectangle([cx + 3, cy + 3, cx + 9, cy + 9], fill=deep)
        d.rectangle([cx + 5, cy + 5, cx + 7, cy + 7], fill=edge)
    # 底部标题条托底（CSS 的 nameplate 会盖在上方，这里只补两侧金线）
    d.rectangle([10, H - 76, W - 11, H - 74], fill=edge)
    return im


def build_panel():
    """雕花羊皮纸 + 厚金边 + 四角包角，替换原来细金线的浅米色框。"""
    W, H = 321, 295
    im = Image.new('RGBA', (W, H), (255, 243, 214, 255))
    d = ImageDraw.Draw(im)
    # 羊皮纸纹理：横向浅色斑驳，硬边不抗锯齿
    for y in range(6, H - 6, 7):
        d.line([(6, y), (W - 7, y)], fill=(246, 230, 192), width=1)
    edge, deep = (255, 217, 138), (138, 84, 28)
    for inset, col, width in [(0, deep, 4), (4, edge, 4), (8, deep, 2)]:
        d.rectangle([inset, inset, W - 1 - inset, H - 1 - inset],
                    outline=col, width=width)
    for cx, cy in [(2, 2), (W - 14, 2), (2, H - 14), (W - 14, H - 14)]:
        d.rectangle([cx, cy, cx + 12, cy + 12], fill=edge)
        d.rectangle([cx + 3, cy + 3, cx + 9, cy + 9], fill=deep)
        d.rectangle([cx + 5, cy + 5, cx + 7, cy + 7], fill=edge)
    # 顶部装饰横线，呼应参考图面板上沿
    d.rectangle([14, 12, W - 15, 14], fill=edge)
    d.rectangle([14, H - 14, W - 15, H - 12], fill=edge)
    return im


def build_ribbon():
    """跨沿红绶带：比原 210x38 更宽，压在面板上沿之外。"""
    src = load('decor/ribbon_red.png').resize((260, 46), Image.NEAREST)
    return grid2(src)


# ---------------------------------------------------------------- 原神主题
def build_genshin_theme():
    """把 169KB 的 JPEG atlas 重压成 ~40KB，其余 CSS 原样保留。"""
    if not os.path.isfile(GITHUB_OLD):
        return None
    src = open(GITHUB_OLD, encoding='utf-8', errors='ignore').read()
    m = re.search(r'data:image/jpeg;base64,([A-Za-z0-9+/=]+)', src)
    if not m:
        return None
    raw = base64.b64decode(m.group(1))
    im = Image.open(io.BytesIO(raw)).convert('RGB')
    # 3x3 atlas 用于主题缩略图，缩小到 2/3 后按低质量 JPEG 重编码
    im = im.resize((int(im.width * 0.7), int(im.height * 0.7)), Image.LANCZOS)
    buf = io.BytesIO()
    im.save(buf, 'JPEG', quality=52, optimize=True, progressive=False)
    data = buf.getvalue()
    b64 = base64.b64encode(data).decode('ascii')
    out = src[:m.start(1)] + b64 + src[m.end(1):]
    out = ('/* 由 preview/prepare-lobby-decor.py 生成，请勿手工编辑。\n'
           '   原主题来自 git 820f5e8^:pages/index/theme-genshin.wxss；\n'
           '   JPEG atlas %.1fKB -> %.1fKB（70%% 尺寸 / q52），\n'
           '   目的是让主题回到主包而不突破 2MiB 上限。 */\n'
           % (len(raw) / 1024, len(data) / 1024)) + out
    open(THEME_OUT, 'w', encoding='utf-8').write(out)
    return len(raw), len(data), len(out.encode())


def main():
    print('=== 左下道具组 ===')
    print('%-34s %8d B' % ('decor/props_table.png', save('decor/props_table.png', build_props())))

    print('\n=== 点阵字标 ===')
    total = 0
    for name, (text, color) in TEXT_JOBS.items():
        im = pixel_text(text, color)
        n = save('text/' + name + '.png', im)
        total += n
        print('%-34s %4dx%-4d %6d B' % (name, im.width, im.height, n))
    print('字标合计 %.1fKB' % (total / 1024))

    print('\n=== 卡片 / 面板 / 绶带 ===')
    for name, fn in [('card_pixel_186x247.png', lambda: build_card(False)),
                     ('card_pixel_selected_186x247.png', lambda: build_card(True)),
                     ('panel_pixel_321x295.png', build_panel),
                     ('ribbon_pixel_260x46.png', build_ribbon)]:
        print('%-34s %8d B' % (name, save('kit/' + name, fn())))

    print('\n=== 原神主题 ===')
    r = build_genshin_theme()
    if r:
        print('atlas %.1fKB -> %.1fKB，wxss %.1fKB' % (r[0] / 1024, r[1] / 1024, r[2] / 1024))
    else:
        print('跳过（缺少 %s）' % GITHUB_OLD)


if __name__ == '__main__':
    main()
