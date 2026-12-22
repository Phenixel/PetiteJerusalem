/**
 * The texts of prayer (Sidour, Moadim, Brahot): their own files, their own blocks.
 */
import type { TextStudyJsonEntry } from "../../models/models";
import { cleanHebrew } from "./lines";
import type {
  Halakha,
  Rubric,
  TextBlock,
  TextChoice,
  TextContent,
  TextDay,
  TextLink,
  TextParagraph,
  TextRun,
} from "./model";
import { buildSection } from "./study";

/**
 * Format des fichiers de tefila (public/texts/tefila/*) : une suite de blocs,
 * chacun avec ses lignes, un titre facultatif (séparations des Sli'hot,
 * bénédictions de la brakha a'harona) et une occasion facultative, `when`
 * pour les ajouts qui ne se disent qu'à certaines dates (voir TextBlock.when),
 * `fold` pour ceux qui restent disponibles toute l'année dans un encadré
 * replié (voir TextBlock.fold).
 *
 * Une ligne est soit de l'hébreu brut, soit un paragraphe détaillé :
 *
 *   {
 *     "rubric": { "fr": "…", "en": "…", "he": "…" },   // didascalie au-dessus
 *     "he": ["hébreu", { "b": "réponse de l'assemblée" },
 *            { "r": { "fr": "…", "en": "…", "he": "…" } }, "suite"],
 *     "repeat": 2,                                      // se dit deux fois
 *     "lead": true,                                     // ouvre une strophe
 *     "tight": true                                     // continue le passage
 *   }
 *
 * `he` accepte aussi une simple chaîne. Les didascalies ne comptent pas dans
 * le texte hébreu de la ligne : les marque-pages, la translittération et le
 * repérage des versets ne voient que ce qui se lit.
 *
 * Une ligne et chaque fragment objet acceptent un `when` : l'occasion du
 * calendrier sans laquelle ils ne s'affichent pas (les fêtes du Mé'ein
 * chaloch, מגדול les jours de Moussaf). Le fragment `v` porte le texte
 * affecté par une didascalie, mis en couleur (voir TextRun.accent).
 */
interface TefilaRun {
  /** Hébreu mis en avant (ce que reprend l'assemblée). */
  b?: string;
  /** Didascalie insérée dans le fil du texte. */
  r?: Rubric;
  /** Texte affecté par une didascalie, à la couleur du thème. */
  v?: string;
  /** Hébreu ordinaire, sous forme d'objet pour porter un `when`. */
  he?: string;
  /** Occasion sans laquelle le fragment ne s'affiche pas. */
  when?: string;
  /** Occasion qui retire le fragment (voir saidOn). */
  unless?: string;
  /** Didascalie des na'anou'im : elle porte le cadran des six côtés. */
  naanouim?: boolean;
}

interface TefilaFileLine {
  rubric?: Rubric;
  he?: string | (string | TefilaRun)[];
  repeat?: number;
  repeatFolded?: boolean;
  muted?: boolean;
  folded?: boolean;
  lead?: boolean;
  tight?: boolean;
  when?: string;
  unless?: string;
  klaf?: string;
}

export interface TefilaFileBlock {
  label?: string;
  labelText?: Rubric;
  when?: string;
  unless?: string;
  fold?: string;
  variants?: boolean;
  choice?: TextChoice;
  numbered?: boolean;
  plain?: boolean;
  zman?: string;
  /** Une halakha, ou plusieurs, chacune avec son `when` éventuel. */
  halakha?: Halakha | Halakha[];
  kotel?: boolean;
  hazara?: boolean;
  mirror?: boolean;
  naanouim?: boolean;
  moon?: boolean;
  torahWeekly?: boolean;
  /** Le repère du bloc, quand un renvoi d'un autre texte y mène. */
  anchor?: string;
  link?: TextLink;
  lines?: (string | TefilaFileLine)[];
}

