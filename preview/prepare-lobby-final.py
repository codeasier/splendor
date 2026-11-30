#!/usr/bin/env python3
"""Reproduce the visually approved lobby materials without stale external art.

Unchanged scene/portrait/logo art is recovered from the restored 8891ca5 runtime,
not from the unversioned lobby2 directory (which did not follow the rollback).
Complete mode paintings come directly from the user-supplied ZIP. No chip/gem
icons are assembled into mode art. All outputs stay outside the mini program.

Run: /usr/bin/python3 preview/prepare-lobby-final.py
Then: /usr/bin/python3 preview/build-lobby-inline.py
"""
import argparse
import hashlib
import io
import json
import random
import subprocess
import zipfile
from pathlib import Path

from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parents[1]
BASELINE = '8891ca529e1df8ad08441229737eedc411add082'
ARCHIVE_SHA = 'e523ed6f21f31d1eb1f9fb5b937e6052c12dcf4255253c0e762d95f4b2d27714'


def baseline_file(path):
    return subprocess.check_output(['git', 'show', BASELINE + ':' + path], cwd=ROOT)


def mix(a, b, t):
    return tuple(int(a[i] * (1 - t) + b[i] * t) for i in range(3)) + (255,)


def polygon(w, h, inset=0):
    l, t, r, b = inset, inset, w - 1 - inset, h - 1 - inset
    return [(l + 6, t), (r - 6, t), (r - 6, t + 2), (r - 2, t + 2),
            (r - 2, t + 6), (r, t + 6), (r, b - 6), (r - 2, b - 6),
            (r - 2, b - 2), (r - 6, b - 2), (r - 6, b), (l + 6, b),
            (l + 6, b - 2), (l + 2, b - 2), (l + 2, b - 6), (l, b - 6),
            (l, t + 6), (l + 2, t + 6), (l + 2, t + 2), (l + 6, t + 2)]


def card_frame(out):
    """Exactly the approved complete 4:5 frame and separate contour highlight."""
    w, h = 200, 250
    im = Image.new('RGBA', (w, h))
    d = ImageDraw.Draw(im)
    ink, lo = (46, 18, 9, 255), (122, 80, 28, 255)
    gold, hi = (217, 178, 92, 255), (255, 230, 168, 255)
    d.polygon(polygon(w, h), fill=ink)
    d.polygon(polygon(w, h, 2), fill=(91, 58, 22, 255))
    d.polygon(polygon(w, h, 4), fill=gold)
    d.rectangle((12, 12, w - 13, h - 13), fill=(78, 44, 21, 255))
    d.rectangle((14, 14, w - 15, h - 15), fill=(0, 0, 0, 0))
    d.line((10, 4, w - 11, 4), fill=hi, width=2)
    d.line((4, 10, 4, h - 11), fill=hi, width=2)
    d.line((10, h - 6, w - 11, h - 6), fill=(110, 66, 24, 255), width=2)
    d.line((w - 6, 10, w - 6, h - 11), fill=(110, 66, 24, 255), width=2)
    etch = (166, 126, 61, 255)
    for y in (8, h - 9):
        for x in range(28, w - 38, 14):
            d.line([(x, y), (x + 7, y - 2), (x + 14, y),
                    (x + 7, y + 2), (x, y)], fill=etch)
    for x in (8, w - 9):
        for y in range(28, h - 38, 14):
            d.line([(x, y), (x - 2, y + 7), (x, y + 14),
                    (x + 2, y + 7), (x, y)], fill=etch)
    for cx, cy in ((12, 12), (w - 13, 12), (12, h - 13), (w - 13, h - 13)):
        motifs = [(-1, -8, 1, -6), (-3, -6, 3, -4), (-5, -4, -3, -2),
                  (3, -4, 5, -2), (-3, -2, 3, 4), (-8, 0, 8, 2),
                  (-6, 2, 6, 4), (-2, 4, 2, 7), (-6, 7, 6, 9)]
        for xa, ya, xb, yb in motifs:
            d.rectangle((cx + xa, cy + ya, cx + xb, cy + yb), fill=lo)
            d.line((cx + xa, cy + ya, cx + xb, cy + ya), fill=hi)
        d.rectangle((cx - 2, cy - 1, cx + 2, cy + 3), fill=(25, 93, 62, 255))
        d.rectangle((cx - 1, cy, cx + 1, cy + 2), fill=(74, 178, 119, 255))
        d.point((cx - 1, cy), fill=hi)
    im.resize((400, 500), Image.NEAREST).save(out / 'card-frame.png')
    glow = Image.new('RGBA', (w, h))
    gd = ImageDraw.Draw(glow)
    gd.line(polygon(w, h) + [polygon(w, h)[0]], fill=(69, 204, 144, 255), width=2)
    glow.resize((400, 500), Image.NEAREST).save(out / 'card-selection.png')
    assert im.getpixel((100, 125))[3] == glow.getpixel((100, 125))[3] == 0


