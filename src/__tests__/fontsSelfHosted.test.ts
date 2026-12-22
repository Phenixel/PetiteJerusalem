import { describe, expect, it } from "vitest";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { HEBREW_FONT_OPTIONS, LATIN_FONT_OPTIONS } from "../composables/useFonts";

/**
 * The fonts are served by the site: from Google Fonts, their style sheet held
 * back the first render of every page and sent the visitor's address to a
 * third party before any consent.
 */
const ROOT = resolve(__dirname, "../..");
const read = (file: string) => readFileSync(join(ROOT, file), "utf8");
const html = read("index.html");
const css = read("src/assets/latin-fonts.css") + read("src/assets/main.css");

const sources = (dir: string): string[] =>
  readdirSync(join(ROOT, dir), { recursive: true, encoding: "utf8" })
    .filter((f) => /\.(vue|ts|css)$/.test(f) && !f.includes("__tests__"))
    .map((f) => join(dir, f));

describe("the fonts", () => {
  it("come from no third party", () => {
    const third = /fonts\.(googleapis|gstatic)\.com|use\.typekit|fonts\.bunny/;
    expect(html).not.toMatch(third);
    expect(sources("src").filter((f) => third.test(read(f)))).toEqual([]);
  });

  it("are all in public/fonts", () => {
    const files = [...(css + html).matchAll(/\/fonts\/[\w-]+\.woff2/g)].map((m) => m[0]);
    expect(files.length).toBeGreaterThan(20);
    expect(files.filter((f) => !existsSync(join(ROOT, "public", f)))).toEqual([]);
  });

  it("those of the interface are announced in the head, and used by the styles", () => {
    const preloaded = [...html.matchAll(/rel="preload"\s+href="(\/fonts\/[^"]+)"/g)].map(
      (m) => m[1],
    );
    expect(preloaded).toEqual([
      "/fonts/manrope-latin-var.woff2",
      "/fonts/playfair-display-latin-var.woff2",
      "/fonts/frank-ruhl-libre-hebrew-var.woff2",
    ]);
    for (const file of preloaded) expect(css).toContain(`url("${file}")`);
  });

  it("every family one can choose is declared", () => {
    const declared = new Set([...css.matchAll(/font-family: "([^"]+)";/g)].map((m) => m[1]));
    const system = ["Georgia", "Noto Serif Hebrew", "Arial Hebrew", "Segoe UI"];
    const named = [...LATIN_FONT_OPTIONS, ...HEBREW_FONT_OPTIONS]
      .flatMap((font) => [...font.stack.matchAll(/"([^"]+)"/g)].map((m) => m[1]))
      .filter((family) => !system.includes(family));
    expect(named.filter((family) => !declared.has(family))).toEqual([]);
  });

  it("those of the interface have a fallback of the same size, right after them", () => {
    for (const family of ["Manrope", "Playfair Display"]) {
      expect(css).toMatch(
        new RegExp(`"${family}",\\s*"${family} Fallback",\\s*"${family} Fallback Android"`),
      );
      expect(css).toMatch(new RegExp(`"${family} Fallback";\\s*src: local[^}]*size-adjust`));
    }
  });

  it("those fallbacks draw no Hebrew: the system's own font does", () => {
    const faces = [...css.matchAll(/@font-face \{[^}]*src: local[^}]*\}/g)].map((m) => m[0]);
    expect(faces.length).toBeGreaterThan(0);
    for (const face of faces) {
      const range = face.match(/unicode-range:([^;]+);/)?.[1] ?? "U+0-10FFFF";
      const drawsAlef = [...range.matchAll(/U\+([0-9A-F]+)(?:-([0-9A-F]+))?/g)].some(
        ([, from, to]) => parseInt(from, 16) <= 0x5d0 && parseInt(to ?? from, 16) >= 0x5d0,
      );
      expect(drawsAlef).toBe(false);
    }
  });
});