/** Une didascalie complète, dans les trois langues. */
function isRubric(value: unknown): value is Rubric {
  if (typeof value !== "object" || value === null) return false;
  const rubric = value as Record<string, unknown>;
  return ["fr", "en", "he"].every((lang) => typeof rubric[lang] === "string");
}

/**
 * Un renvoi du fichier, ou rien : une copie abîmée ou venue d'une autre
 * version ne doit pas poser de lien qui ne mène nulle part.
 */
function parseLink(raw: unknown): TextLink | null {
  if (typeof raw !== "object" || raw === null) return null;
  const { corpus, slug, anchor, label } = raw as Record<string, unknown>;
  if (typeof corpus !== "string" || typeof slug !== "string" || !isRubric(label)) return null;
  return { corpus, slug, label, ...(typeof anchor === "string" ? { anchor } : {}) };
}

/** Les jours d'un fichier (voir TextDay), ceux qui sont bien formés. */
function parseDays(raw: unknown): TextDay[] {
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((day: unknown) => {
    if (typeof day !== "object" || day === null) return [];
    const { when, unless, label } = day as Record<string, unknown>;
    if (typeof when !== "string" || !isRubric(label)) return [];
    return [{ when, label, ...(typeof unless === "string" ? { unless } : {}) }];
  });
}

/** Un paragraphe du fichier → ses fragments, ou null si rien ne se lit. */
function parseTefilaLine(raw: string | TefilaFileLine): TextParagraph | null {
  if (typeof raw === "string") {
    const text = cleanHebrew(raw);
    return text ? { runs: [{ kind: "he", text }] } : null;
  }
  const parts = Array.isArray(raw.he) ? raw.he : raw.he ? [raw.he] : [];
  const runs: TextRun[] = [];
  for (const part of parts) {
    if (typeof part === "string") {
      const text = cleanHebrew(part);
      if (text) runs.push({ kind: "he", text });
      continue;
    }
    const when = {
      ...(part.when ? { when: part.when } : {}),
      ...(part.unless ? { unless: part.unless } : {}),
    };
    if (part.b) {
      const text = cleanHebrew(part.b);
      if (text) runs.push({ kind: "he", text, strong: true, ...when });
    } else if (part.v) {
      const text = cleanHebrew(part.v);
      if (text) runs.push({ kind: "he", text, accent: true, ...when });
    } else if (part.he) {
      const text = cleanHebrew(part.he);
      if (text) runs.push({ kind: "he", text, ...when });
    } else if (part.r) {
      runs.push({
        kind: "rubric",
        rubric: part.r,
        ...when,
        ...(part.naanouim ? { naanouim: true } : {}),
      });
    }
  }
  if (!runs.some((run) => run.kind === "he")) return null;
  const paragraph: TextParagraph = { runs };
  if (raw.rubric) paragraph.rubric = raw.rubric;
  if (raw.repeat && raw.repeat > 1) paragraph.repeat = raw.repeat;
  if (paragraph.repeat && raw.repeatFolded) paragraph.repeatFolded = true;
  if (raw.muted) paragraph.muted = true;
  if (raw.folded && paragraph.rubric) paragraph.folded = true;
  if (raw.lead) paragraph.lead = true;
  if (raw.tight) paragraph.tight = true;
  if (raw.when) paragraph.when = raw.when;
  if (raw.unless) paragraph.unless = raw.unless;
  // Un fichier peut porter un nom de parchemin que ce lecteur ne connaît pas
  // (copie hors ligne d'une version ultérieure) : il n'ouvre alors rien.
  if (raw.klaf === "ketoret" || raw.klaf === "menora") paragraph.klaf = raw.klaf;
  return paragraph;
}

/** Le texte hébreu d'un paragraphe, didascalies exclues. */
function paragraphText(paragraph: TextParagraph): string {
  return paragraph.runs
    .filter((run): run is Extract<TextRun, { kind: "he" }> => run.kind === "he")
    .map((run) => run.text)
    .join(" ");
}

