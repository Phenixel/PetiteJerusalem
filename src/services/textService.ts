import { TORAH_VERSES_PER_CHAPTER } from "../content/torahChapters";
import type { TextStudyJsonEntry } from "../models/models";
import { formatNumberWithHebrew } from "./hebrewNumerals";
import { fetchTextResponse, readableNow } from "./offlineTextStore";
import { parashaMark, type ParashaMark } from "./pageForm";
import { markQamatsQatan } from "./qamatsQatan";

/**
 * Loads the locally-stored texts under `public/texts/`.
 *
 * Files come from the public Sefaria dataset and are served as static assets, with no
 * external network call. This service turns a study text ({@link TextStudyJsonEntry})
 * into ready-to-read sections.
 */

/** Talmud: a daf side (e.g. "2a") with its lines, for continuous display with daf markers. */
export interface DafBlock {
  /**
   * Le daf, vide pour un traité qui n'en a pas : Shekalim (Talmud de
   * Jérusalem), Middot et Kinnim (la Michna seule) se rangent par chapitre,
   * et l'on n'y invente pas de daf.
   */
  daf: string;
  lines: string[];
  /**
   * L'index de l'amoud dans le fichier du traité (0 = le premier amoud du
   * fichier), celui des commentaires de la page (voir loadDafMeforshim).
   */
  amud?: number;
  /**
   * Le passage source de chaque ligne dans l'amoud (Sefaria compte aussi les
   * passages vides, que `lines` saute) : l'index des commentaires d'un passage.
   */
  passages?: number[];
}

/**
 * Les lignes d'un amoud (passages de Sefaria), avec l'index de chacune parmi
 * les passages de l'amoud : un passage vide n'est pas une ligne, mais il garde
 * sa place dans la numérotation des commentaires.
 */
function amudLines(amud: unknown): { lines: string[]; passages: number[] } {
  if (!Array.isArray(amud)) {
    const lines = normalizeLines(amud);
    return { lines, passages: lines.map(() => 0) };
  }
  const lines: string[] = [];
  const passages: number[] = [];
  amud.forEach((passage, p) => {
    const line = normalizeLines(passage).join(" ");
    if (!line) return;
    lines.push(line);
    passages.push(p);
  });
  return { lines, passages };
}

/**
 * Ce qu'un titre de section ou de bloc dit de sa place dans le texte, sous
 * forme structurée : la vue l'écrit dans la langue du lecteur (voir
 * textReading.labels), le prérendu SEO garde le libellé français (`label`).
 */
export type SectionHeading =
  | { kind: "chapter"; n: number }
  | { kind: "daf"; daf: string }
  | { kind: "chapterDaf"; n: number; from: string; to: string }
  /** Une strophe du psaume 119 : sa lettre, et son nom en lettres latines. */
  | { kind: "letter"; letter: string; name: string }
  /** Moussar : l'introduction (hakdama) d'une porte de 'Hovot Halévavot, section 0. */
  | { kind: "introduction" }
  /** Moussar : un sujet du Pélé Yoets, son numéro dans le livre et son nom hébreu. */
  | { kind: "topic"; n: number; title: string }
  /**
   * Halakha : un siman du Choulhan Aroukh ou du Kitsour, son numéro dans le
   * livre et son intitulé hébreu (vide quand la source n'en donne pas).
   */
  | { kind: "siman"; n: number; title: string };

/**
 * Didascalie : la consigne de lecture qui accompagne un texte de tefila
 * (« le chalia'h tsibour dit », « à Roch Hodech on ajoute »…). Portée par le
 * fichier plutôt que par les locales : c'est du contenu, pas de l'interface,
 * mais donnée dans les trois langues, pour être lue dans celle du lecteur.
 */
export interface Rubric {
  fr: string;
  en: string;
  he: string;
}

/**
 * Une didascalie dans la langue du lecteur, le français en dernier recours :
 * c'est la langue dans laquelle toutes sont écrites d'abord.
 */
export function rubricText(rubric: Rubric, locale: string): string {
  return rubric[locale as keyof Rubric] || rubric.fr;
}

/**
 * Une halakha qui accompagne un passage (« en cas d'oubli, on reprend… »),
 * dans les trois langues. Avec un `when`, elle ne s'affiche que les jours où
 * elle sert : la règle de Hamélekh hakadoch n'a rien à dire hors des dix
 * jours de techouva.
 */
export interface Halakha extends Rubric {
  when?: string;
  /** L'occasion qui la retire, quand c'est l'exception qui se nomme le mieux. */
  unless?: string;
}

/**
 * Fragment d'un paragraphe : de l'hébreu, mis en avant (`strong`) pour ce que
 * reprend l'assemblée, ou une didascalie glissée dans le fil du texte.
 */
export type TextRun =
  | {
      kind: "he";
      text: string;
      strong?: boolean;
      /**
       * Ce que le jour ajoute ou change dans le fil du texte (« Hamélekh
       * hakadoch » aux dix jours de techouva, מגדול les jours de Moussaf) :
       * à la couleur du thème quand un `when` le pose au jour dit, pour qu'on
       * voie d'un coup d'œil ce qui se dit aujourd'hui et pas les autres
       * jours ; en gris quand l'application ne peut pas trancher (en Terre
       * d'Israël, à dix convives), une possibilité signalée sans être imposée.
       */
      accent?: boolean;
      /** Fragment qui ne se dit qu'à cette occasion (voir TextBlock.when). */
      when?: string;
      /** Fragment que cette occasion retire (voir TextBlock.unless). */
      unless?: string;
    }
  | {
      kind: "rubric";
      rubric: Rubric;
      when?: string;
      unless?: string;
      /**
       * Souccot : la didascalie dit où agiter le loulav (les « Hodou » et
       * « Ana » du Hallel). Le lecteur pose à côté d'elle le cadran des six
       * côtés, comme au titre des brahot du loulav (TextBlock.naanouim).
       */
      naanouim?: boolean;
    };

/**
 * Une condition tient-elle parmi les occasions du jour ?
 *
 * `when` est une clé d'occasion (voir dailyCycles.activeOccasions) ; `unless`
 * est l'occasion qui retire le passage, et l'emporte sur `when`. Chacune
 * accepte plusieurs clés séparées par `|`, dont une seule suffit, et la
 * négation `!`. Sans condition, le passage se dit toujours.
 *
 * C'est la seule règle qui décide de ce qui se lit un jour donné : les blocs,
 * les paragraphes, les fragments et les halakhot la suivent tous.
 *
 * Les deux champs ne sont pas interchangeables : les fichiers servis par le
 * site sont lus par des versions plus anciennes de l'application, qui ne
 * savent d'une condition que ce que leur code sait déjà (voir
 * docs/compatibilite-textes.md). Ce qu'elles ne comprennent pas d'un `when`,
 * elles le masquent : c'est un passage qui manque au milieu d'une prière.
 * Un champ qu'elles ignorent, elles l'affichent. `when` ne porte donc qu'une
 * clé simple, que les versions publiées connaissent déjà ; ce qui affine un
 * passage qui existait, l'exception comme la négation, passe par `unless`.
 */
