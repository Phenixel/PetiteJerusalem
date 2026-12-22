import { describe, expect, it } from "vitest";
import { buildDescriptions, buildIndex } from "../../functions/src/chiourimIndex";
import type { Catalog, CatalogChiour } from "../../functions/src/chiourimSeo";
import { parseDescriptions, parseIndex } from "../services/chiourimIndex";

/** What the function writes is what the app reads. */

const BASE = "https://firebasestorage.googleapis.com/v0/b/bucket/o/chiourim%2F";

const chiour = (over: Partial<CatalogChiour>): CatalogChiour => ({
  slug: "cours",
  name: "Cours",
  description: "",
  auteur: null,
  auteurId: null,
  serieId: null,
  episode: null,
  categories: [],
  niveau: null,
  mediaUrl: null,
  duration: null,
  fileSize: null,
  texteId: null,
  texteChapitre: null,
  createdAt: null,
  updatedAt: null,
  ...over,
});

const catalog: Catalog = {
  chiourim: [
    chiour({
      slug: "Émouna-&-Bitahon",
      name: "Zélé",
      description: "Une description.",
      auteur: "Rav Lévy",
      auteurId: "rav-levy",
      serieId: "s1",
      episode: 3,
      categories: ["Moussar", "Halakha"],
      niveau: "Tous niveaux",
      mediaUrl: `${BASE}${encodeURIComponent("Émouna-&-Bitahon")}%2Faudio.mp3?alt=media&token=abc`,
      duration: 754,
      texteId: 404,
      texteChapitre: 0,
      createdAt: new Date("2026-10-01T10:00:00Z"),
    }),
    chiour({ slug: "ailleurs", name: "Émouna", mediaUrl: "https://ailleurs.example/a.mp3" }),
    chiour({ slug: "sans-audio", name: "Etude", serieId: "inconnue", categories: ["Halakha"] }),
  ],
  series: new Map([
    [
      "s1",
      { id: "s1", name: "Série", description: "Dite.", auteurId: "rav-levy", updatedAt: null },
    ],
  ]),
  auteurs: new Map(),
};

const overTheWire = (value: unknown) => JSON.parse(JSON.stringify(value)) as unknown;

describe("the light catalog", () => {
  const read = parseIndex(overTheWire(buildIndex(catalog, 5)))!;

  it("gives back every lesson, in French order", () => {
    expect(read.chiourim.map((c) => c.slug)).toEqual([
      "ailleurs",
      "sans-audio",
      "Émouna-&-Bitahon",
    ]);
    expect(read.chiourim[2]).toEqual({
      slug: "Émouna-&-Bitahon",
      name: "Zélé",
      description: null,
      auteur: "Rav Lévy",
      auteurId: "rav-levy",
      serieId: "s1",
      episode: 3,
      categories: ["Moussar", "Halakha"],
      niveau: "Tous niveaux",
      // Public without its token, which the file does not carry.
      mediaUrl: `${BASE}${encodeURIComponent("Émouna-&-Bitahon")}%2Faudio.mp3?alt=media`,
      duration: 754,
      texteId: 404,
      texteChapitre: 0,
      addedAt: Date.parse("2026-10-01T10:00:00Z"),
    });
  });

  it("keeps an audio stored elsewhere, and a lesson without one", () => {
    expect(read.chiourim[0].mediaUrl).toBe("https://ailleurs.example/a.mp3");
    expect(read.chiourim[1]).toMatchObject({ mediaUrl: "", serieId: null, auteur: null });
  });

  it("gives the series whole", () => {
    expect(read.series).toEqual([
      { id: "s1", slug: "s1", name: "Série", auteurId: "rav-levy", description: "Dite." },
    ]);
  });

  it("leaves the descriptions to their own file", () => {
    const texts = parseDescriptions(overTheWire(buildDescriptions(catalog, 5)))!;
    expect([...texts]).toEqual([["Émouna-&-Bitahon", "Une description."]]);
  });

  it("refuses what it does not know", () => {
    const file = buildIndex(catalog, 5);
    for (const other of [null, undefined, "<html>", {}, [], { ...file, v: 2 }]) {
      expect(parseIndex(other)).toBeNull();
      expect(parseDescriptions(other)).toBeNull();
    }
    expect(parseIndex({ ...file, chiourim: [] })).toBeNull();
    expect(parseIndex({ ...file, series: undefined })).toBeNull();
    // One row cut short puts the whole file in doubt, and throws at no one.
    expect(parseIndex({ ...file, chiourim: [...file.chiourim, null] })).toBeNull();
    expect(parseIndex({ ...file, chiourim: [["un", "Un"]] })).toBeNull();
  });
});
