/**
 * The commentaries: Rashi on the Torah and the Tanakh, those of the Mishna, of the
 * Choulhan Aroukh, and Rashi and Tossafot on the gemara.
 */
import type { TextStudyJsonEntry } from "../../models/models";
import { fetchCompanionResponse, fetchTextResponse } from "../offlineTextStore";
import { cleanText } from "./lines";
import { MissingTextFileError } from "./load";
import { tractateFromLink, tractateSlug } from "./paths";
import { translationLangsOfPath, translationPath, type TranslationSource } from "./translations";

// ---- Rachi sur la paracha (option du chnei mikra) -------------------------

/** Un commentaire de Rachi, dibbour hamat'hil séparé pour la mise en avant. */
export interface RashiComment {
  /** Les mots du verset commentés (en gras dans la source), parfois absents. */
  lead: string;
  text: string;
  /** La traduction du commentaire, dibbour en gras (voir richRuns), si chargée. */
  tr?: string;
  /**
   * The comment's own number, where the commentary numbers its comments (the
   * seif katan of the Mishna Berura, of the Magen Avraham...).
   */
  n?: number;
}

/** « <b>וישמע יתרו.</b> מה שמועה שמע… » → dibbour en avant, texte nettoyé. */
export function parseRashiComment(raw: string): RashiComment | null {
  const m = raw.match(/^\s*<b>([^<]*)<\/b>\s*([\s\S]*)$/);
  const lead = m ? cleanText(m[1]) : "";
  const text = cleanText(m ? m[2] : raw);
  if (!lead && !text) return null;
  return { lead, text };
}

/**
 * Le fichier Rachi d'une paracha (public/texts/rashi/<id>.json, voir
 * download-texts.mjs) → les commentaires par verset, à plat dans l'ordre de
 * lecture. Le fichier porte la même grille montées × versets que le fichier de
 * la paracha : une fois aplati, l'index d'une ligne est celui du verset dans
 * `he`, le lecteur n'a qu'à se repérer par index. Un verset sans commentaire a
 * un tableau vide.
 */
export function parseParashaRashi(
  data: { he?: unknown[] },
  translation?: { text?: unknown },
): RashiComment[][] {
  return parseCommentaryGroups(data.he, translation?.text).flat();
}

/**
 * Une grille de commentaires (groupes × lignes × commentaires), telle que
 * download-texts.mjs l'écrit : un groupe par groupe du fichier de texte
 * (chapitre, montée), une case par ligne affichée. `tr`, la traduction de
 * la grille (de même forme, voir download-translations.mjs), pose sur
 * chaque commentaire la sienne.
 */
export function parseCommentaryGroups(groups: unknown, tr?: unknown): RashiComment[][][] {
  const at = (value: unknown, i: number): unknown => (Array.isArray(value) ? value[i] : undefined);
  return (Array.isArray(groups) ? groups : []).map((group, g) =>
    (Array.isArray(group) ? group : []).map((line, l) =>
      (Array.isArray(line) ? line : [])
        .map((comment, c) => {
          const parsed = parseRashiComment(String(comment));
          const trComment = at(at(at(tr, g), l), c);
          if (parsed && typeof trComment === "string" && trComment.trim()) {
            parsed.tr = trComment.trim();
          }
          return parsed;
        })
        .filter((comment): comment is RashiComment => comment !== null),
    ),
  );
}

/**
 * Rachi sur une paracha (option du chnei mikra), voir {@link parseParashaRashi},
 * avec les sources de sa traduction quand il en a une.
 */
export async function loadParashaRashi(
  textStudy: TextStudyJsonEntry,
  lang?: string | null,
): Promise<{ lines: RashiComment[][]; sources: TranslationSource[] }> {
  const path = `/texts/rashi/${textStudy.id}.json`;
  const res = await fetchTextResponse(path);
  if (!res.ok) {
    if (res.status === 404) throw new MissingTextFileError();
    throw new Error(`Rachi non disponible (${res.status})`);
  }
  const translation = lang ? await readCommentaryTranslation(path, lang) : undefined;
  const lines = parseParashaRashi((await res.json()) as { he?: unknown[] }, translation);
  return { lines, sources: commentarySources(translation) };
}

/** A commentary's translation file: its grid (`text`) and its sources. */
interface CommentaryTranslation {
  text?: unknown;
  sources?: unknown;
}

