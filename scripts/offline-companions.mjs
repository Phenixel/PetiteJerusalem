/**
 * Writes `src/datas/offlineCompanions.json`: for each downloadable book of the
 * native app, the files that its reader also opens, so that downloading the
 * book makes them readable offline too.
 *
 * A book of the offline library is one Hebrew file (offlineLibraryService).
 * Its reader opens more than that: the commentaries beside the text (Rashi on
 * the Tanakh, Bartenura and Tosefot Yom Tov on the Mishna, Rashi and Tosafot
 * on the Talmud, the commentaries of the Shulchan Arukh) and the translation
 * under it (docs/traductions.md). Those live in their own files, and were left
 * on the site: offline, a downloaded book opened without any of them.
 *
 * For each book, the file lists:
 * - `bytes`: the weight of the Hebrew file itself;
 * - `files`: its commentary files, with their weight;
 * - `translations`: for the book's file and for each commentary file that has
 *   one, the weight of the translation in each language (the same languages as
 *   /texts/traductions/index.json). The app keeps the language the reader
 *   would show (pickTranslationLang), not every language.
 *
 * Run with: node scripts/offline-companions.mjs [--check]
 *
 * `--check` writes nothing: it fails when the file no longer matches
 * public/texts, which src/__tests__/offlineCompanions.test.ts checks.
 */
import { existsSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const PUBLIC_DIR = join(ROOT, "public");
const OUTPUT = join(ROOT, "src", "datas", "offlineCompanions.json");
const TRANSLATION_INDEX = "/texts/traductions/index.json";

/** "/texts/rashi/264.json" → its file under public/. */
function diskPath(webPath) {
  return join(PUBLIC_DIR, webPath.replace(/^\//, ""));
}

function sizeOf(webPath) {
  return statSync(diskPath(webPath)).size;
}

/** The .json files of a public/texts folder, as web paths, in a stable order. */
function jsonFiles(webDir) {
  const dir = diskPath(webDir);
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((name) => name.endsWith(".json"))
    .sort((a, b) => {
      // Numbered chunks (0.json, 1.json, 10.json) in their reading order.
      const na = Number(a.replace(/\.json$/, ""));
      const nb = Number(b.replace(/\.json$/, ""));
      if (Number.isFinite(na) && Number.isFinite(nb)) return na - nb;
      return a < b ? -1 : 1;
    })
    .map((name) => `${webDir}/${name}`);
}

/** Same rule as translationPath in textService. */
function translationPath(hebrewPath, lang) {
  return hebrewPath.replace(/^\/texts\//, `/texts/traductions/${lang}/`);
}

const translationIndex = JSON.parse(readFileSync(diskPath(TRANSLATION_INDEX), "utf-8")).files;

/** The translations of a Hebrew file, by language, with their weight. */
function translationsOf(hebrewPath) {
  const langs = translationIndex[hebrewPath] ?? [];
  const found = {};
  for (const lang of [...langs].sort()) {
    const path = translationPath(hebrewPath, lang);
    if (existsSync(diskPath(path))) found[lang] = sizeOf(path);
  }
  return Object.keys(found).length > 0 ? found : null;
}

/**
 * The commentary files of a book, by the folders the reader loads them from
 * (see textService: loadTanakhRashi, loadMishnaMeforshim, loadDafMeforshim,
 * loadHalakhaMeforshim).
 */
function commentariesOf(bookPath) {
  let m;
  if (bookPath === "/texts/tehilim.json") return ["/texts/rashi/328.json"];
  if ((m = bookPath.match(/^\/texts\/tanakh\/([^/]+)\.json$/))) {
    return [`/texts/rashi/${m[1]}.json`];
  }
  if ((m = bookPath.match(/^\/texts\/mishna\/([^/]+)\.json$/))) {
    return [`/texts/mishna-meforshim/${m[1]}.json`];
  }
  if ((m = bookPath.match(/^\/texts\/talmud\/([^/]+)\.json$/))) {
    return jsonFiles(`/texts/talmud-meforshim/${m[1]}`);
  }
  if ((m = bookPath.match(/^\/texts\/halakha\/([^/]+)\.json$/))) {
    return jsonFiles(`/texts/halakha-meforshim/${m[1]}`);
  }
  return [];
}

/** The books whose reader opens more than their own file. */
function bookPaths() {
  return [
    "/texts/tehilim.json",
    ...["tanakh", "mishna", "talmud", "moussar", "halakha"].flatMap((corpus) =>
      jsonFiles(`/texts/${corpus}`),
    ),
  ];
}

function build() {
  const books = {};
  for (const bookPath of bookPaths()) {
    const files = {};
    for (const path of commentariesOf(bookPath)) {
      if (existsSync(diskPath(path))) files[path] = sizeOf(path);
    }
    const translations = {};
    for (const path of [bookPath, ...Object.keys(files)]) {
      const found = translationsOf(path);
      if (found) translations[path] = found;
    }
    books[bookPath] = { bytes: sizeOf(bookPath), files, translations };
  }
  return books;
}

const serialised = `${JSON.stringify(build(), null, 2)}\n`;

if (process.argv.includes("--check")) {
  const current = existsSync(OUTPUT) ? readFileSync(OUTPUT, "utf-8") : null;
  if (current !== serialised) {
    console.error(
      "offline-companions: src/datas/offlineCompanions.json no longer matches public/texts.\n" +
        "Run node scripts/offline-companions.mjs and commit the result: without it, a\n" +
        "downloaded book would leave its new commentaries or translations on the site.",
    );
    process.exit(1);
  }
  console.log("offline-companions: up to date");
} else {
  writeFileSync(OUTPUT, serialised);
  console.log(`offline-companions: ${Object.keys(JSON.parse(serialised)).length} books`);
}
