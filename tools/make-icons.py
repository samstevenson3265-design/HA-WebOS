#!/usr/bin/env python3
"""Draws the app icons (needs Pillow): app/icon.png (80), app/largeIcon.png (130),
webosbrew/icon160.png (160). Run from the repo root: python3 tools/make-icons.py"""
import os
from PIL import Image, ImageDraw

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
S = 1024  # draw big, then shrink for smooth edges


def gradient(size, top, bottom):
    img = Image.new('RGB', (size, size), top)
    px = img.load()
    for y in range(size):
        for x in range(size):
            t = (x + y) / (2 * (size - 1))
            px[x, y] = tuple(int(top[i] + (bottom[i] - top[i]) * t) for i in range(3))
    return img


def draw_icon():
    bg = gradient(S, (70, 180, 255), (124, 108, 255)).convert('RGBA')
    mask = Image.new('L', (S, S), 0)
    ImageDraw.Draw(mask).rounded_rectangle([0, 0, S - 1, S - 1], radius=int(S * 0.22), fill=255)
    out = Image.new('RGBA', (S, S), (0, 0, 0, 0))
    out.paste(bg, (0, 0), mask)

    d = ImageDraw.Draw(out)
    w = int(S * 0.065)
    white = (255, 255, 255, 255)

    def p(x, y):  # icon drawn on a 24-unit grid like the in-app icons, with padding
        pad = S * 0.16
        k = (S - 2 * pad) / 24
        return (pad + x * k, pad + y * k)

    # roof, walls, door (same shape as the in-app "home" icon)
    d.line([p(3, 10.5), p(12, 3), p(21, 10.5)], fill=white, width=w, joint='curve')
    d.line([p(5, 9), p(5, 20), p(19, 20), p(19, 9)], fill=white, width=w, joint='curve')
    d.line([p(10, 20), p(10, 14), p(14, 14), p(14, 20)], fill=white, width=w, joint='curve')
    r = w / 2
    for pt in [p(3, 10.5), p(21, 10.5), p(5, 20), p(19, 20)]:
        d.ellipse([pt[0] - r, pt[1] - r, pt[0] + r, pt[1] + r], fill=white)
    return out


def main():
    icon = draw_icon()
    targets = [
        (os.path.join(ROOT, 'app', 'icon.png'), 80),
        (os.path.join(ROOT, 'app', 'largeIcon.png'), 130),
        (os.path.join(ROOT, 'webosbrew', 'icon160.png'), 160),
    ]
    for path, size in targets:
        os.makedirs(os.path.dirname(path), exist_ok=True)
        icon.resize((size, size), Image.LANCZOS).save(path)
        print('wrote', os.path.relpath(path, ROOT), size)


if __name__ == '__main__':
    main()
