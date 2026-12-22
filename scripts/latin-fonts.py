#!/usr/bin/env python3
"""
Builds the Latin fonts served from public/fonts, and their style sheet
(src/assets/latin-fonts.css).

They came from Google Fonts: a style sheet on another origin held back the
first render of every page (in the app too, where offline it never came), and
the visitor's address went to Google before any consent. Served by the site,
they are there with the page, and nobody else is asked.

Each file is one of those Google serves (the Latin and Latin Extended subsets),
checked against its SHA-256 and written as it is, byte for byte: Lora and
Playfair Display reserve their names, which a modified version could not bear.
The style sheet declares the weights the interface had from Google.

The style sheet also declares, for the two fonts of the interface, a fallback
drawn with a font of the system brought to the same metrics (size-adjust and
the overrides): the text does not move when the real font takes its place.

Run it again only to change a source, a weight or a fallback:

    pip install fonttools brotli
    python3 scripts/latin-fonts.py

A file is served for a year without being asked for again (firebase.json): a
changed file needs a new name. Licenses: all under the SIL OFL 1.1
(public/fonts/latin-fonts.LICENSE.txt).
"""

import hashlib
import io
import os
import sys
import urllib.request

from fontTools.ttLib import TTFont
from fontTools.varLib import instancer

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "public", "fonts")
CSS = os.path.join(ROOT, "src", "assets", "latin-fonts.css")
GSTATIC = "https://fonts.gstatic.com/s"

RANGES = {
    "latin": "U+0000-00FF, U+0131, U+0152-0153, U+02BB-02BC, U+02C6, U+02DA, U+02DC, U+0304, "
    "U+0308, U+0329, U+2000-206F, U+20AC, U+2122, U+2191, U+2193, U+2212, U+2215, U+FEFF, U+FFFD",
    "latin-ext": "U+0100-02BA, U+02BD-02C5, U+02C7-02CC, U+02CE-02D7, U+02DD-02FF, U+0304, "
    "U+0308, U+0329, U+1D00-1DBF, U+1E00-1E9F, U+1EF2-1EFF, U+2020, U+20A0-20AB, U+20AD-20C4, "
    "U+2113, U+2C60-2C7F, U+A720-A7FF",
}

