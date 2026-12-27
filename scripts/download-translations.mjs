/**
 * Télécharge les traductions libres des textes de la bibliothèque et les
 * aligne, ligne à ligne, sur nos fichiers hébreux.
 *
 * Lancer avec : node scripts/download-translations.mjs [--only=mishna] [--lang=fr]
 * La sortie va dans public/texts/traductions/<langue>/, au même chemin que le
 * fichier hébreu qu'elle traduit (texts/mishna/berakhot.json →
 * texts/traductions/fr/mishna/berakhot.json), avec un index
 * (texts/traductions/index.json) qui dit, pour chaque fichier hébreu, les
 * langues dans lesquelles il se lit.
 *
 * Quelles traductions : seulement des traductions humaines publiées, dans le
 * domaine public ou sous une licence qui permet de les reprendre en citant
 * leur auteur. Le registre, avec les raisons de chaque choix, est
 * docs/traductions.md ; la liste VERSIONS ci-dessous le suit, et rien d'autre
 * n'entre. On lit le fichier de chaque version par son titre exact, jamais un
 * « merged » de Sefaria, qui mêle des versions aux licences différentes.
 *
 * L'alignement se fait par le contenu, pas par la position. Nos fichiers
 * hébreux redécoupent souvent Sefaria (une paracha en montées, les douze
 * petits prophètes en un livre, un paragraphe du moussar coupé à ses <br>) :
 * chaque ligne hébraïque est donc retrouvée dans l'hébreu de Sefaria par ses
 * seules lettres, et reçoit la traduction du segment où elle se trouve. Une
 * ligne qu'on ne retrouve pas reste sans traduction : un trou se voit, une
 * traduction décalée d'un verset se lirait sans qu'on le remarque.
 *
 * Un fichier de traduction a la forme du fichier hébreu qu'il traduit, chaque
 * chaîne d'hébreu remplacée par sa traduction (vide quand il n'y en a pas) :
 *
 *   { "lang": "fr", "sources": [ … ], "text": <la forme de `he`> }
 *
 * Pour le moussar, `text` suit `sections` (une liste de listes) ; pour les
 * Tehilim, il suit l'objet des 150 psaumes. Le lecteur parcourt l'hébreu et la
 * traduction ensemble (textService.alignTranslation), si bien qu'il découpe
 * les deux de la même façon. Seuls <b> et <i> restent dans le texte traduit :
 * le Talmud de Steinsaltz met sa traduction littérale en gras et son
 * explication en romain, et la différence fait partie du texte.
 */

import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const TEXTS = join(ROOT, "public", "texts");
const OUT = join(TEXTS, "traductions");
const CACHE = join(ROOT, "node_modules", ".cache", "sefaria-translations");
const BOOKS_URL = "https://raw.githubusercontent.com/Sefaria/Sefaria-Export/master/books.json";

const arg = (name) => process.argv.find((a) => a.startsWith(`--${name}=`))?.split("=")[1] ?? null;
const ONLY = arg("only");
const ONLY_LANG = arg("lang");

// ---------- Ce qu'on reprend, et comment on le cite ----------

/**
 * Les licences qu'on accepte (docs/traductions.md, « La licence de l'app nous
 * ouvre le non commercial »), avec leur texte de référence. Une version dont
 * Sefaria donne une autre licence (ou « unknown ») n'entre pas, sauf si
 * CREDITS en établit une (une œuvre dont l'auteur est mort depuis plus de
 * soixante-dix ans est dans le domaine public, quoi qu'en dise la fiche).
 */
const LICENSES = {
  "Public Domain": null,
  CC0: "https://creativecommons.org/publicdomain/zero/1.0/",
  "CC-BY": "https://creativecommons.org/licenses/by/3.0/",
  "CC-BY-SA": "https://creativecommons.org/licenses/by-sa/3.0/",
  "CC-BY-NC": "https://creativecommons.org/licenses/by-nc/4.0/",
};

/**
 * Comment chaque version se cite : son nom, son auteur, sa date, son éditeur.
 * Le lecteur l'affiche au pied du texte, avec la licence et le lien vers la
 * source. `license` ne se donne que pour corriger la fiche de Sefaria.
 */
