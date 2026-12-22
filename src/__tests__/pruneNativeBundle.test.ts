import { beforeAll, describe, expect, it } from "vitest";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

/**
 * Le bundle natif (Capacitor) ne doit rien garder du prérendu SEO : ni les
 * pages HTML générées pour les moteurs (accueil SEO, /horaires, bibliothèque),
 * ni les fichiers pour robots (sitemap, robots.txt, llms.txt). L'app démarre
 * sur la coquille nue : le texte SEO n'existe que sur le site web.
 */

const SCRIPT = join(
  dirname(fileURLToPath(import.meta.url)),
  "..",
  "..",
  "scripts",
  "prune-native-bundle.mjs",
);

const SEO_HOME = '<div id="app"><main class="seo-article"><h1>Accueil SEO</h1></main></div>';
const BARE_SHELL = '<div id="app"></div>';

function write(root: string, relative: string, content: string): void {
  const path = join(root, relative);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, content, "utf-8");
}

describe("prune-native-bundle", () => {
  let root: string;

  beforeAll(() => {
    root = mkdtempSync(join(tmpdir(), "pj-prune-"));
    // Un dist miniature : l'entrée SEO, la coquille, des pages prérendues,
    // les fichiers robots, un corpus lourd, et ce que l'app doit garder.
    write(root, "index.html", SEO_HOME);
    write(root, "app.html", BARE_SHELL);
    write(root, "horaires.html", "seo");
    write(root, "horaires/marseille.html", "seo");
    write(root, "bibliotheque/tehilim/1.html", "seo");
    write(root, "sitemap.xml", "<sitemapindex/>");
    write(root, "sitemap-pages.xml", "<urlset/>");
    write(root, "sitemap-bibliotheque.xml", "<urlset/>");
    write(root, "robots.txt", "User-agent: *");
    write(root, "llms.txt", "# Petite Jérusalem");
    write(root, "llms-full.txt", "# Petite Jérusalem");
    write(root, "texts/talmud/berakhot.json", "{}");
    write(root, "texts/traductions/index.json", "{}");
    write(root, "texts/traductions/en/talmud/berakhot.json", "{}");
    write(root, "texts/traductions/fr/tehilim.json", "{}");
    write(root, "texts/rashi/328.json", "{}");
    write(root, "texts/rashi/264.json", "{}");
    write(root, "texts/tehilim.json", "{}");
    write(root, "texts/tefila/chaharit.json", "{}");
    write(root, "texts/tefila/minha.json", "{}");
    write(root, "texts/tefila/arvit.json", "{}");
    write(root, "texts/tefila/havdala.json", "{}");
    write(root, "texts/tefila/slihot.json", "{}");
    write(root, "assets/app.js", "//");
    write(root, "videos/nouveautes-4.0-fr.mp4", "mp4");
    write(root, "chiour-textes.json", "{}");
    write(root, "podcast/chiourim.jpg", "jpg");
    execFileSync("node", [SCRIPT, root]);
  });

  it("remplace l'entrée par la coquille nue : aucun texte SEO au lancement", () => {
    expect(readFileSync(join(root, "index.html"), "utf-8")).toBe(BARE_SHELL);
  });

  it("retire toutes les pages HTML prérendues et leurs dossiers", () => {
    for (const gone of ["app.html", "horaires.html", "horaires", "bibliotheque"]) {
      expect(existsSync(join(root, gone))).toBe(false);
    }
  });

  it("retire les fichiers destinés aux robots", () => {
    for (const gone of [
      "sitemap.xml",
      "sitemap-pages.xml",
      "sitemap-bibliotheque.xml",
      "robots.txt",
      "llms.txt",
      "llms-full.txt",
    ]) {
      expect(existsSync(join(root, gone))).toBe(false);
    }
  });

  it("retire les corpus téléchargeables mais garde le reste", () => {
    expect(existsSync(join(root, "texts/talmud"))).toBe(false);
    // Les traductions se lisent en ligne : le Talmud anglais pèse plus que
    // tout l'hébreu (docs/traductions.md).
    expect(existsSync(join(root, "texts/traductions/en/talmud"))).toBe(false);
    expect(existsSync(join(root, "texts/rashi/264.json"))).toBe(false);
    expect(existsSync(join(root, "texts/tehilim.json"))).toBe(true);
    // The Tehilim go with their Rashi and their translation, and the index of
    // the translations with them: the reader offers what the device holds.
    for (const kept of [
      "texts/rashi/328.json",
      "texts/traductions/fr/tehilim.json",
      "texts/traductions/index.json",
    ]) {
      expect(existsSync(join(root, kept))).toBe(true);
    }
    expect(existsSync(join(root, "assets/app.js"))).toBe(true);
  });

  it("leaves the what's new videos to the site, which streams them", () => {
    expect(existsSync(join(root, "videos"))).toBe(false);
  });

  it("leaves the chiourim SEO files to the site: the text index and the podcast artwork", () => {
    expect(existsSync(join(root, "chiour-textes.json"))).toBe(false);
    expect(existsSync(join(root, "podcast"))).toBe(false);
  });

  it("garde le Sidour, et lui seul parmi les tefilot", () => {
    for (const kept of ["chaharit", "minha", "arvit", "havdala"]) {
      expect(existsSync(join(root, `texts/tefila/${kept}.json`))).toBe(true);
    }
    expect(existsSync(join(root, "texts/tefila/slihot.json"))).toBe(false);
  });

  it("adds the page shown when the WebView of the phone is too old", async () => {
    const page = readFileSync(join(root, "webview.html"), "utf-8");
    const { MIN_WEBVIEW_VERSION } = await import("../../scripts/lib/webview.mjs");
    expect(page).toContain(`var minimum = ${MIN_WEBVIEW_VERSION};`);
  });
});
