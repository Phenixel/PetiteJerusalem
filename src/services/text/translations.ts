/**
 * The translations of the texts (docs/traductions.md).
 */
import type { TextStudyJsonEntry } from "../../models/models";
import { fetchTextResponse, readableNow } from "../offlineTextStore";
import { parseContent, readTextFile } from "./load";
import { resolveFilePath } from "./paths";
import { getTalmudChapters } from "./talmud";

// ---- Traductions -----------------------------------------------------------
//
// Les traductions vivent à part de l'hébreu (public/texts/traductions/<langue>/,
// au chemin du fichier hébreu), pour qu'un texte reste aussi léger qu'avant
// pour qui le lit en hébreu. Le registre des versions retenues, et pourquoi,
// est docs/traductions.md ; scripts/download-translations.mjs les construit.

/** Comment une traduction se cite (voir CREDITS dans download-translations). */
export interface TranslationSource {
  name: string;
  by?: string;
  year?: string;
  publisher?: string;
  /** « Public Domain », « CC-BY », « CC-BY-NC »… */
  license: string;
  licenseUrl?: string;
  /** Le texte chez Sefaria, dans cette version. */
  url: string;
  /**
   * Traduction française faite par IA depuis cette traduction anglaise
   * (data/traductions-ia/, docs/traductions.md) : le lecteur l'annonce.
   */
  ai?: boolean;
}

/** Une traduction dont une partie au moins vient d'une IA. */
export function isAiTranslation(sources: TranslationSource[] | undefined): boolean {
  return (sources ?? []).some((source) => source.ai === true);
}

/** La traduction d'un texte : ses sources, et les lignes de chaque section. */
export interface TextTranslation {
  lang: string;
  sources: TranslationSource[];
  /** Par index de section (TextSection.index), les lignes alignées sur `he`. */
  sections: Map<number, string[]>;
}

const TRANSLATION_INDEX = "/texts/traductions/index.json";

let translationIndex: Promise<Record<string, string[]>> | null = null;

/** Pour chaque fichier hébreu, les langues dans lesquelles il est traduit. */
function readTranslationIndex(): Promise<Record<string, string[]>> {
  if (!translationIndex) {
    const pending = (async () => {
      const res = await fetchTextResponse(TRANSLATION_INDEX);
      if (!res.ok) throw new Error(`Index des traductions indisponible (${res.status})`);
      return ((await res.json()) as { files?: Record<string, string[]> }).files ?? {};
    })();
    translationIndex = pending;
    // Un échec (hors ligne) ne se garde pas : on réessaiera au texte suivant.
    pending.catch(() => {
      if (translationIndex === pending) translationIndex = null;
    });
  }
  return translationIndex;
}

/**
 * The languages a Hebrew file ("/texts/rashi/264.json") is translated into,
 * or none (unreadable index). Offline, in the app, only those on the device:
 * downloaded with the book, or carried in the binary (the Tehilim). The
 * index itself ships with the app.
 */
export async function translationLangsOfPath(path: string): Promise<string[]> {
  try {
    const langs = (await readTranslationIndex())[path] ?? [];
    return langs.filter((lang) => readableNow(translationPath(path, lang)));
  } catch {
    return [];
  }
}

/** Le fichier de traduction d'un fichier hébreu (« /texts/mishna/x.json »). */
export function translationPath(hebrewPath: string, lang: string): string {
  return hebrewPath.replace(/^\/texts\//, `/texts/traductions/${lang}/`);
}

/**
 * Les langues dans lesquelles un texte se lit traduit, ou rien. Une liste
 * vide quand l'index ne se lit pas (hors ligne) : le lecteur ne propose
 * alors pas de traduction, plutôt qu'une commande qui échouerait.
 */
export async function translationLangs(textStudy: TextStudyJsonEntry): Promise<string[]> {
  try {
    return await translationLangsOfPath(resolveFilePath(textStudy));
  } catch {
    return [];
  }
}

/**
 * La traduction d'un texte dans une langue, découpée comme son hébreu : le
 * même parseContent, mené sur les deux fichiers ensemble.
 */
export async function loadTranslation(
  textStudy: TextStudyJsonEntry,
  lang: string,
): Promise<TextTranslation> {
  const path = resolveFilePath(textStudy);
  const [data, translation] = await Promise.all([
    readTextFile(path),
    readTextFile(translationPath(path, lang)),
  ]);
  const talmudChapters = String(textStudy.type) === "Talmud Bavli" ? await getTalmudChapters() : {};
  const content = parseContent(textStudy, data, talmudChapters, translation);
  const sources = (translation as { sources?: TranslationSource[] }).sources ?? [];
  return {
    lang,
    sources: Array.isArray(sources) ? sources : [],
    sections: new Map(content.sections.map((s) => [s.index, s.tr ?? []])),
  };
}
