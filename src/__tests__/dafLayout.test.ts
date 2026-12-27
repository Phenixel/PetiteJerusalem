import { describe, it, expect } from "vitest";
import { dafLines, leadLength, type DafLayoutPage } from "../services/dafLayout";
import type { DafMeforshim } from "../services/textService";

/**
 * Les lignes de la page de Vilna, du fichier à la ligne écrite (dafLayout.ts).
 * Le relevé lui-même est tenu par textLayout.test.ts ; ici, ce qu'on en fait.
 */

const GEMARA = ["מאימתי קורין את שמע", "", "עד סוף האשמורה הראשונה"];
/** La deuxième ligne du fichier est vide : Sefaria la compte, la page non. */
const LINES = [GEMARA[0], GEMARA[2]];
const PASSAGES = [0, 2];

const MEFORSHIM = new Map<number, DafMeforshim>([
  [
    4,
    {
      rashi: [[{ lead: "", text: "סוף הפירוש של הדף הקודם" }]],
      tosafot: [],
      inner: "rashi",
    },
  ],
  [
    5,
    {
      rashi: [[{ lead: "מאימתי קורין", text: "משעה שהכהנים נכנסים" }], [], []],
      tosafot: [[], [], [{ lead: "", text: "עד סוף. פירוש עד שליש הלילה" }]],
      inner: "rashi",
    },
  ],
]);

const PAGE: DafLayoutPage = {
  height: 12000,
  pitch: [280, 250],
  main: [
    [3000, 1500, 4000, [0, 0, 4], [2, 0, 1]],
    [3000, 1780, 4000, [2, 1, 3]],
  ],
  rashi: [
    [7000, 200, 3000, [0, 2, 3, 4]],
    [7000, 450, 3000, [0, 0, 5]],
  ],
  tosafot: [[0, 200, 2800, [2, 0, 6]]],
};

describe("dafLines", () => {
  const lines = dafLines(PAGE, 5, LINES, PASSAGES, MEFORSHIM)!;
  const text = (zone: string): string[] =>
    lines.filter((l) => l.zone === zone).map((l) => l.words.map((w) => w.text).join(" "));

  it("écrit sur chaque ligne les mots que le livre y met", () => {
    expect(text("main")).toEqual(["מאימתי קורין את שמע עד", "סוף האשמורה הראשונה"]);
    expect(text("rashi")).toEqual(["של הדף הקודם", "מאימתי קורין משעה שהכהנים נכנסים"]);
    expect(text("tosafot")).toEqual(["עד סוף. פירוש עד שליש הלילה"]);
  });

  it("garde à chaque mot son passage, son commentaire et son dibbour", () => {
    const main = lines.filter((l) => l.zone === "main").flatMap((l) => l.words);
    expect(main.map((w) => w.passage)).toEqual([0, 0, 0, 0, 2, 2, 2, 2]);
    const [carried, own] = lines.filter((l) => l.zone === "rashi");
    // Un commentaire commencé à la page d'avant ne se relie à aucun passage d'ici.
    expect(carried.words.every((w) => w.passage === -1)).toBe(true);
    expect(own.words.map((w) => w.lead)).toEqual([true, true, false, false, false]);
    expect(own.words.every((w) => w.passage === 0 && w.comment === 0)).toBe(true);
    // Un Tossafot que le fichier ne balise pas : son dibbour finit au premier point.
    const [tosafot] = lines.filter((l) => l.zone === "tosafot");
    expect(tosafot.words.map((w) => w.lead)).toEqual([true, true, false, false, false, false]);
  });

  it("écrit la guemara seule tant que les commentaires arrivent", () => {
    const alone = dafLines(PAGE, 5, LINES, PASSAGES, null)!;
    expect(alone.every((l) => l.zone === "main")).toBe(true);
    expect(alone).toHaveLength(2);
  });

  it("refuse un fichier qui ne colle pas à la guemara", () => {
    expect(dafLines(PAGE, 5, [GEMARA[0]], [0], MEFORSHIM)).toBeNull();
    const far: DafLayoutPage = { ...PAGE, main: [[0, 0, 100, [0, 3, 4]]] };
    expect(dafLines(far, 5, LINES, PASSAGES, MEFORSHIM)).toBeNull();
  });
});