/**
 * The translation of a commentary file in a language, or nothing. It is a
 * bonus: without it (offline, slow network, language missing), the commentary
 * is read in Hebrew as before.
 */
async function readCommentaryTranslation(
  path: string,
  lang: string,
): Promise<CommentaryTranslation | undefined> {
  const res = await fetchCompanionResponse(translationPath(path, lang), path).catch(() => null);
  if (!res?.ok) return undefined;
  return (await res.json().catch(() => undefined)) as CommentaryTranslation | undefined;
}

function commentarySources(translation: CommentaryTranslation | undefined): TranslationSource[] {
  return Array.isArray(translation?.sources) ? (translation.sources as TranslationSource[]) : [];
}

/** Chooses the translation language among those a file has, or null (none shown). */
export type CommentaryLangPicker = (available: readonly string[]) => string | null;

/** A commentary file, with its translation in the language picked, if any. */
async function readTranslatedCommentary(
  path: string,
  pickLang?: CommentaryLangPicker | null,
): Promise<{ data: Record<string, unknown>; translation?: CommentaryTranslation }> {
  const lang = pickLang ? pickLang(await translationLangsOfPath(path)) : null;
  const [data, translation] = await Promise.all([
    readCommentaryFile(path),
    lang ? readCommentaryTranslation(path, lang) : undefined,
  ]);
  return { data, translation };
}

/**
 * The translation of one commentator, in a file that holds several: its
 * `text` has one grid per translated commentator, under the same key.
 */
function translationOf(translation: CommentaryTranslation | undefined, key: string): unknown {
  const text = translation?.text;
  return text && typeof text === "object" ? (text as Record<string, unknown>)[key] : undefined;
}

/** Le psaume d'une entrée de Tehilim (« …/Psalms.23 » → 23). */
function psalmOf(textStudy: TextStudyJsonEntry): number {
  return Number(String(textStudy.link).split(".").pop()) || 1;
}

/** L'entrée du livre de Tehilim au catalogue, dont le fichier Rachi sert aux psaumes. */
const TEHILIM_BOOK_ID = 328;

async function readCommentaryFile(path: string): Promise<Record<string, unknown>> {
  const res = await fetchTextResponse(path);
  if (!res.ok) {
    if (res.status === 404) throw new MissingTextFileError();
    throw new Error(`Commentaires non disponibles (${res.status})`);
  }
  return (await res.json()) as Record<string, unknown>;
}

/**
 * Rachi sur un livre du Tanakh (public/texts/rashi/<id>.json), en groupes
 * alignés sur ceux du fichier de texte. Un psaume lu seul (corpus Tehilim)
 * prend son chapitre dans le fichier du livre de Tehilim : un seul groupe.
 *
 * With `pickLang` (the translation is on), each comment also carries its
 * translation (`tr`) in the language it picks among those the file has, and
 * `sources` says who translated it.
 */
export async function loadTanakhRashi(
  textStudy: TextStudyJsonEntry,
  pickLang?: CommentaryLangPicker | null,
): Promise<{ groups: RashiComment[][][]; sources: TranslationSource[] }> {
  const tehilim = String(textStudy.type) === "Tehilim";
  const path = `/texts/rashi/${tehilim ? TEHILIM_BOOK_ID : textStudy.id}.json`;
  const { data, translation } = await readTranslatedCommentary(path, pickLang);
  const groups = parseCommentaryGroups(data.he, translation?.text);
  return {
    groups: tehilim ? [groups[psalmOf(textStudy) - 1] ?? []] : groups,
    sources: commentarySources(translation),
  };
}

// ---- Bartenura et Tossefot Yom Tov sur la Michna ----------------------------

/** Les commentaires d'un traité de Michna, chapitre × michna × commentaires. */
export interface MishnaMeforshim {
  bartenura: RashiComment[][][];
  tosafotYomTov: RashiComment[][][];
}

/** public/texts/mishna-meforshim/<traité>.json, voir download-texts.mjs. */
export function parseMishnaMeforshim(
  data: Record<string, unknown>,
  translation?: CommentaryTranslation,
): MishnaMeforshim {
  const read = (key: keyof MishnaMeforshim) =>
    parseCommentaryGroups(data[key], translationOf(translation, key));
  return { bartenura: read("bartenura"), tosafotYomTov: read("tosafotYomTov") };
}

