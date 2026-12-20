import { describe, expect, it } from "vitest";
import { MAX_TITLE_LENGTH, searchTitle } from "../config/site";
import { buildZmanimSeoPages } from "../content/zmanimSeoPages";

/**
 * Bing signalait 11 pages en « Titre trop long » (gravité élevée) : au-delà
 * de 70 caractères, le titre est coupé dans les résultats. C'était en fait le
 * cas de deux pages sur trois du prérendu, toutes les villes comprises.
 */
describe("titres de recherche", () => {
  it("laisse un titre court tel quel", () => {
    expect(searchTitle("Horaires de Chabbat à Lyon | Petite Jérusalem")).toBe(
      "Horaires de Chabbat à Lyon | Petite Jérusalem",
    );
  });

  it("retire d'abord le nom du site d'un titre trop long", () => {
    const long = "Horaires de Chabbat à Saint-Maur-des-Fossés : allumage, sortie, zmanim";
    expect(searchTitle(`${long} | Petite Jérusalem`)).toBe(long);
    const he = "זמני שבת ב־Saint-Maur-des-Fossés: הדלקת נרות, צאת שבת וזמני היום";
    expect(searchTitle(`${he} | פטיט ירושלים`)).toBe(he);
  });

  it("tient les pages d'horaires et de fêtes sous la limite, dans les trois langues", () => {
    const { pages } = buildZmanimSeoPages(new Date(2026, 11, 18, 12));
    const long = pages
      .map((page) => searchTitle(page.title))
      .filter((title) => [...title].length > MAX_TITLE_LENGTH);
    expect(long).toEqual([]);
  }, 30_000);
});
