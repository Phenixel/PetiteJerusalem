"""A page of the daf written exactly as the book prints it.

    python3 scripts/layout/exact.py bava-kamma 106a 92b          # what would change
    python3 scripts/layout/exact.py bava-kamma 106a 92b --write  # rewrites these pages

`vilna.py` finds the lines of the book, then the words of OUR text that each
one carries, and keeps the book's own words only where its reading is sure:
in half of the tractates the fonts lose the letter nun, the words of two
lines get mixed, a commentary title is left out. The pages where this goes
wrong are rewritten here from the letters themselves.

The PDF is read glyph by glyph (PyMuPDF): the baseline says which line a
letter is on, and the nun that the other readers drop comes out as an unknown
character, at its place. The text of a line is therefore known in full,
without guessing. Our text is then aligned with it, over the whole column at
once, for one purpose: to know which passage and which commentary each word
belongs to (they open when touched). Whatever the book writes differently
goes into `short`, and a line our texts do not have goes into `fill`.

Starting point: the page already in public/texts/talmud-layout (its lines,
their zone and their box), or, for a page that vilna.py sets aside, the lines
it found before setting it aside. `CORRECTIONS` (corrections.json) says what
the eye decided where the page itself does not tell.
"""

from __future__ import annotations

import argparse
import json
import os
import random
import re
import statistics
import warnings
from collections import Counter, defaultdict
from dataclasses import dataclass, field

import vilna
from texts import TEXTS, Token, Tractate

warnings.filterwarnings("ignore")

HERE = os.path.dirname(os.path.abspath(__file__))
CORRECTIONS = os.path.join(HERE, "corrections.json")
UNITS = vilna.UNITS
ZONES = ("main", "rashi", "tosafot")
ALLOWED = re.compile("[^א-ת'\"׳״.,:;()\\[\\] -]")
# A note marker: « ב) », « (ג) », « ד] », a lone small letter.
NUMBER = "(?:ט[וז]|[קרשת]?[יכלמנסעפצ]?[א-ט]|[קרשת]?[יכלמנסעפצ]|[קרשת])"
MARKER = re.compile(rf"^(?:[(\[]?{NUMBER}[)\]])+(?:{NUMBER})?$|^[(\[]?(?:{NUMBER})?[)\]]$|^[(\[]?{NUMBER}$|^[*°()\[\]]+$")


def most(values: list):
    """The commonest value, the first met on a tie (a set would draw lots)."""
    return Counter(values).most_common(1)[0][0]


# ---- Reading the letters ---------------------------------------------------------


@dataclass
class Glyph:
    c: str
    x0: float
    x1: float
    y: float
    """The baseline: the same for every letter of a line, whatever its size."""
    size: float
    font: str
    lost: bool = False
    """The font gives no code for it, and only its place in the word says which nun it is."""
    after_space: bool = False


def letter(ch: str) -> str:
    """The Hebrew letter of a glyph. The fonts store Hebrew at its Windows-1255
    places, seen as MacRoman or Latin-1; the nun of some of them has no code at
    all and comes out as U+FFFD (or as a control character)."""
    if "א" <= ch <= "ת":
        return ch
    if ch == "\ufffd" or (ord(ch) < 32 and ch not in "\t\n\r"):
        return "נ"
    for encoding in ("mac_roman", "latin-1", "cp1252"):
        try:
            byte = ch.encode(encoding)
        except UnicodeEncodeError:
            continue
        if 0xE0 <= byte[0] <= 0xFA:
            return byte.decode("cp1255")
    return {"(": ")", ")": "(", "[": "]", "]": "["}.get(ch, ch)


def by_width(share: float) -> tuple[str, bool]:
    """A letter without a code, told by its width (in shares of the size), and
    whether its place in the word still has to say if it is a final nun. The
    vocabulary of each tractate agrees with this on every word of 51 pages:
    « פעמ◊ » 0.44, « ואיד◊ » 0.39, « הקומ◊ » 0.30, « בשמ◊ » 0.21."""
    for top, c in ((0.225, "ן"), (0.282, "נ"), (0.295, ""), (0.34, "ץ"), (0.42, "ך")):
        if share < top:
            return c or "נ", not c
    return "ם", False


def read_glyphs(pdf: str) -> tuple[list[Glyph], tuple[float, float]]:
    import pymupdf
    page = pymupdf.open(pdf)[0]
    out: list[Glyph] = []
    spaces: list[tuple[float, float]] = []
    for block in page.get_text("rawdict", flags=pymupdf.TEXT_PRESERVE_WHITESPACE)["blocks"]:
        for line in block.get("lines", []):
            for span in line["spans"]:
                for ch in span["chars"]:
                    c = letter(ch["c"])
                    x0, _, x1, _ = ch["bbox"]
                    if c.strip():
                        lost = c == "נ" and ch["c"] != "נ" and ord(ch["c"]) not in range(0x80, 0x2FFF)
                        if lost:
                            c, lost = by_width((x1 - x0) / span["size"])
                        out.append(Glyph(c, x0, x1, ch["origin"][1], span["size"], span["font"], lost))
                    elif x1 - x0 > 0.3:
                        spaces.append((x0, ch["origin"][1]))
    # A letter printed twice at the same place (that is how some pages do bold).
    out.sort(key=lambda g: (round(g.y), g.x0))
    seen: dict[tuple, list[Glyph]] = defaultdict(list)
    kept = []
    for g in out:
        near = [o for dy in (-1, 0, 1) for o in seen[(g.c, round(g.y) + dy)]]
        if any(abs(o.x0 - g.x0) < 0.35 * max(1.0, g.x1 - g.x0) and abs(o.y - g.y) < 1 for o in near):
            continue
        seen[(g.c, round(g.y))].append(g)
        kept.append(g)
    # The letter that follows a space of the file (many lines have none).
    ends: dict[int, list[tuple[float, float]]] = defaultdict(list)
    for x, y in spaces:
        ends[round(y)].append((x, y))
    for g in kept:
        g.after_space = any(abs(x - g.x1) < 0.25 and abs(y - g.y) < 0.5 for d in (-1, 0, 1) for x, y in ends[round(g.y) + d])
    return kept, (page.rect.width, page.rect.height)


@dataclass
class Word:
    text: str
    x0: float
    x1: float
    size: float
    font: str


def still_open(words: list[Word], opened: bool = False) -> bool:
    """Whether a reference opened on this line (« (ויקרא ») goes on below it."""
    since = 0 if opened else None
    body = statistics.median(w.size for w in words) if words else 0
    for w in words:
        for c in w.text if w.size < 0.93 * body or opened else "":
            if c in "([":
                since = 0
            elif c in ")]":
                since = None
        since = None if since is None or since > 9 else since + 1
    return since is not None


KNOWN: set[str] = set()
"""The words of the tractate, letters only: they say where a tight line is cut."""


def spell(piece: list[Glyph]) -> str:
    return "".join("\ue000" if g.lost else g.c for g in piece)


def cut(glyphs: list[Glyph], gap: float, body: float) -> list[list[Glyph]]:
    """Pieces of one size without a hole wider than `gap`."""
    pieces: list[list[Glyph]] = []
    for g in glyphs:
        last = pieces[-1][-1] if pieces else None
        small = g.size < 0.8 * body
        if last is not None and last.x0 - g.x1 < gap and not g.after_space and (last.size < 0.8 * body) == small:
            pieces[-1].append(g)
        else:
            pieces.append([g])
    return pieces


NOTE = re.compile(rf"^(?:{NUMBER}[\])]|\([א-ת]\)|\[[א-ת]\])+$")


def without_notes(glyphs: list[Glyph], body: float, inside: bool = False) -> list[Glyph]:
    """Takes out the note numbers of a page whose commentary is itself in small
    type (« לו] » in Temurah): a number and its bracket, in a type of their own,
    a little smaller than the line, that touches no word."""
    runs: list[list[Glyph]] = []
    for g in glyphs:
        last = runs[-1][-1] if runs else None
        if last is not None and (last.font == g.font or g.c in "()[]" or last.c in "([") and abs(last.size - g.size) < 0.2 \
                and last.x0 - g.x1 < 0.1 * g.size:
            runs[-1].append(g)
        else:
            runs.append([g])
    out, opened = [], "(" if inside else ""
    for n, run in enumerate(runs):
        text = "".join(g.c for g in run)
        after = runs[n + 1][0] if n + 1 < len(runs) else None
        free = after is None or run[-1].x0 - after.x1 > 0.08 * body or text[0] not in "(["
        if NOTE.match(text) and 0.8 * body <= run[0].size < 0.95 * body and free \
                and (not opened or (opened == "[" and text[-1] == ")")):
            continue
        for c in text:
            opened = c if c in "([" else "" if c in ")]" else opened
        out += run
    return out


def notes_inside(glyphs: list[Glyph], inside: bool = False) -> list[Glyph]:
    """Takes out the note numbers set inside a reference (« (דף לב: ושם ר)) »):
    a number and its bracket in another face than the reference."""
    out: list[Glyph] = []
    opener: Glyph | None = glyphs[0] if inside and glyphs else None
    n = 0
    while n < len(glyphs):
        g = glyphs[n]
        if opener is not None and g.font != opener.font:
            m = n
            while m < len(glyphs) and glyphs[m].font == g.font and m - n < 4 and glyphs[m].c not in ")]":
                m += 1
            text = "".join(o.c for o in glyphs[n: m + 1])
            if m < len(glyphs) and glyphs[m].font == g.font and g.size < 1.02 * opener.size and NOTE.match(text) \
                    and any(o.c in ")]" for o in glyphs[m + 1:]):
                n = m + 1
                continue
        opener = g if g.c in "([" else None if g.c in ")]" else opener
        out.append(g)
        n += 1
    return out


def reference_left_open(glyphs: list[Glyph]) -> Glyph | None:
    """The bracket of a reference that the end of this line leaves open."""
    since: Glyph | None = None
    count = 0
    for g in sorted(glyphs, key=lambda g: -g.x1):
        since, count = (g, 0) if g.c in "([" else (None, 0) if g.c in ")]" else (since, count + 1)
    return since if count < 16 else None