# (family, file prefix, weights: a range for a variable font or one weight,
#  {subset: (source path, SHA-256)}).
FONTS = [
    (
        "Manrope",
        "manrope",
        (400, 700),
        {
            "latin": (
                "manrope/v23/xn7gYHE41ni1AdIRggexSvfedN4.woff2",
                "8bd97e6bbbc1f602a8f791530eed1064c9a357d5731bbc76e3fc587fb068728f",
            ),
            "latin-ext": (
                "manrope/v23/xn7gYHE41ni1AdIRggmxSvfedN62Zw.woff2",
                "27eccb1f8944bc26f6511601bac9284786feb5e5bbb0c8035ff09ac63aaf7c52",
            ),
        },
    ),
    (
        "Playfair Display",
        "playfair-display",
        (600, 700),
        {
            "latin": (
                "playfairdisplay/v40/nuFiD-vYSZviVYUb_rj3ij__anPXDTzYgEM86xQ.woff2",
                "5d91eb5d522a03081946c44c8ca17c902230dfed5f0f9b5014262135d47b15b2",
            ),
            "latin-ext": (
                "playfairdisplay/v40/nuFiD-vYSZviVYUb_rj3ij__anPXDTLYgEM86xRbPQ.woff2",
                "5628567856d60d714e7a35bcac9e3de08b336d63b12138f61b970990a1ee9547",
            ),
        },
    ),
    (
        "Frank Ruhl Libre",
        "frank-ruhl-libre",
        (400, 700),
        {
            "latin": (
                "frankruhllibre/v23/j8_w6_fAw7jrcalD7oKYNX0QfAnPW7Dl4brkiY8.woff2",
                "45643b397ce1fff9d37096392e3662d3cc6a4e1dd98748c93e32b2c8a20336f1",
            ),
            "latin-ext": (
                "frankruhllibre/v23/j8_w6_fAw7jrcalD7oKYNX0QfAnPW77l4brkiY-xBg.woff2",
                "2bee6eb093cac799c4d4fafeae8a054b2c6acdd000dff16facbead136b9c9f75",
            ),
        },
    ),
    (
        "Lora",
        "lora",
        (400, 700),
        {
            "latin": (
                "lora/v37/0QIvMX1D_JOuMwr7I_FMl_E.woff2",
                "6b102ab35aa1f2b315788bb4853434ed1e52137603bf7a3da71a682276748d45",
            ),
            "latin-ext": (
                "lora/v37/0QIvMX1D_JOuMwT7I_FMl_GW8g.woff2",
                "55606fbc76dc232c5beb8ef584d7b4f7f76e31a9f27877112e75484356462781",
            ),
        },
    ),
    (
        "Nunito",
        "nunito",
        (400, 700),
        {
            "latin": (
                "nunito/v32/XRXV3I6Li01BKofINeaBTMnFcQ.woff2",
                "20fc9b6fc618e7c3c68d3ac750a2a5dfbceb8521675458d2cea580b5693e4798",
            ),
            "latin-ext": (
                "nunito/v32/XRXV3I6Li01BKofIO-aBTMnFcQIG.woff2",
                "511ce967375fd2d924483d798f1086a533259fc675181f62944ec1176fe8786d",
            ),
        },
    ),
    (
        "David Libre",
        "david-libre",
        400,
        {
            "latin": (
                "davidlibre/v17/snfus0W_99N64iuYSvp4W8l74J-xYj-Z.woff2",
                "5d3740ea495f0380eeaf005a04a42027ff4fe8d6cdf2075bd84dd88ef264058f",
            ),
            "latin-ext": (
                "davidlibre/v17/snfus0W_99N64iuYSvp4W8l14J-xYj-Zc5Y.woff2",
                "eaa8438cc81fcf6edd96b10ed917f251d4a42bd83f931e32e1569e865ea7bda2",
            ),
        },
    ),
    (
        "David Libre",
        "david-libre",
        500,
        {
            "latin": (
                "davidlibre/v17/snfzs0W_99N64iuYSvp4W8GIw4qcQDKzSZ9X.woff2",
                "6bfbe52e34251fbe2f83b35431ffb4d476c518773fea3a5b20da7a04e328ceee",
            ),
            "latin-ext": (
                "davidlibre/v17/snfzs0W_99N64iuYSvp4W8GIw4qSQDKzSZ9XkPo.woff2",
                "891790f4b87c07ad25a24984a167166095bcdd6d12bd95e92c09ceccf08e8ae7",
            ),
        },
    ),
    (
        "David Libre",
        "david-libre",
        700,
        {
            "latin": (
                "davidlibre/v17/snfzs0W_99N64iuYSvp4W8HAxYqcQDKzSZ9X.woff2",
                "dd68e0367fe9a83db08695d0ad317f4d90805b93f3c4a620b7417b9051e7c083",
            ),
            "latin-ext": (
                "davidlibre/v17/snfzs0W_99N64iuYSvp4W8HAxYqSQDKzSZ9XkPo.woff2",
                "668251e6ea5a6a02e217287f100a679a897ebaa1e5ae8a5145d23deb283f06cc",
            ),
        },
    ),
    (
        "Heebo",
        "heebo",
        (400, 700),
        {
            "latin": (
                "heebo/v28/NGS6v5_NC0k9P9H2TbFhsqMA.woff2",
                "5968ef50a00f549a771e975d978c22127bd00d170c2be85867bc72050b848071",
            ),
            "latin-ext": (
                "heebo/v28/NGS6v5_NC0k9P9H4TbFhsqMA6aw.woff2",
                "54037b588f809fb7b07b74c8ba3c59668480bbf4473c53a11a4ed15a72a6bac3",
            ),
        },
    ),
]

# The fonts of the systems the fallbacks are drawn with, measured once from
# the fonts themselves: average advance of a letter in French text (in em, see
# average_advance), for the weight named. Arial and Georgia are on iOS, macOS
# and Windows; Roboto and Noto Serif on Android.
SYSTEM = {
    "Arial": 0.4389,
    "Arial Bold": 0.4727,
    "Georgia Bold": 0.5065,
    "Roboto": 0.4378,
    "Roboto Bold": 0.4444,
    "Noto Serif Bold": 0.5022,
}