/**
 * Les blocs bruts d'un fichier de tefila → les blocs prêts à rendre du
 * lecteur. Partagé par les textes de tefila de la bibliothèque et par les
 * passages qui encadrent une lecture (voir encadrementService) : les deux
 * s'écrivent dans le même format et se rendent par le même LiturgyText.
 */
export function parseTefilaBlocks(rawBlocks: unknown): TextBlock[] {
  const blocks: TextBlock[] = [];
  let offset = 0;
  // Le type d'un fichier n'est qu'une promesse de compilation : un fichier
  // abîmé, ou une copie hors ligne d'une version antérieure, doit donner un
  // bloc vide plutôt que faire échouer le chargement du texte entier.
  const rawList = (Array.isArray(rawBlocks) ? rawBlocks : []) as TefilaFileBlock[];
  rawList.forEach((raw, index) => {
    const paragraphs = (Array.isArray(raw?.lines) ? raw.lines : [])
      .map(parseTefilaLine)
      .filter((p): p is TextParagraph => p !== null);
    // Les marqueurs (horaire, Torah de la semaine) n'ont pas de texte à eux :
    // ils passent quand même, c'est le lecteur qui les remplit. L'option d'un
    // choix peut être vide elle aussi : « pas de haftara » est un choix. Un
    // renvoi aussi se suffit (la fin des Hochanot n'est que le chemin du
    // retour à Cha'harit), et des halakhot (les dinim en tête des Hochanot).
    const link = parseLink(raw?.link);
    const bare = !raw?.zman && !raw?.torahWeekly && !raw?.choice && !link && !raw?.halakha;
    if (paragraphs.length === 0 && bare) return;
    const block: TextBlock = {
      label: raw.label ?? "",
      lines: paragraphs.map(paragraphText),
      offset,
      // Le rang du bloc dans le fichier : unique, là où l'offset d'un
      // marqueur vide est celui du bloc suivant. Un bloc où mène un renvoi
      // porte son propre nom, qui ne bouge pas quand l'office s'allonge.
      anchor: typeof raw.anchor === "string" ? raw.anchor : `b${index}`,
      paragraphs,
    };
    if (link) block.link = link;
    if (raw.labelText) block.labelText = raw.labelText;
    if (raw.when) block.when = raw.when;
    if (raw.unless) block.unless = raw.unless;
    if (raw.fold) block.fold = raw.fold;
    if (raw.variants) block.variants = true;
    if (raw.choice) block.choice = raw.choice;
    if (raw.numbered) block.numbered = true;
    if (raw.plain) block.plain = true;
    if (raw.zman) block.zman = raw.zman;
    if (raw.halakha) block.halakhot = Array.isArray(raw.halakha) ? raw.halakha : [raw.halakha];
    if (raw.kotel) block.kotel = true;
    if (raw.hazara) block.hazara = true;
    if (raw.naanouim) block.naanouim = true;
    if (raw.mirror) block.mirror = true;
    if (raw.moon) block.moon = true;
    if (raw.torahWeekly) block.torahWeekly = true;
    blocks.push(block);
    offset += block.lines.length;
  });
  return blocks;
}

export function loadTefila(
  textStudy: TextStudyJsonEntry,
  data: { title?: string; blocks?: TefilaFileBlock[]; days?: unknown },
): TextContent {
  const blocks = parseTefilaBlocks(data.blocks);
  const section = buildSection(
    1,
    textStudy.name,
    blocks.flatMap((b) => b.lines),
  );
  // Toujours des blocs, même seul : c'est là que vit la mise en forme
  // (didascalies, réponses de l'assemblée, répétitions).
  section.blocks = blocks;
  const days = parseDays(data.days);
  if (days.length > 0) section.days = days;
  return { title: data.title ?? textStudy.name, type: String(textStudy.type), sections: [section] };
}