/** The commentaries of a tractate; `pickLang` as in {@link loadTanakhRashi}. */
export async function loadMishnaMeforshim(
  textStudy: TextStudyJsonEntry,
  pickLang?: CommentaryLangPicker | null,
): Promise<{ meforshim: MishnaMeforshim; sources: TranslationSource[] }> {
  const slug = tractateSlug(tractateFromLink(textStudy.link, true));
  const { data, translation } = await readTranslatedCommentary(
    `/texts/mishna-meforshim/${slug}.json`,
    pickLang,
  );
  return {
    meforshim: parseMishnaMeforshim(data, translation),
    sources: commentarySources(translation),
  };
}

// ---- Les commentaires du Choulhan Aroukh ------------------------------------

/** Simanim par fichier : à garder d'accord avec download-texts.mjs. */
export const HALAKHA_MEFORSHIM_CHUNK = 5;

/**
 * Les commentaires d'un siman du Choulhan Aroukh, par commentateur, séif par
 * séif (public/texts/halakha-meforshim/<id>/<tranche>.json, voir
 * download-texts.mjs). Un commentateur absent de la partie (le Chakh sur
 * Ora'h Hayim) n'y figure pas.
 */
export type HalakhaMeforshim = Record<string, RashiComment[][]>;

/**
 * A slice of commentaries → those of siman `n`, or {} if it is not there.
 * Each comment carries its number (seif katan) when the file gives it, in
 * `numbers`: one grid per commentator, aligned on its comments.
 */
export function parseHalakhaMeforshim(
  data: Record<string, unknown>,
  n: number,
  translation?: CommentaryTranslation,
): HalakhaMeforshim {
  const simanim = Array.isArray(data.simanim) ? data.simanim : [];
  const at = simanim.indexOf(n);
  if (at < 0) return {};
  const numbers =
    data.numbers && typeof data.numbers === "object"
      ? (data.numbers as Record<string, unknown>)
      : {};
  const out: HalakhaMeforshim = {};
  for (const [key, grid] of Object.entries(data)) {
    if (key === "title" || key === "simanim" || !Array.isArray(grid)) continue;
    const tr = translationOf(translation, key);
    const trSiman = Array.isArray(tr) ? (tr as unknown[])[at] : undefined;
    const seifim = parseCommentaryGroups([grid[at]], [trSiman])[0] ?? [];
    const siman = Array.isArray(numbers[key]) ? (numbers[key] as unknown[])[at] : undefined;
    // The numbers hold only when they line up comment for comment; a comment
    // whose raw text was dropped as empty would shift them, so they go.
    const rawSeifim = Array.isArray(grid[at]) ? (grid[at] as unknown[]) : [];
    seifim.forEach((comments, seif) => {
      const ns = Array.isArray(siman) ? (siman as unknown[])[seif] : undefined;
      const raw = rawSeifim[seif];
      if (!Array.isArray(ns) || !Array.isArray(raw) || ns.length !== comments.length) return;
      if (raw.length !== comments.length) return;
      comments.forEach((comment, c) => {
        const number = ns[c];
        if (typeof number === "number" && number > 0) comment.n = number;
      });
    });
    out[key] = seifim;
  }
  return out;
}

/**
 * The commentaries of siman `n` of a halakha entry; `pickLang` as in
 * {@link loadTanakhRashi}.
 */
export async function loadHalakhaMeforshim(
  textStudy: TextStudyJsonEntry,
  n: number,
  pickLang?: CommentaryLangPicker | null,
): Promise<{ meforshim: HalakhaMeforshim; sources: TranslationSource[] }> {
  const chunk = Math.floor(n / HALAKHA_MEFORSHIM_CHUNK);
  const { data, translation } = await readTranslatedCommentary(
    `/texts/halakha-meforshim/${textStudy.id}/${chunk}.json`,
    pickLang,
  );
  return {
    meforshim: parseHalakhaMeforshim(data, n, translation),
    sources: commentarySources(translation),
  };
}

// ---- Rachi et Tossafot sur la guemara (forme de la page) -------------------