const CREDITS = {
  "The Koren Jerusalem Bible": {
    name: "The Koren Jerusalem Bible",
    by: "Harold Fisch",
    publisher: "Koren Publishers Jerusalem",
  },
  "Mishnah Yomit by Dr. Joshua Kulp": {
    name: "Mishnah Yomit",
    by: "Joshua Kulp",
    publisher: "Conservative Yeshiva",
  },
  "William Davidson Edition - English": {
    name: "The William Davidson Talmud (Koren Noé)",
    by: "Adin Even-Israel Steinsaltz",
    publisher: "Koren Publishers Jerusalem",
  },
  "The Jerusalem Talmud, translation and commentary by Heinrich W. Guggenheimer. Berlin, De Gruyter, 1999-2015":
    {
      name: "The Jerusalem Talmud",
      by: "Heinrich W. Guggenheimer",
      year: "1999-2015",
      publisher: "De Gruyter",
    },
  "Rashi Chumash, Metsudah Publications, 2009": {
    name: "Metsudah Rashi Chumash",
    by: "Avrohom Davis",
    year: "2009",
    publisher: "Metsudah Publications",
  },
  "Duties of the Heart, trans. Rabbi Yosef Sebag": {
    name: "Duties of the Heart",
    by: "Yosef Sebag",
  },
  "Duties of the Heart, trans. by Rabbi Moses Hyamson, New York, 1925": {
    name: "Duties of the Heart",
    by: "Moses Hyamson",
    year: "1925",
    publisher: "Bloch",
  },
  "Bible du Rabbinat 1899 [fr]": {
    name: "Bible du Rabbinat",
    by: "Zadoc Kahn",
    year: "1899-1906",
  },
  // Schwab est mort en 1918 : la fiche de Sefaria dit « unknown » sur le
  // Talmud de Jérusalem, « Public Domain » sur les mishnayot qu'elle en a
  // extraites. C'est la même traduction, dans le domaine public.
  "Le Talmud de Jérusalem, traduit par Moise Schwab, 1878-1890 [fr]": {
    name: "Le Talmud de Jérusalem",
    by: "Moïse Schwab",
    year: "1871-1890",
    license: "Public Domain",
  },
  "Maximes des Pères, trans. by Rabbi Rivon Krygier, 2023 [fr]": {
    name: "Maximes des Pères",
    by: "Rivon Krygier",
    year: "2023",
  },
  // Halakha: the Kitzur in full, then the published translations of parts
  // of the Shulchan Arukh (rabbinical theses, Denburg's code, Feinberg's
  // laws of charity), then what volunteers translated (docs/traductions.md,
  // "Halakha").
  "Kitzur Shulchan Aruch, trans. Rabbi Avrohom Davis, Metsudah Pub., 1996": {
    name: "Metsudah Kitzur Shulchan Aruch",
    by: "Avrohom Davis",
    year: "1996",
    publisher: "Metsudah Publications",
  },
  "Hilkhot Yom ha-Kippurim, trans. by Jan M. Brahms. HUC, 1976": {
    name: "Hilkhot Yom ha-Kippurim",
    by: "Jan M. Brahms",
    year: "1976",
    publisher: "Hebrew Union College",
  },
  "Hilchot Kidushin, trans. by Steven H. Garten. HUC, 1975": {
    name: "Hilchot Kidushin",
    by: "Steven H. Garten",
    year: "1975",
    publisher: "Hebrew Union College",
  },
  "Hupah veKiddushin, trans. by Norman T. Roman. HUC, 1975": {
    name: "Hupah veKiddushin",
    by: "Norman T. Roman",
    year: "1975",
    publisher: "Hebrew Union College",
  },
  "Code of Hebrew Law by Chaim N. Denburg, Montreal, 1955": {
    name: "Code of Hebrew Law",
    by: "Chaim N. Denburg",
    year: "1955",
  },
  "Section on Charity, trans. Louis Feinberg. N.Y. School of Philanthropy, 1915": {
    name: "Section on Charity",
    by: "Louis Feinberg",
    year: "1915",
    publisher: "New York School of Philanthropy",
  },
  // The translation carries the call numbers of its notes, « (1) [1] »,
  // whose notes Sefaria does not have.
  "Laws of Salting Meat -- Rabbi Ari Enkin": {
    name: "Laws of Salting Meat",
    by: "Ari Enkin",
    strip: /\s*[([]\d+[)\]]/g,
  },
  // CC-BY-SA for Orach Chayim and Even HaEzer, "unknown" for the others.
  "Wikisource Shulchan Aruch": { name: "Wikisource", by: "Wikisource", licenseByBook: true },
  "Wikisource English Shulchan Aruch": { name: "Wikisource", by: "Wikisource" },
  "Wikisource Shulchan Aruch - English": { name: "Wikisource", by: "Wikisource" },
  // The commentaries (docs/traductions.md, "The commentaries").
  "The Judaica Press complete Tanach with Rashi, translated by A. J. Rosenberg": {
    name: "The Judaica Press Complete Tanach with Rashi",
    by: "A. J. Rosenberg",
    publisher: "Judaica Press",
  },
  "The Metsudah Tanach series, Lakewood, N.J": {
    name: "The Metsudah Tanach Series",
    by: "Metsudah Publications",
  },
  "The Book of Joshua, Metsudah Publications, 1997": {
    name: "The Book of Joshua",
    by: "Metsudah Publications",
    year: "1997",
  },
  "The Metsudah Five Megillot, Lakewood, N.J., 2001": {
    name: "The Metsudah Five Megillot",
    by: "Metsudah Publications",
    year: "2001",
  },
  // CC-BY for some tractates, "unknown" for the others: those are left out.
  "Bartenura on Mishnah, trans. by Rabbi Robert Alpert, 2020": {
    name: "Bartenura on Mishnah",
    by: "Robert Alpert",
    year: "2020",
    licenseByBook: true,
  },
  "Tosafot Yom Tov on Avot, trans. Dov Dukhovny, 2018": {
    name: "Tosafot Yom Tov on Avot",
    by: "Dov Dukhovny",
    year: "2018",
  },
  "Sefaria Community Translation": {
    name: "Sefaria Community Translation",
    by: "Sefaria Community",
  },
};

/** How a translator's name reads in the credit of the French made from it by AI. */
const FRENCH_NAMES = { "Sefaria Community": "Communauté Sefaria" };

/**
 * Les versions retenues, par langue et par corpus, dans l'ordre où elles se
 * consultent : une ligne prend la traduction de la première version qui en a
 * une. Le moussar complète ainsi Sebag par Hyamson, le Talmud complète
 * Steinsaltz par Guggenheimer (Chekalim, qui est du Talmud de Jérusalem) et
 * par Kulp (Kinim et Midot, sans guemara).
 */
