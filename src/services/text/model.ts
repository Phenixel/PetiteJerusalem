/**
 * What a text is once read: its sections, their blocks, their paragraphs. Types only,
 * and the reading of a rubric in the language of the interface.
 */
import type { ParashaMark } from "../pageForm";
import type { VerseRef } from "./verses";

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
   * A page of the book without gemara (Nazir 33b): it has no line and no index
   * of its own, only that of the amud it follows, and the dafim whose comments
   * it prints.
   */
  follows?: number;
  comments?: { from: string; to: string };
  /**
   * Le passage source de chaque ligne dans l'amoud (Sefaria compte aussi les
   * passages vides, que `lines` saute) : l'index des commentaires d'un passage.
   */
  passages?: number[];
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

export interface TextContent {
  title: string;
  type: string;
  sections: TextSection[];
}
