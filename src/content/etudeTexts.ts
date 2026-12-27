/**
 * SEO reading pages for the whole "Bibliothèque" library, under keyword URLs:
 *   /bibliotheque/tehilim/{n}            (Psaume n)
 *   /bibliotheque/tanakh/{parasha}       (single section)
 *   /bibliotheque/michna/{traite}        (hub) + /bibliotheque/michna/{traite}/{chapitre}
 *   /bibliotheque/talmud/{traite}        (hub) + /bibliotheque/talmud/{traite}/{chapitre}
 *   /bibliotheque/moussar/{livre}        (hub) + /bibliotheque/moussar/{livre}/{section}
 *   /bibliotheque/halakha/{hilkhot}      (hub) + /bibliotheque/halakha/{hilkhot}/{siman}
 *
 * Le moussar est un rayon d'étude (sa page de liste, son livre sur l'étagère)
 * qu'on ne propose pas au partage de lecture, comme la liturgie. Ses numéros
 * de section sont ceux qu'un cours cite : une porte de 'Hovot Halévavot
 * s'ouvre sur son introduction, la section 0, puis ses chapitres gardent
 * leur numéro (1 à n) ; un sujet du Pélé Yoets garde son numéro dans tout le
 * livre (la lettre Beth va de 22 à 41). Voir loadMoussar dans textService.
 *
 * La halakha (Choulhan Aroukh, Kitsour Choulhan Aroukh) suit le même modèle :
 * une entrée par groupe de lois (Hilkhot Chabbat), et chaque section porte
 * le numéro de son siman dans le livre (/bibliotheque/halakha/hilkhot-chabbat/242).
 * Voir loadHalakha dans textService.
 *
 * One canonical URL per piece of content (no more /lire ↔ /bibliotheque duplication).
 * The body markup is built here so it is shared by BOTH the build-time prerender
 * (verses read from disk) and the runtime view (verses fetched), so a crawler
 * and a human get identical content. The big text files are passed in, never
 * imported here, so they never land in the SPA bundle.
 */
import type { SupportedLocale } from "../i18n";
import { catalogTexts } from "../services/catalog";
import type { TextStudyJsonEntry } from "../models/models";
import type { TextContent, TextSection } from "../services/textService";
import { tractateSlug, tractateFromLink } from "../services/textService";
import { transliterate, hasNiqqud } from "../services/hebrewTransliteration";
import { fitsInTitle, SITE_NAME } from "../config/site";

export const SITE_URL = "https://petite-jerusalem.fr";

export type Corpus =
  | "tehilim"
  | "tanakh"
  | "michna"
  | "talmud"
  | "moussar"
  | "halakha"
  | "moadim"
  | "brahot"
  | "sidour";

const TYPE_TO_CORPUS: Record<string, Corpus> = {
  Tehilim: "tehilim",
  Tanakh: "tanakh",
  Mishna: "michna",
  "Talmud Bavli": "talmud",
  Moussar: "moussar",
  Halakha: "halakha",
  Moadim: "moadim",
  Brahot: "brahot",
  Sidour: "sidour",
};

const CORPUS_LABEL: Record<Corpus, string> = {
  tehilim: "Tehilim",
  tanakh: "Tanakh",
  michna: "Michna",
  talmud: "Talmud",
  moussar: "Moussar",
  halakha: "Halakha",
  moadim: "Moadim",
  brahot: "Brahot",
  sidour: "Sidour",
};

/**
 * Corpus liturgiques (Moadim, Brahot, Sidour) : des textes qu'on lit, pas des
 * textes qu'on partage. Ils ne sont jamais proposés au partage de lecture, le
 * choix des sessions reste limité à EnumTypeTextStudy, et leurs pages
 * n'affichent ni l'appel au partage ni la phrase qui le promet.
 */
const LITURGY_CORPORA: ReadonlySet<Corpus> = new Set(["moadim", "brahot", "sidour"]);

export const isLiturgy = (entry: TextStudyJsonEntry): boolean =>
  LITURGY_CORPORA.has(corpusOf(entry));

/**
 * Les corpus qu'on ne propose pas au partage de lecture : la liturgie, et le
 * moussar, qui s'étudie à son rythme (un sujet du Pélé Yoets, une porte de
 * 'Hovot Halévavot) plutôt qu'il ne se répartit. Le moussar n'est pas pour
 * autant de la liturgie : marque-pages, reprise de lecture, numéros de
 * paragraphe et livres voisins restent les siens. La halakha de même : un
 * siman s'étudie, avec ses commentaires, plus qu'il ne se répartit.
 */
const SOLO_CORPORA: ReadonlySet<Corpus> = new Set([...LITURGY_CORPORA, "moussar", "halakha"]);

export const isShareable = (entry: TextStudyJsonEntry): boolean =>
  !SOLO_CORPORA.has(corpusOf(entry));

export const corpusOf = (entry: TextStudyJsonEntry): Corpus => TYPE_TO_CORPUS[String(entry.type)];

/** Latin display name without the Hebrew prefix: "ברכות (Berakhot)" → "Berakhot". */
export function latinName(entry: TextStudyJsonEntry): string {
  const m = entry.name.match(/\(([^)]+)\)\s*$/);
  return (m ? m[1] : entry.name).trim();
}

