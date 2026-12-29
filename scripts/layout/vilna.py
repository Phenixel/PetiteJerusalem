"""La page de Vilna, ligne pour ligne, lue dans des pages composées.

    python3 scripts/layout/vilna.py beitzah --fetch          # télécharge les pages
    python3 scripts/layout/vilna.py beitzah --check          # dit ce que vaut le calage
    python3 scripts/layout/vilna.py beitzah --write          # écrit public/texts/talmud-layout

Le pilote (talmud.py) lisait un scan : il devinait les mots à leur largeur.
Ici la source est une page recomposée ligne pour ligne d'après Vilna, en
PDF, où le texte est du texte : chaque morceau de ligne a ses lettres, sa
police et sa place sur la page. On en tire, sans rien deviner :

  - les lignes de la guemara, de Rachi et de Tossafot (la police dit la zone,
    la place dit la ligne) ;
  - la boîte de chaque ligne sur la page, pour l'écrire au même endroit ;
  - le dibbour hamat'hil, composé dans une police à part.

Le texte du PDF ne va pas dans le dépôt. Il sert à retrouver, pour chaque
ligne, les mots de NOTRE texte qu'elle porte : les deux textes se suivent
(c'est le même Talmud), aux abréviations près. Un fichier de lignes ne porte
donc toujours aucun mot, seulement des places et des boîtes.
"""

from __future__ import annotations

from types import SimpleNamespace
import argparse
import html
import json
import math
import os
import re
import subprocess
import time
from collections import Counter, defaultdict
from dataclasses import dataclass, field
from difflib import SequenceMatcher

import witness
from texts import TEXTS, Token, Tractate

HERE = os.path.dirname(os.path.abspath(__file__))
CACHE = os.environ.get("PJ_LAYOUT_CACHE", os.path.expanduser("~/.cache/petite-jerusalem/layout"))
PAGES = os.path.join(CACHE, "sources", "shas-org")
AGENT = "PetiteJerusalem-layout/0.1 (https://github.com/Phenixel/PetiteJerusalem)"
EDITION = "vilna"
CHUNK = 20
# La largeur de la page (guemara et commentaires, sans les marges) dans les
# fichiers : les boîtes des lignes se comptent en dix-millièmes de celle-ci.
UNITS = 10000


def sources() -> dict:
    with open(os.path.join(HERE, "sources.json"), encoding="utf8") as f:
        return json.load(f)["shas-org"]


def page_id(slug: str, amud: int) -> int:
    """Le numéro du PDF d'un amoud (0 = 2a) chez shas.org."""
    return sources()["tractates"][slug] + amud


def pdf_path(slug: str, amud: int) -> str:
    return os.path.join(PAGES, f"{page_id(slug, amud)}.pdf")


def fetch(slug: str, count: int) -> None:
    """Télécharge les pages d'un traité, une par seconde : on ne charge pas le site."""
    os.makedirs(PAGES, exist_ok=True)
    base = sources()["pages"]
    for amud in range(count):
        target = pdf_path(slug, amud)
        if os.path.exists(target) and os.path.getsize(target) > 0:
            continue
        url = base.format(page=page_id(slug, amud))
        done = subprocess.run(["curl", "-sL", "--fail", "-m", "60", "-A", AGENT, "-o", target, url])
        if done.returncode:
            if os.path.exists(target):
                os.remove(target)
            print(f"  pas de page pour l'amoud {amud} ({url})")
        time.sleep(1)


# ---- Lire une page -------------------------------------------------------------


@dataclass
class Chunk:
    """Un morceau de ligne du PDF : ses lettres (dans l'ordre de lecture), sa
    police, sa boîte."""

    text: str
    family: str
    size: int
    left: int
    top: int
    width: int
    height: int
    reach: tuple[int, int] = (0, 0)
    """Le haut et le bas de la boîte du mot lui-même, qui peut déborder de sa ligne."""

    @property
    def right(self) -> int:
        return self.left + self.width

    @property
    def middle(self) -> float:
        return self.top + self.height / 2


def decode(raw: str) -> str:
    """Les polices du PDF rangent l'hébreu aux places de Windows-1255, vues
    selon la police comme du MacRoman ou du Latin-1 : on revient aux lettres.
    Certaines lettres sortent en caractère de contrôle (le noun en 0x13 ou en
    0x0E selon la police) : on les garde à part, la page dira lesquelles.
    Le texte est dans l'ordre de l'œil (de gauche à droite) : on le retourne."""
    out = []
    for ch in raw:
        if "א" <= ch <= "ת":
            out.append(ch)
            continue
        if ord(ch) < 32:
            # Une lettre sortie en caractère de contrôle (le noun, le plus
            # souvent) : laquelle, la page le dira (voir printed_page).
            out.append(chr(0xE000 + ord(ch)))
            continue
        letter = None
        for encoding in ("mac_roman", "latin-1", "cp1252"):
            try:
                byte = ch.encode(encoding)
            except UnicodeEncodeError:
                continue
            if 0xE0 <= byte[0] <= 0xFA:
                letter = byte.decode("cp1255")
                break
        out.append(letter or ch)
    swap = {"(": ")", ")": "(", "[": "]", "]": "["}
    return "".join(swap.get(ch, ch) for ch in reversed(out))