const VERSIONS = {
  en: {
    tanakh: ["The Koren Jerusalem Bible"],
    tehilim: ["The Koren Jerusalem Bible"],
    mishna: ["Mishnah Yomit by Dr. Joshua Kulp"],
    talmud: [
      "William Davidson Edition - English",
      "The Jerusalem Talmud, translation and commentary by Heinrich W. Guggenheimer. Berlin, De Gruyter, 1999-2015",
      "Mishnah Yomit by Dr. Joshua Kulp",
    ],
    rashi: ["Rashi Chumash, Metsudah Publications, 2009"],
    "rashi-nach": [
      "The Judaica Press complete Tanach with Rashi, translated by A. J. Rosenberg",
      "The Metsudah Tanach series, Lakewood, N.J",
      "The Book of Joshua, Metsudah Publications, 1997",
      "The Metsudah Five Megillot, Lakewood, N.J., 2001",
    ],
    "mishna-meforshim": [
      "Bartenura on Mishnah, trans. by Rabbi Robert Alpert, 2020",
      "Tosafot Yom Tov on Avot, trans. Dov Dukhovny, 2018",
    ],
    // As for the Shulchan Arukh itself, the community translation is all
    // there is.
    "halakha-meforshim": ["Sefaria Community Translation"],
    moussar: [
      "Duties of the Heart, trans. Rabbi Yosef Sebag",
      "Duties of the Heart, trans. by Rabbi Moses Hyamson, New York, 1925",
    ],
    // The Sefaria Community Translation, anonymous and unreviewed, comes
    // last: for the Shulchan Arukh it is the only one that covers much
    // (owner's decision, December 2026; docs/traductions.md).
    halakha: [
      "Kitzur Shulchan Aruch, trans. Rabbi Avrohom Davis, Metsudah Pub., 1996",
      "Hilkhot Yom ha-Kippurim, trans. by Jan M. Brahms. HUC, 1976",
      "Hilchot Kidushin, trans. by Steven H. Garten. HUC, 1975",
      "Hupah veKiddushin, trans. by Norman T. Roman. HUC, 1975",
      "Code of Hebrew Law by Chaim N. Denburg, Montreal, 1955",
      "Section on Charity, trans. Louis Feinberg. N.Y. School of Philanthropy, 1915",
      "Laws of Salting Meat -- Rabbi Ari Enkin",
      "Wikisource Shulchan Aruch",
      "Wikisource English Shulchan Aruch",
      "Wikisource Shulchan Aruch - English",
      "Sefaria Community Translation",
    ],
  },
  fr: {
    tanakh: ["Bible du Rabbinat 1899 [fr]"],
    tehilim: ["Bible du Rabbinat 1899 [fr]"],
    mishna: [
      "Le Talmud de Jérusalem, traduit par Moise Schwab, 1878-1890 [fr]",
      "Maximes des Pères, trans. by Rabbi Rivon Krygier, 2023 [fr]",
    ],
    talmud: ["Le Talmud de Jérusalem, traduit par Moise Schwab, 1878-1890 [fr]"],
    // Pas de traduction française humaine : seul le dépôt IA les remplit.
    rashi: [],
    "rashi-nach": [],
    "mishna-meforshim": [],
    "halakha-meforshim": [],
    moussar: [],
    // Jean de Pavly's « Rituel du judaïsme » (1898, Yoreh De'ah 1 to 220)
    // is in the public domain but was set aside (owner's decision,
    // December 2026): the French comes from the English, by AI.
    halakha: [],
  },
};

/**
 * Lines left without a translation, each with its reason: their version at
 * Sefaria is that of another comment, or says something else than the
 * Hebrew (see « The commentaries » in docs/traductions.md). By file, then by
 * the line's key.
 */
const REJECTED = JSON.parse(readFileSync(join(ROOT, "data", "traductions-ecartees.json"), "utf8"));

// A reason alone sets the comment aside in every language; { "en": reason }
// only in English, where the French, read against the Hebrew, is right.
const onlyEnglishIsWrong = (rel, key) => typeof REJECTED[rel]?.[key] === "object";
const isRejected = (rel, key, lang) => {
  const entry = REJECTED[rel]?.[key];
  return typeof entry === "object" ? lang in entry : Boolean(entry);
};

/**
 * Le dépôt des traductions françaises assistées par IA (voir
 * scripts/translate-ia.mjs et docs/traduction-ia.md), par fichier, à la clé
 * de la ligne dans la forme de son hébreu. Il vient en dernier : une ligne
 * qu'une traduction humaine couvre ne prend jamais la version IA.
 */
const IA_STORE = join(ROOT, "data", "traductions-ia");
const readIaStore = (lang, rel) => {
  const path = join(IA_STORE, lang, rel);
  return existsSync(path) ? JSON.parse(readFileSync(path, "utf8")) : null;
};

// ---------- Les corpus : nos fichiers, et les livres de Sefaria où les retrouver ----------

const isTanakhBook = (b) =>
  b.categories[0] === "Tanakh" &&
  b.categories.length === 2 &&
  ["Torah", "Prophets", "Writings"].includes(b.categories[1]);
const isMishnah = (b) => b.categories[0] === "Mishnah" && /^Seder /.test(b.categories[1] ?? "");
const isBavli = (b) =>
  b.categories[0] === "Talmud" &&
  b.categories[1] === "Bavli" &&
  /^Seder /.test(b.categories[2] ?? "");
