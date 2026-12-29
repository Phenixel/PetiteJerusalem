/**
 * The misprints of our sources, corrected in public/texts/: the text one reads
 * says the right word. Where the printed page keeps the misprint, its file says
 * so (`errata`, docs/compatibilite-textes.md) and the app writes the right word
 * under the page.
 *
 * download-texts.mjs applies this list after each download, which would bring
 * the misprints back. Each entry says why the correction is certain.
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

/** `from` and `to` are the smallest passage found only once in the file. */
export const TEXT_ERRATA = [
  {
    // Gittin 7a quotes Hosea 9:1, « אל תשמח ישראל אל גיל כעמים ».
    file: "talmud/gittin.json",
    from: "אֶל גִּיל בְּעַמִּים",
    to: "אֶל גִּיל כָּעַמִּים",
  },
  {
    // Nazir 36b, Tosafot: « ובפרק אלו עוברין », the third chapter of Pesachim.
    file: "talmud-meforshim/nazir/3.json",
    from: "ובכרק אלו עוברין",
    to: "ובפרק אלו עוברין",
  },
];

/** Corrects the files under `root`; returns what could not be found, to be looked at. */
export function applyTextErrata(root, errata = TEXT_ERRATA) {
  const lost = [];
  for (const { file, from, to } of errata) {
    const path = join(root, file);
    if (!existsSync(path)) continue;
    const text = readFileSync(path, "utf8");
    const found = text.split(from).length - 1;
    if (found === 1) writeFileSync(path, text.replace(from, to), "utf8");
    else if (found > 1 || !text.includes(to)) lost.push(`${file}: « ${from} » (${found})`);
  }
  return lost;
}
