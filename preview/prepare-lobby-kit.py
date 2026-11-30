#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
把文艺复兴像素素材包里的 9-slice 小 tile 预扩展成舞台目标尺寸的成品 PNG。

为什么预扩展而不是在 WXSS 里用 border-image：
  小程序 WXSS 的 border-image 兼容性不确定（Skyline 明确不支持），
  而舞台是固定 1080x560，尺寸全部写死，离线扩展成静态图片最稳，
  预览与真机看到的是同一张图，也不需要运行时九宫格计算。

用法： /usr/bin/python3 preview/prepare-lobby-kit.py
源：  ../tmp/rena/assets/**
产出：../splendor-assets/lobby2/kit/**（工程外，不进小程序包）

⚠️ 本脚本只重建 kit/ 下的成品 PNG。完整链路（顺序不能乱）：
     prepare-lobby-kit.py -> pixelize-lobby.py -> build-lobby-inline.py
     -> node preview/build.js
   少了 pixelize 会丢掉统一像素网格，少了 inline 小程序端图片全空。
   bg/ mode/ ui/ 三个目录的成品来自素材包导出，不由本脚本生成。
"""
import os
from PIL import Image

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PACK = os.path.normpath(os.path.join(ROOT, '..', 'tmp', 'rena', 'assets'))
OUT = os.path.normpath(os.path.join(ROOT, '..', 'splendor-assets', 'lobby2', 'kit'))
os.makedirs(OUT, exist_ok=True)


def load(rel):
    return Image.open(os.path.join(PACK, rel)).convert('RGBA')


def nine_slice(src, w, h, s=(10, 10, 10, 10)):
    """s = (top, right, bottom, left)。四角不拉伸，四边单向拉伸，中间双向拉伸。"""
    W, H = src.size
    t, r, b, l = s
    parts = {
        'tl': src.crop((0, 0, l, t)),
        'tc': src.crop((l, 0, W - r, t)),
        'tr': src.crop((W - r, 0, W, t)),
        'ml': src.crop((0, t, l, H - b)),
        'mc': src.crop((l, t, W - r, H - b)),
        'mr': src.crop((W - r, t, W, H - b)),
        'bl': src.crop((0, H - b, l, H)),
        'bc': src.crop((l, H - b, W - r, H)),
        'br': src.crop((W - r, H - b, W, H)),
    }
    iw, ih = w - l - r, h - t - b
    out = Image.new('RGBA', (w, h))
    out.paste(parts['tl'], (0, 0))
    out.paste(parts['tc'].resize((iw, t), Image.NEAREST), (l, 0))
    out.paste(parts['tr'], (w - r, 0))
    out.paste(parts['ml'].resize((l, ih), Image.NEAREST), (0, t))
    out.paste(parts['mc'].resize((iw, ih), Image.NEAREST), (l, t))
    out.paste(parts['mr'].resize((r, ih), Image.NEAREST), (w - r, t))
    out.paste(parts['bl'], (0, h - b))
    out.paste(parts['bc'].resize((iw, b), Image.NEAREST), (l, h - b))
    out.paste(parts['br'], (w - r, h - b))
    return out


def quantize_rgba(im, colors=96):
    """RGB 量化 + alpha 二值化，控制体积；像素风不需要渐变透明。"""
    rgb = im.convert('RGB').quantize(colors=colors, method=Image.FASTOCTREE).convert('RGB')
    alpha = im.getchannel('A').point(lambda a: 255 if a > 96 else 0)
    rgb.putalpha(alpha)
    return rgb


def save(name, im, colors=None):
    if colors:
        im = quantize_rgba(im, colors)
    p = os.path.join(OUT, name)
    im.save(p, 'PNG', optimize=True)
    return os.path.getsize(p)


def emit(name, rel, w, h, s=(10, 10, 10, 10)):
    return save(name, nine_slice(load(rel), w, h, s))


def scaled(name, rel, w, h, colors=None):
    # 缩小时用最近邻，保住像素颗粒；运行时再由 image-rendering:pixelated 放大
    return save(name, load(rel).resize((w, h), Image.NEAREST), colors)


jobs = []

# --- 容器 ---
jobs.append(('panel_321x295.png', emit('panel_321x295.png', 'ui/panel_parchment.png', 321, 295)))
jobs.append(('dialog_560x560.png', emit('dialog_560x560.png', 'ui/panel_parchment.png', 560, 560)))
jobs.append(('card_186x247.png', emit('card_186x247.png', 'ui/card_normal.png', 186, 247)))
jobs.append(('card_selected_186x247.png', emit('card_selected_186x247.png', 'ui/card_selected.png', 186, 247)))
jobs.append(('slot_120x50.png', emit('slot_120x50.png', 'ui/card_locked.png', 120, 50)))

# --- 按钮 ---
jobs.append(('btn_red_285x52.png', emit('btn_red_285x52.png', 'ui/button_red_normal.png', 285, 52)))
jobs.append(('btn_blue_138x40.png', emit('btn_blue_138x40.png', 'ui/button_blue_normal.png', 138, 40)))
jobs.append(('btn_green_138x40.png', emit('btn_green_138x40.png', 'ui/button_green_normal.png', 138, 40)))
jobs.append(('btn_burgundy_112x50.png', emit('btn_burgundy_112x50.png', 'ui/button_burgundy_normal.png', 112, 50)))
jobs.append(('count_75x36.png', emit('count_75x36.png', 'ui/count_normal.png', 75, 36)))
jobs.append(('count_selected_75x36.png', emit('count_selected_75x36.png', 'ui/count_selected.png', 75, 36)))
# 模式卡底部标题条，单独出一张，避免把 75x36 的人数按钮横向拉变形
jobs.append(('nameplate_166x52.png', emit('nameplate_166x52.png', 'ui/count_normal.png', 166, 52)))

# --- 框架条 ---
jobs.append(('nav_bar_966x54.png', emit('nav_bar_966x54.png', 'ui/nav_bar.png', 966, 54)))
jobs.append(('currency_bar_307x44.png', emit('currency_bar_307x44.png', 'ui/currency_bar.png', 307, 44)))
jobs.append(('player_bar_248x66.png', emit('player_bar_248x66.png', 'ui/player_bar.png', 248, 66)))
jobs.append(('avatar_frame_56x56.png', emit('avatar_frame_56x56.png', 'ui/avatar_frame.png', 56, 56)))

# --- 装饰与图标 ---
jobs.append(('ribbon_210x38.png', scaled('ribbon_210x38.png', 'decor/ribbon_red.png', 210, 38, 32)))
jobs.append(('check_30x30.png', scaled('check_30x30.png', 'state/check.png', 30, 30, 32)))
jobs.append(('lock_16x18.png', scaled('lock_16x18.png', 'state/lock.png', 16, 18, 32)))
jobs.append(('icon_coin.png', scaled('icon_coin.png', 'icons/coin.png', 22, 22, 32)))
jobs.append(('icon_gem.png', scaled('icon_gem.png', 'resources/gem_blue.png', 24, 22, 32)))
jobs.append(('icon_settings.png', scaled('icon_settings.png', 'icons/settings.png', 24, 24, 32)))
jobs.append(('icon_nav_guild.png', scaled('icon_nav_guild.png', 'icons/guild.png', 24, 24, 32)))
jobs.append(('icon_nav_activity.png', scaled('icon_nav_activity.png', 'icons/activity.png', 24, 24, 32)))
# 默认头像占位：素材包里的红帽商人肖像，替换原来的首字圆球
jobs.append(('avatar_44x44.png', scaled('avatar_44x44.png', 'avatar/merchant_red.png', 44, 44, 48)))

# --- 大图：母版降像素 + 低色数量化，控制主包体积 ---
jobs.append(('logo_200x114.png', scaled('logo_200x114.png', 'brand/title_logo.png', 200, 114, 48)))
jobs.append(('merchant_168x220.png', scaled('merchant_168x220.png', 'character/merchant_hero.png', 168, 220, 48)))

total = 0
for name, size in jobs:
    print('%7d  %s' % (size, name))
    total += size
print('-' * 40)
print('%7d  TOTAL (%d files)' % (total, len(jobs)))
