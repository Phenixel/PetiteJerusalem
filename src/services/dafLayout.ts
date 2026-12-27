/**
 * Les lignes de la page de Vilna (public/texts/talmud-layout, voir
 * docs/compatibilite-textes.md et scripts/layout/vilna.py).
 *
 * Un fichier de lignes ne porte aucun mot : pour chaque ligne de la page
 * imprimée, sa boîte sur la page et la place, dans les textes qu'on a déjà,
 * des mots qu'elle porte. Ce module en fait ce que TalmudPrintedPage.vue
 * écrit : chaque ligne à sa place, avec ses mots.
 *
 * Rien ici ne touche à l'écran.
 */
import { fetchTextResponse } from "./offlineTextStore";
import { gemaraPageText } from "./pageForm";
import type { DafZone } from "./dafLinks";
import type { DafMeforshim, RashiComment } from "./textService";

/** Les boîtes se comptent en dix-millièmes de la largeur de la page. */
export const DAF_UNITS = 10000;
/** Amoudim par fichier, comme les commentaires (MEFORSHIM_CHUNK). */
export const DAF_LAYOUT_CHUNK = 20;

/**
 * Jusqu'où, avant l'amoud affiché, le relevé va chercher un commentaire que
 * nos textes rangent plus tôt que le livre (scripts/layout/vilna.py).
 */
export const DAF_LAYOUT_REACH = 6;

/**
 * Un morceau de texte sur une ligne : `[passage, mot, nombre]`, et l'amoud
 * quand ce n'est pas celui de la page (un commentaire commencé à la page
 * d'avant). Le passage est celui de Sefaria (DafBlock.passages) ; le mot se
 * compte dans le passage tel que la page l'écrit (guemara), ou dans les
 * commentaires du passage bout à bout, dibbour puis texte (Rachi, Tossafot).
 */
export type DafRun = [passage: number, word: number, count: number, amud?: number];

/**
 * Une ligne : son bord gauche, le milieu de sa hauteur et sa largeur, en
 * dix-millièmes de la largeur de la page ; puis ses morceaux de texte.
 */
export type DafLayoutLine = [x: number, y: number, width: number, ...runs: DafRun[]];

