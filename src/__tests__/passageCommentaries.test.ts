import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { leadRanges, markedPieces, talmudOpenings } from "../services/pageForm";
import {
  parseCommentaryGroups,
  parseContent,
  parseDafMeforshim,
  parseMishnaMeforshim,
  parseParashaRashi,
  placeLabel,
} from "../services/textService";
import {
  commentaryCorpusOf,
  sectionCells,
  talmudGroups,
  talmudPassageOf,
} from "../composables/usePassageCommentaries";
import textStudiesJson from "../datas/textStudies.json";
import type { TextStudiesJson } from "../models/models";

/**
 * Les commentaires d'un passage (bulle et panneau d'étude) : chaque ligne de
 * la guemara retrouve Rachi et Tossafot de son passage, chaque verset de la
 * paracha son Rachi, et les mots du dibbour hamat'hil se retrouvent dans le
 * texte pour y être soulignés.
 */

const TEXTS = resolve(__dirname, "../../public/texts");
const read = (path: string): unknown => JSON.parse(readFileSync(resolve(TEXTS, path), "utf8"));
const entries = (textStudiesJson as TextStudiesJson).textStudies;

const berakhot = entries.find((e) => e.type === "Talmud Bavli" && e.link.endsWith("/Berakhot"))!;
/** Le premier chapitre de Berakhot, du 2a au 7a, comme le lecteur le lit. */
const chapitre = parseContent(berakhot, read("talmud/berakhot.json"), {
  berakhot: [{ chapter: 1, startDaf: "2a", endDaf: "7a", startIdx: 0, endIdx: 10 }],
}).sections[0];
const meforshim = parseDafMeforshim(read("talmud-meforshim/berakhot/0.json") as never);

describe("commentaires d'un passage de guemara", () => {
  it("retrouve l'amoud et le passage de Sefaria de chaque ligne", () => {
    expect(talmudPassageOf(chapitre, 0)).toEqual({ amud: 0, passage: 0 });
    const premierDu2b = chapitre.dafBlocks![0].lines.length;
    expect(talmudPassageOf(chapitre, premierDu2b)).toEqual({ amud: 1, passage: 0 });
    expect(talmudPassageOf(chapitre, 100_000)).toBeNull();
  });

  it("donne Rachi puis Tossafot du passage, et rien d'un passage sans commentaire", () => {
    const premier = talmudGroups(meforshim, chapitre, 0);
    expect(premier.map((g) => g.source)).toEqual(["rashi", "tosafot"]);
    expect(premier[0].comments[0].lead).toContain("מאימתי קורין את שמע בערבין");
    // Berakhot 2a, passage 2 (« וחכמים אומרים : עד חצות ») : ni Rachi ni Tossafot.
    expect(talmudGroups(meforshim, chapitre, 1)).toEqual([]);
  });

  it("nomme le passage par son daf, sans la plage du chapitre", () => {
    const sections = [chapitre, { ...chapitre, index: 2 }];
    const verset = (n: number) => `verset ${n}`;
    const passage = (n: number) => `passage ${n}`;
    expect(placeLabel(sections, 1, 2, verset, undefined, passage)).toBe(
      "Chapitre 1 (א) · Daf 2a · passage 3",
    );
  });

  it("souligne dans le passage vocalisé les mots que cite le dibbour", () => {
    const ligne = chapitre.dafBlocks![0].lines[2];
    const rachi = talmudGroups(meforshim, chapitre, 2)[0].comments[0];
    const ranges = leadRanges(ligne, [rachi.lead]);
    expect(ranges).toHaveLength(1);
    const souligne = markedPieces(ligne, ranges).find((p) => p.marked)!.text;
    expect(souligne.replace(/[֑-ׇ]/g, "")).toBe("עד שיעלה עמוד השחר");
  });
});