export function saidOn(when: string | undefined, occasions: Set<string>, unless?: string): boolean {
  const holds = (condition: string): boolean =>
    condition.split("|").some((alternative) => {
      const key = alternative.trim();
      return key.startsWith("!") ? !occasions.has(key.slice(1)) : occasions.has(key);
    });
  if (unless && holds(unless)) return false;
  return !when || holds(when);
}

/**
 * Le jour que le calendrier fait lire dans un texte à jours (voir TextDay) :
 * le premier qui tient parmi les occasions, à défaut aucun (hors de la fête).
 */
export function calendarDay(days: TextDay[], occasions: Set<string>): TextDay | null {
  return days.find((day) => saidOn(day.when, occasions, day.unless)) ?? null;
}

/**
 * Les occasions sous lesquelles se lit un jour donné d'un texte à jours : les
 * clés de tous ses jours retirées, la sienne posée. Le reste du calendrier ne
 * bouge pas (le renvoi vers Cha'harit suit toujours le jour réel).
 */
export function occasionsForDay(
  occasions: Set<string>,
  days: TextDay[],
  day: TextDay,
): Set<string> {
  const keys = new Set(days.map((d) => d.when));
  const out = new Set([...occasions].filter((key) => !keys.has(key)));
  out.add(day.when);
  return out;
}

/**
 * Sidour : les parchemins que le lecteur peut ouvrir depuis le fil du texte
 * (voir KlafViewer.vue) : le pitoum haketoret tel qu'un sofer l'écrit, le
 * psaume 67 (Lamnatséa'h binguinot) écrit en forme de menora.
 */
export type KlafKind = "ketoret" | "menora";

/**
 * Tefila : un paragraphe du texte, avec sa didascalie et ses mises en avant.
 * Un paragraphe = une ligne de {@link TextBlock.lines} (même index), pour que
 * les marque-pages et la translittération continuent de raisonner en lignes.
 */
export interface TextParagraph {
  /** Didascalie affichée au-dessus du paragraphe. */
  rubric?: Rubric;
  runs: TextRun[];
  /** Passage qui se dit plusieurs fois : affiché autant de fois. */
  repeat?: number;
  /**
   * The repeated passage is written once, with a "read it N times" button
   * under it that shows the other copies (Yochev besseter at Hanukkah).
   */
  repeatFolded?: boolean;
  /**
   * Passage qu'on ne dit pas toujours (« certains disent », ajout d'une
   * occasion) : affiché en retrait, pour que le fil principal reste net.
   */
  muted?: boolean;
  /**
   * A passage that only some say (the « certains ajoutent » of the 'Amida)
   * is folded under its rubric: the rubric stays in the flow and opens it,
   * so the prayer reads straight on for those who don't say it. Only a
   * paragraph with a rubric folds: without one, nothing would say what is
   * hidden there.
   */
  folded?: boolean;
  /**
   * Ouvre une strophe : l'invocation qui se dit une fois pour les demandes
   * qui la suivent (« Élohénou chébachamayim », puis les demandes d'une même
   * lettre de l'acrostiche). C'est le blanc au-dessus d'elle qui groupe.
   */
  lead?: boolean;
  /**
   * Ligne d'un passage d'un seul tenant : on va à la ligne là où le siddour y
   * va, mais sans le blanc qui sépare deux paragraphes. Les vingt-deux aveux
   * du vidoui, sinon, s'étirent sur trois écrans.
   */
  tight?: boolean;
  /**
   * Paragraphe qui ne se dit qu'à cette occasion (les fêtes du Mé'ein
   * chaloch). Il garde sa ligne, et donc son index, dans le texte de la
   * section (marque-pages, translittération) ; seul l'affichage le masque.
   */
  when?: string;
  /** Occasion qui retire le paragraphe (voir saidOn). */
  unless?: string;
  /**
   * Sidour : le paragraphe d'où s'ouvre un parchemin (voir KlafKind). Le
   * lecteur pose une commande au-dessus du paragraphe, et le signale au menu
   * de lecture, qui l'offre à son tour.
   */
  klaf?: KlafKind;
}

/**
 * Visual sub-division of a single-section text (chapter of a Na"kh book,
 * montée d'une paracha) : the text stays one continuous reading, and one
 * reservation unit, with a marker at each block start.
 */
/**
 * Tefila : un bloc qui est l'une des options d'un choix laissé au lecteur
 * (la haftara de Min'ha d'un jeûne, que chaque communauté lit à sa façon).
 * Les blocs d'une même `key` forment le choix ; le lecteur n'en montre
 * qu'un, sous un sélecteur, et retient l'option prise. `preferred` est une
 * condition du calendrier (voir saidOn) : l'option que le jour propose
 * d'abord, faute d'un choix déjà fait.
 */
export interface TextChoice {
  key: string;
  id: string;
  label: Rubric;
  preferred?: string;
  /**
   * The options are drawn as tabs side by side, at the head of the passage
   * (the segmented control), rather than as a list under its note: for a
   * choice of two short names ("Choul'han Aroukh", "Rema"), which the
   * Torah reading of Hanukkah offers. A version that does not know the
   * field draws the list, which still works.
   */
  tabs?: boolean;
}

/**
 * Tefila : un renvoi vers un autre texte de la bibliothèque, là où la prière y
 * passe (les Hochanot, que Cha'harit dit après le Hallel, vivent dans le livre
 * Moadim ; leur fin ramène à Cha'harit). Le texte visé se nomme par son corpus
 * et son slug, comme son adresse (/bibliotheque/:corpus/:slug) ; `anchor` est
 * le repère du bloc où l'on arrive (voir TextBlock.anchor).
 */
export interface TextLink {
  corpus: string;
  slug: string;
  anchor?: string;
  label: Rubric;
}

/**
 * Tefila : l'un des jours d'un texte qui change avec le jour (les Hochanot, une
 * suite par jour de Souccot). Le texte suit le jour du calendrier, et le
 * lecteur peut en lire un autre : le jour choisi prend alors la place de
 * celui du calendrier parmi les occasions (voir saidOn). `when` est la clé
 * d'occasion qui le nomme, `unless` celle qui le cède à un autre (le Chabbat
 * de Souccot, qui n'est pas lu comme le quantième qu'il est).
 */
