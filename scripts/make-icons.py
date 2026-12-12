#!/usr/bin/env python3
"""Draw the extension icons in icons/.

Run from the repository root:

    python3 scripts/make-icons.py          # write icons/icon-{16,32,48,128}.png
    python3 scripts/make-icons.py --check  # compare with the files in icons/, write nothing

Needs Pillow (https://pypi.org/project/pillow/).

The icon is two tilted cards on a dark rounded square, with a four-point star
on the front card. The script draws one 512 x 512 master image and scales it
down to each size with Lanczos resampling. All sizes and positions below are
in pixels of the 512 x 512 master.

The script that made the first icons (commit cef3dc8) is not in the
repository. The shapes below were measured from those icons, so the output
is close to them but not identical: see --check.
"""

import argparse
import math
import sys
from pathlib import Path

from PIL import Image, ImageDraw

MASTER = 512
SIZES = (16, 32, 48, 128)

# Colors (RGB).
BACKGROUND = (0x1F, 0x23, 0x28)
BACK_CARD = (0x59, 0x63, 0x6E)
FRONT_CARD = (0xF5, 0xF1, 0xE6)
STAR = (0xC4, 0x78, 0x20)

BACKGROUND_RADIUS = 110.1

# Both cards have the same size. 229.8 x 320.5 is close to the 63 x 88 mm
# shape of a Magic card.
CARD_WIDTH = 229.8
CARD_HEIGHT = 320.5
CARD_RADIUS = 22.0

# Center (x, y) and angle in degrees. A positive angle turns clockwise.
BACK_CARD_CENTER = (227.8, 263.9)
BACK_CARD_ANGLE = -13.9
FRONT_CARD_CENTER = (279.3, 265.8)
FRONT_CARD_ANGLE = 8.2

# The star has four tips and four inner points, joined by straight lines.
STAR_CENTER = (286.0, 260.1)
STAR_HALF_WIDTH = 75.6   # center to the left and right tips
STAR_HALF_HEIGHT = 81.2  # center to the top and bottom tips
STAR_INNER = (0.22, 0.23)  # inner points, as a fraction of the half width and half height

CORNER_STEPS = 24  # line segments in each rounded card corner


def turn(points, center, angle):
    """Turn points (relative to the origin) by angle degrees and move them to center."""
    cos, sin = math.cos(math.radians(angle)), math.sin(math.radians(angle))
    cx, cy = center
    return [(cx + x * cos - y * sin, cy + x * sin + y * cos) for x, y in points]


def card(center, angle):
    """Outline of a rounded rectangle, turned by angle degrees."""
    hw, hh, r = CARD_WIDTH / 2, CARD_HEIGHT / 2, CARD_RADIUS
    points = []
    for sx, sy, start in ((1, -1, -90), (1, 1, 0), (-1, 1, 90), (-1, -1, 180)):
        ccx, ccy = sx * (hw - r), sy * (hh - r)
        for i in range(CORNER_STEPS + 1):
            a = math.radians(start + 90 * i / CORNER_STEPS)
            points.append((ccx + r * math.cos(a), ccy + r * math.sin(a)))
    return turn(points, center, angle)


def star():
    rx, ry = STAR_HALF_WIDTH, STAR_HALF_HEIGHT
    kx, ky = STAR_INNER[0] * rx, STAR_INNER[1] * ry
    points = [(0, -ry), (kx, -ky), (rx, 0), (kx, ky), (0, ry), (-kx, ky), (-rx, 0), (-kx, -ky)]
    return turn(points, STAR_CENTER, 0)


def draw_master():
    image = Image.new("RGBA", (MASTER, MASTER), (0, 0, 0, 0))
    draw = ImageDraw.Draw(image)
    draw.rounded_rectangle((0, 0, MASTER - 1, MASTER - 1), radius=BACKGROUND_RADIUS, fill=BACKGROUND)
    draw.polygon(card(BACK_CARD_CENTER, BACK_CARD_ANGLE), fill=BACK_CARD)
    draw.polygon(card(FRONT_CARD_CENTER, FRONT_CARD_ANGLE), fill=FRONT_CARD)
    draw.polygon(star(), fill=STAR)
    return image


def difference(a, b):
    """Mean and largest difference per channel (0 to 255), with color weighted by alpha."""
    pa, pb = a.tobytes(), b.tobytes()
    total, largest = 0.0, 0.0
    for i in range(0, len(pa), 4):
        a1, a2 = pa[i + 3], pb[i + 3]
        for d in [pa[i + c] * a1 / 255 - pb[i + c] * a2 / 255 for c in range(3)] + [a1 - a2]:
            total += abs(d)
            largest = max(largest, abs(d))
    return total / len(pa), largest


def main():
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--check", action="store_true",
                        help="compare with the files in icons/ and write nothing")
    parser.add_argument("--max-mean", type=float, default=1.0,
                        help="with --check, fail if the mean difference is larger (default 1.0)")
    args = parser.parse_args()

    out_dir = Path("icons")
    if not out_dir.is_dir():
        sys.exit("Run this script from the repository root.")

    master = draw_master()
    failed = False
    for size in SIZES:
        icon = master.resize((size, size), Image.LANCZOS)
        path = out_dir / f"icon-{size}.png"
        if args.check:
            mean, largest = difference(icon, Image.open(path).convert("RGBA"))
            ok = mean <= args.max_mean
            failed |= not ok
            print(f"{path}: mean difference {mean:.2f}, largest {largest:.0f} (of 255) {'ok' if ok else 'TOO DIFFERENT'}")
        else:
            icon.save(path, optimize=True)
            print(f"Wrote {path}")
    if failed:
        sys.exit(1)


if __name__ == "__main__":
    main()