describe("le dibbour hamat'hil dans le texte", () => {
  it("ignore « וכו' » et les finales, et ne souligne pas un seul mot d'un long dibbour", () => {
    const texte = "רַבָּן גַּמְלִיאֵל אוֹמֵר עַד שֶׁיַּעֲלֶה עַמּוּד הַשַּׁחַר";
    expect(leadRanges(texte, ["רבן גמליאל וכו'"])).toEqual([[0, texte.indexOf(" אוֹמֵר")]]);
    expect(leadRanges(texte, ["רבן שמעון בן גמליאל"])).toEqual([]);
    expect(leadRanges(texte, ["השחר."])).toEqual([[texte.indexOf("הַשַּׁחַר"), texte.length]]);
  });

  it("finds a word quoted twice where the commentator is, after his previous lead", () => {
    // Bereshit 37:18: Rashi comments « ויתנכלו », then « אתו », the second
    // אֹתוֹ of the verse (reported by a reader on Vayeshev, 2nd aliya).
    const texte =
      "וַיִּרְאוּ אֹתוֹ מֵרָחֹק וּבְטֶרֶם יִקְרַב אֲלֵיהֶם וַיִּתְנַכְּלוּ אֹתוֹ לַהֲמִיתוֹ";
    const second = texte.lastIndexOf("אֹתוֹ");
    expect(leadRanges(texte, [["ויתנכלו.", "אתו."]])).toEqual([
      [
        texte.indexOf("וַיִּתְנַכְּלוּ"),
        texte.indexOf("וַיִּתְנַכְּלוּ") + "וַיִּתְנַכְּלוּ".length,
      ],
      [second, second + "אֹתוֹ".length],
    ]);
    // A lead alone, with nothing before it, is still the first in the text.
    expect(leadRanges(texte, ["אתו."])).toEqual([
      [texte.indexOf("אֹתוֹ"), texte.indexOf("אֹתוֹ") + "אֹתוֹ".length],
    ]);
    // Another commentator starts again from the top of the verse.
    expect(leadRanges(texte, [["ויתנכלו."], ["אתו."]])).toEqual([
      [texte.indexOf("אֹתוֹ"), texte.indexOf("אֹתוֹ") + "אֹתוֹ".length],
      [
        texte.indexOf("וַיִּתְנַכְּלוּ"),
        texte.indexOf("וַיִּתְנַכְּלוּ") + "וַיִּתְנַכְּלוּ".length,
      ],
    ]);
    // A lead the commentator wrote out of order falls back on the text.
    expect(leadRanges(texte, [["ויתנכלו.", "ויראו אתו"]])).toEqual([
      [0, texte.indexOf(" מֵרָחֹק")],
      [
        texte.indexOf("וַיִּתְנַכְּלוּ"),
        texte.indexOf("וַיִּתְנַכְּלוּ") + "וַיִּתְנַכְּלוּ".length,
      ],
    ]);
  });

  it("underlines the second אֹתוֹ of Bereshit 37:18 with the real Rashi", () => {
    const rachi = parseParashaRashi(read("rashi/272.json") as never);
    const entry = entries.find((e) => e.type === "Tanakh" && e.id === 272)!;
    const content = parseContent(entry, read("tanakh/272.json"));
    const lines = content.sections.flatMap((s) => s.he);
    const line = lines.findIndex((l) => l.replace(/[\u0591-\u05C7]/g, "").includes("ויתנכלו אתו"));
    expect(line).toBeGreaterThanOrEqual(0);
    const verset = lines[line];
    const leads = rachi[line].map((c) => c.lead).filter(Boolean);
    expect(leads.map((l) => l.replace(/[^\u05D0-\u05EA ]/g, ""))).toEqual(["ויתנכלו", "אתו"]);
    const ranges = leadRanges(verset, [leads]);
    expect(ranges.map(([a, b]) => verset.slice(a, b).replace(/[\u0591-\u05C7]/g, ""))).toEqual([
      "ויתנכלו",
      "אתו",
    ]);
    // The אֹתוֹ underlined is the one right after וַיִּתְנַכְּלוּ.
    expect(verset.slice(ranges[0][1], ranges[1][0]).trim()).toBe("");
  });

  it("réunit les dibbourim qui se chevauchent", () => {
    const texte = "בראשית ברא אלהים";
    expect(leadRanges(texte, ["בראשית.", "בראשית ברא"])).toEqual([[0, 10]]);
    expect(markedPieces(texte, [[0, 10]])).toEqual([
      { text: "בראשית ברא", marked: true, strong: false },
      { text: " אלהים", marked: false, strong: false },
    ]);
  });
});