def words_of(glyphs: list[Glyph], opened: bool = False) -> list[Word]:
    """The words of one line, in reading order, without the note markers.
    `opened`: the line above ends inside a reference, whose number starts this one."""
    if not glyphs:
        return []
    glyphs = sorted(glyphs, key=lambda g: -g.x1)
    hebrew = [g.size for g in glyphs if "א" <= g.c <= "ת"]
    body = statistics.median(hebrew) if hebrew else glyphs[0].size
    glyphs = without_notes(notes_inside(glyphs, opened), body, opened)
    # A line set tight has spaces of a hair: the cut that gives words we know.
    best = None
    for share in (0.13, 0.08, 0.05, 0.03, 0.014, 0.01):
        words = join(glyphs, share * body, body, opened)
        if not KNOWN:
            return words
        said = [letters(w.text) for w in words]
        score = sum(len(w) if w in KNOWN else -len(w) for w in said if len(w) > 1) - 0.6 * len(said)
        if best is None or score > best[0]:
            best = (score, words)
    return best[1]


def join(glyphs: list[Glyph], gap: float, body: float, opened: bool) -> list[Word]:
    kept: list[list[Glyph]] = []
    for piece in cut(glyphs, gap, body):
        text = "".join(g.c for g in piece)
        if piece[0].size < 0.8 * body and MARKER.match(text) and not (
                opened and (text in (")", "]") or re.search("[א-ת]", text)) and not (opened == "[" and text[-1] == ")")):
            continue
        for c in text if piece[0].size < 0.8 * body or opened else "":
            opened = c if c in "([" else "" if c in ")]" else opened
        kept.append(piece)
    out: list[Word] = []
    last_x = None
    for piece in kept:
        text = spell(piece)
        x0, x1 = min(g.x0 for g in piece), max(g.x1 for g in piece)
        if out and last_x is not None and last_x - x1 < gap and not piece[0].after_space:
            if not letters(out[-1].text) and letters(text):
                # (What stood before it was the number of a note.)
                out[-1].size, out[-1].font = statistics.median(g.size for g in piece), piece[-1].font
            out[-1].text += text
            out[-1].x0 = x0
        else:
            # (A note number may be stuck to the word: its letters say its size.)
            own = [g for g in piece if g.lost or "א" <= g.c <= "ת"] or piece[:1]
            fonts = [g.font for g in own]
            font = most(fonts)
            out.append(Word(text, x0, x1, statistics.median(g.size for g in own), font))
        last_x = x0
    for w in out:
        # The lost letter is a final nun where no letter follows it.
        w.text = re.sub("\ue000(?![א-ת\ue000'\"׳״])", "ן", w.text).replace("\ue000", "נ")
        w.text = ALLOWED.sub("", w.text)
    # A lone sign joins the word before it (« מאמתי :» reads « מאמתי: »).
    merged: list[Word] = []
    for w in out:
        if not w.text:
            continue
        if merged and not re.search("[א-ת]", w.text) and w.text[0] in ".,:;)]'\"":
            merged[-1].text += w.text
            merged[-1].x0 = w.x0
        elif merged and not re.search("[א-ת]", merged[-1].text) and merged[-1].text[-1] in "([":
            merged[-1].text += w.text
            merged[-1].x0 = w.x0
        else:
            merged.append(w)
    return merged


def learn(tractate: Tractate) -> None:
    KNOWN.clear()
    for a in range(len(tractate)):
        for zone in ZONES:
            KNOWN.update(letters(t.text) for t in tractate.tokens(zone, a))
    KNOWN.discard("")


# ---- The lines -------------------------------------------------------------------


@dataclass
class Row:
    zone: str
    left: float
    right: float
    base: float
    """The baseline of its letters."""
    glyphs: list[Glyph] = field(default_factory=list)
    words: list[Word] = field(default_factory=list)
    new: bool = False
    title: bool = False
    at: list = field(default_factory=list)
    """For each word, the place of our word in the zone's sequence, or None."""


def letters(word: str) -> str:
    return re.sub("[^א-ת]", "", word)


def line_text(page: dict, zone: str, line: list, tractate: Tractate, amud: int) -> list[str]:
    """What the app writes today on a line (our words, the book's where `short` says so)."""
    z = ZONES.index(zone)
    brief = {(s[5] if len(s) > 5 else amud, s[1], s[2]): (s[3], s[4]) for s in page.get("short", []) if s[0] == z}
    out: list[str] = []
    for run in line[3:]:
        a = run[3] if len(run) > 3 else amud
        text = {(t.passage, t.word): t.text for t in tractate.tokens(zone, a)}
        k = run[1]
        while k < run[1] + run[2]:
            if (a, run[0], k) in brief and k + brief[a, run[0], k][0] <= run[1] + run[2]:
                count, said = brief[a, run[0], k]
                out += said.split()
                k += count
            else:
                out.append(text.get((run[0], k), ""))
                k += 1
    return out


def fit(page: dict, tractate: Tractate, amud: int, glyphs: list[Glyph]) -> tuple[float, float, float, int, int] | None:
    """Where the file's units fall on the sheet: scale, left and top, voted by
    the words that stand at the edge of a line and only once on the page."""
    lines: dict[int, list[Glyph]] = defaultdict(list)
    for g in glyphs:
        lines[round(g.y)].append(g)
    once: dict[str, list[Word]] = defaultdict(list)
    bases: dict[int, float] = {}
    for y, row in lines.items():
        for w in words_of(row):
            once[letters(w.text)].append(w)
            bases[id(w)] = y
    votes = []
    for zone in ZONES:
        for line in page[zone]:
            text = [w for w in line_text(page, zone, line, tractate, amud) if letters(w)]
            if not text:
                continue
            first, last = letters(text[0]), letters(text[-1])
            if len(first) > 2 and len(once[first]) == 1:
                w = once[first][0]
                votes.append((line[0] + line[2], line[1], w.x1, bases[id(w)]))
            if len(last) > 2 and len(once[last]) == 1:
                w = once[last][0]
                votes.append((line[0], line[1], w.x0, bases[id(w)]))
    if len(votes) < 6:
        return None
    dice = random.Random(1)
    best = None
    near = lambda v, k, x0, y0: abs(v[2] - x0 - k * v[0]) < 4 and abs(v[3] - y0 - k * v[1]) < 5  # noqa: E731
    for _ in range(3000):
        a, b = dice.sample(votes, 2)
        if abs(a[1] - b[1]) < 1000:
            continue
        k = (a[3] - b[3]) / (a[1] - b[1])
        if not 0.02 < k < 0.09:
            continue
        x0, y0 = a[2] - k * a[0], a[3] - k * a[1]
        n = sum(1 for v in votes if near(v, k, x0, y0))
        if best is None or n > best[0]:
            best = (n, k, x0, y0)
    if best is None:
        return None
    good = [v for v in votes if near(v, *best[1:])]
    mean = [sum(v[i] for v in good) / len(good) for i in range(4)]
    k = sum((v[0] - mean[0]) * (v[2] - mean[2]) + (v[1] - mean[1]) * (v[3] - mean[3]) for v in good) \
        / (sum((v[0] - mean[0]) ** 2 + (v[1] - mean[1]) ** 2 for v in good) or 1)
    return k, mean[2] - k * mean[0], mean[3] - k * mean[1], len(good), len(votes)


def segments(glyphs: list[Glyph], share: float = 1.1, types: tuple[float, float] | None = None) -> list[list[Glyph]]:
    """Letters gathered by baseline, cut at the gutters: a hole wider than
    `share` of a letter, or the passage from the type of the gemara to that of
    the commentaries (`types`: their two sizes)."""
    out: list[list[Glyph]] = []
    rows: list[list[Glyph]] = []
    for g in sorted(glyphs, key=lambda g: g.y):
        if rows and abs(rows[-1][-1].y - g.y) < 1.6:
            rows[-1].append(g)
        else:
            rows.append([g])
    for row in rows:
        row.sort(key=lambda g: -g.x1)
        for n, g in enumerate(row):
            last = row[n - 1] if n else None
            hole = last.x0 - g.x1 if last else 0
            passage = types and last and hole > 0.35 * types[1] and any(
                abs(a.size - types[0]) < 0.05 * types[0] and abs(b.size - types[1]) < 0.06 * types[1] for a, b in ((last, g), (g, last)))
            if last and hole < share * max(g.size, last.size) and not passage:
                out[-1].append(g)
            else:
                out.append([g])
    return out


def is_marker(glyphs: list[Glyph]) -> bool:
    text = "".join(g.c for g in sorted(glyphs, key=lambda g: -g.x1))
    return bool(MARKER.match(text)) or not re.search("[א-ת]", text)


@dataclass
class Apart:
    """What the book writes outside its running lines."""

    closings: list[tuple[float, float, float, float, str]] = field(default_factory=list)
    """« הדרן עלך … »: left, right, baseline, size, text."""
    opening: list[tuple[float, float, float, float, str]] = field(default_factory=list)
    """The very large opening word of a chapter: same shape."""
    foot: list[tuple[int, Row, float]] = field(default_factory=list)
    """The blocks the book prints under a title of their own, line by line:
    their zone, the line and the size of its type. « תוספות » at the foot of
    the page (Kodachim), « רש"י כת"י » under Rashi (Menachot)."""


CLOSES = ("הדרן", "וסליקא")


def parted(piece: list[Glyph], others: list[Glyph]) -> list[list[Glyph]]:
    """The piece, cut where letters of a line stand between its own."""
    row = sorted(piece, key=lambda g: -g.x1)
    y = statistics.median(g.y for g in row)
    near = [g for g in others if abs(g.y - y) < 0.3 * g.size]
    out = [[row[0]]]
    for last, g in zip(row, row[1:]):
        if last.x0 - g.x1 > 1.5 and any(g.x1 - 0.5 < (o.x0 + o.x1) / 2 < last.x0 + 0.5 for o in near):
            out.append([])
        out[-1].append(g)
    return out


