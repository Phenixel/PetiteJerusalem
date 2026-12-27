import { describe, it, expect } from "vitest";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { DAF_LAYOUT_CHUNK, DAF_UNITS, type DafLayoutChunk } from "../services/dafLayout";
import { gemaraPageText, scrollVerseWords } from "../services/pageForm";
import {
  SCROLL_COLUMN_LINES,
  scrollColumns,
  type ScrollLayout,
  type ScrollRow,
} from "../services/scrollLayout";
import { MEFORSHIM_CHUNK, cleanText, parseRashiComment } from "../services/textService";
import { pagesWithoutGemara } from "../services/text/dafNumbering";

/**
 * Les coupures de ligne du livre imprimé (public/texts/talmud-layout et
 * torah-layout, voir docs/compatibilite-textes.md et scripts/layout/).
 *
 * Un fichier de coupures ne porte aucun mot : seulement des places dans le
 * texte qu'on a déjà. Ces tests tiennent ce qui fait qu'on peut s'y fier :
 * chaque place existe, et les lignes se partagent le texte mot pour mot,
 * sans en perdre ni en ajouter. Les mots sont comptés avec les fonctions du
 * lecteur lui-même, pas avec celles du pipeline.
 */

const TEXTS = resolve(__dirname, "../../public/texts");
const read = <T>(path: string): T => JSON.parse(readFileSync(resolve(TEXTS, path), "utf8")) as T;
const folders = (path: string): string[] =>
  existsSync(resolve(TEXTS, path)) ? readdirSync(resolve(TEXTS, path)).sort() : [];

/** Les mots d'un passage de guemara, tels que la page du daf les affiche. */
const gemaraWords = (passage: string): string[] => {
  const text = gemaraPageText([passage]);
  return text ? text.split(" ") : [];
};

/** Les mots des commentaires d'un passage, bout à bout. */
const commentWords = (comments: string[]): string[] =>
  comments.flatMap((raw) => {
    const parsed = parseRashiComment(raw);
    return parsed ? `${parsed.lead} ${parsed.text}`.split(/\s+/).filter(Boolean) : [];
  });

interface Meforshim {
  from: number;
  rashi: string[][][];
  tosafot: string[][][];
}