export interface DafLayoutPage {
  /** La hauteur de la page, dans la même unité. */
  height: number;
  /** L'interligne de la guemara et celui des commentaires. */
  pitch: [main: number, side: number, foot?: number];
  main: DafLayoutLine[];
  rashi: DafLayoutLine[];
  tosafot: DafLayoutLine[];
  /**
   * Le mot d'ouverture d'un traité ou d'un chapitre, que le livre écrit en
   * très grand au-dessus de la guemara : sa boîte (bord gauche, milieu,
   * largeur, hauteur des lettres) et sa place dans la guemara. Il n'est dans
   * aucune ligne de `main`.
   */
  initial?: [
    x: number,
    y: number,
    width: number,
    height: number,
    passage: number,
    word: number,
    count: number,
  ][];
  /** Les mots de la guemara que le livre écrit plus grand dans leur ligne. */
  big?: DafRun[];
  /**
   * « הדרן עלך … » : la ligne qui clôt un chapitre, que le livre écrit à
   * part, en grand, sous la guemara et sous chaque commentaire. Même forme
   * que `initial` : sa boîte et la place de ses mots ; puis, pour celle d'un
   * commentaire, sa zone (1 pour Rachi, 2 pour Tossafot) et l'amoud quand ce
   * n'est pas celui de la page. Elle n'est dans aucune ligne courante.
   */
  closing?: [
    x: number,
    y: number,
    width: number,
    height: number,
    passage: number,
    word: number,
    count: number,
    zone?: number,
    amud?: number,
  ][];
  /**
   * « הדרן עלך … » quand nos textes rangent la formule à la page d'avant ou
   * d'après : sa boîte et ses mots (les nôtres), écrits là où le livre la met.
   */
  formula?: [x: number, y: number, width: number, height: number, text: string][];
  /**
   * Le texte du livre lui-même, là où le nôtre n'a rien : une ligne ou un
   * bout de ligne de Rachi (zone 1) ou de Tossafot (zone 2) que la page
   * imprime et que nos fichiers ne portent pas. `[zone, x, y, largeur,
   * texte, dibbour]` : sa boîte comme une ligne, ses mots, et combien des
   * premiers sont du dibbour hamat'hil. Ces mots ne se relient à aucun passage.
   */
  fill?: [
    zone: number,
    x: number,
    y: number,
    width: number,
    text: string,
    lead: number,
    height?: number,
  ][];
  /**
   * Ce que le livre écrit autrement que notre texte : une abréviation
   * (« א"ר » pour « אמר רבי »), une autre leçon (« עובד כוכבים » pour
   * « נכרי »), un mot de plus ou de moins. `[zone, passage, mot, nombre,
   * texte]`, zone 0 pour la guemara, 1 pour Rachi, 2 pour Tossafot, et
   * l'amoud quand ce n'est pas celui de la page. La page écrit `texte`, le
   * texte du livre, à la place de ces mots ; ailleurs, nos mots restent
   * (là où ils disent la même chose, ou là où la lecture du livre n'est pas
   * sûre : voir book_edits dans scripts/layout/vilna.py).
   */
  short?: [
    zone: number,
    passage: number,
    word: number,
    count: number,
    text: string,
    amud?: number,
  ][];
  /**
   * The words the book sets in the square letters of a dibbour hamat'hil, for
   * a page read letter by letter (scripts/layout/exact.py): `[zone, line,
   * word, count]`, the word counted along the line as it is written. Zone 1
   * for the lines of `rashi`, 2 for those of `tosafot`, 3 for those of
   * `fill`. Without it, the dibbour is the one our texts mark.
   */
  bold?: [zone: number, line: number, word: number, count: number][];
  /**
   * The words the book sets in smaller type (a reference, an insertion of the
   * printers), counted like `bold`; zone 0 for the lines of `main`. When the
   * page has `bold`, this list is the whole of them; otherwise the words the
   * book adds between square brackets are taken for such.
   */
  note?: [zone: number, line: number, word: number, count: number][];
  /**
   * The words of a commentary the book sets larger than their line, counted
   * like `bold`: the one that opens each Tosafot, whose second line the book
   * sets in to make room for it.
   */
  large?: [zone: number, line: number, word: number, count: number][];
  /**
   * The misprints of the book that the page keeps: `[zone, line, word, printed,
   * right word]`, the word counted like `bold`. The page marks it, and the
   * right word is said under the page.
   */
  errata?: DafErratum[];
}

export type DafErratum = [zone: number, line: number, word: number, printed: string, right: string];

export interface DafLayoutChunk {
  edition: string;
  from: number;
  pages: (DafLayoutPage | null)[];
  /**
   * The pages of the book without gemara, by the index of the amud they follow
   * (Nazir 33b): their words are those of the comments of other amudim.
   */
  between?: Record<string, DafLayoutPage>;
}

/** Un mot à écrire, et d'où il vient. */
export interface DafWord {
  text: string;
  passage: number;
  /** Du dibbour hamat'hil : en lettres carrées grasses. */
  lead: boolean;
  /** Le texte du livre, écrit à la place de nos mots (une abréviation, une autre leçon). */
  short?: boolean;
  /** Un renvoi entre crochets, que le livre compose en plus petit dans la ligne. */
  note?: boolean;
  /**
   * Set larger in its line (« גמ׳ », the first word of a chapter, the one that
   * opens a Tosafot).
   */
  big?: boolean;
  /** A misprint of the book: the mark that leads to its note, under the page. */
  mark?: string;
  /** Le rang de son commentaire dans la colonne de la page (dafLinks.ts). */
  comment?: number;
}