def set_apart(glyphs: list[Glyph], column: tuple[float, float], edges: tuple[float, float],
              top: float, bottom: float, main: float, side: float) -> tuple[Apart, list[Glyph]]:
    """Takes out of the page the formulas, the opening word and the foot block."""
    apart, gone = Apart(), set()
    pieces = segments([g for g in glyphs if edges[0] - 3 <= g.x0 and g.x1 <= edges[1] + 3], 0.72, (main, side))
    ends: list[tuple[float, float, float]] = []
    # A formula set without any space is cut like its twin of another column.
    twins = {letters("".join(w.text for w in q)): q for q in map(words_of, pieces) if len(q) > 2}
    for piece in sorted(pieces, key=lambda p: statistics.median(g.y for g in p)):
        words = words_of(piece)
        if not words or any(id(g) in gone for g in piece):
            continue
        y, size = statistics.median(g.y for g in piece), statistics.median(g.size for g in piece)
        if len(words) < 3:
            twin = twins.get(letters("".join(w.text for w in words)))
            words = [Word(w.text, words[-1].x0, words[0].x1, w.size, w.font) for w in twin] if twin else words
        first = letters(words[0].text)
        # The formula goes on under its first line (« נזירות וסליקא לה מסכת נזיר »).
        follows = any(0 < y - o < 1.8 * size and words[-1].x0 < d and words[0].x1 > c for c, d, o in ends) \
            and "וסליקא" in [letters(w.text) for w in words] and first != "הדרן"
        if first not in CLOSES and not follows:
            continue
        # Its words stand far apart: the pieces beside it are of it.
        while True:
            a = min(g.x0 for g in piece)
            beside = [p for p in pieces if p is not piece and abs(statistics.median(g.y for g in p) - y) < 1.2
                      and -1 < a - max(g.x1 for g in p) < 2.2 * size and abs(statistics.median(g.size for g in p) - size) < 0.05 * size
                      and p[0].font == piece[0].font and not any(id(g) in gone or g in piece for g in p)]
            if not beside:
                break
            piece = piece + beside[0]
            words = words_of(piece)
        text = " ".join(w.text for w in words)
        a, b = min(g.x0 for g in piece), max(g.x1 for g in piece)
        if a < edges[0] - 2 or b > edges[1] + 2 or len(words) < 2 or size < 0.75 * main or y > bottom + 40 \
                or (first == "הדרן" and letters(words[1].text) != "עלך"):
            continue
        ends.append((a, b, y))
        apart.closings.append((words[-1].x0, words[0].x1, y, size, re.sub("[^א-ת'\"׳״ ]", "", text).strip()))
        gone.update(id(g) for g in piece)
    head = min((g.y for g in glyphs if edges[0] <= g.x0 <= edges[1] and g.y > top - 4), default=0)
    big = [g for g in glyphs if g.y >= head and g.size >= 1.45 * main and column[0] - 4 <= g.x0 and g.x1 <= column[1] + 4 and g.y < bottom
           and id(g) not in gone]
    for piece in segments(big):
        words = words_of(piece)
        if words and len(letters(words[0].text)) >= 2:
            apart.opening.append((words[-1].x0, words[0].x1, statistics.median(g.y for g in piece), piece[0].size,
                                  " ".join(w.text for w in words)))
            gone.update(id(g) for g in piece)
    free = [p for p in segments([g for g in glyphs if id(g) not in gone], 0.72, (main, side)) if edges[0] - 2 <= min(g.x0 for g in p) and max(g.x1 for g in p) <= edges[1] + 2
            and not gone & {id(g) for g in p} and words_of(p)]
    for piece in free:
        first = letters(words_of(piece)[0].text)
        title = letters("".join(w.text for w in words_of(piece)))
        y = statistics.median(g.y for g in piece)
        if title == "רשיכתי":
            zone = 1
        elif title in ("רשבם", "רשי") and statistics.median(g.size for g in piece) > 1.05 * side:
            words = words_of(piece)
            apart.foot.append((1, Row("rashi", words[-1].x0, words[0].x1, y, piece, words, title=True), statistics.median(g.size for g in piece)))
            gone.update(id(g) for g in piece)
            continue
        elif first == "תוספות" and bottom + 2 < y < bottom + 45:
            zone = 2
        else:
            continue
        for part in block(piece, [p for p in free if p is not piece and not gone & {id(g) for g in p}], alone=title in ("רשיכתי", "תוספות")):
            words = words_of(part)
            apart.foot.append((zone, Row(ZONES[zone], words[-1].x0, words[0].x1, statistics.median(g.y for g in part), part, words),
                               statistics.median(g.size for g in part)))
            gone.update(id(g) for g in part)
    return apart, [g for g in glyphs if id(g) not in gone]


def block(title: list[Glyph], pieces: list[list[Glyph]], alone: bool) -> list[list[Glyph]]:
    """The lines under a title, down to the first gap or change of type: what
    follows is another commentary."""
    at = lambda p: statistics.median(g.y for g in p)  # noqa: E731
    size = lambda p: statistics.median(g.size for g in p)  # noqa: E731
    out, last = [title], at(title)
    left, right = min(g.x0 for g in title), max(g.x1 for g in title)
    body = None if alone else size(title)
    gutter = None
    while True:
        near = [p for p in pieces if p not in out and 2 < at(p) - last < (2.6 if body is None else 1.75) * (body or size(title))
                and min(right, max(g.x1 for g in p)) - max(left, min(g.x0 for g in p)) > 0
                and (body is None or abs(size(p) - body) < 0.12 * body) and not is_marker(p)]
        if not near:
            return out
        y = min(at(p) for p in near)
        row = sorted((p for p in near if at(p) - y < 1.5), key=lambda p: -max(g.x1 for g in p))
        # Several pieces: one loose line, or two columns under a common title,
        # which part at the same place on the line below.
        holes = [(min(g.x0 for g in a), max(g.x1 for g in b)) for a, b in zip(row, row[1:])]
        following = [p for p in pieces if 2 < at(p) - y < 14]
        if gutter is None and holes and out == [title]:
            gutter = next(((c + d) / 2 for c, d in holes
                           if following and not any(min(g.x0 for g in p) < (c + d) / 2 < max(g.x1 for g in p) for p in following)), 0)
        joined: list[list[Glyph]] = []
        for n, p in enumerate(row):
            if n and not (gutter and holes[n - 1][1] - 2 < gutter < holes[n - 1][0] + 2):
                joined[-1] = joined[-1] + p
            else:
                joined.append(p)
        out += joined
        body = body or size(row[0])
        left, right = min(g.x0 for p in row for g in p), max(g.x1 for p in row for g in p)
        last = y