const RASHI = new Set(
  ["Genesis", "Exodus", "Leviticus", "Numbers", "Deuteronomy"].map((b) => `Rashi on ${b}`),
);
const HALAKHA_BOOKS = new Set([
  "Kitzur Shulchan Arukh",
  "Shulchan Arukh, Orach Chayim",
  "Shulchan Arukh, Yoreh De'ah",
  "Shulchan Arukh, Even HaEzer",
  "Shulchan Arukh, Choshen Mishpat",
]);
/** The Sefaria link of each halakha entry of the catalog: it names its book. */
const HALAKHA_LINKS = new Map(
  JSON.parse(readFileSync(join(ROOT, "src", "datas", "textStudies.json"), "utf8"))
    .textStudies.filter((t) => t.type === "Halakha")
    .map((t) => [String(t.id), t.link]),
);

/** The book of the Shulchan Arukh (Sefaria's title) an entry of the catalog reads. */
const halakhaBook = (id) =>
  decodeURIComponent(HALAKHA_LINKS.get(id) ?? "")
    .match(/sefaria\.org\/(.+)\.\d+$/)?.[1]
    .replace(/_/g, " ");

const NACH_BOOKS = [
  ...["Joshua", "Judges", "I Samuel", "II Samuel", "I Kings", "II Kings", "Isaiah", "Jeremiah"],
  ...["Ezekiel", "Hosea", "Joel", "Amos", "Obadiah", "Jonah", "Micah", "Nahum", "Habakkuk"],
  ...["Zephaniah", "Haggai", "Zechariah", "Malachi", "Psalms", "Proverbs", "Job"],
  ...["Song of Songs", "Ruth", "Lamentations", "Ecclesiastes", "Esther", "Daniel", "Ezra"],
  ...["Nehemiah", "I Chronicles", "II Chronicles"],
];
const RASHI_NACH = new Set(NACH_BOOKS.map((b) => `Rashi on ${b}`));