export interface DafLine {
  zone: "main" | DafZone;
  x: number;
  y: number;
  width: number;
  words: DafWord[];
  /**
   * Hors des lignes courantes : le mot d'ouverture en très grand, ou la
   * ligne qui clôt un chapitre. `height` est alors la hauteur de ses lettres.
   */
  kind?: "initial" | "closing";
  height?: number;
}

/** The mark of the nth misprint of a page, on its word and before its note. */
export const erratumMark = (n: number): string => "*".repeat(n + 1);

/** Les mots qui annoncent la michna et la guemara, en gras sur la page. */
const HEADS = new Set(["מתני׳", "גמ׳", "מתני'", "גמ'"]);

/** Les mots d'un commentaire : son dibbour, puis son texte. */
function commentWords(comment: RashiComment): { words: string[]; lead: number } {
  const lead = comment.lead ? comment.lead.split(/\s+/).filter(Boolean) : [];
  const text = comment.text.split(/\s+/).filter(Boolean);
  return { words: [...lead, ...text], lead: leadLength(lead, text) };
}

/**
 * Le nombre de mots du dibbour hamat'hil. Le fichier le balise presque
 * toujours ; pour un Tossafot sur quatre il ne le fait pas, et le dibbour est
 * alors ce qui précède le premier point, comme sur la page.
 */
export function leadLength(lead: string[], text: string[]): number {
  if (lead.length) return lead.length;
  const stop = text.findIndex((word) => word.endsWith("."));
  return stop >= 0 && stop < 12 ? stop + 1 : 0;
}

/** Les mots des commentaires d'un amoud, passage par passage, bout à bout. */
function zoneWords(passages: RashiComment[][]): { passage: DafWord[][]; count: number } {
  let comment = 0;
  const out = passages.map((comments, passage) => {
    const words: DafWord[] = [];
    for (const c of comments) {
      const { words: all, lead } = commentWords(c);
      all.forEach((text, k) => words.push({ text, passage, lead: k < lead, comment }));
      comment++;
    }
    return words;
  });
  return { passage: out, count: comment };
}

/**
 * Les lignes d'une page, avec leurs mots. `lines` et `passages` : la guemara
 * de l'amoud (DafBlock) ; `meforshim` : les commentaires par amoud, celui de
 * la page et, s'il est chargé, celui d'avant. `null` si une place n'existe
 * pas dans la guemara : la page s'écrit alors sans ses lignes.
 */
/**
 * Les mots d'un texte du livre. Ce qui est entre crochets (« [לקמן סה:] »,
 * un renvoi ajouté par les éditeurs) y est composé en plus petit.
 */
function bookWords(text: string): { text: string; note?: boolean }[] {
  let open = false;
  return text
    .split(" ")
    .filter(Boolean)
    .map((word) => {
      const note = open || word.startsWith("[");
      if (word.includes("[")) open = true;
      if (word.includes("]")) open = false;
      return note ? { text: word, note: true } : { text: word };
    });
}