def repair_button(source, destination, base, pressed=False):
    """Keep metal rim, corner studs, alpha and every pixel below the top band."""
    src = Image.open(source).convert('RGBA')
    im = src.copy()
    d = ImageDraw.Draw(im)
    w, h = im.size
    body = mix(base, (0, 0, 0), .26) if pressed else base + (255,)
    hi = mix(base, (255, 255, 255), .46)
    d.rectangle((22, 6, w - 23, 14), fill=body)
    d.rectangle((22, 7, w - 23, 10), fill=mix(hi, (0, 0, 0), .55) if pressed else hi)
    d.rectangle((22, 11, w - 23, 12), fill=mix(hi, body, .55))
    d.line((24, 5, w - 25, 5), fill=(217, 178, 92, 255))
    assert im.crop((0, 15, w, h)).tobytes() == src.crop((0, 15, w, h)).tobytes()
    assert im.getchannel('A').tobytes() == src.getchannel('A').tobytes()
    im.save(destination)


def button_slices(path):
    """Fixed-height horizontal 3-slice: preserve both bevels, stretch only face."""
    im = Image.open(path).convert('RGBA')
    w, h = im.size
    pieces = {
        'left': im.crop((0, 0, 24, h)),
        'middle': im.crop((w // 2, 0, w // 2 + 2, h)),
        'right': im.crop((w - 24, 0, w, h)),
    }
    rebuilt = Image.new('RGBA', im.size)
    rebuilt.paste(pieces['left'], (0, 0))
    rebuilt.paste(pieces['middle'].resize((w - 48, h), Image.NEAREST), (24, 0))
    rebuilt.paste(pieces['right'], (w - 24, 0))
    assert rebuilt.tobytes() == im.tobytes(), 'Button centre is not safe to stretch: ' + str(path)
    return pieces


def panel_slices(im, output):
    """Keep full fleur corners inside 30px caps, independently extend edges."""
    w, h = im.size
    xs, ys = (0, 30, w - 30, w), (0, 30, h - 30, h)
    rebuilt = Image.new('RGBA', im.size)
    for row, vertical in enumerate(('top', 'middle', 'bottom')):
        for col, horizontal in enumerate(('left', 'center', 'right')):
            box = (xs[col], ys[row], xs[col + 1], ys[row + 1])
            piece = im.crop(box)
            rebuilt.paste(piece, (xs[col], ys[row]))
    assert rebuilt.tobytes() == im.tobytes(), 'Panel slice boundaries changed material pixels'


def compose_panel(im, width, height):
    """Offline nine-slice: one raster avoids seams under fractional stage scale."""
    sw, sh = im.size
    sx, sy = (0, 30, sw - 30, sw), (0, 30, sh - 30, sh)
    dx, dy = (0, 30, width - 30, width), (0, 30, height - 30, height)
    out = Image.new('RGBA', (width, height))
    for row in range(3):
        for col in range(3):
            piece = im.crop((sx[col], sy[row], sx[col + 1], sy[row + 1]))
            piece = piece.resize((dx[col + 1] - dx[col], dy[row + 1] - dy[row]), Image.NEAREST)
            out.paste(piece, (dx[col], dy[row]))
    # Keep all carving and aged paper at the rim; use one unchanged paper
    # sample behind the window instead of duplicating noisy full-size centres.
    ImageDraw.Draw(out).rectangle((26, 26, width - 27, height - 27), fill=(0, 0, 0, 0))
    for source_box, target_box in [
        ((0, 0, 26, 26), (0, 0, 26, 26)),
        ((sw - 26, 0, sw, 26), (width - 26, 0, width, 26)),
        ((0, sh - 26, 26, sh), (0, height - 26, 26, height)),
        ((sw - 26, sh - 26, sw, sh), (width - 26, height - 26, width, height)),
    ]:
        assert im.crop(source_box).tobytes() == out.crop(target_box).tobytes(), 'Panel carving changed'
    return out


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    local_archive = ROOT / '.tmp/splendor_renaissance_pixel_wechat.zip'
    external_archive = ROOT.parent / 'splendor-assets/splendor_renaissance_pixel_wechat.zip'
    parser.add_argument('--archive', type=Path,
                        default=local_archive if local_archive.is_file() else external_archive)
    parser.add_argument('--relocate-archive', action='store_true',
                        help='Move the verified >2MB source ZIP outside the mini-program scan root, retaining its bytes.')
    parser.add_argument('--output', type=Path,
                        default=ROOT.parent / 'splendor-assets/lobby-final')
    args = parser.parse_args()
    raw = args.archive.read_bytes()
    if hashlib.sha256(raw).hexdigest() != ARCHIVE_SHA:
        raise SystemExit('素材包与已确认版本不一致，请先重新验收，不自动替换美术。')
    if args.relocate_archive and args.archive.resolve() != external_archive.resolve():
        if external_archive.exists():
            raise SystemExit('外部素材包已存在，不覆盖：' + str(external_archive))
        args.archive.rename(external_archive)
        assert hashlib.sha256(external_archive.read_bytes()).hexdigest() == ARCHIVE_SHA
        print('Source ZIP preserved outside the compiler scan root:', external_archive)
    manifest = json.loads(baseline_file('preview/h5-assets/manifest.json'))
    output = args.output
    output.mkdir(parents=True, exist_ok=True)
    for key, filename in manifest.items():
        rel = key.replace('../../assets/lobby2/', '')
        destination = output / rel
        destination.parent.mkdir(parents=True, exist_ok=True)
        im = Image.open(io.BytesIO(baseline_file('preview/h5-assets/' + filename)))
        im.convert('RGBA').save(destination)
    final = output / 'final'
    final.mkdir(exist_ok=True)
    sources = {
        'standard.png': 'assets/mode/standard_art.png',
        'entertainment.png': 'assets/mode/entertainment_art.png',
        'velvet-blue.png': 'assets/mode/velvet_blue.png',
        'velvet-red.png': 'assets/mode/velvet_red.png',
        'check.png': 'assets/state/check.png',
        'play.png': 'assets/icons/play.png',
        'join.png': 'assets/icons/arrow_right.png',
    }
    with zipfile.ZipFile(io.BytesIO(raw)) as z:
        assert z.testzip() is None
        for name, source in sources.items():
            data = z.read(source)
            Image.open(io.BytesIO(data)).load()
            (final / name).write_bytes(data)
            assert (final / name).read_bytes() == data
    card_frame(final)
    rng = random.Random(400500)
    paper = Image.new('RGBA', (64, 64))
    for y in range(64):
        for x in range(64):
            v = rng.choice((-2, -1, 0, 0, 0, 1, 2))
            paper.putpixel((x, y), (246 + v, 230 + v, 196 + v, 255))
    paper.save(final / 'card-paper.png')
    for color, base, size in [('red', (230, 69, 53), '328x62'),
                              ('blue', (25, 117, 191), '160x44'),
                              ('green', (25, 137, 66), '160x44')]:
        for pressed in (False, True):
            name = 'btn_%s_%s%s.png' % (color, 'pressed_' if pressed else '', size)
            repair_button(output / 'kit' / name, final / name, base, pressed)
            pieces = button_slices(final / name)
            sizes = [('default', 312, 62), ('wide', 358, 62)] if color == 'red' else [('default', 151, 46), ('wide', 174, 46)]
            for bucket, width, height in sizes:
                cap = round(24 * height / pieces['left'].height)
                button = Image.new('RGBA', (width, height))
                button.paste(pieces['left'].resize((cap, height), Image.NEAREST), (0, 0))
                button.paste(pieces['middle'].resize((width - 2 * cap, height), Image.NEAREST), (cap, 0))
                button.paste(pieces['right'].resize((cap, height), Image.NEAREST), (width - cap, 0))
                button.save(final / ('btn_%s_%s%s.png' % (color, 'pressed_' if pressed else '', bucket)))
    for name, base in [('count_v4_82x40.png', (255, 231, 179)),
                       ('count_v4_selected_82x40.png', (255, 194, 56)),
                       ('nav_selected_140x50.png', (255, 194, 56))]:
        repair_button(output / 'kit' / name, final / name, base)
    src = Image.open(output / 'kit/panel_v4_364x314.png').convert('RGBA')
    im = src.copy()
    rng = random.Random(20261130)
    for y in range(20, im.height - 20):
        for x in range(20, im.width - 20):
            edge = min(x - 20, y - 20, im.width - 21 - x, im.height - 21 - y)
            delta = rng.choice((-2, -1, 0, 0, 0, 0, 1, 2)) - (2 if edge < 6 else 0)
            im.putpixel((x, y), (246 + delta, 230 + delta, 196 + delta, 255))
    for box in [(0, 0, im.width, 20), (0, im.height - 20, im.width, im.height),
                (0, 0, 20, im.height), (im.width - 20, 0, im.width, im.height)]:
        assert im.crop(box).tobytes() == src.crop(box).tobytes()
    assert im.getchannel('A').tobytes() == src.getchannel('A').tobytes()
    im.save(final / 'panel.png')
    panel_slices(im, final)
    im.crop((30, 30, 94, 94)).save(final / 'panel-paper.png')
    compose_panel(im, 364, 304).save(final / 'panel-default.png')
    compose_panel(im, 410, 304).save(final / 'panel-wide.png')
    (output / 'provenance.json').write_text(json.dumps({
        'baseline': BASELINE, 'archive_sha256': ARCHIVE_SHA, 'original_mode_art': sources,
        'unchanged_runtime_assets': len(manifest),
        'preservation': 'unchanged scene/logo/portrait and approved metal rim/thickness',
    }, ensure_ascii=False, indent=2))
    print('Prepared %d restored runtime assets + approved final components: %s' % (len(manifest), output))


if __name__ == '__main__':
    main()