/** A tractate of our files (« bava-kamma ») and its name at Sefaria. */
const tractateKey = (title) =>
  title
    .toLowerCase()
    .replace(/^(mishnah|pirkei) /, "")
    .replace(/'/g, "")
    .replace(/ /g, "-");
const TRACTATE_ALIASES = { keilim: "kelim", toharot: "tahorot" };

/** Who comments the Shulchan Arukh: the key in our files, Sefaria's title. */
const HALAKHA_COMMENTATORS = {
  mishnaBerura: () => "Mishnah Berurah",
  magenAvraham: () => "Magen Avraham",
  taz: (book) => `Turei Zahav on ${book}`,
  chaareiTechouva: (book) => `Sha'arei Teshuvah on ${book}`,
  baerHetev: (book) => `Ba'er Hetev on ${book}`,
  chakh: (book) => `Siftei Kohen on ${book}`,
  sma: (book) => `Me'irat Einayim on ${book}`,
  helkatMehokek: () => "Chelkat Mechokek",
  beitChmouel: () => "Beit Shmuel",
  ketsotHahochen: (book) => `Ketzot HaChoshen on ${book}`,
};
const HALAKHA_COMMENTARIES = new Set(
  [...HALAKHA_BOOKS].flatMap((book) => Object.values(HALAKHA_COMMENTATORS).map((f) => f(book))),
);

/** The commentators of a file: its lists, without what is not a comment. */
const commentators = (data) =>
  Object.fromEntries(
    Object.entries(data).filter(
      ([key, value]) =>
        Array.isArray(value) && !["simanim", "rashbam", "rashbamAfter"].includes(key),
    ),
  );

/** Les fichiers d'un dossier de public/texts, en chemin relatif à public/texts. */
const filesIn = (dir) =>
  readdirSync(join(TEXTS, dir), { recursive: true })
    .filter((f) => f.endsWith(".json"))
    .sort()
    .map((f) => `${dir}/${f}`);

/** Rashi on a parasha, not on a book of the Nach: the two share a folder. */
const isTorahRashi = (rel) => Boolean(JSON.parse(readFileSync(join(TEXTS, rel), "utf8")).fromBook);

/**
 * `root` dit où est l'hébreu dans le fichier, et la forme du `text` écrit en
 * regard : le tableau `he` partout, la liste des `he` des sections pour le
 * moussar, l'objet des psaumes pour les Tehilim.
 */
const CORPORA = {
  tanakh: {
    files: () => filesIn("tanakh"),
    titles: isTanakhBook,
    root: (data) => data.he,
  },
  tehilim: {
    files: () => ["tehilim.json"],
    titles: (b) => b.title === "Psalms",
    root: (data) => Object.fromEntries(Object.entries(data).map(([n, psalm]) => [n, psalm.he])),
  },
  mishna: {
    files: () => filesIn("mishna"),
    titles: isMishnah,
    root: (data) => data.he,
  },
  talmud: {
    files: () => filesIn("talmud"),
    titles: (b) =>
      isBavli(b) ||
      b.title === "Jerusalem Talmud Shekalim" ||
      b.title === "Mishnah Kinnim" ||
      b.title === "Mishnah Middot",
    root: (data) => data.he,
  },
  rashi: {
    files: () => filesIn("rashi").filter(isTorahRashi),
    titles: (b) => RASHI.has(b.title),
    root: (data) => data.he,
  },
  "rashi-nach": {
    files: () => filesIn("rashi").filter((rel) => !isTorahRashi(rel)),
    titles: (b) => RASHI_NACH.has(b.title),
    root: (data) => data.he,
  },
  // The commentaries: one file holds several commentators. `titleOf` names
  // the Sefaria book of each comment, which is then only looked for there.
  "mishna-meforshim": {
    files: () => filesIn("mishna-meforshim"),
    titles: (b) => /^(Bartenura|Tosafot Yom Tov) on (Mishnah|Pirkei) /.test(b.title),
    root: commentators,
    titleOf: (rel, [key]) => {
      const slug = rel.match(/([^/]+)\.json$/)[1];
      const name = { bartenura: "Bartenura", tosafotYomTov: "Tosafot Yom Tov" }[key];
      return (title) =>
        title.startsWith(`${name} on `) &&
        tractateKey(title.slice(name.length + 4)) === (TRACTATE_ALIASES[slug] ?? slug);
    },
  },
  "halakha-meforshim": {
    files: () => filesIn("halakha-meforshim"),
    titles: (b) => HALAKHA_COMMENTARIES.has(b.title),
    // Its volunteers sometimes stop after a few words, write a note of their
    // own, or mark what they could not read (« ??? »): only a finished
    // translation is taken.
    accept: (he, text) => {
      const ratio = countWords(text) / countWords(he);
      return /[a-z]{2}/i.test(text) && !text.includes("??") && ratio >= 0.7 && ratio <= 6;
    },
    root: commentators,
    // Sefaria opens a comment with its number, « (ג) », which our files keep
    // apart (`numbers`).
    keyOf: (s) => letters(String(s).replace(/^\s*(<[^>]*>\s*)*\([א-ת"'״׳]{1,5}\)/, "")),
    titleOf: (rel, [key]) => {
      const wanted = HALAKHA_COMMENTATORS[key]?.(halakhaBook(rel.split("/")[1]));
      return (title) => title === wanted;
    },
  },
  moussar: {
    // 'Hovot Halévavot (400 à 410) ; le Pélé Yoets n'a pas de traduction.
    files: () => filesIn("moussar").filter((f) => Number(f.match(/(\d+)\.json$/)?.[1]) <= 410),
    titles: (b) => b.title === "Duties of the Heart",
    root: (data) => data.sections.map((s) => s.he),
  },
  halakha: {
    files: () => filesIn("halakha"),
    titles: (b) => HALAKHA_BOOKS.has(b.title),
    root: (data) => data.sections.map((s) => s.he),
    // Our files keep Sefaria's simanim and seifim as they are (siman `n`,
    // seif k on line k), but the first seif of a siman of the Shulchan
    // Arukh loses its heading: found by its letters, it would no longer
    // match. Each line is therefore placed by its siman and seif.
    place: (rel, data) => {
      const id = rel.match(/(\d+)\.json$/)[1];
      const book = halakhaBook(id);
      if (!book) throw new Error(`${rel} : pas d'entrée de halakha au catalogue`);
      return data.sections.flatMap((s) =>
        s.he.map((_, k) => ({ title: book, path: `${s.n - 1}/${k}` })),
      );
    },
  },
};

// ---------- Téléchargement (avec cache) ----------

async function fetchJson(url) {
  const cached = join(CACHE, encodeURIComponent(url).slice(-200));
  if (existsSync(cached)) return JSON.parse(readFileSync(cached, "utf8"));
  for (let attempt = 1; ; attempt++) {
    try {
      const res = await fetch(url);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const text = await res.text();
      mkdirSync(CACHE, { recursive: true });
      writeFileSync(cached, text);
      return JSON.parse(text);
    } catch (e) {
      if (attempt >= 4) throw new Error(`${url} : ${e.message}`);
      await new Promise((r) => setTimeout(r, 1000 * 2 ** attempt));
    }
  }
}

/** Exécute `fn` sur chaque élément, `n` à la fois. */
async function pool(items, n, fn) {
  const out = new Array(items.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: n }, async () => {
      while (next < items.length) {
        const i = next++;
        out[i] = await fn(items[i]);
      }
    }),
  );
  return out;
}

// ---------- Nettoyage ----------

/** Les seules lettres hébraïques d'un texte : ce qui sert à le retrouver. */
const letters = (s) =>
  String(s ?? "")
    .replace(/<[^>]*>/g, "")
    .replace(/[^א-ת]/g, "");

const countWords = (s) =>
  (
    String(s)
      .replace(/<[^>]*>/g, "")
      .match(/\S+/g) ?? []
  ).length;

/** Retire une balise et tout son contenu, balises du même nom imbriquées comprises. */
function removeElement(s, opening) {
  for (;;) {
    const start = s.search(opening);
    if (start < 0) return s;
    const tag = s.slice(start).match(/^<(\w+)/)[1];
    const re = new RegExp(`<(/?)${tag}\\b[^>]*>`, "g");
    re.lastIndex = start;
    let depth = 0;
    let end = s.length;
    for (let m; (m = re.exec(s)); ) {
      depth += m[1] ? -1 : 1;
      if (depth === 0) {
        end = m.index + m[0].length;
        break;
      }
    }
    s = s.slice(0, start) + s.slice(end);
  }
}

// Old French words of Rashi, typed in one encoding and read in another: the
// « é » of « késna » comes out as a yod in the middle of the Latin letters.
const MISREAD_ACCENTS = { א: "à", ג: "â", ט: "è", י: "é" };
const MISREAD = /(?<![א-ת])[אגטי](?=[a-z])|(?<=[a-z])[אגטי](?![א-ת])/g;

/**
 * Une traduction prête à lire : les notes de bas de page retirées (le lecteur
 * n'a pas où les poser), le gras et l'italique gardés, tout le reste du HTML
 * réduit à son texte.
 */
export function cleanTranslation(raw) {
  let s = String(raw ?? "");
  s = removeElement(s, /<sup\b[^>]*class="footnote-marker"[^>]*>/);
  s = removeElement(s, /<i\b[^>]*class="footnote"[^>]*>/);
  s = removeElement(s, /<sup\b[^>]*>/);
  return s
    .replace(/<br\s*\/?>/gi, " ")
    .replace(/<(\/?)strong\b[^>]*>/gi, "<$1b>")
    .replace(/<(\/?)(b|i)\b[^>]*>/gi, "<$1$2>")
    .replace(/<(?!\/?[bi]>)[^>]*>/g, "")
    .replace(/&nbsp;|&thinsp;/g, " ")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, "‹")
    .replace(/&gt;/g, "›")
    .replace(/&amp;/g, "&")
    .replace(MISREAD, (letter) => MISREAD_ACCENTS[letter])
    .replace(/<b>\s*<\/b>|<i>\s*<\/i>/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

// ---------- Alignement ----------

/** Les chaînes d'une valeur imbriquée (tableau ou objet), dans l'ordre de lecture. */
function leaves(value, path = [], out = []) {
  if (typeof value === "string") out.push({ path, text: value });
  else if (Array.isArray(value)) value.forEach((v, i) => leaves(v, [...path, i], out));
  else if (value && typeof value === "object")
    for (const [k, v] of Object.entries(value)) leaves(v, [...path, k], out);
  return out;
}

/** The keys of the lines that the English file of `rel`, already built, translates. */
function englishLines(rel) {
  const path = join(OUT, "en", rel);
  if (!existsSync(path)) return new Set();
  const { text } = JSON.parse(readFileSync(path, "utf8"));
  return new Set(leaves(text).flatMap((l) => (l.text ? [l.path.join("/")] : [])));
}

/** La même forme que `value`, chaque chaîne passée par `fn` (sa position en second). */
function mapLeaves(value, fn, path = []) {
  if (typeof value === "string") return fn(value, path);
  if (Array.isArray(value)) return value.map((v, i) => mapLeaves(v, fn, [...path, i]));
  if (value && typeof value === "object")
    return Object.fromEntries(
      Object.entries(value).map(([k, v]) => [k, mapLeaves(v, fn, [...path, k])]),
    );
  return value;
}

/**
 * L'hébreu de Sefaria d'un corpus, à plat : un segment par chaîne, avec le
 * livre et la position qui permettront d'y lire la traduction.
 */
function buildSequence(hebrewBooks, keyOf = letters) {
  const seq = [];
  for (const { title, text } of hebrewBooks) {
    for (const { path, text: s } of leaves(text)) {
      const key = keyOf(s);
      if (key) seq.push({ title, path: path.join("/"), key });
    }
  }
  const byKey = new Map();
  seq.forEach((seg, i) => {
    if (!byKey.has(seg.key)) byKey.set(seg.key, []);
    byKey.get(seg.key).push(i);
  });
  return { seq, byKey };
}

/** Combien des lignes qui suivent `from` continuent au segment `pos` et après. */
function runLength(seq, keys, from, pos) {
  let n = 0;
  for (let k = from; k < Math.min(keys.length, from + 6); k++) {
    const key = keys[k];
    if (!key) continue;
    let found = false;
    for (let p = pos; p < Math.min(seq.length, pos + 4); p++) {
      if (seq[p].key === key || seq[p].key.includes(key)) {
        found = true;
        pos = p;
        break;
      }
    }
    if (!found) break;
    n++;
  }
  return n;
}

/**
 * À chaque ligne hébraïque de notre fichier, le segment de Sefaria où elle se
 * trouve (son index dans `seq`), ou -1. On avance dans l'ordre : une ligne se
 * cherche juste après la précédente ; perdue, on la recherche dans tout le
 * corpus en gardant la position que les lignes suivantes confirment.
 */
function alignKeys(keys, { seq, byKey }) {
  const WINDOW = 40;
  const out = new Array(keys.length).fill(-1);
  let cursor = -1;
  keys.forEach((key, i) => {
    if (!key) return;
    // 1. Juste après la ligne précédente, à l'identique.
    if (cursor >= 0) {
      for (let p = cursor + 1; p <= Math.min(seq.length - 1, cursor + WINDOW); p++) {
        if (seq[p].key === key) {
          out[i] = cursor = p;
          return;
        }
      }
      // 2. Un morceau du segment courant ou d'un suivant (paragraphe coupé).
      for (let p = cursor; p <= Math.min(seq.length - 1, cursor + 3); p++) {
        if (seq[p].key.includes(key)) {
          out[i] = cursor = p;
          return;
        }
      }
    }
    // 3. Ailleurs : la position que confirment les lignes suivantes, de
    // préférence après la précédente (le texte avance).
    const candidates = byKey.get(key) ?? [];
    let best = -1;
    let bestScore = -1;
    for (const p of candidates) {
      const score = runLength(seq, keys, i + 1, p + 1) * 2 + (p > cursor ? 1 : 0);
      if (score > bestScore) {
        best = p;
        bestScore = score;
      }
    }
    if (best >= 0) out[i] = cursor = best;
  });
  return out;
}

/**
 * The same, for a file of several commentators: each one's comments are
 * looked for in its own book only (`titleOf`), so that two commentators who
 * open with the same words never exchange their translations.
 */
function alignByTitle(lines, titleOf, { seq }) {
  const segs = new Array(lines.length).fill(-1);
  const groups = new Map();
  lines.forEach((line, i) => {
    const key = line.path[0];
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(i);
  });
  for (const [key, own] of groups) {
    const belongs = titleOf([key]);
    const at = seq.flatMap((seg, i) => (belongs(seg.title) ? [i] : []));
    if (!at.length) continue;
    const part = at.map((i) => seq[i]);
    const byKey = new Map();
    part.forEach((seg, i) => byKey.set(seg.key, [...(byKey.get(seg.key) ?? []), i]));
    const found = alignKeys(
      own.map((i) => letters(lines[i].text)),
      { seq: part, byKey },
    );
    found.forEach((p, i) => {
      if (p >= 0) segs[own[i]] = at[p];
    });
  }
  return segs;
}

// ---------- Construction ----------

const LANGS = Object.keys(VERSIONS).filter((l) => !ONLY_LANG || l === ONLY_LANG);

console.log("Index Sefaria-Export…");
const books = (await fetchJson(BOOKS_URL)).books;

const index = existsSync(join(OUT, "index.json"))
  ? JSON.parse(readFileSync(join(OUT, "index.json"), "utf8"))
  : { files: {} };

for (const [corpusName, corpus] of Object.entries(CORPORA)) {
  if (ONLY && ONLY !== corpusName) continue;
  const langs = LANGS.filter((l) => VERSIONS[l][corpusName]);
  if (langs.length === 0) continue;
  console.log(`\n=== ${corpusName} ===`);

  const hebrew = books.filter(
    (b) => b.language === "Hebrew" && b.versionTitle === "merged" && corpus.titles(b),
  );
  const hebrewBooks = await pool(hebrew, 8, async (b) => ({
    title: b.title,
    text: (await fetchJson(b.json_url)).text,
  }));
  const sequence = buildSequence(hebrewBooks, corpus.keyOf);
  const titles = new Set(hebrew.map((b) => b.title));

  // Nos fichiers, et pour chacun le segment de Sefaria de chaque ligne.
  // A corpus that keeps Sefaria's positions says where each line is; the
  // default node of a complex text (Even HaEzer) adds a leading "/".
  const byPlace = new Map(sequence.seq.map((seg, i) => [`${seg.title}|${seg.path}`, i]));
  const ours = corpus.files().map((rel) => {
    const data = JSON.parse(readFileSync(join(TEXTS, rel), "utf8"));
    const root = corpus.root(data);
    const lines = leaves(root);
    const segs = corpus.place
      ? corpus
          .place(rel, data)
          .map(
            ({ title, path }) =>
              byPlace.get(`${title}|${path}`) ?? byPlace.get(`${title}|/${path}`) ?? -1,
          )
      : corpus.titleOf
        ? alignByTitle(lines, (path) => corpus.titleOf(rel, path), sequence)
        : alignKeys(
            lines.map((l) => letters(l.text)),
            sequence,
          );
    if (segs.length !== lines.length) {
      throw new Error(`${rel} : ${segs.length} places, ${lines.length} lignes`);
    }
    // A line placed by position must still be found in its segment: a
    // Hebrew file built from an older Sefaria would otherwise take the
    // translation of a neighbouring seif.
    if (corpus.place) {
      segs.forEach((p, i) => {
        if (p >= 0 && !sequence.seq[p].key.includes(letters(lines[i].text))) segs[i] = -1;
      });
    }
    return { rel, root, lines, segs };
  });

  for (const lang of langs) {
    // Les traductions de chaque version, par livre puis par position.
    const versions = [];
    for (const versionTitle of VERSIONS[lang][corpusName]) {
      // Une version hébraïque peut porter le même titre (Metsudah) : les
      // traductions, françaises comprises, sont rangées sous « English ».
      const entries = books.filter(
        // Sefaria writes some titles with a no-break space (Alpert's Sotah).
        (b) =>
          b.language === "English" &&
          b.versionTitle.replace(/\s+/g, " ") === versionTitle &&
          titles.has(b.title),
      );
      const files = await pool(entries, 8, async (b) => ({
        title: b.title,
        data: await fetchJson(b.json_url),
      }));
      const byTitle = new Map();
      const { strip, licenseByBook } = CREDITS[versionTitle] ?? {};
      let license = CREDITS[versionTitle]?.license ?? null;
      for (const { title, data } of files) {
        // One title can name versions of several books under different
        // licenses (« Wikisource Shulchan Aruch »): with `licenseByBook`, a
        // book whose own file has no license from the list is left out,
        // the others stay.
        if (licenseByBook && !(data.license in LICENSES)) {
          console.warn(
            `  ⚠ ${versionTitle}, ${title} : licence « ${data.license} », livre écarté`,
          );
          continue;
        }
        license ??= data.license;
        const byPath = new Map();
        for (const { path, text } of leaves(data.text)) {
          let clean = cleanTranslation(text);
          if (strip) clean = clean.replace(strip, "").replace(/\s+/g, " ").trim();
          if (clean) byPath.set(path.join("/"), clean);
        }
        byTitle.set(title, byPath);
      }
      if (!(license in LICENSES)) {
        console.warn(`  ⚠ ${versionTitle} : licence « ${license} », version écartée`);
        continue;
      }
      if (/✧|DeepL|Claude|GPT/i.test(versionTitle)) {
        throw new Error(`${versionTitle} : traduction automatique, refusée`);
      }
      versions.push({ versionTitle, license, byTitle });
    }

    let totalLines = 0;
    let totalTranslated = 0;
    for (const { rel, root, lines, segs } of ours) {
      const used = new Set();
      const sourcesUsed = new Map();
      const byPath = new Map();
      lines.forEach((line, i) => {
        const p = segs[i];
        if (!letters(line.text)) return;
        totalLines++;
        if (p < 0 || isRejected(rel, line.path.join("/"), lang)) return;
        const seg = sequence.seq[p];
        // Un segment coupé en plusieurs lignes (le moussar) : sa traduction
        // va à la première, les suivantes restent vides.
        const segId = `${seg.title}|${seg.path}`;
        if (used.has(segId)) return;
        for (const v of versions) {
          const text = v.byTitle.get(seg.title)?.get(seg.path);
          if (!text || (corpus.accept && !corpus.accept(line.text, text))) continue;
          used.add(segId);
          byPath.set(line.path.join("/"), text);
          const titles = sourcesUsed.get(v) ?? new Set();
          titles.add(seg.title);
          sourcesUsed.set(v, titles);
          totalTranslated++;
          break;
        }
      });
      // Ce que les traductions humaines laissent vide, le dépôt IA le
      // complète, ligne à ligne.
      const ia = readIaStore(lang, rel);
      let iaLines = 0;
      if (ia) {
        // The French comes from the English: a line the English leaves out
        // is left out of it too, though the store may still hold it.
        const kept = englishLines(rel);
        for (const line of lines) {
          const key = line.path.join("/");
          if (!letters(line.text) || byPath.has(key) || !ia[key]) continue;
          if (isRejected(rel, key, lang)) continue;
          if (!kept.has(key) && !onlyEnglishIsWrong(rel, key)) continue;
          byPath.set(key, ia[key]);
          iaLines++;
          totalTranslated++;
        }
      }
      const outPath = join(OUT, lang, rel);
      const webPath = `/texts/${rel}`;
      if (byPath.size === 0) {
        index.files[webPath] = (index.files[webPath] ?? []).filter((l) => l !== lang);
        // The last line of a file may have been set aside since.
        rmSync(outPath, { force: true });
        continue;
      }
      const sources = [...sourcesUsed].map(([v, usedTitles]) => {
        const credit = CREDITS[v.versionTitle] ?? { name: v.versionTitle };
        const first = [...usedTitles][0].replace(/ /g, "_");
        return {
          name: credit.name,
          ...(credit.by ? { by: credit.by } : {}),
          ...(credit.year ? { year: credit.year } : {}),
          ...(credit.publisher ? { publisher: credit.publisher } : {}),
          license: v.license,
          ...(LICENSES[v.license] ? { licenseUrl: LICENSES[v.license] } : {}),
          url: `https://www.sefaria.org/${encodeURIComponent(first)}?ven=${encodeURIComponent(v.versionTitle.replace(/ /g, "_"))}&lang=bi`,
        };
      });
      // La version IA se cite par la traduction anglaise d'où elle vient :
      // son auteur, sa licence (une adaptation garde celle de sa source).
      if (iaLines) {
        const enPath = join(OUT, "en", rel);
        const enSources = existsSync(enPath)
          ? JSON.parse(readFileSync(enPath, "utf8")).sources
          : [];
        for (const source of enSources) {
          sources.push({
            ...source,
            name: `${source.name} (traduction française par IA)`,
            by: `${FRENCH_NAMES[source.by] ?? source.by ?? source.name} (traduit de l'anglais par IA)`,
            // Ce que le lecteur lit pour avertir que la traduction vient
            // d'une IA et peut contenir des erreurs.
            ai: true,
          });
        }
      }
      let text = mapLeaves(root, (_, path) => byPath.get(path.join("/")) ?? "");
      // A commentator with no translation in this file is left out of it.
      if (corpus.titleOf) {
        const translated = new Set([...byPath.keys()].map((k) => k.split("/")[0]));
        text = Object.fromEntries(Object.entries(text).filter(([key]) => translated.has(key)));
      }
      mkdirSync(dirname(outPath), { recursive: true });
      writeFileSync(outPath, JSON.stringify({ lang, sources, text }));
      const langs = new Set(index.files[webPath] ?? []);
      langs.add(lang);
      index.files[webPath] = [...langs].sort();
    }
    const pct = totalLines ? ((100 * totalTranslated) / totalLines).toFixed(1) : "0";
    console.log(`  ${lang} : ${totalTranslated} lignes traduites sur ${totalLines} (${pct} %)`);
  }
}

for (const [k, v] of Object.entries(index.files)) if (!v.length) delete index.files[k];
index.files = Object.fromEntries(Object.entries(index.files).sort(([a], [b]) => (a < b ? -1 : 1)));
mkdirSync(OUT, { recursive: true });
writeFileSync(join(OUT, "index.json"), `${JSON.stringify(index, null, 2)}\n`);
console.log(
  `\n✓ ${relative(ROOT, join(OUT, "index.json"))} : ${Object.keys(index.files).length} textes traduits`,
);