describe("leadLength", () => {
  it("prend le dibbour que le fichier balise", () => {
    expect(leadLength(["הקטר", "חלבים"], ["של", "קרבנות."])).toBe(2);
  });

  it("à défaut, ce qui précède le premier point, s'il est proche", () => {
    expect(leadLength([], "גזרה שמא יעלה ויתלוש. ותימה".split(" "))).toBe(4);
    expect(leadLength([], "ותימה למה לי האי טעמא".split(" "))).toBe(0);
    const long = Array.from({ length: 20 }, () => "מילה");
    expect(leadLength([], [...long, "סוף."])).toBe(0);
  });
});

describe("dafLines, hors des lignes courantes", () => {
  const page: DafLayoutPage = {
    ...PAGE,
    initial: [[4200, 900, 1500, 500, 0, 0, 1]],
    main: [
      [3000, 1500, 4000, [0, 1, 3], [2, 0, 1]],
      [3000, 1780, 4000, [2, 1, 1]],
    ],
    big: [[2, 1, 1]],
    closing: [[3500, 2400, 3000, 300, 2, 2, 2]],
  };
  const lines = dafLines(page, 5, LINES, PASSAGES, MEFORSHIM)!;

  it("écrit le mot d'ouverture à part, avec sa hauteur", () => {
    const opening = lines.find((l) => l.kind === "initial")!;
    expect(opening.words.map((w) => w.text)).toEqual(["מאימתי"]);
    expect(opening.height).toBe(500);
    expect(opening.words[0].passage).toBe(0);
    const first = lines.find((l) => l.zone === "main" && !l.kind)!;
    expect(first.words[0].text).toBe("קורין");
  });

  it("marque les mots que le livre écrit plus grand", () => {
    const big = lines.flatMap((l) => l.words).filter((w) => w.big);
    expect(big.map((w) => w.text)).toEqual(["סוף"]);
  });

  it("écrit à part la ligne qui clôt le chapitre", () => {
    const closing = lines.find((l) => l.kind === "closing")!;
    expect(closing.words.map((w) => w.text).join(" ")).toBe("האשמורה הראשונה");
    expect(closing.height).toBe(300);
    const last = lines.filter((l) => l.zone === "main" && !l.kind).pop()!;
    expect(last.words.map((w) => w.text)).toEqual(["סוף"]);
  });

  it("ends the closing line without the stop of our text, as the book does", () => {
    const stopped = LINES.map((line) => line.replace("הראשונה", "הראשונה."));
    const closed = dafLines(page, 5, stopped, PASSAGES, MEFORSHIM)!.find(
      (l) => l.kind === "closing",
    )!;
    expect(closed.words.map((w) => w.text)).toEqual(["האשמורה", "הראשונה"]);
  });

  it("refuse un mot d'ouverture qui n'existe pas", () => {
    expect(
      dafLines({ ...page, initial: [[0, 0, 10, 10, 9, 0, 1]] }, 5, LINES, PASSAGES, MEFORSHIM),
    ).toBeNull();
  });
});

describe("dafLines, le texte du livre mot par mot", () => {
  const page: DafLayoutPage = {
    ...PAGE,
    short: [
      [0, 0, 1, 1, "קורין [לקמן ד:] כולן"],
      [1, 0, 0, 1, "מאימתי [ב.]"],
    ],
  };
  const lines = dafLines(page, 5, LINES, PASSAGES, MEFORSHIM)!;

  it("écrit chaque mot du livre à part, et les crochets en renvoi", () => {
    const first = lines.find((l) => l.zone === "main")!;
    expect(first.words.map((w) => w.text)).toEqual([
      "מאימתי",
      "קורין",
      "[לקמן",
      "ד:]",
      "כולן",
      "את",
      "שמע",
      "עד",
    ]);
    expect(first.words.map((w) => w.note ?? false)).toEqual([
      false,
      false,
      true,
      true,
      false,
      false,
      false,
      false,
    ]);
  });

  it("garde le dibbour au premier mot seulement", () => {
    const rashi = lines.filter((l) => l.zone === "rashi")[1];
    expect(rashi.words[0]).toMatchObject({ text: "מאימתי", lead: true, short: true });
    expect(rashi.words[1]).toMatchObject({ text: "[ב.]", lead: false, note: true });
  });
});

