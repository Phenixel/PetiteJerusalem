/**
 * Where the file of a text of the catalog is.
 */
import type { TextStudyJsonEntry } from "../../models/models";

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