describe("lignes de la page de Vilna", () => {
  const tractates = folders("talmud-layout");

  it("ne couvre que des traités qu'on a", () => {
    for (const slug of tractates) {
      expect(existsSync(resolve(TEXTS, `talmud/${slug}.json`)), `traité ${slug}`).toBe(true);
    }
  });

  for (const slug of tractates) {
    const gemara = read<{ he: string[][] }>(`talmud/${slug}.json`).he;
    const chunks = folders(`talmud-layout/${slug}`).map((file) => ({
      n: Number(file.replace(".json", "")),
      data: read<DafLayoutChunk>(`talmud-layout/${slug}/${file}`),
    }));
    const meforshim = new Map<number, Meforshim | null>();
    const comments = (zone: "rashi" | "tosafot", amud: number): string[][] => {
      const n = Math.floor(amud / MEFORSHIM_CHUNK);
      if (!meforshim.has(n)) {
        const path = `talmud-meforshim/${slug}/${n}.json`;
        meforshim.set(n, existsSync(resolve(TEXTS, path)) ? read<Meforshim>(path) : null);
      }
      const chunk = meforshim.get(n);
      return chunk ? (chunk[zone][amud - chunk.from] ?? []) : [];
    };
    const pages = chunks.flatMap(({ data }) =>
      data.pages.flatMap((page, i) => (page ? [{ amud: data.from + i, page }] : [])),
    );
    // The pages of the book without gemara, by the amud they follow.
    const between = chunks.flatMap(({ data }) =>
      Object.entries(data.between ?? {}).map(([after, page]) => ({ amud: Number(after), page })),
    );

    it(`${slug}: the pages without gemara are those of the numbering`, () => {
      expect(between.map(({ amud }) => amud)).toEqual(
        gemara.flatMap((_, i) => pagesWithoutGemara(slug, i).map(({ after }) => after)),
      );
      for (const { page } of between) {
        expect(page.main).toEqual([]);
        // Each of its words is of a comment of another amud, and says which.
        for (const [, , , ...runs] of [...page.rashi, ...page.tosafot])
          for (const run of runs) expect(run).toHaveLength(4);
      }
    });

    it(`${slug} : des tranches de vingt amoudim, comme les commentaires`, () => {
      expect(DAF_LAYOUT_CHUNK).toBe(MEFORSHIM_CHUNK);
      for (const { n, data } of chunks) {
        expect(data.from).toBe(n * DAF_LAYOUT_CHUNK);
        expect(data.pages.length).toBeLessThanOrEqual(DAF_LAYOUT_CHUNK);
        expect(data.from + data.pages.length).toBeLessThanOrEqual(gemara.length);
      }
    });

    // Des millions de mots : on compte les fautes, on n'affirme qu'à la fin.
    it(`${slug} : chaque ligne tient dans sa page`, () => {
      const faults: string[] = [];
      for (const { amud, page } of [...pages, ...between]) {
        if (!(page.height > 0)) faults.push(`amoud ${amud} : sans hauteur`);
        for (const zone of ["main", "rashi", "tosafot"] as const) {
          for (const [x, y, width] of page[zone]) {
            if (x < 0 || x + width > DAF_UNITS + 2 || y < 0 || y > page.height || width <= 0)
              faults.push(`amoud ${amud}, ${zone} : ${x}, ${y}, ${width}`);
          }
        }
      }
      expect(faults.slice(0, 5)).toEqual([]);
    });

    it(`${slug} : le mot d'ouverture, les mots en grand et la clôture sont à leur place`, () => {
      const faults: string[] = [];
      for (const { amud, page } of pages) {
        const words = gemara[amud].map(gemaraWords);
        for (const [x, y, width, height, p, w, count] of page.initial ?? []) {
          if (x < 0 || x + width > DAF_UNITS + 2 || y < 0 || y > page.height || !(height > 0))
            faults.push(`amoud ${amud} : mot d'ouverture hors de la page`);
          if (count <= 0 || w + count > (words[p]?.length ?? -1))
            faults.push(`amoud ${amud} : mot d'ouverture ${p}, ${w}, ${count} n'existe pas`);
        }
        // What the book writes otherwise than our text (an abbreviation, another
        // reading) stands for words that exist, and is no longer than a line.
        for (const [zone, p, w, count, text, other] of page.short ?? []) {
          if (![0, 1, 2].includes(zone) || !(count >= 1) || !text || text.length > 160)
            faults.push(`amoud ${amud} : abréviation ${zone}, ${p}, ${w}, ${count}`);
          if (zone === 0 && other === undefined && w + count > (words[p]?.length ?? -1))
            faults.push(`amoud ${amud} : abréviation ${p}, ${w}, ${count} n'existe pas`);
        }
        // Le texte du livre là où le nôtre n'a rien : des lettres hébraïques, dans la page.
        for (const [zone, x, y, width, text, lead] of page.fill ?? []) {
          if (
            ![1, 2].includes(zone) ||
            x < 0 ||
            x + width > DAF_UNITS + 2 ||
            y < 0 ||
            y > page.height
          )
            faults.push(`amoud ${amud} : texte du livre hors de la page`);
          if (!/[א-ת]{2}/.test(text) || /[^א-ת'"׳״.,:;()[\] -]/.test(text) || lead < 0)
            faults.push(`amoud ${amud} : texte du livre « ${text} »`);
        }
        // The closing formula our files keep on the next page: Hebrew words only.
        // On two lines, the second one goes on (« בשלשה », « וסליקא מסכת … »).
        for (const [n, [x, y, width, height, text]] of (page.formula ?? []).entries()) {
          if (x < 0 || x + width > DAF_UNITS + 2 || y < 0 || y > page.height || !(height > 0))
            faults.push(`amoud ${amud} : formule hors de la page`);
          const said = n || page.closing?.length ? /^[א-ת'"׳״ ]+$/ : /^הדרן עלך [א-ת'"׳״ ]+$/;
          if (!said.test(text)) faults.push(`amoud ${amud} : formule « ${text} »`);
        }
        for (const [p, w, count] of page.big ?? []) {
          if (count <= 0 || w + count > (words[p]?.length ?? -1))
            faults.push(`amoud ${amud} : mot en grand ${p}, ${w}, ${count} n'existe pas`);
        }
        // The words told bold, small or large stand on a line of the page.
        const lines = [page.main, page.rashi, page.tosafot, page.fill ?? []];
        const told = [page.bold, page.note, page.large].flatMap((list) => list ?? []);
        for (const [zone, line, word, count] of told)
          if (!lines[zone]?.[line] || word < 0 || !(count >= 1))
            faults.push(`amoud ${amud}: bold, note or large ${zone}, ${line}, ${word}, ${count}`);
        // A misprint kept on the page: what the book prints there is told by
        // `short`, and our text has the right word.
        for (const [zone, line, , printed, right] of page.errata ?? []) {
          const kept = (page.short ?? []).filter(
            ([z, , , , text]) => z === zone && text.includes(printed),
          );
          const ours = kept.map(([z, p, w, count, , other]) =>
            (z === 0
              ? words[p]
              : commentWords(comments(z === 1 ? "rashi" : "tosafot", other ?? amud)[p] ?? [])
            )
              .slice(w, w + count)
              .join(" "),
          );
          if (!lines[zone]?.[line] || ours.length !== 1 || !ours[0].includes(right))
            faults.push(`amoud ${amud}: misprint ${printed}, ${right}, ours ${ours.join(", ")}`);
        }
        for (const [x, y, width, height, p, w, count, zone] of page.closing ?? []) {
          if (x < 0 || x + width > DAF_UNITS + 2 || y < 0 || y > page.height || !(height > 0))
            faults.push(`amoud ${amud} : clôture hors de la page`);
          if (zone) continue;
          if (count <= 0 || w + count > (words[p]?.length ?? -1))
            faults.push(`amoud ${amud} : clôture ${p}, ${w}, ${count} n'existe pas`);
          // (On two lines, the second one opens with « וסליקא לה מסכת … ».)
          else if (!["הדרן", "וסליקא"].includes(words[p][w]))
            faults.push(`amoud ${amud} : clôture « ${words[p][w]} »`);
        }
      }
      expect(faults.slice(0, 5)).toEqual([]);
    });

    it(`${slug} : les lignes de la guemara portent tout son texte, mot pour mot`, () => {
      const faults: string[] = [];
      let total = 0;
      let placed = 0;
      for (const { amud, page } of pages) {
        const words = gemara[amud].map(gemaraWords);
        const seen = new Set<string>();
        // Le mot d'ouverture et la clôture, écrits hors des lignes, sont de la guemara aussi.
        const apart = [...(page.initial ?? []), ...(page.closing ?? []).filter((c) => !c[7])].map(
          ([, , , , p, w, count]) => [p, w, count] as [number, number, number],
        );
        for (const [, , , ...runs] of [
          ...page.main,
          [0, 0, 0, ...apart] as (typeof page.main)[number],
        ]) {
          for (const [p, w, count] of runs) {
            if (count <= 0 || w + count > (words[p]?.length ?? -1))
              faults.push(`amoud ${amud} : ${p}, ${w}, ${count} n'existe pas`);
            for (let k = w; k < w + count; k++) {
              if (seen.has(`${p}:${k}`)) faults.push(`amoud ${amud} : ${p}:${k} deux fois`);
              seen.add(`${p}:${k}`);
            }
          }
        }
        total += words.reduce((n, list) => n + list.length, 0);
        placed += seen.size;
      }
      expect(faults.slice(0, 5)).toEqual([]);
      // Un mot de notre fichier que la page n'a pas ne va sur aucune ligne :
      // il n'y en a presque pas.
      expect(placed / total).toBeGreaterThan(0.995);
    });

    for (const zone of ["rashi", "tosafot"] as const) {
      it(`${slug} : les lignes de ${zone} désignent son texte, sans le répéter`, () => {
        const faults: string[] = [];
        const seen = new Set<string>();
        const cache = new Map<string, number>();
        const size = (at: number, p: number): number => {
          const key = `${at}:${p}`;
          if (!cache.has(key)) cache.set(key, commentWords(comments(zone, at)[p] ?? []).length);
          return cache.get(key)!;
        };
        let total = 0;
        for (const { amud, page } of [...pages, ...between]) {
          for (const [, , , ...runs] of page[zone]) {
            for (const [p, w, count, other] of runs) {
              const at = other ?? amud;
              if (count <= 0 || w + count > size(at, p))
                faults.push(`amoud ${amud} : ${p}, ${w}, ${count} de l'amoud ${at} n'existe pas`);
              for (let k = w; k < w + count; k++) {
                const key = `${at}:${p}:${k}`;
                if (seen.has(key)) faults.push(`amoud ${amud} : ${key} deux fois`);
                seen.add(key);
              }
            }
          }
        }
        for (const { amud } of pages)
          total += comments(zone, amud).reduce((n, list) => n + commentWords(list).length, 0);
        expect(faults.slice(0, 5)).toEqual([]);
        // Ce qui manque est ce que notre fichier porte et que la page n'imprime
        // pas : un doublon, un ajout entre crochets.
        if (total) expect(seen.size / total).toBeGreaterThan(0.93);
      });
    }
  }
});

describe("colonnes du Sefer Torah", () => {
  /** Les parachiot de la Torah au catalogue (public/texts/tanakh). */
  const PARASHIOT = Array.from({ length: 54 }, (_, k) => 264 + k);
  /** Les colonnes qui ne commencent pas par un vav : « בי"ה שמ"ו » et les deux coutumes du chin. */
  const NOT_VAV: Record<number, string> = {
    1: "בראשית",
    59: "יהודה",
    78: "הבאים",
    102: "שמר",
    132: "שני",
    184: "מה",
  };

  const parashiot = PARASHIOT.map((id) => {
    const text = read<{ fromBook: string; he: string[][] }>(`tanakh/${id}.json`);
    const raw = text.he.flat();
    return {
      id,
      book: text.fromBook,
      raw,
      verses: raw.map(scrollVerseWords),
      layout: read<ScrollLayout>(`torah-layout/${id}.json`),
    };
  });

  it("couvre toute la Torah, et rien d'autre", () => {
    expect(folders("torah-layout")).toEqual(PARASHIOT.map((id) => `${id}.json`).sort());
  });

  it("compte les mots comme le lecteur, qui lit le texte nettoyé", () => {
    for (const { id, raw, verses } of parashiot) {
      raw.forEach((verse, v) => {
        expect(verses[v].length, `paracha ${id}, verset ${v}`).toBeGreaterThan(0);
        expect(scrollVerseWords(cleanText(verse)), `paracha ${id}, verset ${v}`).toEqual(verses[v]);
      });
    }
  });

  it("donne à chaque mot une ligne, une seule", () => {
    for (const { id, layout, verses } of parashiot) {
      const columns = scrollColumns(layout, verses);
      expect(columns, `paracha ${id}`).not.toBeNull();
      const written = columns!.flatMap((c) => c.rows.flatMap((r) => r.pieces));
      const words = written.flatMap((p) => p.runs.flatMap((r) => r.words));
      expect(words, `paracha ${id}`).toEqual(verses.flat());
    }
  });

  it("tient les colonnes de quarante-deux lignes, d'un bout à l'autre du rouleau", () => {
    let column = 1;
    let line = 0;
    let previousBook = "";
    parashiot.forEach(({ id, book, layout }, n) => {
      const first = layout.columns[0];
      if (n > 0) {
        // La paracha reprend où la précédente s'arrête : dans la même ligne
        // après une setouma, sinon à la ligne suivante ; quatre lignes
        // blanches plus bas d'un livre à l'autre, une avant Haazinou.
        const shared = first.lines[0][0] === null;
        const blank = (book !== previousBook ? 4 : 0) + (id === 316 ? 1 : 0);
        const skipped = shared ? 0 : 1 + blank;
        const at = (column - 1) * SCROLL_COLUMN_LINES + line + skipped;
        expect(first.column, `paracha ${id}`).toBe(Math.floor(at / SCROLL_COLUMN_LINES) + 1);
        expect(first.from, `paracha ${id}`).toBe(at % SCROLL_COLUMN_LINES);
        if (shared) expect(parashiot[n - 1].layout.columns.at(-1)!.lines.at(-1)!.at(-1)).toBeNull();
      } else {
        expect([first.column, first.from]).toEqual([1, 0]);
      }
      layout.columns.forEach((c, k) => {
        expect(c.column, `paracha ${id}`).toBe(first.column + k);
        if (k > 0) expect(c.from, `paracha ${id}, colonne ${c.column}`).toBe(0);
        const last = k === layout.columns.length - 1;
        if (!last) expect(c.from + c.lines.length, `colonne ${c.column}`).toBe(SCROLL_COLUMN_LINES);
        else expect(c.from + c.lines.length).toBeLessThanOrEqual(SCROLL_COLUMN_LINES);
      });
      const end = layout.columns.at(-1)!;
      column = end.column;
      line = end.from + end.lines.length - 1;
      previousBook = book;
    });
    // Le rouleau finit avec sa deux cent quarante-cinquième colonne.
    expect([column, line]).toEqual([245, SCROLL_COLUMN_LINES - 1]);
  });

  it("commence chaque colonne par un vav, sauf celles que la tradition nomme", () => {
    const seen = new Set<number>();
    for (const { layout, verses } of parashiot) {
      for (const c of layout.columns) {
        const head = c.lines[0][0];
        if (c.from !== 0 || !head) continue;
        const word = verses[head[0]][head[1]];
        seen.add(c.column);
        expect(word.startsWith("ו") || NOT_VAV[c.column] === word, `colonne ${c.column}`).toBe(
          true,
        );
      }
    }
    expect(seen.size).toBe(245);
  });

  it("écrit les deux chirot comme la tradition les fixe", () => {
    const heads = (rows: ScrollRow[], piece = 0): string[] =>
      rows.map((row) => row.pieces[piece].runs[0].words[0]);
    // Az yachir : trente lignes, une pleine puis trois morceaux et deux tour à
    // tour ; une ligne blanche avant et après ; cinq lignes dessous, dont le
    // Rema donne les premiers mots (Yoré Déa 275, 6).
    const beshalach = parashiot.find((p) => p.id === 279)!;
    const rows = scrollColumns(beshalach.layout, beshalach.verses)!.find(
      (c) => c.column === 78,
    )!.rows;
    expect(rows).toHaveLength(SCROLL_COLUMN_LINES);
    expect(heads(rows.slice(0, 5))).toEqual("הבאים ביבשה יהוה מת במצרים".split(" "));
    expect(rows[5].kind).toBe("blank");
    expect(rows.slice(6, 36).map((row) => row.pieces.length)).toEqual([
      1,
      ...Array.from({ length: 29 }, (_, k) => (k % 2 ? 2 : 3)),
    ]);
    expect(heads(rows.slice(6, 36))).toEqual(
      (
        "אז לאמר ורכבו לישועה אבי שמו שלשיו אבן יהוה קמיך אפיך נזלים אויב נפשי ברוחך " +
        "אדירים כמכה פלא בחסדך קדשך אחז אדום כל ופחד יעבר קנית לשבתך ידיך בא הים"
      ).split(" "),
    );
    expect(rows[36].kind).toBe("blank");
    expect(heads(rows.slice(37))).toEqual("ותקח אחריה סוס ויצאו ויבאו".split(" "));

    // Haazinou : soixante-dix lignes en deux moitiés (Rambam, Sefer Torah 8, 4),
    // six lignes dessus, une ligne blanche de part et d'autre.
    const haazinou = parashiot.find((p) => p.id === 316)!;
    const vayelech = parashiot.find((p) => p.id === 315)!;
    const song = scrollColumns(haazinou.layout, haazinou.verses)!.flatMap((c) => c.rows);
    const halves = song.filter((row) => row.kind === "halves");
    expect(halves).toHaveLength(70);
    expect(heads(halves).slice(0, 3)).toEqual(["האזינו", "יערף", "כשעירם"]);
    expect(heads(halves, 1).slice(0, 3)).toEqual(["ותשמע", "תזל", "וכרביבים"]);
    // « ואילים » finit sa ligne : la suivante commence par « בני ».
    expect(heads(halves)[22]).toBe("בני");
    expect(song[70].kind).toBe("blank");
    const before = scrollColumns(vayelech.layout, vayelech.verses)!.at(-1)!.rows;
    expect(heads(before.slice(-6))).toEqual("ואעידה אחרי הדרך באחרית להכעיסו קהל".split(" "));
  });

  it("désigne des lettres du texte pour les grandes et les petites", () => {
    for (const { id, layout, verses } of parashiot) {
      for (const [v, w, letter] of [...layout.big, ...layout.small]) {
        expect(verses[v]?.[w]?.[letter], `paracha ${id}, lettre ${v}:${w}:${letter}`).toMatch(
          /[א-ת]/,
        );
      }
    }
  });
});