describe("dafLines, a page read letter by letter", () => {
  const page: DafLayoutPage = {
    ...PAGE,
    short: [[0, 0, 1, 1, "קורין [לקמן ד:] כולן"]],
    fill: [[2, 0, 700, 2800, "ואם תאמר (דף ד:) מאי", 0]],
    bold: [
      [1, 1, 1, 1],
      [3, 0, 0, 2],
    ],
    note: [
      [0, 0, 3, 1],
      [3, 0, 2, 2],
    ],
    large: [[3, 0, 0, 1]],
  };
  const lines = dafLines(page, 5, LINES, PASSAGES, MEFORSHIM)!;
  const told = (key: "lead" | "note", line: (typeof lines)[number]): string[] =>
    line.words.filter((w) => w[key]).map((w) => w.text);

  it("takes the dibbour from the book, not from our texts", () => {
    const rashi = lines.filter((l) => l.zone === "rashi");
    expect(told("lead", rashi[0])).toEqual([]);
    expect(told("lead", rashi[1])).toEqual(["קורין"]);
    expect(told("lead", lines.filter((l) => l.zone === "tosafot").pop()!)).toEqual(["ואם", "תאמר"]);
  });

  it("sets larger the word that opens a Tosafot", () => {
    const opening = lines.filter((l) => l.zone === "tosafot").pop()!.words;
    expect(opening.filter((w) => w.big).map((w) => w.text)).toEqual(["ואם"]);
    expect(lines.filter((l) => l.zone === "rashi").some((l) => l.words.some((w) => w.big))).toBe(
      false,
    );
  });

  it("sets in small type the words the book sets so, and only them", () => {
    // Without the list, « [לקמן » would be small as well.
    expect(told("note", lines.find((l) => l.zone === "main")!)).toEqual(["ד:]"]);
    expect(told("note", lines.filter((l) => l.zone === "tosafot").pop()!)).toEqual(["(דף", "ד:)"]);
  });
});

describe("dafLines, the misprints of the book", () => {
  // The page keeps « שעמ », our text says « שמע ».
  const page: DafLayoutPage = {
    ...PAGE,
    short: [[0, 0, 2, 1, "שעמ"]],
    errata: [[0, 0, 2, "שעמ", "שמע"]],
  };

  it("keeps the word as printed and marks it, alone on its page", () => {
    for (const bold of [undefined, [] as [number, number, number, number][]]) {
      const words = dafLines({ ...page, bold }, 5, LINES, PASSAGES, MEFORSHIM)!.flatMap(
        (line) => line.words,
      );
      expect(words.filter((w) => w.mark).map((w) => [w.text, w.mark])).toEqual([["שעמ", "*"]]);
    }
  });
});

describe("dafLines, les abréviations du livre", () => {
  const page: DafLayoutPage = {
    ...PAGE,
    short: [
      [0, 0, 1, 2, 'ק"ש'],
      [1, 0, 2, 2, "מש'"],
    ],
  };
  const lines = dafLines(page, 5, LINES, PASSAGES, MEFORSHIM)!;

  it("écrit l'abréviation à la place de nos mots, dans la guemara", () => {
    const first = lines.find((l) => l.zone === "main")!;
    expect(first.words.map((w) => w.text)).toEqual(["מאימתי", 'ק"ש', "שמע", "עד"]);
    expect(first.words[1].short).toBe(true);
    expect(first.words[1].passage).toBe(0);
  });

  it("et dans un commentaire, sans toucher aux autres lignes", () => {
    const rashi = lines.filter((l) => l.zone === "rashi");
    expect(rashi[1].words.map((w) => w.text)).toEqual(["מאימתי", "קורין", "מש'", "נכנסים"]);
    expect(rashi[0].words.map((w) => w.text)).toEqual(["של", "הדף", "הקודם"]);
  });
});

describe("dafLines, le texte du livre", () => {
  const page: DafLayoutPage = { ...PAGE, fill: [[2, 0, 700, 2800, "ואם תאמר מאי קאמר", 2]] };
  const lines = dafLines(page, 5, LINES, PASSAGES, MEFORSHIM)!;

  it("écrit la ligne que notre texte n'a pas, dans sa zone, sans la relier", () => {
    const added = lines.filter((l) => l.zone === "tosafot").pop()!;
    expect(added.words.map((w) => w.text)).toEqual(["ואם", "תאמר", "מאי", "קאמר"]);
    expect(added.words.map((w) => w.lead)).toEqual([true, true, false, false]);
    expect(added.words.every((w) => w.passage === -1)).toBe(true);
    expect(added.y).toBe(700);
  });
});
