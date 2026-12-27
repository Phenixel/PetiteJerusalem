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
the eye decided where the page itself does not tell, `ORIGINAL` (original.json)
the words of the commentaries that the original edition prints otherwise.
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
ORIGINAL = os.path.join(HERE, "original.json")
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
    vowels: str = ""
    """The vowels the book prints on it."""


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
    « פעמ◊ » 0.44, « ואיד◊ » 0.39, « הקומ◊ » 0.30, « בשמ◊ » 0.21. The bold
    letters of Menachot have a final khaf (0.391) and a final pe (0.395),
    « הגו◊ »: read on the 158 words of the tractate that end so."""
    for top, c in ((0.225, "ן"), (0.282, "נ"), (0.295, ""), (0.34, "ץ"), (0.3932, "ך"), (0.42, "ף")):
        if share < top:
            return c or "נ", not c
    return "ם", False


def vowel(ch: str) -> str:
    """The vowel of a sign, stored at its Windows-1255 place like the letters."""
    if "\u05b0" <= ch <= "\u05c2":
        return ch
    for encoding in ("latin-1", "mac_roman"):
        try:
            byte = ch.encode(encoding)
        except UnicodeEncodeError:
            continue
        if 0xC0 <= byte[0] <= 0xD2 and byte[0] not in (0xCA, 0xCE, 0xCF, 0xD0):
            return byte.decode("cp1255")
    return ""


def read_glyphs(pdf: str) -> tuple[list[Glyph], tuple[float, float]]:
    import pymupdf
    page = pymupdf.open(pdf)[0]
    out: list[Glyph] = []
    spaces: list[tuple[float, float]] = []
    signs: dict[int, str] = {}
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
                        if vowel(ch["c"]):
                            signs[id(out[-1])] = vowel(ch["c"])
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
    # A vowel, in the few words printed with theirs: its code is often that of a letter in the other encoding, and it
    # stands on the letter it belongs to.
    row: dict[int, list[Glyph]] = defaultdict(list)
    for g in kept:
        row[round(g.y)].append(g)
    for g in [g for g in kept if id(g) in signs]:
        under = next((o for o in row[round(g.y)] if id(o) not in signs and "א" <= o.c <= "ת" and abs(o.y - g.y) < 0.5
                      and min(o.x1, g.x1) - max(o.x0, g.x0) > 0.6 * (g.x1 - g.x0)), None)
        if under:
            under.vowels += signs[id(g)]
            kept.remove(g)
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
FOLLOWS: set[str] = set()
"""Our words two by two (« a b ») and three by three, in the order of the text."""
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


REFERENCES: set[tuple[str, float]] = set()
"""The faces in which this page prints its references, « (ויקרא כג) »."""


def reference_faces(glyphs: list[Glyph]) -> None:
    """Fills REFERENCES: a bracket, four letters or more, and the bracket that closes it, in one face."""
    REFERENCES.clear()
    row = sorted(glyphs, key=lambda g: (round(g.y), -g.x1))
    since: list[Glyph] = []
    for g in row:
        if g.c in "([":
            since = [g]
        elif since and g.font == since[0].font and abs(g.size - since[0].size) < 0.05 and abs(g.y - since[0].y) < 0.3:
            since.append(g)
            if g.c in ")]":
                if sum("א" <= o.c <= "ת" for o in since) > 3:
                    REFERENCES.add((g.font, round(g.size, 1)))
                since = []
        else:
            since = []


def is_chapter(piece: list[Glyph], base: float) -> bool:
    """« (מב) » after « בסוף ירמיה »: a number between its two brackets, on the
    baseline of the line and in the face of the references. A note number is
    set higher, or has a face of its own."""
    row = sorted(piece, key=lambda g: -g.x1)
    text = "".join(g.c for g in row).rstrip(".:,")
    return bool(re.fullmatch(rf"\({NUMBER}\)|\[{NUMBER}\]", text)) and abs(statistics.median(g.y for g in row) - base) < 0.3 \
        and (row[0].font, round(row[0].size, 1)) in REFERENCES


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


def without_raised(glyphs: list[Glyph]) -> list[Glyph]:
    """Takes out the note numbers that touch a word (« כג:)ב », « לעילג »): one
    to three letters or a bracket, no larger than the line, set over its
    baseline in a face of their own. (« מ(תוך) », on the baseline, is the book's.)"""
    row = sorted(glyphs, key=lambda g: -g.x1)
    if not row:
        return glyphs
    base, size = statistics.median(g.y for g in row), statistics.median(g.size for g in row)
    runs: list[list[Glyph]] = []
    for g in row:
        last = runs[-1][-1] if runs else None
        if last is not None and abs(last.y - g.y) < 0.3 and abs(last.size - g.size) < 0.2 and last.x0 - g.x1 < 0.3 * g.size:
            runs[-1].append(g)
        else:
            runs.append([g])
    gone: set[int] = set()
    for n, run in enumerate(runs):
        text = "".join(g.c for g in run)
        if not 1.2 <= base - run[0].y < 4 or run[0].size > 1.02 * size or not re.fullmatch(r"[(\[]?[א-ת]{0,3}[)\]]?", text):
            continue
        sides = [runs[k] for k in (n - 1, n + 1) if 0 <= k < len(runs)]
        if any(max(q[-1].x0 - run[0].x1, run[-1].x0 - q[0].x1) < 0.14 * size and abs(q[0].y - base) < 0.4 and q[0].font != run[0].font for q in sides):
            gone |= {id(g) for g in run}
    return [g for g in glyphs if id(g) not in gone] if gone else glyphs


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


def stopped(words: list[Word]) -> list[Word]:
    """Cuts after the stop that ends a comment, where the next word touches it
    (« ולסקיה:ר' »), or even steps over it (« קבועס:ילוקו »)."""
    out = []
    for w in words:
        cut = re.fullmatch(r"([^:.]*[א-ת]['\"]?[א-ת]['\"]?)([:.])([(\[]?[א-ת][^:.]*[א-ת'\"][^:.]*[:.]?)", w.text)
        if not cut or (letters(w.text) in KNOWN and cut[2] == "."):
            out.append(w)
            continue
        head, stop, tail = cut.groups()
        if letters(head) not in KNOWN and letters(head[:-1]) in KNOWN and letters(head[-1] + tail) in KNOWN:
            head, tail = head[:-1], head[-1] + tail
        middle = w.x1 - (w.x1 - w.x0) * (len(head) + 1) / (len(head) + len(tail) + 1)
        out += [Word(head + stop, middle, w.x1, w.size, w.font), Word(tail, w.x0, middle, w.size, w.font)]
    return out


def split_at(w: Word, cuts: list[int]) -> list[Word]:
    """The word cut before these characters; the place of each part goes by its length."""
    bounds, out = [0, *cuts, len(w.text)], []
    for a, b in zip(bounds, bounds[1:]):
        x1, x0 = (w.x1 - (w.x1 - w.x0) * n / len(w.text) for n in (a, b))
        out.append(Word(w.text[a:b], x0, x1, w.size, w.font))
    return out


def before_bracket(words: list[Word]) -> list[Word]:
    """Cuts before the bracket of a reference that touches the word before it
    (« בגדיו(ויקרא »). A bracket that opens and closes inside a word is part of it."""
    out = []
    for w in words:
        found = re.fullmatch(r"([(\[]?[א-ת'\"]{3,}[\])]?[.:]?)[(\[][א-ת'\"]{3,}", w.text)
        out += split_at(w, [found.end(1)]) if found else [w]
    return out


def unstuck(words: list[Word]) -> list[Word]:
    """Parts the words of a line that the file prints without spaces
    (« שלמוספיןניתניןמחצי »): three words or more, that our text has side by
    side. Two words that touch may be one in the book (« קאחזינן »): the
    original says so, word by word (`original.json`)."""
    def parts(lump: str) -> list[str] | None:
        for n in range(len(lump) - 1, 1, -1):
            if lump[:n] not in KNOWN:
                continue
            rest = lump[n:]
            if len(rest) > 1 and rest in KNOWN and f"{lump[:n]} {rest}" in FOLLOWS:
                return [lump[:n], rest]
            more = parts(rest) if len(rest) > 3 else None
            if more and f"{lump[:n]} {more[0]}" in FOLLOWS:
                return [lump[:n], *more]
        return None

    said, out = [letters(w.text) for w in words], []
    for n, w in enumerate(words):
        lump = said[n]
        found = parts(lump) if len(lump) > 4 and lump not in KNOWN else None
        if not found or len(found) == 2 and not bracketed(w.text, len(found[0])):
            out.append(w)
            continue
        cuts, count, ends = [], 0, {sum(map(len, found[:k])) for k in range(1, len(found))}
        for at, c in enumerate(w.text):
            if "א" <= c <= "ת":
                if count in ends:
                    # (The bracket that opens before the letter goes with it.)
                    cuts.append(at - 1 if w.text[at - 1] in "([" else at)
                count += 1
        out += split_at(w, cuts)
    return out


def bracketed(text: str, first: int) -> bool:
    """Two words with a bracket between them (« פסחים(דף ») are two in any book;
    `first`: the letters of the first one."""
    return bool(re.match(rf"(?:[^א-ת]*[א-ת]){{{first}}}[^א-ת]*[(\[)\]]", text))


def words_of(glyphs: list[Glyph], opened: bool = False) -> list[Word]:
    """The words of one line, in reading order, without the note markers.
    `opened`: the line above ends inside a reference, whose number starts this one."""
    # (A sign that is no letter, a star or a digit, would stick a note to its word.)
    glyphs = sorted((g for g in without_raised(glyphs) if ALLOWED.sub("", g.c)), key=lambda g: -g.x1)
    if not glyphs:
        return []
    hebrew = [g.size for g in glyphs if "א" <= g.c <= "ת"]
    body = statistics.median(hebrew) if hebrew else glyphs[0].size
    glyphs = without_notes(notes_inside(glyphs, opened), body, opened)
    # A line set tight has spaces of a hair: the cut that gives words we know.
    best = None
    for share in (0.13, 0.08, 0.05, 0.03, 0.014, 0.01):
        words = join(glyphs, share * body, body, opened)
        if not KNOWN:
            return words
        words = stopped(words)
        said = [letters(w.text) for w in words]
        score = sum(len(w) if w in KNOWN else -len(w) for w in said if len(w) > 1) - 0.6 * len(said)
        if best is None or score > best[0]:
            best = (score, words)
    return unstuck(before_bracket(best[1]))


def at_opening(piece: list[Glyph]) -> list[list[Glyph]]:
    """The large word that opens a comment touches the stop of the comment before
    it (« למנין:איבעית »): two words, each with its own type."""
    for n in range(2, len(piece)):
        if piece[n - 1].c in ":." and "א" <= piece[n].c <= "ת" and piece[n].size > 1.2 * statistics.median(g.size for g in piece[:n]):
            return [piece[:n], piece[n:]]
    return [piece]


def stop_first(glyphs: list[Glyph]) -> list[Glyph]:
    """The first letter of that large word may even step over the stop
    (« קבועס:ילוקו »): the stop goes back before it."""
    out = list(glyphs)
    for n in range(1, len(out) - 2):
        a, b, c, d = out[n - 1: n + 3]
        if c.c in ":." and b.size == d.size > 1.2 * max(a.size, c.size) and all("א" <= g.c <= "ת" for g in (a, b, d)):
            out[n], out[n + 1] = c, b
    return out


def opens_after(word: Word, piece: list[Glyph]) -> bool:
    return bool(re.search("[א-ת].*[:.]$", word.text)) and statistics.median(g.size for g in piece) > 1.2 * word.size


def join(glyphs: list[Glyph], gap: float, body: float, opened: bool) -> list[Word]:
    kept: list[list[Glyph]] = []
    base = statistics.median(g.y for g in glyphs) if glyphs else 0
    pieces = [part for piece in cut(stop_first(glyphs), gap, body) for part in at_opening(piece)]
    after = ["".join(g.c for g in piece) for piece in pieces[1:]] + [""]
    for piece, follows in zip(pieces, after):
        text = "".join(g.c for g in piece)
        if re.fullmatch(r"\([אב]", text) and re.match(r"[א-ת]{1,3}\)", follows):
            # (« (ב ה) »: a chapter of a second book, no note number.)
            opened = "("
        if piece[0].size < 0.8 * body and MARKER.match(text) and not is_chapter(piece, base) and not (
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
        if out and last_x is not None and last_x - x1 < gap and not piece[0].after_space and not opens_after(out[-1], piece):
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
        elif merged and split_word(merged[-1].text, w.text):
            merged[-1].text += w.text
            merged[-1].x0 = w.x0
        else:
            merged.append(w)
    # « [] »: what is left of the letter of a note between brackets of its own.
    # A colon in small type at the head of the line is of the margin beside it.
    return [w for n, w in enumerate(merged) if w.text not in ("[]", "()") and not (n == 0 and w.text in ".:" and w.size < 0.7 * body)]


def split_word(a: str, b: str) -> bool:
    """« קיי" » « ל », « המ » « חשבה »: one word, in two pieces on the sheet."""
    if re.search(r"[א-ת]\"$", a) and re.match(r"[א-ת]{1,2}(?![א-ת'\"])", b):
        return True
    return bool(re.fullmatch(r"[א-ת]+[כמנפצ]", a)) and bool(re.match("[א-ת]", b)) \
        and (not re.fullmatch(NUMBER, a) or a not in KNOWN and letters(a + b) in KNOWN)


def learn(tractate: Tractate) -> None:
    KNOWN.clear()
    for a in range(len(tractate)):
        for zone in ZONES:
            KNOWN.update(letters(t.text) for t in tractate.tokens(zone, a))
    KNOWN.discard("")
    FOLLOWS.clear()
    for zone in ZONES:
        run = [w for a in range(len(tractate)) for t in tractate.tokens(zone, a) if (w := letters(t.text))]
        FOLLOWS.update(map(" ".join, zip(run, run[1:])))
        FOLLOWS.update(map(" ".join, zip(run, run[1:], run[2:])))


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
    gloss: bool = False
    """A line of a gloss in small type: never the end of the line beside it."""
    at: list = field(default_factory=list)
    """For each word, the place of our word in the zone's sequence, or None."""


VOWELS = re.compile("[\u05b0-\u05c7]")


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
    row = sorted(glyphs, key=lambda g: -g.x1)
    text = "".join(g.c for g in row)
    if re.fullmatch(r"\(?[אב][א-ת]{1,2}\)?", text) and "(" in text and ")" in text and any(
            a.x0 - b.x1 > 0.15 * a.size for a, b in zip(row, row[1:])):
        # (« (ב יז) »: the second book of the Kings, chapter 17.)
        return False
    return bool(MARKER.match(text)) or not re.search("[א-ת]", text)


def alike_faces(a: Glyph, b: Glyph) -> bool:
    """One face, or two parts of it: some files cut a face up (« TT20F29o00 », « TT20F32o00 »)."""
    cut_up = r"TT[0-9A-F]+o00"
    return abs(a.size - b.size) < 0.6 and (a.font == b.font or bool(re.fullmatch(cut_up, a.font) and re.fullmatch(cut_up, b.font)))


def end_references(rows: list[Row], free: list[Glyph], notes: list[str]) -> None:
    """Gives back to its line the number that ends a reference opened on the
    line before (« (שמות » / « יג) והעליתם »), once all the lines are known."""
    for piece in segments(free, 0.9):
        row = sorted(piece, key=lambda g: -g.x1)
        text = "".join(g.c for g in row)
        found = re.match(rf"{NUMBER}[:.]?[)\]]", text)
        if not found:
            continue
        head = row[:found.end()]
        y, a, b = statistics.median(g.y for g in head), row[-1].x0, row[0].x1
        lines = [r for r in rows if r.zone != "main" and abs(r.base - y) < 1.6 and -2 < a - max(g.x1 for g in r.glyphs) < 2.6 * head[0].size]
        if not lines:
            continue
        line = min(lines, key=lambda r: a - max(g.x1 for g in r.glyphs))
        above = [o for o in rows if o.zone == line.zone and 5 < line.base - o.base < 1.7 * own_size(line.glyphs)]
        over = [o for o in above if min(o.right, line.right) - max(o.left, line.left) > 20]
        for o in [*over, *(o for o in above if o not in over)]:
            start = reference_left_open(o.glyphs)
            if start and alike_faces(start, head[0]):
                notes.append(f"the end of a reference (y {y:.0f}, {line.zone}): {text}")
                line.glyphs += piece
                line.right = max(line.right, b)
                break


def closes(piece: list[Glyph], rows: list[Row]) -> bool:
    """« לא] » or « כא) » in the very type of the text, with the bracket it closes
    open before it, on its line or on one of the three above: a word of the
    text, though it is written as a note number is. So are « [של] » and the
    chapter of a verse, « ובעזרא (ד) »: a note number has a type of its own."""
    row = sorted(piece, key=lambda g: -g.x1)
    text = "".join(g.c for g in row).rstrip(".:,")
    if not letters(text) or text[-1:] not in tuple(")]"):
        return False
    y, a, b = statistics.median(g.y for g in row), row[-1].x0, row[0].x1
    near = [r for r in rows if r.zone != "main" and abs(r.base - y) < 1.6 and -2 < max(r.left - b, a - r.right) < 2 * row[0].size]
    line = min(near, key=lambda r: max(r.left - b, a - r.right), default=None)
    if line is None:
        return False
    own = [(g.font, round(g.size, 1)) for g in line.glyphs if letters(g.c)]
    if abs(row[0].size - own_size(line.glyphs)) > 0.02 * row[0].size or any(
            g.font not in {font for font, _ in own} for g in row if letters(g.c)):
        return False
    if text[0] in "([":
        return True
    kind = "(" if text[-1] == ")" else "["
    above = sorted((r for r in rows if r.zone == line.zone and 2 < y - r.base < 3.4 * row[0].size
                    and min(r.right, max(line.right, b)) - max(r.left, min(line.left, a)) > 20), key=lambda r: -r.base)
    before = [g for g in sorted(line.glyphs, key=lambda g: g.x1) if g.x0 > b - 1]
    for r in above:
        before += sorted(r.glyphs, key=lambda g: g.x1)
    return next((g.c for g in before if g.c in "()[]" and g.font == row[0].font), "") == kind


def is_word(glyphs: list[Glyph], body: Counter) -> bool:
    """« שלא » alone on its piece of a loose line: letters only, in a type the
    page is full of (a note number has its own, or brackets)."""
    if not all(g.lost or g.c in ".:," or "א" <= g.c <= "ת" for g in glyphs):
        return False
    return sum(g.lost or "א" <= g.c <= "ת" for g in glyphs) > 1 \
        and body[most([(g.font, round(g.size, 1)) for g in glyphs])] > 0.12 * sum(body.values())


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


def titled(words: list[Word]) -> bool:
    """« תוספות » over its block: alone, or its first word in larger type; not
    a mere reference (« תוספות יבמות מו: »)."""
    return bool(words) and letters(words[0].text) == "תוספות" and (
        len(words) == 1 or words[0].size > 1.08 * statistics.median(w.size for w in words[1:]))


def of_the_margins(glyphs: list[Glyph], edges: tuple[float, float], bottom: float, side: float) -> set[int]:
    """The letters of the margin commentaries that go on under the page, when
    the margin was too short for them: lines in small type that run over the
    edge of the frame (Kiddushin 62a), and those that go with them."""
    at = lambda p: statistics.median(g.y for g in p)  # noqa: E731
    size = lambda p: statistics.median(g.size for g in p)  # noqa: E731
    pieces = [p for p in segments([g for g in glyphs if g.y > bottom + 2 and g.size < 0.9 * side], 0.72, (side, side))
              if size(p) < 0.86 * side and len(words_of(p)) > 1]
    title = min((at(p) for p in segments([g for g in glyphs if g.y > bottom + 2]) if titled(words_of(p))), default=9e9)
    pieces = [p for p in pieces if at(p) < title - 2]
    # (A line of the margin ends at its own edge, a gutter away from the page: no word stands over that gutter.)
    runs = lambda p, e: any(g.x0 < e + 6 and g.x1 > e - 6 for g in p) and not any(  # noqa: E731
        a.x0 - b.x1 > 0.5 * size(p) and b.x1 - 3 < e < a.x0 + 3 for a, b in zip(p, p[1:]))
    over = [q for q in (sorted(p, key=lambda g: -g.x1) for p in pieces) if any(q[-1].x0 < e - 20 and e + 20 < q[0].x1 and runs(q, e) for e in edges)]
    if not over:
        return set()
    out = list(over)
    while True:
        more = [p for p in pieces if not {id(g) for g in p} & {id(g) for o in out for g in o} and any(
            abs(at(p) - at(o)) < 1.5 * size(o) and abs(size(p) - size(o)) < 0.04 * size(o) and p[0].font == o[0].font for o in out)]
        if not more:
            return {id(g) for p in out for g in p}
        out += more


def set_apart(glyphs: list[Glyph], column: tuple[float, float], edges: tuple[float, float],
              top: float, bottom: float, main: float, side: float) -> tuple[Apart, list[Glyph]]:
    """Takes out of the page the formulas, the opening word and the foot block."""
    apart, gone = Apart(), set()
    pieces = segments([g for g in glyphs if edges[0] - 3 <= g.x0 and g.x1 <= edges[1] + 3], 0.72, (main, side))
    ends: list[tuple[float, float, float, list[Glyph]]] = []
    # « הדרן עלך » at the end of a line of commentary, in a type of its own.
    for piece in list(pieces):
        row = sorted(piece, key=lambda g: -g.x1)
        n = next((n for n in range(1, len(row) - 6) if letters("".join(g.c for g in row[n: n + 7])).startswith(("הדרןעלך", "הדרךעלך"))
                  and (row[n].font, round(row[n].size, 1)) != (row[n - 1].font, round(row[n - 1].size, 1))), 0)
        if n:
            pieces[pieces.index(piece):pieces.index(piece) + 1] = [row[:n], row[n:]]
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
        # Or it is long, and its end stands under its middle (« הדרן עלך כל הזבחים / שקבלו דמן »).
        follows = first != "הדרן" and any(
            0 < y - o < 1.8 * size and words[-1].x0 < d and words[0].x1 > c and (
                "וסליקא" in [letters(w.text) for w in words]
                or (piece[0].font == above[0].font and abs(size - above[0].size) < 0.02 * size and size > 1.08 * side
                    and abs((words[-1].x0 + words[0].x1) - (c + d)) < 16
                    and (words[0].x1 - words[-1].x0 < d - c or len(words_of(above)) == 2)))
            for c, d, o, above in ends)
        if first == "הדרך" and len(words) > 1 and letters(words[1].text) == "עלך":
            # (A misprint of the book, Taanit 15a.)
            first = "הדרן"
            words[0] = Word(first, words[0].x0, words[0].x1, words[0].size, words[0].font)
        if first not in CLOSES and not follows:
            continue
        # Its words stand far apart: the pieces beside it are of it.
        while True:
            a = min(g.x0 for g in piece)
            beside = [p for p in pieces if p is not piece and abs(statistics.median(g.y for g in p) - y) < 1.2
                      and -1 < a - max(g.x1 for g in p) < 2.2 * size and abs(statistics.median(g.size for g in p) - size) < 0.05 * size
                      and p[0].font == piece[0].font and not any(id(g) in gone or g in piece for g in p)]
            # (A line of another column has the edge of that column at its right.)
            beside = [p for p in beside if len(words_of(p)) < 3 or sum(
                abs(max(g.x1 for g in q) - max(g.x1 for g in p)) < 1.2 and abs(statistics.median(g.y for g in q) - y) < 70 for q in pieces) < 4]
            if not beside:
                break
            piece = piece + beside[0]
            words = [words[0]] + words_of(piece)[1:]
        text = " ".join(w.text for w in words)
        a, b = min(g.x0 for g in piece), max(g.x1 for g in piece)
        if a < edges[0] - 2 or b > edges[1] + 2 or (len(words) < 2 and not follows) or size < 0.75 * main or y > bottom + 40 \
                or (first == "הדרן" and letters(words[1].text) != "עלך"):
            continue
        ends.append((a, b, y, piece))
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
    free = [p for p in segments([g for g in glyphs if id(g) not in gone and edges[0] - 2 <= g.x0 and g.x1 <= edges[1] + 2], 0.72, (main, side)) if edges[0] - 2 <= min(g.x0 for g in p) and max(g.x1 for g in p) <= edges[1] + 2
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
        elif titled(words_of(piece)) and bottom + 2 < y < bottom + 45:
            zone = 2
        else:
            continue
        around = [p for p in free if p is not piece and not gone & {id(g) for g in p}]
        if zone == 2:
            # (In Nedarim the block runs under the margins too, as wide as the sheet.)
            under = segments([g for g in glyphs if id(g) not in gone and g.y > y + 2], 0.72, (main, side))
            if sum(1 for p in under if statistics.median(g.y for g in p) - y < 60 and words_of(p)
                   and (min(g.x0 for g in p) < edges[0] - 20 < edges[0] + 40 < max(g.x1 for g in p)
                        or min(g.x0 for g in p) < edges[1] - 40 < edges[1] + 20 < max(g.x1 for g in p))) > 5:
                around = [p for p in under if words_of(p)]
        parts = block(piece, around, alone=title in ("רשיכתי", "תוספות"))
        if len(parts) > 2:
            # The catchword at the foot of the block is not of it.
            tall = statistics.median(g.size for g in parts[-1])
            foot, a, b = (f([v(g) for g in parts[-1]]) for f, v in ((statistics.median, lambda g: g.y), (min, lambda g: g.x0), (max, lambda g: g.x1)))
            under = [p for p in free if not any(p is q for q in parts) and 0 < statistics.median(g.y for g in p) - foot < 1.75 * tall
                     and a - 3 < min(g.x0 for g in p) and max(g.x1 for g in p) < b - 20]
            tail = words_of(parts[-1])
            if len(tail) <= 2 and tail[-1].text[-1] not in ".:" and b < max(g.x1 for g in parts[-2]) - 20:
                under.append(parts.pop())
            if len(under) == 1 and len(words_of(under[0])) <= 2 and words_of(under[0])[-1].text[-1] not in ".:":
                gone.update(id(g) for g in under[0])
        # The chapter ends under the block, in the middle of its last lines.
        foot, tall = (statistics.median(f(g) for g in parts[-1]) for f in (lambda g: g.y, lambda g: g.size))
        for p in free:
            words = words_of(p)
            y = statistics.median(g.y for g in p)
            if -1 < y - foot < 1.9 * tall and [letters(w.text) for w in words[:2]] == ["הדרן", "עלך"] and not any(p is q for q in parts):
                apart.closings.append((words[-1].x0, words[0].x1, y, statistics.median(g.size for g in p),
                                       re.sub("[^א-ת'\"׳״ ]", "", " ".join(w.text for w in words)).strip()))
                gone.update(id(g) for g in p)
        for part in parts:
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
                and (body is None or abs(size(p) - body) < 0.12 * body)
                and (not is_marker(p) or (body is not None and is_word(p, Counter((g.font, round(g.size, 1)) for q in out[-3:] for g in q))))]
        if not near:
            return out
        y = min(at(p) for p in near)
        row = [p for p in near if at(p) - y < 1.5]
        # (A short word in a hole of the line, in its type: not a note number.)
        faces, ink = {(g.font, round(g.size, 1)) for p in row for g in p}, [g for p in row for g in p]
        row += [p for p in pieces if p not in row and p not in out and abs(at(p) - y) < 0.6 and (p[0].font, round(p[0].size, 1)) in faces
                and min(g.x0 for g in ink) < min(g.x0 for g in p) and max(g.x1 for g in p) < max(g.x1 for g in ink)
                and not any(min(g.x1, q.x1) - max(g.x0, q.x0) > 0.5 for g in p for q in ink) and all(letters(g.c) for g in p)]
        for p in pieces if out == [title] else []:
            low, high = min(g.x0 for q in row for g in q), max(g.x1 for q in row for g in q)
            c, d = min(g.x0 for g in p), max(g.x1 for g in p)
            if not any(p is q for q in row) and abs(at(p) - y) < 0.8 and (d < low + 1 or c > high - 1) and abs(size(p) - size(row[0])) < 0.12 * size(p) \
                    and words_of(p) and any(2 < at(q) - y < 1.6 * size(q) and min(g.x0 for g in q) < min(c, low) + 3 and max(g.x1 for g in q) > max(d, high) - 3
                                            for q in pieces):
                row.append(p)
        row.sort(key=lambda p: -max(g.x1 for g in p))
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


def gather(page: dict, frame: tuple, glyphs: list[Glyph], notes: list[str], orders: dict, ours: dict) -> tuple[list[Row], Apart]:
    """The lines of the page with their letters: those of the file, their box
    redrawn on the letters, and those it missed; then what is set apart."""
    k, x0, y0 = frame[:3]
    inside = [line for line in page["main"]]
    body = statistics.median([g.size for g in glyphs for line in inside[:40]
                              if abs(g.y - y0 - k * line[1]) < 6 and x0 + k * line[0] <= g.x0 <= x0 + k * (line[0] + line[2])] or [12])
    small_type = page["types"][1] if "types" in page else statistics.median(
        [g.size for g in glyphs for line in (page["rashi"] or page["tosafot"])[:40]
         if abs(g.y - y0 - k * line[1]) < 6 and x0 + k * line[0] <= g.x0 <= x0 + k * (line[0] + line[2])] or [0.8 * body])
    column = (min((x0 + k * line[0] for line in inside), default=0), max((x0 + k * (line[0] + line[2]) for line in inside), default=0))
    floors = {zone: [y0 + k * line[1] for line in page[zone]] for zone in ZONES}
    # (Tosafot printed at the foot only is under that floor, not above it.)
    floor = max(y for zone in ZONES for y in floors[zone]
                if zone != "tosafot" or not inside or min(floors[zone]) < max(floors["main"])) + 5
    ceiling = min(y0 + k * line[1] for zone in ZONES for line in page[zone])
    lefts = [x0 + k * line[0] for zone in ZONES for line in page[zone]]
    rights = [x0 + k * (line[0] + line[2]) for zone in ZONES for line in page[zone]]
    # (Three lines at least: one of them may have caught a word of the margin.)
    shared = lambda xs: [x for x in xs if sum(abs(o - x) < 3 for o in xs) >= 3] or xs  # noqa: E731
    edges = (min(shared(lefts)), max(shared(rights)))
    foreign = of_the_margins(glyphs, edges, max(y for zone in ZONES for y in floors[zone] if zone == "main" or len(floors[zone]) > 3)
                             if not page.get("fill") else floor, small_type)
    if foreign:
        glyphs = [g for g in glyphs if id(g) not in foreign]
        notes.append(f"the margins go on under the page: {len(foreign)} letters left out")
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
    # The letters by height (they come sorted by it: a band keeps their order).
    level_of: dict[int, list[Glyph]] = defaultdict(list)
    for g in glyphs:
        level_of[round(g.y)].append(g)
    band = lambda y, d: [g for n in range(round(y - d) - 1, round(y + d) + 2) for g in level_of.get(n, ()) if abs(g.y - y) < d]  # noqa: E731
    # The file gives the middle of a line; its baseline is a constant below it.
    for zone in ZONES:
        mine = [r for r in rows if r.zone == zone]
        offsets = []
        for r in mine:
            inside = [g.y for g in band(r.base, 7) if r.left <= (g.x0 + g.x1) / 2 <= r.right]
            if inside:
                y = most([round(v, 1) for v in inside])
                offsets.append(y - r.base)
        shift = statistics.median(offsets) if offsets else 0
        for r in mine:
            r.base += shift
    # A line the file has a few points off: on the baseline that has its letters.
    for r in rows:
        others = [o for o in rows if o is not r and abs(o.base - r.base) < 9.2]
        heights = [round(g.y, 1) for g in band(r.base, 6) if r.left <= (g.x0 + g.x1) / 2 <= r.right
                   and not any(o.left < g.x0 < o.right and abs(g.y - o.base) < 3.2 for o in others)]
        if heights:
            y = most(heights)
            if abs(y - r.base) > 2 and heights.count(y) > 3 * sum(abs(h - r.base) < 2 for h in heights):
                r.base = y
    for zone, left, right, y in orders.get("add", []):
        # A line the rules miss: [zone, left, right, baseline] in points of the sheet.
        rows.append(Row(zone, left, right, y))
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
    glosses(rows, [g for g in free if left <= g.x0 and g.x1 <= right and top <= g.y <= bottom], notes)
    placed = {id(g) for r in rows for g in r.glyphs}
    free = [g for g in free if id(g) not in placed]
    top, bottom, free = beyond(rows, free, apart, (left, right), (top, bottom), notes)
    aside: list[tuple] = []
    within = [g for g in free if left <= g.x0 and g.x1 <= right and top <= g.y <= bottom]
    # (The large word that opens a comment may stand out of its column by a letter.)
    large = 1.1 * min((v for zone, v in sizes.items() if v and zone != "main"), default=99)
    for _ in range(3):
        held = {id(g) for g in within}
        within += [g for g in free if id(g) not in held and g.size > large and g.x0 > right - g.size and any(
            abs(o.y - g.y) < 0.3 and o.font == g.font and abs(o.size - g.size) < 0.1 and -1 < g.x0 - o.x1 < 0.15 * g.size for o in within)]
    loose_ends = segments(within)
    taken = [g for r in rows for g in r.glyphs]
    loose_ends = united([part for piece in loose_ends for part in parted(piece, taken)], rows)
    for piece in loose_ends:
        a, b = min(g.x0 for g in piece), max(g.x1 for g in piece)
        y = statistics.median(g.y for g in piece)
        said = " ".join(w.text for w in words_of(piece)) or "".join(g.c for g in piece)
        # The title of a gloss in small type, centered over it, is a line of its own.
        titled_gloss = letters(said) == "הגהה" and any(
            2 < below - y < 2 * piece[0].size and lo - 3 < a and b < hi + 3 and abs(lo + hi - a - b) < 12 and hi - lo < 130
            for lo, hi, below in [(min(g.x0 for g in q), max(g.x1 for g in q), statistics.median(g.y for g in q)) for q in loose_ends if q is not piece]
            + [(r.left, r.right, r.base) for r in rows])
        if titled_gloss:
            notes.append(f"left out (y {y:.0f}, x {a:.0f} to {b:.0f}, size {piece[0].size:.1f}): {said}")
            aside.append((y, a, b, piece[0].size, list(piece), 1))
            continue

        # A piece that touches a line, on its baseline, is of that line.
        marker = is_marker(piece)
        if marker and closes(piece, rows):
            marker = False
            notes.append(f"a word of the text, not a note number (y {y:.0f}, x {a:.0f} to {b:.0f}, size {piece[0].size:.1f}): {said}")

        def beside(r: Row) -> bool:
            hole = max(r.left - b, a - r.right)
            if all(g.c in ".:" for g in piece):
                # (Note numbers may stand between the line and its colon.)
                lo, hi = (b, r.left) if b < r.left + 1 else (r.right, a)
                hole -= sum(g.x1 - g.x0 for g in free if lo - 1 < g.x0 and g.x1 < hi + 1 and abs(g.y - y) < 4) if hole > 0 else 0
                return -2 < hole < (0.4 if hole == max(r.left - b, a - r.right) else 1.2) * piece[0].size
            if marker and -2 < hole < 2.6 * piece[0].size and piece[0].size < 0.95 * sizes[r.zone]:
                if r.zone != "main" and is_chapter(piece, r.base):
                    return True
                # The number that ends a reference opened on this line, or on
                # the one above (« (שמות » / « כ) »), in the type of the reference.
                before = [r] if b < r.left + 2 else [o for o in rows if o.zone == r.zone and 5 < r.base - o.base < 1.7 * sizes[r.zone]
                                                     and min(o.right, r.right) - max(o.left, r.left) > 20]
                start = [g for g in map(reference_left_open, [o.glyphs for o in before]) if g]
                if start and alike_faces(start[0], piece[0]) and piece[-1 if piece[0].x0 > piece[-1].x0 else 0].c in ")]":
                    return True
            if marker:
                # The first letter of a line whose nun the file never saw.
                # (The sign of « ה"נ » may have another face than its letters.)
                near = min(r.glyphs, key=lambda g: min(abs(g.x0 - b), abs(g.x1 - a)))
                faces = {near.font} if near.c not in "'\"" else {g.font for g in r.glyphs}
                return min(abs(near.x0 - b), abs(near.x1 - a)) < 0.3 * piece[0].size and piece[0].font in faces \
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
        level = [r for r in rows if r.zone != "main" and not marker and size < 0.92 * sizes[r.zone] and abs(r.base - y) < 3.6
                 and -2 < max(r.left - b, a - r.right) < 2 * sizes[r.zone] and spans(r)]
        count = len(words_of(piece))
        if level and (count > 5 and "(" not in said[:1] or count > 1 and not re.search(r"[\[\](){}]", said)) and any(
                2 < abs(statistics.median(g.y for g in q) - y) < 1.4 * size and abs(statistics.median(g.size for g in q) - size) < 0.03 * size
                and abs(max(g.x1 for g in q) - b) < 4 for q in [*loose_ends, *(r.glyphs for r in rows)] if q is not piece):
            # (A line of a gloss in small type, not a reference.)
            level = []
        if level:
            min(level, key=lambda r: abs(r.base - y)).glyphs += piece
            notes.append(f"reference joined to its line (y {y:.0f}): {said}")
            continue
        # A word of a loose line, whose neighbours stand within two letters of it
        # in the same column (« דף » alone is then a word, not a marker).
        # So is « שלא », a number for whoever only reads its letters: a note has
        # brackets, a smaller type or a face of its own.
        lone = not marker or (
            sum(g.lost or "א" <= g.c <= "ת" for g in piece) == 2 and all(g.lost or g.c in ".:," or "א" <= g.c <= "ת" for g in piece)) or (
            sum(g.lost or "א" <= g.c <= "ת" for g in piece) > 2 and all(g.lost or g.c in ".:," or "א" <= g.c <= "ת" for g in piece)
            and any(abs(sizes[r.zone] - size) < 0.03 * size and abs(r.base - y) < 1.6
                    and piece[0].font == most([g.font for g in r.glyphs]) for r in rows))
        big = piece[0].size
        level = [r for r in rows if lone and abs(r.base - y) < 1.6 and 0 < max(r.left - b, a - r.right) < 2 * big
                 and sizes[r.zone] < 1.04 * big and (r.zone == "main" or (big < 1.6 * sizes[r.zone] and not in_main(piece)))
                 and spans(r)]
        # (The end of a first line behind its large opening word: at the edge of the column.)
        level = level or [r for r in rows if lone and r.zone != "main" and abs(r.base - y) < 1.6 and 1.1 * sizes[r.zone] < big < 1.6 * sizes[r.zone]
                          and -1 < a - r.right < 0.5 * big]
        level = level or [r for r in rows if lone and r.zone != "main" and abs(r.base - y) < 2.4 and 0 < r.left - b < 3 * big and opens_large(r)
                          and any(abs(o.left - a) < 2 and 2 < o.base - y < 40 for o in rows)]
        if level:
            min(level, key=lambda r: max(r.left - b, a - r.right)).glyphs += piece
            notes.append(f"joined to a line (y {y:.0f}): {said}")
            continue
        if marker:
            if size > 0.93 * min(v for v in sizes.values() if v) and re.search("[א-ת]", said):
                notes.append(f"taken for a note (y {y:.0f}, x {a:.0f} to {b:.0f}, size {size:.1f}): {said}")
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
        # (The short end of a comment set in the middle, or a word beside a
        # tall one, has a line of the same column just above and just below.)
        up = max((r for r in around if 2 < y - r.base < 1.7 * size), key=lambda r: r.base, default=None)
        down = min((r for r in below if 2 < r.base - y < 1.7 * size), key=lambda r: r.base, default=None)
        level = level or (up is not None and down is not None and up.zone == down.zone and abs(up.left - down.left) < 4
                          and down.right - down.left < 1.35 * (up.right - up.left) and re.search("[א-ת]{2}", said))
        column_of = next((q for q in (down, up) if q is not None and abs(q.left - a) < 2 and abs(q.right - b) < 2), None)
        if column_of and len(words) == 2 and re.search("[א-ת]{2}", said):
            rows.append(Row(column_of.zone, a, b, y, list(piece), new=True))
            notes.append(f"new line of {column_of.zone} (y {y:.0f}), between the edges of its column: {said}")
            continue
        opener = after_large(a, b, y, rows)
        if opener:
            rows.append(Row(opener.zone, a, b, y, list(piece), new=True))
            notes.append(f"new line of {opener.zone} (y {y:.0f}), after its opening word: {said}")
            continue
        if not around or (len(words) <= 2 and not level and (not below or edge - b > 6)):
            notes.append(f"left out (y {y:.0f}, x {a:.0f} to {b:.0f}, size {size:.1f}): {said}")
            aside.append((y, a, b, size, list(piece), len(words)))
            continue
        zone = max(sorted({r.zone for r in around}), key=lambda z: sum(1 / (1 + abs(r.base - y)) for r in around if r.zone == z)
                   * (1 if abs(sizes[z] - size) < 0.1 * size else 0.1))
        rows.append(Row(zone, a, b, y, list(piece), new=True))
        notes.append(f"new line of {zone} (y {y:.0f}): {said}")
    for y, a, b, size, piece, count in sorted(aside, key=lambda p: -p[0]):
        # The first line of a gloss in small type, and its title, over lines
        # that were found after it.
        under = [r for r in rows if r.new and 2 < r.base - y < 1.7 * size and abs(statistics.median(g.size for g in r.glyphs) - size) < 0.12 * size]
        title = letters("".join(w.text for w in words_of(piece))) == "הגהה"
        if title:
            under = [r for r in rows if r.zone != "main" and 2 < r.base - y < 2 * size and r.left - 3 < a and b < r.right + 3 and r.right - r.left < 130]
        if (title and under) or (count > 2 and any(abs(r.left - a) < 3 or abs(r.right - b) < 3 for r in under)):
            zone = min(under, key=lambda r: r.base - y).zone
            rows.append(Row(zone, a, b, y, piece, new=True))
            notes.append(f"new line of {zone} (y {y:.0f}): " + " ".join(w.text for w in words_of(piece)))
    # (A line between two others of a gloss in small type, within its edges.)
    placed = {id(g) for r in rows for g in r.glyphs}
    waiting = [p for p in aside if id(p[4][0]) not in placed and p[5] > 1]
    while waiting:
        found = None
        for p in waiting:
            y, a, b, size, piece, count = p
            gloss = [r for r in rows if r.zone != "main" and 2 < abs(r.base - y) < 1.5 * size and abs(own_size(r.glyphs) - size) < 0.05 * size
                     and len(words_of(r.glyphs)) > 1 and size < 0.86 * sizes[r.zone]]
            host = next((r for r in gloss if abs(r.right - b) < 3 and abs(r.left - a) < 3), None) or next(
                (r for r in gloss if r.base < y and r.left - 3 < a and b < r.right + 3), None)
            if host:
                found = (p, host.zone)
                break
        if not found:
            break
        (y, a, b, size, piece, count), zone = found
        waiting.remove(found[0])
        rows.append(Row(zone, a, b, y, piece, new=True))
        notes.append(f"new line of a gloss of {zone} (y {y:.0f}): " + " ".join(w.text for w in words_of(piece)))
    placed = {id(g) for r in rows for g in r.glyphs}
    top, bottom, free = beyond(rows, [g for g in free if id(g) not in placed], apart, (left, right), (top, bottom), notes)
    for r in rows:
        # (A line has grown by what was joined to it.)
        a, b = min(g.x0 for g in r.glyphs), max(g.x1 for g in r.glyphs)
        # (And where the file had a line, the book may have one word: a catchword.)
        r.left, r.right = (a, b) if len(words_of(r.glyphs)) <= 2 else (min(r.left, a), max(r.right, b))
    if rows:
        catchwords(rows, notes)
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
                if r.zone != "main" and len(words_of(r.glyphs)) > 1 and len(words_of(o.glyphs)) > 4 \
                        and statistics.median(g.size for g in o.glyphs) < 0.85 * statistics.median(g.size for g in r.glyphs):
                    # (A gloss in small type beside the column.)
                    continue
                lines = [c for c in rows if c.zone == r.zone and 2 < abs(c.base - r.base) < 36
                         and min(c.right, r.right) - max(c.left, o.left) > 0]
                gutter = any(o.right - 2 < edge < r.left + 2 for c in lines if c.right - c.left > (60 if r.zone == "main" else 45) for edge in (c.left, c.right))
                if any(c.left < o.left + 3 and c.right > r.right - 3 for c in lines) and not gutter:
                    r.glyphs += o.glyphs
                    r.left, r.new = o.left, True
                    rows.remove(o)
                    whole = True
                    break
            if whole:
                break
    part(rows, ours, notes)
    regutter(rows, notes)
    mend(rows, ours, notes)
    claim(rows, ours, notes)
    in_column(rows, notes)
    by_column(rows, ours, notes)
    regutter(rows, notes)
    rejoin(rows, ours, notes)
    catchwords(rows, notes)
    in_column(rows, notes)
    regutter(rows, notes)
    go_on(rows, ours, notes)
    give_back(rows, notes)
    for zone, y, x, target in orders.get("zone", []):
        # A line whose commentary the eye decided: [zone, y, x, right zone].
        for r in rows:
            if r.zone == zone and abs((r.base - y0) / k - y) < 130 and r.left <= x0 + k * x <= r.right:
                r.zone = target
    placed = {id(g) for r in rows for g in r.glyphs}
    body_faces = Counter((g.font, round(g.size, 1)) for r in rows for g in r.glyphs)
    for piece in segments([g for g in glyphs if id(g) not in placed and left <= g.x0 and g.x1 <= right and top <= g.y <= bottom], 0.9):
        # What is left of the text: the end of a line, or a last line of one or two words.
        said = " ".join(w.text for w in words_of(piece))
        if len(letters(said)) + ("'" in said) < 2 or not any((g.font, round(g.size, 1)) in body_faces for g in piece) \
                or (is_marker(piece) and not is_word(piece, body_faces)):
            continue
        mate = home(piece, rows)
        if mate:
            notes.append(f"given back to its line (y {mate.base:.0f}, {mate.zone}): {said}")
            mate.glyphs += piece
            mate.left, mate.right = min(mate.left, min(g.x0 for g in piece)), max(mate.right, max(g.x1 for g in piece))
        elif said[-1] == ":" and len(letters(said)) > 2 or said.startswith("(תוס"):
            a, b, y, size = min(g.x0 for g in piece), max(g.x1 for g in piece), statistics.median(g.y for g in piece), statistics.median(g.size for g in piece)
            over = min((o for o in rows if 2 < y - o.base < 1.7 * size and o.left - 3 < a and b < o.right + 3
                        and abs(statistics.median(g.size for g in o.glyphs) - size) < (0.4 if said.startswith("(תוס") else 0.12) * size), key=lambda o: y - o.base, default=None)
            if over and not any(abs(o.base - y) < 2.5 and min(b, o.right) > max(a, o.left) for o in rows):
                notes.append(f"a last line (y {y:.0f}, {over.zone}): {said}")
                rows.append(Row(over.zone, a, b, y, list(piece), new=True))
    placed = {id(g) for r in rows for g in r.glyphs}
    for r in [r for r in rows if r.zone != "main" and sizes[r.zone] and statistics.median(g.size for g in r.glyphs) < 0.76 * sizes[r.zone]]:
        if r.base > max(o.base for o in rows if o is not r and statistics.median(g.size for g in o.glyphs) >= 0.76 * sizes[r.zone]):
            notes.append(f"a line of the margin (y {r.base:.0f}): " + " ".join(w.text for w in words_of(r.glyphs))[:60])
            rows.remove(r)
    for piece in segments([g for g in glyphs if id(g) not in placed and left <= g.x0 and g.x1 <= right and top <= g.y <= bottom], 0.9):
        if any((g.font, round(g.size, 1)) in body_faces for g in piece) and (not is_marker(piece) or is_word(piece, body_faces)) and words_of(piece):
            notes.append(f"without a line (y {piece[0].y:.0f}, x {piece[-1].x0:.0f} to {piece[0].x1:.0f}, size {piece[0].size:.1f}): "
                         + " ".join(w.text for w in words_of(piece)))
    end_references(rows, [g for g in glyphs if id(g) not in placed and left <= g.x0 and g.x1 <= right and top <= g.y <= bottom], notes)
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
        opened, before = False, []
        for r in reading([r for r in rows if r.zone == zone]):
            # The line above says it, or the last one read where a column begins.
            above = max((o for o in before if 2 < r.base - o[0].base < 2 * sizes[zone] and min(o[0].right, r.right) - max(o[0].left, r.left) > 20),
                        key=lambda o: o[0].base, default=None)
            opened = above[1] if above else opened
            r.words = words_of(r.glyphs, opened) or r.words
            opened = still_open(r.words, opened)
            before.append((r, opened))
    # The colon of a comment that ends at a hole in its line: with that comment,
    # not at the head of what comes after the hole.
    for r in rows:
        if r.zone != "main" and len(r.words) > 1 and r.words[0].text in (":", "."):
            stop = r.words[0]
            whose = [o for o in rows if o.zone == r.zone and o is not r and abs(o.base - r.base) < 1.6 and o.words
                     and -2 < min(w.x0 for w in o.words) - stop.x1 < 4 * sizes[r.zone]]
            if whose and whose[0].words[-1].text[-1] not in ":.":
                last = whose[0].words[-1]
                whose[0].words[-1] = Word(last.text + stop.text, last.x0, last.x1, last.size, last.font)
                r.words = r.words[1:]
                notes.append(f"a stop given back to the words on its right (y {r.base:.0f}): {last.text}{stop.text}")
    for zone, y, wrong, right, *at in orders.get("read", []):
        # What the eye reads on the image where the letters of the file mislead,
        # or what the original prints where its new setting has a misprint
        # (`at`, where the word stands on its line, when it is said twice).
        for r in [*rows, *(q for _, q, _ in apart.foot)]:
            said = " ".join(w.text for w in r.words)
            if r.zone == zone and abs(r.base - y) < 6 and wrong in said:
                starts = [n for n in range(len(r.words)) if " ".join(w.text for w in r.words[n:]).startswith(wrong)]
                if not starts:
                    continue
                first = min(starts, key=lambda n: abs((r.words[n].x0 + r.words[n].x1) / 2 - at[0])) if at else starts[0]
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


def beyond(rows: list[Row], free: list[Glyph], apart: Apart, sides: tuple[float, float], reach: tuple[float, float],
           notes: list[str]) -> tuple[float, float, list[Glyph]]:
    """Whole lines the file never had, over its first line or under its last
    one: each next to the one before, in the type of the lines beside it. A
    chapter may end between them."""
    left, right = sides
    top, bottom = reach
    outer = sorted(segments([g for g in free if left <= g.x0 and g.x1 <= right]), key=lambda q: statistics.median(g.y for g in q))
    outer = [q for q in outer if len(words_of(q)) > 3 and max(g.x1 for g in q) - min(g.x0 for g in q) > 55]
    first, last = top + 14, bottom - 14
    taken: set[int] = set()
    for way, queue in ((1, outer), (-1, outer[::-1])):
        for piece in queue:
            y, tall = statistics.median(g.y for g in piece), statistics.median(g.size for g in piece)
            a, b, face = min(g.x0 for g in piece), max(g.x1 for g in piece), most([g.font for g in piece])
            if (y <= last - 36 if way > 0 else y >= first + 36) or any(
                    abs(r.base - y) < 3.6 and max(a - r.right, r.left - b) < (-3 if r.zone == "main" else 2 * tall) for r in rows):
                continue
            ends = [c for c in apart.closings if 0 < y - c[2] < 2.4 * c[3]] if way > 0 else []
            beside = [r for r in [*rows, *(line for _, line, _ in apart.foot)] if r.zone != "main" and 2 < way * (y - r.base) and min(b, r.right) - max(a, r.left) > 20
                      and (way * (y - r.base) < 1.35 * tall or any(r.base < c[2] and c[2] - r.base < 2 * c[3] for c in ends))
                      and any(g.font == face and abs(g.size - tall) < 0.08 * tall for g in r.glyphs)]
            if not beside:
                continue
            host = max(beside, key=lambda r: min(b, r.right) - max(a, r.left))
            zone = host.zone
            if any(line is host for _, line, _ in apart.foot):
                apart.foot.append((ZONES.index(zone), Row(zone, a, b, y, list(piece), words_of(piece)), tall))
                taken |= {id(g) for g in piece}
                continue
            rows.append(Row(zone, a, b, y, list(piece), new=True))
            notes.append(f"beyond the lines of the file, {zone} (y {y:.0f})")
            top, bottom = min(top, y - 14), max(bottom, y + 14)
    placed = taken | {id(g) for r in rows for g in r.glyphs}
    return top, bottom, [g for g in free if id(g) not in placed]


def glosses(rows: list[Row], free: list[Glyph], notes: list[str]) -> None:
    """The lines of a gloss in small type that were read with the commentary
    beside it, or not at all: three or more ends of lines of one small size,
    one under the other, between the same two edges. (References never stand so.)"""
    runs: list[tuple] = []  # (left, right, baseline, size, letters, the row it is taken from, a row already?)
    add = lambda q, r, lone=False: runs.append((min(g.x0 for g in q), max(g.x1 for g in q), statistics.median(g.y for g in q),  # noqa: E731
                                                statistics.median(g.size for g in q), q, r, lone))
    for r in rows:
        if r.zone == "main":
            continue
        words = words_of(r.glyphs)
        full = max((w.size for w in words), key=lambda s: sum(len(w.text) for w in words if abs(w.size - s) < 0.3), default=0)
        full = max([full] + [w.size for w in words if sum(abs(w.size - o.size) < 0.3 for o in words) > 1 and w.size < 1.2 * full])
        small = [w.size < 0.86 * full for w in words]
        if not any(small):
            if len(words) > 1:
                add(r.glyphs, None, True)
            continue
        for end in (1, -1):
            n = 0
            for flag in small[::end]:
                if not flag:
                    break
                n += 1
            if 1 < n < len(words):
                part = words[:n] if end == 1 else words[-n:]
                lo, hi = part[-1].x0 - 0.3, part[0].x1 + 0.3
                q = [g for g in r.glyphs if lo <= (g.x0 + g.x1) / 2 <= hi and g.size < 0.9 * full]
                if q:
                    add(q, r)
    for q in segments(free):
        if len(words_of(q)) > 1:
            add(q, None)
    # (A line of which the file had one half.)
    for a in [p for p in runs if p[5] is not None]:
        b = next((b for b in runs if b[5] is None and not b[6] and abs(b[2] - a[2]) < 0.6 and abs(b[3] - a[3]) < 0.04 * a[3]
                  and -1 < max(a[0] - b[1], b[0] - a[1]) < a[3]), None)
        if b:
            runs = [p for p in runs if p is not a and p is not b]
            add(a[4] + b[4], a[5])
    runs.sort(key=lambda p: p[2])
    usual = statistics.median([own_size(r.glyphs) for r in rows if r.zone != "main"] or [0])
    done: set[int] = set()
    for i, first in enumerate(runs):
        size = first[3]
        if i in done or size > 0.86 * usual or not 40 < first[1] - first[0] < 140:
            continue
        chain = [i]
        for j in range(i + 1, len(runs)):
            a, b = runs[chain[-1]], runs[j]
            if j in done or abs(size - b[3]) > 0.04 * size or not 0.7 * size < b[2] - a[2] < 1.3 * size:
                continue
            if abs(first[1] - b[1]) < 3 and abs(first[0] - b[0]) < 3:
                chain.append(j)
            elif b[0] > first[0] - 3 and b[1] < first[1] + 3:
                # (Its last line is a short one.)
                chain.append(j)
                break
        # (The lines of the page above and below it say whose it is.)
        column = [r for r in rows if r.zone != "main" and own_size(r.glyphs) > 0.9 * usual and first[2] - 25 < r.base < runs[chain[-1]][2] + 25
                  and (r.base < first[2] - 3 or r.base > runs[chain[-1]][2] + 3)
                  and min(r.right, first[1]) - max(r.left, first[0]) > 0.6 * (first[1] - first[0])]
        if len(chain) < 3 or not column or all(r is None and lone for *_, r, lone in (runs[j] for j in chain)):
            continue
        done |= set(chain)
        zone = min(column, key=lambda r: min(abs(r.base - first[2]), abs(r.base - runs[chain[-1]][2]))).zone
        for j in chain:
            left, right, y, _, q, r, lone = runs[j]
            if lone:
                continue
            ids = {id(g) for g in q}
            notes.append(f"a gloss set apart from the line beside it (y {y:.0f}, {zone}): " + " ".join(w.text for w in words_of(q))[:60])
            if r is not None:
                r.glyphs = [g for g in r.glyphs if id(g) not in ids]
                r.left, r.right, r.base = min(g.x0 for g in r.glyphs), max(g.x1 for g in r.glyphs), statistics.median(g.y for g in r.glyphs)
            rows.append(Row(zone, left, right, y, list(q), new=True, gloss=True))


def united(pieces: list[list[Glyph]], rows: list[Row]) -> list[list[Glyph]]:
    """The words of a line set so loose that its holes look like gutters: the
    lines above and below run over the hole, and none ends there."""
    out = [sorted(p, key=lambda g: -g.x1) for p in pieces]
    y_of = lambda p: statistics.median(g.y for g in p)  # noqa: E731
    size_of = lambda p: statistics.median(g.size for g in p)  # noqa: E731
    again = True
    while again:
        again = False
        for p in out:
            y, size = y_of(p), size_of(p)
            if is_marker(p):
                continue
            q = max((q for q in out if q is not p and not is_marker(q) and abs(y_of(q) - y) < 0.6 and q[0].font == p[0].font
                     and abs(size_of(q) - size) < 0.02 * size and q[0].x1 < p[-1].x0 + 1), key=lambda q: q[0].x1, default=None)
            if q is None or p[-1].x0 - q[0].x1 > 4 * size or (len(words_of(p)) > 2 and len(words_of(q)) > 2):
                continue
            lo, hi = q[0].x1, p[-1].x0
            if any(abs(r.base - y) < 3 and r.left < hi and lo < r.right for r in rows):
                continue
            lines = [(r.left, r.right, r.base) for r in rows if abs(r.base - y) < 3.2 * size] + [
                (o[-1].x0, o[0].x1, y_of(o)) for o in out if 2 < abs(y_of(o) - y) < 3.2 * size and abs(size_of(o) - size) < 0.1 * size]
            lines = [(a, b) for a, b, base in lines if b - a > 40]
            over = [1 for a, b in lines if a < lo - 0.5 * size and hi + 0.5 * size < b]
            if len(over) < 2 or any(lo - 2 < e < hi + 2 for a, b in lines for e in (a, b)):
                continue
            p += q
            out = [o for o in out if o is not q]
            again = True
            break
    return out


def after_large(a: float, b: float, y: float, rows: list[Row]) -> Row | None:
    """The line whose large opening word, two lines tall, stands at the right
    of a piece set just under it: the piece is the second line of the comment."""
    for o in rows:
        if o.zone != "main" and 6 < y - o.base < 14 and o.left - 3 < a and b < o.right - 8 and opens_large(o):
            line = [g for g in past_reference(o.glyphs) if letters(g.c)]
            body = statistics.median(g.size for g in line[len(line) // 3:])
            tall = [g for n, g in enumerate(line) if all(q.size > 1.12 * body for q in line[: n + 1])]
            if tall and -9 < b - min(g.x0 for g in tall) < 6:
                return o
    return None


def catchwords(rows: list[Row], notes: list[str]) -> None:
    """The catchword under a column is a line of its own, at its left: it is the
    first word of the next page, not a word of this one."""
    for r in [r for r in rows if len(words_of(r.glyphs)) <= 2 and not r.gloss and not (r.new and gloss_title(r.glyphs))]:
        above = [o for o in rows if o is not r and 2 < r.base - o.base < 34 and o.left - 3 < r.left and r.right < o.right + 3]
        # (The last line above may be a short one, set in the middle.)
        above = [o for o in above if r.base - o.base < 22] or [
            o for o in above if any(q.zone == o.zone and 2 < r.base - q.base < 22 and o.left - 3 < q.left < o.right for q in rows)]
        below = [o for o in rows if 2 < o.base - r.base < 16 and min(o.right, r.right) > max(o.left, r.left)
                 and o.right - o.left < 1.4 * max((a.right - a.left for a in above), default=0)]
        body_of = lambda q: statistics.median(g.size for g in q.glyphs)  # noqa: E731
        face_of = lambda q: most([g.font for g in q.glyphs if letters(g.c)] or [g.font for g in q.glyphs])  # noqa: E731
        opener = after_large(r.left, r.right, r.base, [o for o in rows if o is not r])
        if opener:
            r.zone = opener.zone
            continue
        # (A catchword stands in from the left edge: two words that start there are a line.)
        if len(words_of(r.glyphs)) == 2 and r.zone != "main" and any(
                o.zone == r.zone and abs(o.left - r.left) < 1.5 and o.right - o.left > 40 and 2 < abs(o.base - r.base) < 15 for o in rows) and any(
                o.zone == r.zone and o.base > r.base and o.base - r.base < 15 and abs(o.left - r.left) < 40 for o in rows):
            continue
        # (The end of a line: two columns are never that near.)
        mate = next((o for o in rows if o is not r and o.zone != "main" and abs(o.base - r.base) < 1 and len(words_of(o.glyphs)) > 2
                     and -1 < max(o.left - r.right, r.left - o.right) < 0.6 * body_of(r) and abs(own_size(o.glyphs) - own_size(r.glyphs)) < 0.05 * body_of(r)
                     and face_of(o) == face_of(r)), None)
        # (The end of a line that a note number or a large word had cut off.)
        mate = mate or home(r.glyphs, [o for o in rows if o is not r])
        if mate:
            mate.glyphs += r.glyphs
            mate.left, mate.right = min(mate.left, r.left), max(mate.right, r.right)
            rows.remove(r)
            continue
        if above and body_of(r) > 1.35 * max(body_of(a) for a in above):
            continue
        # (The wide lines of the gemara under a commentary do not go on with it.)
        host = max((a for a in above if abs(body_of(a) - body_of(r)) < 0.05 * body_of(r)), key=lambda a: a.base, default=r)
        zone = host.zone if r.new or host.zone == "main" else r.zone
        if above and all(a.zone == "main" for a in above):
            zone = "main"
        below = [o for o in below if (o.zone == zone or zone != "main") and abs(body_of(o) - body_of(r)) < 0.12 * body_of(r)]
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


def gloss_title(piece: list[Glyph]) -> bool:
    """« הגה"ה » alone: the title over a gloss, not the end of the line beside it."""
    return "".join(g.c for g in sorted(piece, key=lambda g: -g.x1)).strip() in ('הגה"ה', "הגה״ה", "הגהה")


def home(piece: list[Glyph], rows: list[Row]) -> Row | None:
    """The line a piece is the end of: at its height, in its column, that is
    under a line of the same text, with a line just above or below that runs
    over both."""
    a, b, y = min(g.x0 for g in piece), max(g.x1 for g in piece), statistics.median(g.y for g in piece)
    size = statistics.median(g.size for g in piece)
    above = [o for o in rows if 2 < y - o.base < 2.2 * size and min(b, o.right) - max(a, o.left) > 0.5 * (b - a)]
    # (A catchword says nothing of the line under it.)
    above = [o for o in above if len(words_of(o.glyphs)) > 2] or above
    over = max(above, key=lambda o: o.base, default=None)
    level = [o for o in rows if abs(o.base - y) < 2.5 and not any(min(b, g.x1) - max(a, g.x0) > 0.8 for g in o.glyphs)
             and not o.gloss and not (o.new and gloss_title(o.glyphs))]
    first, last = max(piece, key=lambda g: g.x1).c, min(piece, key=lambda g: g.x0).c
    inner = "".join(g.c for g in sorted(piece, key=lambda g: -g.x1))
    # (A reference, or the end of one that opened on the line above.)
    reference = last in ")]:." and (first in "([" or re.match(r"[^(\[]*[)\]]", inner))
    several = len(words_of(piece)) > 1 and not reference
    usual = statistics.median([statistics.median(g.size for g in r.glyphs) for r in rows if r.zone != "main"] or [size])
    for o in sorted(level, key=lambda o: max(o.left - b, a - o.right)):
        # (A gloss in small type beside its commentary.)
        kinds = [own_size(piece), own_size(o.glyphs)] if several and o.zone != "main" else [1, 1]
        if min(kinds) < 0.86 * max(kinds) < 0.9 * usual and len(words_of(o.glyphs)) > 1:
            continue
        # (The first word of a line has nothing of its text above it at the top of its column.)
        # (Set large, it is two lines tall: the second one starts after it.)
        tall = size > 1.1 * statistics.median(g.size for g in o.glyphs) and any(
            c.zone == o.zone and abs(c.base - y) < 80 and b - 5 < c.right < b + 5 for c in rows)
        opens = a > o.right - 1 and any(c.zone == o.zone and 2 < c.base - y < 2 * size and c.left < o.left + 3
                                        and (abs(c.right - b) < 5 or tall and c.right > o.right + 3) for c in rows)
        inside = o.left < a and b < o.right
        if not inside and max(o.left - b, a - o.right) > 4 * size:
            continue
        if o.zone == "main" and abs(statistics.median(g.size for g in o.glyphs) - size) > 0.1 * size and len(words_of(o.glyphs)) > 2:
            continue
        low, high = min(o.left, a), max(o.right, b)
        # (The first line under the other commentary's column is as wide as the next one.)
        wide = any(c.zone == o.zone and 2 < c.base - y < 1.5 * size and abs(c.left - low) < 3 and abs(c.right - high) < 3 for c in rows)
        if over and over.zone != o.zone and not opens and not wide:
            continue
        if o.zone != "main" and statistics.median(g.size for g in o.glyphs) > 1.2 * size and 0 < o.left - b < 2 * size \
                and any(2 < c.base - y < 1.6 * size and abs(c.left - a) < 3 for c in rows):
            # (What follows a large opening word on its line.)
            return o
        # (Its ink fills the hole between the two: it is not a gutter.)
        start, end = (o.right - 1, a + 1) if a > o.right - 1 else (b - 1, o.left + 1)
        runs = [c for c in rows if c.zone == o.zone and 2 < abs(c.base - y) < 2.6 * size and c.left < low + 3
                and (c.right > high - 3 or opens and tall) and any(g.x0 < end and g.x1 > start for g in c.glyphs)]
        between = [q for q in rows if q is not o and abs(q.base - y) < 0.6 * min(size, statistics.median(g.size for g in o.glyphs)) and min(q.right, max(o.left, a)) - max(q.left, min(o.right, b)) > 0]
        if (inside or runs) and not between:
            return o
    return None


def whose(glyphs: list[Glyph], ours: dict) -> dict[str, int]:
    """How many groups of three words of each commentary a piece of line has."""
    said = triples([letters(w.text) for w in words_of(glyphs)])
    return {zone: len(said & ours[zone]) for zone in ours}


def part(rows: list[Row], ours: dict, notes: list[str]) -> None:
    """Cuts a line that crosses the gutter between two columns. The hole is a
    gutter when lines around begin and end at its two edges, facing each other,
    or when its two sides are of two commentaries."""
    again = True
    usual = statistics.median([statistics.median(g.size for g in r.glyphs) for r in rows if r.zone != "main"] or [0])
    while again:
        again = False
        for r in [r for r in rows if r.zone != "main" and len(r.glyphs) > 20]:
            line = sorted(r.glyphs, key=lambda g: -g.x1)
            near = [o for o in rows if o is not r and o.zone != "main" and 2 < abs(o.base - r.base) < 40]
            facing = lambda o, side: [q for q in near if abs(q.base - o.base) < 2.5 and (  # noqa: E731
                q.right < o.left - 3 if side == "left" else q.left > o.right + 3)]
            best = None
            for n in range(8, len(line) - 8):
                start, end = line[n - 1].x0, line[n].x1
                if start - end < 0.35 * line[n - 1].size:
                    continue
                # (A large opening word stands apart from the line it opens.)
                kinds = [own_size(q) for q in (line[:n], line[n:])]
                aligned = any(abs(o.left - start) < 2 for o in near) and any(abs(o.right - end) < 2 for o in near)
                gloss = (aligned or start - end > 0.8 * max(kinds)) and min(kinds) < 0.86 * max(kinds) < 0.9 * usual \
                    and len(words_of(line[:n])) > 1 and len(words_of(line[n:])) > 2 and (
                        line[n].c not in "([" or aligned and len(words_of(line[n:])) > 4 and line[-1].c not in ")]") \
                    and (kinds[1] < kinds[0] or len(words_of(line[:n])) > 4 and not any(g.c in "()[]" for g in line[:n]))
                if start - end < 0.7 * line[n - 1].size and not gloss:
                    continue
                if statistics.median(g.size for g in line[:3]) > 1.1 * kinds[1] and len(words_of(line[:n])) < 4 and not gloss:
                    continue
                zones, weight = None, 0
                pairs = [(o, q) for o in near if abs(o.left - start) < 2.5 for q in facing(o, "left")] \
                    + [(q, o) for o in near if abs(o.right - end) < 2.5 for q in facing(o, "right")]
                ends = [sum(abs(o.left - start) < 2.5 for o in near), sum(abs(o.right - end) < 2.5 for o in near)]
                # (Not when the lines just above and just below run on through the hole.)
                beside = [min((o for o in near if 0 < (o.base - r.base) * way < 20 and o.left < end - 5 and o.right > start + 5),
                              key=lambda o: abs(o.base - r.base), default=None) for way in (-1, 1)]
                through = all(o is not None and any(g.x0 < start - 1 and g.x1 > end + 1 for g in o.glyphs) for o in beside)
                far = pairs and min(abs(o.base - r.base) for o, _ in pairs) > 15
                if pairs and all(ends) and not through and not (far and any(
                        o is not None and any(g.x0 < start - 1 and g.x1 > end + 1 for g in o.glyphs) for o in beside)):
                    first, second = min(pairs, key=lambda p: abs(p[0].base - r.base))
                    zones, weight = (first.zone, second.zone), sum(ends)
                # (A gloss in small type beside its commentary.)
                if gloss:
                    zones, weight = (r.zone, r.zone), 9
                a, b = whose(line[:n], ours), whose(line[n:], ours)
                for x, y in (("rashi", "tosafot"), ("tosafot", "rashi")):
                    if a[x] > 1 and b[y] > 1 and a[y] == b[x] == 0:
                        zones, weight = (x, y), weight + 2
                if zones and (best is None or (weight, start - end) > best[0]):
                    best = ((weight, start - end), n, zones)
            if best:
                _, n, zones = best
                start, end = line[n - 1].x0, line[n].x1
                rows.append(Row(zones[1], line[-1].x0, end, r.base, line[n:], new=r.new))
                r.glyphs, r.left, r.zone = line[:n], start, zones[0]
                notes.append(f"a line of two columns cut in two (y {r.base:.0f}): {zones[0]}, {zones[1]}")
                again = True


def claim(rows: list[Row], ours: dict, notes: list[str]) -> None:
    """A line whose words are all of the other commentary goes to it, with the
    lines of its column that say nothing, when its column agrees."""
    said = {id(r): whose(r.glyphs, ours) for r in rows if r.zone != "main"}
    column = lambda r, side: min((o for o in rows if o.zone != "main" and 2 < (o.base - r.base) * side < 20  # noqa: E731
                                  and min(o.right, r.right) - max(o.left, r.left) > 0.6 * min(r.right - r.left, o.right - o.left)),
                                 key=lambda o: abs(o.base - r.base), default=None)
    again = True
    while again:
        again = False
        for r in rows:
            if r.zone == "main":
                continue
            other = "tosafot" if r.zone == "rashi" else "rashi"
            around = [o for o in (column(r, -1), column(r, 1)) if o is not None]
            mine, theirs = said.get(id(r), {}).get(r.zone, 0), said.get(id(r), {}).get(other, 0)
            sure = theirs >= 3 and mine == 0
            weak = mine == 0 and len(around) == 2 and all(o.zone == other for o in around)
            if (sure and (not around or any(o.zone == other for o in around) or theirs >= 6)) or (weak and r.new):
                notes.append(f"a line of {other}, not of {r.zone} (y {r.base:.0f}, {theirs} against {mine})")
                r.zone = other
                again = True


def by_column(rows: list[Row], ours: dict, notes: list[str]) -> None:
    """A commentary fills its column without a break: a few lines given to the
    other one, between lines of the same column, belong to the column. So do
    the first and the last line of a column that none of our words names."""
    alike = lambda q, o: abs(q.left - o.left) < 3 and abs(q.right - o.right) < 3  # noqa: E731

    def give(run: list[Row], zone: str) -> None:
        for r in run:
            notes.append(f"a line of {zone}, not of {r.zone} (y {r.base:.0f}, by its column)")
            r.zone = zone
    side = [r for r in rows if r.zone != "main"]
    under = {}
    for r in side:
        below = [o for o in side if 2 < o.base - r.base < 20 and (abs(o.left - r.left) < 3 or abs(o.right - r.right) < 3)
                 and min(o.right, r.right) - max(o.left, r.left) > 0.9 * min(r.right - r.left, o.right - o.left)]
        if below:
            under[id(r)] = min(below, key=lambda o: o.base)
    lower = {id(o) for o in under.values()}
    for top in [r for r in side if id(r) not in lower]:
        runs: list[list[Row]] = [[top]]
        while id(runs[-1][-1]) in under:
            r = under[id(runs[-1][-1])]
            if r.zone != runs[-1][-1].zone:
                runs.append([])
            runs[-1].append(r)
        for before, run, after in zip(runs, runs[1:], runs[2:]):
            beside = alike(run[0], before[-1]) or alike(run[-1], after[0])
            if len(run) < 5 and beside and before[0].zone == after[0].zone and len(run) < max(len(before), len(after)):
                give(run, before[0].zone)
        for first, second in zip(runs, runs[1:]):
            if first[0].zone == second[0].zone:
                continue
            for run, other in ((first[::-1], second), (second, first[::-1])):
                # From the change of commentary to the change of width.
                own = next((n for n, r in enumerate(run) if not alike(r, other[0])), len(run))
                if 0 < own < 3 and own < len(run) and len(other) > 2 and alike(other[0], other[2]) \
                        and not any(whose(r.glyphs, ours)[r.zone] for r in run[:own]):
                    give(run[:own], other[0].zone)


def in_column(rows: list[Row], notes: list[str]) -> None:
    """The column of the gemara holds the gemara: a line of its width, between
    two of its lines, is one of them; what is beyond its edges is not."""
    body = lambda q: statistics.median(g.size for g in q)  # noqa: E731
    main = [r for r in rows if r.zone == "main"]
    if len(main) < 4:
        return
    size = statistics.median(body(r.glyphs) for r in main)
    for r in list(rows):
        near = [[o for o in main if o is not r and 2 < (o.base - r.base) * way < 1.35 * size] for way in (-1, 1)]
        if not all(near):
            continue
        up, down = (min(q, key=lambda o: abs(o.base - r.base)) for q in near)
        if abs(up.left - down.left) > 3 or abs(up.right - down.right) > 7:
            continue
        low, high = min(up.left, down.left), max(up.right, down.right)
        inked = [g for g in r.glyphs if ALLOWED.sub("", g.c).strip()]
        inside = [g for g in inked if g.x0 > low - 3 and g.x1 < high + 3]
        outside = [g for g in inked if g.x1 < low - 3 or g.x0 > high + 3]
        if len(inside) + len(outside) != len(inked) or not inside or abs(body(inside) - size) > 0.1 * size:
            continue
        wide = max(g.x1 for g in inside) - min(g.x0 for g in inside) > 0.9 * (high - low)
        if r.zone != "main" and wide and not any(o is not r and abs(o.base - r.base) < 0.5 * size for o in main):
            notes.append(f"a line of the gemara, not of {r.zone} (y {r.base:.0f}, in its column)")
        elif not (r.zone == "main" and wide and outside):
            continue
        for part_ in ([g for g in outside if g.x1 < low], [g for g in outside if g.x0 > high]):
            if words_of(part_):
                beside = [o for o in rows if o.zone != "main" and 2 < abs(o.base - r.base) < 1.6 * size
                          and min(max(g.x1 for g in part_), o.right) > max(min(g.x0 for g in part_), o.left)]
                zone = min(beside, key=lambda o: abs(o.base - r.base)).zone if beside else r.zone if r.zone != "main" else "tosafot"
                rows.append(Row(zone, min(g.x0 for g in part_), max(g.x1 for g in part_), statistics.median(g.y for g in part_), part_, new=True))
                notes.append(f"out of the gemara (y {r.base:.0f}): {zone}, " + " ".join(w.text for w in words_of(part_))[:60])
        r.zone, r.glyphs = "main", inside
        r.left, r.right = min(g.x0 for g in inside), max(g.x1 for g in inside)
        if r not in main:
            main.append(r)


def rejoin(rows: list[Row], ours: dict, notes: list[str]) -> None:
    """A piece of a line of commentary that was given to the other one."""
    # Two pieces nearer than two columns ever are.
    for r in sorted((r for r in rows if r.zone != "main" and not r.gloss), key=lambda r: r.right - r.left):
        size = own_size(r.glyphs)
        mate = next((o for o in rows if o is not r and o.zone != "main" and not o.gloss and abs(o.base - r.base) < 1 and abs(own_size(o.glyphs) - size) < 0.05 * size
                     and -1 < max(o.left - r.right, r.left - o.right) < 0.6 * size
                     and not any(whose(r.glyphs, ours)[x] > 1 and whose(o.glyphs, ours)[y] > 1 and whose(r.glyphs, ours)[y] == 0
                                 for x, y in (("rashi", "tosafot"), ("tosafot", "rashi")))), None)
        if mate:
            zone = max(("rashi", "tosafot"), key=lambda z: (whose(r.glyphs, ours)[z] + whose(mate.glyphs, ours)[z], mate.zone == z))
            notes.append(f"one line, not two (y {r.base:.0f}): {zone}, with " + " ".join(w.text for w in words_of(r.glyphs))[:60])
            mate.glyphs += r.glyphs
            mate.zone, mate.left, mate.right = zone, min(mate.left, r.left), max(mate.right, r.right)
            rows.remove(r)
    for r in sorted((r for r in rows if r.zone != "main" and not r.gloss and not (r.new and gloss_title(r.glyphs))), key=lambda r: r.right - r.left):
        side = [o for o in rows if o is not r and o.zone != "main"]
        mate = home(r.glyphs, side)
        if mate is None or r.right - r.left > mate.right - mate.left + 40:
            continue
        mine, theirs = whose(r.glyphs, ours), whose(mate.glyphs, ours)
        # (Each says its own commentary: two columns, whatever zone the file gave them.)
        if any(mine[x] > 1 + 2 * mine[y] and theirs[y] > 1 + 2 * theirs[x] for x, y in (("rashi", "tosafot"), ("tosafot", "rashi"))):
            continue
        # (A gloss in small type beside its commentary.)
        kinds = [own_size(q.glyphs) for q in (r, mate)]
        if min(kinds) < 0.86 * max(kinds) and min(len(words_of(q.glyphs)) for q in (r, mate)) > 1 \
                and max(len(words_of(q.glyphs)) for q in (r, mate)) > 2 and (
                max(r.glyphs, key=lambda g: g.x1).c not in "([" or min(r.glyphs, key=lambda g: g.x0).c not in ")]"):
            continue
        # (They part where two columns part just above or just below.)
        first, second = sorted((r, mate), key=lambda q: q.left)
        if any(2 < abs(a.base - r.base) < 14 and first.right < a.right + 3 and a.right < b.left < second.left + 3 and abs(a.base - b.base) < 1.6
               and min(a.right, first.right) > max(a.left, first.left) and min(b.right, second.right) > max(b.left, second.left)
               for a in side for b in side if a is not b):
            continue
        if mate.zone != r.zone and (mine[r.zone] > max(mine[mate.zone], theirs[mate.zone]) or mine[r.zone] > 1 and mine[mate.zone] == 0
                                    or opens_large(r)):
            continue
        notes.append(f"one line, not two (y {r.base:.0f}): {mate.zone}, with " + " ".join(w.text for w in words_of(r.glyphs))[:60])
        mate.glyphs += r.glyphs
        mate.left, mate.right = min(mate.left, r.left), max(mate.right, r.right)
        rows.remove(r)


def regutter(rows: list[Row], notes: list[str]) -> None:
    """Two columns side by side part where the lines just above or just below
    them do, not at a wider hole a word further."""
    side = [r for r in rows if r.zone != "main"]
    pairs = [(o, r) for r in side for o in side if o is not r and abs(o.base - r.base) < 1.6 and o.right < r.left and r.left - o.right < 40]
    for o, r in pairs:
        near = [(a, b) for a, b in pairs if 2 < abs(a.base - o.base) < 14 and abs(a.left - o.left) < 9 and abs(b.right - r.right) < 3]
        for a, b in sorted(near, key=lambda p: abs(p[0].base - o.base)):
            line = o.glyphs + r.glyphs
            if (abs(a.right - o.right) < 4 and abs(b.left - r.left) < 4) or b.left - a.right < 5:
                continue
            line = [g for g in line if ALLOWED.sub("", g.c).strip()]
            left, right = [g for g in line if g.x1 < a.right + 2], [g for g in line if g.x0 > b.left - 2]
            if len(left) + len(right) != len(line) or not left or not right or min(g.x0 for g in right) - max(g.x1 for g in left) < b.left - a.right - 2:
                continue
            if abs(max(g.x1 for g in left) - a.right) > 3 or abs(min(g.x0 for g in right) - b.left) > 3:
                continue
            notes.append(f"two columns parted at their gutter (y {o.base:.0f})")
            for q, own in ((o, left), (r, right)):
                q.glyphs, q.left, q.right = own, min(g.x0 for g in own), max(g.x1 for g in own)
            break


def own_size(glyphs: list[Glyph]) -> float:
    """The size of a piece of line, its references in smaller type set aside."""
    deep, out = 0, []
    for g in sorted(glyphs, key=lambda g: -g.x1):
        deep = max(0, deep + (g.c in "([") - (g.c in ")]"))
        if not deep and letters(g.c):
            out.append(g.size)
    return statistics.median(out or [g.size for g in glyphs])


def past_reference(glyphs: list[Glyph]) -> list[Glyph]:
    """The letters of a line from the right, without the reference that opens
    it (« (שייך לע"ב) » before the large opening word)."""
    line = sorted(glyphs, key=lambda g: -g.x1)
    if line and line[0].c == "(":
        end = next((n for n, g in enumerate(line[:24]) if g.c == ")"), None)
        if end is not None and len(line) > end + 4:
            return line[end + 1:]
    return line


def opens_large(r: Row) -> bool:
    """A line whose first word is set large: so begin the comments of the
    Tosafot, and those of Rashi only at the head of a chapter."""
    if len(words_of(r.glyphs)) < 2:
        return False
    line = past_reference(r.glyphs)
    body = statistics.median(g.size for g in line[len(line) // 3:])
    first = [g for g in line[:8] if letters(g.c)][:2]
    return bool(first) and min(g.size for g in first) > 1.12 * body


def go_on(rows: list[Row], ours: dict, notes: list[str]) -> None:
    """A comment closes with its colon. Until then it goes on in the line just
    below, in the same column: the two lines are of one commentary, the one
    their words name most."""
    side = [r for r in rows if r.zone != "main"]
    said = {id(r): whose(r.glyphs, ours) for r in side}
    last = lambda r: (words_of(r.glyphs) or [Word(":", 0, 0, 0, "")])[-1].text  # noqa: E731
    group = {id(r): [r] for r in side}
    # (The second line under a large opening word starts after it.)
    second = set()
    for r in side:
        if opens_large(r):
            second |= {id(o) for o in side if 2 < o.base - r.base < 14 and r.left - 3 < o.left and 8 < r.right - o.right < 50}
    for r in side:
        if last(r).endswith(":"):
            continue
        tall = statistics.median(g.size for g in r.glyphs)
        under = [o for o in side if 2 < o.base - r.base < 1.7 * tall and min(o.right, r.right) - max(o.left, r.left) > 0]
        if not under:
            continue
        o = min(under, key=lambda o: o.base)
        same = max(abs(o.left - r.left), abs(o.right - r.right)) < 9 and min(abs(o.left - r.left), abs(o.right - r.right)) < 3
        # (The short end of the comment, set in the middle of its column.)
        tail = last(o)[-1:] in (":", "]") and r.left - 3 < o.left and o.right < r.right + 3 and abs((o.left + o.right) - (r.left + r.right)) < 12
        # (The column narrows where the gemara begins.)
        narrow = o.right - o.left < r.right - r.left and min(abs(o.left - r.left), abs(o.right - r.right)) < 3
        indent = id(o) in second and opens_large(r) or id(r) in second and abs(o.left - r.left) < 3
        if (same or tail or narrow or indent) and group[id(o)] is not group[id(r)]:
            joined = group[id(r)] + group[id(o)]
            for q in joined:
                group[id(q)] = joined
    named = lambda lines, z: sum(said[id(r)][z] for r in lines) / max(1, sum(max(0, len(words_of(r.glyphs)) - 2) for r in lines))  # noqa: E731
    sure = [r for r in side if named([r], r.zone) > 0.3]
    middle = (min(r.left for r in side) + max(r.right for r in side)) / 2 if side else 0
    seen: set[int] = set()
    for lines in group.values():
        if id(lines) in seen:
            continue
        seen.add(id(lines))
        lines.sort(key=lambda r: r.base)
        share = {z: named(lines, z) for z in ("rashi", "tosafot")}
        zone = max(share, key=lambda z: share[z])
        other = "tosafot" if zone == "rashi" else "rashi"
        count = Counter(r.zone for r in lines)
        firm = False
        # A large opening word is of the Tosafot, but at the head of a chapter.
        top = lines[0]
        title = any(r.zone == "main" and 2 < top.base - r.base < 40 and min(r.right, top.right) > max(r.left, top.left) for r in rows)
        large = opens_large(top) and not title
        if share[zone] < 0.3 or share[zone] < 2 * share[other] or (large and zone == "rashi" and share[zone] < 0.6):
            # Our text does not say it: the opening word does, and else the side
            # of the page, by the lines of the same half with the same outer edge.
            left = (top.left + top.right) / 2 < middle
            half = [r for r in sure if ((r.left + r.right) / 2 < middle) == left and r.right - r.left < 1.1 * (middle - min(q.left for q in side))
                    and any(abs(r.left - q.left if left else r.right - q.right) < 3 for q in lines) and not any(r is q for q in lines)]
            by_side = Counter(r.zone for r in half)
            if len(half) > 4 and top.right - top.left < 1.1 * (middle - min(q.left for q in side)) \
                    and max(by_side.values()) > 0.9 * len(half):
                zone, firm = by_side.most_common(1)[0][0], True
            elif large:
                zone, firm = "tosafot", True
            elif len(count) == 2 and max(count.values()) >= 3 * min(count.values()):
                zone = count.most_common(1)[0][0]
            elif len(count) == 2:
                notes.append(f"UNSURE whose (y {top.base:.0f}): {dict(count)}, {share['rashi']:.2f}, {share['tosafot']:.2f}")
                continue
            else:
                continue
        for n, r in enumerate(lines):
            own = "tosafot" if zone == "rashi" else "rashi"
            held = any(max(abs(o.left - r.left), abs(o.right - r.right)) < 3 for o in lines[max(0, n - 1): n + 2] if o is not r)
            if r.zone != zone and (held or firm or not (named([r], own) > 0.4 and said[id(r)][zone] == 0)):
                notes.append(f"a line of {zone}, not of {r.zone} (y {r.base:.0f}, it goes on, {share["rashi"]:.2f} against {share["tosafot"]:.2f})")
                r.zone = zone


def give_back(rows: list[Row], notes: list[str]) -> None:
    """The first word of a line of gemara, taken with the line of commentary at
    its side, goes back over the gutter."""
    for r in [r for r in rows if r.zone != "main"]:
        for o in [o for o in rows if o.zone == "main" and abs(o.base - r.base) < 4]:
            column = [c for c in rows if c.zone == "main" and 2 < abs(c.base - o.base) < 40]
            if len(column) < 2:
                continue
            left, right = most([round(c.left) for c in column]), most([round(c.right) for c in column])
            mine = [c for c in rows if c.zone == r.zone and c is not r and 2 < abs(c.base - r.base) < 40 and (c.left > right or c.right < left)]
            inside = [g for g in r.glyphs if left - 2 < g.x0 and g.x1 < right + 2]
            if not mine or not inside or len(inside) > 0.5 * len(r.glyphs):
                continue
            if any(min(g.x1, q.x1) - max(g.x0, q.x0) > 1 for g in inside for q in o.glyphs):
                continue
            notes.append(f"given back to the gemara (y {o.base:.0f}): " + " ".join(w.text for w in words_of(inside)))
            r.glyphs = [g for g in r.glyphs if g not in inside]
            o.glyphs = o.glyphs + inside
            for q in (r, o):
                q.left, q.right = min(g.x0 for g in q.glyphs), max(g.x1 for g in q.glyphs)


def mend(rows: list[Row], ours: dict, notes: list[str]) -> None:
    """Joins the pieces of one line that were given to two zones: together they
    have the two edges of a line just above or just below; no line around has
    an edge where they part, or their words say that they are one comment."""
    again = True
    while again:
        again = False
        rows.sort(key=lambda r: (r.base, -r.right))
        for r in rows:
            size = statistics.median(g.size for g in r.glyphs)
            level = [o for o in rows if o is not r and abs(o.base - r.base) < 1.6 and o.right < r.left + 1.5 and r.left - o.right < 5 * size]
            if not level:
                continue
            o = max(level, key=lambda o: o.right)
            tall = size > 1.1 * statistics.median(g.size for g in o.glyphs) and len(words_of(r.glyphs)) < 4
            if o.zone == r.zone or (abs(statistics.median(g.size for g in o.glyphs) - size) > 0.12 * size and not tall):
                continue
            size = statistics.median(g.size for g in o.glyphs)
            # (Each says its own commentary.)
            a, b = whose(r.glyphs, ours), whose(o.glyphs, ours)
            # (Between two whole lines of one commentary, it is one more.)
            whole = {(c.base > r.base): c.zone for c in rows if 2 < abs(c.base - r.base) < 1.3 * size and abs(c.left - o.left) < 3
                     and abs(c.right - r.right) < 3 and r.left - o.right < 1.2 * size}
            between = len(whole) == 2 and whole[True] == whole[False] != "main"
            if "main" not in (r.zone, o.zone) and not between and a[r.zone] > 1 + 2 * a[o.zone] and b[o.zone] > 1 + 2 * b[r.zone]:
                continue
            # (Each ends where its column ends: the hole is the gutter.)
            if not tall and r.left - o.right > 0.75 * size and all(
                    sum(2 < abs(c.base - r.base) < 40 and abs(e(c) - e(q)) < 1.5 for c in rows) >= 2
                    for q, e in ((r, lambda c: c.left), (o, lambda c: c.right))):
                continue
            near = [c for c in rows if 2 < abs(c.base - r.base) < 3.6 * size and abs(c.left - o.left) < 3 and abs(c.right - r.right) < 3
                    and abs(statistics.median(g.size for g in c.glyphs) - size) < 0.12 * size]
            if not near:
                continue
            edge = any(o.right - 2 < e < r.left + 2 for c in rows if 2 < abs(c.base - r.base) < 40 and c.right - c.left > 40 for e in (c.left, c.right))
            zone = min(near, key=lambda c: abs(c.base - r.base)).zone
            if tall:
                zone = o.zone
            elif edge and "main" not in (r.zone, o.zone):
                a, b = whose(r.glyphs, ours), whose(o.glyphs, ours)
                zone = o.zone if a[r.zone] == 0 and a[o.zone] > 0 else r.zone if b[o.zone] == 0 and b[r.zone] > 0 else ""
            elif edge:
                continue
            if zone:
                notes.append(f"one line, not two (y {r.base:.0f}): {zone}, was {r.zone} and {o.zone}")
                r.glyphs += o.glyphs
                r.left, r.zone = o.left, zone
                rows.remove(o)
                again = True
                break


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


def survey(tractate: Tractate, amud: int, glyphs: list[Glyph], sides: tuple[float, float] | None, notes: list[str],
           alone: str | None = None) -> dict | None:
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
        body = Counter((g.font, round(g.size, 1)) for g in glyphs if "א" <= g.c <= "ת")
        for piece in parts:
            words = words_of(piece)
            if words and (not is_marker(piece) or is_word(piece, body)):
                said = triples([letters(w.text) for w in words])
                out.append((piece, {zone: len(said & ours[zone]) for zone in ZONES}, max(1, len(said))))
        return out
    pieces = weigh(segments(glyphs, 0.72))
    face = lambda p: most([(g.font, round(g.size, 1)) for g in p])  # noqa: E731
    at = lambda p: statistics.median(g.y for g in p)  # noqa: E731
    gemara = [p for p, hits, n in pieces if hits["main"] >= 2 and hits["main"] >= 0.4 * n
              and hits["main"] > max(hits["rashi"], hits["tosafot"])]
    if not gemara and alone:
        return survey_alone(pieces, alone)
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


def survey_alone(pieces: list[tuple[list[Glyph], dict[str, int], int]], zone: str) -> dict | None:
    """The lines of a page that has one commentary and nothing else (Nazir 33b,
    two columns of Tosafot), in the shape `survey` gives them."""
    known = [p for p, hits, n in pieces if hits[zone] >= 2 and hits[zone] >= 0.4 * n]
    if not known:
        return None
    side = statistics.median(statistics.median(g.size for g in p) for p in known)
    left, right = min(g.x0 for p in known for g in p) - 2, max(g.x1 for p in known for g in p) + 2
    high, low = min(g.y for p in known for g in p) - 4, max(g.y for p in known for g in p) + 4
    lines = []
    for p, _, _ in pieces:
        a, b, y = min(g.x0 for g in p), max(g.x1 for g in p), statistics.median(g.y for g in p)
        if left <= a and b <= right and high <= y <= low and statistics.median(g.size for g in p) > 0.86 * side:
            lines.append([a, y, b - a])
    steps = sorted(b[1] - a[1] for a in lines for b in lines if 2 < b[1] - a[1] < 2.2 * side and min(a[0] + a[2], b[0] + b[2]) > max(a[0], b[0]))
    pitch = statistics.median(steps[: max(1, len(steps) // 2)])
    page: dict = {"main": [], "rashi": [], "tosafot": []}
    page[zone] = lines
    return page | {"titles": [], "pitch": [pitch / 0.88, pitch], "types": (side / 0.8, side), "surveyed": True}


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


def pointed(word: Word, row: Row) -> str:
    """The word with the vowels the book prints on it, if any."""
    own = [g for g in sorted(row.glyphs, key=lambda g: -g.x1)
           if "א" <= g.c <= "ת" and word.x0 - 0.5 < (g.x0 + g.x1) / 2 < word.x1 + 0.5]
    if not any(g.vowels for g in own) or [g.c for g in own] != list(letters(word.text)):
        return word.text
    marks = iter(g.vowels for g in own)
    return "".join(c + next(marks) if "א" <= c <= "ת" else c for c in word.text)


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


def elsewhere(pages: dict[int, dict], amud: float, zone: str) -> set[tuple[int, int, int]]:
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
    if not count["side"]:
        return set()
    script = max(count["side"], key=count["side"].get)
    # (Without gemara on the page, the script alone tells the square letters.)
    gemara = max(count["main"], key=count["main"].get, default=None)

    def apart(a: str, b: str) -> float | None:
        both = [c for c in shape[a] if c in shape[b]]
        if len(both) < 4:
            return None
        scale = sum(shape[a][c] * shape[b][c] for c in both) / sum(shape[b][c] ** 2 for c in both)
        return (sum((shape[a][c] - scale * shape[b][c]) ** 2 for c in both) / sum(shape[a][c] ** 2 for c in both)) ** 0.5
    out = {gemara} - {None}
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


def larger(row: Row, body: float) -> list[list[int]]:
    """The words of a commentary set larger than its line, the one that opens
    a Tosafot before all: [from, count]."""
    out: list[list[int]] = []
    for n, w in enumerate(row.words):
        if w.size < 1.12 * body or not letters(w.text):
            continue
        if out and sum(out[-1]) == n:
            out[-1][1] += 1
        else:
            out.append([n, 1])
    return out


def rewrite(tractate: Tractate, amud: int, pages: dict[int, dict], base: dict | None, pdf: str, orders: dict,
            notes: list[str]) -> dict | None:
    learn(tractate)
    # A page without gemara stands between this amud and the next one.
    alone = orders.get("alone")
    here = amud + 0.5 if alone else amud
    own = None if alone else amud
    glyphs, _ = read_glyphs(pdf)
    for a, b, high, low in orders.get("leave", []):
        # What the editors set among the columns: [left, right, top, bottom] in points of the sheet.
        glyphs = [g for g in glyphs if not (a <= g.x0 and g.x1 <= b and high <= g.y <= low)]
    reference_faces(glyphs)
    if base is None:
        base = survey(tractate, amud, glyphs, edges_of(tractate, amud + 1 if alone else amud, pages), notes, alone)
        if base is None:
            notes.append("this sheet is not our page")
            return None
        frame = (1.0, 0.0, 0.0, 1, 1)
    else:
        frame = fit(base, tractate, amud, glyphs)
    if frame is None or frame[3] < 0.6 * frame[4]:
        notes.append(f"the file and the sheet do not meet ({frame and frame[3:]})")
        return None
    near_text = {zone: triples([letters(t.text) for a in range(max(0, amud - 6), min(len(tractate), amud + 2)) for t in tractate.tokens(zone, a)])
                 for zone in ("rashi", "tosafot")}
    rows, book_apart = gather(base, frame, glyphs, notes, orders, near_text)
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
        if spot is not None and [gemara[spot].passage, gemara[spot].word] not in [e[4:6] for e in base.get("initial", [])]:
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
    large: list[list[int]] = []
    for z, zone in enumerate(ZONES):
        mine = sorted((r for r in rows if r.zone == zone), key=lambda r: (round(r.base), -r.right))
        if zone == "main":
            out_of = {(e[1][4], e[1][5] + d) for e in apart if e[0] != "formula" and not (len(e[1]) > 7 and e[1][7])
                      for d in range(e[1][6])}
            used_apart = out_of
            ours = [t for t in tractate.tokens("main", amud) if (t.passage, t.word) not in out_of]
        else:
            out_of = elsewhere(pages, here, zone) | {
                (e[8] if len(e) > 8 else amud, e[4], e[5] + d) for e in base.get("closing", [])
                if len(e) > 7 and e[7] == z for d in range(e[6])}
            ours = [t for a in [*range(max(0, amud - 6), amud), amud, amud + 1] if a < len(tractate)
                    for t in tractate.tokens(zone, a) if (t.unit, t.passage, t.word) not in out_of]
        align(reading(mine), ours)
        lines, brief, orphans = settle(reading(mine), ours, zone)
        held[zone] = [
            [X(r.left), Y(middle(r)), min(UNITS - X(r.left), round((r.right - r.left) * scale))]
            + [[ours[j].passage, ours[j].word, n] + ([ours[j].unit] if ours[j].unit != own else []) for j, n in runs]
            for r, runs in lines]
        for n, (r, _) in enumerate(lines):
            note += [[z, n, *run] for run in smaller(r, pitch[zone])]
        if zone != "main":
            for n, (r, _) in enumerate(lines):
                bold += [[z, n, *run] for run in leads(r, square, pitch[zone])]
                large += [[z, n, *run] for run in larger(r, pitch[zone])]
        for j, n, text in brief:
            t = ours[j]
            short.append([z, t.passage, t.word, n, text] + ([t.unit] if t.unit != own else []))
        # The vowels of a word are the book's: ours have some the book does not print, and lack others.
        told = {(s[1], s[2], s[5] if len(s) > 5 else amud): s for s in short if s[0] == z}
        for r in mine:
            for w, j in zip(r.words, r.at):
                if j is None:
                    continue
                t, said = ours[j], pointed(w, r)
                entry = told.get((t.passage, t.word, t.unit))
                if entry and entry[3:5] != [1, w.text]:
                    continue
                if said == t.text:
                    if entry:
                        short.remove(entry)
                elif said != w.text and entry:
                    entry[4] = said
                elif not entry and (said != w.text or VOWELS.search(t.text)):
                    said = said if said != w.text else VOWELS.sub("", t.text)
                    short.append([z, t.passage, t.word, 1, said] + ([t.unit] if t.unit != own else []))
        for r in orphans:
            text = " ".join(w.text for w in r.words)
            if zone == "main":
                # (A word of the editors, in the column of a commentary.)
                beside = [o for o in rows if o.zone == "main" and abs(o.base - r.base) < 12 and o is not r and max(o.left - r.right, r.left - o.right) > 3]
                over = min((o for o in rows if o.zone != "main" and 2 < r.base - o.base < 40 and min(o.right, r.right) - max(o.left, r.left) > 20),
                           key=lambda o: r.base - o.base, default=None)
                if not beside or over is None or len(r.words) < 3:
                    notes.append(f"a gemara line without any of our words (y {r.base:.0f}): {text}")
                    continue
                notes.append(f"a line of the editors (y {r.base:.0f}): {text}")
                z = ZONES.index(over.zone)
                bold.append([3, len(fills), 0, len(r.words)])
                fills.append([z, X(r.left), Y(middle(r)), min(UNITS - X(r.left), round((r.right - r.left) * scale)), text, len(r.words)])
                continue
            runs = leads(r, square, pitch[zone])
            lead = runs[0][1] if runs and runs[0][0] == 0 else 0
            bold += [[3, len(fills), *run] for run in runs]
            note += [[3, len(fills), *run] for run in smaller(r, pitch[zone])]
            large += [[3, len(fills), *run] for run in larger(r, pitch[zone])]
            fills.append([z, X(r.left), Y(middle(r)), min(UNITS - X(r.left), round((r.right - r.left) * scale)), text, lead])
            notes.append(f"{zone}, book only (y {r.base:.0f}): {text}")
    page["main"] = held["main"]
    if any(r.zone == "main" for r in rows):
        # The words set larger in their line, besides « מתני' » and « גמ' ».
        size = statistics.median([w.size for r in rows if r.zone == "main" for w in r.words])
        gemara = [t for t in tractate.tokens("main", amud) if (t.passage, t.word) not in used_apart]
        face = most([w.font for r in rows if r.zone == "main" for w in r.words])
        # (A mishna may open with a word in the heavy face, hardly larger than its line.)
        heads = [(gemara[j].passage, gemara[j].word) for r in rows if r.zone == "main" for w, j in zip(r.words, r.at)
                 if j is not None and w.size > (1.15 if w.font == face else 1.05) * size
                 and plain(gemara[j].text) not in ("מתני'", "גמ'")]
        if heads:
            page["big"] = [[p, w, 1] for p, w in heads]
            notes.append("larger words: " + " ".join(next(t.text for t in gemara if (t.passage, t.word) == at) for at in heads))
    box = lambda e: [X(x0 + k * e[0]), Y(y0 + k * e[1]), min(UNITS - X(x0 + k * e[0]), round(k * e[2] * scale)),  # noqa: E731
                     round(k * e[3] * scale)]
    for name in ("formula", "closing"):
        if base.get(name):
            page[name] = [box(e) + list(e[4:]) for e in base[name]]
    if short:
        page["short"] = short
    for z in (1, 2):
        lines = [(r, size) for zone, r, size in book_apart.foot if zone == z]
        # A block wider than the page is brought to its width, letters and all.
        ends = (min((r.left for r, _ in lines), default=left), max((r.right for r, _ in lines), default=right))
        broad = ends[0] < left - 20 or ends[1] > right + 20
        share = (right - left) / (ends[1] - ends[0]) if broad else 1
        along = (lambda v: max(0, round((v - ends[0]) * share * scale))) if broad else X  # noqa: B023
        for r, size in lines:
            text = " ".join(w.text for w in r.words)
            runs = [[0, len(r.words)]] if r.title or letters(text) in ("רשיכתי", "תוספות") else leads(r, square, size)
            bold += [[3, len(fills), *run] for run in runs]
            note += [[3, len(fills), *run] for run in smaller(r, size)]
            large += [[3, len(fills), *run] for run in larger(r, size)] if not r.title else []
            fills.append([z, along(r.left), Y(r.base - 0.33 * size), min(UNITS - along(r.left), round((r.right - r.left) * share * scale)), text,
                          runs[0][1] if runs and runs[0][0] == 0 else 0, round(1.2 * size * share * scale)])
    if fills:
        page["fill"] = fills
    if base.get("initial"):
        page["initial"] = [box(e) + list(e[4:]) for e in base["initial"]]
    page["rashi"], page["tosafot"] = held["rashi"], held["tosafot"]
    if bold:
        page["bold"] = bold
    if note:
        page["note"] = note
    if large:
        page["large"] = large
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


STOP = re.compile("[.:][)\\]]?$")


def abbreviates(short: str, words: list[str]) -> bool:
    """« א"ל » for « אמר ליה »: the letters are the first ones of each word."""
    if not words:
        return not short
    return any(words[0].startswith(short[:n]) and abbreviates(short[n:], words[1:]) for n in range(1, len(short) - len(words) + 2))


def beside(book: list[str], ours: list[str]) -> dict[int, int]:
    """For each word of ours that ends one of the book's, the rank of that word."""
    said, mine = [letters(w) for w in book], [letters(w) for w in ours]
    best: dict[tuple[int, int], tuple[float, tuple | None]] = {(0, 0): (0.0, None)}
    for b in range(len(book) + 1):
        for o in range(len(ours) + 1):
            if (b, o) not in best:
                continue
            score = best[b, o][0]
            steps = [(b + 1, o, -0.3), (b, o + 1, -0.3)]
            if b < len(book) and o < len(ours):
                steps.append((b + 1, o + 1, alike(book[b], ours[o]) or -0.5))
                if '"' in book[b] or "'" in book[b]:
                    steps += [(b + 1, o + n, 0.9 * n) for n in range(2, len(said[b]) + 1)
                              if o + n <= len(ours) and abbreviates(said[b], mine[o:o + n])]
            for nb, no, gain in steps:
                if nb <= len(book) and no <= len(ours) and score + gain > best.get((nb, no), (-1e9, None))[0]:
                    best[nb, no] = (score + gain, (b, o))
    out, at = {}, (len(book), len(ours))
    while best[at][1] is not None:
        b, o = best[at][1]
        if at[0] == b + 1 and at[1] > o:
            out[at[1] - 1] = b
        at = (b, o)
    return out


def with_stops(tractate: Tractate, amud: int, page: dict) -> int:
    """Puts back in the gemara the stops of our text, which the book does not
    print: its sentences are easier to part with them (the owner's choice). A
    stop the book has stays as it prints it. Returns how many were put back."""
    text = {(t.passage, t.word): t.text for t in tractate.tokens("main", amud)}
    kept, count = [], 0
    for entry in page.get("short", []):
        zone, passage, word, n, said = entry[:5]
        if zone != 0:
            kept.append(entry)
            continue
        ours = [text.get((passage, word + d), "") for d in range(n)]
        book = said.split()
        ends = [d for d, w in enumerate(ours) if STOP.search(w)]
        if ends and book:
            at = beside(book, ours)
            for d in ends:
                b = at.get(d)
                if b is None:
                    # A word the book lacks: its stop goes to the word before the next one they share.
                    after = min((at[k] for k in at if k > d), default=len(book))
                    b = after - 1
                if b >= 0 and not STOP.search(book[b]):
                    book[b] += re.search("[.:]", ours[d][-2:])[0]
                    count += 1
        said = " ".join(book)
        if n == 1 and said == ours[0]:
            continue
        kept.append([zone, passage, word, n, said])
    if "short" in page:
        page["short"] = kept
        if not kept:
            del page["short"]
    return count


def errata(tractate: Tractate, amud: int, page: dict, orders: dict) -> None:
    """The misprints of the book that the page keeps, each with the right word:
    the app says it under the page. `[zone, line, word, printed, right word]`."""
    page.pop("errata", None)
    for zone, printed, right in orders.get("errata", []):
        found = [(n, k) for n, line in enumerate(page[zone]) for k, w in enumerate(line_text(page, zone, line, tractate, amud))
                 if letters(w) == letters(printed)]
        assert len(found) == 1, (tractate.slug, amud, printed, found)
        page.setdefault("errata", []).append([ZONES.index(zone), *found[0], printed, right])


def said_once(tractate: Tractate, pages: dict[int, dict]) -> list[str]:
    """A word of our comments stands on one line of the tractate. A page is read
    without the final state of its neighbours, and the book may print a passage
    twice: the second line that points at a word keeps what it writes, as text
    of the book (`short`, or `fill` for a whole line). Returns what was changed."""
    notes: list[str] = []
    order = [(amud, zone, n) for amud in sorted(pages) for zone in ("rashi", "tosafot") for n in range(len(pages[amud][zone]))]
    # First the words each page takes from its own amoud, then those it borrows.
    owner: dict[tuple, tuple] = {}
    for own in (True, False):
        for amud, zone, n in order:
            for m, run in enumerate(pages[amud][zone][n][3:]):
                at = run[3] if len(run) > 3 else amud
                if (at == amud) == own:
                    for k in range(run[1], run[1] + run[2]):
                        owner.setdefault((zone, at, run[0], k), (amud, n, m))
    whole: dict[tuple[int, str], list[int]] = defaultdict(list)
    for amud, zone, n in order:
        page, line, z = pages[amud], pages[amud][zone][n], ZONES.index(zone)
        if all(owner[zone, run[3] if len(run) > 3 else amud, run[0], k] == (amud, n, m)
               for m, run in enumerate(line[3:]) for k in range(run[1], run[1] + run[2])):
            continue
        brief = {(s[5] if len(s) > 5 else amud, s[1], s[2]): s for s in page.get("short", []) if s[0] == z}
        items: list[list] = []  # [kept, at, passage, word, count, text]
        for m, run in enumerate(line[3:]):
            at, k = run[3] if len(run) > 3 else amud, run[1]
            while k < run[1] + run[2]:
                said = brief.get((at, run[0], k))
                count = said[3] if said and k + said[3] <= run[1] + run[2] else 1
                text = said[4] if said and count == said[3] else " ".join(line_text(page, zone, [0, 0, 0, [run[0], k, 1, at]], tractate, amud))
                kept = all(owner[zone, at, run[0], d] == (amud, n, m) for d in range(k, k + count))
                items.append([kept, at, run[0], k, count, text])
                k += count
        before = line_text(page, zone, line, tractate, amud)
        notes.append(f"{vilna.amud_name(tractate.slug, int(amud))}{" (the page after)" if amud != int(amud) else ""} {zone}, words that stand on another line too: {' '.join(before)}")
        if not any(i[0] for i in items):
            whole[amud, zone].append(n)
            continue
        merged: list[list] = []
        waiting = ""
        for kept, at, p, k, count, text in items:
            if kept:
                merged.append([at, p, k, count, f"{waiting} {text}".strip(), bool(waiting)])
                waiting = ""
            elif merged:
                merged[-1][4:] = [f"{merged[-1][4]} {text}", True]
            else:
                waiting = f"{waiting} {text}".strip()
        gone = {(i[1], i[2], i[3]) for i in items if not i[0]}
        held = {(at, p, k) for at, p, k, *_ in merged}
        lines = [other for o, other in enumerate(page[zone]) if o != n]
        used = {(r[3] if len(r) > 3 else amud, r[0], d) for other in lines for r in other[3:] for d in range(r[1], r[1] + r[2])}
        drop = {key for key in gone if key not in used} | {(at, p, k) for at, p, k, _, _, new in merged if new}
        page["short"] = [s for s in page.get("short", []) if s[0] != z or (s[5] if len(s) > 5 else amud, s[1], s[2]) not in drop]
        page["short"] += [[z, p, k, count, text] + ([at] if at != amud else []) for at, p, k, count, text, new in merged if new]
        runs: list[list[int]] = []
        for at, p, k, count, *_ in merged:
            if runs and (runs[-1][3] if len(runs[-1]) > 3 else amud) == at and runs[-1][0] == p and runs[-1][1] + runs[-1][2] == k:
                runs[-1][2] += count
            else:
                runs.append([p, k, count] + ([at] if at != amud else []))
        line[3:] = runs
        assert held and line_text(page, zone, line, tractate, amud) == before, (amud, zone, n)
    for (amud, zone), lost in whole.items():
        page, z = pages[amud], ZONES.index(zone)
        fills = page.setdefault("fill", [])
        at = {n: len(fills) + i for i, n in enumerate(lost)}
        opens = {b[1]: b[3] for b in page.get("bold", []) if b[0] == z and b[2] == 0}
        fills += [[z, *page[zone][n][:3], " ".join(line_text(page, zone, page[zone][n], tractate, amud)), opens.get(n, 0)] for n in lost]
        for name in ("bold", "note", "large"):
            for entry in page.get(name, []):
                if entry[0] == z:
                    entry[:2] = [3, at[entry[1]]] if entry[1] in at else [z, entry[1] - sum(n < entry[1] for n in lost)]
        page[zone] = [line for n, line in enumerate(page[zone]) if n not in at]
        used = {(r[3] if len(r) > 3 else amud, r[0], d) for line in page[zone] for r in line[3:] for d in range(r[1], r[1] + r[2])}
        page["short"] = [s for s in page.get("short", []) if s[0] != z or (s[5] if len(s) > 5 else amud, s[1], s[2]) in used]
    for page in pages.values():
        if "short" in page and not page["short"]:
            del page["short"]
    return notes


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
        for after, page in chunk.get("between", {}).items():
            out[int(after) + 0.5] = page
    return out


def save(slug: str, amud: float, page: dict) -> None:
    """Amud 62.5: the page without gemara that the book prints after amud 62."""
    path = chunk_path(slug, int(amud))
    if os.path.exists(path):
        with open(path, encoding="utf8") as f:
            chunk = json.load(f)
    else:
        with open(chunk_path(slug, 0), encoding="utf8") as f:
            chunk = {**json.load(f), "from": amud // vilna.CHUNK * vilna.CHUNK, "pages": []}
    if amud != int(amud):
        chunk.setdefault("between", {})[str(int(amud))] = page
    else:
        chunk["pages"] += [None] * (amud - chunk["from"] + 1 - len(chunk["pages"]))
        chunk["pages"][amud - chunk["from"]] = page
    with open(path, "w", encoding="utf8") as f:
        json.dump(chunk, f, ensure_ascii=False, separators=(",", ":"))
        f.write("\n")


def corrections() -> dict:
    """What was decided for a page: by eye (corrections.json), and word by word
    against the scan of the original (original.json)."""
    if not os.path.exists(CORRECTIONS):
        return {}
    with open(CORRECTIONS, encoding="utf8") as f:
        said = json.load(f)
    if os.path.exists(ORIGINAL):
        with open(ORIGINAL, encoding="utf8") as f:
            for slug, pages in json.load(f).items():
                for name, words in pages.items():
                    orders = said.setdefault(slug, {}).setdefault(name, {})
                    orders["read"] = orders.get("read", []) + words
    return said


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    parser.add_argument("tractate")
    parser.add_argument("pages", nargs="*", help="106a 92b; none: the last steps on the whole tractate (words that stand on two lines, stops, errata)")
    parser.add_argument("--write", action="store_true")
    parser.add_argument("--survey", action="store_true", help="find the lines again instead of taking those of the file")
    args = parser.parse_args()
    slug = args.tractate
    tractate = Tractate(slug)
    if not args.pages:
        pages = {amud: page for amud, page in load(slug, range(len(tractate))).items() if page}
        before = {amud: json.dumps(page) for amud, page in pages.items()}
        print("\n".join(said_once(tractate, pages)) or f"{slug}: every word stands on one line")
        orders = corrections().get(slug, {})
        print(f"{slug}: {sum(with_stops(tractate, amud, page) for amud, page in pages.items() if page["main"])} stops put back in the gemara")
        for amud, page in pages.items():
            if amud != int(amud):
                continue
            errata(tractate, amud, page, orders.get(vilna.amud_name(slug, amud), {}))
        for amud, page in pages.items():
            if args.write and json.dumps(page) != before[amud]:
                save(slug, amud, page)
    for name in args.pages:
        after = vilna.page_after(slug, name)
        amud = vilna.parse_amud(slug, name) if after is None else after
        near = load(slug, range(amud - 6, amud + 8))
        base = None if args.survey or after is not None else near.get(amud)
        orders = corrections().get(slug, {}).get(name, {}) | ({} if after is None else {"alone": "tosafot"})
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
            save(slug, amud if after is None else amud + 0.5, page)


if __name__ == "__main__":
    main()