/** Les commentaires d'un amoud, dans l'ordre de la page. */
export interface DafMeforshim {
  /**
   * Rachi, passage par passage (`rashi[p]` : les commentaires du passage p de
   * l'amoud, voir DafBlock.passages). En Bava Batra, le Rachbam là où Rachi
   * s'arrête : `inner` le dit.
   */
  rashi: RashiComment[][];
  tosafot: RashiComment[][];
  /**
   * Qui occupe la place de Rachi sur cet amoud : lui, ou celui qui prend son
   * relais (le Rachbam en Bava Batra, le « מפרש » en Tamid).
   */
  inner: "rashi" | "rashbam" | "mefaresh";
  /**
   * Là où le livre imprime Rachi et le Rachbam (Pessa'him, à partir de 99b) :
   * `rashbamAfter[p]` commentaires de `rashi[p]` sont de Rachi, les suivants
   * du Rachbam.
   */
  rashbamAfter?: number[];
  /** Le Ran, là où il occupe la place de Tossafot (Nedarim). */
  outer?: "ran";
  /** Tossafot, là où il n'est plus qu'en marge du livre (Nedarim) : pour le volet. */
  margin?: RashiComment[][];
}

/** Tous les commentaires d'un amoud bout à bout, pour la page du daf. */
export function flatMeforshim(m: DafMeforshim): { rashi: RashiComment[]; tosafot: RashiComment[] } {
  return { rashi: m.rashi.flat(), tosafot: m.tosafot.flat() };
}

/** Amoudim par fichier : à garder d'accord avec download-texts.mjs. */
export const MEFORSHIM_CHUNK = 20;

/**
 * Une tranche de commentaires (public/texts/talmud-meforshim/<slug>/<n>.json,
 * voir download-texts.mjs) → les commentaires par index d'amoud du traité.
 */
export function parseDafMeforshim(data: {
  from?: number;
  rashi?: unknown[];
  tosafot?: unknown[];
  rashbam?: number[];
  rashbamAfter?: Record<string, number[]>;
  outer?: string;
  margin?: unknown[];
  second?: string;
}): Map<number, DafMeforshim> {
  const byAmud = new Map<number, DafMeforshim>();
  const comments = (passage: unknown): RashiComment[] =>
    (Array.isArray(passage) ? passage : [])
      .map((c) => parseRashiComment(String(c)))
      .filter((c): c is RashiComment => c !== null);
  const passages = (amud: unknown): RashiComment[][] =>
    (Array.isArray(amud) ? amud : []).map(comments);
  const from = data.from ?? 0;
  const rashbam = new Set(data.rashbam ?? []);
  const count = Math.max(data.rashi?.length ?? 0, data.tosafot?.length ?? 0);
  for (let i = 0; i < count; i++) {
    byAmud.set(from + i, {
      rashi: passages(data.rashi?.[i]),
      tosafot: passages(data.tosafot?.[i]),
      inner: !rashbam.has(i) ? "rashi" : data.second === "mefaresh" ? "mefaresh" : "rashbam",
      ...(data.rashbamAfter?.[i] ? { rashbamAfter: data.rashbamAfter[i] } : {}),
      ...(data.outer === "ran" ? { outer: "ran" as const } : {}),
      ...(data.margin ? { margin: passages(data.margin[i]) } : {}),
    });
  }
  return byAmud;
}

/**
 * Rachi et Tossafot des amoudim demandés (index du fichier du traité). Un
 * traité sans commentaires (Chekalim) ou une tranche introuvable rend
 * des amoudim sans commentaire : la page se compose alors de la guemara seule.
 * Une autre erreur (réseau) remonte, pour que la page puisse le dire.
 */
export async function loadDafMeforshim(
  textStudy: TextStudyJsonEntry,
  amudim: number[],
): Promise<Map<number, DafMeforshim>> {
  const slug = tractateSlug(tractateFromLink(textStudy.link));
  const chunks = [...new Set(amudim.map((a) => Math.floor(a / MEFORSHIM_CHUNK)))];
  const parts = await Promise.all(
    chunks.map(async (chunk) => {
      const res = await fetchTextResponse(`/texts/talmud-meforshim/${slug}/${chunk}.json`);
      if (res.status === 404) return new Map<number, DafMeforshim>();
      if (!res.ok) throw new Error(`Commentaires non disponibles (${res.status})`);
      // Un hébergeur qui répond par la page de l'app à un fichier absent
      // (réécriture des routes) : pas de commentaires, plutôt qu'une erreur.
      const data = await res.json().catch(() => ({}));
      return parseDafMeforshim(data);
    }),
  );
  const byAmud = new Map<number, DafMeforshim>();
  for (const part of parts) for (const [amud, m] of part) byAmud.set(amud, m);
  return byAmud;
}