export interface TextDay {
  when: string;
  unless?: string;
  label: Rubric;
}

export interface TextBlock {
  label: string;
  /** Le titre sous forme structurée (chapitre N), quand il en a une. */
  heading?: SectionHeading;
  /** Tefila : le titre du bloc dans la langue du lecteur, quand il en a un. */
  labelText?: Rubric;
  lines: string[];
  /** Index of the block's first line within the section's flattened `he`. */
  offset: number;
  /**
   * Repère unique du bloc dans la section, pour le menu de lecture
   * (`data-block-anchor`). L'offset ne suffit pas en tefila : un marqueur
   * sans ligne (horaire, Torah de la semaine restée vide) partage le sien
   * avec le bloc qui le suit. Absent, l'offset tient lieu de repère.
   */
  anchor?: string;
  /**
   * Tefila : condition du calendrier qui décide de l'affichage du bloc
   * (« shabbat », « moed », « nissim », « !teshuva »…, voir saidOn et
   * dailyCycles.activeOccasions). Le lecteur ne montre le bloc que le jour où
   * son ajout se dit, à la couleur du thème pour qu'on voie que c'est l'ajout
   * du jour (sauf `plain`). Absent = toujours affiché.
   */
  when?: string;
  /**
   * Tefila : l'occasion qui retire le bloc, quand c'est l'exception qui se
   * nomme le mieux (le tahanoun ordinaire, que les sli'hot d'un jeûne
   * remplacent). Elle l'emporte sur `when` (voir saidOn).
   */
  unless?: string;
  /**
   * Tefila : occasion qui OUVRE le bloc au lieu de le révéler. Le bloc est
   * toujours là, dans un encadré replié, les ajouts des dix jours de
   * pénitence se lisent aussi hors saison, mais ne doivent pas couper le fil
   * des Sli'hot le reste de l'année.
   */
  fold?: string;
  /**
   * Tefila : un bloc de variantes dont on ne dit que ce qui s'applique
   * (« après des mezonot », « à Roch Hodech »). Présenté à part du fil, chaque
   * variante précédée de son cas : on choisit, on ne lit pas tout.
   */
  variants?: boolean;
  /** Tefila : l'une des options d'un choix laissé au lecteur (voir TextChoice). */
  choice?: TextChoice;
  /** Tefila : des paragraphes numérotés et séparés (les sept bénédictions). */
  numbered?: boolean;
  /**
   * Tefila : un bloc `when` qui garde le rendu du fil ordinaire. La couleur du
   * thème dit « c'est l'ajout du jour » ; elle serait mensongère sur ce qui
   * n'est pas un ajout, le psaume du jour ou le tahanoun, conditionnels mais
   * ordinaires, et illisible sur un passage entier (le Hallel, Avinou
   * Malkénou), dont le titre suffit à signaler l'occasion. Un bloc `plain`
   * ne prend la couleur du thème qu'à une bascule saisonnière récente (voir
   * dailyCycles.recentSeasonalChanges).
   */
  plain?: boolean;
  /**
   * Sidour : le passage où l'on pose les téfilines. Son titre offre le miroir
   * (la caméra frontale), le bayit de la tête se plaçant à l'endroit précis du
   * corps qu'on ne voit pas.
   */
  mirror?: boolean;
  /**
   * Sidour : l'horaire à afficher avant ce qui se lit (« fin du Chéma » avant
   * le Chéma…). Clé d'un horaire connu du lecteur (voir TefilaZman.vue) ;
   * le bloc n'a alors pas de texte.
   */
  zman?: string;
  /**
   * Sidour : les halakhot qui accompagnent le passage (« en cas d'erreur, on
   * reprend… »), affichées au-dessus du bloc dans la langue du lecteur,
   * chacune les jours où son `when` tient (voir Halakha).
   */
  halakhot?: Halakha[];
  /**
   * Sidour : le passage se dit face à Jérusalem (la 'Amida, Moussaf). Le
   * lecteur pose alors une boussole à côté du titre, qui montre la direction
   * du Kotel depuis le lieu où l'on se trouve.
   */
  kotel?: boolean;
  /**
   * Sidour : la fin d'une 'Amida que le 'hazan répète (Cha'harit, Min'ha,
   * Moussaf ; pas Arvit). Le lecteur pose sous le texte un bouton « 'Hazara »
   * qui remonte au début de cette 'Amida (le bloc `kotel` qui la précède) et
   * déplie les passages du 'hazan qu'elle contient (`fold: "hazan"`).
   */
  hazara?: boolean;
  /**
   * Souccot : le passage porte les brahot du loulav. Le lecteur pose alors un
   * cadran à côté du titre, où les six côtés du na'anou'a sont numérotés dans
   * l'ordre où on les fait.
   */
  naanouim?: boolean;
  /**
   * Birkat halevana: the passage is said under the moon. The reader places
   * « Trouver la lune » next to the title (MoonFinder.vue), the back camera
   * with the moon drawn where it is in the sky.
   */
  moon?: boolean;
  /**
   * Sidour : à cet endroit s'insère la lecture de la Torah de la semaine (la
   * 1re montée de la paracha), que le lecteur charge et injecte lui-même :
   * elle change chaque semaine, le fichier ne peut pas la porter.
   */
  torahWeekly?: boolean;
  /**
   * Tefila : le renvoi posé sous le texte du bloc, vers le texte où la prière
   * continue (voir TextLink). Un bloc peut n'avoir que lui.
   */
  link?: TextLink;
  /** Tefila : le détail de mise en forme, ligne à ligne. */
  paragraphs?: TextParagraph[];
}