# (fallback family, its font, weight measured, CSS weights, local names).
FALLBACKS = [
    ("Manrope Fallback", "manrope", 400, "400 500", "Arial"),
    ("Manrope Fallback", "manrope", 700, "600 700", "Arial Bold"),
    ("Manrope Fallback Android", "manrope", 400, "400 500", "Roboto"),
    ("Manrope Fallback Android", "manrope", 700, "600 700", "Roboto Bold"),
    ("Playfair Display Fallback", "playfair-display", 700, "600 700", "Georgia Bold"),
    ("Playfair Display Fallback Android", "playfair-display", 700, "600 700", "Noto Serif Bold"),
]

# How often each letter comes in French, in ten thousandths, the space included.
FRENCH = {
    " ": 1700, "e": 1210, "a": 640, "i": 620, "s": 650, "n": 590, "r": 550, "t": 590, "o": 470,
    "l": 480, "u": 500, "d": 310, "c": 260, "m": 250, "p": 240, "é": 160, "g": 90, "b": 80,
    "v": 130, "h": 90, "f": 90, "q": 100, "y": 40, "x": 35, "j": 30, "à": 40, "k": 10, "w": 5,
    "z": 15, "è": 25, "ê": 15, "ç": 8, "T": 20, "L": 20, "C": 15, "P": 15, "S": 15, "M": 15,
    ".": 60, ",": 70, "'": 80,
}


def average_advance(font):
    cmap, widths = font.getBestCmap(), font["hmtx"]
    total = sum(widths[cmap[ord(letter)]][0] * n for letter, n in FRENCH.items())
    return total / sum(FRENCH.values()) / font["head"].unitsPerEm


def fetch(path, digest):
    with urllib.request.urlopen(f"{GSTATIC}/{path}") as response:
        data = response.read()
    found = hashlib.sha256(data).hexdigest()
    if digest != found:
        sys.exit(f"{path}: SHA-256 {found}, expected {digest}")
    return data


def main():
    rules, latin = [], {}
    for family, prefix, weights, subsets in FONTS:
        for subset, (path, digest) in subsets.items():
            data = fetch(path, digest)
            if isinstance(weights, tuple):
                name, css = f"{prefix}-{subset}-var.woff2", f"{weights[0]} {weights[1]}"
            else:
                name, css = f"{prefix}-{subset}-{weights}.woff2", str(weights)
            with open(os.path.join(OUT, name), "wb") as out:
                out.write(data)
            print(f"{name}: {len(data)} bytes")
            if subset == "latin":
                latin[prefix] = data
            rules.append(
                f'@font-face {{\n  font-family: "{family}";\n'
                f'  src: url("/fonts/{name}") format("woff2");\n  font-weight: {css};\n'
                f"  font-display: swap;\n  unicode-range: {RANGES[subset]};\n}}"
            )
    for family, prefix, weight, css, local in FALLBACKS:
        font = instancer.instantiateVariableFont(
            TTFont(io.BytesIO(latin[prefix])), {"wght": weight}
        )
        em, hhea = font["head"].unitsPerEm, font["hhea"]
        adjust = average_advance(font) / SYSTEM[local]
        percent = lambda value: f"{value * 100:.2f}%"
        rules.append(
            f'@font-face {{\n  font-family: "{family}";\n  src: local("{local}");\n'
            f"  font-weight: {css};\n  size-adjust: {percent(adjust)};\n"
            f"  ascent-override: {percent(hhea.ascent / em / adjust)};\n"
            f"  descent-override: {percent(-hhea.descent / em / adjust)};\n"
            f"  line-gap-override: {percent(hhea.lineGap / em / adjust)};\n"
            # Arial and Georgia also draw other alphabets: without a range they
            # take the Hebrew of the interface away from the system's own font.
            f"  unicode-range: {RANGES['latin']}, {RANGES['latin-ext']};\n}}"
        )
    with open(CSS, "w", encoding="utf-8") as out:
        out.write(
            "/* The Latin fonts, served from /fonts. Written by scripts/latin-fonts.py: run it\n"
            "   again rather than editing this file. A browser only downloads the files whose\n"
            "   font and letters are on the page. See docs/design.md, \"Fonts\". */\n"
            + "\n".join(rules)
            + "\n"
        )


if __name__ == "__main__":
    main()