def gather(page: dict, frame: tuple, glyphs: list[Glyph], notes: list[str], orders: dict) -> tuple[list[Row], Apart]:
    """The lines of the page with their letters: those of the file, their box
    redrawn on the letters, and those it missed; then what is set apart."""
    k, x0, y0 = frame[:3]
    inside = [line for line in page["main"]]
    body = statistics.median([g.size for g in glyphs for line in inside[:40]
                              if abs(g.y - y0 - k * line[1]) < 6 and x0 + k * line[0] <= g.x0 <= x0 + k * (line[0] + line[2])] or [12])
    small_type = page["types"][1] if "types" in page else statistics.median(
        [g.size for g in glyphs for line in (page["rashi"] or page["tosafot"])[:40]
         if abs(g.y - y0 - k * line[1]) < 6 and x0 + k * line[0] <= g.x0 <= x0 + k * (line[0] + line[2])] or [0.8 * body])
    column = (min(x0 + k * line[0] for line in inside), max(x0 + k * (line[0] + line[2]) for line in inside))
    floors = {zone: [y0 + k * line[1] for line in page[zone]] for zone in ZONES}
    # (Tosafot printed at the foot only is under that floor, not above it.)
    floor = max(y for zone in ZONES for y in floors[zone]
                if zone != "tosafot" or min(floors[zone]) < max(floors["main"])) + 5
    ceiling = min(y0 + k * line[1] for zone in ZONES for line in page[zone])
    lefts = [x0 + k * line[0] for zone in ZONES for line in page[zone]]
    rights = [x0 + k * (line[0] + line[2]) for zone in ZONES for line in page[zone]]
    # (Three lines at least: one of them may have caught a word of the margin.)
    shared = lambda xs: [x for x in xs if sum(abs(o - x) < 3 for o in xs) >= 3] or xs  # noqa: E731
    edges = (min(shared(lefts)), max(shared(rights)))
    apart, glyphs = set_apart(glyphs, column, edges, ceiling, floor, body, small_type)
    for z, piece in page.get("titles", []):
        ids = {id(g) for g in piece}
        words = words_of(piece)
        apart.foot.append((z, Row(ZONES[z], words[-1].x0, words[0].x1, statistics.median(g.y for g in piece), piece, words, title=True),
                           statistics.median(g.size for g in piece)))
        glyphs = [g for g in glyphs if id(g) not in ids]
    rows = []
    for zone in ZONES:
        for line in page[zone]:
            rows.append(Row(zone, x0 + k * line[0], x0 + k * (line[0] + line[2]), y0 + k * line[1]))
    for z, x, y, width, _, _, *height in page.get("fill", []):
        a, b, base = x0 + k * x, x0 + k * (x + width), y0 + k * y
        # (A word the file adds inside a line is read again with that line.)
        if not height and not any(r.zone == ZONES[z] and abs(r.base - base) < 3 and r.left - 2 < a and b < r.right + 2 for r in rows):
            rows.append(Row(ZONES[z], a, b, base))
    for drop in orders.get("drop", []):
        # A line of the file that is not one: [zone, y, x] near its middle.
        rows = [r for r in rows if not (r.zone == drop[0] and abs((r.base - y0) / k - drop[1]) < 60
                                        and r.left <= x0 + k * drop[2] <= r.right)]
    # The file gives the middle of a line; its baseline is a constant below it.
    for zone in ZONES:
        mine = [r for r in rows if r.zone == zone]
        offsets = []
        for r in mine:
            inside = [g.y for g in glyphs if r.left <= (g.x0 + g.x1) / 2 <= r.right and abs(g.y - r.base) < 7]
            if inside:
                y = most([round(v, 1) for v in inside])
                offsets.append(y - r.base)
        shift = statistics.median(offsets) if offsets else 0
        for r in mine:
            r.base += shift
    # A line the file has a few points off: on the baseline that has its letters.
    for r in rows:
        heights = [round(g.y, 1) for g in glyphs if r.left <= (g.x0 + g.x1) / 2 <= r.right and abs(g.y - r.base) < 6
                   and not any(o is not r and o.left < g.x0 < o.right and abs(g.y - o.base) < 3.2 for o in rows)]
        if heights:
            y = most(heights)
            if abs(y - r.base) > 2 and heights.count(y) > 3 * sum(abs(h - r.base) < 2 for h in heights):
                r.base = y
    for r in rows:
        r.left, r.right = max(r.left, edges[0] - 2), min(r.right, edges[1] + 2)
    free = []
    for g in glyphs:
        middle = (g.x0 + g.x1) / 2
        near = [r for r in rows if r.left - 1.5 <= middle <= r.right + 1.5 and abs(g.y - r.base) < 3.2]
        if near:
            # (Two boxes may cover a letter: its size says whose it is.)
            min(near, key=lambda r: abs(g.y - r.base) + 6 * abs(g.size / (body if r.zone == "main" else small_type) - 1)).glyphs.append(g)
        else:
            free.append(g)
    rows = [r for r in rows if r.glyphs and any("א" <= g.c <= "ת" for g in r.glyphs)]
    for r in rows:
        r.base = statistics.median(g.y for g in r.glyphs)
    # The type of the gemara, on a line the file gave to a commentary.
    gemara = statistics.median([g.size for r in rows if r.zone == "main" for g in r.glyphs] or [body])
    in_main = lambda q: gemara > 1.1 * small_type and len(q) > 8 and (  # noqa: E731
        sum(0.94 < g.size / gemara < 1.05 for g in q) > 0.8 * len(q))
    for r in rows:
        if r.zone != "main" and in_main(r.glyphs):
            r.zone = "main"
            notes.append(f"a line of the gemara, not of a commentary (y {r.base:.0f})")
    left, right = edges[0] - 1, edges[1] + 1
    top, bottom = min(r.base for r in rows) - 14, max(r.base for r in rows) + 14
    sizes = {zone: statistics.median([g.size for r in rows if r.zone == zone for g in r.glyphs] or [0]) for zone in ZONES}
    loose_ends = segments([g for g in free if left <= g.x0 and g.x1 <= right and top <= g.y <= bottom])
    taken = [g for r in rows for g in r.glyphs]
    loose_ends = [part for piece in loose_ends for part in parted(piece, taken)]
    for piece in loose_ends:
        a, b = min(g.x0 for g in piece), max(g.x1 for g in piece)
        y = statistics.median(g.y for g in piece)
        said = " ".join(w.text for w in words_of(piece)) or "".join(g.c for g in piece)
        # A piece that touches a line, on its baseline, is of that line.
        def beside(r: Row) -> bool:
            hole = max(r.left - b, a - r.right)
            if all(g.c in ".:" for g in piece):
                # (Note numbers may stand between the line and its colon.)
                lo, hi = (b, r.left) if b < r.left + 1 else (r.right, a)
                hole -= sum(g.x1 - g.x0 for g in free if lo - 1 < g.x0 and g.x1 < hi + 1 and abs(g.y - y) < 4) if hole > 0 else 0
                return -2 < hole < (0.4 if hole == max(r.left - b, a - r.right) else 1.2) * piece[0].size
            if is_marker(piece) and -2 < hole < 0.9 * piece[0].size and piece[0].size < 0.95 * sizes[r.zone]:
                # The number that ends a reference opened on this line, or on
                # the one above (« (שמות » / « כ) »), in the type of the reference.
                before = [r] if b < r.left + 2 else [o for o in rows if o.zone == r.zone and 5 < r.base - o.base < 1.7 * sizes[r.zone]
                                                     and min(o.right, r.right) - max(o.left, r.left) > 20]
                start = [g for g in map(reference_left_open, [o.glyphs for o in before]) if g]
                if start and start[0].font == piece[0].font and abs(start[0].size - piece[0].size) < 0.2 and piece[-1 if piece[0].x0 > piece[-1].x0 else 0].c in ")]":
                    return True
            if is_marker(piece):
                # The first letter of a line whose nun the file never saw.
                near = min(r.glyphs, key=lambda g: min(abs(g.x0 - b), abs(g.x1 - a)))
                return min(abs(near.x0 - b), abs(near.x1 - a)) < 0.3 * piece[0].size and near.font == piece[0].font \
                    and abs(near.size - piece[0].size) < 0.3 and any(g.lost or "א" <= g.c <= "ת" for g in piece)
            return -2 < hole < 0.9 * piece[0].size
        touch = [r for r in rows if abs(r.base - y) < 1.6 and beside(r) and (r.zone == "main" or not in_main(piece))]
        if touch:
            r = min(touch, key=lambda r: max(r.left - b, a - r.right))
            r.glyphs += piece
            notes.append(f"joined to a line of {r.zone} (y {y:.0f}): {said}")
            continue
        # A reference at the end of a line, in its smaller type, a little above
        # or below the line's own letters.
        size = statistics.median(g.size for g in piece)
        spans = lambda r: any(o.zone == r.zone and 2 < abs(o.base - r.base) < 40 and o.left - 3 < min(a, r.left)  # noqa: E731
                              and max(b, r.right) < o.right + 3 for o in rows)
        level = [r for r in rows if r.zone != "main" and not is_marker(piece) and size < 0.92 * sizes[r.zone] and abs(r.base - y) < 3.6
                 and -2 < max(r.left - b, a - r.right) < 2 * sizes[r.zone] and spans(r)]
        if level:
            min(level, key=lambda r: abs(r.base - y)).glyphs += piece
            notes.append(f"reference joined to its line (y {y:.0f}): {said}")
            continue
        # A word of a loose line, whose neighbours stand within two letters of it
        # in the same column (« דף » alone is then a word, not a marker).
        lone = not is_marker(piece) or (
            sum(g.lost or "א" <= g.c <= "ת" for g in piece) == 2 and all(g.lost or g.c in ".:," or "א" <= g.c <= "ת" for g in piece))
        big = piece[0].size
        level = [r for r in rows if lone and abs(r.base - y) < 1.6 and 0 < max(r.left - b, a - r.right) < 2 * big
                 and sizes[r.zone] < 1.04 * big and (r.zone == "main" or (big < 1.6 * sizes[r.zone] and not in_main(piece)))
                 and spans(r)]
        if level:
            min(level, key=lambda r: max(r.left - b, a - r.right)).glyphs += piece
            notes.append(f"joined to a line (y {y:.0f}): {said}")
            continue
        if is_marker(piece):
            continue
        # Otherwise a line of its own: whose, the lines around it say.
        around = [r for r in rows if abs(r.base - y) < 45 and min(b, r.right) - max(a, r.left) > 0.5 * (b - a)
                  and abs(sizes[r.zone] - size) < 0.3 * size]
        below = [r for r in around if r.base > y]
        words = words_of(piece)
        # The catchword at the foot of a column (the first word of the next
        # page) stands at its left; the short end of a comment, at its right.
        edge = max((r.right for r in around), default=0)
        # (A word of a line set very loose has others at its height.)
        level = any(q is not piece and not is_marker(q) and abs(statistics.median(g.y for g in q) - y) < 1.2
                    and 0 < max(a - max(g.x1 for g in q), min(g.x0 for g in q) - b) < 4 * size for q in loose_ends)
        if not around or (len(words) <= 2 and not level and (not below or edge - b > 6)):
            notes.append(f"left out (y {y:.0f}, x {a:.0f} to {b:.0f}, size {size:.1f}): {said}")
            continue
        zone = max(sorted({r.zone for r in around}), key=lambda z: sum(1 / (1 + abs(r.base - y)) for r in around if r.zone == z)
                   * (1 if abs(sizes[z] - size) < 0.1 * size else 0.1))
        rows.append(Row(zone, a, b, y, list(piece), new=True))
        notes.append(f"new line of {zone} (y {y:.0f}): {said}")
    for r in rows:
        # (A line has grown by what was joined to it.)
        r.left, r.right = min(r.left, min(g.x0 for g in r.glyphs)), max(r.right, max(g.x1 for g in r.glyphs))
    if rows:
        # The catchword under a column is a line of its own, at its left.
        for r in [r for r in rows if len(words_of(r.glyphs)) <= 2]:
            above = [o for o in rows if o is not r and 2 < r.base - o.base < 22 and o.left - 3 < r.left and r.right < o.right + 3]
            below = [o for o in rows if 2 < o.base - r.base < 16 and min(o.right, r.right) > max(o.left, r.left)
                     and o.right - o.left < 1.4 * max((a.right - a.left for a in above), default=0)]
            body_of = lambda q: statistics.median(g.size for g in q.glyphs)  # noqa: E731
            face_of = lambda q: most([g.font for g in q.glyphs if letters(g.c)] or [g.font for g in q.glyphs])  # noqa: E731
            # (The wide lines of the gemara under a commentary do not go on with it.)
            below = [o for o in below if o.zone == r.zone or abs(body_of(o) - body_of(r)) < 0.12 * body_of(r)]
            level = [o for o in rows if o is not r and abs(o.base - r.base) < 2.5 and abs(body_of(o) - body_of(r)) < 0.06 * body_of(r)
                     and any(a.left - 3 < o.left and o.right < a.right + 3 for a in above)]
            level = level or [o for o in rows if o is not r and o.zone == "main" and abs(o.base - r.base) < 1.2
                              and abs(body_of(o) - body_of(r)) < 0.03 * body_of(r) and face_of(o) == face_of(r)]
            if level and max(level[0].left - r.right, r.left - level[0].right) < 2.2 * body_of(r):
                # (A note number between them had cut the line in two.)
                level[0].glyphs += r.glyphs
                level[0].left, level[0].right = min(level[0].left, r.left), max(level[0].right, r.right)
                rows.remove(r)
                continue
            # (The short end of a comment, set in the middle, closes with its colon.)
            ends = words_of(r.glyphs)[-1:] and words_of(r.glyphs)[-1].text[-1] in ".:"
            if above and not below and not level and not ends and max(o.right for o in above) - r.right > 6:
                rows.remove(r)
                notes.append(f"catchword (y {r.base:.0f}): " + " ".join(w.text for w in words_of(r.glyphs)))
    # Pieces of one loose line, in one column: one line.
    rows.sort(key=lambda r: (r.base, -r.right))
    whole = True
    while whole:
        whole = False
        for r in rows:
            for o in sorted(rows, key=lambda o: abs(r.left - o.right)):
                if o is r or o.zone != r.zone or abs(o.base - r.base) > 1.6:
                    continue
                if r.left < o.left and o.right < r.right and (o.new or r.new) \
                        and not any(min(g.x1, o.right) - max(g.x0, o.left) > 1 for g in r.glyphs):
                    # A word in a hole of the line.
                    r.glyphs += o.glyphs
                    rows.remove(o)
                    whole = True
                    break
                if not -1.5 < r.left - o.right < 4 * r.glyphs[0].size:
                    continue
                lines = [c for c in rows if c.zone == r.zone and 2 < abs(c.base - r.base) < 36
                         and min(c.right, r.right) - max(c.left, o.left) > 0]
                gutter = any(o.right - 2 < edge < r.left + 2 for c in lines if c.right - c.left > 60 for edge in (c.left, c.right))
                if any(c.left < o.left + 3 and c.right > r.right - 3 for c in lines) and not gutter:
                    r.glyphs += o.glyphs
                    r.left, r.new = o.left, True
                    rows.remove(o)
                    whole = True
                    break
            if whole:
                break
    # A line that crosses the gutter between two columns is two lines: beside it,
    # a line ends (or begins) on the same side of the hole, facing another one.
    for r in [r for r in rows if r.zone != "main" and len(r.glyphs) > 20]:
        line = sorted(r.glyphs, key=lambda g: -g.x1)
        near = [o for o in rows if o is not r and o.zone != "main" and 2 < abs(o.base - r.base) < 40]
        facing = lambda o, side: [q for q in near if abs(q.base - o.base) < 2.5 and (  # noqa: E731
            q.right < o.left - 3 if side == "left" else q.left > o.right + 3)]
        for n in range(8, len(line) - 8):
            start, end = line[n - 1].x0, line[n].x1
            if start - end < 0.7 * line[n - 1].size:
                continue
            pairs = [(o, q) for o in near if abs(o.left - start) < 2.5 for q in facing(o, "left")] \
                + [(q, o) for o in near if abs(o.right - end) < 2.5 for q in facing(o, "right")]
            if pairs:
                first, second = min(pairs, key=lambda p: abs(p[0].base - r.base))
                rows.append(Row(second.zone, line[-1].x0, end, r.base, line[n:], new=r.new))
                r.glyphs, r.left, r.zone = line[:n], start, first.zone
                notes.append(f"a line of two columns cut in two (y {r.base:.0f}): {first.zone}, {second.zone}")
                break
    for zone, y, x, target in orders.get("zone", []):
        # A line whose commentary the eye decided: [zone, y, x, right zone].
        for r in rows:
            if r.zone == zone and abs((r.base - y0) / k - y) < 130 and r.left <= x0 + k * x <= r.right:
                r.zone = target
    # The type tells the gemara from the commentaries, even on a line the file
    # had wrong (a mishna taken for Rashi).
    faces = {zone: [(g.font, round(g.size)) for r in rows if (r.zone == "main") == (zone == "main") and not r.new for g in r.glyphs]
             for zone in ("main", "side")}
    usual = {zone: most(all_) for zone, all_ in faces.items() if all_}
    for r in rows:
        r.words = words_of(r.glyphs)
        if r.words:
            face = most([(g.font, round(g.size)) for g in r.glyphs])
            if r.zone != "main" and face == usual.get("main") != usual.get("side") and len(r.words) > 1:
                notes.append(f"{r.zone} line is gemara (y {r.base:.0f}): " + " ".join(w.text for w in r.words))
                r.zone = "main"
    rows = [r for r in rows if r.words]
    for zone in ("rashi", "tosafot"):
        opened = False
        for r in reading([r for r in rows if r.zone == zone]):
            r.words = words_of(r.glyphs, opened) or r.words
            opened = still_open(r.words, opened)
    for zone, y, wrong, right in orders.get("read", []):
        # What the eye reads on the image where the letters of the file mislead.
        for r in rows:
            said = " ".join(w.text for w in r.words)
            if r.zone == zone and abs(r.base - y) < 6 and wrong in said:
                first = next(n for n in range(len(r.words)) if " ".join(w.text for w in r.words[n:]).startswith(wrong))
                count = len(wrong.split())
                old = r.words[first: first + count]
                new = [Word(text, old[min(n, count - 1)].x0, old[min(n, count - 1)].x1, old[min(n, count - 1)].size,
                            old[min(n, count - 1)].font) for n, text in enumerate(right.split())]
                r.words[first: first + count] = new
                notes.append(f"read by eye ({zone}, y {y:.0f}): {wrong} > {right}")
                break
        else:
            notes.append(f"NOT APPLIED ({zone}, y {y:.0f}): {wrong}")
    for r in rows:
        inked = [g for g in r.glyphs if ALLOWED.sub("", g.c)]
        r.left, r.right = min(w.x0 for w in r.words), max(w.x1 for w in r.words)
        r.base = statistics.median(g.y for g in inked)
    return rows, apart