export interface TextSection {
  /** Section index (chapter / daf chapter). Doubles as the URL and reservation id. */
  index: number;
  label: string;
  /** Le titre sous forme structurée, quand la section en a une (voir SectionHeading). */
  heading?: SectionHeading;
  /** Cleaned Hebrew lines (verses / mishnayot). */
  he: string[];
  /**
   * La traduction de chaque ligne de `he` (même index), quand le texte a été
   * chargé avec une traduction (voir loadTranslation) ; vide là où la source
   * ne traduit pas la ligne. Seuls <b> et <i> y restent (voir richRuns).
   */
  tr?: string[];
  /** Talmud only: the section's lines grouped by daf. */
  dafBlocks?: DafBlock[];
  /** Single-section texts: the same lines grouped by chapter / montée. */
  blocks?: TextBlock[];
  /** Parachiot : Targoum Onkelos aligné ligne à ligne sur `he` (chnei mikra). */
  targum?: string[];
  /**
   * Torah : la marque qui suit chaque verset dans le Sefer Torah (petou'ha,
   * setouma), alignée sur `he`. Sa présence ouvre la forme du Sefer Torah
   * (voir pageForm.ts) : seuls les fichiers de la Torah la portent.
   */
  scrollMarks?: ParashaMark[];
  /**
   * The chapter and verse of each line of `he`, where blocks cut through the
   * chapters: a parasha in its book (Exodus 10:1...), psalm 119 in its
   * stanzas. A verse then keeps its own number rather than its rank in the
   * block. Absent elsewhere, and where a parasha file does not say where it
   * starts.
   */
  verses?: VerseRef[];
  /** Tefila : les jours entre lesquels le texte change (voir TextDay). */
  days?: TextDay[];
}

/** A verse's place in its book: chapter and verse, both from 1. */
export interface VerseRef {
  chapter: number;
  verse: number;
}

/** Whether the section's verses run over more than one chapter (a parasha). */
function spansChapters(section: TextSection): boolean {
  const verses = section.verses ?? [];
  return verses.length > 0 && verses[0]!.chapter !== verses[verses.length - 1]!.chapter;
}

/**
 * Do the lines of a chapter carry a number? Not those of a psalm, nor of a
 * text that holds on one page without divisions.
 */
export function numbersVerses(entry: TextStudyJsonEntry, section: TextSection | null): boolean {
  const type = String(entry.type);
  return (
    type !== "Tehilim" &&
    ((entry.totalSections ?? 1) > 1 || type === "Halakha" || (section?.blocks?.length ?? 0) > 0)
  );
}

/** The lines of a translation, cut daf by daf like those of the Gemara; null without any. */
export function linesByDaf(
  section: TextSection | null,
  lines: readonly string[],
): Map<string, string[]> | null {
  if (!lines.length) return null;
  const byDaf = new Map<string, string[]>();
  let offset = 0;
  for (const block of section?.dafBlocks ?? []) {
    byDaf.set(block.daf, lines.slice(offset, offset + block.lines.length));
    offset += block.lines.length;
  }
  return byDaf;
}

/**
 * The number written before a line. A text whose blocks cut through its
 * chapters (the aliyot of a parasha, the stanzas of psalm 119) gives each
 * line its own verse number, never its rank in the block; over several
 * chapters, with the chapter where the reader needs it: at the top of a
 * block and on the first verse of a new chapter (`10:1`, `2`, `3`...).
 * Other texts, whose blocks are whole chapters, count the lines of their
 * block from 1.
 */
export function verseNumber(section: TextSection, line: number, blockOffset: number): string {
  const ref = section.verses?.[line];
  if (!ref) return String(line - blockOffset + 1);
  return spansChapters(section) && (line === blockOffset || ref.verse === 1)
    ? `${ref.chapter}:${ref.verse}`
    : String(ref.verse);
}

/**
 * The chapter and verse of each verse of a parasha, in order, from its range
 * (`10:1-13:16`) and the length of the book's chapters. Null when the book
 * or the range is unknown.
 */
export function torahVerseRefs(
  book: string | undefined,
  range: string | undefined,
): VerseRef[] | null {
  const lengths = book ? TORAH_VERSES_PER_CHAPTER[book] : undefined;
  const match = range?.match(/^(\d+):(\d+)-(\d+):(\d+)$/);
  if (!lengths || !match) return null;
  const [c1, v1, c2, v2] = match.slice(1).map(Number) as [number, number, number, number];
  if (v2 > (lengths[c2 - 1] ?? 0)) return null;
  const refs: VerseRef[] = [];
  let chapter = c1;
  let verse = v1;
  while (chapter < c2 || (chapter === c2 && verse <= v2)) {
    const length = lengths[chapter - 1];
    if (!length || verse > length) return null;
    refs.push({ chapter, verse });
    if (verse === length) {
      chapter += 1;
      verse = 1;
    } else verse += 1;
  }
  return refs;
}

export interface TextContent {
  title: string;
  type: string;
  sections: TextSection[];
}

/**
 * "Chapitre 2 (ב) · 3e montée · verset 14" : libellé d'une position (reprise,
 * marque-page). Unique implémentation, partagée par le lecteur de la
 * bibliothèque et la lecture quotidienne, les deux doivent décrire le même
 * verset de la même façon. `verseN` rend le libellé du numéro de verset
 * (i18n, ex. t("textReading.verseN", { n })) ; `headingOf` écrit un titre
 * structuré (chapitre, daf) dans la langue du lecteur, à défaut le libellé
 * français reste.
 */
export function placeLabel(
  sections: TextSection[],
  sectionIndex: number | null,
  line: number,
  verseN: (n: number) => string,
  headingOf: (heading: SectionHeading | undefined, fallback: string) => string = (_, label) =>
    label,
  passageN: (n: number) => string = verseN,
): string {
  const section = sections.find((s) => s.index === (sectionIndex ?? 1)) ?? sections[0] ?? null;
  const parts: string[] = [];
  if (section && sections.length > 1) parts.push(headingOf(section.heading, section.label));
  // Guemara : le chapitre sans sa plage de dafim, le daf, puis le passage
  // dans le daf (« Chapitre 1 · Daf 2a · passage 3 »).
  if (section?.dafBlocks?.length) {
    if (section.heading?.kind === "chapterDaf" && sections.length > 1) {
      parts[parts.length - 1] = headingOf(
        { kind: "chapter", n: section.heading.n },
        `Chapitre ${formatNumberWithHebrew(section.heading.n)}`,
      );
    }
    let offset = 0;
    for (const block of section.dafBlocks) {
      if (line < offset + block.lines.length) {
        parts.push(headingOf({ kind: "daf", daf: block.daf }, `Daf ${block.daf}`));
        parts.push(passageN(line - offset + 1));
        return parts.join(" · ");
      }
      offset += block.lines.length;
    }
  }
  const block = section?.blocks?.length
    ? [...section.blocks].reverse().find((b) => b.offset <= line)
    : undefined;
  // Tefila : les blocs du fil principal n'ont pas de titre, rien à décrire.
  if (block?.label) parts.push(headingOf(block.heading, block.label));
  // The verse's own number, not its rank in the aliyah or the stanza; the
  // chapter too when the text runs over several (a parasha).
  const ref = section?.verses?.[line];
  if (section && ref) {
    if (spansChapters(section))
      parts.push(
        headingOf(
          { kind: "chapter", n: ref.chapter },
          `Chapitre ${formatNumberWithHebrew(ref.chapter)}`,
        ),
      );
    parts.push(verseN(ref.verse));
    return parts.join(" · ");
  }
  const verse = block ? line - block.offset + 1 : line + 1;
  parts.push(verseN(verse));
  return parts.join(" · ");
}

