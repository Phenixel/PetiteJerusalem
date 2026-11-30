// @vitest-environment node
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { brotliDecompressSync } from "node:zlib";
import { describe, expect, it } from "vitest";

/**
 * The vowels with a qamats that are read "o" are drawn in the theme color by
 * the reading fonts (COLR, built by scripts/hebrew-fonts.py): the qamats
 * qatan (U+05C7) and the hataf qamats (U+05B3). Readers are used to the
 * color marking every "o": a font that colors one and not the other shows
 * the "o" on the wrong letter, or not at all (בְּאָהֳלֶךָ, קֳדָשִׁים).
 */

const FONTS = join(import.meta.dirname, "../../public/fonts");
const O_VOWELS = [0x05c7, 0x05b3];

/** The tags a WOFF2 table directory names by index (WOFF2 spec, 5.1). */
const KNOWN_TAGS = (
  "cmap head hhea hmtx maxp name OS/2 post cvt  fpgm glyf loca prep CFF  VORG EBDT EBLC gasp " +
  "hdmx kern LTSH PCLT VDMX vhea vmtx BASE GDEF GPOS GSUB EBSC JSTF MATH CBDT CBLC COLR CPAL"
)
  .match(/.{4}\s?/g)!
  .map((tag) => tag.slice(0, 4).trimEnd());

/** The untransformed tables of a WOFF2 file, by tag (glyf, loca and hmtx left out). */
function woff2Tables(file: Buffer): Map<string, Buffer> {
  expect(file.toString("latin1", 0, 4)).toBe("wOF2");
  const numTables = file.readUInt16BE(12);
  const compressedLength = file.readUInt32BE(20);
  let pos = 48;
  const readBase128 = (): number => {
    let value = 0;
    for (;;) {
      const byte = file[pos++];
      value = value * 128 + (byte & 0x7f);
      if (!(byte & 0x80)) return value;
    }
  };
  const entries: { tag: string; length: number; kept: boolean }[] = [];
  for (let i = 0; i < numTables; i++) {
    const flags = file[pos++];
    const index = flags & 0x3f;
    const tag = index === 63 ? file.toString("latin1", pos, (pos += 4)) : KNOWN_TAGS[index];
    const version = flags >> 6;
    const origLength = readBase128();
    const transformed = tag === "glyf" || tag === "loca" ? version === 0 : version !== 0;
    const length = transformed ? readBase128() : origLength;
    entries.push({ tag, length, kept: !transformed && tag !== "glyf" && tag !== "loca" });
  }
  const data = brotliDecompressSync(file.subarray(pos, pos + compressedLength));
  const tables = new Map<string, Buffer>();
  let offset = 0;
  for (const { tag, length, kept } of entries) {
    if (kept) tables.set(tag, data.subarray(offset, offset + length));
    offset += length;
  }
  return tables;
}

/** The glyph a code point maps to, from a format 4 or 12 cmap subtable. */
function glyphOf(cmap: Buffer, code: number): number {
  const count = cmap.readUInt16BE(2);
  for (let i = 0; i < count; i++) {
    const sub = cmap.readUInt32BE(4 + i * 8 + 4);
    const format = cmap.readUInt16BE(sub);
    if (format === 12) {
      const groups = cmap.readUInt32BE(sub + 12);
      for (let g = 0; g < groups; g++) {
        const at = sub + 16 + g * 12;
        const start = cmap.readUInt32BE(at);
        if (code >= start && code <= cmap.readUInt32BE(at + 4)) {
          return cmap.readUInt32BE(at + 8) + code - start;
        }
      }
    } else if (format === 4) {
      const segments = cmap.readUInt16BE(sub + 6) / 2;
      const ends = sub + 14;
      const starts = ends + segments * 2 + 2;
      const deltas = starts + segments * 2;
      const ranges = deltas + segments * 2;
      for (let s = 0; s < segments; s++) {
        if (code > cmap.readUInt16BE(ends + s * 2)) continue;
        const start = cmap.readUInt16BE(starts + s * 2);
        if (code < start) break;
        const delta = cmap.readInt16BE(deltas + s * 2);
        const range = cmap.readUInt16BE(ranges + s * 2);
        if (range === 0) return (code + delta) & 0xffff;
        const glyph = cmap.readUInt16BE(ranges + s * 2 + range + (code - start) * 2);
        return glyph === 0 ? 0 : (glyph + delta) & 0xffff;
      }
    }
  }
  return 0;
}

/** The palette entries of the layers of each color glyph (COLR v0). */
function colorLayers(colr: Buffer): Map<number, number[]> {
  const bases = colr.readUInt16BE(2);
  const baseOffset = colr.readUInt32BE(4);
  const layerOffset = colr.readUInt32BE(8);
  const layers = new Map<number, number[]>();
  for (let i = 0; i < bases; i++) {
    const at = baseOffset + i * 6;
    const first = colr.readUInt16BE(at + 2);
    const count = colr.readUInt16BE(at + 4);
    const palette = [];
    for (let l = first; l < first + count; l++)
      palette.push(colr.readUInt16BE(layerOffset + l * 4 + 2));
    layers.set(colr.readUInt16BE(at), palette);
  }
  return layers;
}

/** The fonts scripts/hebrew-fonts.py builds: those that carry a COLR table. */
const built = readdirSync(FONTS).filter(
  (name) => name.endsWith(".woff2") && woff2Tables(readFileSync(join(FONTS, name))).has("COLR"),
);

describe("the vowels read « o » in the theme color", () => {
  it("finds the six reading fonts the script builds", () => {
    expect(built.sort()).toEqual([
      "david-libre-hebrew-400.woff2",
      "david-libre-hebrew-500.woff2",
      "david-libre-hebrew-700.woff2",
      "frank-ruhl-libre-hebrew-var.woff2",
      "heebo-hebrew-var.woff2",
      "taamey-frank-pj-medium.woff2",
    ]);
  });

  it.each(built)("%s paints the qamats qatan and the hataf qamats with palette entry 0", (name) => {
    const tables = woff2Tables(readFileSync(join(FONTS, name)));
    const layers = colorLayers(tables.get("COLR")!);
    for (const code of O_VOWELS) {
      const glyph = glyphOf(tables.get("cmap")!, code);
      expect(glyph, `U+${code.toString(16).toUpperCase()}`).toBeGreaterThan(0);
      expect(layers.get(glyph), `U+${code.toString(16).toUpperCase()}`).toEqual([0]);
    }
    // Only those two: the plain qamats, the hataf patah and the rest stay in the ink.
    expect(layers.size).toBe(O_VOWELS.length);
  });
});