# ---- A page without lines yet -----------------------------------------------------


def triples(words: list[str]) -> set[tuple[str, ...]]:
    words = [w for w in words if w]
    return {tuple(words[n: n + 3]) for n in range(len(words) - 2)}


def edges_of(tractate: Tractate, amud: int, pages: dict[int, dict]) -> tuple[float, float] | None:
    """Where the text of the page starts and ends across the sheet, between its
    margins: the same on every page of the tractate that falls on this side."""
    found = []
    for a in (amud - 2, amud - 4, amud - 6, amud + 2, amud + 4):
        if not pages.get(a):
            continue
        for shift in (0, 1, -1, 2, -2):
            pdf = vilna.pdf_path(tractate.slug, a + shift)
            if not os.path.exists(pdf):
                continue
            frame = fit(pages[a], tractate, a, read_glyphs(pdf)[0])
            if frame and frame[3] >= 0.6 * frame[4]:
                found.append((frame[1], frame[1] + frame[0] * UNITS))
                break
        if len(found) == 3:
            break
    if not found:
        return None
    return statistics.median(f[0] for f in found), statistics.median(f[1] for f in found)


def survey(tractate: Tractate, amud: int, glyphs: list[Glyph], sides: tuple[float, float] | None, notes: list[str]) -> dict | None:
    """The lines of a page that vilna.py set aside, found from the letters: the
    gemara by its type, the commentaries by their type and by their words. The
    result has the shape of a page of the file, in units of the sheet."""
    near = range(max(0, amud - 6), min(len(tractate), amud + 2))
    ours = {zone: triples([letters(t.text) for a in ([amud] if zone == "main" else near) for t in tractate.tokens(zone, a)])
            for zone in ZONES}
    if sides:
        glyphs = [g for g in glyphs if sides[0] - 3 <= g.x0 and g.x1 <= sides[1] + 3]

    def weigh(parts: list[list[Glyph]]) -> list[tuple[list[Glyph], dict[str, int], int]]:
        out = []
        for piece in parts:
            words = words_of(piece)
            if words and not is_marker(piece):
                said = triples([letters(w.text) for w in words])
                out.append((piece, {zone: len(said & ours[zone]) for zone in ZONES}, max(1, len(said))))
        return out
    pieces = weigh(segments(glyphs, 0.72))
    face = lambda p: most([(g.font, round(g.size, 1)) for g in p])  # noqa: E731
    at = lambda p: statistics.median(g.y for g in p)  # noqa: E731
    gemara = [p for p, hits, n in pieces if hits["main"] >= 2 and hits["main"] >= 0.4 * n
              and hits["main"] > max(hits["rashi"], hits["tosafot"])]
    if not gemara:
        # Two lines of gemara that both commentaries quote: the largest type.
        tied = [p for p, hits, n in pieces if hits["main"] >= 2 and hits["main"] >= 0.4 * n]
        gemara = [p for p in tied if face(p)[1] > 0.97 * max(face(q)[1] for q in tied)]
    if not gemara or sum(hits["main"] for p, hits, _ in pieces if p in gemara) < 0.4 * len(ours["main"]):
        return None
    main = statistics.median(face(p)[1] for p in gemara)
    fonts = {face(p)[0] for p in gemara if abs(face(p)[1] - main) < 0.06 * main}
    strong = [(p, "rashi" if hits["rashi"] > hits["tosafot"] else "tosafot") for p, hits, n in pieces
              if max(hits["rashi"], hits["tosafot"]) >= 2 and hits["rashi"] != hits["tosafot"]
              and max(hits["rashi"], hits["tosafot"]) >= 0.4 * n and p not in gemara and abs(face(p)[1] - main) > 0.03 * main]
    if not strong:
        return None
    side = statistics.median(face(p)[1] for p, _ in strong)
    # Rashi and Tosafot are not always in the same size (Menachot).
    bodies = sorted(statistics.median([face(p)[1] for p, o in strong if o == z] or [side]) for z in ("rashi", "tosafot"))
    pieces = weigh(segments(glyphs, 0.72, (main, side)))
    gemara = [p for p, hits, n in pieces if hits["main"] >= 2 and hits["main"] >= 0.4 * n and abs(face(p)[1] - main) < 0.06 * main]
    strong = [(p, "") for p, hits, n in pieces if max(hits["rashi"], hits["tosafot"]) >= 2
              and max(hits["rashi"], hits["tosafot"]) >= 0.4 * n and 0.92 * bodies[0] < face(p)[1] < 1.08 * bodies[1]]
    everyone = [p for p, _ in strong] + [p for p in gemara if abs(face(p)[1] - main) < 0.06 * main]
    left, right = min(g.x0 for p in everyone for g in p) - 2, max(g.x1 for p in everyone for g in p) + 2
    top, bottom = min(at(p) for p in everyone) - 14, max(at(p) for p in everyone) + 14
    # A commentary we do not have goes on below what we know, in the same type.
    script = [g.font for p, _ in strong for g in p]
    script = most(script)
    for p in sorted((p for p, _, _ in pieces), key=at):
        if bottom < at(p) + 14 and at(p) - (bottom - 14) < 1.7 * bodies[1] and 0.95 * bodies[0] < face(p)[1] < 1.05 * bodies[1] \
                and script in {g.font for g in p}:
            bottom = at(p) + 14
    body, others, titles = [], [], []
    counts = {id(p): hits for p, hits, _ in pieces}
    span = lambda p: (min(g.x0 for g in p), max(g.x1 for g in p))  # noqa: E731
    for p, hits, n in pieces:
        a, b = span(p)
        if not (left <= a and b <= right and top <= at(p) <= bottom):
            continue
        font, size = face(p)
        if abs(size - main) < 0.06 * main and font in fonts and hits["main"] >= max(hits["rashi"], hits["tosafot"]):
            body.append(p)
        elif 0.86 * bodies[0] < size and min(w.size for w in words_of(p)) < 1.1 * bodies[1]:
            # (A comment may open with one larger word: a title is large to its end.)
            others.append(p)
        elif size >= 1.1 * bodies[1] and len(words_of(p)) > 1:
            titles.append(p)
    # A line follows the one above it in its column. The commentary of a column
    # is the one its words say as a whole: a quotation does not change it.
    others.sort(key=at)

    def over(p: list[Glyph], q: list[Glyph]) -> bool:
        (a, b), (c, d) = span(p), span(q)
        return min(b, d) - max(a, c) > 0.5 * min(b - a, d - c)
    parent: dict[int, list[Glyph] | None] = {}
    for n, p in enumerate(others):
        above = [q for q in others[:n] if 2 < at(p) - at(q) < 60 and over(p, q)]
        parent[id(p)] = max(above, key=at) if above else None
    sides_of = ("rashi", "tosafot")
    best = {id(p): {z: float(counts[id(p)][z]) for z in sides_of} for p in others}
    for p in reversed(others):
        if parent[id(p)] is not None:
            for z in sides_of:
                best[id(parent[id(p)])][z] += max(best[id(p)][z], max(best[id(p)].values()) - 6)
    decided: dict[int, str] = {}
    for p in others:
        said = best[id(p)]
        held = decided.get(id(parent[id(p)])) if parent[id(p)] is not None else None
        top_zone = max(sides_of, key=lambda z: said[z] + (6 if z == held else 0))
        if held is None and said["rashi"] == said["tosafot"]:
            continue
        decided[id(p)] = top_zone
    page: dict = {"main": [], "rashi": [], "tosafot": []}
    for p in body:
        page["main"].append([min(g.x0 for g in p), at(p), max(g.x1 for g in p) - min(g.x0 for g in p)])
    for p in others:
        if id(p) in decided:
            page[decided[id(p)]].append([min(g.x0 for g in p), at(p), max(g.x1 for g in p) - min(g.x0 for g in p)])
        else:
            notes.append("no commentary for: " + " ".join(w.text for w in words_of(p)))

    # « מכאן ואילך פירוש רבינו שמואל »: in larger letters, in a commentary's column.
    page["titles"] = []
    for p in titles:
        a, b = span(p)
        hosts = [q for q in others if id(q) in decided and over(p, q) and abs(at(q) - at(p)) < 45]
        if hosts and not any(abs(at(q) - at(p)) < 6 and over(p, q) for q in body) and not is_marker(p) \
                and letters("".join(w.text for w in words_of(p))) not in ("רשיכתי", "תוספות") \
                and letters(words_of(p)[0].text) not in CLOSES and counts[id(p)]["main"] == 0:
            page["titles"].append((ZONES.index(decided[id(min(hosts, key=lambda q: abs(at(q) - at(p))))]), p))

    def pitch(lines: list) -> float:
        steps = [b[1] - a[1] for a in lines for b in lines if 2 < b[1] - a[1] < 2.2 * main and min(a[0] + a[2], b[0] + b[2]) > max(a[0], b[0])]
        return statistics.median(sorted(steps)[: max(1, len(steps) // 2)]) if steps else main
    page["pitch"] = [pitch(page["main"]), pitch(page["rashi"] + page["tosafot"])]
    page["types"] = (main, side)
    page["surveyed"] = True
    return page


# ---- Which of our words ----------------------------------------------------------


def loose(word: str) -> str:
    return re.sub("[וי]", "", word).translate(str.maketrans("םןךףץ", "מנכפצ")) or word


def alike(book: str, ours: str) -> float:
    """How much a printed word and one of ours are the same word (0 to 1)."""
    a, b = letters(book), letters(ours)
    if not a or not b:
        return 0
    if a == b:
        return 1
    if len(a) > 2 and len(b) > 2 and loose(a) == loose(b):
        return 0.8
    if ("'" in book or "׳" in book) and len(a) >= 2 and b.startswith(a):
        return 0.7
    return 0


def align(rows: list[Row], ours: list[Token]) -> None:
    """Gives each printed word the place of the same word in our text. One pass
    over the whole zone (Viterbi): a word follows the one before it, or skips a
    few of ours, or jumps elsewhere (the book does not print the commentaries
    in our file's order), which has a price; a word we do not have stays without."""
    printed = [(r, i, w.text) for r in rows for i, w in enumerate(r.words)]
    index: dict[str, list[int]] = defaultdict(list)
    for j, t in enumerate(ours):
        index[loose(letters(t.text))].append(j)
        for n in range(2, len(letters(t.text))):
            index["'" + letters(t.text)[:n]].append(j)
    for r in rows:
        r.at = [None] * len(r.words)
    states: dict[int, tuple[float, tuple | None]] = {-1: (0.0, None)}
    for k, (row, i, text) in enumerate(printed):
        spots = {j: alike(text, ours[j].text) for j in index[loose(letters(text))]}
        if "'" in text:
            spots.update({j: alike(text, ours[j].text) for j in index["'" + letters(text)] if j not in spots})
        best_any = max(states.values(), key=lambda s: s[0])
        fresh = {j: (score - 0.6, back) for j, (score, back) in states.items()}
        for j, same in spots.items():
            if not same:
                continue
            gain = same * (0.8 + 0.45 * min(6, len(letters(text))))
            options = [(best_any[0] - 5.5, best_any[1])]
            for back in range(1, 26):
                if j - back in states:
                    options.append((states[j - back][0] - min(3.0, 0.25 * (back - 1)), states[j - back][1]))
            score, trail = max(options, key=lambda o: o[0])
            if score + gain > fresh.get(j, (-1e9, None))[0]:
                fresh[j] = (score + gain, (k, j, trail))
        if len(fresh) > 600:
            fresh = dict(sorted(fresh.items(), key=lambda s: -s[1][0])[:600])
        states = fresh
    trail = max(states.values(), key=lambda s: s[0])[1]
    pairs = []
    while trail:
        pairs.append((trail[0], trail[1]))
        trail = trail[2]
    # A word of ours goes on one line only: the longer sequence keeps it.
    pairs.reverse()
    chains: list[list[tuple[int, int]]] = []
    for k, j in pairs:
        if chains and k - chains[-1][-1][0] <= 3 and 0 < j - chains[-1][-1][1] <= 6:
            chains[-1].append((k, j))
        else:
            chains.append([(k, j)])
    taken: set[int] = set()
    for chain in sorted(chains, key=lambda c: -len(c)):
        for k, j in chain:
            if j in taken:
                continue
            taken.add(j)
            row, i, _ = printed[k]
            row.at[i] = j


# ---- Writing the page ------------------------------------------------------------


def plain(text: str) -> str:
    return text.replace("״", '"').replace("׳", "'")


def settle(rows: list[Row], ours: list[Token], zone: str) -> tuple[list[tuple[Row, list]], list[list], list[Row]]:
    """The runs of each line and what the book writes differently on them.
    Returns the lines, the `short` entries (token range, text), and the lines
    without any of our words."""
    size = len(ours)
    used = {j for r in rows for j in r.at if j is not None}
    # Our words that no line has, next to words that differ: they are what the
    # book writes otherwise. Each hole goes to the unmatched words beside it.
    out, brief, orphans = [], [], []
    flat = [(r, i) for r in rows for i in range(len(r.words))]
    place = {(id(r), i): n for n, (r, i) in enumerate(flat)}
    owner: dict[int, tuple[int, int]] = {}
    # (Words held by other pages are not in `ours`: its neighbours may not be neighbours.)
    follows = lambda a, b: (ours[b].unit, ours[b].passage, ours[b].word) == (  # noqa: E731
        ours[a].unit, ours[a].passage, ours[a].word + b - a)

    def hole(j: int, k: int) -> list[int]:
        """Our unused words strictly between two places, when they are near."""
        if j is None or k is None or not 0 < k - j - 1 <= 40:
            return []
        return [] if any(m in used for m in range(j + 1, k)) else list(range(j + 1, k))

    # Groups of unmatched words, with the matched one before and after.
    groups = []
    n = 0
    while n < len(flat):
        r, i = flat[n]
        if r.at[i] is not None:
            n += 1
            continue
        m = n
        while m < len(flat) and flat[m][0].at[flat[m][1]] is None:
            m += 1
        before = flat[n - 1][0].at[flat[n - 1][1]] if n else None
        after = flat[m][0].at[flat[m][1]] if m < len(flat) else None
        spots = hole(before, after)
        if before is None and after is not None:
            spots = []
            j = after - 1
            while j >= 0 and j not in used and len(spots) < 12 and follows(j, after):
                spots.insert(0, j)
                j -= 1
        # The words of the group line by line; its hole is shared by their length.
        parts: list[list[int]] = []
        for q in range(n, m):
            if parts and flat[parts[-1][-1]][0] is flat[q][0]:
                parts[-1].append(q)
            else:
                parts.append([q])
        weight = [sum(len(letters(flat[q][0].words[flat[q][1]].text)) + 1 for q in part) for part in parts]
        total, start = sum(weight) or 1, 0
        for p, part in enumerate(parts):
            end = len(spots) if p == len(parts) - 1 else round(len(spots) * sum(weight[: p + 1]) / total)
            groups.append((part, spots[start:end]))
            start = end
        n = m
    by_first = {part[0]: (part, spots) for part, spots in groups}
    given = {j for _, spots in groups for j in spots}
    for r in rows:
        items: list[tuple[list[int], str]] = []
        """The line as (our words, what the book writes for them)."""
        lonely: list[str] = []
        i = 0
        while i < len(r.words):
            n = place[id(r), i]
            if r.at[i] is not None:
                items.append(([r.at[i]], r.words[i].text))
                i += 1
            else:
                part, spots = by_first[n]
                items.append((spots, " ".join(flat[q][0].words[flat[q][1]].text for q in part)))
                i += len(part)
        # Words for which we have none lean on their neighbour.
        solid = [k for k, (spots, _) in enumerate(items) if spots]
        if not solid:
            orphans.append(r)
            continue
        merged: list[tuple[list[int], str]] = []
        waiting = ""
        for spots, text in items:
            if not spots:
                if merged:
                    merged[-1] = (merged[-1][0], merged[-1][1] + " " + text)
                else:
                    waiting = (waiting + " " + text).strip()
            else:
                merged.append((spots, (waiting + " " + text).strip()))
                waiting = ""
        # The gemara's words that the book does not print stay with the word
        # before them, so that every word of ours has its line.
        if zone == "main":
            for k, (spots, text) in enumerate(merged):
                j = spots[-1] + 1
                stop = merged[k + 1][0][0] if k + 1 < len(merged) else None
                extra = []
                while j < size and j not in used and j not in given and j not in owner and ours[j].passage == ours[spots[0]].passage \
                        and (stop is None or j < stop) and len(extra) < 40:
                    if stop is None and not any(m in used for m in range(j, min(size, j + 41))):
                        break
                    extra.append(j)
                    j += 1
                if extra and (stop is None or j == stop or j in used):
                    merged[k] = (spots + extra, text)
        runs: list[list[int]] = []
        for spots, text in merged:
            # A replacement stays within one passage of one commentary.
            first = ours[spots[0]]
            whole = [j for n, j in enumerate(spots) if follows(spots[0], j) and j - spots[0] == n]
            for j in whole:
                owner[j] = (id(r), 0)
            same = len(whole) == 1 and (plain(text) == plain(first.text) or plain(first.text) in ("מתני'", "גמ'"))
            if not same:
                brief.append([whole[0], len(whole), text])
            if runs and runs[-1][0] + runs[-1][1] == whole[0] and follows(runs[-1][0], whole[0]):
                runs[-1][1] += len(whole)
            else:
                runs.append([whole[0], len(whole)])
        out.append((r, runs))
    return out, brief, orphans


def elsewhere(pages: dict[int, dict], amud: int, zone: str) -> set[tuple[int, int, int]]:
    """Our words of a commentary that a neighbouring page already carries."""
    out = set()
    for other, page in pages.items():
        if other == amud or not page:
            continue
        for line in page[zone]:
            for run in line[3:]:
                a = run[3] if len(run) > 3 else other
                out.update((a, run[0], run[1] + d) for d in range(run[2]))
    return out


def square_fonts(rows: list[Row], more: list[Glyph]) -> set[str]:
    """The typefaces in square letters. The book has two kinds of letters: the
    square ones (gemara, dibbour hamat'hil, first word of a Tosafot) and the
    Rashi script. A PDF names its faces by numbers and has several of each, so
    a face is known by the widths of its letters, whatever its scale."""
    widths: dict[str, dict[str, list[float]]] = defaultdict(lambda: defaultdict(list))
    count: dict[str, dict[str, int]] = {"main": defaultdict(int), "side": defaultdict(int)}
    for r in rows:
        for g in r.glyphs:
            count["main" if r.zone == "main" else "side"][g.font] += 1
    for g in [g for r in rows for g in r.glyphs] + more:
        if "א" <= g.c <= "ת":
            widths[g.font][g.c].append((g.x1 - g.x0) / g.size)
    shape = {f: {c: statistics.median(v) for c, v in by.items()} for f, by in widths.items()}
    if not count["side"] or not count["main"]:
        return set()
    script = max(count["side"], key=count["side"].get)
    gemara = max(count["main"], key=count["main"].get)

    def apart(a: str, b: str) -> float | None:
        both = [c for c in shape[a] if c in shape[b]]
        if len(both) < 4:
            return None
        scale = sum(shape[a][c] * shape[b][c] for c in both) / sum(shape[b][c] ** 2 for c in both)
        return (sum((shape[a][c] - scale * shape[b][c]) ** 2 for c in both) / sum(shape[a][c] ** 2 for c in both)) ** 0.5
    out = {gemara}
    body = statistics.median([g.size for r in rows if r.zone != "main" for g in r.glyphs])
    for f in shape:
        if f in (script, gemara):
            continue
        near = apart(f, script)
        if near is None:
            size = statistics.median([g.size for g in [g for r in rows for g in r.glyphs] + more if g.font == f])
            if size > 1.1 * body:
                out.add(f)
        elif near > 0.03:
            out.add(f)
    return out


def leads(row: Row, square: set[str], body: float) -> list[list[int]]:
    """The words of a line that the book sets in square letters: [from, count]."""
    out: list[list[int]] = []
    whole = all(w.font in square for w in row.words)
    for n, w in enumerate(row.words):
        if w.font not in square or (w.size < 0.9 * body and not whole):
            continue
        if out and sum(out[-1]) == n:
            out[-1][1] += 1
        else:
            out.append([n, 1])
    return out


def smaller(row: Row, body: float) -> list[list[int]]:
    """The words of a line that the book sets in smaller type: [from, count]."""
    out: list[list[int]] = []
    body = min(body, statistics.median(g.size for g in row.glyphs))
    for n, w in enumerate(row.words):
        if w.size > 0.92 * body:
            continue
        if out and sum(out[-1]) == n:
            out[-1][1] += 1
        else:
            out.append([n, 1])
    return out


def rewrite(tractate: Tractate, amud: int, pages: dict[int, dict], base: dict | None, pdf: str, orders: dict,
            notes: list[str]) -> dict | None:
    learn(tractate)
    glyphs, _ = read_glyphs(pdf)
    if base is None:
        base = survey(tractate, amud, glyphs, edges_of(tractate, amud, pages), notes)
        if base is None:
            notes.append("this sheet is not our page")
            return None
        frame = (1.0, 0.0, 0.0, 1, 1)
    else:
        frame = fit(base, tractate, amud, glyphs)
    if frame is None or frame[3] < 0.6 * frame[4]:
        notes.append(f"the file and the sheet do not meet ({frame and frame[3:]})")
        return None
    rows, book_apart = gather(base, frame, glyphs, notes, orders)
    k, x0, y0 = frame[:3]
    base = dict(base)
    # `fit` puts the middle of the file's lines on their baseline: what the file
    # sets apart goes up by as much.
    rise = [r.base - 0.32 * statistics.median(g.size for g in r.glyphs) - y0 - k * line[1] for r in rows if r.zone == "main"
            for line in base["main"] if abs(y0 + k * line[1] - r.base) < 4 and x0 + k * line[0] < r.right and x0 + k * (line[0] + line[2]) > r.left]
    for name in ("closing", "formula", "initial"):
        if base.get(name) and rise:
            base[name] = [[e[0], e[1] + statistics.median(rise) / k, *e[2:]] for e in base[name]]
    # A formula, an opening word, a foot block that the file did not have.
    known = [(x0 + k * e[0], x0 + k * (e[0] + e[2]), y0 + k * e[1]) for name in ("closing", "formula", "initial")
             for e in base.get(name, [])]
    has = lambda a, b, y: any(min(b, d) - max(a, c) > 0 and abs(y - m) < 14 for c, d, m in known)  # noqa: E731
    U = lambda a, b, y, tall: [(a - x0) / k, (y - y0) / k, (b - a) / k, tall / k]  # noqa: E731
    ends = tractate.tokens("main", amud)
    placed_at: set[int] = {(e[4], e[5]) for e in base.get("closing", []) if not (len(e) > 7 and e[7])}
    for a, b, y, size, text in book_apart.closings:
        if has(a, b, y):
            continue
        said = [letters(w) for w in text.split()]
        spot = next((j for j in range(len(ends) - len(said) + 1) if [letters(t.text) for t in ends[j: j + len(said)]] == said
                     and ends[j].passage == ends[j + len(said) - 1].passage), None)
        # (It closes the text it stands under: the gemara's, or a commentary's.)
        over = [r for r in rows if r.base < y and min(b, r.right) - max(a, r.left) > 0.5 * (b - a)]
        own = bool(over) and max(over, key=lambda r: r.base).zone == "main"
        if spot is not None and not (own and (ends[spot].passage, ends[spot].word) in placed_at):
            base["closing"] = base.get("closing", []) + [
                U(a, b, y - 0.33 * size, 1.06 * size) + [ends[spot].passage, ends[spot].word, len(said)] + ([] if own else [3])]
            if own:
                placed_at.add((ends[spot].passage, ends[spot].word))
            notes.append(f"closing (y {y:.0f}{'' if own else ', under a commentary'}): {text}")
        else:
            base["formula"] = base.get("formula", []) + [U(a, b, y - 0.33 * size, 1.06 * size) + [text]]
            notes.append(f"closing (y {y:.0f}): {text}")
    gemara = tractate.tokens("main", amud)
    for a, b, y, size, text in book_apart.opening:
        if has(a, b, y):
            continue
        said = [letters(w) for w in text.split()]
        spot = next((j for j in range(len(gemara) - len(said) + 1)
                     if [letters(t.text) for t in gemara[j: j + len(said)]] == said
                     and gemara[j].passage == gemara[j + len(said) - 1].passage), None)
        notes.append(f"opening word (y {y:.0f}, size {size:.0f}): {text}" + ("" if spot is not None else " NOT OURS"))
        if spot is not None:
            base["initial"] = base.get("initial", []) + [
                U(a, b, y - 0.33 * size, 0.66 * size) + [gemara[spot].passage, gemara[spot].word, len(said)]]
    if book_apart.foot:
        notes.append(f"blocks apart, {len(book_apart.foot)} lines: " + " / ".join(
            " ".join(w.text for w in r.words)[:40] for _, r, _ in book_apart.foot))
    # A titled block we have the text of (the Tosafot of Horayot) is made of
    # lines like the others, when the page has no other of that commentary.
    small = 0.0
    if any(z == 2 for z, _, _ in book_apart.foot) and not any(r.zone == "tosafot" for r in rows):
        near = [letters(t.text) for a in (amud - 1, amud, amud + 1) if 0 <= a < len(tractate) for t in tractate.tokens("tosafot", a)]
        ours3 = {tuple(near[n: n + 3]) for n in range(len(near) - 2)}
        said = [letters(w.text) for z, r, _ in book_apart.foot[1:] if z == 2 for w in r.words]
        book3 = [tuple(said[n: n + 3]) for n in range(len(said) - 2)]
        if book3 and sum(g in ours3 for g in book3) > 0.4 * len(book3):
            mine = [(r, size) for z, r, size in book_apart.foot[1:] if z == 2]
            small = statistics.median(size for _, size in mine)
            rows += [r for r, _ in mine]
            book_apart.foot = [f for f in book_apart.foot if f[0] != 2 or f is book_apart.foot[0]]
    # The boxes are counted again: a line may have been added at an edge.
    left, right = min(r.left for r in rows), max(r.right for r in rows)
    pitch = {zone: statistics.median([g.size for r in rows if r.zone == zone for g in r.glyphs] or [10]) for zone in ZONES}
    middle = lambda r: r.base - 0.32 * pitch[r.zone]  # noqa: E731
    top = min(middle(r) - 0.55 * pitch[r.zone] for r in rows)
    bottom = max(middle(r) + 0.6 * pitch[r.zone] for r in rows)
    apart = [("initial", e) for e in base.get("initial", [])] + [("closing", e) for e in base.get("closing", [])] \
        + [("formula", e) for e in base.get("formula", [])]
    for _, e in apart:
        top = min(top, y0 + k * (e[1] - e[3] / 2))
        bottom = max(bottom, y0 + k * (e[1] + e[3] / 2))
    for _, r, size in book_apart.foot:
        bottom = max(bottom, r.base + 0.28 * size)
    scale = UNITS / (right - left)
    X = lambda v: max(0, round((v - left) * scale))  # noqa: E731
    Y = lambda v: round((v - top) * scale)  # noqa: E731
    page: dict = {"height": Y(bottom), "pitch": [round(p * k * scale) for p in base["pitch"][:2]]}
    types = [statistics.median([g.size for r in rows if r.zone == zone for g in r.glyphs] or [0]) for zone in ("rashi", "tosafot")]
    if small or (all(types) and abs(types[1] / types[0] - 1) > 0.09):
        # Tosafot has a type of its own: smaller at the foot of Horayot, larger in Menachot.
        page["pitch"][1:] = [round(1.1 * types[0] * scale), round(1.1 * types[1] * scale)]
    square = square_fonts(rows, [g for _, r, _ in book_apart.foot for g in r.glyphs])
    held: dict[str, list] = {}
    short: list[list] = []
    fills: list[list] = []
    bold: list[list[int]] = []
    note: list[list[int]] = []
    for z, zone in enumerate(ZONES):
        mine = sorted((r for r in rows if r.zone == zone), key=lambda r: (round(r.base), -r.right))
        if zone == "main":
            out_of = {(e[1][4], e[1][5] + d) for e in apart if e[0] != "formula" and not (len(e[1]) > 7 and e[1][7])
                      for d in range(e[1][6])}
            used_apart = out_of
            ours = [t for t in tractate.tokens("main", amud) if (t.passage, t.word) not in out_of]
        else:
            out_of = elsewhere(pages, amud, zone) | {
                (e[8] if len(e) > 8 else amud, e[4], e[5] + d) for e in base.get("closing", [])
                if len(e) > 7 and e[7] == z for d in range(e[6])}
            ours = [t for a in [*range(max(0, amud - 6), amud), amud, amud + 1] if a < len(tractate)
                    for t in tractate.tokens(zone, a) if (t.unit, t.passage, t.word) not in out_of]
        align(reading(mine), ours)
        lines, brief, orphans = settle(reading(mine), ours, zone)
        held[zone] = [
            [X(r.left), Y(middle(r)), min(UNITS - X(r.left), round((r.right - r.left) * scale))]
            + [[ours[j].passage, ours[j].word, n] + ([ours[j].unit] if ours[j].unit != amud else []) for j, n in runs]
            for r, runs in lines]
        for n, (r, _) in enumerate(lines):
            note += [[z, n, *run] for run in smaller(r, pitch[zone])]
        if zone != "main":
            for n, (r, _) in enumerate(lines):
                bold += [[z, n, *run] for run in leads(r, square, pitch[zone])]
        for j, n, text in brief:
            t = ours[j]
            short.append([z, t.passage, t.word, n, text] + ([t.unit] if t.unit != amud else []))
        for r in orphans:
            text = " ".join(w.text for w in r.words)
            if zone == "main":
                notes.append(f"a gemara line without any of our words: {text}")
                continue
            runs = leads(r, square, pitch[zone])
            lead = runs[0][1] if runs and runs[0][0] == 0 else 0
            bold += [[3, len(fills), *run] for run in runs]
            note += [[3, len(fills), *run] for run in smaller(r, pitch[zone])]
            fills.append([z, X(r.left), Y(middle(r)), min(UNITS - X(r.left), round((r.right - r.left) * scale)), text, lead])
            notes.append(f"{zone}, book only (y {r.base:.0f}): {text}")
    page["main"] = held["main"]
    if any(r.zone == "main" for r in rows):
        # The words set larger in their line, besides « מתני' » and « גמ' ».
        size = statistics.median([w.size for r in rows if r.zone == "main" for w in r.words])
        gemara = [t for t in tractate.tokens("main", amud) if (t.passage, t.word) not in used_apart]
        face = most([w.font for r in rows if r.zone == "main" for w in r.words])
        # (A mishna may open with a word in the heavy face, hardly larger than its line.)
        large = [(gemara[j].passage, gemara[j].word) for r in rows if r.zone == "main" for w, j in zip(r.words, r.at)
                 if j is not None and w.size > (1.15 if w.font == face else 1.05) * size
                 and plain(gemara[j].text) not in ("מתני'", "גמ'")]
        if large:
            page["big"] = [[p, w, 1] for p, w in large]
            notes.append("larger words: " + " ".join(next(t.text for t in gemara if (t.passage, t.word) == at) for at in large))
    box = lambda e: [X(x0 + k * e[0]), Y(y0 + k * e[1]), round(k * e[2] * scale), round(k * e[3] * scale)]  # noqa: E731
    for name in ("formula", "closing"):
        if base.get(name):
            page[name] = [box(e) + list(e[4:]) for e in base[name]]
    if short:
        page["short"] = short
    for z in (1, 2):
        lines = [(r, size) for zone, r, size in book_apart.foot if zone == z]
        for r, size in lines:
            text = " ".join(w.text for w in r.words)
            runs = [[0, len(r.words)]] if r.title or letters(text) in ("רשיכתי", "תוספות") else leads(r, square, size)
            bold += [[3, len(fills), *run] for run in runs]
            note += [[3, len(fills), *run] for run in smaller(r, size)]
            fills.append([z, X(r.left), Y(r.base - 0.33 * size), min(UNITS - X(r.left), round((r.right - r.left) * scale)), text,
                          runs[0][1] if runs and runs[0][0] == 0 else 0, round(1.2 * size * scale)])
    if fills:
        page["fill"] = fills
    if base.get("initial"):
        page["initial"] = [box(e) + list(e[4:]) for e in base["initial"]]
    page["rashi"], page["tosafot"] = held["rashi"], held["tosafot"]
    if bold:
        page["bold"] = bold
    if note:
        page["note"] = note
    return page


def reading(rows: list[Row]) -> list[Row]:
    """The lines of a zone in the order they are read: a column to its end,
    then the next one, a wide line closing those above it."""
    left = sorted(rows, key=lambda r: (r.base, -r.right))
    out: list[Row] = []
    while left:
        row = left.pop(0)
        out.append(row)
        while True:
            # The line just under this one, before any line that spans both columns.
            under = [r for r in left if r.base > row.base + 2 and min(r.right, row.right) - max(r.left, row.left)
                     > 0.5 * min(r.right - r.left, row.right - row.left)]
            if not under:
                break
            nxt = min(under, key=lambda r: r.base)
            # Another column still has lines above it that this line covers: they come first.
            if any(r.base < nxt.base - 2 and min(r.right, nxt.right) - max(r.left, nxt.left) > 0 for r in left if r is not nxt):
                break
            left.remove(nxt)
            out.append(nxt)
            row = nxt
    return out


# ---- The files -------------------------------------------------------------------


def chunk_path(slug: str, amud: int) -> str:
    return os.path.join(TEXTS, "talmud-layout", slug, f"{amud // vilna.CHUNK}.json")


def load(slug: str, amuds: range) -> dict[int, dict]:
    out: dict[int, dict] = {}
    for n in {a // vilna.CHUNK for a in amuds if a >= 0}:
        path = chunk_path(slug, n * vilna.CHUNK)
        if not os.path.exists(path):
            continue
        with open(path, encoding="utf8") as f:
            chunk = json.load(f)
        for k, page in enumerate(chunk["pages"]):
            out[chunk["from"] + k] = page
    return out


def save(slug: str, amud: int, page: dict) -> None:
    path = chunk_path(slug, amud)
    if os.path.exists(path):
        with open(path, encoding="utf8") as f:
            chunk = json.load(f)
    else:
        with open(chunk_path(slug, 0), encoding="utf8") as f:
            chunk = {**json.load(f), "from": amud // vilna.CHUNK * vilna.CHUNK, "pages": []}
    chunk["pages"] += [None] * (amud - chunk["from"] + 1 - len(chunk["pages"]))
    chunk["pages"][amud - chunk["from"]] = page
    with open(path, "w", encoding="utf8") as f:
        json.dump(chunk, f, ensure_ascii=False, separators=(",", ":"))
        f.write("\n")


def corrections() -> dict:
    if not os.path.exists(CORRECTIONS):
        return {}
    with open(CORRECTIONS, encoding="utf8") as f:
        return json.load(f)


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    parser.add_argument("tractate")
    parser.add_argument("pages", nargs="+", help="106a 92b")
    parser.add_argument("--write", action="store_true")
    parser.add_argument("--survey", action="store_true", help="find the lines again instead of taking those of the file")
    args = parser.parse_args()
    slug = args.tractate
    tractate = Tractate(slug)
    for name in args.pages:
        amud = vilna.parse_amud(name)
        near = load(slug, range(amud - 6, amud + 8))
        base = None if args.survey else near.get(amud)
        orders = corrections().get(slug, {}).get(name, {})
        page = None
        for shift in (0, 1, -1, 2, -2):
            pdf = vilna.pdf_path(slug, amud + shift)
            if not os.path.exists(pdf):
                continue
            notes: list[str] = []
            page = rewrite(tractate, amud, near, base, pdf, orders, notes)
            if page:
                break
        print(f"{slug} {name}: {'rewritten' if page else 'KEPT AS IT WAS'}")
        for note in notes:
            print("   ", note)
        if page and args.write:
            save(slug, amud, page)


if __name__ == "__main__":
    main()