/** Thrown when the text file is not available locally yet (404). */
export class MissingTextFileError extends Error {
  readonly isMissing = true;
  constructor() {
    super("MISSING_FILE");
    this.name = "MissingTextFileError";
  }
}

interface TalmudChapter {
  chapter: number;
  /** Absents d'un traité rangé par chapitre (voir DafBlock.daf). */
  startDaf?: string;
  endDaf?: string;
  startIdx: number;
  endIdx: number;
}

const SEFARIA_PREFIX = "https://www.sefaria.org/";

/** Tractate slug: lowercase, spaces → dashes, apostrophes removed. */
export function tractateSlug(name: string): string {
  return name
    .toLowerCase()
    .replace(/ /g, "-")
    .replace(/['’‘`]/g, "");
}

/** Tractate name from a Sefaria link (optionally dropping the "Mishnah_" prefix). */
export function tractateFromLink(link: string, stripMishnah = false): string {
  let name = link.replace(SEFARIA_PREFIX, "");
  if (stripMishnah) name = name.replace(/^Mishnah_/, "");
  return name.replace(/_/g, " ");
}

export function resolveFilePath(textStudy: TextStudyJsonEntry): string {
  switch (String(textStudy.type)) {
    case "Tehilim":
      return "/texts/tehilim.json";
    case "Mishna":
      return `/texts/mishna/${tractateSlug(tractateFromLink(textStudy.link, true))}.json`;
    case "Talmud Bavli":
      return `/texts/talmud/${tractateSlug(tractateFromLink(textStudy.link))}.json`;
    case "Tanakh":
      return `/texts/tanakh/${textStudy.id}.json`;
    // Liturgie (Moadim, Brahot, Sidour) : un fichier par entrée, nommé par sa
    // translittération latine, « ברכה אחרונה (Brakha A'harona) » →
    // brakha-aharona.json, comme les traités de la Michna et du Talmud.
    case "Moadim":
    case "Brahot":
    case "Sidour": {
      const latin = textStudy.name.match(/\(([^)]+)\)\s*$/)?.[1] ?? String(textStudy.id);
      return `/texts/tefila/${tractateSlug(latin)}.json`;
    }
    // Moussar : un fichier par entrée, nommé par son id, comme le Tanakh.
    case "Moussar":
      return `/texts/moussar/${textStudy.id}.json`;
    // Halakha : de même, un fichier par groupe de lois (Hilkhot Chabbat).
    case "Halakha":
      return `/texts/halakha/${textStudy.id}.json`;
    default:
      throw new Error(`Type non supporté : ${textStudy.type}`);
  }
}

/**
 * Retire la mise en forme de la source Sefaria (balises de note, entités,
 * marqueurs de paracha). Exporté pour que le nettoyage des Tehilim embarqués
 * dans les apps de montre (scripts/lib/watch-tehilim.mjs) puisse être tenu
 * d'accord avec celui-ci, sur le corpus entier
 * (src/__tests__/watchTehilim.test.ts).
 */
export function cleanText(s: string): string {
  return s
    .replace(/<[^>]*>/g, "") // HTML tags (footnotes, formatting)
    .replace(/\{[א-ת]\}/g, "") // parasha markers, e.g. {petucha}/{setuma}
    .replace(/&thinsp;/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/[ \t]{2,}/g, " ")
    .trim();
}

/**
 * A line of Hebrew text as the reader shows it: cleaned, and the qamats of
 * כָּל written as a qamats qatan where the source did not (qamatsQatan.ts).
 * Kept out of cleanText, whose result the watch apps must match exactly
 * (watchTehilim.test.ts).
 */
function cleanHebrew(s: string): string {
  return markQamatsQatan(cleanText(s));
}

/** Flattens a value (string | nested array) into non-empty, cleaned lines. */
function normalizeLines(value: unknown): string[] {
  if (typeof value === "string") {
    const s = cleanHebrew(value);
    return s ? [s] : [];
  }
  if (Array.isArray(value)) {
    return value.flatMap((item) => normalizeLines(item));
  }
  return [];
}

/**
 * La traduction des lignes de `he`, une par ligne que donne normalizeLines,
 * dans le même ordre : les deux valeurs ont la même forme (voir
 * scripts/download-translations.mjs), on les parcourt ensemble. Une ligne
 * sans traduction donne une chaîne vide, pour que l'index reste celui de
 * l'hébreu.
 */
export function alignTranslation(he: unknown, tr: unknown): string[] {
  if (typeof he === "string") {
    if (!cleanText(he)) return [];
    return [typeof tr === "string" ? tr.trim() : ""];
  }
  if (Array.isArray(he)) {
    return he.flatMap((item, i) => alignTranslation(item, Array.isArray(tr) ? tr[i] : undefined));
  }
  return [];
}

/** Un fragment de traduction, avec sa mise en forme (gras, italique). */
export interface RichRun {
  text: string;
  bold?: boolean;
  italic?: boolean;
}

/**
 * « <b>The Rabbis say:</b> until midnight » → ses fragments. Une traduction
 * ne garde que <b> et <i> (le Talmud de Steinsaltz : la traduction en gras,
 * l'explication en romain) ; on les lit ici plutôt que de confier du HTML au
 * rendu.
 */
export function richRuns(text: string): RichRun[] {
  const runs: RichRun[] = [];
  let bold = false;
  let italic = false;
  for (const part of text.split(/(<\/?[bi]>)/)) {
    if (part === "<b>") bold = true;
    else if (part === "</b>") bold = false;
    else if (part === "<i>") italic = true;
    else if (part === "</i>") italic = false;
    else if (part)
      runs.push({ text: part, ...(bold ? { bold } : {}), ...(italic ? { italic } : {}) });
  }
  return runs;
}

let talmudChaptersCache: Record<string, TalmudChapter[]> | null = null;

/** Chapter → daf-range map, fetched once and memoized. */
async function getTalmudChapters(): Promise<Record<string, TalmudChapter[]>> {
  if (talmudChaptersCache) return talmudChaptersCache;
  const res = await fetchTextResponse("/texts/talmud-chapters.json");
  // Un échec (réseau) ne se mémorise pas : le Talmud retomberait daf par daf
  // pour toute la session au lieu de retrouver ses chapitres à l'essai suivant.
  if (!res.ok) return {};
  talmudChaptersCache = await res.json();
  return talmudChaptersCache!;
}

function buildSection(index: number, label: string, he: string[]): TextSection {
  return { index, label, he };
}

/** « Chapitre 2 (ב) », le libellé français d'un chapitre (prérendu compris). */
const chapterLabel = (n: number): string => `Chapitre ${formatNumberWithHebrew(n)}`;

/** Splits a he[chapter][verse] array into one section per non-empty chapter. */
function chaptersToSections(heChapters: unknown[], trChapters?: unknown[]): TextSection[] {
  return heChapters
    .map((chapter, i) => ({
      ...buildSection(i + 1, chapterLabel(i + 1), normalizeLines(chapter)),
      heading: { kind: "chapter", n: i + 1 } as SectionHeading,
      ...(trChapters ? { tr: alignTranslation(chapter, trChapters[i]) } : {}),
    }))
    .filter((s) => s.he.length > 0);
}

/**
 * Le psaume 119 est un acrostiche : vingt-deux strophes de huit versets, une
 * par lettre de l'alphabet, dans l'ordre. On y cherche une lettre (celles du
 * nom d'un défunt, pour une ascension de l'âme) : chaque strophe devient un
 * bloc titré par sa lettre.
 */
const ACROSTICHE_119 = [
  ["א", "Aleph"],
  ["ב", "Beth"],
  ["ג", "Guimel"],
  ["ד", "Daleth"],
  ["ה", "Hé"],
  ["ו", "Vav"],
  ["ז", "Zaïn"],
  ["ח", "'Heth"],
  ["ט", "Teth"],
  ["י", "Youd"],
  ["כ", "Kaf"],
  ["ל", "Lamed"],
  ["מ", "Mem"],
  ["נ", "Noun"],
  ["ס", "Samekh"],
  ["ע", "'Ayin"],
  ["פ", "Pé"],
  ["צ", "Tsadi"],
  ["ק", "Qof"],
  ["ר", "Rech"],
  ["ש", "Chin"],
  ["ת", "Tav"],
] as const;
const VERSETS_PAR_LETTRE = 8;

/** Les strophes du psaume 119, ou rien si le texte n'a pas sa forme attendue. */
function acrosticheBlocks(lines: string[]): TextBlock[] | undefined {
  if (lines.length !== ACROSTICHE_119.length * VERSETS_PAR_LETTRE) return undefined;
  return ACROSTICHE_119.map(([letter, name], i) => {
    const offset = i * VERSETS_PAR_LETTRE;
    return {
      label: `${letter} · ${name}`,
      heading: { kind: "letter", letter, name },
      lines: lines.slice(offset, offset + VERSETS_PAR_LETTRE),
      offset,
    };
  });
}

function loadTehilim(
  textStudy: TextStudyJsonEntry,
  data: Record<string, { he?: unknown }>,
  tr?: Record<string, unknown>,
): TextContent {
  const psalmNum = String(textStudy.link).split(".").pop() ?? "1";
  const psalm = data[psalmNum] ?? { he: [] };
  const section = buildSection(1, textStudy.name, normalizeLines(psalm.he));
  if (tr) section.tr = alignTranslation(psalm.he, tr[psalmNum]);
  const blocks = psalmNum === "119" ? acrosticheBlocks(section.he) : undefined;
  if (blocks) {
    section.blocks = blocks;
    // The stanzas cut the psalm eight verses at a time: its verses keep
    // their number in the psalm (9 opens Beth), not their rank in the stanza.
    section.verses = section.he.map((_, i) => ({ chapter: 119, verse: i + 1 }));
  }
  return { title: textStudy.name, type: "Tehilim", sections: [section] };
}

function parseTalmud(
  textStudy: TextStudyJsonEntry,
  data: { title?: string; he?: unknown[] },
  talmudChapters: Record<string, TalmudChapter[]>,
  tr?: unknown[],
): TextContent {
  const heDaf = data.he ?? [];
  const slug = tractateSlug(tractateFromLink(textStudy.link));
  const chapterRanges = talmudChapters[slug] ?? [];
  const title = data.title ?? textStudy.name;

  if (chapterRanges.length > 0) {
    const sections = chapterRanges.map((range) => {
      // Un traité rangé par chapitre : un seul bloc, sans daf.
      if (!range.startDaf || !range.endDaf) {
        const he = heDaf.slice(range.startIdx, range.endIdx + 1);
        const lines = normalizeLines(he);
        const heading: SectionHeading = { kind: "chapter", n: range.chapter };
        return {
          index: range.chapter,
          label: chapterLabel(range.chapter),
          heading,
          he: lines,
          dafBlocks: lines.length > 0 ? [{ daf: "", lines }] : [],
          ...(tr ? { tr: alignTranslation(he, tr.slice(range.startIdx, range.endIdx + 1)) } : {}),
        };
      }
      const lines: string[] = [];
      const trLines: string[] = [];
      const dafBlocks: DafBlock[] = [];
      // Each index in `he` is one daf side: index 0 = 2a, 1 = 2b, 2 = 3a…
      for (let i = range.startIdx; i <= range.endIdx && i < heDaf.length; i++) {
        const { lines: dafLines, passages } = amudLines(heDaf[i]);
        if (dafLines.length === 0) continue;
        lines.push(...dafLines);
        if (tr) trLines.push(...alignTranslation(heDaf[i], tr[i]));
        dafBlocks.push({
          daf: `${Math.floor(i / 2) + 2}${i % 2 === 0 ? "a" : "b"}`,
          lines: dafLines,
          amud: i,
          passages,
        });
      }
      const dafRange =
        range.startDaf === range.endDaf
          ? `Daf ${range.startDaf}`
          : `Daf ${range.startDaf} à ${range.endDaf}`;
      const label = `${chapterLabel(range.chapter)} · ${dafRange}`;
      const heading: SectionHeading = {
        kind: "chapterDaf",
        n: range.chapter,
        from: range.startDaf,
        to: range.endDaf,
      };
      return {
        index: range.chapter,
        label,
        heading,
        he: lines,
        dafBlocks,
        ...(tr ? { tr: trLines } : {}),
      };
    });
    return { title, type: "Talmud Bavli", sections };
  }

  // Fallback: daf by daf when no chapter mapping is available.
  const sections: TextSection[] = [];
  for (let i = 0; i < heDaf.length; i++) {
    const he = normalizeLines(heDaf[i]);
    if (he.length === 0) continue;
    const daf = `${Math.floor(i / 2) + 2}${i % 2 === 0 ? "a" : "b"}`;
    sections.push({
      ...buildSection(sections.length + 1, `Daf ${daf}`, he),
      heading: { kind: "daf", daf },
      ...(tr ? { tr: alignTranslation(heDaf[i], tr[i]) } : {}),
    });
  }
  return { title, type: "Talmud Bavli", sections };
}

/** Les livres de la Torah, tels que les fichiers de paracha les nomment (`fromBook`). */
const TORAH_BOOKS = new Set(["Genesis", "Exodus", "Leviticus", "Numbers", "Deuteronomy"]);

function loadTanakh(
  textStudy: TextStudyJsonEntry,
  data: {
    title?: string;
    he?: unknown[];
    targum?: unknown[];
    blockLabels?: string[];
    chapters?: string;
    fromBook?: string;
    range?: string;
  },
  tr?: unknown[],
): TextContent {
  const heChapters = data.he ?? [];
  const title = data.title ?? textStudy.name;

  // Reserved as a whole (totalSections=1) → one section, one continuous text,
  // but keep the groups (chapters / montées) as visual blocks instead of
  // flattening them away.
  if (textStudy.totalSections === 1) {
    // Legacy offline parasha files carry `chapters: "6-11"` (chapter-sliced):
    // number their chapter markers from the real starting chapter.
    const startChapter = Number(data.chapters?.match(/^(\d+)/)?.[1] ?? 1);
    const blocks: TextBlock[] = [];
    // Targoum aligné verset à verset : on avance dans les deux textes ensemble,
    // en ne retirant jamais une ligne d'un seul côté.
    const targumAll: string[] = [];
    const trAll: string[] = [];
    let hasTargum = false;
    // Les marques de paracha, que cleanText retire du texte lu.
    const marks: ParashaMark[] = [];
    // A parasha: the chapter and verse of each raw verse, walked alongside the
    // file's verses; a mismatch anywhere drops them all rather than misnumber.
    const allRefs = torahVerseRefs(data.fromBook, data.range);
    const rawCount = heChapters.reduce<number>(
      (sum, group) => sum + (Array.isArray(group) ? group.length : 1),
      0,
    );
    const refs = allRefs?.length === rawCount ? allRefs : null;
    const verseRefs: VerseRef[] = [];
    let versesAligned = refs !== null;
    let rawIndex = 0;
    let offset = 0;
    heChapters.forEach((group, i) => {
      const targumGroup = Array.isArray(data.targum?.[i]) ? (data.targum[i] as unknown[]) : null;
      const trGroup = Array.isArray(tr?.[i]) ? (tr[i] as unknown[]) : undefined;
      let lines: string[];
      if (targumGroup && Array.isArray(group)) {
        lines = [];
        (group as unknown[]).forEach((verse, j) => {
          const heLine =
            typeof verse === "string" ? cleanHebrew(verse) : normalizeLines(verse).join(" ");
          const ref = refs?.[rawIndex + j];
          if (!heLine) return;
          lines.push(heLine);
          if (ref) verseRefs.push(ref);
          const trVerse = trGroup?.[j];
          trAll.push(
            typeof verse === "string"
              ? typeof trVerse === "string"
                ? trVerse.trim()
                : ""
              : alignTranslation(verse, trVerse).filter(Boolean).join(" "),
          );
          marks.push(typeof verse === "string" ? parashaMark(verse) : null);
          const targumVerse = targumGroup[j];
          const cleaned = typeof targumVerse === "string" ? cleanText(targumVerse) : "";
          targumAll.push(cleaned);
          if (cleaned) hasTargum = true;
        });
      } else {
        lines = normalizeLines(group);
        const raw = Array.isArray(group) ? group.flat(Infinity) : [group];
        const verses = raw.filter((v) => typeof v === "string" && cleanText(v));
        trAll.push(...alignTranslation(group, trGroup));
        lines.forEach((_, k) => {
          targumAll.push("");
          // Même marche que normalizeLines : un verset brut par ligne gardée.
          marks.push(verses.length === lines.length ? parashaMark(String(verses[k])) : null);
        });
        // Without the verse-by-verse walk, the numbers hold only if no
        // verse of the group was dropped.
        const groupSize = Array.isArray(group) ? group.length : 1;
        if (refs && lines.length === groupSize) {
          verseRefs.push(...refs.slice(rawIndex, rawIndex + groupSize));
        } else versesAligned = false;
      }
      rawIndex += Array.isArray(group) ? group.length : 1;
      if (lines.length === 0) return;
      const named = data.blockLabels?.[i];
      const block: TextBlock = {
        label: named ?? chapterLabel(startChapter + i),
        lines,
        offset,
      };
      if (named === undefined) block.heading = { kind: "chapter", n: startChapter + i };
      blocks.push(block);
      offset += lines.length;
    });
    const allLines = blocks.flatMap((b) => b.lines);
    const section = buildSection(1, textStudy.name, allLines);
    if (blocks.length > 1) section.blocks = blocks;
    if (hasTargum) section.targum = targumAll;
    if (tr) section.tr = trAll;
    if (data.fromBook && TORAH_BOOKS.has(data.fromBook)) section.scrollMarks = marks;
    if (versesAligned && verseRefs.length === allLines.length) section.verses = verseRefs;
    return { title, type: "Tanakh", sections: [section] };
  }

  return { title, type: "Tanakh", sections: chaptersToSections(heChapters, tr) };
}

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

interface TefilaFileBlock {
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

function loadTefila(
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

/**
 * Moussar (public/texts/moussar/<id>.json, voir download-texts.mjs) : des
 * sections numérotées, `{ n, title?, he }`. Le numéro `n` est l'index de la
 * section tel quel, celui de l'adresse et celui qu'un cours cite :
 *   - 0, l'introduction (hakdama) d'une porte de 'Hovot Halévavot, dont les
 *     chapitres gardent ensuite leur numéro (1 à n) ;
 *   - le numéro du sujet dans tout le Pélé Yoets (1 à 391), avec son nom
 *     hébreu (`title`) : la lettre Beth s'ouvre sur la section 22.
 * Un texte d'un seul tenant (l'introduction de l'auteur) se lit en une
 * section, 1, comme les autres.
 */
function loadMoussar(
  textStudy: TextStudyJsonEntry,
  data: { title?: string; sections?: unknown },
  tr?: unknown[],
): TextContent {
  const title = data.title ?? textStudy.name;
  const raw = (Array.isArray(data.sections) ? data.sections : []) as {
    n?: unknown;
    title?: unknown;
    he?: unknown;
  }[];
  if ((textStudy.totalSections ?? 1) <= 1) {
    const he = raw.flatMap((section) => normalizeLines(section?.he));
    const single = buildSection(1, textStudy.name, he);
    if (tr) single.tr = raw.flatMap((section, k) => alignTranslation(section?.he, tr[k]));
    return { title, type: "Moussar", sections: [single] };
  }
  const sections: TextSection[] = [];
  for (const [k, section] of raw.entries()) {
    const n = section?.n;
    if (typeof n !== "number" || !Number.isInteger(n) || n < 0) continue;
    const he = normalizeLines(section.he);
    if (he.length === 0) continue;
    const topic = typeof section.title === "string" ? cleanText(section.title) : "";
    const heading: SectionHeading =
      n === 0
        ? { kind: "introduction" }
        : topic
          ? { kind: "topic", n, title: topic }
          : { kind: "chapter", n };
    const label =
      heading.kind === "introduction"
        ? "Introduction"
        : heading.kind === "topic"
          ? `Sujet ${n} : ${topic}`
          : chapterLabel(n);
    sections.push({
      ...buildSection(n, label, he),
      heading,
      ...(tr ? { tr: alignTranslation(section.he, tr[k]) } : {}),
    });
  }
  return { title, type: "Moussar", sections };
}

/** « Siman 8 (ח) : הלכות ציצית », le libellé français d'un siman (prérendu compris). */
const simanLabel = (n: number, title: string): string =>
  title ? `Siman ${formatNumberWithHebrew(n)} : ${title}` : `Siman ${formatNumberWithHebrew(n)}`;

/**
 * Halakha (public/texts/halakha/<id>.json, voir download-texts.mjs) : des
 * simanim, `{ n, title?, he }`, au format du moussar. `n` est le numéro du
 * siman dans le livre, celui de l'adresse et celui qu'un cours cite (Hilkhot
 * Tsitsit commence au siman 8) ; chaque ligne de `he` est un séif, dans
 * l'ordre : la ligne 3 est le séif 3. Une entrée d'un seul siman (Hilkhot
 * Melamdim, siman 245) se lit en une section, 1, comme tout texte d'un seul
 * tenant ; son titre garde le numéro du siman.
 */
function loadHalakha(
  textStudy: TextStudyJsonEntry,
  data: { title?: string; sections?: unknown },
  tr?: unknown[],
): TextContent {
  const title = data.title ?? textStudy.name;
  const raw = (Array.isArray(data.sections) ? data.sections : []) as {
    n?: unknown;
    title?: unknown;
    he?: unknown;
  }[];
  const sections: TextSection[] = [];
  for (const [k, section] of raw.entries()) {
    const n = section?.n;
    if (typeof n !== "number" || !Number.isInteger(n) || n < 1) continue;
    const he = normalizeLines(section.he);
    if (he.length === 0) continue;
    const simanTitle = typeof section.title === "string" ? cleanText(section.title) : "";
    sections.push({
      ...buildSection(n, simanLabel(n, simanTitle), he),
      heading: { kind: "siman", n, title: simanTitle },
      // The translation follows `sections`, one list of seifim per siman.
      ...(tr ? { tr: alignTranslation(section.he, tr[k]) } : {}),
    });
  }
  if ((textStudy.totalSections ?? 1) <= 1 && sections.length > 0) {
    return { title, type: "Halakha", sections: [{ ...sections[0], index: 1 }] };
  }
  return { title, type: "Halakha", sections };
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

function readTextFile(path: string): Promise<unknown> {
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

export async function loadText(textStudy: TextStudyJsonEntry): Promise<TextContent> {
  const data = await readTextFile(resolveFilePath(textStudy));
  const talmudChapters = String(textStudy.type) === "Talmud Bavli" ? await getTalmudChapters() : {};
  return parseContent(textStudy, data, talmudChapters);
}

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
 * bonus: without it (offline, language missing), the commentary is read in
 * Hebrew as before.
 */
async function readCommentaryTranslation(
  path: string,
  lang: string,
): Promise<CommentaryTranslation | undefined> {
  const res = await fetchTextResponse(translationPath(path, lang)).catch(() => null);
  if (!res?.ok) return undefined;
  return (await res.json().catch(() => undefined)) as CommentaryTranslation | undefined;
}

function commentarySources(translation: CommentaryTranslation | undefined): TranslationSource[] {
  return Array.isArray(translation?.sources) ? (translation.sources as TranslationSource[]) : [];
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
 * translation (`tr`) in the language it picks among those the file has (Rashi
 * on the Torah; Rashi on the Nach has none), and `sources` says who
 * translated it.
 */
export async function loadTanakhRashi(
  textStudy: TextStudyJsonEntry,
  pickLang?: ((available: readonly string[]) => string | null) | null,
): Promise<{ groups: RashiComment[][][]; sources: TranslationSource[] }> {
  const tehilim = String(textStudy.type) === "Tehilim";
  const path = `/texts/rashi/${tehilim ? TEHILIM_BOOK_ID : textStudy.id}.json`;
  const lang = pickLang ? pickLang(await translationLangsOfPath(path)) : null;
  const [data, translation] = await Promise.all([
    readCommentaryFile(path),
    lang ? readCommentaryTranslation(path, lang) : undefined,
  ]);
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
export function parseMishnaMeforshim(data: Record<string, unknown>): MishnaMeforshim {
  return {
    bartenura: parseCommentaryGroups(data.bartenura),
    tosafotYomTov: parseCommentaryGroups(data.tosafotYomTov),
  };
}

export async function loadMishnaMeforshim(textStudy: TextStudyJsonEntry): Promise<MishnaMeforshim> {
  const slug = tractateSlug(tractateFromLink(textStudy.link, true));
  return parseMishnaMeforshim(await readCommentaryFile(`/texts/mishna-meforshim/${slug}.json`));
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
export function parseHalakhaMeforshim(data: Record<string, unknown>, n: number): HalakhaMeforshim {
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
    const seifim = parseCommentaryGroups([grid[at]])[0] ?? [];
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

/** Les commentaires du siman `n` d'une entrée de halakha. */
export async function loadHalakhaMeforshim(
  textStudy: TextStudyJsonEntry,
  n: number,
): Promise<HalakhaMeforshim> {
  const chunk = Math.floor(n / HALAKHA_MEFORSHIM_CHUNK);
  const data = await readCommentaryFile(`/texts/halakha-meforshim/${textStudy.id}/${chunk}.json`);
  return parseHalakhaMeforshim(data, n);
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