export function dafLines(
  page: DafLayoutPage,
  amud: number,
  lines: string[],
  passages: number[] | undefined,
  meforshim: Map<number, DafMeforshim> | null,
): DafLine[] | null {
  const gemara = new Map<number, string[]>();
  lines.forEach((line, k) => {
    const text = gemaraPageText([line]);
    gemara.set(passages?.[k] ?? k, text ? text.split(" ") : []);
  });
  const out: DafLine[] = [];
  const short = new Map<string, { count: number; text: string }>();
  for (const [zone, passage, word, count, text, other] of page.short ?? [])
    short.set(`${zone}:${other ?? amud}:${passage}:${word}`, { count, text });
  // The dibbour as the book marks it, when the file says so.
  const bold = page.bold && new Set<string>();
  for (const [zone, line, from, count] of page.bold ?? [])
    for (let k = from; k < from + count; k++) bold!.add(`${zone}:${line}:${k}`);
  const note = new Set<string>();
  for (const [zone, line, from, count] of page.note ?? [])
    for (let k = from; k < from + count; k++) note.add(`${zone}:${line}:${k}`);
  const large = new Set<string>();
  for (const [zone, line, from, count] of page.large ?? [])
    for (let k = from; k < from + count; k++) large.add(`${zone}:${line}:${k}`);
  const marks = new Map(
    (page.errata ?? []).map(([zone, line, word], n) => [`${zone}:${line}:${word}`, erratumMark(n)]),
  );
  const asBook = (zone: number, line: number, words: DafWord[]): DafWord[] =>
    words.map((word, k) => {
      const at = `${zone}:${line}:${k}`;
      const mark = marks.get(at);
      if (!bold) return mark ? { ...word, mark } : word;
      return {
        ...word,
        lead: bold.has(at),
        note: note.has(at) || undefined,
        big: word.big || large.has(at) || undefined,
        ...(mark ? { mark } : {}),
      };
    });
  const big = new Set<string>();
  for (const [passage, from, count] of page.big ?? [])
    for (let k = from; k < from + count; k++) big.add(`${passage}:${k}`);
  const gemaraWords = (runs: DafRun[]): DafWord[] | null => {
    const words: DafWord[] = [];
    for (const [passage, from, count] of runs) {
      const source = gemara.get(passage);
      if (!source || from + count > source.length) return null;
      for (let k = from; k < from + count; k++) {
        const brief = short.get(`0:${amud}:${passage}:${k}`);
        if (brief && k + brief.count <= from + count) {
          for (const piece of bookWords(brief.text))
            words.push({ ...piece, passage, lead: false, short: true });
          k += brief.count - 1;
          continue;
        }
        const word: DafWord = { text: source[k], passage, lead: false };
        if (big.has(`${passage}:${k}`) || HEADS.has(source[k])) word.big = true;
        words.push(word);
      }
    }
    return words;
  };
  for (const [x, y, width, height, passage, word, count] of page.initial ?? []) {
    const words = gemaraWords([[passage, word, count]]);
    if (!words) return null;
    out.push({ zone: "main", kind: "initial", x, y, width, height, words });
  }
  for (const [n, [x, y, width, ...runs]] of page.main.entries()) {
    const words = gemaraWords(runs);
    if (!words) return null;
    out.push({ zone: "main", x, y, width, words: asBook(0, n, words) });
  }
  for (const [x, y, width, height, passage, word, count, zone] of page.closing ?? []) {
    if (zone) continue;
    const words = gemaraWords([[passage, word, count]]);
    if (!words) return null;
    out.push({ zone: "main", kind: "closing", x, y, width, height, words });
  }
  // Les commentaires : ceux de la page, et ceux d'une autre que cite une ligne.
  const cache = new Map<string, DafWord[][]>();
  const wordsOf = (zone: DafZone, at: number): DafWord[][] | null => {
    const key = `${zone}:${at}`;
    if (!cache.has(key)) {
      const m = meforshim?.get(at);
      if (!m) return null;
      cache.set(key, zoneWords(m[zone]).passage);
    }
    return cache.get(key)!;
  };
  for (const zone of ["rashi", "tosafot"] as const) {
    if (!meforshim?.get(amud)) continue;
    for (const [n, [x, y, width, ...runs]] of page[zone].entries()) {
      const words: DafWord[] = [];
      for (const [passage, from, count, other] of runs) {
        const source = wordsOf(zone, other ?? amud)?.[passage];
        // Un commentaire d'une page qu'on n'a pas : la ligne s'écrit sans lui.
        if (!source) continue;
        const end = Math.min(from + count, source.length);
        for (let k = from; k < end; k++) {
          const at = other ?? amud;
          const brief = short.get(`${zone === "rashi" ? 1 : 2}:${at}:${passage}:${k}`);
          // Le texte du livre garde la place du mot qu'il remplace (son
          // passage, son commentaire, son dibbour), mot par mot.
          const pieces: DafWord[] =
            brief && k + brief.count <= end
              ? bookWords(brief.text).map((piece, i) => ({
                  ...source[k],
                  ...piece,
                  lead: source[k].lead && i === 0,
                  short: true,
                }))
              : [source[k]];
          if (brief && k + brief.count <= end) k += brief.count - 1;
          // Un mot d'une autre page ne se relie pas aux passages de celle-ci.
          for (const word of pieces)
            words.push(other === undefined ? word : { ...word, passage: -1, comment: -1 });
        }
      }
      out.push({ zone, x, y, width, words: asBook(zone === "rashi" ? 1 : 2, n, words) });
    }
  }
  // La clôture sous Rachi et sous Tossafot, écrite à part comme sous la guemara.
  for (const [x, y, width, height, passage, word, count, z, other] of page.closing ?? []) {
    if (!z) continue;
    // Zone 3 : sous un commentaire qui ne la porte pas, avec les mots de la guemara.
    if (z === 3) {
      const words = gemaraWords([[passage, word, count]]);
      if (words)
        out.push({
          zone: "main",
          kind: "closing",
          x,
          y,
          width,
          height,
          words: words.map((w) => ({ ...w, passage: -1 })),
        });
      continue;
    }
    const zone = z === 1 ? "rashi" : "tosafot";
    const source = wordsOf(zone, other ?? amud)?.[passage];
    if (!source) continue;
    const words = source
      .slice(word, word + count)
      .map((w) => ({ text: w.text, lead: false, passage: -1 }));
    if (words.length) out.push({ zone, kind: "closing", x, y, width, height, words });
  }
  for (const [n, [z, x, y, width, text, lead, height]] of (page.fill ?? []).entries()) {
    const words = asBook(
      3,
      n,
      text
        .split(" ")
        .filter(Boolean)
        .map((word, k) => ({ text: word, lead: k < lead, passage: -1 })),
    );
    // Une hauteur : le bloc du pied de page, dans un corps plus petit.
    if (words.length)
      out.push({
        zone: z === 1 ? "rashi" : "tosafot",
        x,
        y,
        width,
        words,
        ...(height ? { height } : {}),
      });
  }
  for (const [x, y, width, height, text] of page.formula ?? []) {
    const words = text.split(" ").map((word) => ({ text: word, lead: false, passage: -1 }));
    out.push({ zone: "main", kind: "closing", x, y, width, height, words });
  }
  // The book ends « הדרן עלך … » without a stop, our text often with one.
  for (const line of out) {
    if (line.kind !== "closing") continue;
    line.words = line.words.map((word, k) =>
      k < line.words.length - 1 ? word : { ...word, text: word.text.replace(/[.:]$/, "") },
    );
  }
  return out;
}