def read_page(pdf: str) -> list[Chunk]:
    """Les mots de la page. Leurs lettres et leur boîte viennent de
    `pdftotext -bbox` (un mot par mot, le noun compris) ; leur police, de
    `pdftohtml -xml`, qui range le texte par morceaux d'une même police."""
    xml = subprocess.run(["pdftohtml", "-xml", "-i", "-q", "-hidden", "-stdout", pdf],
                         capture_output=True, text=True, check=True).stdout
    fonts = {
        m[0]: (int(m[1]), m[2].split("+")[-1])
        for m in re.findall(r'<fontspec id="(\d+)" size="(\d+)" family="([^"]+)"', xml)
    }
    page = re.search(r'<page[^>]*height="(\d+)" width="(\d+)"', xml)
    if page:
        SHEET[:] = [int(page[2]), int(page[1])]
    bare = lambda text: re.sub(r"[\x00-\x20]", "", text)  # noqa: E731
    spans = [
        (int(m[2]), int(m[1]), int(m[3]), int(m[4])) + fonts[m[5]] + (bare(html.unescape(re.sub(r"<[^>]+>", "", m[6]))),)
        for m in re.finditer(r'<text top="(-?\d+)" left="(-?\d+)" width="(\d+)" height="(\d+)" font="(\d+)">(.*?)</text>', xml, re.S)
    ]
    boxes = subprocess.run(["pdftotext", "-bbox", pdf, "-"], capture_output=True, check=True).stdout.decode("utf8", "replace")
    size = re.search(r'<page width="([\d.]+)" height="([\d.]+)"', boxes)
    if not page or not size:
        return []
    scale = int(page[2]) / float(size[1])
    # Les morceaux par bande de hauteur, pour retrouver vite celui d'un mot.
    bands: dict[int, list[tuple]] = defaultdict(list)
    for span in spans:
        for band in range(span[1] // 20, (span[1] + span[3]) // 20 + 1):
            bands[band].append(span)
    words = []
    for m in re.finditer(r'<word xMin="([\d.]+)" yMin="([\d.]+)" xMax="([\d.]+)" yMax="([\d.]+)">(.*?)</word>', boxes, re.S):
        x0, y0, x1, y1 = (float(v) * scale for v in m.groups()[:4])
        raw = bare(html.unescape(m[5]))
        text = decode(html.unescape(m[5]))
        if not text.strip():
            continue
        cx, cy = (x0 + x1) / 2, (y0 + y1) / 2
        # Le morceau du mot : celui qui passe à sa place et qui porte ses
        # lettres. La boîte d'un mot peut tenir trois lignes de haut (voir
        # settle) : son milieu seul désignerait le morceau d'une autre ligne.
        best = None
        seen = set()
        for band in range(int(y0) // 20, int(y1) // 20 + 1):
            for span in bands.get(band, []):
                if span in seen:
                    continue
                seen.add(span)
                left, top, width, height, font_size, family, letters = span
                shared = min(x1, left + width) - max(x0, left)
                if shared >= min(1.0, x1 - x0) and top - 2 <= y1 and y0 <= top + height + 2:
                    # Un point ou une lettre d'une autre police se colle au mot.
                    mine = raw in letters or any(len(piece) > 1 and piece in letters for piece in re.split(r"[.,:;'\"()\[\]]", raw))
                    # Un mot court est dans bien des morceaux : le sien le porte
                    # à la place où il est (les lettres du morceau vont de gauche à droite).
                    off = 0.0
                    if raw in letters and letters:
                        off = min(abs(left + width * (m.start() + len(raw) / 2) / len(letters) - cx)
                                  for m in re.finditer(re.escape(raw), letters))
                    # Une boîte de mot trois fois haute comme le morceau n'est pas de sa police.
                    odd = round(abs(math.log(max(1.0, y1 - y0) / max(1, height))) / 0.4)
                    rank = (not mine, off > 0.12 * width + 8, odd, round(abs(top + height / 2 - cy) / 3), -shared)
                    if best is None or rank < best[0]:
                        best = (rank, font_size, family, top, height)
        if best is None:
            continue
        # La hauteur vient du morceau : celle du mot, dans certaines polices,
        # déborde de sa ligne et la brouille avec ses voisines.
        words.append(Chunk(text, best[2], best[1], round(x0), best[3], round(x1 - x0), best[4],
                           (int(y0), int(y1) + 1)))
    CHUNKS[:] = words
    return words


LINES: list = []
"""Les lignes gardées de la dernière page, et ce qu'en dit l'encre."""
CHUNKS: list = []
"""Les mots de la dernière page lue."""
SHEET = [0, 0]
"""La largeur et la hauteur de la dernière page lue, dans l'unité de ses boîtes."""


INK: list = ["", None]


def page_ink(pdf: str):
    """L'encre de la page, rendue à l'échelle de ses boîtes (la dernière est gardée)."""
    import io

    import numpy
    from PIL import Image
    if INK[0] != pdf:
        width, height = SHEET
        raw = subprocess.run(["pdftoppm", "-gray", "-scale-to-x", str(width), "-scale-to-y", str(height),
                              "-singlefile", "-png", pdf], capture_output=True, check=True).stdout
        INK[:] = [pdf, numpy.array(Image.open(io.BytesIO(raw)).convert("L")) < 150]
    return INK[1]


def initial_words(pdf: str, main_size: int, ours: list[Token], kept: list) -> list[list[int]]:
    """Le mot d'ouverture, en très grand au-dessus de la guemara.

    Au début d'un traité ou d'un chapitre, le livre écrit le premier mot en
    grandes lettres dans le blanc que les commentaires laissent en haut de la
    colonne, et la première ligne commence au mot d'après. On le reconnaît à
    son corps (bien plus grand que la guemara), à sa place (dans la colonne)
    et à ce qu'il est : le mot de notre texte qui ouvre une ligne. Il quitte
    cette ligne et reçoit sa boîte, mesurée sur l'encre : [gauche, haut,
    droite, bas, passage, mot, nombre], dans l'unité de la page."""
    if not kept:
        return []
    lo, hi = min(l.left for l, _ in kept), max(l.right for l, _ in kept)
    big = [c for c in CHUNKS if c.size >= 1.5 * main_size and norm(c.text)
           and lo - 4 <= c.left and c.right <= hi + 4]
    rows: list[list[Chunk]] = []
    for c in sorted(big, key=lambda c: c.middle):
        if rows and abs(rows[-1][0].middle - c.middle) < 0.5 * c.size:
            rows[-1].append(c)
        else:
            rows.append([c])
    index = {(t.passage, t.word): k for k, t in enumerate(ours)}
    words = [norm(t.text) for t in ours]
    out = []
    for row in rows:
        row.sort(key=lambda c: -c.right)
        # Un mot composé en deux morceaux qui se touchent n'en fait qu'un.
        mine = []
        for a, c in zip([None] + row, row):
            if a is not None and a.left - c.right < 2 and mine:
                mine[-1] += norm(c.text)
            else:
                mine.append(norm(c.text))
        # Le mot de notre texte qui ouvre une ligne et qui est celui-là.
        for k, (line, runs) in enumerate(kept):
            unit, passage, word, count = runs[0]
            at = index.get((passage, word))
            # Notre texte annonce la michna (« מתני׳ ») avant le mot ; le livre
            # ne l'écrit pas là : l'annonce quitte la page avec lui.
            skip = 1 if at is not None and words[at] == norm("מתני") and count > 1 else 0
            if at is None or words[at + skip: at + skip + len(mine)] != mine or count < skip + len(mine):
                continue
            word, count = word + skip, count - skip
            # Sa boîte : l'encre du mot, dans la largeur que le texte lui donne.
            left, right = min(c.left for c in row), max(c.right for c in row)
            top = int(min(min(c.top, c.reach[0]) for c in row))
            bottom = int(max(max(c.top + c.height, c.reach[1]) for c in row))
            ink = page_ink(pdf)[max(0, top): bottom, left + 1: right - 1].any(axis=1)
            spans, start = [], None
            for y, on in enumerate(list(ink) + [False]):
                if on and start is None:
                    start = y
                elif not on and start is not None:
                    spans.append((start, y))
                    start = None
            if not spans:
                break
            # La plus haute bande d'encre est le mot ; un filet de cadre est mince.
            a, b = max(spans, key=lambda span: span[1] - span[0])
            if b - a < 0.6 * main_size:
                break
            rest = (unit, passage, word + len(mine), count - len(mine))
            kept[k] = (line, ([rest] if rest[3] else []) + list(runs[1:]))
            out.append([left, top + a, right, top + b, passage, word, len(mine)])
            break
    return out


def big_words(main_size: int, ours: list[Token], kept: list) -> list[list[int]]:
    """Les mots de la guemara que le livre écrit plus grand dans leur ligne
    (le premier mot d'un chapitre commencé en milieu de page, « גמ' ») :
    [passage, mot, nombre]. Devant le premier mot d'un chapitre, notre texte
    annonce la michna (« מתני׳ ») ; le livre ne l'écrit pas là : l'annonce
    quitte la ligne."""
    text = {(t.passage, t.word): norm(t.text) for t in ours}
    out = []
    for c in CHUNKS:
        if not 1.15 * main_size <= c.size < 1.5 * main_size or len(norm(c.text)) < 2:
            continue
        near = [k for k, (line, _) in enumerate(kept)
                if line.left - 2 <= c.left and c.left <= line.right + 1.5 * main_size
                and abs((line.top + line.bottom) / 2 - c.middle) <= 0.8 * (line.bottom - line.top)]
        # La ligne la plus proche qui porte ce mot.
        for k in sorted(near, key=lambda k: abs((kept[k][0].top + kept[k][0].bottom) / 2 - c.middle)):
            line, runs = kept[k]
            spot = next(((p, w + d) for _, p, w, n in runs for d in range(n)
                         if text.get((p, w + d)) == norm(c.text)), None)
            if spot is None:
                continue
            # Le mot ouvre la ligne, juste à sa droite : sa boîte va jusqu'à lui.
            line.right = max(line.right, c.right)
            if [spot[0], spot[1], 1] not in out:
                out.append([spot[0], spot[1], 1])
                unit, passage, word, count = runs[0]
                if (passage, word + 1) == spot and text.get((passage, word)) == norm("מתני") and count > 1:
                    kept[k] = (line, [(unit, passage, word + 1, count - 1)] + list(runs[1:]))
            break
    return out


ORPHANS: list = []
"""Les rangées « הדרן עלך … » de la dernière page que ses propres mots ne portent pas."""


def formula_text(words: list[str], tokens: list[Token]) -> str | None:
    """Les mots de notre texte (d'une page voisine) qui sont cette formule."""
    said = [norm(t.text) for t in tokens]
    for k in range(len(said)):
        if said[k: k + len(words)] == words:
            return " ".join(re.sub("[^א-ת'\"׳״]", "", t.text) for t in tokens[k: k + len(words)])
    return None


def closing_lines(main_size: int, ours: list[Token], kept: list) -> list[list[int]]:
    """« הדרן עלך … » : la ligne qui clôt un chapitre, en grand au milieu de
    la colonne. Notre guemara la porte ; le livre l'écrit à part. Ses mots
    quittent la ligne où le voisinage les avait mis et reçoivent leur boîte :
    [gauche, haut, droite, bas, passage, mot, nombre]."""
    if not kept:
        return []
    lo, hi = min(l.left for l, _ in kept), max(l.right for l, _ in kept)
    rows: list[list[Chunk]] = []
    for c in sorted((c for c in CHUNKS if c.size >= 1.1 * main_size and lo - 4 <= c.left and c.right <= hi + 4),
                    key=lambda c: (c.size, c.middle)):
        if rows and rows[-1][0].size == c.size and abs(rows[-1][0].middle - c.middle) < 0.3 * c.size:
            rows[-1].append(c)
        else:
            rows.append([c])
    said = [norm(t.text) for t in ours]
    out = []
    ORPHANS.clear()
    done: set = set()
    # La plus grande d'abord : un commentaire de la marge répète parfois la
    # formule en plus petit, et notre guemara ne la porte qu'une fois.
    for row in sorted(rows, key=lambda row: -row[0].size):
        row.sort(key=lambda c: -c.right)
        words = [norm(c.text) for c in row if norm(c.text)]
        if len(words) < 3 or words[0] != norm("הדרן"):
            continue
        at = next((k for k in range(len(said)) if said[k: k + len(words)] == words
                   and len({t.passage for t in ours[k: k + len(words)]}) == 1), None)
        if at is None:
            # Notre guemara range la formule à la page d'à côté : voir formulas_from.
            ORPHANS.append((min(c.left for c in row), int(min(c.top for c in row)), max(c.right for c in row),
                            int(max(c.top + c.height for c in row)), words))
            continue
        if at in done:
            continue
        done.add(at)
        gone = {(t.passage, t.word) for t in ours[at: at + len(words)]}
        for k, (line, runs) in enumerate(kept):
            rest = []
            for unit, passage, word, count in runs:
                start = None
                for w in range(word, word + count + 1):
                    inside = w < word + count and (passage, w) not in gone
                    if inside and start is None:
                        start = w
                    elif not inside and start is not None:
                        rest.append((unit, passage, start, w - start))
                        start = None
            kept[k] = (line, rest)
        out.append([min(c.left for c in row), int(min(c.top for c in row)), max(c.right for c in row),
                    int(max(c.top + c.height for c in row)), ours[at].passage, ours[at].word, len(words)])
    return out


def side_closings(side_size: int, formulas: dict[str, list[list[Token]]], kept: dict, used: list,
                  ours: list[Token] | None = None) -> list[list]:
    """« הדרן עלך … » sous Rachi et sous Tossafot : les rangées de la formule
    que la guemara n'a pas prises, chacune au commentaire dont la colonne est
    juste au-dessus et qui la porte. [zone, gauche, haut, droite, bas, amoud,
    passage, mot, nombre]."""
    rows: list[list[Chunk]] = []
    for c in sorted((c for c in CHUNKS if c.size >= 1.05 * side_size and norm(c.text)), key=lambda c: (c.size, c.middle)):
        if rows and rows[-1][0].size == c.size and abs(rows[-1][0].middle - c.middle) < 0.3 * c.size \
                and rows[-1][-1].left - c.right < 2 * c.size:
            rows[-1].append(c)
        else:
            rows.append([c])
    out = []
    for row in rows:
        row.sort(key=lambda c: -c.right)
        words = [norm(c.text) for c in row]
        if len(words) < 3 or words[0] != norm("הדרן") or words[1] != norm("עלך"):
            continue
        left, right = min(c.left for c in row), max(c.right for c in row)
        top, bottom = int(min(c.top for c in row)), int(max(c.top + c.height for c in row))
        if any(abs(top - t) < 4 and min(right, r) - max(left, l) > 0 for l, t, r, *_ in used):
            continue
        # Le commentaire dont une ligne finit juste au-dessus, dans cette colonne.
        best = None
        for z, zone in ((1, "rashi"), (2, "tosafot")):
            for line, _ in kept[zone]:
                gap = top - line.bottom
                if -2 <= gap < 4 * side_size and min(right, line.right) - max(left, line.left) > 0:
                    if best is None or gap < best[0]:
                        best = (gap, z, zone)
        if best is None:
            continue
        _, z, zone = best
        mine = next((f for f in formulas[zone] if [norm(t.text) for t in f][:len(words)] == words[:len(f)]), None)
        if mine is not None:
            formulas[zone].remove(mine)
            out.append([z, left, top, right, bottom, mine[0].unit, mine[0].passage, mine[0].word,
                        min(len(mine), len(words))])
            continue
        # Notre commentaire ne porte pas la formule : ce sont les mots de
        # celle de la guemara, sur la même page (zone 3 : écrite sous un
        # commentaire, avec les mots de la guemara).
        said = [norm(t.text) for t in ours or []]
        at = next((k for k in range(len(said)) if said[k: k + len(words)] == words
                   and len({t.passage for t in ours[k: k + len(words)]}) == 1), None)
        if at is not None:
            out.append([3, left, top, right, bottom, ours[at].unit, ours[at].passage, ours[at].word, len(words)])
        else:
            ORPHANS.append((left, top, right, bottom, words))
    return out


def foot_block(left: float, right: float, bottom: float, side_size: int, taken: set[int]) -> list[list]:
    """Les « תוספות » du pied de page (Kodachim) : un bloc que le livre
    imprime sous le corps de la page, entre ses bords, dans un corps plus
    petit, et qu'il annonce par ce mot. Nos textes ne l'ont pas : il s'écrit
    depuis le livre. Sans l'annonce, ce n'est pas lui (des notes).
    [zone, gauche, haut, droite, bas, texte, mots de dibbour]."""
    under = [c for c in CHUNKS if id(c) not in taken and c.top >= bottom - 2 and norm(c.text)
             and left - 2 <= c.left and c.right <= right + 2 and 0.55 * side_size <= c.size <= 1.05 * side_size]
    rows: list[list[Chunk]] = []
    for c in sorted(under, key=lambda c: c.middle):
        if rows and abs(rows[-1][-1].middle - c.middle) < 0.3 * c.size:
            rows[-1].append(c)
        else:
            rows.append([c])
    out, limit, body = [], bottom, 0
    for row in rows:
        row.sort(key=lambda c: -c.right)
        top, low = min(c.top for c in row), max(c.top + c.height for c in row)
        if top - limit > 1.5 * side_size:
            break
        if not out and norm(row[0].text) != norm("תוספות"):
            return []
        # Le bloc garde son corps : ce qui suit en plus petit est une note.
        size = Counter(c.size for c in row).most_common(1)[0][0]
        if out and size < 0.95 * body:
            break
        body = max(body, size)
        words = [c.text.strip() for c in row]
        out.append([2, min(c.left for c in row), top, max(c.right for c in row), low, " ".join(words),
                    1 if not out else 0])
        limit = low
    return out if len(out) >= 2 else []


NUNS: dict[str, tuple[int, int]] = {}
"""Par zone, les nounim du livre et les nôtres sur la dernière page lue."""
BOOK_WORD = re.compile("[א-ת'\"׳״.,:;()\\[\\]-]+")


WORDBOOKS: dict[str, set] = {}


def wordbook_of(tractate: Tractate) -> set:
    """Tous les mots de nos textes du traité (guemara et commentaires), lettres seules."""
    if tractate.slug not in WORDBOOKS:
        WORDBOOKS[tractate.slug] = {re.sub("[^א-ת]", "", t.text) for zone in ("main", "rashi", "tosafot")
                                    for a in range(len(tractate)) for t in tractate.tokens(zone, a)}
    return WORDBOOKS[tractate.slug]


def nun_safe(zone: str, kept: dict, tractate: Tractate, ours_main: list[Token], amud: int) -> bool:
    """La police de cette zone rend-elle ses nounim sur cette page : le livre
    en écrit autant que notre texte sur les mêmes lignes (à 3 % près)."""
    if zone == "main":
        text_of = {(t.unit, t.passage, t.word): t.text for t in ours_main}
    else:
        text_of = {(t.unit, t.passage, t.word): t.text
                   for a in range(max(0, amud - 6), min(len(tractate), amud + 2)) for t in tractate.tokens(zone, a)}
    printed = "".join(w for l, _ in kept[zone] for w in l.words)
    ours = "".join(text_of.get((a, p, w + d), "") for _, runs in kept[zone] for a, p, w, n in runs for d in range(n))
    count = lambda text: sum(1 for ch in text if ch in "נן")  # noqa: E731
    NUNS[zone] = (count(printed), count(ours))
    return count(ours) >= 20 and count(printed) >= 0.97 * count(ours)


def book_edits(pairs: list, text_of: dict, taken: set, lossy: bool = False, known: set | None = None,
               second: list[str] | None = None) -> list[tuple[int, int, int, int, str]]:
    """Là où le livre n'écrit pas ce que dit notre texte, la page écrit le
    livre : une abréviation (« א"ר » pour « אמר רבי »), une autre leçon
    (« עובד כוכבים » pour « נכרי »), un mot que notre texte n'a pas, un mot
    qu'il a en trop. Notre texte reste la référence de chaque ligne (le
    passage, le commentaire qu'on ouvre) et ne tranche que là où la lecture
    du livre est douteuse : un mot aux signes étrangers, ou notre mot à une
    lettre près (dans certaines polices une lettre ne sort pas du PDF).
    `pairs` : les lignes gardées d'une zone et leurs mots ; `taken` : les
    mots déjà remplacés (abréviations des lignes trop chargées). `lossy` :
    la police de la zone ne rend pas tous ses nounim ; on ne suit alors le
    livre que là où le noun n'est pas en jeu (aucun de nos mots remplacés
    n'en a, et chaque mot du livre est une abréviation ou un mot que nos
    textes connaissent, `known`). `second` : les mots d'un second témoin du
    livre (witness.py), pour la guemara ; ce qu'il confirme mot pour mot, et
    à la suite, est sûr quelle que soit la police, et s'écrit comme il l'écrit.
    [amoud, passage, mot, nombre, texte du livre]."""
    found: list[dict] = []
    forms: dict[str, list[str]] = defaultdict(list)
    for w in second or []:
        clean = "".join(BOOK_WORD.findall(w))
        if norm(clean) and clean not in forms[norm(clean)]:
            forms[norm(clean)].append(clean)
    chain = " " + " ".join(re.sub("[^א-ת|]", "", w) for w in second or []) + " "
    for k, (line, runs) in enumerate(pairs):
        ours = [(a, p, w + d) for a, p, w, n in runs for d in range(n)]
        if not ours or any(key in taken for key in ours):
            continue
        # Les mots du livre, sans les appels de note (« א) », « (ב) ») : mais
        # dans une parenthèse ouverte, « ז) » est la fin d'un renvoi.
        mine = [norm(text_of.get(key, "")) for key in ours]
        whole = set(mine)
        theirs, depth = [], 0
        for w in line.words:
            # (Une lettre seule, sans apostrophe, est aussi un appel de note,
            # sauf si elle achève un de nos mots que le PDF a coupé.)
            lone = len(re.sub("[^א-ת]", "", w)) == 1 and not any(mark in w for mark in "\"'״׳")
            if lone and theirs and norm(theirs[-1]) not in whole and norm(theirs[-1]) + norm(w) in whole:
                theirs[-1] = theirs[-1].strip() + " " + w.strip()
            elif norm(w) and not (depth == 0 and (MARK.fullmatch(w.strip()) or lone)):
                theirs.append(w)
            depth = max(0, depth + w.count("(") - w.count(")"))
        if not theirs:
            continue
        # Un mot que le PDF a coupé en deux (une lettre qui ne sort pas laisse
        # un blanc : « לפ י ») se recolle quand le tout est un de nos mots.
        have, j = set(mine), 0
        while j < len(theirs) - 1:
            a, b = norm(theirs[j]), norm(theirs[j + 1])
            if a not in have and a + b in have:
                theirs[j: j + 2] = [theirs[j].strip() + " " + theirs[j + 1].strip()]
            else:
                j += 1
        said = [norm(w) for w in theirs]
        if mine == said:
            continue
        spans: list[list[int]] = []
        for tag, i1, i2, j1, j2 in SequenceMatcher(None, mine, said, autojunk=False).get_opcodes():
            if tag == "equal":
                continue
            if spans and spans[-1][1] == i1 and spans[-1][3] == j1:
                spans[-1][1], spans[-1][3] = i2, j2
            else:
                spans.append([i1, i2, j1, j2])
        for i1, i2, j1, j2 in spans:
            # Les mêmes lettres, coupées autrement : ce n'est pas un écart.
            if "".join(mine[i1:i2]) == "".join(said[j1:j2]):
                continue
            # Un mot de trop d'un côté seulement s'accroche à son voisin.
            if i1 == i2 or j1 == j2:
                if i1 > 0 and j1 > 0:
                    i1, j1 = i1 - 1, j1 - 1
                elif i2 < len(mine) and j2 < len(said):
                    i2, j2 = i2 + 1, j2 + 1
                else:
                    continue
            keys = ours[i1:i2]
            if len({key[:2] for key in keys}) != 1 or [key[2] for key in keys] != list(range(keys[0][2], keys[0][2] + len(keys))):
                continue
            words = ["".join(BOOK_WORD.findall(w)) for w in theirs[j1:j2]]
            # Le second témoin : chaque mot lu y a une seule écriture (ou
            # celle du PDF même), et ces mots s'y suivent. La lecture est
            # alors sûre, noun compris, et l'on écrit comme lui.
            sure = []
            for w in theirs[j1:j2]:
                mine_w = re.sub("[^א-ת]", "", w)
                options = forms.get(norm(w), [])
                same = [o for o in options if re.sub("[^א-ת]", "", o) == mine_w]
                spellings = {re.sub("[^א-ת]", "", o) for o in options}
                sure.append(same[0] if same else options[0] if len(spellings) == 1 else None)
            # (Avec le mot d'avant et celui d'après, que notre texte et le
            # livre ont en commun : un mot court se retrouve partout, seul.)
            before = [re.sub("[^א-ת]", "", text_of.get(ours[i1 - 1], ""))] if i1 > 0 else []
            after = [re.sub("[^א-ת]", "", text_of.get(ours[i2], ""))] if i2 < len(ours) else []
            confirmed = bool(sure) and all(sure) and bool(before or after) \
                and " " + " ".join(before + [re.sub("[^א-ת]", "", w) for w in sure] + after) + " " in chain
            if confirmed:
                words = sure
            if not confirmed and (any(not norm(w) or len(norm(w)) > 12 for w in words)
                                  or any("".join(BOOK_WORD.findall(w)) != w.strip() for w in theirs[j1:j2])):
                continue
            # Un mot troué (une lettre que le PDF ne rend pas laisse un blanc)
            # ou écrit deux fois l'un sur l'autre (un gras de fortune).
            if not confirmed and any(re.search(r"\s", w.strip()) or re.fullmatch(r"(.{2,})\1", norm(w))
                                     for w in theirs[j1:j2]):
                continue
            if not confirmed and lossy and any(ch in text_of.get(key, "") for key in keys for ch in "נן") \
                    and not abbreviates(words, mine[i1:i2]):
                continue
            # Un mot long que nos textes du traité n'ont nulle part : deux mots
            # que le PDF a collés (« למהרהלילה »), plus souvent qu'une leçon.
            # Dans une police qui perd ses nounim, tout mot inconnu est douteux.
            if not confirmed and any(not any(mark in w for mark in "\"'״׳") and re.sub("[^א-ת]", "", w) not in (known or ())
                                     and (lossy or len(re.sub("[^א-ת]", "", w)) >= 7) for w in words):
                continue
            # Un renvoi entre parenthèses que le livre compose à part, en
            # petit : la ligne lue ne le porte pas, il n'est pas absent.
            here = " ".join(text_of.get(key, "") for key in keys)
            if ("(" in here or ")" in here) and not any("(" in w or ")" in w for w in words):
                continue
            # Une parenthèse ou un crochet que la ligne lue ne referme pas :
            # la suite du renvoi lui échappe, on n'y touche pas.
            there = " ".join(words)
            if there.count("(") - there.count(")") != here.count("(") - here.count(")") \
                    or there.count("[") != there.count("]"):
                continue
            # À une lettre près de notre mot (en plus ou en moins : une lettre
            # que le PDF ne rend pas, un appel de note collé), sans signe
            # d'abréviation : la lecture est douteuse, notre texte tranche.
            if not confirmed and i2 - i1 == 1 and j2 - j1 == 1 and not any(mark in words[0] for mark in "\"'״׳"):
                a, b = mine[i1], said[j1]
                long, small = (a, b) if len(a) > len(b) else (b, a)
                if len(long) == len(small) + 1 and any(long[:k] + long[k + 1:] == small for k in range(len(long))):
                    continue
            # Un appel de note d'une ou deux lettres collé au mot, devant ou
            # derrière (« מתרץיג », « ידלימשך »).
            if not confirmed and i2 - i1 == 1 and j2 - j1 == 1 and 0 < len(said[j1]) - len(mine[i1]) <= 2 and len(mine[i1]) >= 2 \
                    and (said[j1].startswith(mine[i1]) or said[j1].endswith(mine[i1])):
                continue
            # Un appel de note collé au mot (« ז'פרט ») n'est pas du texte.
            if not confirmed and i2 - i1 == 1 and j2 - j1 == 1 and re.match("[א-ת]['׳][א-ת]{2}", words[0]) and said[j1][1:] == mine[i1]:
                continue
            # Ce que l'écart ôte de nos mots, et ce qu'il ajoute.
            gone = [w for w in mine[i1:i2] if len(w) >= 2 and w not in said[j1:j2]]
            come = [w for w in said[j1:j2] if len(w) >= 2 and w not in mine[i1:i2]]
            found.append({"at": k, "edit": (*keys[0], len(keys), " ".join(words)),
                          "gone": gone if i2 - i1 > j2 - j1 and not abbreviates(words, mine[i1:i2]) else [],
                          "come": come if j2 - j1 > i2 - i1 else []})
    # Un mot qui passe d'une ligne à sa voisine (le livre coupe ailleurs que
    # notre texte) doit partir d'un côté et arriver de l'autre : un écart qui
    # ôterait un mot sans qu'une ligne voisine le reçoive le perdrait, un
    # écart qui l'ajouterait alors que la voisine le garde le dirait deux
    # fois. Ces écarts-là ne se font pas ; la coupure reste alors la nôtre.
    def near(a: int, b: int) -> bool:
        la, lb = pairs[a][0], pairs[b][0]
        return a != b and abs(la.top - lb.top) < 2.5 * (la.bottom - la.top) \
            and min(la.right, lb.right) - max(la.left, lb.left) > 0

    tokens = {k: [norm(text_of.get((a, p, w + d), "")) for a, p, w, n in runs for d in range(n)]
              for k, (_, runs) in enumerate(pairs)}
    for _ in range(3):
        alive = list(found)
        for e in alive:
            others = [o for o in found if o is not e and near(e["at"], o["at"])]
            if any(w not in [x for o in others for x in o["come"]] for w in e["gone"]):
                found.remove(e)
                continue
            around = [k for k in tokens if near(e["at"], k)]
            kept_there = [w for k in around for w in tokens[k]
                          if not any(o["at"] == k and w in o["gone"] for o in found)]
            if any(w in kept_there for w in e["come"]):
                found.remove(e)
        if len(alive) == len(found):
            break
    return [e["edit"] for e in found]


def abbreviates(words: list[str], ours: list[str]) -> bool:
    """Les mots du livre abrègent-ils les nôtres, un pour un ou en sigle
    (« א"ר » pour « אמר רבי », « וחכ"א » pour « וחכמים אומרים ») : leurs
    lettres sont, dans l'ordre, un début de chacun de nos mots."""
    if not words or not all(any(mark in w for mark in "\"'״׳") for w in words):
        return False
    letters = "".join(norm(w) for w in words)

    def fits(i: int, k: int) -> bool:
        if k == len(ours):
            return i == len(letters)
        return any(ours[k].startswith(letters[i:j]) and fits(j, k + 1) for j in range(i + 1, len(letters) + 1))

    return len(ours) <= 6 and fits(0, 0)


def ink_faults(pdf: str, lines: list) -> list[str]:
    """Le second témoin : l'encre de la page.

    Les boîtes des lignes viennent de la couche de texte du PDF, qui peut se
    tromper sans le dire (une police qui annonce de fausses largeurs). L'image
    de la même page ne se trompe pas : on la rend, et pour chaque ligne on
    regarde si l'encre s'arrête bien à ses deux bords. Une ligne en faute a de
    l'encre juste au-delà d'un bord (il lui manque un mot) ou du blanc juste
    en deçà (sa boîte est trop longue)."""
    import numpy
    if not SHEET[0] or not lines:
        return []
    ink = page_ink(pdf)
    out = []
    usual: dict[str, float] = {}
    for zone in {line.zone for line in lines}:
        talls = sorted(line.bottom - line.top for line in lines if line.zone == zone)
        usual[zone] = talls[len(talls) // 2]
    # Les appels de note, composés petit entre les mots, ne sont pas des mots.
    small = 0.8 * min(usual.values())
    # On les efface là où l'on cherche de l'encre en trop, sur toute la
    # hauteur de leur boîte (elle ne dit pas bien leur ligne) ; on les laisse
    # là où l'on cherche un blanc.
    whole = ink
    ink = ink.copy()
    # Et l'encre qui n'est d'aucun mot est un dessin (les carrés de Kilaïm
    # dans les Tossafot de Chabbat), pas un mot qui manque à la ligne.
    worded = numpy.zeros(ink.shape, dtype=bool)
    for c in CHUNKS:
        box = (slice(max(0, min(c.top, c.reach[0]) - 2), max(c.top + c.height, c.reach[1]) + 2),
               slice(max(0, c.left - 1), c.right + 2))
        if MARK.fullmatch(c.text.strip()) or (c.height < small and len(norm(c.text)) <= 1):
            ink[box] = False
        else:
            worded[box] = True
    ink &= worded
    for line in lines:
        tall = usual[line.zone]
        middle = (line.top + line.bottom) / 2
        top, bottom = int(middle - 0.2 * tall), int(middle + 0.3 * tall)
        band = ink[max(0, top): max(top + 1, bottom)].any(axis=0)
        full = whole[max(0, top): max(top + 1, bottom)].any(axis=0)
        left, right = int(line.left), int(line.right)
        near, far = max(2, round(0.45 * tall)), max(3, round(0.45 * tall))
        fault = ""
        if band[max(0, left - far): max(0, left - 2)].any():
            fault = "encre à gauche"
        elif band[right + 3: right + far + 1].any():
            fault = "encre à droite"
        elif not full[left: left + near + 2].any():
            fault = "blanc à gauche"
        elif not full[max(0, right - near - 1): right + 1].any():
            fault = "blanc à droite"
        out.append(fault)
    # Une ligne de guemara qui manque : entre deux lignes de la même colonne,
    # un interligne de trop, et de l'encre au milieu.
    main = sorted((k for k, line in enumerate(lines) if line.zone == "main"), key=lambda k: lines[k].top)
    tall = usual.get("main", 0)
    for a, b in zip(main, main[1:]):
        upper, lower = lines[a], lines[b]
        left, right = int(max(upper.left, lower.left)), int(min(upper.right, lower.right))
        gap = (lower.top + lower.bottom) / 2 - (upper.top + upper.bottom) / 2
        if right - left > 4 * tall and gap > 1.7 * tall:
            middle = (upper.bottom + lower.top) / 2
            band = whole[int(middle - 0.2 * tall): int(middle + 0.2 * tall) + 1, left:right]
            if band.any(axis=0).mean() > 0.3 and not out[b]:
                out[b] = "ligne manquante au-dessus"
    return out


@dataclass
class PrintedLine:
    """Une ligne de la page : ses mots, sa boîte, et lesquels sont en dibbour."""

    words: list[str]
    lead: list[bool]
    """Par mot : il est du dibbour hamat'hil (police à part)."""
    owner: str
    """Le commentaire dont la ligne ouvre un dibbour, s'il y en a un : la
    police du dibbour le dit (« rashi », « tosafot », ou rien)."""
    left: int
    right: int
    top: float
    bottom: float
    zone: str = ""
    font: tuple = ()
    spans: list = field(default_factory=list)
    """Par mot : son bord gauche et son bord droit."""
    flags: list = field(default_factory=list)
    """Par mot, après le calage : il a son répondant dans notre texte."""


def words_of(chunks: list[Chunk], lead_fonts: dict) -> tuple[list[str], list[bool], list[tuple[int, int]]]:
    """Les mots d'une ligne, de droite à gauche, et la place de chacun. Deux
    mots qui se touchent n'en font qu'un (un point composé à part, une lettre
    d'une autre police)."""
    words: list[str] = []
    lead: list[bool] = []
    spans: list[tuple[int, int]] = []
    previous: Chunk | None = None
    for chunk in sorted(chunks, key=lambda c: -c.right):
        is_lead = (chunk.family, chunk.size) in lead_fonts
        if previous is not None and previous.left - chunk.right < 1.5 and words:
            words[-1] += chunk.text
            spans[-1] = (min(spans[-1][0], chunk.left), max(spans[-1][1], chunk.right))
        else:
            words.append(chunk.text)
            lead.append(is_lead)
            spans.append((chunk.left, chunk.right))
        previous = chunk
    return words, lead, spans


def rows_of(chunks: list[Chunk], tolerance: float, bodies: set | None = None) -> list[list[Chunk]]:
    """Les mots rangés par ligne de la page. Les mots du corps (la taille la
    plus fréquente) font les rangées ; un dibbour ou un renvoi, d'un autre
    corps, rejoint la rangée dont le milieu est le plus proche du sien."""
    if not chunks:
        return []
    # Le corps : la taille la plus fréquente, ou celles qu'on nous donne
    # (Rachi et Tossafot n'ont pas toujours le même).
    if not bodies or not any(c.size in bodies for c in chunks):
        bodies = {Counter(c.size for c in chunks).most_common(1)[0][0]}
    rows: list[list[Chunk]] = []
    for chunk in sorted((c for c in chunks if c.size in bodies), key=lambda c: c.middle):
        if rows and abs(rows[-1][0].middle - chunk.middle) <= tolerance:
            rows[-1].append(chunk)
        else:
            rows.append([chunk])
    spans = [(min(c.top for c in row), max(c.top + c.height for c in row)) for row in rows]
    alone: list[Chunk] = []
    for chunk in chunks:
        if chunk.size in bodies:
            continue
        # La rangée dont le milieu est le plus proche du sien, si elle l'est assez.
        gaps = [abs((a + b) / 2 - chunk.middle) for a, b in spans]
        k = min(range(len(spans)), key=lambda i: gaps[i]) if spans else -1
        if k >= 0 and gaps[k] <= 0.55 * (spans[k][1] - spans[k][0]):
            rows[k].append(chunk)
        else:
            alone.append(chunk)
    # Une ligne tout entière d'un autre corps (un titre de commentaire qui
    # tient la ligne) n'a aucun mot du corps : ses mots font rangée entre eux.
    extra: list[list[Chunk]] = []
    for chunk in sorted(alone, key=lambda c: c.middle):
        if extra and abs(extra[-1][0].middle - chunk.middle) <= max(tolerance, 0.3 * chunk.height):
            extra[-1].append(chunk)
        else:
            extra.append([chunk])
    rows += extra
    return rows


@dataclass
class Printed:
    main: list[PrintedLine]
    right: list[PrintedLine]
    left: list[PrintedLine]
    wide: list[PrintedLine]
    sizes: dict[str, int]


def adopt(base: list[Chunk], others: list[Chunk], reach: float, limit: int, known: set | None = None) -> list[Chunk]:
    """Les mots d'une autre police qui sont dans nos lignes : un renvoi en
    petit corps, un mot entre crochets. Ils sont sur la rangée d'un de nos
    mots et le touchent presque. Une note de marge peut toucher la colonne
    d'aussi près : elle se reconnaît à ce qu'elle continue (plus de `limit`
    mots à la suite) ou à ce que ses mots ne sont pas des nôtres."""
    if not base:
        return []
    heights = sorted(c.height for c in base)
    height = heights[len(heights) // 2]
    rows: dict[int, list[Chunk]] = defaultdict(list)
    for c in base:
        rows[round(c.middle / height)].append(c)
    chain: dict[int, int] = {}
    chains: dict[int, list[Chunk]] = defaultdict(list)
    waiting = [c for c in others if c.height <= 1.6 * height and not MARK.fullmatch(c.text.strip())]
    changed = True
    while changed:
        changed = False
        for c in waiting[:]:
            band = round(c.middle / height)
            near = [b for k in (band - 1, band, band + 1) for b in rows.get(k, ())
                    if abs(b.middle - c.middle) <= 0.4 * height
                    and -1 <= max(b.left - c.right, c.left - b.right) < reach]
            if near:
                # La suite d'un mot déjà pris, ou une suite nouvelle.
                first = next((chain[id(b)] for b in near if id(b) in chain), id(c))
                chain[id(c)] = first
                chains[first].append(c)
                rows[band].append(c)
                waiting.remove(c)
                changed = True
    got: list[Chunk] = []
    for members in chains.values():
        words = [norm(c.text) for c in members if len(norm(c.text)) > 1]
        if len(members) > limit:
            continue
        if known is not None and sum(1 for w in words if w in known) < 0.5 * len(words):
            continue
        got += members
    return got


def missing_rows(main: list[Chunk], others: list[Chunk], size: int, known: set) -> list[Chunk]:
    """Les lignes de la guemara composées dans une police à part.

    Le PDF découpe une même écriture en plusieurs polices ; une ligne seule
    dans la sienne n'a pas assez de mots pour qu'on reconnaisse son rôle. Elle
    se reconnaît à sa place : au corps de la guemara, dans sa colonne, là où
    il manque une ligne entre deux autres (ou juste avant la première, juste
    après la dernière), et faite de nos mots."""
    if not main:
        return []
    rows: list[list[Chunk]] = []
    for chunk in sorted(main, key=lambda c: c.middle):
        if rows and abs(rows[-1][0].middle - chunk.middle) <= size * 0.3:
            rows[-1].append(chunk)
        else:
            rows.append([chunk])
    middles = [sum(c.middle for c in row) / len(row) for row in rows]
    steps = sorted(b - a for a, b in zip(middles, middles[1:]))
    if not steps:
        return []
    pitch = steps[len(steps) // 2]
    spans = [(min(c.left for c in row), max(c.right for c in row)) for row in rows]
    waiting: dict[int, list[Chunk]] = defaultdict(list)
    for c in others:
        if c.size == size:
            waiting[round(c.middle / (0.4 * pitch))].append(c)
    got: list[Chunk] = []
    for band, chunks in waiting.items():
        middle = sum(c.middle for c in chunks) / len(chunks)
        if min(abs(middle - m) for m in middles) < 0.6 * pitch:
            continue
        above = max((k for k, m in enumerate(middles) if m < middle), default=None)
        below = min((k for k, m in enumerate(middles) if m > middle), default=None)
        near = [k for k in (above, below) if k is not None and abs(middles[k] - middle) < 1.4 * pitch]
        if not near:
            continue
        lo, hi = min(spans[k][0] for k in near), max(spans[k][1] for k in near)
        inside = [c for c in chunks if lo - 3 <= c.left and c.right <= hi + 3]
        words = [norm(c.text) for c in inside if len(norm(c.text)) > 1]
        if len(words) >= 3 and sum(1 for w in words if w in known) >= 0.7 * len(words):
            got += inside
    return got


MARK = re.compile(r"[א-ת]{1,2}[)\]]|[(\[][א-ת][)\]]")
"""Un appel de note, composé au-dessus de la ligne : il peut mordre sur un mot."""


def settle(body: list[Chunk], extra: list[Chunk]) -> None:
    """Remet à leur ligne les mots dont la boîte est trop haute.

    Dans les pages aux polices sans nom, la boîte d'un mot de dibbour tient
    trois lignes de haut (la police annonce de fausses hampes) : son milieu ne
    dit plus sa ligne. Sa vraie ligne est celle où il a la place d'être, la
    seule que les mots du corps laissent libre à cet endroit. On en tire, par
    police, à quelle hauteur de la boîte passe la ligne, et l'on rend à chaque
    mot une boîte de la hauteur du corps, à cette hauteur."""
    if not body:
        return
    heights = sorted(c.height for c in body)
    height = heights[len(heights) // 2]
    # Une police de dibbour assez bavarde pour passer pour le corps en est une quand même.
    tall = [c for c in body + extra if c.height > 1.5 * height]
    body = [c for c in body if c.height <= 1.3 * height]
    if not tall or not body:
        return
    rows: list[list[Chunk]] = []
    for chunk in sorted(body, key=lambda c: c.middle):
        if rows and abs(rows[-1][0].middle - chunk.middle) <= height * 0.35:
            rows[-1].append(chunk)
        else:
            rows.append([chunk])
    middles = [sum(c.middle for c in row) / len(row) for row in rows]
    share: dict[Key, list[float]] = defaultdict(list)
    for chunk in tall:
        # Les rangées de sa colonne seulement : celles de l'autre colonne,
        # à une autre hauteur, sont toujours « libres » pour lui.
        inside = [k for k, m in enumerate(middles) if chunk.top <= m <= chunk.top + chunk.height
                  and any(max(b.left - chunk.right, chunk.left - b.right) < 8 * height for b in rows[k])]
        free = [k for k in inside
                if not any(min(chunk.right, b.right) - max(chunk.left, b.left) > 1 for b in rows[k])
                and any(max(b.left - chunk.right, chunk.left - b.right) < 2 * height for b in rows[k])]
        if len(free) == 1:
            share[(chunk.family, chunk.size)].append((middles[free[0]] - chunk.top) / chunk.height)
    median = lambda values: sorted(values)[len(values) // 2]  # noqa: E731
    steps = [b - a for a, b in zip(sorted(middles), sorted(middles)[1:]) if 0.7 * height < b - a < 1.5 * height]
    pitch = median(steps) if len(steps) >= 4 else 0
    everyone = [v for values in share.values() for v in values]
    if not everyone:
        return
    # Les mots d'une même police à la même hauteur sont de la même ligne :
    # ils se posent ensemble, là où tous ont la place.
    groups: dict[tuple, list[Chunk]] = defaultdict(list)
    for chunk in tall:
        groups[(chunk.family, chunk.size, chunk.top)].append(chunk)

    def clear(k: int, group: list[Chunk]) -> bool:
        return not any(min(c.right, b.right) - max(c.left, b.left) > 1 for c in group for b in rows[k])

    for (family, size, top), group in sorted(groups.items(), key=lambda item: item[0][2]):
        own = share.get((family, size))
        tall_of = group[0].height
        middle = top + (median(own) if own and len(own) >= 2 else median(everyone)) * tall_of
        left, right = min(c.left for c in group), max(c.right for c in group)
        # Les rangées de sa colonne : l'autre colonne n'est pas toujours à la même hauteur.
        local = [k for k in range(len(rows))
                 if any(max(b.left - right, left - b.right) < 8 * height for b in rows[k])]
        near = [k for k in local if abs(middles[k] - middle) < 0.6 * height and clear(k, group)]
        if near:
            k = min(near, key=lambda k: abs(middles[k] - middle))
        else:
            # Pas de rangée libre : la ligne est toute en dibbour. Elle se
            # pose sur la grille des lignes d'à côté, à un interligne entier.
            k = -1
            # L'interligne de sa colonne (deux colonnes décalées brouillent celui de la page).
            near_rows = sorted(middles[k2] for k2 in local)
            steps = [b - a for a, b in zip(near_rows, near_rows[1:]) if 0.7 * height < b - a < 1.5 * height]
            pitch = median(steps) if len(steps) >= 3 else pitch
            if pitch and local:
                # La grille de la colonne : le pas de ses lignes, calé sur le
                # plus grand nombre d'entre elles (un bout de mot égaré n'y pèse pas).
                around = [middles[k] for k in local if abs(middles[k] - middle) < 8 * pitch]
                on_grid = lambda base: sum(  # noqa: E731
                    1 for m in around if abs((m - base) / pitch - round((m - base) / pitch)) < 0.15)
                base = max(around or [middle], key=on_grid)
                base += round((middle - base) / pitch) * pitch
                # Le cran de la grille le plus proche où elle a la place :
                # une rangée libre à cet endroit, ou pas de rangée du tout.
                slots = sorted((base + n * pitch for n in (-1, 0, 1)), key=lambda m: abs(m - middle))
                for slot in slots:
                    here = [k2 for k2 in local if abs(middles[k2] - slot) < 0.3 * height]
                    if not here:
                        middle = slot
                        break
                    if clear(here[0], group):
                        k = here[0]
                        break
            if k < 0:
                rows.append([])
                middles.append(middle)
                k = len(rows) - 1
        rows[k] += group
        for chunk in group:
            chunk.top = round(middles[k] - height / 2)
            chunk.height = height


Key = tuple[str, int]
UNSURE = [0]
"""Les mots posés l'un sur l'autre dans les commentaires de la dernière page lue."""
FLOOR = 0.5
"""La part des pages qu'un traité doit avoir pour s'écrire (voir write)."""


def font_rows(chunks: list[Chunk]) -> list[list[str]]:
    """Les mots d'une police, rangée par rangée, de droite à gauche."""
    rows: list[list[Chunk]] = []
    for chunk in sorted(chunks, key=lambda c: c.middle):
        if rows and abs(rows[-1][0].middle - chunk.middle) <= chunk.size * 0.3:
            rows[-1].append(chunk)
        else:
            rows.append([chunk])
    return [[norm(c.text) for c in sorted(row, key=lambda c: -c.right) if norm(c.text)] for row in rows]


def printed_page(pdf: str, known: dict[str, set], vocabulary: dict[str, set],
                 openings: dict[str, set]) -> Printed | None:
    """La guemara et les deux commentaires d'une page, ligne par ligne.

    Le rôle d'une police se lit à ce qu'elle écrit, pas à son nom (la moitié
    des pages n'en donnent pas) : celle dont les suites de mots sont celles de
    notre guemara est la police de la guemara, celle qui écrit nos
    commentaires est leur corps. Les autres polices des mêmes rangées, si
    leurs mots sont des nôtres, sont les dibbourim (du corps des commentaires
    ou plus grands) et les renvois (plus petits). Le reste, ce sont les
    marges et les commentaires que nous n'avons pas.
    """
    UNSURE[0] = 0
    chunks = read_page(pdf)
    # Les lettres sorties en caractère de contrôle : pour chacune, la lettre
    # qui fait le plus de ses mots des mots de notre texte.
    every_word = vocabulary["main"] | vocabulary["rashi"] | vocabulary["tosafot"]
    unknown = {ch for c in chunks for ch in c.text if "\ue000" <= ch < "\ue020"}
    for ch in sorted(unknown):
        with_it = [re.sub("[^א-ת\ue000-\ue01f]", "", c.text) for c in chunks if ch in c.text]
        best = max("נאבגדהוזחטיכךלמםןסעפףצץקרשת",
                   key=lambda letter: sum(1 for w in with_it if norm(w.replace(ch, letter)) in every_word))
        for c in chunks:
            if ch in c.text:
                c.text = c.text.replace(ch, best)
    fonts: dict[Key, list[Chunk]] = defaultdict(list)
    for c in chunks:
        fonts[(c.family, c.size)].append(c)
    roles: dict[Key, str] = {}
    strength: dict[Key, float] = {}
    for key, own in fonts.items():
        rows = font_rows(own)
        mine = [g for row in rows for g in grams(row)]
        if len(mine) < 8:
            continue
        hits = {zone: sum(1 for g in mine if g in known[zone]) for zone in known}
        side_hits = max(hits["rashi"], hits["tosafot"])
        # La guemara : ses suites de mots sont les nôtres (un texte un peu
        # autre que l'imprimé en retrouve moins), plus que celles d'un commentaire.
        if hits["main"] >= 0.12 * len(mine) and hits["main"] >= side_hits:
            roles[key] = "main"
            strength[key] = hits["main"]
        elif side_hits >= 0.25 * len(mine):
            roles[key] = "side"
            strength[key] = side_hits
    # Une seule police écrit la guemara : celle qui lui ressemble le plus. Un
    # commentaire des marges qui la cite beaucoup (Rabbénou 'Hananel) n'en est pas.
    mains = [key for key, role in roles.items() if role == "main"]
    if mains:
        chosen = max(mains, key=lambda key: strength[key])
        for key in mains:
            # La même écriture, au même corps, en plusieurs polices du PDF, reste la guemara.
            if key != chosen and key[1] != chosen[1]:
                del roles[key]
    # Le corps des commentaires : une note de marge qui cite Rachi (Mossaf
    # Rachi), en bien plus petit, n'en est pas.
    sides = [key for key, role in roles.items() if role == "side"]
    if sides:
        chosen = max(sides, key=lambda key: strength[key])
        # ... sauf s'il est dans les colonnes mêmes : un paragraphe entre
        # crochets, en petit corps, au milieu de Tossafot.
        big = [c for key in sides if key[1] >= 0.75 * chosen[1] for c in fonts[key]]
        lo, hi = min(c.left for c in big), max(c.right for c in big)
        for key in sides:
            if key[1] < 0.75 * chosen[1]:
                own = fonts[key]
                if sum(1 for c in own if lo - 2 <= c.left and c.right <= hi + 2) < 0.9 * len(own):
                    del roles[key]
    main = [c for key, own in fonts.items() if roles.get(key) == "main" for c in own]
    body = [c for key, own in fonts.items() if roles.get(key) == "side" for c in own]
    if not main:
        return None
    main_size = Counter(c.size for c in main).most_common(1)[0][0]
    side_size = Counter(c.size for c in body).most_common(1)[0][0] if body else main_size
    side = body[:]
    lead_fonts: dict[Key, str] = {}
    main += missing_rows(main, [c for c in chunks if (c.family, c.size) not in roles], main_size, vocabulary["main"])
    # Les bouts de mots de la guemara composés dans une autre police du même
    # corps (un mot à apostrophe, un mot entre crochets) : à elle d'abord,
    # avant qu'on y voie un dibbour du commentaire voisin.
    main += adopt(main, [c for c in chunks if (c.family, c.size) not in roles and c.size >= 0.8 * main_size],
                  0.6 * main_size, 3, vocabulary["main"])
    mine = {id(c) for c in main}
    if body:
        lo, hi = min(c.left for c in body), max(c.right for c in body)
        low, high = min(c.top for c in body) - 6, max(c.top + c.height for c in body) + 6
        everything = vocabulary["rashi"] | vocabulary["tosafot"]
        for key, own in fonts.items():
            if key in roles or not 0.55 * side_size <= key[1] <= 1.7 * side_size:
                continue
            own = [c for c in own if id(c) not in mine]
            inside = [c for c in own if lo - 2 <= c.left and c.right <= hi + 2 and low <= c.middle <= high
                      and not re.fullmatch(r"[(\[]?[א-ת][)\]]?", c.text.strip())]
            words = [norm(c.text) for c in inside if norm(c.text)]
            # (Cette police sert aussi aux titres des notes de marge : on ne
            # juge que ses mots qui sont dans les colonnes.)
            if not words:
                continue
            if sum(1 for w in words if w in everything) < 0.6 * len(words):
                continue
            # Un dibbour est du corps de la ligne ou plus grand. Un renvoi,
            # plus petit, se prend mot par mot là où il touche une ligne
            # (adopt) : sa police est aussi celle de notes de marge.
            if key[1] >= 0.9 * side_size:
                side += inside
                hits = {zone: sum(1 for w in words if w in openings[zone]) for zone in openings}
                lead_fonts[key] = max(hits, key=lambda zone: hits[zone]) if len(set(hits.values())) > 1 else ""
    LEADS = lead_fonts
    bodies = {key[1] for key, role in roles.items() if role == "side"}

    def lines(chunks: list[Chunk], tolerance: float, columns: bool, own: set | None = None) -> list[PrintedLine]:
        # Le corps qui donne la mesure des blancs : celui des commentaires, ou le sien.
        unit = min(own) if own else side_size
        rows = [sorted(row, key=lambda c: -c.right)
                for row in rows_of(chunks, tolerance, own or (bodies if columns else None))]
        # Les blancs de chaque rangée, plus larges qu'une espace ordinaire.
        blanks = [
            [(b.right, a.left) for a, b in zip(row, row[1:]) if a.left - b.right > unit * 0.4]
            for row in rows
        ]

        def gutter(i: int, lo: float, hi: float) -> bool:
            """Un blanc entre deux colonnes se retrouve, au même endroit, sur
            les rangées voisines ; un blanc de justification, non."""
            if hi - lo > unit * 1.6:
                return True
            # Les rangées voisines par la hauteur (deux corps mêlés, un
            # paragraphe en petit dans la colonne, décalent les rangs).
            here = rows[i][0].middle
            seen = 0
            for j in range(max(0, i - 8), min(len(rows), i + 9)):
                if j != i and abs(rows[j][0].middle - here) <= 3.5 * unit \
                        and any(min(hi, b) - max(lo, a) >= unit * 0.3 for a, b in blanks[j]):
                    seen += 1
            return seen >= 2

        out = []
        found: list[list[Chunk]] = []
        for i, row in enumerate(rows):
            groups = [[row[0]]]
            for chunk in row[1:]:
                last = groups[-1][-1]
                if columns and last.left - chunk.right > unit * 0.4 and gutter(i, chunk.right, last.left):
                    groups.append([chunk])
                else:
                    groups[-1].append(chunk)
            found += groups
        # Une rangée où la gouttière n'a pas été vue (les deux colonnes ne
        # sont pas à la même hauteur, leurs rangées ne se répondent pas) : on
        # la coupe au blanc où, tout près, des lignes finissent d'un côté et
        # d'autres commencent de l'autre.
        if columns:
            edges = [(min(c.left for c in g), max(c.right for c in g), sum(c.middle for c in g) / len(g)) for g in found]
            again: list[list[Chunk]] = []
            for group in found:
                middle = sum(c.middle for c in group) / len(group)
                near = [e for e in edges if abs(e[2] - middle) < 12 * unit]
                parts = [[group[0]]]
                for chunk in group[1:]:
                    last = parts[-1][-1]
                    lo, hi = chunk.right, last.left
                    if hi - lo > unit * 0.4 \
                            and sum(1 for e in near if abs(e[1] - lo) <= 3) >= 3 \
                            and sum(1 for e in near if abs(e[0] - hi) <= 3) >= 3:
                        parts.append([chunk])
                    else:
                        parts[-1].append(chunk)
                again += parts
            found = again
        for group in found:
            if True:
                words, lead, spans = words_of(group, LEADS)
                owner = next((LEADS[(c.family, c.size)] for c in sorted(group, key=lambda c: -c.right)
                              if LEADS.get((c.family, c.size))), "")
                if any(norm(w) for w in words):
                    out.append(PrintedLine(words, lead, owner, min(c.left for c in group), max(c.right for c in group),
                                           min(c.top for c in group), max(c.top + c.height for c in group)))
                    out[-1].spans = spans
        # Dans certaines polices sans nom, des mots sortent du PDF à une
        # fausse place, sur leurs voisins : les boîtes des lignes ne sont
        # alors plus sûres, et la page le dit (voir page_at).
        if columns and os.environ.get("PJ_DEBUG"):
            for row in rows:
                for a, b in zip(row, row[1:]):
                    if min(a.right, b.right) - max(a.left, b.left) > 0.5 * min(a.width, b.width) > 0:
                        print("  sur", (a.family[-6:], a.size, a.left, a.top, a.width, a.height, a.text),
                              (b.family[-6:], b.size, b.left, b.top, b.width, b.height, b.text))
        if columns:
            UNSURE[0] = sum(
                1 for row in rows for a, b in zip(row, row[1:])
                if min(a.right, b.right) - max(a.left, b.left) > 0.5 * min(a.width, b.width) > 0
                and norm(a.text) and norm(b.text)
                # Une glose en petit corps tient deux lignes dans la hauteur d'une seule.
                and max(a.size, b.size) >= 0.8 * side_size
                and not MARK.fullmatch(a.text.strip()) and not MARK.fullmatch(b.text.strip())
            )
        return out

    # Les mots d'autres polices pris dans nos lignes.
    used = {id(c) for c in main} | {id(c) for c in side}
    spare = [c for c in chunks if id(c) not in used and (c.family, c.size) not in roles]
    side += adopt(side, [c for c in spare if id(c) not in used], 0.7 * side_size, 5,
                  vocabulary["rashi"] | vocabulary["tosafot"])
    settle(side, [])
    side = [c for c in side if not MARK.fullmatch(c.text.strip())]
    if os.environ.get("PJ_DEBUG"):
        print("  rôles", {key[0][-4:] + str(key[1]): role for key, role in roles.items()}, "dibbourim", lead_fonts)
    main_lines = lines(main, main_size * 0.3, False)
    # Entre deux colonnes, une gouttière ; entre deux mots, une espace.
    side_lines = lines(side, side_size * 0.3, True)
    for line in main_lines:
        line.zone = "main"
    everything = main_lines + side_lines
    lo, hi = min(l.left for l in everything), max(l.right for l in everything)
    centre = (lo + hi) / 2
    width = hi - lo
    right, left, wide = [], [], []
    for line in side_lines:
        if line.right - line.left > 0.62 * width or (line.left < centre - 0.12 * width and line.right > centre + 0.12 * width):
            wide.append(line)
        elif (line.left + line.right) / 2 > centre:
            right.append(line)
        else:
            left.append(line)
    return Printed(main_lines, right, left, wide, {"main": main_size, "side": side_size})


# ---- Caler la page sur notre texte ---------------------------------------------


def norm(word: str) -> str:
    """Ce qu'on compare d'un mot : ses lettres, sans le noun. Dans certaines
    polices du PDF le noun n'a pas de code et ne sort pas du tout : on
    l'ôte donc des deux côtés, et « נזיר » se reconnaît dans « זיר »."""
    return re.sub("[^א-ת]|[נן]", "", word)


def loose(word: str) -> str:
    """Un mot sans ses voyelles écrites : deux orthographes du même mot."""
    return re.sub("[וי]", "", word) or word


@dataclass
class Placed:
    """Ce que le calage sait d'une zone sur une page."""

    lines: list[PrintedLine]
    runs: list[list[tuple[int, int, int, int]]] = field(default_factory=list)
    """Pour chaque ligne, les morceaux de notre texte : (amoud, passage, mot, nombre)."""
    matched: int = 0
    printed: int = 0
    sure: int = 0
    tight: int = 0
    """Les lignes qui portent nettement plus de lettres que le livre n'en imprime."""
    agree: float = 1.0
    """Sur les lignes qui portent nos mots : la part des mots qui sont les
    mêmes des deux côtés (retrouvés, sur le plus long des deux textes). Un
    commentaire imprimé dans une autre recension que la nôtre en a peu."""
    safe: set = field(default_factory=set)
    """Les lignes (par identité) dont les deux bords sont retrouvés mot pour mot."""
    short: list = field(default_factory=list)
    """Les abréviations du livre à écrire à la place de nos mots, sur les
    lignes qui sans cela seraient illisibles : (amoud, passage, mot, nombre, texte)."""


def match(ours: list[Token], lines: list[PrintedLine], sizes: tuple[int, ...] = (8, 5, 4),
          ahead: list[Token] | None = None) -> tuple[dict[int, int], int, int]:
    """À chaque mot de notre texte (par son rang dans `ours`), la ligne qui le
    porte. Renvoie aussi le nombre de mots imprimés retrouvés, et leur total."""
    theirs: list[tuple[str, int]] = []
    raw: list[str] = []
    GAPS.clear()
    for k, line in enumerate(lines):
        theirs += [(norm(w), k) for w in line.words if norm(w)]
        raw += [w for w in line.words if norm(w)]
    a = [norm(t.text) for t in ours]
    b = [w for w, _ in theirs]
    line_of: dict[int, int] = {}
    taken_b: set[int] = set()

    ours_at: dict[int, int] = {}

    POS.clear()

    def take(i: int, j: int, n: int) -> None:
        for d in range(n):
            line_of[i + d] = theirs[j + d][1]
            taken_b.add(j + d)
            ours_at[j + d] = i + d
            POS[i + d] = j + d

    for block in SequenceMatcher(None, a, b, autojunk=False).get_matching_blocks():
        take(block.a, block.b, block.size)
    # Le début de la page suivante, que la page imprime parfois en bas : on
    # ne le prend que par longues suites, pour ne rien lui voler au hasard.
    if ahead:
        base = len(a)
        a = a + [norm(t.text) for t in ahead]
        passes = [(size, 0 if size >= 8 else base) for size in sizes]
    else:
        base = len(a)
        passes = [(size, base) for size in sizes]
    # Ce que la page imprime dans un autre ordre que notre fichier : les
    # suites de mots restées seules des deux côtés, de la plus longue à la
    # plus courte.
    for size, limit in passes:
        free_a = [i for i in range(limit if limit < base else len(a)) if i not in line_of and a[i]] if limit < base \
            else [i for i in range(base) if i not in line_of and a[i]]
        if limit == 0:
            free_a = [i for i in range(len(a)) if i not in line_of and a[i]]
        index: dict[tuple[str, ...], list[int]] = defaultdict(list)
        for i in free_a:
            if all(i + d < len(a) and i + d not in line_of for d in range(size)):
                index[tuple(a[i: i + size])].append(i)
        j = 0
        while j + size <= len(b):
            key = tuple(b[j: j + size])
            if all(j + d not in taken_b for d in range(size)) and key in index:
                spot = next((i for i in index[key] if all(i + d not in line_of for d in range(size))), None)
                if spot is not None:
                    n = size
                    while spot + n < len(a) and j + n < len(b) and spot + n not in line_of and j + n not in taken_b \
                            and a[spot + n] == b[j + n]:
                        n += 1
                    take(spot, j, n)
                    j += n
                    continue
            j += 1
    EXACT.clear()
    EXACT.update(line_of)
    # Entre deux mots retrouvés qui se suivent des deux côtés, ce qui diffère
    # est une abréviation (« ר' » pour « רבי », « א"ל » pour « אמר ליה ») ou
    # un mot que la page n'imprime pas là (« גמ' ») : nos mots prennent la
    # ligne du mot imprimé qui leur répond, ou celle du mot qui suit.
    j = 0
    while j <= len(b):
        if j < len(b) and j in taken_b:
            j += 1
            continue
        end = j
        while end < len(b) and end not in taken_b:
            end += 1
        before = ours_at.get(j - 1, -1 if j == 0 else None)
        after = ours_at.get(end, len(a) if end == len(b) else None)
        if before is not None and after is not None and 0 < after - before - 1 <= 8 and end - j <= 8 \
                and b and all(i not in line_of for i in range(before + 1, after)):
            gap = list(range(before + 1, after))
            # Autant de mots des deux côtés, les mêmes à une voyelle écrite
            # près (« סתימתאי » pour « סתומתאי ») : ce sont les mêmes mots.
            if len(gap) == end - j and all(loose(a[i]) == loose(b[j + n]) for n, i in enumerate(gap)):
                take(gap[0], j, len(gap))
                j = end + 1
                continue
            for n, i in enumerate(gap):
                if end > j:
                    at = j + n * (end - j) // len(gap)
                elif end < len(b):
                    at = end
                else:
                    at = len(b) - 1
                line_of[i] = theirs[at][1]
                POS[i] = at
            if end > j and len({theirs[x][1] for x in range(j, end)}) == 1:
                GAPS.append((gap, raw[j:end], theirs[j][1]))
            taken_b.update(range(j, end))
        j = end + 1
    # Une ligne est sûre quand son premier et son dernier mot imprimés sont
    # retrouvés tels quels dans notre texte : ses deux bords ne doivent rien
    # à une supposition.
    bounds: dict[int, list[int]] = defaultdict(list)
    for j, (_, k) in enumerate(theirs):
        bounds[k].append(j)
    SURE.clear()
    SURE.update(k for k, js in bounds.items() if js[0] in taken_b and js[-1] in taken_b)
    FOUND.clear()
    FOUND.update({k: (sum(1 for j in js if j in taken_b), len(js)) for k, js in bounds.items()})
    FLAGS.clear()
    FLAGS.update({k: [j in taken_b for j in js] for k, js in bounds.items()})
    return line_of, len(taken_b), len(b)


FLAGS: dict[int, list[bool]] = {}
"""Par ligne du dernier calage : pour chacun de ses mots, s'il est retrouvé."""


def trim(line: PrintedLine, flags: list[bool]) -> list[bool]:
    """Rend à une ligne de commentaire sa largeur quand elle a pris les mots
    de la colonne voisine (la gouttière n'a pas été vue) : au-delà de son
    dernier mot retrouvé, trois mots ou plus qui ne sont pas des nôtres,
    derrière un blanc, sont de l'autre colonne."""
    index = [i for i, w in enumerate(line.words) if norm(w)]
    if len(index) != len(flags) or len(line.spans) != len(line.words):
        return flags
    mine = [i for i, found in zip(index, flags) if found]
    if not mine:
        return flags
    size = line.bottom - line.top
    first, last = mine[0], mine[-1]
    # Vers la droite (les mots d'avant), puis vers la gauche (les mots d'après).
    keep_first = first
    for i in range(first - 1, -1, -1):
        gap = line.spans[i][0] - line.spans[keep_first][1]
        # Trois mots ou plus derrière un blanc ; ou un ou deux derrière un
        # blanc plus large qu'entre deux mots (une note de marge accrochée).
        if (gap >= 0.4 * size and i + 1 >= 3) or gap >= 0.7 * size:
            break
        keep_first = i
    keep_last = last
    for i in range(last + 1, len(line.words)):
        gap = line.spans[keep_last][0] - line.spans[i][1]
        if (gap >= 0.4 * size and len(line.words) - i >= 3) or gap >= 0.7 * size:
            break
        keep_last = i
    if keep_first == 0 and keep_last == len(line.words) - 1:
        return flags
    kept_flags = [found for i, found in zip(index, flags) if keep_first <= i <= keep_last]
    line.words = line.words[keep_first: keep_last + 1]
    line.lead = line.lead[keep_first: keep_last + 1]
    line.spans = line.spans[keep_first: keep_last + 1]
    line.right = max(r for _, r in line.spans)
    line.left = min(l for l, _ in line.spans)
    return kept_flags


GAPS: list = []
"""Au dernier calage : les mots de notre texte qui répondent à d'autres mots
imprimés (une abréviation du livre), ces mots imprimés, et leur ligne."""
POS: dict[int, int] = {}
"""Au dernier calage : pour un mot de notre texte, le rang du mot imprimé qui lui répond."""
EXACT: set[int] = set()
"""Les mots de notre texte retrouvés tels quels sur la page au dernier calage."""
FOUND: dict[int, tuple[int, int]] = {}
"""Par ligne du dernier calage : ses mots retrouvés, sur combien."""
SURE: set[int] = set()
"""Les lignes sûres du dernier calage (voir match)."""


def fill(ours: list[Token], line_of: dict[int, int], count: int, limit: int = 12) -> None:
    """Les mots de notre texte que la page n'a pas à l'identique (une
    abréviation résolue, une variante) prennent la ligne de leurs voisins. Une
    longue suite sans voisin retrouvé reste hors de la page."""
    i = 0
    n = len(ours)
    while i < n:
        if i in line_of:
            i += 1
            continue
        j = i
        while j < n and j not in line_of:
            j += 1
        before = line_of.get(i - 1) if i and same_comment(ours, i - 1, i) else None
        after = line_of.get(j) if j < n and same_comment(ours, j - 1, j) else None
        if before is None and after is None or (j - i > limit and (before is None or after is None)):
            i = j
            continue
        if before is None:
            before = after
        if after is None or after < before:
            after = before
        for k in range(i, j):
            # De la ligne d'avant à la ligne d'après, au fil des mots.
            line_of[k] = before + round((after - before) * (k - i + 1) / (j - i + 1)) if after != before else before
        i = j
    del count


def same_comment(ours: list[Token], i: int, j: int) -> bool:
    return ours[i].unit == ours[j].unit and ours[i].passage == ours[j].passage


def runs_of(ours: list[Token], line_of: dict[int, int], count: int) -> list[list[tuple[int, int, int, int]]]:
    """Par ligne, les suites de mots de notre texte qu'elle porte, dans
    l'ordre où le livre les imprime : sur une ligne qui finit un commentaire
    et ouvre le dibbour d'un autre, notre fichier ne les range pas toujours
    dans cet ordre-là."""
    per_line: list[list[int]] = [[] for _ in range(count)]
    for i, k in line_of.items():
        per_line[k].append(i)
    out = []
    for indexes in per_line:
        groups: list[list[int]] = []
        for i in sorted(indexes):
            t = ours[i]
            last = ours[groups[-1][-1]] if groups else None
            if last is not None and (last.unit, last.passage, last.word + 1) == (t.unit, t.passage, t.word):
                groups[-1].append(i)
            else:
                groups.append([i])
        # La place imprimée de chaque suite : celle de son premier mot retrouvé.
        keyed = []
        for order, group in enumerate(groups):
            seen = [POS[i] for i in group if i in POS]
            keyed.append((min(seen) if seen else None, order, group))
        known = [k for k, _, _ in keyed if k is not None]
        if len(known) == len(keyed):
            keyed.sort(key=lambda item: item[0])
        out.append([(ours[g[0]].unit, ours[g[0]].passage, ours[g[0]].word, len(g)) for _, _, g in keyed])
    return out


def place(ours: list[Token], lines: list[PrintedLine], ahead: list[Token] | None = None) -> Placed:
    line_of, matched, printed = match(ours, lines, ahead=ahead)
    sure = len(SURE)
    SURE_NOW = set(SURE)
    everything = ours + (ahead or [])
    found = dict(FOUND)
    for k, line in enumerate(lines):
        if line.zone != "main" and k in FLAGS:
            flags = trim(line, FLAGS[k])
            found[k] = (sum(flags), len(flags))
        # Par mot de la ligne (les signes sans lettre comptent pour retrouvés).
        own = iter(FLAGS.get(k, []) if line.zone == "main" else (flags if k in FLAGS else []))
        line.flags = [next(own, False) if norm(w) else True for w in line.words]
    text_of = {(t.unit, t.passage, t.word): t.text for t in everything}
    solid = set(line_of)
    fill(everything, line_of, len(lines))
    # Les mots de la page suivante (ou de pages d'avant) ne viennent ici que
    # retrouvés pour de bon : le voisinage ne les y amène pas, il viderait
    # le haut de leur vraie page.
    for i in [i for i in line_of if i >= len(ours) and i not in solid]:
        del line_of[i]
    # Une ligne ne porte pas bien plus de lettres que le livre n'en imprime :
    # au-delà, les mots qu'elle n'a reçus que par voisinage (une variante de
    # notre texte, que la page n'écrit pas) la rendraient illisible. Ils en
    # sortent ; mieux vaut un mot absent qu'une ligne écrasée.
    # Un renvoi entre parenthèses où notre texte nomme le traité que le livre
    # sous-entend (« (לקמן בבא מציעא דף עט.) » pour « (לקמן דף עט.) ») : les
    # mots ajoutés ne sont pas sur la page, le renvoi y reste comme imprimé.
    exact = set(EXACT)
    i = 0
    while i < len(everything):
        if everything[i].text.startswith("("):
            j = i
            while j < len(everything) and j - i < 8 and ")" not in everything[j].text \
                    and same_comment(everything, i, min(j + 1, len(everything) - 1)):
                j += 1
            if j < len(everything) and ")" in everything[j].text and j > i + 1:
                span = range(i, j + 1)
                found_here = [k for k in span if k in exact]
                # Une source ajoutée par l'édition (« (דברים כ״ו:י״ב) »), que
                # le livre n'a pas du tout, se reconnaît à sa ponctuation.
                added = not found_here and any("״" in everything[k].text or "׳" in everything[k].text for k in span) \
                    and any(":" in everything[k].text for k in span)
                if 2 * len(found_here) >= len(span) or added:
                    for k in span:
                        if k not in exact:
                            line_of.pop(k, None)
                i = j
        i += 1
    letters = [len(norm(t.text)) for t in everything]
    room = [sum(len(norm(w)) for w in line.words) for line in lines]
    used = [0] * len(lines)
    for i, k in line_of.items():
        used[k] += letters[i]
    # D'abord entre voisines : un mot posé par voisinage au bord d'une ligne
    # trop pleine passe à la ligne d'à côté, si elle a la place.
    for _ in range(3):
        moved = False
        for k in range(len(lines)):
            if used[k] <= 1.2 * room[k] + 2:
                continue
            mine = sorted(i for i, at in line_of.items() if at == k)
            for edge, step in ((-1, 1), (0, -1)):
                while mine and used[k] > 1.2 * room[k] + 2:
                    i = mine[edge]
                    j = line_of.get(i + step)
                    if i in solid or j is None or j == k or not (0 <= i + step < len(everything)) \
                            or not same_comment(everything, min(i, i + step), max(i, i + step)) \
                            or used[j] + letters[i] > 1.1 * room[j] + 2:
                        break
                    line_of[i] = j
                    used[k] -= letters[i]
                    used[j] += letters[i]
                    mine.pop(edge)
                    moved = True
        if not moved:
            break
    # Puis vers une ligne restée vide : nos mots de la ligne d'après (ou
    # d'avant) se sont posés sur celle-ci, qui en est écrasée, et la ligne du
    # livre reste blanche. Ils y retournent quand ce sont bien ses mots.
    for k in range(len(lines)):
        if used[k] <= 1.3 * room[k] + 2:
            continue
        for e in range(len(lines)):
            if used[e] or room[e] < 4 or e == k:
                continue
            below = 0 < lines[e].top - lines[k].top < 2.2 * (lines[k].bottom - lines[k].top)
            above = 0 < lines[k].top - lines[e].top < 2.2 * (lines[k].bottom - lines[k].top)
            if not (below or above) or min(lines[e].right, lines[k].right) - max(lines[e].left, lines[k].left) <= 0:
                continue
            mine = sorted(i for i, at in line_of.items() if at == k)
            theirs = [norm(w) for w in lines[e].words if norm(w)]
            for m in range(min(len(mine) - 1, len(theirs)), 0, -1):
                part = mine[-m:] if below else mine[:m]
                want = theirs[:m] if below else theirs[-m:]
                same = sum(1 for i, w in zip(part, want) if norm(everything[i].text) == w)
                if same >= 0.6 * m and 2 * m >= len(theirs) and part[-1] - part[0] == m - 1:
                    for i in part:
                        line_of[i] = e
                        used[k] -= letters[i]
                        used[e] += letters[i]
                    break
    # Ce qui reste trop chargé l'est par nos mots eux-mêmes : notre texte
    # écrit en toutes lettres ce que le livre abrège (« המע"ה »). Sur ces
    # lignes-là, et sur elles seules, la page écrit l'abréviation du livre.
    short: list[tuple[int, int, int, int, str]] = []
    for gap, printed_words, k in sorted(GAPS, key=lambda g: len(g[1]) - len(g[0])):
        if used[k] <= 1.2 * room[k] + 2 or len(gap) <= len(printed_words):
            continue
        if not any(mark in w for w in printed_words for mark in "\"'״׳"):
            continue
        # Un mot troué (une lettre que le PDF ne rend pas) ne s'écrit pas.
        if any(re.search(r"\s", w.strip()) for w in printed_words):
            continue
        first, last = everything[gap[0]], everything[gap[-1]]
        if any(line_of.get(i) != k for i in gap) or not same_comment(everything, gap[0], gap[-1]) \
                or last.word - first.word != len(gap) - 1:
            continue
        text = " ".join(printed_words)
        saved = sum(letters[i] for i in gap) - len(norm(text))
        if saved <= 0:
            continue
        short.append((first.unit, first.passage, first.word, len(gap), text))
        used[k] -= saved
    runs = runs_of(everything, line_of, len(lines))
    # Une ligne dont aucun mot imprimé n'est des nôtres (un titre de colonne,
    # « רבינו חננאל ») n'a reçu de mots que par voisinage : ils sont à la
    # ligne d'à côté, la suivante de préférence.
    for k in range(len(lines)):
        if runs[k] and found.get(k, (0, 0))[0] == 0 and found.get(k, (0, 0))[1] >= 2:
            after = next((j for j in range(k + 1, min(len(lines), k + 4)) if found.get(j, (0, 0))[0]), None)
            before = next((j for j in range(k - 1, max(-1, k - 4), -1) if found.get(j, (0, 0))[0]), None)
            if after is not None:
                runs[after] = runs[k] + runs[after]
            elif before is not None:
                runs[before] = runs[before] + runs[k]
            else:
                continue
            runs[k] = []
    # Ce que valent les lignes qui portent nos mots : une ligne sans aucun
    # des nôtres est d'un commentaire que nous n'avons pas, elle ne s'écrit pas.
    matched = sum(found.get(k, (0, 0))[0] for k in range(len(lines)) if runs[k])
    printed = sum(found.get(k, (0, 0))[1] for k in range(len(lines)) if runs[k])
    longest = sum(max(found.get(k, (0, 0))[1], sum(n for _, _, _, n in runs[k]))
                  for k in range(len(lines)) if runs[k])
    tight = sum(1 for k in range(len(lines)) if runs[k] and used[k] > 1.3 * room[k] + 3)
    return Placed(lines, runs, matched, printed, sure, tight, matched / max(1, longest),
                  {id(lines[k]) for k in SURE_NOW}, short)


def side_tokens(tractate: Tractate, zone: str, amud: int) -> list[Token]:
    """Les commentaires de l'amoud et de celui d'avant : un commentaire
    commencé à la page d'avant finit sur celle-ci, et Sefaria le range là où
    il commence."""
    out: list[Token] = []
    for a in (amud - 1, amud):
        if 0 <= a < len(tractate):
            out += tractate.tokens(zone, a)
    return out


def grams(words: list[str]) -> set[tuple[str, ...]]:
    return {tuple(words[i: i + 3]) for i in range(len(words) - 2)}


def book_lines(placed: dict, kept: dict, side_size: int, strangers: list | None = None,
               ours: dict | None = None) -> list[list]:
    """Ce que le livre imprime dans nos colonnes et que notre texte n'a pas.

    Le texte de Sefaria n'est pas toujours celui de la page : il lui manque
    des mots, parfois un paragraphe. La page ligne pour ligne laisserait un
    blanc. On y écrit alors le texte du livre lui-même, à sa place :
      - une ligne entière sans aucun de nos mots, dans les colonnes de la
        page (entre ses bords, là où sont Rachi et Tossafot) : un Tossafot
        entier que Sefaria ne donne pas, le Rachbam de Pessa'him. Une note
        de marge est hors de ces bords : elle ne s'écrit pas ;
      - le bout d'une ligne (deux mots ou plus à son bord) que notre texte
        n'a pas : la ligne garde sa part, le bout s'écrit à côté.
    [zone, gauche, haut, droite, bas, texte, mots de dibbour]."""
    out = []
    every = [line for zone in ("main", "rashi", "tosafot") for line, _ in kept[zone]]
    if not every:
        return out
    lo, hi = min(l.left for l in every), max(l.right for l in every)
    top, bottom = min(l.top for l in every), max(l.bottom for l in every)
    sides = sorted(line.bottom - line.top for zone in ("rashi", "tosafot") for line, _ in kept[zone])
    height = sides[len(sides) // 2] if sides else 0
    taken: list = []

    # Ce que nos lignes portent déjà, par zone et par hauteur : une ligne du
    # livre n'est un doublon que si ses mots sont sur une ligne toute proche
    # (ils s'y sont posés par voisinage). Les mêmes mots plus loin dans la
    # page, ou dans l'autre commentaire, sont un autre passage : un second
    # Tossafot sur le même dibbour, un Tossafot qui cite Rachi.
    carried: list[tuple[int, float, set]] = []
    for z, zone in ((1, "rashi"), (2, "tosafot")):
        for line, runs in kept[zone]:
            words = [(ours or {}).get((zone, a, p, w + d), "") for a, p, w, n in runs for d in range(n)]
            words = [w for w in words if w]
            carried.append((z, line.top, set(zip(words, words[1:]))))

    def around(z: int, at: float | None) -> set:
        out: set = set()
        for zone, top, pairs in carried:
            if zone == z and (at is None or abs(top - at) < 3.5 * height):
                out |= pairs
        return out

    def whole(line: PrintedLine, z: int) -> None:
        """Une ligne entière du livre, si elle est dans les colonnes de la page."""
        if sum(1 for w in line.words if len(re.findall("[א-ת]", w)) >= 3) < 2:
            return
        # Une ligne dont les mots sont les nôtres n'est pas un manque : nos
        # mots sont posés sur la ligne voisine, l'écrire les dirait deux fois.
        said = [norm(w) for w in line.words if norm(w)]
        pairs = list(zip(said, said[1:]))
        if pairs and sum(1 for pair in pairs if pair in around(z, line.top)) >= 0.5 * len(pairs):
            return
        # Presque toute la ligne déjà écrite ailleurs sur la page, dans le
        # même commentaire : ce sont nos mots, posés loin de leur ligne. (Les
        # trois quarts : un second Tossafot reprend le titre du premier.)
        if len(pairs) >= 3 and sum(1 for pair in pairs if pair in around(z, None)) >= 0.75 * len(pairs):
            return
        foot = any(id(part) in under for part in getattr(line, "parts", [line]))
        if not (lo - 2 <= line.left and line.right <= hi + 2 and top - 2 <= line.top
                and (foot or line.bottom <= bottom + 40)):
            return
        # Ni par-dessus une ligne que la page a déjà (une rangée mal coupée),
        # ni dans un corps plus petit que celui des commentaires (une glose).
        if line.bottom - line.top < 0.8 * height and not foot:
            return
        # (La boîte d'un titre, en grand, mord sur ses voisines : c'est la
        # moitié d'une hauteur de ligne qui compte.)
        if any(min(m.right, line.right) - max(m.left, line.left) > 4
               and min(m.bottom, line.bottom) - max(m.top, line.top)
               > 0.45 * min(m.bottom - m.top, line.bottom - line.top) for m in every + taken):
            return
        taken.append(line)
        lead = next((k for k, flag in enumerate(line.lead) if not flag), len(line.lead))
        out.append([z, line.left, line.top, line.right, line.bottom, " ".join(line.words), lead])

    # Les lignes sans aucun de nos mots. Une ligne que rien n'a retenue est
    # souvent en morceaux (un blanc pris pour une gouttière) : les morceaux
    # d'une même rangée qui se touchent se recollent avant de s'écrire.
    loose = [(1 if line.owner == "rashi" else 2, line) for line in strangers or []]
    for z, zone in ((1, "rashi"), (2, "tosafot")):
        mine = {id(line) for line, _ in kept[zone]}
        loose += [(z, line) for line, runs in zip(placed[zone].lines, placed[zone].runs)
                  if not runs and id(line) not in mine]
    # Le pied de page : un bloc qui suit le corps de la page sans blanc, entre
    # ses bords, parfois dans un corps plus petit (les « תוספות » du bas des
    # pages de Kodachim). Il est de la page ; les notes de marge, elles,
    # sortent des bords.
    limit, under = bottom, set()
    for z, line in sorted(loose, key=lambda pair: pair[1].top):
        if line.top < bottom - 2 or not (lo - 2 <= line.left and line.right <= hi + 2):
            continue
        if line.top - limit > 1.5 * height or line.bottom - line.top < 0.5 * height:
            continue
        under.add(id(line))
        limit = max(limit, line.bottom)
    loose.sort(key=lambda pair: (round(pair[1].top / 4), -pair[1].right))
    rows: list[list] = []
    for z, line in loose:
        last = rows[-1][-1][1] if rows else None
        if last is not None and abs(last.top - line.top) < 4 and 0 <= last.left - line.right < 1.5 * height \
                and not any(min(m.right, last.left) - max(m.left, line.right) > 2
                            and abs(m.top - line.top) < 4 for m in every):
            rows[-1].append((z, line))
        else:
            rows.append([(z, line)])
    for row in rows:
        if len(row) == 1:
            whole(row[0][1], row[0][0])
            continue
        parts = [line for _, line in row]
        whole(SimpleNamespace(left=min(l.left for l in parts), right=max(l.right for l in parts),
                              top=min(l.top for l in parts), bottom=max(l.bottom for l in parts),
                              words=[w for l in parts for w in l.words], parts=parts,
                              lead=[f for l in parts for f in l.lead]), row[0][0])
    for z, zone in ((1, "rashi"), (2, "tosafot")):
        for k, (line, runs) in enumerate(kept[zone]):
            if len(line.flags) != len(line.words) or len(line.spans) != len(line.words) or not any(line.flags):
                continue
            first = next(i for i, flag in enumerate(line.flags) if flag)
            last = len(line.flags) - 1 - next(i for i, flag in enumerate(reversed(line.flags)) if flag)
            # Ce qui reste de la ligne doit pouvoir tenir nos mots : sinon la
            # ligne garde toute sa largeur (vingt mots dans la boîte d'un seul).
            if sum(r[3] for r in runs) > 1.3 * (last + 1 - first) + 1:
                continue
            # Au début de la ligne (à droite), puis à sa fin (à gauche).
            cut = [0, len(line.words)]
            for side, (a, b) in enumerate(((0, first), (last + 1, len(line.words)))):
                words = line.words[a:b]
                if sum(1 for w in words if len(norm(w)) > 1) < 2:
                    continue
                said = [norm(w) for w in words if norm(w)]
                if sum(1 for pair in zip(said, said[1:]) if pair in around(z, line.top)) >= 0.5 * max(1, len(said) - 1):
                    continue
                if len(said) >= 4 and sum(1 for pair in zip(said, said[1:]) if pair in around(z, None)) >= 0.75 * (len(said) - 1):
                    continue
                left = min(l for l, _ in line.spans[a:b])
                right = max(r for _, r in line.spans[a:b])
                lead = next((i for i, flag in enumerate(line.lead[a:b]) if not flag), b - a)
                out.append([z, left, line.top, right, line.bottom, " ".join(words), lead])
                cut[side] = first if side == 0 else last + 1
            # La ligne ne cède que le bout qui s'est écrit à côté.
            keep_a, keep_b = cut
            if True:
                if (keep_a, keep_b) != (0, len(line.words)):
                    line.words, line.lead = line.words[keep_a:keep_b], line.lead[keep_a:keep_b]
                    line.spans, line.flags = line.spans[keep_a:keep_b], line.flags[keep_a:keep_b]
                    line.left, line.right = min(l for l, _ in line.spans), max(r for _, r in line.spans)
    del side_size
    return out


def reading_order(lines: list[PrintedLine]) -> list[PrintedLine]:
    """Les lignes dans l'ordre où on les lit : rangée par rangée, et sur une
    rangée de droite à gauche. Deux morceaux d'une même rangée n'ont pas
    toujours tout à fait la même hauteur (un dibbour d'une autre police) :
    les trier par leur haut seul lirait le morceau de gauche avant l'autre."""
    out: list[tuple[int, int, PrintedLine]] = []
    row, first = 0, None
    for line in sorted(lines, key=lambda l: l.top + l.bottom):
        middle = (line.top + line.bottom) / 2
        if first is None or middle - first > 0.35 * (line.bottom - line.top):
            row, first = row + 1, middle
        out.append((row, -line.right, line))
    out.sort(key=lambda item: item[:2])
    return [line for _, _, line in out]


def foreign(lines: list[PrintedLine], known: dict[str, set]) -> set[int]:
    """Les lignes d'un commentaire que nous n'avons pas, composé comme les
    nôtres (le Rachbam de Pessa'him, la Chita Mekoubétset de Zeva'him) : dans
    une même colonne (les lignes au même bord droit), une suite de lignes
    dont presque aucune suite de mots n'est dans nos textes. Renvoie leurs
    identités."""
    streams: dict[int, list[PrintedLine]] = defaultdict(list)
    for line in sorted(lines, key=lambda l: l.right):
        near = next((key for key in streams if abs(key - line.right) <= 3), line.right)
        streams[near].append(line)
    out: set[int] = set()
    for stream in streams.values():
        stream.sort(key=lambda l: l.top)
        mine = [grams([norm(w) for w in line.words if norm(w)]) for line in stream]
        hits = [sum(1 for g in own if g in known["rashi"] or g in known["tosafot"]) for own in mine]
        for k, line in enumerate(stream):
            lo, hi = max(0, k - 4), min(len(stream), k + 5)
            total = sum(len(own) for own in mine[lo:hi]) - len(mine[k])
            around = sum(hits[lo:hi]) - hits[k]
            # Une suite de quatre mots peut se retrouver par hasard dans un autre commentaire.
            if total >= 20 and around < 0.1 * total and hits[k] < 0.5 * max(1, len(mine[k])):
                out.add(id(line))
    return out


WHY: dict[int, str] = {}
"""Pourquoi une page n'a pas de lignes (voir page_layout)."""


SHIFT: dict[str, int] = {}
"""Le décalage des pages d'un traité. La source numérote ses pages à la
suite ; là où nos fichiers comptent un amoud qu'elle n'a pas (ou l'inverse),
la page d'un amoud est une ou deux plus loin. On le voit à ce que la page
n'écrit pas notre guemara, et l'on cherche à côté."""


def page_layout(tractate: Tractate, amud: int, taken: dict[str, set]) -> tuple[dict, dict] | None:
    """Le fichier d'une page, et ce que vaut son calage."""
    base = SHIFT.get(tractate.slug, 0)
    for shift in (base, base + 1, base - 1, base + 2, base - 2):
        if not 0 <= amud + shift:
            continue
        got = page_at(tractate, amud, pdf_path(tractate.slug, amud + shift), taken)
        if got is not None:
            SHIFT[tractate.slug] = shift
            return got
        if amud in WHY:
            return None
    WHY[amud] = "la page n'écrit pas notre guemara"
    return None


def page_at(tractate: Tractate, amud: int, pdf: str, taken: dict[str, set]) -> tuple[dict, dict] | None:
    if not os.path.exists(pdf):
        return None
    ours_main = tractate.tokens("main", amud)
    free = {zone: [t for t in side_tokens(tractate, zone, amud) if (t.unit, t.passage, t.word) not in taken[zone]]
            for zone in ("rashi", "tosafot")}
    # « הדרן עלך … » à la fin d'un chapitre : le livre l'écrit à part, en
    # grand, sous la guemara et sous chaque commentaire. Ces mots ne se
    # calent pas avec le reste ; ils reçoivent leur boîte plus bas (side_closings).
    formulas: dict[str, list[list[Token]]] = {"rashi": [], "tosafot": []}
    for zone in free:
        k = 0
        while k < len(free[zone]):
            if norm(free[zone][k].text) == norm("הדרן") and k + 1 < len(free[zone]) \
                    and norm(free[zone][k + 1].text) == norm("עלך"):
                end = k + 2
                while end < len(free[zone]) and end - k < 9 and same_comment(free[zone], k, end) \
                        and not free[zone][end - 1].text.endswith(":"):
                    end += 1
                formulas[zone].append(free[zone][k:end])
                taken[zone].update((t.unit, t.passage, t.word) for t in free[zone][k:end])
                del free[zone][k:end]
            else:
                k += 1
    ahead = {zone: tractate.tokens(zone, amud + 1) if amud + 1 < len(tractate) else [] for zone in free}
    # Ce que les pages d'avant n'ont pas imprimé : le livre met parfois un
    # commentaire quelques pages après l'endroit où notre fichier le range.
    # Comme le début de la page suivante, on ne le prend que par longues suites.
    for zone in free:
        for a in range(max(0, amud - 6), amud - 1):
            ahead[zone] = ahead[zone] + [t for t in tractate.tokens(zone, a)
                                         if (t.unit, t.passage, t.word) not in taken[zone]]
    texts = {zone: [norm(t.text) for t in free[zone] + ahead[zone] if norm(t.text)] for zone in free}
    texts["main"] = [norm(t.text) for t in ours_main if norm(t.text)]
    known = {zone: grams(words) for zone, words in texts.items()}
    vocabulary = {zone: set(words) for zone, words in texts.items()}
    # Les premiers mots de nos commentaires : ce qu'écrit une police de dibbour.
    openings: dict[str, set] = {"rashi": set(), "tosafot": set()}
    for zone in openings:
        previous = None
        for t in free[zone] + ahead[zone]:
            if (t.unit, t.passage) != previous or t.word < 4:
                openings[zone].add(norm(t.text))
            previous = (t.unit, t.passage)
    printed = printed_page(pdf, known, vocabulary, openings)
    if printed is None:
        return None
    if UNSURE[0] >= 9:
        WHY[amud] = f"places peu sûres : {UNSURE[0]} mots l'un sur l'autre"
        return None
    main = place(ours_main, printed.main)
    # À qui est une ligne de commentaire. La police de son dibbour hamat'hil
    # le dit quand elle en ouvre un (sur certaines pages Rachi tient les deux
    # côtés) ; sinon ses mots, comparés aux deux textes ; sinon la ligne
    # d'avant dans sa colonne.
    columns: dict[str, list[PrintedLine]] = {"rashi": [], "tosafot": []}
    others = foreign(printed.right + printed.left + printed.wide, known)
    for stream in (printed.right, printed.left, printed.wide):
        stream = sorted((l for l in stream if id(l) not in others), key=lambda l: l.top)
        owners: list[str] = []
        weak: dict[int, str] = {}
        strong: list[tuple[PrintedLine, str]] = []
        fonts_say: set[int] = set()
        for line in stream:
            mine = grams([norm(w) for w in line.words if norm(w)])
            hits = {zone: len(mine & known[zone]) for zone in ("rashi", "tosafot")}
            best = max(hits, key=lambda zone: hits[zone])
            other = min(hits.values())
            # Ses mots d'abord, quand ils tranchent : dans les pages aux
            # polices sans nom, une même police de dibbour sert aux deux.
            if hits[best] >= 2 and hits[best] > 2 * other:
                owners.append(best)
                strong.append((line, best))
            elif line.owner:
                owners.append(line.owner)
                fonts_say.add(len(owners) - 1)
            elif hits[best] == 1 and other == 0 and len(mine) <= 2:
                # Un seul indice : il ne vaut que si la colonne ne dit rien.
                owners.append("")
                weak[len(owners) - 1] = best
            else:
                owners.append("")
        # Les lignes sans avis prennent celui de leur voisine : d'abord la
        # plus proche au-dessus ou au-dessous d'elle, dans sa colonne (un
        # bout de ligne de trois mots est du commentaire qui l'entoure, pas
        # de celui d'en face) ; à défaut, celle d'avant dans la page.
        # Une ligne qui continue la phrase de celle d'au-dessus, dans sa
        # colonne, est du même commentaire : la suite de mots à cheval sur les
        # deux lignes est dans son texte, et pas dans l'autre. C'est plus sûr
        # que la police (un mot cité en gras) ou qu'un indice isolé.
        # (Une ligne très espacée se lit mot par mot : ses morceaux, sur la
        # même rangée et qui se suivent de près, se jugent ensemble.)
        rows: list[list[int]] = []
        for k in sorted(range(len(stream)), key=lambda k: (round(stream[k].top / 3), -stream[k].right)):
            last = stream[rows[-1][-1]] if rows else None
            if last is not None and abs(last.top - stream[k].top) < 3 \
                    and 0 <= last.left - stream[k].right < 3 * (stream[k].bottom - stream[k].top):
                rows[-1].append(k)
            else:
                rows.append([k])
        text = [[norm(w) for k in row for w in stream[k].words if norm(w)] for row in rows]
        span = [(min(stream[k].left for k in row), max(stream[k].right for k in row), stream[row[0]].top,
                 stream[row[0]].bottom - stream[row[0]].top) for row in rows]
        strong_at = {id(line) for line, _ in strong}
        # D'abord les mots de la rangée entière, comme pour une ligne.
        for r, row in enumerate(rows):
            if len(row) < 2:
                continue
            mine = grams(text[r])
            hits = {zone: len(mine & known[zone]) for zone in ("rashi", "tosafot")}
            best = max(hits, key=lambda zone: hits[zone])
            if hits[best] >= 2 and hits[best] > 2 * min(hits.values()):
                for k in row:
                    owners[k] = best
                    if id(stream[k]) not in strong_at:
                        strong.append((stream[k], best))
                        strong_at.add(id(stream[k]))
                    fonts_say.discard(k)
                    weak.pop(k, None)
        order = sorted(range(len(rows)), key=lambda r: span[r][2])
        for r in order:
            if not text[r] or all(id(stream[k]) in strong_at for k in rows[r]):
                continue
            left, right, top, tall = span[r]
            above = [q for q in order if q != r and text[q] and 0 < top - span[q][2] < 2.5 * tall
                     and min(span[q][1], right) - max(span[q][0], left) > 0.5 * min(right - left, span[q][1] - span[q][0])]
            if not above:
                continue
            q = max(above, key=lambda q: span[q][2])
            votes = Counter(owners[k] for k in rows[q] if owners[k])
            if not votes:
                continue
            zone = votes.most_common(1)[0][0]
            other = "tosafot" if zone == "rashi" else "rashi"
            joined = text[q][-2:] + text[r][:2]
            bridge = [tuple(joined[i: i + 3]) for i in range(len(joined) - 2)]
            if len(text[q]) >= 2 and any(g in known[zone] for g in bridge) and not any(g in known[other] for g in bridge):
                for k in rows[r]:
                    owners[k] = zone
                    if id(stream[k]) not in strong_at:
                        strong.append((stream[k], zone))
                        strong_at.add(id(stream[k]))
                    fonts_say.discard(k)
                    weak.pop(k, None)
        # La police d'un dibbour sert parfois au corps d'une ligne : quand les
        # lignes d'au-dessus et d'au-dessous, dans la même colonne, sont par
        # leurs mots de l'autre commentaire, la ligne est des leurs.
        for k in sorted(fonts_say):
            line, tall = stream[k], stream[k].bottom - stream[k].top
            over = [(other.top - line.top, owner) for other, owner in strong
                    if min(other.right, line.right) - max(other.left, line.left) > 0
                    and 0 < abs(other.top - line.top) < 6 * tall]
            above = max((item for item in over if item[0] < 0), default=None)
            below = min((item for item in over if item[0] > 0), default=None)
            if above and below and above[1] == below[1] != owners[k]:
                owners[k] = above[1]
        decided = [(line, owner) for line, owner in zip(stream, owners) if owner]
        for k, line in enumerate(stream):
            if owners[k]:
                continue
            tall = line.bottom - line.top
            near = [(abs(other.top - line.top), owner) for other, owner in decided
                    if min(other.right, line.right) - max(other.left, line.left) > 0
                    and 0 < abs(other.top - line.top) < 3 * tall]
            if near:
                owners[k] = min(near)[1]
            elif k in weak:
                owners[k] = weak[k]
        for k in range(len(stream)):
            if not owners[k] and k:
                owners[k] = owners[k - 1]
        for k in range(len(stream) - 2, -1, -1):
            if not owners[k]:
                owners[k] = owners[k + 1]
        for line, owner in zip(stream, owners):
            columns[owner or "rashi"].append(line)
    placed = {"main": main}
    for zone in ("rashi", "tosafot"):
        lines = reading_order(columns[zone])
        for line in lines:
            line.zone = zone
        placed[zone] = place(free[zone], lines, ahead[zone])
        for runs in placed[zone].runs:
            for a, p, w, n in runs:
                taken[zone].update((a, p, w + d) for d in range(n))
    # Une page ne s'écrit ligne pour ligne que si elle est bien calée : la
    # guemara presque toute aux bords sûrs, et de chaque commentaire la plus
    # grande part de ce qui est imprimé. Sinon elle se compose à notre façon, entière.
    if main.sure < 0.85 * max(1, len(main.lines)):
        WHY[amud] = f"guemara {main.sure}/{len(main.lines)}"
        return None
    on_page = sum(n for runs in main.runs for _, _, _, n in runs)
    # « הדרן עלך … » s'écrit à part (closing_lines) : ses mots ne sont pas
    # attendus dans les lignes, et sur une dernière page, courte, ils pèsent.
    said = [norm(t.text) for t in ours_main]
    hadran = 0
    for k in range(len(said) - 1):
        if said[k] == norm("הדרן") and said[k + 1] == norm("עלך"):
            hadran += sum(1 for t in ours_main[k:] if t.passage == ours_main[k].passage)
    if on_page < 0.95 * (len(ours_main) - hadran):
        WHY[amud] = f"guemara : {on_page} mots sur {len(ours_main)}"
        return None
    for zone in ("rashi", "tosafot"):
        if placed[zone].printed >= 40 and placed[zone].matched < 0.6 * placed[zone].printed:
            WHY[amud] = f"{zone} {placed[zone].matched}/{placed[zone].printed}"
            return None
    # La page : ce qu'on en écrit. Un commentaire que nous n'avons pas,
    # composé comme Rachi, n'a aucun de nos mots : ses lignes ne sont pas de la page.
    kept = {zone: [(l, runs) for l, runs in zip(placed[zone].lines, placed[zone].runs)]
            for zone in ("main", "rashi", "tosafot")}
    # Une ligne coupée en deux par un blanc pris pour une gouttière : ses deux
    # morceaux se suivent dans notre texte, sur la même rangée. On les recolle.
    order = {"main": {(t.unit, t.passage, t.word): k for k, t in enumerate(ours_main)}}
    said = {"main": [norm(t.text) for t in ours_main]}
    for zone in ("rashi", "tosafot"):
        every_token = side_tokens(tractate, zone, amud) + ahead[zone]
        order[zone] = {(t.unit, t.passage, t.word): k for k, t in enumerate(every_token)}
        said[zone] = [norm(t.text) for t in every_token]
    for zone, pairs in kept.items():
        reach = 1.5 * printed.sizes["main" if zone == "main" else "side"]
        # Les morceaux rangée par rangée, de droite à gauche.
        pairs.sort(key=lambda pair: pair[0].top + pair[0].bottom)
        row, first = 0, None
        ranked = []
        for pair in pairs:
            middle = (pair[0].top + pair[0].bottom) / 2
            if first is None or middle - first > 0.2 * reach:
                row, first = row + 1, middle
            ranked.append((row, -pair[0].right, pair))
        ranked.sort(key=lambda item: item[:2])

        def nearby(runs: list) -> set:
            """Les mots de notre texte autour de ceux d'une ligne."""
            spots = [order[zone].get((a, p, w + d)) for a, p, w, n in runs for d in (0, n - 1)]
            spots = [k for k in spots if k is not None]
            return set(said[zone][max(0, min(spots) - 8): max(spots) + 9]) if spots else set()

        joined: list[tuple[int, PrintedLine, list]] = []
        for rank, _, (line, runs) in ranked:
            if joined and joined[-1][0] == rank:
                _, last, before = joined[-1]
                gap = last.left - line.right
                together = False
                if before and runs:
                    a, p, w, n = before[-1]
                    end = order[zone].get((a, p, w + n - 1))
                    start = order[zone].get(tuple(runs[0][:3]))
                    together = -reach < gap < 3 * reach and end is not None and start is not None \
                        and 0 < start - end <= 8
                elif (before or runs) and -reach < gap < reach:
                    # Un morceau resté sans nos mots (ils sont allés à son
                    # voisin) : il est de la ligne si ses mots sont de ce passage.
                    empty = line if before else last
                    words = [norm(w) for w in empty.words if len(norm(w)) > 1]
                    around = nearby(before or runs)
                    together = bool(words) and sum(1 for w in words if w in around) >= 0.6 * len(words)
                if together:
                    merged = PrintedLine(last.words + line.words, last.lead + line.lead, last.owner or line.owner,
                                         min(line.left, last.left), max(last.right, line.right),
                                         min(last.top, line.top), max(last.bottom, line.bottom), zone)
                    merged.spans = last.spans + line.spans
                    merged.flags = last.flags + line.flags
                    if before and runs:
                        a, p, w, n = before[-1]
                        if (a, p, w + n) == tuple(runs[0][:3]):
                            runs = before[:-1] + [(a, p, w, n + runs[0][3])] + list(runs[1:])
                        else:
                            runs = before + list(runs)
                        if id(last) in placed[zone].safe and id(line) in placed[zone].safe:
                            placed[zone].safe.add(id(merged))
                    else:
                        runs = list(before or runs)
                    joined[-1] = (rank, merged, runs)
                    continue
            joined.append((rank, line, list(runs)))
        joined = [(line, runs) for _, line, runs in joined if runs]
        kept[zone] = sorted(joined, key=lambda pair: (pair[0].top, -pair[0].right))
    # Dernier garde-fou, sur la boîte elle-même : une ligne ne porte pas bien
    # plus de lettres que sa largeur n'en tient au corps de sa zone (un bout
    # de ligne d'un mot qui en aurait reçu quatre). Ses derniers mots en sortent.
    count = {"main": {(t.unit, t.passage, t.word): len(norm(t.text)) for t in ours_main}}
    for zone in ("rashi", "tosafot"):
        count[zone] = {(t.unit, t.passage, t.word): len(norm(t.text))
                       for t in side_tokens(tractate, zone, amud) + ahead[zone]}
    for zone, pairs in kept.items():
        load = [sum(count[zone].get((a, p, w + d), 3) + 1 for a, p, w, n in runs for d in range(n)) for _, runs in pairs]
        dense = sorted(n / max(1, l.right - l.left) for (l, runs), n in zip(pairs, load)
                       if sum(r[3] for r in runs) >= 4)
        if len(dense) < 5:
            continue
        usual = dense[len(dense) // 2]
        for k, ((line, runs), n) in enumerate(zip(pairs, load)):
            width = max(1, line.right - line.left)
            runs = list(runs)
            while n > 1.6 * usual * width + 2 and sum(r[3] for r in runs) > 1:
                a, p, w, m = runs[-1]
                n -= count[zone].get((a, p, w + m - 1), 3) + 1
                runs[-1] = (a, p, w, m - 1)
                if m == 1:
                    runs.pop()
                if n <= 1.3 * usual * width + 2:
                    break
            # Une boîte d'une lettre ou deux qui porterait encore un mot
            # entier (un renvoi ajouté par Sefaria) : ce n'est pas une ligne.
            if zone != "main" and n > 3 * usual * width + 2:
                runs = []
            pairs[k] = (line, runs)
        kept[zone] = [(line, runs) for line, runs in pairs if runs]
    # Un ou deux mots d'une autre page, sans leur suite ni ce qui les précède
    # (le nom du traité que Sefaria ajoute à un renvoi, resté sans place à la
    # page d'avant) : ils ne sont pas de cette page.
    for zone in ("rashi", "tosafot"):
        # (Sur la page même, seulement entre parenthèses : deux
        # mots seuls peuvent être un commentaire entier.)
        opens, depth = set(), None
        for t in side_tokens(tractate, zone, amud):
            if "(" in t.text:
                depth = (t.unit, t.passage)
            if depth == (t.unit, t.passage):
                opens.add((t.unit, t.passage, t.word))
            if ")" in t.text:
                depth = None
        spans = defaultdict(list)
        for _, runs in kept[zone]:
            for a, p, w, n in runs:
                spans[a, p].append((w, w + n))
        # Seuls : rien de leur passage à moins de trois mots d'eux.
        alone = lambda r: not any((lo, hi) != (r[2], r[2] + r[3]) and lo <= r[2] + r[3] + 3 and r[2] - 3 <= hi  # noqa: E731
                                  for lo, hi in spans[r[0], r[1]])
        kept[zone] = [(l, [r for r in runs if not (r[3] <= 2 and (r[0] != amud or tuple(r[:3]) in opens) and alone(r))])
                      for l, runs in kept[zone]]
        kept[zone] = [(l, runs) for l, runs in kept[zone] if runs]
    # Un bout de ligne d'un ou deux mots, venus d'une autre page et posés là
    # par hasard (un renvoi isolé en tête de page) : ce n'est pas une ligne.
    for zone in ("rashi", "tosafot"):
        kept[zone] = [(l, runs) for l, runs in kept[zone]
                      if not (sum(r[3] for r in runs) <= 2 and all(r[0] != amud for r in runs))]
    # Le texte du livre, là où le nôtre n'a rien : seulement si la page rend
    # bien ses lettres (dans certaines polices sans nom le noun ne sort pas,
    # et l'on écrirait « זיר » pour « נזיר »).
    letters = "".join(w for zone in ("rashi", "tosafot") for l in placed[zone].lines for w in l.words)
    hebrew = sum(1 for ch in letters if "א" <= ch <= "ת")
    nuns = sum(1 for ch in letters if ch in "נן")
    strangers = [l for l in printed.right + printed.left + printed.wide if id(l) in others]
    spoken = {(zone, t.unit, t.passage, t.word): norm(t.text) for zone in ("rashi", "tosafot")
              for a in range(max(0, amud - 6), min(len(tractate), amud + 2)) for t in tractate.tokens(zone, a)}
    book = book_lines(placed, kept, printed.sizes["side"], strangers, spoken) \
        if hebrew > 200 and nuns >= 0.03 * hebrew else []
    closing = closing_lines(printed.sizes["main"], ours_main, kept["main"])
    kept["main"] = [(l, runs) for l, runs in kept["main"] if runs]
    initials = initial_words(pdf, printed.sizes["main"], ours_main, kept["main"])
    kept["main"] = [(l, runs) for l, runs in kept["main"] if runs]
    # Aucun mot de la guemara ne se perd entre deux lignes : quelques mots
    # restés sans ligne entre la fin d'une ligne et le début de la suivante,
    # dans le même passage, sont la fin de la première (l'ouverture d'un
    # chapitre, dont le premier mot, en grand, est lu à part).
    held = {(a, p, w + d) for _, runs in kept["main"] for a, p, w, n in runs for d in range(n)}
    held |= {(amud, p, w + d) for _, _, _, _, p, w, n in closing + initials for d in range(n)}
    pairs = kept["main"]
    for k in range(len(pairs) - 1):
        (line, runs), (_, after) = pairs[k], pairs[k + 1]
        if not runs or not after:
            continue
        a, p, w, n = runs[-1]
        b, q, v, _ = after[0]
        gap = v - (w + n)
        if (a, p) == (b, q) and 0 < gap <= 4 and not any((a, p, w + n + d) in held for d in range(gap)):
            runs = list(runs)
            runs[-1] = (a, p, w, n + gap)
            pairs[k] = (line, runs)
    # Une boîte moins large qu'une lettre n'est pas une ligne (un signe isolé),
    # pas plus qu'un bout de commentaire posé sur une ligne de guemara (le mot
    # d'ouverture d'un chapitre, pris pour du Rachi).
    column = [min((m.left for m, _ in kept["main"]), default=0), max((m.right for m, _ in kept["main"]), default=0)]
    over = lambda l, m: (column[0] - 2 <= l.left and l.right <= column[1] + 2  # noqa: E731
                         and m.top <= (l.top + l.bottom) / 2 <= m.bottom
                         and min(l.right, m.right + 6) - max(l.left, m.left - 6) > 0)
    for zone in ("rashi", "tosafot"):
        kept[zone] = [(l, runs) for l, runs in kept[zone] if l.right - l.left >= 0.6 * printed.sizes["side"]
                      and not (sum(r[3] for r in runs) <= 2 and any(over(l, m) for m, _ in kept["main"]))]
    every = [l for zone in ("main", "rashi", "tosafot") for l, _ in kept[zone]]
    if not every:
        return None
    x0, y0 = min(l.left for l in every), int(min(l.top for l in every))
    x1, y1 = max(l.right for l in every), int(max(l.bottom for l in every))
    # Le mot d'ouverture et la clôture sont de la page : elle va jusqu'à eux.
    for _, top, _, bottom, *_ in initials + closing:
        y0, y1 = min(y0, int(top)), max(y1, int(bottom) + 1)
    foot: list[list] = []
    if book is not None and (hebrew > 200 and nuns >= 0.03 * hebrew):
        seen = {id(c) for l in every for c in getattr(l, "chunks", [])}
        for row in foot_block(x0, x1, y1, printed.sizes["side"], seen):
            foot.append(row)
            y1 = max(y1, int(row[4]) + 1)
    scale = UNITS / (x1 - x0)
    # La boîte d'une ligne : son bord gauche, le milieu de sa hauteur, sa largeur.
    box = lambda l: [round((l.left - x0) * scale), round(((l.top + l.bottom) / 2 - y0) * scale),  # noqa: E731
                     round((l.right - l.left) * scale)]

    def pitch(lines: list[PrintedLine]) -> int:
        """L'interligne d'une zone : l'écart le plus fréquent entre deux lignes."""
        # D'une ligne à celle qui la suit dans sa colonne : deux colonnes
        # voisines ne sont pas toujours à la même hauteur.
        order = sorted(lines, key=lambda l: l.top)
        steps: Counter = Counter()
        for k, a in enumerate(order):
            for b in order[k + 1: k + 12]:
                if b.top - a.top > 4 and min(a.right, b.right) - max(a.left, b.left) > 0:
                    if b.top - a.top < 60:
                        steps[round(b.top - a.top)] += 1
                    break
        return round(steps.most_common(1)[0][0] * scale) if steps else 0

    bold = big_words(printed.sizes["main"], ours_main, kept["main"])
    # Après « הדרן עלך … », le chapitre suivant s'ouvre par son premier mot en
    # grand, sans l'annonce « מתני׳ » de notre texte : même quand le PDF ne
    # dit pas le corps de ce mot, la place le dit.
    where = {(t.passage, t.word): k for k, t in enumerate(ours_main)}
    for _, _, _, _, passage, word, count in closing:
        k = where.get((passage, word + count - 1))
        if k is None or k + 2 >= len(ours_main) or norm(ours_main[k + 1].text) != norm("מתני"):
            continue
        gone, opens = ours_main[k + 1], ours_main[k + 2]
        if [opens.passage, opens.word, 1] not in bold:
            bold.append([opens.passage, opens.word, 1])
        for j, (line, runs) in enumerate(kept["main"]):
            rest = []
            for unit, p, w, n in runs:
                if p == gone.passage and w <= gone.word < w + n:
                    if gone.word > w:
                        rest.append((unit, p, w, gone.word - w))
                    if gone.word + 1 < w + n:
                        rest.append((unit, p, gone.word + 1, w + n - gone.word - 1))
                else:
                    rest.append((unit, p, w, n))
            kept["main"][j] = (line, rest)
    kept["main"] = [(l, runs) for l, runs in kept["main"] if runs]
    page: dict = {
        "height": round((y1 - y0) * scale),
        "pitch": [pitch(printed.main), pitch(printed.right + printed.left + printed.wide)],
        "main": [box(l) + [[p, w, n] for _, p, w, n in runs] for l, runs in kept["main"]],
    }
    if bold:
        page["big"] = bold
    ends = [[round((a - x0) * scale), round(((t + b) / 2 - y0) * scale), round((c - a) * scale),
             round((b - t) * scale), p, w, n] for a, t, c, b, p, w, n in closing]
    # Sous Rachi et sous Tossafot : la même forme, puis la zone (1 ou 2) et
    # l'amoud du commentaire quand ce n'est pas celui de la page.
    for z, a, t, c, b, unit, p, w, n in side_closings(printed.sizes["side"], formulas, kept, closing, ours_main):
        if x0 - 2 <= a and c <= x1 + 2 and y0 <= t and b <= y1 + 60:
            y1 = max(y1, b + 1)
            ends.append([round((a - x0) * scale), round(((t + b) / 2 - y0) * scale), round((c - a) * scale),
                         round((b - t) * scale), p, w, n, z] + ([unit] if unit != amud else []))
    # La formule que notre texte range à la page d'avant ou d'après : elle
    # s'écrit là où le livre la met, avec nos mots (le seul texte entier
    # qu'un fichier de lignes porte, avec les abréviations de `short`).
    around = [t for a in (amud - 1, amud + 1) if 0 <= a < len(tractate) for t in tractate.tokens("main", a)]
    formulas_here = []
    seen_rows: set = set()
    for a, t, c, b, words in ORPHANS:
        if (a, t) in seen_rows or not (x0 - 2 <= a and c <= x1 + 2 and y0 <= t and b <= y1 + 60):
            continue
        seen_rows.add((a, t))
        text = formula_text(words, around)
        if text:
            y1 = max(y1, b + 1)
            formulas_here.append([round((a - x0) * scale), round(((t + b) / 2 - y0) * scale),
                                  round((c - a) * scale), round((b - t) * scale), text])
    if formulas_here:
        page["formula"] = formulas_here
    if ends or formulas_here:
        page["height"] = round((y1 - y0) * scale)
    if ends:
        page["closing"] = ends
    # Les abréviations du livre, là où nos mots en toutes lettres ne tiennent
    # pas : par zone (0 la guemara, 1 Rachi, 2 Tossafot), la place de nos
    # mots et ce que le livre écrit.
    # Par zone (0 la guemara, 1 Rachi, 2 Tossafot) : la place de nos mots et
    # ce que le livre écrit. D'abord les abréviations des lignes trop
    # chargées (place), puis tout ce que le livre écrit autrement que notre
    # texte (book_edits).
    brief: list[list] = []
    wordbook = wordbook_of(tractate)
    for z, zone in enumerate(("main", "rashi", "tosafot")):
        if zone == "main":
            text_of = {(t.unit, t.passage, t.word): t.text for t in ours_main}
        else:
            text_of = {(t.unit, t.passage, t.word): t.text
                       for a in range(max(0, amud - 6), min(len(tractate), amud + 2))
                       for t in tractate.tokens(zone, a)}
        # Chaque zone a sa police, et certaines ne rendent pas le noun : on le
        # voit à ce que le livre en écrit moins que notre texte sur les mêmes
        # lignes. Là, seul un sigle qui abrège bien nos mots est sûr (ses
        # lettres sont le début de chacun d'eux) : « הקב"ה », pas « לפ י ».
        lossy = not nun_safe(zone, kept, tractate, ours_main, amud)
        old = [(a, p, w, n, text) for a, p, w, n, text in placed[zone].short
               if not lossy or abbreviates(text.split(), [norm(text_of.get((a, p, w + d), "")) for d in range(n)])]
        taken_here = {(a, p, w + d) for a, p, w, n, _ in old for d in range(n)}
        second = witness.words_for(tractate.slug, amud, [t.text for t in ours_main]) if zone == "main" else None
        edits = book_edits(kept[zone], text_of, taken_here, lossy, wordbook, second) \
            if (hebrew > 200 and nuns >= 0.03 * hebrew) or second else []
        brief += [[z, p, w, n, text] if a == amud else [z, p, w, n, text, a] for a, p, w, n, text in old + edits]
    if brief:
        page["short"] = brief
    if book or foot:
        # Le texte du livre que le nôtre n'a pas : zone (1 ou 2), boîte, mots, mots de dibbour.
        page["fill"] = [[z, round((a - x0) * scale), round(((t + b) / 2 - y0) * scale), round((c - a) * scale),
                         re.sub("[^א-ת'\"׳״.,:;()\\[\\] -]", "", text).strip(), lead]
                        for z, a, t, c, b, text, lead in book
                        if x0 <= a and c <= x1 and y0 <= t and b <= y1
                        and not norm(text).startswith(norm("הדרן עלך"))
                        # De vrais mots : un renvoi entre crochets (« [פ"ג ה"ה] ») est une note d'éditeur.
                        and len(re.findall("[א-ת]{3}", text)) >= 2]
        # Le bloc du pied de page a son corps, plus petit : sa hauteur suit.
        page["fill"] += [[z, round((a - x0) * scale), round(((t + b) / 2 - y0) * scale), round((c - a) * scale),
                          re.sub("[^א-ת'\"׳״.,:;()\\[\\] -]", "", text).strip(), lead, round((b - t) * scale)]
                         for z, a, t, c, b, text, lead in foot]
        if not page["fill"]:
            del page["fill"]
    if initials:
        # Le mot d'ouverture : sa boîte (bord gauche, milieu, largeur, hauteur) et sa place.
        page["initial"] = [
            [round((a - x0) * scale), round(((t + b) / 2 - y0) * scale), round((c - a) * scale),
             round((b - t) * scale), p, w, n]
            for a, t, c, b, p, w, n in initials
        ]
    for zone in ("rashi", "tosafot"):
        page[zone] = [
            box(l) + [[p, w, n] if a == amud else [p, w, n, a] for a, p, w, n in runs]
            for l, runs in kept[zone]
        ]
    # Ce que notre fichier porte et que la page n'a pas.
    report = {"amud": amud}
    for zone, ours in (("main", ours_main), ("rashi", tractate.tokens("rashi", amud)),
                       ("tosafot", tractate.tokens("tosafot", amud))):
        report[zone] = {
            "lines": len(kept[zone]),
            "empty": sum(1 for l, runs in zip(placed[zone].lines, placed[zone].runs) if not runs and len(l.words) > 3),
            "printed": placed[zone].printed,
            "matched": placed[zone].matched,
            "sure": sum(1 for l, _ in kept[zone] if id(l) in placed[zone].safe),
            "ours": len(ours),
            "tight": placed[zone].tight,
        }
    faults = ink_faults(pdf, every)
    LINES[:] = list(zip(every, faults))
    # Le second témoin : si l'encre dément trop de boîtes, la page n'est pas sûre.
    if sum(1 for f in faults if f) > max(4, 0.06 * len(every)):
        WHY[amud] = f"encre : {sum(1 for f in faults if f)} lignes sur {len(every)}"
        return None
    report["ink"] = {zone: [sum(1 for l, f in zip(every, faults) if f and l.zone == zone),
                            sum(1 for l in every if l.zone == zone)] for zone in ("main", "rashi", "tosafot")}
    if os.environ.get("PJ_DEBUG"):
        for l, f in zip(every, faults):
            if f:
                print("  encre", l.zone, f, l.left, l.right, int(l.top), int(l.bottom), " ".join(l.words)[:60])
    return page, report


def run(slug: str, only: int | None = None) -> tuple[list[dict | None], list[dict]]:
    tractate = Tractate(slug)
    taken: dict[str, set] = {"rashi": set(), "tosafot": set()}
    pages: list[dict | None] = []
    reports = []
    for amud in range(len(tractate)):
        if only is not None and abs(amud - only) > 0 and amud != only:
            pages.append(None)
            continue
        got = page_layout(tractate, amud, taken)
        pages.append(got[0] if got else None)
        if got:
            reports.append(got[1])
    # Un commentaire que nous avons et que ni sa page ni ses voisines
    # n'impriment (les Tossafot de Horayot) : la page ligne pour ligne le
    # ferait disparaître, elle se compose donc à notre façon. Un commentaire
    # que notre fichier range deux fois (sous deux passages) n'est imprimé
    # qu'une fois : sa seconde copie ne manque pas.
    if only is None:
        for zone in ("rashi", "tosafot"):
            tokens = [tractate.tokens(zone, amud) for amud in range(len(tractate))]
            placed = [" ".join(norm(t.text) for t in own if (t.unit, t.passage, t.word) in taken[zone]) for own in tokens]
            for amud, own in enumerate(tokens):
                if not pages[amud] or len(own) < 40:
                    continue
                near = " ".join(placed[max(0, amud - 1): amud + 2]).split()
                around = {tuple(near[k: k + 6]) for k in range(len(near) - 5)}
                missing = 0
                run: list[str] = []
                for t in own + [None]:
                    if t is not None and (t.unit, t.passage, t.word) not in taken[zone]:
                        run.append(norm(t.text))
                        continue
                    words = [w for w in run if w]
                    six = [tuple(words[k: k + 6]) for k in range(len(words) - 5)]
                    if words and not (len(six) >= 3 and sum(1 for g in six if g in around) >= 0.7 * len(six)):
                        missing += len(run)
                    run = []
                # Jusqu'à deux mots sur cinq : notre texte porte parfois une
                # addition entre crochets que le livre n'imprime pas, et la
                # page reste celle du livre. Au-delà, c'est le commentaire
                # lui-même qui n'est pas sur la page.
                if missing > 0.4 * len(own):
                    pages[amud] = None
                    WHY[amud] = f"{zone} : {missing} mots sur {len(own)} ne sont pas sur la page"
        reports = [r for r in reports if pages[r["amud"]]]
    return pages, reports


def placed_words(tractate: Tractate, pages: list[dict | None]) -> dict[str, tuple[int, int]]:
    """Par zone : combien de nos mots sont sur une ligne, sur combien."""
    out = {}
    for zone in ("main", "rashi", "tosafot"):
        seen: set = set()
        for amud, page in enumerate(pages):
            for line in (page or {}).get(zone, []):
                for run in line[3:]:
                    a = run[3] if len(run) > 3 else amud
                    seen.update((a, run[0], run[1] + d) for d in range(run[2]))
        total = sum(len(tractate.tokens(zone, a)) for a, page in enumerate(pages) if page)
        out[zone] = (len(seen), total)
    return out


def numbering() -> dict:
    """The numbers of the book where they do not follow the count from 2a, the
    same file as the app (src/services/text/dafNumbering.ts)."""
    with open(os.path.join(HERE, "..", "..", "src", "datas", "dafNumbering.json"), encoding="utf8") as f:
        return json.load(f)


def amud_name(slug: str, amud: int) -> str:
    amud += next((shift for start, shift in reversed(numbering()["shifts"].get(slug, [])) if amud >= start), 0)
    return f"{amud // 2 + 2}{'ab'[amud % 2]}"


def parse_amud(slug: str, name: str) -> int:
    place = (int(name[:-1]) - 2) * 2 + "ab".index(name[-1])
    return next((place - shift for start, shift in reversed(numbering()["shifts"].get(slug, [])) if place - shift >= start), place)


def page_after(slug: str, name: str) -> int | None:
    """The amud after which the book prints this page, which has no gemara."""
    return next((page["after"] for page in numbering()["withoutGemara"].get(slug, []) if page["daf"] == name), None)


def write(slug: str, pages: list[dict | None]) -> None:
    out = os.path.join(TEXTS, "talmud-layout", slug)
    os.makedirs(out, exist_ok=True)
    for name in os.listdir(out):
        os.remove(os.path.join(out, name))
    # Un traité dont presque aucune page ne passe (les mots du PDF n'y sont pas
    # à leur place) ne s'écrit pas : quelques pages du livre perdues parmi les
    # nôtres ne font pas un traité.
    if sum(1 for p in pages if p) < FLOOR * len(pages):
        os.rmdir(out)
        return
    for n in range(0, len(pages), CHUNK):
        part = pages[n: n + CHUNK]
        if not any(part):
            continue
        with open(os.path.join(out, f"{n // CHUNK}.json"), "w", encoding="utf8") as f:
            json.dump({"edition": EDITION, "from": n, "pages": part}, f, ensure_ascii=False, separators=(",", ":"))
            f.write("\n")


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    parser.add_argument("tractate", help="le traité (public/texts/talmud), ou « all »")
    parser.add_argument("--fetch", action="store_true", help="télécharge les pages qui manquent au cache")
    parser.add_argument("--check", action="store_true", help="dit ce que vaut le calage")
    parser.add_argument("--write", action="store_true", help="écrit public/texts/talmud-layout")
    args = parser.parse_args()
    slugs = sorted(sources()["tractates"]) if args.tractate == "all" else [args.tractate]
    for slug in slugs:
        tractate = Tractate(slug)
        if args.fetch:
            fetch(slug, len(tractate))
        pages, reports = run(slug)
        words = placed_words(tractate, pages)
        got = sum(1 for p in pages if p)
        print(f"{slug} : {got} pages sur {len(pages)}")
        for zone in ("main", "rashi", "tosafot"):
            lines = sum(r[zone]["lines"] for r in reports)
            empty = sum(r[zone]["empty"] for r in reports)
            printed = sum(r[zone]["printed"] for r in reports)
            matched = sum(r[zone]["matched"] for r in reports)
            on, total = words[zone]
            sure = sum(r[zone]["sure"] for r in reports)
            print(f"  {zone:8s} lignes aux deux bords sûrs : {sure}/{lines} ({100 * sure / max(1, lines):.1f} %)")
            print(f"  {zone:8s} {lines:5d} lignes, {empty:3d} vides ; mots imprimés retrouvés {matched}/{printed} "
                  f"({100 * matched / max(1, printed):.1f} %) ; nos mots sur une ligne {on}/{total} "
                  f"({100 * on / max(1, total):.1f} %)")
        if args.check:
            ink = {zone: [sum(r["ink"][zone][k] for r in reports) for k in (0, 1)] for zone in ("main", "rashi", "tosafot")}
            print("  encre :", ", ".join(f"{zone} {a}/{b}" for zone, (a, b) in ink.items()))
            print("  lignes trop chargées :", ", ".join(
                f"{zone} {sum(r[zone]['tight'] for r in reports)}" for zone in ("main", "rashi", "tosafot")))
            for amud in sorted(WHY):
                print("   sans lignes", amud_name(slug, amud), ":", WHY[amud])
            WHY.clear()
            worst = sorted(reports, key=lambda r: min(r[z]["matched"] / max(1, r[z]["printed"]) for z in ("main", "rashi", "tosafot")))
            for r in worst[:8]:
                print("   ", amud_name(slug, r["amud"]), {z: f"{r[z]['matched']}/{r[z]['printed']}" for z in ("main", "rashi", "tosafot")})
        if args.write:
            write(slug, pages)


if __name__ == "__main__":
    main()