describe("commentaires d'un verset de la Torah", () => {
  it("propose Rachi aux parachiot, aux Neviim, aux Ketouvim et aux psaumes", () => {
    const berechit = entries.find((e) => e.type === "Tanakh" && e.id === 264)!;
    const josue = entries.find((e) => e.type === "Tanakh" && e.id === 318)!;
    const tehilim = entries.find((e) => e.type === "Tehilim")!;
    const paracha = parseContent(berechit, read("tanakh/264.json")).sections[0];
    const livre = parseContent(josue, read("tanakh/318.json")).sections[0];
    expect(commentaryCorpusOf("Talmud Bavli", chapitre)).toBe("talmud");
    expect(commentaryCorpusOf("Tanakh", paracha, berechit.livre)).toBe("torah");
    expect(commentaryCorpusOf("Tanakh", livre, josue.livre)).toBe("tanakh");
    expect(
      commentaryCorpusOf("Tehilim", parseContent(tehilim, read("tehilim.json")).sections[0]),
    ).toBe("tanakh");
    // La liturgie n'a pas de commentaire.
    expect(commentaryCorpusOf("Sidour", livre)).toBeNull();
  });

  it("souligne « בראשית » dans le premier verset", () => {
    const rachi = parseParashaRashi(read("rashi/264.json") as never);
    const verset = parseContent(entries.find((e) => e.id === 264)!, read("tanakh/264.json"))
      .sections[0].he[0];
    const ranges = leadRanges(
      verset,
      rachi[0].map((c) => c.lead),
    );
    expect(ranges.length).toBeGreaterThan(0);
    expect(verset.slice(ranges[0][0], ranges[0][1]).replace(/[֑-ׇ]/g, "")).toMatch(/^בראשית/);
  });
});

describe("commentaires d'une michna, d'un verset des Neviim", () => {
  it("donne le Bartenura puis les Tossefot Yom Tov de chaque michna, chapitre par chapitre", () => {
    const entry = entries.find((e) => e.type === "Mishna" && e.link.endsWith("_Berakhot"))!;
    const texte = parseContent(entry, read("mishna/berakhot.json"));
    expect(commentaryCorpusOf("Mishna", texte.sections[0])).toBe("mishna");
    const m = parseMishnaMeforshim(read("mishna-meforshim/berakhot.json") as never);
    // Berakhot se lit chapitre par chapitre : le chapitre 2 a ses propres cases.
    const chapitre2 = texte.sections.find((s) => s.index === 2)!;
    const cases = sectionCells(m.bartenura, chapitre2, false);
    expect(cases).toHaveLength(chapitre2.he.length);
    expect(sectionCells(m.bartenura, texte.sections[0], false)[0][0].lead).toBe(
      "מֵאֵימָתַי קוֹרִין.",
    );
    expect(sectionCells(m.tosafotYomTov, texte.sections[0], false)[0][0].lead).toBe(
      "מאימתי קורין את שמע בערבית.",
    );
  });

  it("retrouve Rachi d'un verset de Yehochoua, livre lu d'un seul tenant", () => {
    const josue = entries.find((e) => e.id === 318)!;
    const texte = parseContent(josue, read("tanakh/318.json")).sections[0];
    const cases = sectionCells(
      parseCommentaryGroups((read("rashi/318.json") as { he: unknown }).he),
      texte,
      true,
    );
    expect(cases).toHaveLength(texte.he.length);
    expect(cases[0][0].lead.replace(/[\u0591-\u05C7]/g, "")).toBe("ויהי אחרי מות משה");
  });
});

describe("le début d'une Michna, d'une Guemara", () => {
  const gras = (ligne: string, debut = false) =>
    talmudOpenings(ligne, debut).map(([a, b]) => ligne.slice(a, b).replace(/[\u0591-\u05C7]/g, ""));

  it("met en gras « מתני׳ » et « גמ׳ » avec le mot qui les suit", () => {
    expect(gras("מַתְנִי׳ מֵאֵימָתַי קוֹרִין אֶת שְׁמַע בְּשַׁחֲרִית?")).toEqual(["מתני׳ מאימתי"]);
    expect(gras("גְּמָ׳ תַּנָּא הֵיכָא קָאֵי")).toEqual(["גמ׳ תנא"]);
    expect(gras("אִיכָּא דְּמַתְנֵי לְהָא")).toEqual([]);
  });

  it("met en gras le premier mot du traité, et la fin d'un chapitre", () => {
    expect(gras("מֵאֵימָתַי קוֹרִין אֶת שְׁמַע בָּעֲרָבִין?", true)).toEqual(["מאימתי"]);
    expect(gras("וְהָא לָא קַשְׁיָא. הֲדַרַן עֲלָךְ מֵאֵימָתַי")).toEqual(["הדרן עלך מאימתי"]);
  });

  it("trouve chaque Michna et chaque Guemara de Berakhot", () => {
    const he = read("talmud/berakhot.json") as { he: string[][] };
    const lignes = he.he.flat().filter((l) => typeof l === "string");
    const ouvertes = lignes.filter((l) => talmudOpenings(l).length > 0);
    // 37 « מתני׳ », 34 « גמ׳ », 9 fins de chapitre (une au milieu d'un passage
    // qui ouvre aussi la Michna suivante n'en compte qu'une).
    expect(ouvertes.length).toBeGreaterThan(70);
  });
});