// ---- Le fichier --------------------------------------------------------------

const chunks = new Map<string, Promise<DafLayoutChunk | null>>();

/**
 * Les lignes d'un amoud (son index dans le fichier du traité), ou `null` :
 * pas de fichier pour ce traité, pas de réseau. La page se compose alors à
 * notre façon (TalmudPage.vue).
 */
export async function loadDafLayout(slug: string, amud: number): Promise<DafLayoutPage | null> {
  const chunk = await loadChunk(slug, amud);
  return chunk?.pages[amud - chunk.from] ?? null;
}

/** The page without gemara that follows an amud (Nazir 33b), or null. */
export async function loadDafLayoutAfter(
  slug: string,
  amud: number,
): Promise<DafLayoutPage | null> {
  return (await loadChunk(slug, amud))?.between?.[amud] ?? null;
}

function loadChunk(slug: string, amud: number): Promise<DafLayoutChunk | null> {
  const n = Math.floor(amud / DAF_LAYOUT_CHUNK);
  const key = `${slug}/${n}`;
  let pending = chunks.get(key);
  if (!pending) {
    pending = fetchTextResponse(`/texts/talmud-layout/${key}.json`)
      .then(async (res) => (res.ok ? ((await res.json()) as DafLayoutChunk) : null))
      .catch(() => null)
      .then((chunk) => {
        if (!chunk) chunks.delete(key);
        return chunk;
      });
    chunks.set(key, pending);
  }
  return pending;
}