/** Raw slug for an entry (psalm number for Tehilim, tractate/parasha slug otherwise). */
function baseSlug(entry: TextStudyJsonEntry): string {
  const corpus = corpusOf(entry);
  if (corpus === "tehilim") return String(entry.link).split(".").pop() ?? "1";
  if (corpus === "talmud") return tractateSlug(tractateFromLink(entry.link));
  if (corpus === "michna") return tractateSlug(tractateFromLink(entry.link, true));
  if (corpus === "moussar") return moussarSlug(latinName(entry));
  if (corpus === "halakha") return halakhaSlug(entry);
  return tractateSlug(latinName(entry)); // tanakh parasha / book
}

/**
 * Le slug d'un livre de moussar : sans accents ni apostrophes, et tout ce qui
 * n'est ni lettre ni chiffre devient un tiret. « Chaar Habita'hon » →
 * chaar-habitahon, « Pélé Yoets, Aleph » → pele-yoets-aleph.
 */
export function moussarSlug(latin: string): string {
  return latin
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/['’‘`]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

/**
 * Moussar : le nom d'un livre précédé de son ouvrage (« Hovot Halévavot,
 * Chaar Habita'hon ») ; le Pélé Yoets porte déjà le sien (« Pélé Yoets,
 * Aleph »).
 */
function moussarName(entry: TextStudyJsonEntry): string {
  const book = latinLivre(entry.livre);
  const name = latinName(entry);
  return name.startsWith(book) ? name : `${book}, ${name}`;
}

/** Moussar : ce que compte un livre, des chapitres ou des sujets (Pélé Yoets). */
function moussarUnit(entry: TextStudyJsonEntry): { one: string; many: string } {
  return latinName(entry).startsWith(latinLivre(entry.livre))
    ? { one: "sujet", many: "Sujets" }
    : { one: "chapitre", many: "Chapitres" };
}

/**
 * Moussar : le titre d'une section. Un sujet du Pélé Yoets se nomme par son
 * numéro dans le livre, la lettre n'y ajoute rien (« Pélé Yoets, Sujet 11 :
 * אבירות לב ») ; un chapitre, par sa porte.
 */
function moussarSectionName(entry: TextStudyJsonEntry, section: TextSection): string {
  if (!isMultiSection(entry)) return moussarName(entry);
  const book = latinLivre(entry.livre);
  return latinName(entry).startsWith(book)
    ? `${book}, ${section.label}`
    : `${moussarName(entry)}, ${section.label}`;
}

/**
 * Halakha : le Kitsour, qui reprend les noms des lois (Chabbat, Tefila),
 * préfixe les siens pour ne pas les disputer au Choulhan Aroukh :
 * « Hilkhot Chabbat » → hilkhot-chabbat, le Kitsour « Chabbat » →
 * kitsour-chabbat.
 */
const isKitsour = (entry: TextStudyJsonEntry): boolean =>
  latinLivre(entry.livre).startsWith("Kitsour");

/**
 * Les livres du rayon Halakha. Ses entrées sont des groupes de lois, cent
 * cinquante et plus : la page du rayon montre d'abord ses livres, une carte
 * chacun, et la liste d'un livre s'ouvre à part (`?livre=`, voir StudyPage).
 */
export type HalakhaWork = "choulhan-aroukh" | "kitsour";

export const HALAKHA_WORKS: HalakhaWork[] = ["choulhan-aroukh", "kitsour"];

/** Le livre de halakha d'un « livre » du catalogue (« Choulhan Aroukh, Yoré Déa »). */
export const halakhaWorkOfLivre = (livre: string): HalakhaWork =>
  latinLivre(livre).startsWith("Kitsour") ? "kitsour" : "choulhan-aroukh";

export const isHalakhaWork = (value: unknown): value is HalakhaWork =>
  (HALAKHA_WORKS as unknown[]).includes(value);

function halakhaSlug(entry: TextStudyJsonEntry): string {
  const slug = moussarSlug(latinName(entry));
  return isKitsour(entry) ? `kitsour-${slug}` : slug;
}

/**
 * Halakha : le nom d'une entrée précédé de son livre (« Choulhan Aroukh,
 * Hilkhot Chabbat », « Kitsour Choulhan Aroukh, Chabbat »). La partie du
 * Choulhan Aroukh (Ora'h Hayim) n'y ajoute rien : les hilkhot la disent.
 */
function halakhaName(entry: TextStudyJsonEntry): string {
  return `${isKitsour(entry) ? "Kitsour Choulhan Aroukh" : "Choulhan Aroukh"}, ${latinName(entry)}`;
}

/** Halakha : le numéro du siman d'une section, celui du livre. */
const simanOf = (section: TextSection): number =>
  section.heading?.kind === "siman" ? section.heading.n : section.index;

/**
 * Halakha : le titre d'une section, le siman sous son numéro (« Choulhan
 * Aroukh, Hilkhot Chabbat, siman 242 ») ; son intitulé, en hébreu, reste
 * dans la page.
 */
function halakhaSectionName(entry: TextStudyJsonEntry, section: TextSection): string {
  return `${halakhaName(entry)}, siman ${simanOf(section)}`;
}

/** Ce que compte un livre de moussar ou de halakha, pour ses pages. */
function bookUnit(entry: TextStudyJsonEntry): { one: string; many: string } {
  if (corpusOf(entry) === "halakha") return { one: "siman", many: "Simanim" };
  return moussarUnit(entry);
}

/** Le nom d'un livre de moussar ou de halakha, son ouvrage devant. */
function bookName(entry: TextStudyJsonEntry): string {
  return corpusOf(entry) === "halakha" ? halakhaName(entry) : moussarName(entry);
}

/** Le moussar et la halakha : des livres nommés par leur ouvrage, sans partage. */
const isBookCorpus = (corpus: Corpus): boolean => corpus === "moussar" || corpus === "halakha";

/**
 * Globally-unique slug per entry. A few entries share a name (e.g. two Tanakh
 * "Shoftim"); we suffix later collisions deterministically (-2, -3…) by iterating
 * in the stable JSON order, so the same entry always gets the same URL.
 */
const slugByEntryId = new Map<number | string, string>();
{
  const usedByCorpus: Record<string, Set<string>> = {};
  for (const entry of catalogTexts) {
    const corpus = corpusOf(entry);
    if (!corpus) continue;
    const used = (usedByCorpus[corpus] ??= new Set());
    const base = baseSlug(entry);
    let slug = base;
    for (let i = 2; used.has(slug); i++) slug = `${base}-${i}`;
    used.add(slug);
    slugByEntryId.set(entry.id, slug);
  }
}

export function slugOf(entry: TextStudyJsonEntry): string {
  return slugByEntryId.get(entry.id) ?? baseSlug(entry);
}

/** Multi-section entries (Talmud, Michna) get a hub + one page per chapter. */
export const isMultiSection = (entry: TextStudyJsonEntry): boolean =>
  (entry.totalSections ?? 1) > 1;

/** Torah entries are parashiot ; the rest of the Tanakh corpus is plain books.
 * Exporté : dailyCycles s'en sert pour retrouver la paracha de la semaine. */
export const TORAH_LIVRES = new Set(["Berechit", "Chemot", "Vayikra", "Bamidbar", "Devarim"]);
const isParasha = (entry: TextStudyJsonEntry): boolean =>
  corpusOf(entry) === "tanakh" && TORAH_LIVRES.has(entry.livre);

const ETUDE = "/bibliotheque";

export const hubPath = (entry: TextStudyJsonEntry): string =>
  `${ETUDE}/${corpusOf(entry)}/${slugOf(entry)}`;

/** Canonical path of a given section (hub path itself for single-section texts). */
export const sectionPath = (entry: TextStudyJsonEntry, sectionIndex: number): string =>
  isMultiSection(entry) ? `${hubPath(entry)}/${sectionIndex}` : hubPath(entry);

// ---- Resolution (corpus + slug → entry), for the runtime view + build --------

const byCorpusSlug = new Map<string, TextStudyJsonEntry>();
for (const entry of catalogTexts) {
  const corpus = corpusOf(entry);
  if (corpus) byCorpusSlug.set(`${corpus}/${slugOf(entry)}`, entry);
}

export const entryByCorpusSlug = (corpus: string, slug: string): TextStudyJsonEntry | null =>
  byCorpusSlug.get(`${corpus}/${slug}`) ?? null;

/** Entries of a corpus in reading order (Tehilim numerically, others as listed). */
function corpusEntries(corpus: Corpus): TextStudyJsonEntry[] {
  const list = catalogTexts.filter((e) => corpusOf(e) === corpus);
  if (corpus === "tehilim") list.sort((a, b) => Number(slugOf(a)) - Number(slugOf(b)));
  return list;
}

// ---- HTML building -----------------------------------------------------------

function esc(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

const SHARE_NEW_SESSION = "/share-reading/new-session";

/** Render lines as Hebrew + (where vocalized) French phonetic.
 * `rubrics` : didascalies de tefila, en français, au-dessus de leur ligne. */
function linesHtml(lines: string[], numbered: boolean, rubrics: (string | null)[] = []): string {
  return lines
    .map((line, i) => {
      const tl = hasNiqqud(line) ? transliterate(line) : "";
      const num = numbered ? `<span class="verse-num">${i + 1}</span>\n        ` : "";
      const rubric = rubrics[i]
        ? `<span class="rubric" lang="fr">${esc(rubrics[i]!)}</span>\n        `
        : "";
      const tlHtml = tl ? `\n        <span class="tl" lang="fr">${esc(tl)}</span>` : "";
      return (
        `<li>\n        ${rubric}${num}<span class="he" lang="he" dir="rtl">${esc(line)}</span>` +
        `${tlHtml}\n      </li>`
      );
    })
    .join("\n      ");
}

/** Render a section's text (Talmud groups lines under daf sub-headers,
 * single-section Tanakh under chapter / montée sub-headers). */
function sectionTextHtml(section: TextSection, numbered: boolean): string {
  if (section.dafBlocks?.length) {
    return section.dafBlocks
      .map(
        (block) =>
          (block.daf ? `<h3 class="daf-label">Daf ${esc(block.daf)}</h3>\n` : "") +
          (block.comments
            ? `      <p>${esc(`Le livre n'imprime ici que des Tossafot, sur les dafim ${block.comments.from} à ${block.comments.to}.`)}</p>`
            : `      <ol class="reading-lines">\n      ${linesHtml(block.lines, false)}\n      </ol>`),
      )
      .join("\n      ");
  }
  if (section.blocks?.length) {
    // Tefila : les blocs du fil principal n'ont pas de titre ; la page
    // statique, sans date, montre aussi les ajouts conditionnels (`when`),
    // et les didascalies en français, elles font partie du texte.
    return section.blocks
      .map((block) => {
        const title = block.labelText?.fr ?? block.label;
        const rubrics = (block.paragraphs ?? []).map((p) => p.rubric?.fr ?? null);
        return (
          (title ? `<h3 class="daf-label">${esc(title)}</h3>\n      ` : "") +
          `<ol class="reading-lines">\n      ${linesHtml(block.lines, numbered, rubrics)}\n      </ol>`
        );
      })
      .join("\n      ");
  }
  return `<ol class="reading-lines">\n      ${linesHtml(section.he, numbered)}\n      </ol>`;
}

/**
 * The short intro of a text, for the prerendered page (in French) and for the
 * live reader (top of page, in the language of the interface: a paragraph in
 * French stood over the text in the Hebrew and English ones).
 *
 * - `shared`: a text one can read together.
 * - `solo`: the same without the sharing, for the liturgy.
 * - `study`: Moussar and halakha, where there is nothing to share, and not
 *   always a phonetic text (the Pele Yoets has no vowels to deduce it from).
 */
const READING_LEADS: Record<SupportedLocale, Record<"shared" | "solo" | "study", string>> = {
  fr: {
    shared:
      "Texte intégral en hébreu, accompagné de la phonétique pour le lire même sans maîtriser l'hébreu. Lisez-le seul ou partagez-en la lecture à plusieurs.",
    solo: "Texte intégral en hébreu, accompagné de la phonétique pour le lire même sans maîtriser l'hébreu.",
    study: "Texte intégral en hébreu, à étudier à son rythme.",
  },
  en: {
    shared:
      "The full Hebrew text, with a phonetic version for those who do not read Hebrew. Read it alone or share the reading with others.",
    solo: "The full Hebrew text, with a phonetic version for those who do not read Hebrew.",
    study: "The full Hebrew text, to study at your own pace.",
  },
  he: {
    shared: "הטקסט המלא בעברית, עם תעתיק פונטי. אפשר לקרוא לבד או לחלק את הקריאה בין כמה אנשים.",
    solo: "הטקסט המלא בעברית, עם תעתיק פונטי.",
    study: "הטקסט המלא בעברית, ללימוד בקצב שלכם.",
  },
};

/** The intro of a text; without one, that of a text one can share. */
export function readingLead(
  entry: TextStudyJsonEntry | null,
  locale: SupportedLocale = "fr",
): string {
  const leads = READING_LEADS[locale];
  if (!entry) return leads.shared;
  if (isBookCorpus(corpusOf(entry))) return leads.study;
  return isShareable(entry) ? leads.shared : leads.solo;
}

/** A short human title for a section, used in H1 / breadcrumbs. */
export function sectionHeading(entry: TextStudyJsonEntry, section: TextSection): string {
  const corpus = corpusOf(entry);
  if (corpus === "tehilim") return `Tehilim ${slugOf(entry)}, Psaume ${slugOf(entry)}`;
  if (corpus === "tanakh") {
    if (isParasha(entry)) return `Parashat ${latinName(entry)}`;
    return isMultiSection(entry) ? `${latinName(entry)}, ${section.label}` : latinName(entry);
  }
  // Liturgie : le nom seul, « Sli'hot Sli'hot » ou un libellé de section
  // n'apporteraient rien sur un texte unique.
  if (LITURGY_CORPORA.has(corpus)) return latinName(entry);
  if (corpus === "moussar") return moussarSectionName(entry, section);
  if (corpus === "halakha") return halakhaSectionName(entry, section);
  return `${CORPUS_LABEL[corpus]} ${latinName(entry)}, ${section.label}`;
}

function hubHeading(entry: TextStudyJsonEntry): string {
  if (isBookCorpus(corpusOf(entry))) return bookName(entry);
  return `${CORPUS_LABEL[corpusOf(entry)]} ${latinName(entry)}`;
}

// ---- Page metadata -----------------------------------------------------------

/**
 * Le sujet de la page, puis la plus longue des précisions (« en hébreu et
 * phonétique », « en hébreu ») qui tienne sous la limite d'un titre : un daf
 * de Talmud ou un siman au long nom de lois passait les 70 caractères, et le
 * moteur coupait le titre au milieu. Le nom du site suit, et tombe à son tour
 * s'il déborde (voir searchTitle).
 */
function titled(subject: string, ...qualifiers: string[]): string {
  const fits = qualifiers.find((q) => fitsInTitle(`${subject}${q}`)) ?? "";
  return `${subject}${fits} | ${SITE_NAME}`;
}

export function sectionTitle(entry: TextStudyJsonEntry, section: TextSection): string {
  const corpus = corpusOf(entry);
  if (corpus === "tehilim")
    return `Tehilim ${slugOf(entry)} en phonétique et en hébreu (Psaume ${slugOf(entry)}) | Petite Jérusalem`;
  if (corpus === "tanakh") {
    if (isParasha(entry))
      return `Parashat ${latinName(entry)} en hébreu et phonétique | Petite Jérusalem`;
    const sec = isMultiSection(entry) ? ` ${section.label}` : "";
    return `${latinName(entry)}${sec} en hébreu et phonétique | Petite Jérusalem`;
  }
  if (LITURGY_CORPORA.has(corpus))
    return `${latinName(entry)} en hébreu et phonétique | Petite Jérusalem`;
  if (corpus === "moussar") return titled(moussarSectionName(entry, section), " en hébreu");
  if (corpus === "halakha") return titled(halakhaSectionName(entry, section), " en hébreu");
  return titled(
    `${CORPUS_LABEL[corpus]} ${latinName(entry)} ${section.label}`,
    " en hébreu et phonétique",
    " en hébreu",
  );
}

export function sectionDescription(entry: TextStudyJsonEntry, section: TextSection): string {
  const corpus = corpusOf(entry);
  if (corpus === "moussar") {
    // La phonétique, seulement là où le texte est vocalisé ('Hovot Halévavot).
    const how = section.he.some(hasNiqqud) ? "en hébreu vocalisé, avec la phonétique" : "en hébreu";
    return `Lisez ${moussarSectionName(entry, section)} ${how}. Texte intégral, à étudier à votre rythme.`;
  }
  if (corpus === "halakha") {
    // Le Kitsour est vocalisé, le Choulhan Aroukh ne l'est pas ; ses
    // commentaires (Michna Broura, Chakh...) s'ouvrent séif par séif.
    const how = section.he.some(hasNiqqud) ? "en hébreu vocalisé, avec la phonétique" : "en hébreu";
    const meforshim = isKitsour(entry) ? "" : ", avec ses commentaires séif par séif";
    return `Lisez ${halakhaSectionName(entry, section)} ${how}${meforshim}. Texte intégral, à étudier à votre rythme.`;
  }
  const what =
    corpus === "tehilim"
      ? `le Tehilim ${slugOf(entry)} (Psaume ${slugOf(entry)})`
      : corpus === "tanakh"
        ? isParasha(entry)
          ? `la parasha ${latinName(entry)}`
          : isMultiSection(entry)
            ? `${latinName(entry)}, ${section.label.toLowerCase()}`
            : latinName(entry)
        : LITURGY_CORPORA.has(corpus)
          ? latinName(entry)
          : `${CORPUS_LABEL[corpus]} ${latinName(entry)}, ${section.label.toLowerCase()}`;
  return isShareable(entry)
    ? `Lisez ${what} en hébreu avec la phonétique pour le lire facilement. Texte intégral, navigation et partage de la lecture à plusieurs.`
    : `Lisez ${what} en hébreu avec la phonétique pour le lire facilement. Texte intégral, sur votre écran.`;
}

export function hubTitle(entry: TextStudyJsonEntry): string {
  if (isBookCorpus(corpusOf(entry)))
    return titled(bookName(entry), " en ligne, en hébreu", " en hébreu");
  return `${CORPUS_LABEL[corpusOf(entry)]} ${latinName(entry)} en ligne (hébreu + phonétique) | Petite Jérusalem`;
}

export function hubDescription(entry: TextStudyJsonEntry): string {
  if (isBookCorpus(corpusOf(entry))) {
    const { one } = bookUnit(entry);
    return `Lisez ${bookName(entry)} en ligne, ${one} par ${one}, en hébreu. Texte intégral, à étudier à votre rythme.`;
  }
  return `Lisez ${CORPUS_LABEL[corpusOf(entry)]} ${latinName(entry)} en ligne, chapitre par chapitre, en hébreu avec la phonétique. Texte intégral et partage de la lecture à plusieurs.`;
}

// ---- Bodies ------------------------------------------------------------------

const ctaHtml = `<p><a class="seo-cta" href="${SHARE_NEW_SESSION}">Partager cette lecture à plusieurs</a></p>`;

function relatedLinksHtml(entry: TextStudyJsonEntry): string {
  const corpus = corpusOf(entry);
  const items: string[] = [];
  if (isMultiSection(entry)) {
    const all = isBookCorpus(corpus) ? bookUnit(entry).many.toLowerCase() : "chapitres";
    items.push(
      `<li><a href="${hubPath(entry)}">Tous les ${all} de ${esc(latinName(entry))}</a></li>`,
    );
  }
  const list = listLinkHtml(corpus);
  if (list) items.push(list);
  // Un texte de liturgie remonte au Sidour, la page de tous les textes qu'on
  // dit (voir content/sidourSeo) ; les autres à la bibliothèque.
  if (LITURGY_CORPORA.has(corpus))
    items.push(`<li><a href="/sidour">Le Sidour : tefilot, brahot et textes des fêtes</a></li>`);
  else
    items.push(
      `<li><a href="/bibliotheque">Bibliothèque (Tehilim, Michna, Talmud, Tanakh)</a></li>`,
    );
  if (corpus === "tehilim") items.push(`<li><a href="/tehilim">Tehilim par intention</a></li>`);
  return items.join("\n        ");
}

/** Build the body of a single reading page (one section). */
export function buildSectionBody(
  entry: TextStudyJsonEntry,
  content: TextContent,
  section: TextSection,
  /**
   * Encart HTML posé sous le chapeau : le prérendu y met la date de lecture
   * d'une paracha (voir parashaSeoPages.ts), qui demande hebcal et n'a donc
   * pas sa place dans ce module, chargé par les vues.
   */
  note = "",
): string {
  const corpus = corpusOf(entry);
  // Un siman seul garde ses numéros de séif.
  const numbered = (entry.totalSections ?? 1) > 1 || corpus === "tanakh" || corpus === "halakha";

  // Prev/next: adjacent chapter within a multi-section text, else adjacent entry.
  let nav = "";
  if (isMultiSection(entry)) {
    const idx = content.sections.findIndex((s) => s.index === section.index);
    const prev = idx > 0 ? content.sections[idx - 1] : null;
    const next = idx >= 0 && idx < content.sections.length - 1 ? content.sections[idx + 1] : null;
    const prevHtml = prev
      ? `<a class="prev" href="${sectionPath(entry, prev.index)}">← ${esc(prev.label)}</a>`
      : "<span></span>";
    const nextHtml = next
      ? `<a class="next" href="${sectionPath(entry, next.index)}">${esc(next.label)} →</a>`
      : "<span></span>";
    nav = `${prevHtml}\n      ${nextHtml}`;
  } else if (!isLiturgy(entry)) {
    // Pas de précédent/suivant sur la liturgie : les brahot ne se suivent pas.
    const siblings = corpusEntries(corpus);
    const idx = siblings.findIndex((e) => e.id === entry.id);
    const prev = idx > 0 ? siblings[idx - 1] : null;
    const next = idx >= 0 && idx < siblings.length - 1 ? siblings[idx + 1] : null;
    const prevHtml = prev
      ? `<a class="prev" href="${hubPath(prev)}">← ${esc(corpus === "tehilim" ? `Tehilim ${slugOf(prev)}` : latinName(prev))}</a>`
      : "<span></span>";
    const nextHtml = next
      ? `<a class="next" href="${hubPath(next)}">${esc(corpus === "tehilim" ? `Tehilim ${slugOf(next)}` : latinName(next))} →</a>`
      : "<span></span>";
    nav = `${prevHtml}\n      ${nextHtml}`;
  }

  return `
  <main class="seo-article reading-page">
    <h1>${esc(sectionHeading(entry, section))}</h1>
    <p class="seo-lead">${readingLead(entry)}</p>
    ${note}

    ${isShareable(entry) ? ctaHtml : ""}

    <section class="seo-section">
      ${sectionTextHtml(section, numbered)}
    </section>

    ${nav ? `<nav class="reading-nav" aria-label="Navigation">\n      ${nav}\n    </nav>` : ""}

    <section class="seo-section">
      <h2>Aller plus loin</h2>
      <ul>
        ${relatedLinksHtml(entry)}
      </ul>
    </section>
  </main>`;
}

/** Build the hub body of a multi-section text (chapter list). */
export function buildHubBody(entry: TextStudyJsonEntry, content: TextContent): string {
  const rows = content.sections
    .map((s) => `<li><a href="${sectionPath(entry, s.index)}">${esc(s.label)}</a></li>`)
    .join("\n        ");
  // Moussar et halakha : des chapitres, des sujets ou des simanim, et pas
  // toujours de phonétique.
  const moussar = isBookCorpus(corpusOf(entry)) ? bookUnit(entry) : null;
  const lead = moussar
    ? `Lisez ${esc(bookName(entry))} en ligne, ${moussar.one} par ${moussar.one}, en hébreu.`
    : `Lisez ${esc(CORPUS_LABEL[corpusOf(entry)])} ${esc(latinName(entry))} en ligne, chapitre par
      chapitre, en hébreu avec la phonétique.`;
  return `
  <main class="seo-article reading-page">
    <h1>${esc(hubHeading(entry))}</h1>
    <p class="seo-lead">
      ${lead}
    </p>

    ${isShareable(entry) ? ctaHtml : ""}

    <section class="seo-section">
      <h2>${moussar?.many ?? "Chapitres"}</h2>
      <ul class="chapter-list">
        ${rows}
      </ul>
    </section>

    <section class="seo-section">
      <h2>Aller plus loin</h2>
      <ul>
        ${listLinkHtml(corpusOf(entry))}
        <li><a href="/bibliotheque">Bibliothèque (Tehilim, Michna, Talmud, Tanakh)</a></li>
      </ul>
    </section>
  </main>`;
}

// ---- JSON-LD -----------------------------------------------------------------

function breadcrumb(items: { name: string; path: string }[]): Record<string, unknown> {
  return {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: items.map((it, i) => ({
      "@type": "ListItem",
      position: i + 1,
      name: it.name,
      item: `${SITE_URL}${it.path}`,
    })),
  };
}

export function sectionJsonLd(
  entry: TextStudyJsonEntry,
  section: TextSection,
): Record<string, unknown>[] {
  const corpus = corpusOf(entry);
  const trail = [
    { name: "Accueil", path: "/" },
    { name: "Bibliothèque", path: "/bibliotheque" },
  ];
  if (isMultiSection(entry)) trail.push({ name: latinName(entry), path: hubPath(entry) });
  trail.push({ name: sectionHeading(entry, section), path: sectionPath(entry, section.index) });
  return [
    breadcrumb(trail),
    {
      "@context": "https://schema.org",
      "@type": "CreativeWork",
      name: sectionHeading(entry, section),
      inLanguage: ["he", "fr"],
      isPartOf: { "@type": "CreativeWork", name: CORPUS_LABEL[corpus] },
      url: `${SITE_URL}${sectionPath(entry, section.index)}`,
    },
  ];
}

export function hubJsonLd(entry: TextStudyJsonEntry): Record<string, unknown>[] {
  return [
    breadcrumb([
      { name: "Accueil", path: "/" },
      { name: "Bibliothèque", path: "/bibliotheque" },
      { name: latinName(entry), path: hubPath(entry) },
    ]),
  ];
}

// ---- Pages de corpus (/bibliotheque/<corpus>) ------------------------------
//
// La liste des livres d'un corpus n'existait que dans la vue (StudyPage) : un
// robot sans JavaScript recevait la coquille vide, et les ~1 200 pages de
// lecture n'étaient reliées entre elles que par le sitemap et leurs voisines.
// Une page statique par corpus, avec chaque livre en lien, donne aux moteurs
// le chemin accueil → bibliothèque → corpus → livre → chapitre.
//
// La liturgie (Sidour, Moadim, Brahot) n'a plus de liste par corpus : ses
// textes se rangent tous sur /sidour (content/sidourSeo), et les trois
// anciennes adresses y sont redirigées (firebase.json).

/** Les corpus qui ont une page de liste dans la bibliothèque : l'étude. */
export type ListedCorpus = "tehilim" | "michna" | "talmud" | "tanakh" | "moussar" | "halakha";

export const corpusPath = (corpus: ListedCorpus): string => `${ETUDE}/${corpus}`;

export const LISTED_CORPORA: ListedCorpus[] = [
  "tehilim",
  "michna",
  "talmud",
  "tanakh",
  "moussar",
  "halakha",
];

const isListedCorpus = (corpus: Corpus): corpus is ListedCorpus =>
  (LISTED_CORPORA as Corpus[]).includes(corpus);

/** Le lien vers la liste d'un corpus d'étude, rien pour la liturgie. */
function listLinkHtml(corpus: Corpus): string {
  return isListedCorpus(corpus)
    ? `<li><a href="${corpusPath(corpus)}">${esc(CORPUS_SEO[corpus].listLabel)}</a></li>`
    : "";
}

type CorpusSeo = {
  title: string;
  description: string;
  h1: string;
  lead: string;
  /** Le libellé du lien vers la liste, depuis une page de lecture. */
  listLabel: string;
};

const CORPUS_SEO: Record<ListedCorpus, CorpusSeo> = {
  tehilim: {
    title: "Les 150 Tehilim (Psaumes) en hébreu et phonétique | Petite Jérusalem",
    description:
      "Le livre des Tehilim en ligne : les 150 psaumes, chacun sur sa page, en hébreu avec la phonétique. À lire seul, selon le jour du mois, ou à partager à plusieurs pour une refoua chelema.",
    h1: "Tehilim : les 150 Psaumes en ligne",
    lead: "Le sefer Tehilim complet, psaume par psaume, en hébreu avec la phonétique pour le lire même sans maîtriser l'hébreu. Chaque psaume a sa page ; les cinq livres (sefarim) suivent l'ordre du texte.",
    listLabel: "Tous les Tehilim (150 psaumes)",
  },
  michna: {
    title: "La Michna en ligne, traité par traité | Petite Jérusalem",
    description:
      "Les six ordres (sedarim) de la Michna en ligne : chaque traité (massekhet) chapitre par chapitre, en hébreu avec la phonétique, à lire seul ou à répartir entre plusieurs personnes.",
    h1: "La Michna en ligne : les six sedarim",
    lead: "Zeraim, Moed, Nashim, Nezikin, Kodashim, Toharot : les traités de la Michna, chapitre par chapitre, en hébreu avec la phonétique.",
    listLabel: "Tous les traités de la Michna",
  },
  talmud: {
    title: "Le Talmud Bavli en ligne, traité par traité | Petite Jérusalem",
    description:
      "Les traités (massekhtot) du Talmud de Babylone en ligne, chapitre par chapitre, en hébreu avec la phonétique. Répartissez les dapim entre plusieurs personnes pour finir le Chass ensemble.",
    h1: "Le Talmud Bavli en ligne : les traités",
    lead: "La Guemara, traité par traité et chapitre par chapitre, en hébreu avec la phonétique. C'est aussi le point de départ pour se répartir le Chass à plusieurs jusqu'au siyoum.",
    listLabel: "Tous les traités du Talmud",
  },
  tanakh: {
    title: "Le Tanakh en ligne : Torah, Neviim et Ketouvim | Petite Jérusalem",
    description:
      "Le Tanakh en ligne : la Torah paracha par paracha, les Neviim (Prophètes) et les Ketouvim (Écrits), en hébreu avec la phonétique, texte intégral.",
    h1: "Le Tanakh en ligne : Torah, Neviim, Ketouvim",
    lead: "Les 54 parachiot de la Torah, puis les livres des Prophètes et des Écrits, en hébreu avec la phonétique.",
    listLabel: "Tout le Tanakh (parachiot et livres)",
  },
  moussar: {
    title: "Moussar : 'Hovot Halévavot et Pélé Yoets en hébreu | Petite Jérusalem",
    description:
      "Les livres de moussar en ligne, en hébreu : les dix portes de 'Hovot Halévavot, dont le Chaar Habita'hon (la porte de la confiance en Dieu), et le Pélé Yoets, sujet par sujet, de Aleph à Tav.",
    h1: "Moussar : 'Hovot Halévavot et Pélé Yoets",
    lead: "Le travail des midot, livre par livre : 'Hovot Halévavot de Rabbénou Ba'hya, l'introduction de l'auteur puis ses dix portes, chapitre par chapitre, en hébreu vocalisé avec la phonétique ; le Pélé Yoets de Rabbi Eliezer Papo, ses sujets rangés de Aleph à Tav, chacun sur sa page.",
    listLabel: "Tous les livres de moussar",
  },
  halakha: {
    title: "Halakha : Choulhan Aroukh et Kitsour en hébreu | Petite Jérusalem",
    description:
      "La halakha en hébreu : le Choulhan Aroukh loi par loi, avec la Michna Broura, le Chakh, le Taz et les autres commentaires séif par séif, et le Kitsour Choulhan Aroukh vocalisé.",
    h1: "Halakha : Choulhan Aroukh et Kitsour Choulhan Aroukh",
    lead: "Le Choulhan Aroukh de Rabbi Yossef Karo, avec les gloses du Rama : Ora'h Hayim, Yoré Déa, Even Haezer et Hochen Michpat, rangés par lois (Hilkhot Chabbat, Hilkhot Pessa'h...), siman par siman, et pour chaque séif ses commentaires. Puis le Kitsour Choulhan Aroukh de Rabbi Chlomo Ganzfried, en hébreu vocalisé avec la phonétique.",
    listLabel: "Tous les livres de halakha",
  },
};

export const corpusTitle = (corpus: ListedCorpus): string => CORPUS_SEO[corpus].title;
export const corpusDescription = (corpus: ListedCorpus): string => CORPUS_SEO[corpus].description;

/** Le nom latin d'un livre ou d'un ordre : « זרעים (Zeraim) » → « Zeraim ». */
function latinLivre(livre: string): string {
  const m = livre.match(/\(([^)]+)\)\s*$/);
  return (m ? m[1] : livre).trim();
}

/** Le libellé d'un livre dans la liste de son corpus. */
function corpusItemLabel(entry: TextStudyJsonEntry): string {
  return corpusOf(entry) === "tehilim" ? `Tehilim ${slugOf(entry)}` : latinName(entry);
}

/** Les livres d'un corpus, groupés par ordre ou par sefer, dans l'ordre du texte. */
function corpusGroups(corpus: ListedCorpus): { label: string; entries: TextStudyJsonEntry[] }[] {
  const groups = new Map<string, TextStudyJsonEntry[]>();
  for (const entry of corpusEntries(corpus)) {
    const key = latinLivre(entry.livre);
    groups.set(key, [...(groups.get(key) ?? []), entry]);
  }
  return [...groups].map(([label, entries]) => ({ label, entries }));
}

/** Le corps de la page d'un corpus : ses livres, chacun en lien. */
export function buildCorpusBody(corpus: ListedCorpus): string {
  const seo = CORPUS_SEO[corpus];
  const groups = corpusGroups(corpus);
  const single = groups.length === 1;
  const sections = groups
    .map(({ label, entries }) => {
      const rows = entries
        .map((e) => `<li><a href="${hubPath(e)}">${esc(corpusItemLabel(e))}</a></li>`)
        .join("\n        ");
      return `<section class="seo-section">
      ${single ? "" : `<h2>${esc(label)}</h2>`}
      <ul class="chapter-list">
        ${rows}
      </ul>
    </section>`;
    })
    .join("\n\n    ");

  const others = LISTED_CORPORA.filter((c) => c !== corpus)
    .map((c) => `<li><a href="${corpusPath(c)}">${esc(CORPUS_SEO[c].listLabel)}</a></li>`)
    .join("\n        ");
  const extra =
    corpus === "tehilim"
      ? `<li><a href="/tehilim">Quels Tehilim lire selon l'intention</a></li>
        <li><a href="/partage-tehilim">Partager les Tehilim à plusieurs</a></li>`
      : corpus === "talmud"
        ? `<li><a href="/finir-le-chass">Finir le Chass à plusieurs</a></li>`
        : corpus === "tanakh"
          ? `<li><a href="/paracha">La paracha de la semaine</a></li>`
          : "";
  const shareable = !SOLO_CORPORA.has(corpus);

  return `
  <main class="seo-article reading-page">
    <h1>${esc(seo.h1)}</h1>
    <p class="seo-lead">${esc(seo.lead)}</p>

    ${shareable ? ctaHtml : ""}

    ${sections}

    <section class="seo-section">
      <h2>Aller plus loin</h2>
      <ul>
        ${extra}
        ${others}
        <li><a href="/sidour">Le Sidour : tefilot, brahot et textes des fêtes</a></li>
        <li><a href="/bibliotheque">Bibliothèque (Tehilim, Michna, Talmud, Tanakh)</a></li>
      </ul>
    </section>
  </main>`;
}

export function corpusJsonLd(corpus: ListedCorpus): Record<string, unknown>[] {
  return [
    breadcrumb([
      { name: "Accueil", path: "/" },
      { name: "Bibliothèque", path: "/bibliotheque" },
      { name: CORPUS_LABEL[corpus], path: corpusPath(corpus) },
    ]),
    {
      "@context": "https://schema.org",
      "@type": "ItemList",
      name: CORPUS_SEO[corpus].h1,
      itemListElement: corpusEntries(corpus).map((e, i) => ({
        "@type": "ListItem",
        position: i + 1,
        name: corpusItemLabel(e),
        url: `${SITE_URL}${hubPath(e)}`,
      })),
    },
  ];
}

/** All study entries (used by the prerender to iterate every corpus). */
export const studyEntries = catalogTexts.filter((e) => Boolean(corpusOf(e)));
