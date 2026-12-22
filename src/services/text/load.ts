/**
 * Reading a text: its file, kept in memory for a while, and its content.
 */
import type { TextStudyJsonEntry } from "../../models/models";
import { fetchTextResponse } from "../offlineTextStore";
import type { TextContent } from "./model";
import { resolveFilePath } from "./paths";
import { chaptersToSections, loadHalakha, loadMoussar, loadTanakh, loadTehilim } from "./study";
import { getTalmudChapters, parseTalmud, type TalmudChapter } from "./talmud";
import { loadTefila, type TefilaFileBlock } from "./tefila";

/** Thrown when the text file is not available locally yet (404). */
export class MissingTextFileError extends Error {
  readonly isMissing = true;
  constructor() {
    super("MISSING_FILE");
    this.name = "MissingTextFileError";
  }
}

/**
 * Pure parse of an already-loaded text file into ready-to-read sections.
 * Shared by the runtime reader (via {@link loadText}) and the SEO prerender
 * (which reads the files from disk), so both produce identical content.
 * `talmudChapters` is only needed for the Talmud (chapter → daf-range map).
 */
export function parseContent(
  textStudy: TextStudyJsonEntry,
  data: unknown,
  talmudChapters: Record<string, TalmudChapter[]> = {},
  translation?: unknown,
): TextContent {
  // Le `text` d'un fichier de traduction a la forme de l'hébreu qu'il
  // traduit (voir scripts/download-translations.mjs) : chaque lecteur le
  // parcourt avec son hébreu.
  const tr = (translation as { text?: unknown } | undefined)?.text;
  const trList = Array.isArray(tr) ? tr : undefined;
  switch (String(textStudy.type)) {
    case "Tehilim":
      return loadTehilim(
        textStudy,
        data as Record<string, { he?: unknown }>,
        tr && typeof tr === "object" && !Array.isArray(tr)
          ? (tr as Record<string, unknown>)
          : undefined,
      );
    case "Mishna": {
      const d = data as { title?: string; he?: unknown[] };
      return {
        title: d.title ?? textStudy.name,
        type: "Mishna",
        sections: chaptersToSections(d.he ?? [], trList),
      };
    }
    case "Talmud Bavli":
      return parseTalmud(
        textStudy,
        data as { title?: string; he?: unknown[] },
        talmudChapters,
        trList,
      );
    case "Tanakh":
      return loadTanakh(textStudy, data as { title?: string; he?: unknown[] }, trList);
    case "Moadim":
    case "Brahot":
    case "Sidour":
      return loadTefila(textStudy, data as { title?: string; blocks?: TefilaFileBlock[] });
    case "Moussar":
      return loadMoussar(textStudy, data as { title?: string; sections?: unknown }, trList);
    case "Halakha":
      return loadHalakha(textStudy, data as { title?: string; sections?: unknown }, trList);
    default:
      throw new Error(`Type non supporté : ${textStudy.type}`);
  }
}

/**
 * Les quatre derniers fichiers lus, déjà parsés. Les 150 psaumes vivent dans
 * un seul `tehilim.json` (1,2 Mo) : le Tehilim du jour (jusqu'à neuf psaumes)
 * le relisait et le reparsait une fois par psaume, et le lecteur à chaque
 * psaume suivant. Un texte lu avec sa traduction en tient deux (l'hébreu et
 * la traduction), d'où la place pour deux textes. `parseContent` ne modifie
 * pas ces données : elles se partagent.
 */
const FILE_CACHE_SIZE = 4;

const fileCache = new Map<string, Promise<unknown>>();

export function readTextFile(path: string): Promise<unknown> {
  const cached = fileCache.get(path);
  if (cached) {
    // Le plus récent en dernier : c'est le plus ancien qui sort.
    fileCache.delete(path);
    fileCache.set(path, cached);
    return cached;
  }
  const pending = (async () => {
    // Copie locale (téléchargement hors ligne) d'abord, réseau sinon.
    const res = await fetchTextResponse(path);
    if (!res.ok) {
      if (res.status === 404) throw new MissingTextFileError();
      throw new Error(`Texte non disponible (${res.status})`);
    }
    return res.json();
  })();
  fileCache.set(path, pending);
  while (fileCache.size > FILE_CACHE_SIZE) {
    fileCache.delete(fileCache.keys().next().value as string);
  }
  // Un échec ne se garde pas : l'essai suivant relit le fichier.
  pending.catch(() => {
    if (fileCache.get(path) === pending) fileCache.delete(path);
  });
  return pending;
}

/** The limits of the chapters, which only the Talmud keeps in a file apart. */
function chaptersFor(textStudy: TextStudyJsonEntry): Promise<Record<string, TalmudChapter[]>> {
  return String(textStudy.type) === "Talmud Bavli" ? getTalmudChapters() : Promise.resolve({});
}

export async function loadText(textStudy: TextStudyJsonEntry): Promise<TextContent> {
  const [data, talmudChapters] = await Promise.all([
    readTextFile(resolveFilePath(textStudy)),
    chaptersFor(textStudy),
  ]);
  return parseContent(textStudy, data, talmudChapters);
}

/** Asks for the files of a text about to be read, without waiting for them. */
export function warmText(textStudy: TextStudyJsonEntry): void {
  // The reader asks again, and says what went wrong.
  readTextFile(resolveFilePath(textStudy)).catch(() => {});
  chaptersFor(textStudy).catch(() => {});
}
