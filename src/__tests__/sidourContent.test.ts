import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import textStudiesJson from "../datas/textStudies.json";
import type { TextStudiesJson, TextStudyJsonEntry } from "../models/models";
import { HDate, months } from "@hebcal/core";
import { parseContent, resolveFilePath, saidOn } from "../services/textService";
import type { TextContent, TextParagraph, TextRun } from "../services/textService";
import { injectWeeklyTorah } from "../services/sidourService";
import type { WeeklyParasha } from "../services/dailyCycles";
import { activeOccasions, getParashaForShabbat } from "../services/dailyCycles";
import torahWeekdayJson from "../datas/torahWeekday.json";

/**
 * Les fichiers du sidour (public/texts/tefila/{chaharit,minha,arvit}.json,
 * générés par scripts/build-sidour.mjs) : leur structure doit rester en
 * accord avec le lecteur, les clés `when` avec les occasions du calendrier
 * (dailyCycles.activeOccasions), les clés `zman` avec TefilaZman.
 *
 * Le corpus du sidour porte aussi des textes qui ne sont pas des offices (le
 * Chema du coucher, le tikoun hatsot, la havdala, générés par
 * scripts/build-brahot.mjs ; le Kaddich, généré par scripts/build-sidour.mjs
 * comme les offices) : ce qui tient à la 'Amida et aux horaires ne les
 * regarde pas, et ils sont vérifiés plus bas avec les autres textes de
 * liturgie.
 */

const OFFICES = ["chaharit", "minha", "arvit"];

const allEntries = (textStudiesJson as TextStudiesJson).textStudies;

const sidourEntries = allEntries.filter(
  (entry) =>
    String(entry.type) === "Sidour" &&
    OFFICES.some((office) => resolveFilePath(entry).endsWith(`/${office}.json`)),
);

/** Les textes de liturgie qui ne sont pas des offices. */
const autresLiturgies = allEntries.filter(
  (entry) =>
    ["Sidour", "Brahot", "Moadim"].includes(String(entry.type)) && !sidourEntries.includes(entry),
);

/** Les clés `when` que le calendrier sait poser (voir activeOccasions). */
const KNOWN_WHEN = new Set([
  "shabbat",
  "rosh-chodesh",
  "rosh-hashana",
  "yom-tov",
  "sukkot",
  "nissim",
  "moadim",
  "moed",
  "hol-hamoed",
  "loulav",
  "shabbat-or-moed",
  "teshuva",
  "erev-kippour",
  "ete",
  "hiver",
  "barkhenou",
  "barekh-alenou",
  "tahanoun",
  "tahanoun-minha",
  "tahanoun-lundi-jeudi",
  "sans-tahanoun",
  "sans-tahanoun-minha",
  "tahanoun-ordinaire",
  "taanit",
  "selihot-tsom",
  "tsom-guedalia",
  "tsom-tevet",
  "tsom-esther",
  "tsom-tamouz",
  "tsom-esther-veille",
  "tsom-vendredi",
  "tsom-minha",
  "hallel",
  "hallel-complet",
  "hallel-abrege",
  "hallel-brakha-houts-laarets",
  "hanouka",
  "rosh-chodesh-hanouka",
  "pourim",
  "omer",
  ...Array.from({ length: 8 }, (_, i) => `hanouka-${i + 1}`),
  ...Array.from({ length: 7 }, (_, i) => `souccot-${i + 1}`),
  "chabbat-souccot",
  "eretz-israel",
  "houts-laarets",
  ...Array.from({ length: 49 }, (_, i) => `omer-${i + 1}`),
  "tisha-beav",
  "sans-tisha-beav",
  "chir-tsom-tichri",
  "chir-tsom-tamouz",
  "chir-lendemain-kippour",
  "chir-hanouka",
  "chir-pourim",
  "torah-semaine",
  "sefer-torah",
  "ledavid",
  "lamnatseah-minha",
  "chir-moed-minha",
  "moussaf",
  "motsae",
  "hoshana-rabba",
  "pesach",
  "shavuot",
  "shemini-atzeret",
  "magdil",
  "migdol",
  // Hatsot halayla passé : posée par le lecteur, pas par le calendrier (comme
  // « sans-tahanoun »), elle change au milieu de la nuit sans que le jour
  // hébraïque bouge.
  "apres-hatsot",
  // La nuit sans tahanoun, posée par le lecteur (voir nightWithoutTachanun) :
  // elle dépend de hatsot à la sortie de Chabbat.
  "sans-tahanoun-nuit",
  "motsae-yom-tov",
  ...Array.from({ length: 7 }, (_, day) => `jour-${day}`),
]);

/**
 * Les clés d'une condition (voir saidOn) : « teshuva|hoshana-rabba » en
 * nomme deux, « !teshuva » une, niée. Les fichiers du sidour n'écrivent
 * plus ni l'une ni l'autre forme dans un `when` (voir
 * sidourCompatibilite.test.ts) ; la lecture reste tolérante, d'autres
 * corpus de liturgie peuvent les porter.
 */
const keysOf = (when: string): string[] =>
  when.split("|").map((key) => key.trim().replace(/^!/, ""));

const KNOWN_ZMAN = new Set(["chaharit", "shema", "amida", "minha", "arvit"]);

function loadRaw(entry: TextStudyJsonEntry): unknown {
  const rel = resolveFilePath(entry).replace(/^\//, "");
  return JSON.parse(readFileSync(resolve(__dirname, "../../public", rel), "utf8"));
}

/** Le découpage de la lecture du lundi et du jeudi, paracha par paracha. */
const TORAH_WEEKDAY = torahWeekdayJson as Record<string, { n: number }[]>;

/** Un texte hébreu sans ses signes : les voyelles varient, les lettres non. */
const sansSignes = (texte: string): string =>
  texte.replace(/[\u0591-\u05C7]/g, "").replace(/\s+/g, " ");

function isFullRubric(value: unknown): boolean {
  if (typeof value !== "object" || value === null) return false;
  const rubric = value as Record<string, unknown>;
  return ["fr", "en", "he"].every(
    (lang) => typeof rubric[lang] === "string" && (rubric[lang] as string).length > 0,
  );
}

describe("catalogue du sidour", () => {
  it("porte les trois offices, chacun vers son fichier", () => {
    const paths = sidourEntries.map((entry) => resolveFilePath(entry)).sort();
    expect(paths).toEqual([
      "/texts/tefila/arvit.json",
      "/texts/tefila/chaharit.json",
      "/texts/tefila/minha.json",
    ]);
  });
});

describe.each(sidourEntries.map((entry) => [resolveFilePath(entry), entry] as const))(
  "fichier %s",
  (_path, entry) => {
    const content: TextContent = parseContent(entry, loadRaw(entry));
    const blocks = content.sections[0]?.blocks ?? [];

    it("se parse en une section avec des blocs", () => {
      expect(content.sections).toHaveLength(1);
      expect(blocks.length).toBeGreaterThan(5);
      expect(content.sections[0].he.length).toBeGreaterThan(30);
    });

    it("names the elders in Al hatsadikim, as the printed Sephardi siddur does", () => {
      // The Edot HaMizrach export leaves "ve'al zikneihem" out (user
      // feedback of November 24, 2026): the build puts it back.
      const lines = blocks.flatMap((b) => b.lines).map(sansSignes);
      const tsadikim = lines.filter((line) => line.startsWith("על הצדיקים ועל החסידים"));
      expect(tsadikim).toHaveLength(1);
      expect(tsadikim[0]).toContain("בית ישראל, ועל זקניהם, ועל פליטת בית סופריהם");
    });

    it("offers Ribono shel olam inside Shema kolenu, without the confession on days without tachanun", () => {
      // Every 'Amida (user feedback of November 24, 2026): muted, with its
      // rubric, between the two halves of the cut paragraph. On the days
      // without tachanun the rubric leaves out the confession (same user,
      // November 29, 2026).
      const i = blocks.findIndex((b) =>
        b.lines.some((line) => sansSignes(line).startsWith("רבונו של עולם, חטאתי עויתי")),
      );
      expect(i).toBeGreaterThan(0);
      const lines = blocks[i].lines.map(sansSignes);
      const ribono = lines.findIndex((line) => line.startsWith("רבונו של עולם, חטאתי עויתי"));
      expect(lines.slice(0, ribono).some((line) => line.startsWith("שמע קולנו"))).toBe(true);
      expect(lines[ribono + 1]).toMatch(/^ומלפניך מלכנו/);
      expect(lines[ribono]).toContain("בזכות שמך הגדול הממונה על הפרנסה");
      expect(lines[ribono]).not.toContain("יאהדונהי");
      expect(JSON.stringify(loadRaw(entry))).toContain(
        "Les jours sans Ta'hanoun, on omet la confession",
      );
    });

    it("folds what only some add to the 'Amida under its rubric", () => {
      // Owner's request of December 15, 2026: the "certains ajoutent" of the
      // 'Amida broke the reading for those who don't say them. Each one is
      // folded under its rubric (see TextParagraph.folded).
      const start = blocks.findIndex((b) => b.kotel);
      expect(start).toBeGreaterThan(0);
      const additions = blocks
        .slice(start)
        .flatMap((b) => b.paragraphs ?? [])
        .filter((p) => p.rubric && /^Certains (ajoutent|disent) ici /.test(p.rubric.fr));
      const expected = _path.includes("chaharit") ? 4 : 2;
      expect(additions).toHaveLength(expected);
      expect(additions.every((p) => p.folded && p.muted)).toBe(true);
    });

    it("carries the tikkun habrit yehi ratson vowelled, at Shacharit only", () => {
      const habrit = blocks
        .flatMap((b) => b.lines)
        .filter((line) => sansSignes(line).includes("שכל טפה וטפה של זרע"));
      if (!_path.includes("chaharit")) {
        expect(habrit).toHaveLength(0);
        return;
      }
      expect(habrit).toHaveLength(1);
      expect(habrit[0]).toMatch(/[\u05B0-\u05BC]/);
      expect(sansSignes(habrit[0])).toContain("שתחזירם למקומם במקום הקודש");
    });

    it("n'utilise que des clés when connues du calendrier", () => {
      // Sur les blocs, sur les paragraphes, sur les fragments et sur les
      // halakhot, dans la condition (`when`) comme dans l'exception
      // (`unless`) : une clé inconnue masquerait un passage pour toujours,
      // ou le dirait tous les jours.
      const whens = blocks.flatMap((b) => [
        b.when,
        b.unless,
        ...(b.halakhot ?? []).flatMap((h) => [h.when, h.unless]),
        ...(b.paragraphs ?? []).flatMap((p) => [
          p.when,
          p.unless,
          ...p.runs.flatMap((run) => [run.when, run.unless]),
        ]),
      ]);
      const unknown = whens
        .filter((when): when is string => Boolean(when))
        .flatMap(keysOf)
        .filter((key) => !KNOWN_WHEN.has(key));
      expect(unknown).toEqual([]);
    });

    it("n'utilise que des horaires connus du lecteur", () => {
      const zmanim = blocks.filter((b) => b.zman).map((b) => b.zman!);
      expect(zmanim.length).toBeGreaterThan(0);
      expect(zmanim.filter((zman) => !KNOWN_ZMAN.has(zman))).toEqual([]);
    });

    it("donne ses didascalies et halakhot dans les trois langues", () => {
      for (const block of blocks) {
        if (block.labelText) expect(isFullRubric(block.labelText)).toBe(true);
        for (const halakha of block.halakhot ?? []) expect(isFullRubric(halakha)).toBe(true);
        for (const paragraph of block.paragraphs ?? []) {
          if (paragraph.rubric) expect(isFullRubric(paragraph.rubric)).toBe(true);
        }
      }
    });

    it("replie ce qui ne se dit qu'avec le 'hazan (kedoucha, kaddich)", () => {
      // Le fil de qui prie seul reste net : la kedoucha, Modim dérabanan et
      // les Kaddich du 'hazan vivent dans des encadrés repliés (fold), jamais
      // masqués. La clé « hazan » n'est pas une occasion du calendrier : rien
      // ne les déplie d'office. Celle de Lédavid en est une, et c'est tout
      // l'intérêt : l'encadré s'ouvre de lui-même en sa saison.
      const folded = blocks.filter((b) => b.fold);
      expect(folded.length).toBeGreaterThanOrEqual(2);
      // Le jeûne qu'on prend sur soi à Min'ha n'est pas non plus une
      // occasion : l'encadré reste replié, le lecteur l'ouvre le jour où il
      // veut jeûner.
      for (const block of folded) {
        expect(["hazan", "ledavid", "avel", "taanit-yahid"]).toContain(block.fold);
        expect(block.labelText).toBeDefined();
        expect(block.lines.length).toBeGreaterThan(0);
      }
      const labels = folded.map((b) => b.label);
      expect(labels.some((l) => l.includes("Kaddich"))).toBe(true);
    });

    it("garde les variantes de saison, exclusives et à leur place", () => {
      const whens = blocks.map((b) => b.when).filter(Boolean);
      // La demande de pluie : deux paragraphes entiers, un par saison, dans
      // le fil ordinaire (plain), avec la halakha de l'oubli.
      for (const saison of ["barkhenou", "barekh-alenou"]) {
        const bloc = blocks.find((b) => b.when === saison)!;
        expect(bloc.plain).toBe(true);
        expect(bloc.halakhot?.length).toBe(1);
      }
      expect(whens).toContain("moed"); // Ya'alé véyavo
      expect(whens).toContain("nissim"); // 'Al hanissim
      // La mention de la pluie : deux fragments dans le paragraphe des
      // Guevourot, à leur place après « rav lehochia' », l'un ou l'autre.
      const gevurot = blocks.find((b) =>
        (b.paragraphs ?? []).some((p) => p.runs.some((run) => run.when === "ete")),
      )!;
      const runs = gevurot.paragraphs![0].runs;
      const ete = runs.findIndex((run) => run.when === "ete");
      const hiver = runs.findIndex((run) => run.when === "hiver");
      expect(sansSignes((runs[ete - 1] as { text: string }).text)).toContain("רב להושיע");
      expect(hiver).toBe(ete + 1);
      expect(sansSignes((runs[hiver + 1] as { text: string }).text)).toContain("מכלכל חיים");
      // Un texte de saison n'est pas un ajout signalé : pas d'accent.
      expect((runs[ete] as { accent?: boolean }).accent).toBeUndefined();
    });

    it("met les ajouts des dix jours de techouva à leur place, en accent", () => {
      // Comme dans un siddour imprimé : Zokhrénou au milieu d'Avot, Hamélekh
      // hakadoch à la place de haEl hakadoch, et rien d'autre ces jours-là.
      // Chaque fragment `teshuva` est en accent (couleur du thème), et une
      // conclusion remplacée a son fragment « unless: teshuva » à côté.
      const teshuva = blocks.flatMap((b) =>
        (b.paragraphs ?? []).flatMap((p) =>
          // Les didascalies portent la clé sans être un ajout : seul l'hébreu
          // se lit à la couleur du thème.
          p.runs.filter((run) => run.when === "teshuva" && run.kind === "he"),
        ),
      );
      const textes = teshuva.map((run) => (run.kind === "he" ? sansSignes(run.text) : ""));
      expect(textes.some((t) => t.startsWith("זכרנו לחיים"))).toBe(true);
      expect(textes.some((t) => t.startsWith("מי כמוך אב הרחמן"))).toBe(true);
      expect(textes).toContain("המלך הקדוש:");
      expect(textes).toContain("המלך המשפט:");
      expect(textes.some((t) => t.startsWith("וכתב לחיים"))).toBe(true);
      expect(textes.some((t) => t.startsWith("ובספר חיים"))).toBe(true);
      expect(textes).toContain("עושה השלום");
      for (const run of teshuva) expect(run.kind === "he" && run.accent).toBe(true);
      // Plus aucun bloc entier « teshuva » dans la 'Amida : les ajouts vivent
      // dans leurs paragraphes.
      const amida = blocks.findIndex((b) => b.label === "'Amida");
      const avinou = blocks.findIndex((b) => b.label === "Avinou Malkénou");
      for (const bloc of blocks.slice(amida, avinou)) expect(bloc.when).not.toBe("teshuva");
      // Les conclusions ordinaires cèdent la place, sans accent.
      const ordinaires = blocks.flatMap((b) =>
        (b.paragraphs ?? []).flatMap((p) =>
          p.runs.filter((run) => run.unless === "teshuva" && !run.when),
        ),
      );
      expect(ordinaires.map((run) => (run.kind === "he" ? sansSignes(run.text) : ""))).toEqual([
        "האל הקדוש:",
        "מלך אוהב צדקה ומשפט:",
        "עשה שלום",
      ]);
      for (const run of ordinaires) expect(run.kind === "he" && run.accent).toBeUndefined();
    });

    it("accompagne chaque ajout de la halakha de l'oubli, le jour dit seulement", () => {
      const halakhot = blocks.flatMap((b) => b.halakhot ?? []);
      const teshuva = halakhot.filter((h) => h.when === "teshuva");
      expect(teshuva.length).toBeGreaterThanOrEqual(6);
      expect(teshuva.some((h) => h.fr.includes("Hamélekh hakadoch"))).toBe(true);
      // Ya'alé véyavo, 'Al hanissim : la halakha suit le bloc, qui a déjà sa
      // condition.
      const yv = blocks.find((b) => b.when === "moed")!;
      expect(yv.halakhot?.length).toBeGreaterThanOrEqual(1);
      expect(blocks.find((b) => b.when === "nissim")!.halakhot).toHaveLength(1);
    });

    it("ne nomme dans Ya'alé véyavo que la fête du jour", () => {
      const yv = blocks.find((b) => b.when === "moed")!;
      const runs = yv.paragraphs![0].runs;
      expect(runs.map((run) => run.when)).toEqual([
        undefined,
        "rosh-chodesh",
        "pesach",
        "sukkot",
        undefined,
      ]);
    });

    it("ne dit dans 'Al hanissim que le récit du jour", () => {
      const nissim = blocks.find((b) => b.when === "nissim")!;
      expect(nissim.paragraphs!.map((p) => p.when)).toEqual([undefined, "hanouka", "pourim"]);
    });

    it("dit Lédavid, et la saison décide de ce qu'on en voit", () => {
      // Le psaume 27 se dit aux trois offices, d'Eloul à Chemini 'Atséret. Il
      // n'existe que dans les sections de Cha'harit chez Sefaria : Min'ha et
      // Arvit le lui empruntent (voir sourcesFor dans build-sidour.mjs).
      //
      // À Cha'harit et à Min'ha il n'est là qu'en saison (`when`). À Arvit il
      // ouvre l'office toute l'année, dans un encadré (`fold`) que sa saison
      // déplie : c'est le premier texte de la page, il ne peut pas y
      // apparaître et disparaître sans laisser l'office sans entrée.
      // On le cherche à sa saison, non à son titre : dans le fil de Cha'harit
      // et de Min'ha il n'en a plus, une ligne ne vaut pas un repère de menu.
      const ledavid = blocks.filter((b) => b.when === "ledavid" || b.fold === "ledavid");
      expect(ledavid).toHaveLength(1);
      expect(ledavid[0].lines).toHaveLength(1);
      expect(sansSignes(ledavid[0].lines[0])).toContain("לדוד יהוה אורי");
      // L'encadré d'Arvit garde son titre : c'est par lui qu'on le déplie.
      if (ledavid[0].fold) expect(ledavid[0].labelText).toBeDefined();
    });

    it("ouvre le parchemin au pitoum haketoret et au Lamnatséa'h, et là seulement", () => {
      // Le drapeau vient de la recette (`klaf` dans build-sidour.mjs), posé
      // sur le paragraphe d'où le parchemin s'ouvre : « Ata hou » pour le
      // pitoum haketoret, le premier verset du psaume 67 pour la menora.
      // Cha'harit dit la ketoret deux fois (aux korbanot, après Ein
      // kélohénou), Min'ha une fois, Arvit jamais ; le psaume 67 se dit une
      // fois par office (après le compte du 'Omer, à Arvit).
      const paragraphes = blocks.flatMap((b) => b.paragraphs ?? []);
      const texte = (p: TextParagraph): string =>
        sansSignes(
          p.runs
            .filter((r): r is TextRun & { kind: "he" } => r.kind === "he")
            .map((r) => r.text)
            .join(" "),
        );
      for (const paragraphe of paragraphes) {
        const debut = texte(paragraphe);
        if (debut.startsWith("אתה הוא יהוה אלהינו, שהקטירו")) {
          expect(paragraphe.klaf).toBe("ketoret");
        } else if (debut.startsWith("למנצח בנגינת")) {
          expect(paragraphe.klaf).toBe("menora");
        } else {
          expect(paragraphe.klaf).toBeUndefined();
        }
      }
      const office = resolveFilePath(entry);
      const ketoret = paragraphes.filter((p) => p.klaf === "ketoret").length;
      expect(ketoret).toBe(office.includes("chaharit") ? 2 : office.includes("minha") ? 1 : 0);
      expect(paragraphes.filter((p) => p.klaf === "menora")).toHaveLength(1);
    });

    it("offre la boussole du Kotel au titre de la 'Amida", () => {
      // La 'Amida se dit tourné vers Jérusalem : son titre porte la boussole.
      // Le drapeau vient de la recette, pas d'une retouche du fichier, sans
      // quoi la prochaine génération l'emporterait sans rien signaler.
      const amida = blocks.filter((b) => b.label === "'Amida");
      expect(amida).toHaveLength(1);
      expect(amida[0].kotel).toBe(true);
    });

    it("pose la 'hazara à la fin de chaque 'Amida que le 'hazan répète", () => {
      // Le bouton « 'Hazara » (LiturgyText) remonte au dernier titre `kotel`
      // et déplie les passages du 'hazan d'ici là : chaque 'Amida répétée
      // (Cha'harit, Min'ha, les deux Moussaf) a donc sa fin marquée, sur le
      // bloc de 'Ossé chalom, avec au moins un passage du 'hazan entre les
      // deux. Arvit n'a pas de répétition, et pas de bouton.
      const hazara = blocks.flatMap((b, i) => (b.hazara ? [i] : []));
      if (resolveFilePath(entry).includes("arvit")) {
        expect(hazara).toEqual([]);
        return;
      }
      const kotel = blocks.flatMap((b, i) => (b.kotel ? [i] : []));
      expect(hazara).toHaveLength(kotel.length);
      kotel.forEach((debut, k) => {
        const fin = hazara[k];
        expect(fin).toBeGreaterThan(debut);
        expect(fin).toBeLessThan(kotel[k + 1] ?? Infinity);
        const entre = blocks.slice(debut, fin + 1);
        expect(entre.some((b) => b.fold === "hazan")).toBe(true);
        expect(blocks[fin].when).toBe(blocks[debut].when);
        expect(sansSignes(blocks[fin].lines.join(" "))).toContain("במרומיו");
      });
    });

    it("revêt le talit et les téfilines avant d'entrer dans la prière", () => {
      // À Cha'harit seulement, et à leur place : après les bénédictions du
      // matin, avant 'Akédat Its'hak. On ne prie pas d'abord pour s'en revêtir
      // ensuite.
      const talit = blocks.findIndex((b) => b.label === "Le talit et les téfilines");
      if (!resolveFilePath(entry).includes("chaharit")) {
        expect(talit).toBe(-1);
        return;
      }
      // Les téfilines suivent le talit sans titre à eux. Les passages titrés
      // suivants sont la prière de 'Hana, que la source place avant la
      // 'Akéda, puis les korbanot : le léchem yi'houd se glisse entre eux
      // sans titre.
      expect(blocks[talit + 1].label).toBeFalsy();
      const titres = blocks
        .slice(talit + 1)
        .filter((b) => b.label)
        .map((b) => b.label);
      expect(titres.slice(0, 2)).toEqual(["Prière de 'Hana", "Korbanot"]);
      // Les deux parachiot des téfilines se lisent dans le bloc des téfilines,
      // sans titre à elles : le menu de lecture n'a pas à les distinguer.
      const tefilines = blocks[talit + 1];
      expect(tefilines.lines.length).toBeGreaterThanOrEqual(6);
      expect(sansSignes(tefilines.lines.at(-1)!)).toContain("והיה כייבאך");
      expect(blocks[talit].lines.length).toBeGreaterThan(0);
    });

    it("ferme le moment du tahanoun par un Kaddich, quel que soit le jour", () => {
      // Après le tahanoun, après les supplications du lundi et du jeudi,
      // après les sli'hot d'un jeûne, ou après « Yehi chem » les jours sans
      // tahanoun : le Kaddich vient dans tous les cas, et ne porte donc
      // aucune condition.
      const chaharit = resolveFilePath(entry).includes("chaharit");
      const cle = chaharit ? "tahanoun-ordinaire" : "tahanoun-minha";
      // Le premier bloc du tahanoun : la clé revient plus loin dans l'office
      // (les psaumes qui suivent Achré), ce n'est plus le même moment.
      const debut = blocks.map((b) => b.when).indexOf(cle);
      if (debut < 0) return; // Arvit n'a pas de tahanoun.

      const suite = blocks.slice(debut + 1);
      const yehiChem = suite.find(
        (b) => b.when === (chaharit ? "sans-tahanoun" : "sans-tahanoun-minha"),
      );
      expect(sansSignes(yehiChem?.lines.join(" ") ?? "")).toContain("יהי שם יהוה מברך");

      const kaddich = suite.find((b) => b.fold === "hazan");
      expect(kaddich).toBeDefined();
      expect(kaddich!.when).toBeUndefined();
      expect(sansSignes(kaddich!.lines.join(" "))).toContain("יתגדל ויתקדש");
    });

    it("place birkat kohanim juste avant Sim chalom, quand l'office en a", () => {
      // Les cohanim se tournent vers l'arche quand le 'hazan commence Sim
      // chalom : la bénédiction est finie quand il l'entame, elle vient donc
      // juste avant. Arvit n'en a pas ; à Min'ha, elle n'est là qu'un jour de
      // jeûne, et l'office ordinaire enchaîne « Vé'al koulam » sur Sim chalom.
      const i = blocks.findIndex((b) => b.label === "Birkat kohanim");
      if (i < 0) {
        expect(resolveFilePath(entry)).toContain("arvit");
        return;
      }
      expect(blocks[i].fold).toBe("hazan");
      expect(sansSignes(blocks[i + 1].lines[0]).startsWith("שים שלום")).toBe(true);
    });

    it("donne son 'Anénou à chacun, et celui du 'hazan à sa place", () => {
      // Deux 'Anénou, qui ne sont pas au même endroit : celui du 'hazan est
      // une bénédiction à lui, entre Réé et Refaénou ; celui de chacun entre
      // dans Chéma kolénou, sans conclusion. Arvit n'en a pas : on ne jeûne
      // pas la nuit.
      const hazan = blocks.findIndex((b) => b.label === "'Anénou (le 'hazan)");
      if (hazan < 0) {
        expect(resolveFilePath(entry)).toContain("arvit");
        return;
      }
      expect(blocks[hazan].when).toBe("taanit");
      expect(blocks[hazan].fold).toBe("hazan");
      // Refaénou suit tout de suite : la bénédiction du 'hazan s'insère entre
      // Réé et elle.
      expect(sansSignes(blocks[hazan + 1].lines[0]).startsWith("רפאנו")).toBe(true);

      // Celui de chacun : plus loin, dans Chéma kolénou, avant « Ki Ata
      // chomé'a », en accent, avec sa didascalie glissée dans le fil.
      const chacun = blocks.findIndex(
        (b, i) =>
          i > hazan &&
          (b.paragraphs ?? []).some((p) => p.runs.some((run) => run.when === "taanit")),
      );
      expect(chacun).toBeGreaterThan(hazan);
      const runs = blocks[chacun].paragraphs!.find((p) =>
        p.runs.some((run) => run.when === "taanit"),
      )!.runs;
      const anenou = runs.findIndex((run) => run.kind === "he" && run.when === "taanit");
      expect(sansSignes((runs[anenou] as { text: string }).text)).toContain("עננו אבינו");
      expect((runs[anenou] as { accent?: boolean }).accent).toBe(true);
      expect(runs[anenou - 1].kind).toBe("rubric");
      // Every office cuts Shema kolenu for the prayers for livelihood:
      // Anenu's paragraph then opens on "Oumilefanekha malkenou".
      expect(sansSignes((runs[0] as { text: string }).text)).toMatch(/שמע קולנו|ומלפניך מלכנו/);
      expect(sansSignes(blocks[chacun].lines.join(" "))).toContain("שמע קולנו");
      expect(sansSignes((runs[anenou + 1] as { text: string }).text)).toContain("כי אתה שומע");
    });
  },
);

describe("Min'ha : le jeûne qu'on prend sur soi", () => {
  const entry = sidourEntries.find((e) => resolveFilePath(e).includes("minha"))!;
  const blocks = parseContent(entry, loadRaw(entry)).sections[0].blocks ?? [];

  it("vit dans un encadré replié, avant de reculer de trois pas", () => {
    const i = blocks.findIndex((b) => b.fold === "taanit-yahid");
    expect(i).toBeGreaterThan(0);
    expect(blocks[i].labelText).toBeDefined();
    expect(sansSignes(blocks[i].lines[0])).toContain("רבון העולמים, הריני לפניך");
    // Avant lui, la fin de la 'Amida ; après lui, le jour du jeûne seulement,
    // puis 'Ossé chalom dans le fil.
    // ("Yihyu leratzon", then Rav's prayer that some add there.)
    expect(sansSignes(blocks[i - 1].lines.at(-2)!)).toContain("יהיו לרצון");
    expect(sansSignes(blocks[i - 1].lines.at(-1)!)).toContain("שתתן לנו חיים ארוכים");
    expect(blocks[i + 1].when).toBe("taanit");
    expect(sansSignes(blocks[i + 1].lines[0])).toContain("גלוי לפניך");
    expect(sansSignes(blocks[i + 2].lines[0])).toContain("שלום במרומיו");
  });
});

describe("Min'ha : les jeûnes publics", () => {
  const entry = sidourEntries.find((e) => resolveFilePath(e).includes("minha"))!;
  const blocks = parseContent(entry, loadRaw(entry)).sections[0].blocks ?? [];

  it("lit « Vaye'hal Moché » en trois montées, sans Kaddich après la lecture", () => {
    // La sortie du séfer précède, avec les clés de tahanoun de Min'ha.
    const sortie = blocks.findIndex((b) => b.label === "Lecture de la Torah");
    expect(blocks[sortie].when).toBe("taanit");
    expect(blocks[sortie].paragraphs![0].when).toBe("tahanoun-minha");
    // Les trois montées dans un seul bloc, sans titre à lui.
    const vayehal = blocks[sortie + 1];
    expect(vayehal.when).toBe("taanit");
    expect(vayehal.label).toBe("");
    expect(vayehal.lines).toHaveLength(3);
    expect(sansSignes(vayehal.lines[0])).toContain("ויחל משה");
    // Après la bénédiction de l'appelé, pas de Kaddich : la haftara, puis
    // le psaume, Yehalelou et le demi-Kaddich qui ouvre la 'Amida.
    expect(sansSignes(blocks[sortie + 2].lines[0])).toContain("אשר נתן לנו את תורתו");
    expect(blocks[sortie + 3].label).toBe("Haftara");
  });

  it("laisse le choix de la haftara : « Dirchou », « Chouva Israël », ou rien", () => {
    const options = blocks.filter((b) => b.choice?.key === "haftara-tsom");
    expect(options.map((b) => b.choice!.id)).toEqual(["dirchou", "chouva", "aucune"]);
    // À tous les jeûnes des sli'hot, et un seul titre pour le menu.
    for (const b of options) expect(b.when).toBe("selihot-tsom");
    expect(options.map((b) => b.label)).toEqual(["Haftara", "", ""]);
    // Le jour propose « Dirchou » à Guedalia, rien aux trois autres.
    expect(options[0].choice!.preferred).toBe("tsom-guedalia");
    expect(options[1].choice!.preferred).toBeUndefined();
    expect(options[2].choice!.preferred).toBe("tsom-tevet|tsom-esther|tsom-tamouz");
    // La note dit qui lit quoi, sur chaque option : elle précède le sélecteur.
    for (const b of options) expect(b.halakhot![0].fr).toMatch(/^Qui lit quoi/);
    const [dirchou, chouva, aucune] = options;
    expect(sansSignes(dirchou.lines.join(" "))).toContain("דרשו יהוה בהמצאו");
    expect(sansSignes(dirchou.lines.join(" "))).toContain("אשר בחר בנביאים טובים");
    expect(sansSignes(dirchou.lines.at(-1)!)).toContain("מגן דוד");
    expect(sansSignes(chouva.lines.join(" "))).toContain("שובה ישראל");
    expect(sansSignes(chouva.lines.join(" "))).toContain("מיאל כמוך");
    expect(sansSignes(chouva.lines.at(-1)!)).toContain("מגן דוד");
    expect(aucune.lines).toEqual([]);
  });

  it("change de psaumes la veille de Pourim et le vendredi", () => {
    // Les psaumes sont des lignes dans le fil, sans titre, et ne sont pas
    // les options d'un choix (la haftara de Tich'a beAv en a une sans titre).
    const psaume = (when: string) => blocks.filter((b) => b.when === when && !b.label && !b.choice);
    // En rangeant le séfer : 20, ou 124, ou 126.
    expect(sansSignes(psaume("tsom-minha")[0].lines[0])).toContain("יענך יהוה ביום צרה");
    expect(sansSignes(psaume("tsom-esther-veille")[0].lines[0])).toContain("לולי יהוה");
    expect(sansSignes(psaume("tsom-vendredi")[0].lines[0])).toContain("בשוב יהוה");
    // Après le Kaddich : 102, deux fois pour deux jours qui s'excluent (les
    // quatre jeûnes, puis Tich'a beAv), ou 22 la veille de Pourim (le
    // vendredi, le 93 du bloc jour-5 est déjà là).
    expect(sansSignes(psaume("tsom-minha")[1].lines[0])).toContain("תפלה לעני");
    expect(sansSignes(psaume("tisha-beav")[0].lines[0])).toContain("תפלה לעני");
    expect(sansSignes(psaume("tsom-esther-veille")[1].lines[0])).toContain("אילת השחר");
    // La supplique « Chema' koli » ouvre l'office, en retrait.
    const chema = blocks.find((b) => b.label === "Supplique « Chema' koli »")!;
    expect(chema.when).toBe("tsom-minha");
    expect(blocks.indexOf(chema)).toBe(1); // juste après le marqueur d'horaire
    expect(chema.lines).toHaveLength(29);
  });
});

describe("Min'ha : la veille de Kippour", () => {
  const entry = sidourEntries.find((e) => resolveFilePath(e).includes("minha"))!;
  const blocks = parseContent(entry, loadRaw(entry)).sections[0].blocks ?? [];
  const debut = blocks.findIndex((b) => b.label === "Vidouy (confession)");
  const vidouy = blocks.slice(debut, debut + 4);

  it("ouvre le vidouy dans la 'Amida, entre les deux « Yihyou lératson »", () => {
    // C'est le seul jour où la confession entre dans la 'Amida de semaine :
    // on se confesse avant le repas qui précède le jeûne. Elle s'ouvre après
    // le premier « Yihyou lératson » et se ferme sur « Élohaï netsor ».
    expect(debut).toBeGreaterThan(0);
    expect(sansSignes(blocks[debut - 1].lines.at(-1)!)).toContain("יהיו לרצון");
    const suite = blocks[debut + 4];
    expect(suite.when).toBeUndefined();
    expect(sansSignes(suite.lines[0])).toContain("אלהי, נצר לשוני מרע");
    expect(sansSignes(suite.lines.at(-2)!)).toContain("יהיו לרצון");
    expect(sansSignes(suite.lines.at(-1)!)).toContain("שתתן לנו חיים ארוכים");
    // Quatre blocs, tous à ce jour-là, tous dans le fil ordinaire : la
    // couleur du thème dit « l'ajout du jour » sur une ligne, elle serait
    // illisible sur cinquante.
    for (const bloc of vidouy) {
      expect(bloc.when).toBe("erev-kippour");
      expect(bloc.plain).toBe(true);
    }
    expect(blocks.filter((b) => b.when === "erev-kippour")).toHaveLength(5);
    // La raison du jour accompagne le titre.
    expect(vidouy[0].halakhot).toHaveLength(1);
    expect(vidouy[0].halakhot![0].fr).toContain("avant le repas");
  });

  it("dit les aveux dans les deux ordres, puis les fautes", () => {
    const [ana, tashrak, hataim, elohai] = vidouy;
    // Le vidouy entier : « Ana » et Achamnou, Ma nomar, Yehi ratson, puis les
    // vingt-quatre aveux de l'alphabet, serrés les uns sous les autres.
    expect(sansSignes(ana.lines[0])).toContain("אנא יהוה אלהינו");
    expect(sansSignes(ana.lines[0])).toContain("אשמנו. בגדנו");
    expect(sansSignes(ana.lines[1])).toContain("מהנאמר לפניך יושב מרום");
    expect(sansSignes(ana.lines[2])).toContain("שתמחל לנו");
    expect(sansSignes(ana.lines[3])).toBe("על חטא שחטאנו לפניך באנס:");
    expect(ana.lines).toHaveLength(27);
    expect(ana.paragraphs![3].rubric!.fr).toContain("ordre de l'alphabet");
    for (const p of ana.paragraphs!.slice(4)) expect(p.tight).toBe(true);
    // Les aveux à rebours, du tav à l'alef, et la note de Tunis sur eux.
    expect(sansSignes(tashrak.lines[0])).toBe("על חטא שחטאנו לפניך בתמהון לבב:");
    expect(tashrak.lines).toHaveLength(26);
    expect(tashrak.halakhot![0].fr).toContain("Tunis");
    // Elle passe entière au second plan : la note dit que Tunis ne la disait
    // pas, le gris montre de quel passage elle parle. Le bloc est `plain`, le
    // lecteur peut donc l'atténuer (voir paragraphTone dans LiturgyText).
    expect(tashrak.paragraphs!.every((p) => p.muted)).toBe(true);
    expect(ana.paragraphs!.some((p) => p.muted)).toBe(false);
    // Les fautes selon ce qu'elles coûtaient au Temple, jusqu'aux quatre
    // morts du tribunal et à « Ki Ata sol'han ».
    expect(sansSignes(hataim.lines[0])).toContain("על בטול מצות עשה");
    expect(hataim.lines).toHaveLength(16);
    expect(sansSignes(hataim.lines.at(-1)!)).toContain("ארבע מיתות בית דין");
    expect(sansSignes(hataim.lines.at(-1)!)).toContain("כי אתה סולחן לישראל");
    // Puis les deux prières de chacun, avant Élohaï netsor.
    expect(sansSignes(elohai.lines[0])).toContain("עד שלא נוצרתי");
    expect(sansSignes(elohai.lines[1])).toContain("שלא אחטא עוד");
  });

  it("dit à 'Hol haMoed le psaume de la fête à la place du Lamnatséa'h", () => {
    // À sa place, après les psaumes de la veille de Kippour, sous une clé que seul le calendrier récent pose, et qui
    // retire du même coup `lamnatseah-minha` (voir dailyCycles) : chaque
    // version dit un seul psaume. Le même que Cha'harit après Moussaf.
    const lamnatseah = blocks.findIndex((b) => b.when === "lamnatseah-minha");
    const fete = blocks.filter((b) => b.when === "chir-moed-minha");
    expect(fete).toHaveLength(2);
    expect(blocks[lamnatseah + 1].when).toBe("erev-kippour");
    expect(blocks.indexOf(fete[0])).toBe(lamnatseah + 2);
    expect(blocks.indexOf(fete[1])).toBe(lamnatseah + 3);
    expect(fete.map((b) => b.paragraphs![0].when)).toEqual(["sukkot", "pesach"]);
    expect(sansSignes(fete[0].lines[0])).toContain("כאיל תערג");
    expect(sansSignes(fete[1].lines[0])).toContain("הדו ליהוה כיטוב");
    for (const b of fete)
      expect(b.paragraphs![0].rubric!.fr).toContain("à la place du Lamnatséa'h");
    // Pas `plain` : c'est ce qui change ce jour-là, à la couleur du thème.
    expect(fete.some((b) => b.plain)).toBe(false);
  });

  it("remplace le Lamnatséa'h par les psaumes 85 et 130, sauf un vendredi", () => {
    // Après le Kaddich Titkabal. Le psaume 67 garde sa clé et c'est `unless`
    // qui le retire : une version ancienne, qui l'ignore, affiche les deux
    // plutôt que de perdre l'un des textes (voir docs/compatibilite-textes.md).
    const lamnatseah = blocks.find((b) => b.when === "lamnatseah-minha")!;
    expect(lamnatseah.unless).toBe("erev-kippour");
    const psaumes = blocks.find((b) => b.when === "erev-kippour" && b.unless === "jour-5")!;
    expect(blocks.indexOf(psaumes)).toBe(blocks.indexOf(lamnatseah) + 1);
    expect(psaumes.lines).toHaveLength(2);
    expect(sansSignes(psaumes.lines[0])).toContain("רצית יהוה ארצך");
    expect(sansSignes(psaumes.lines[1])).toContain("ממעמקים קראתיך");
    expect(psaumes.paragraphs![0].rubric!.fr).toContain("veille de Kippour");
    // Le vendredi, c'est le psaume 93 de la veille de Chabbat qui tient déjà
    // la place : la veille de Kippour tombe un vendredi quand Kippour tombe
    // un Chabbat.
    expect(sansSignes(blocks.find((b) => b.when === "jour-5")!.lines[0])).toContain("יהוה מלך");
  });
});

describe("Cha'harit : le Hallel et les lectures des jours à lecture propre", () => {
  const entry = sidourEntries.find((e) => resolveFilePath(e).includes("chaharit"))!;
  const blocks = parseContent(entry, loadRaw(entry)).sections[0].blocks ?? [];

  it("porte les deux formes du Hallel, exclusives", () => {
    // Sur le fichier brut : la condition vit sur la ligne, et le lecteur la
    // consomme avant d'en faire un paragraphe.
    const brut = (
      loadRaw(entry) as { blocks: { label?: string; when?: string; lines: unknown[] }[] }
    ).blocks;
    const hallel = brut.find((b) => b.label === "Hallel")!;
    expect(hallel.when).toBe("hallel");
    const lignes = hallel.lines as { when?: string; he?: string }[];
    const entier = lignes.filter((l) => l?.when === "hallel-complet");
    const abrege = lignes.filter((l) => l?.when === "hallel-abrege");
    // Le Hallel entier s'ouvre sur sa bénédiction, que le 'hazan demande la
    // permission de dire (« Birchout », l'assemblée répond « Chamayim ») ;
    // l'abrégé ne se bénit pas. Puis « Lo lanou » et « Ahavti » ne sont là
    // qu'au Hallel entier, avec leur suite ; les deux consignes de saut ne
    // sont là qu'à l'abrégé. La dernière ligne du Hallel entier est
    // « Yehalelou'ha », qui le ferme (voir le describe de 'Hol haMoed plus
    // bas).
    expect(entier).toHaveLength(8);
    expect(abrege).toHaveLength(2);
    expect(sansSignes(String(entier[0].he))).toContain("ברשות מורי ורבותי");
    expect(sansSignes(String(entier[1].he))).toContain("שמים");
    expect(sansSignes(String(entier[2].he))).toContain("לגמור את ההלל");
    expect(lignes.indexOf(entier[2])).toBe(2);
    expect(sansSignes(String(entier[3].he))).toContain("לא לנו");
    expect(sansSignes(String(entier[5].he))).toContain("אהבתי");
  });

  it("bénit le Hallel abrégé hors d'Israël, par le 'hazan seul, au début et à la fin", () => {
    // L'usage de la diaspora : la bénédiction du Hallel entier, et
    // « Yehalelou'ha » pour le fermer, sous une didascalie qui dit que
    // c'est un usage de hors d'Israël, que le 'hazan seul les dit (l'assemblée
    // répond amen) et que qui prie seul ne les dit pas. Une clé à elle, que
    // le calendrier ne pose ni en Terre d'Israël ni les jours de Hallel
    // entier.
    const brut = (
      loadRaw(entry) as { blocks: { label?: string; when?: string; lines: unknown[] }[] }
    ).blocks;
    const lignes = brut.find((b) => b.label === "Hallel")!.lines as {
      when?: string;
      he?: string;
      rubric?: { fr: string };
    }[];
    const diaspora = lignes.filter((l) => l?.when === "hallel-brakha-houts-laarets");
    expect(diaspora).toHaveLength(2);
    // Sa place à la fin du Hallel : voir « ferme le Hallel entier par
    // Yehalelou'ha », plus bas.
    expect(sansSignes(String(diaspora[0].he))).toContain("לגמור את ההלל");
    expect(sansSignes(String(diaspora[1].he))).toContain("יהללוך");
    for (const ligne of diaspora) {
      expect(ligne.rubric!.fr).toMatch(/^Hors d'Israël, on a pris l'habitude/);
      expect(ligne.rubric!.fr).toContain("Le 'hazan seul");
      expect(ligne.rubric!.fr).toContain("répond amen");
      expect(ligne.rubric!.fr).toContain("Qui prie seul ne la dit pas");
    }
  });

  it("lit un passage par jour à 'Hanouka, dans l'ordre des nessiim", () => {
    // Un bloc par jour ; à partir du deuxième, deux options du même choix
    // (voir « laisse choisir ce que lit Israël », plus bas) : on garde la
    // première de chaque jour.
    const jours = blocks.filter(
      (b) => /^hanouka-\d/.test(b.when ?? "") && (b.choice?.id ?? "relit") === "relit",
    );
    expect(jours.map((b) => b.when)).toEqual(
      Array.from({ length: 8 }, (_, i) => `hanouka-${i + 1}`),
    );
    // Le deuxième jour lit le nassi de Yissakhar, le huitième celui de Menaché.
    expect(sansSignes(jours[1].lines.join(" "))).toContain("נתנאל בןצוער");
    expect(sansSignes(jours[7].lines.join(" "))).toContain("גמליאל בןפדהצור");
  });

  it("lit la Torah de Roch Hodech en quatre montées, chacune sous sa didascalie", () => {
    const occ = activeOccasions(new HDate(1, months.CHESHVAN, 5787), false);
    const lecture = blocks.find(
      (b) => b.label === "Lecture de la Torah" && b.when === "rosh-chodesh",
    )!;
    // After "Yehi" and "Brikh chmeh", the reading, in the order of the
    // lines. Filtered first: on Rosh Hodesh Tevet, the verses of Hanukkah
    // come between the two.
    const montees = lecture
      .paragraphs!.map((p, i) => ({ p, texte: sansSignes(lecture.lines[i]) }))
      .filter(({ p }) => saidOn(p.when, occ, p.unless))
      .slice(2);
    expect(montees.map(({ p }) => p.rubric?.fr ?? "")).toEqual([
      "Cohen\u00a0:",
      "",
      "Lévi, qui reprend au verset 3\u00a0:",
      "",
      "Israël\u00a0:",
      "Quatrième montée\u00a0:",
    ]);
    // Ce qui se lit est dit en tête du bloc, comme les autres jours.
    expect(lecture.halakhot!.filter((h) => saidOn(h.when, occ, h.unless)).map((h) => h.fr)).toEqual(
      ["On lit quatre montées dans la paracha des moussafim (Bamidbar 28)."],
    );
    const debuts = montees.map(({ texte }) => texte.slice(0, 12));
    expect(debuts[0]).toContain("וידבר");
    // Le Cohen finit au verset 3, que le Lévi reprend.
    expect(debuts[1]).toContain("ואמרת להם");
    expect(debuts[2]).toContain("ואמרת להם");
    expect(debuts[3]).toContain("אתהכבש");
    expect(debuts[4]).toContain("עלת תמיד");
    expect(debuts[5]).toContain("ובראשי");
    // Les mots en retrait qui bornent les montées dans la source ne
    // traînent pas dans le fil.
    for (const { texte } of montees) expect(texte).not.toMatch(/לוי חוזר|רביעי/);
  });

  it("lit la Torah à Pourim et les jours de jeûne", () => {
    const pourim = blocks.find((b) => b.when === "pourim")!;
    expect(pourim.label).toBe("Lecture de la Torah");
    expect(sansSignes(pourim.lines.join(" "))).toContain("עמלק");
    // Les jeûnes lisent « Vaye'hal Moché » en trois montées, chacune sous
    // sa didascalie, dans un seul bloc sans titre : le menu ne retient que
    // la sortie du séfer qui précède, la même que le lundi et le jeudi.
    // Deux blocs de sortie du séfer, un par clé : le lundi et le jeudi
    // ordinaires, les jours de jeûne (voir condition dans build-sidour).
    const sorties = blocks.filter((b) => b.label === "Lecture de la Torah");
    expect(sorties.filter((b) => b.when === "torah-semaine")).toHaveLength(1);
    const sortie = blocks.findIndex(
      (b) => b.label === "Lecture de la Torah" && b.when === "taanit",
    );
    expect(sortie).toBeGreaterThan(0);
    expect(sansSignes(blocks[sortie].lines[0])).toContain("אל ארך אפים");
    const vayehal = blocks[sortie + 2]; // après le marqueur de la Torah de la semaine
    expect(vayehal.when).toBe("selihot-tsom");
    expect(vayehal.label).toBe("");
    expect(vayehal.paragraphs!.map((p) => p.rubric?.fr)).toEqual([
      "Cohen\u00a0:",
      "Lévi\u00a0:",
      "Israël\u00a0:",
    ]);
    const debuts = vayehal.lines.map((l) => sansSignes(l).slice(0, 12));
    expect(debuts[0]).toContain("ויחל משה");
    expect(debuts[1]).toContain("ויאמר יהוה");
    expect(debuts[2]).toContain("ויפסל");
    // Les mots en retrait qui bornent les montées dans la source ne
    // traînent pas dans le fil.
    expect(sansSignes(vayehal.lines[0])).not.toContain(" לוי ");
    // Tich'a beAv lit « Ki tolid banim » à leur place, en trois montées
    // elles aussi : Devarim 4, 25 à 29, 30 à 35, 36 à 40.
    const neufAv = blocks.find(
      (b) => b.when === "tisha-beav" && sansSignes(b.lines[0] ?? "").startsWith("כיתוליד"),
    )!;
    expect(neufAv.label).toBe("");
    expect(neufAv.paragraphs!.map((p) => p.rubric?.fr)).toEqual([
      "Cohen\u00a0:",
      "Lévi\u00a0:",
      "Israël\u00a0:",
    ]);
    expect(sansSignes(neufAv.lines[1]).slice(0, 12)).toContain("בצר לך");
    expect(sansSignes(neufAv.lines[2]).slice(0, 12)).toContain("מןהשמים");
  });

  // The owner's report of December 2026: on Hanukkah, from the second day,
  // the day's nasi came as one paragraph with no aliyah marked. Shulchan
  // Aruch, Orach Chayim 684, 1 (and the source siddur's instruction, segment
  // 7 of its Hanukkah Shacharit): the Cohen up to "par e'had", the Levi to
  // the end of the nasi.
  const optionsHanouka = blocks.filter((b) => /^hanouka-[2-8]$/.test(b.when ?? ""));

  it("marque les trois montées de chaque jour de 'Hanouka", () => {
    expect(optionsHanouka).toHaveLength(14);
    for (const option of optionsHanouka) {
      expect(option.label).toBe("");
      expect(option.labelText).toBeUndefined();
      const rubrics = option.paragraphs!.map((p) => p.rubric?.fr ?? "");
      expect(rubrics[0]).toBe("Cohen\u00a0:");
      expect(rubrics[1]).toBe("Lévi\u00a0:");
      expect(rubrics[2]).toMatch(/^Israël, qui /);
      expect(rubrics).toHaveLength(3);
      const [cohen, levi] = option.lines.map(sansSignes);
      expect(cohen).toMatch(/^ביום ה/);
      expect(cohen).toMatch(/מלאה קטרת\S*$/);
      expect(levi).toMatch(/^פר אחד/);
      expect(levi).toMatch(/זה קרבן \S+ בן\S+$/);
    }
  });

  // The owner's choice of December 20, 2026: the Shulchan Aruch has Yisrael
  // read the day's nasi again; the Rema there brings the custom of reading
  // him the next day's. Both are offered, one choice for all the days.
  it("laisse choisir ce que lit Israël à 'Hanouka : relire le jour, ou lire le lendemain", () => {
    for (let jour = 2; jour <= 8; jour++) {
      const [relit, suivant] = optionsHanouka.filter((b) => b.when === `hanouka-${jour}`);
      // Deux onglets nommés d'après leur auteur, le Choul'han Aroukh d'abord
      // (l'option prise par défaut, l'usage de France).
      expect(relit.choice).toMatchObject({ key: "torah-hanouka", id: "relit", tabs: true });
      expect(suivant.choice).toMatchObject({ key: "torah-hanouka", id: "suivant", tabs: true });
      expect(relit.choice!.label.fr).toBe("Choul'han Aroukh");
      expect(suivant.choice!.label.fr).toBe("Rema");
      expect(relit.choice!.preferred).toBeUndefined();
      expect(suivant.choice!.preferred).toBeUndefined();
      expect(relit.halakhot![0].fr).toContain("Ora'h 'Hayim 684, 1");
      // Les deux options ne diffèrent que par Israël.
      expect(suivant.lines.slice(0, 2)).toEqual(relit.lines.slice(0, 2));
      const cohen = sansSignes(relit.lines[0]);
      const israelRelit = sansSignes(relit.lines[2]);
      const israelSuivant = sansSignes(suivant.lines[2]);
      // « relit » : Israël reprend au premier verset du jour.
      expect(israelRelit.startsWith(cohen.slice(0, 20))).toBe(true);
      // « suivant » : il lit le nassi du lendemain, et au 8e jour il continue
      // au neuvième ; jamais le début du jour.
      expect(israelSuivant.startsWith(cohen.slice(0, 20))).toBe(false);
      expect(israelSuivant).toMatch(/^ביום ה/);
    }
    // Le 2e jour, Israël lit (« suivant ») le nassi de Zevouloun, celui du 3e.
    const suivant2 = optionsHanouka.find(
      (b) => b.when === "hanouka-2" && b.choice?.id === "suivant",
    )!;
    expect(sansSignes(suivant2.lines[2])).toMatch(/^ביום השלישי.*אליאב בןחלן\S*$/);
    // Le 7e jour, il lit le nassi de Menaché, sans aller plus loin.
    const suivant7 = optionsHanouka.find(
      (b) => b.when === "hanouka-7" && b.choice?.id === "suivant",
    )!;
    expect(sansSignes(suivant7.lines[2])).toMatch(/^ביום השמיני.*גמליאל בןפדהצור\S*$/);
    // Le 8e jour, les deux options vont jusqu'à la ménora.
    const huitieme = optionsHanouka.filter((b) => b.when === "hanouka-8");
    for (const option of huitieme) {
      expect(sansSignes(option.lines[2])).toMatch(/כן עשה אתהמנרה\S*$/);
      expect(sansSignes(option.lines[1])).not.toContain("ביום התשיעי");
    }
    expect(sansSignes(huitieme[1].lines[2])).toMatch(/^ביום התשיעי/);
  });

  it("donne à chaque lecture de la Torah un seul titre, et ses montées en didascalies", () => {
    // Un bloc qui porte une montée (« Cohen : ») n'a pas de titre à lui,
    // sauf s'il est lui-même le titre « Lecture de la Torah » (Pourim, Roch
    // Hodech) : le menu ne retient jamais une montée.
    const montees = blocks.filter((b) =>
      (b.paragraphs ?? []).some((p) => /Cohen\u00a0:$/.test(p.rubric?.fr ?? "")),
    );
    expect(montees.length).toBeGreaterThan(10);
    for (const bloc of montees) expect(["", "Lecture de la Torah"]).toContain(bloc.label);
    // Et toutes de la même façon : la montée s'ouvre sur « Cohen : » seul,
    // et ce qui se lit ce jour-là est dit en tête de la lecture, en halakha
    // du bloc « Lecture de la Torah » (December 2026, the owner's coherence
    // pass: Roch Hodech and Tich'a beAv said it in the Cohen's rubric).
    for (const bloc of montees) {
      for (const p of bloc.paragraphs ?? []) {
        if (/Cohen\u00a0:$/.test(p.rubric?.fr ?? "")) expect(p.rubric!.fr).toBe("Cohen\u00a0:");
      }
    }
    const lectures = blocks.filter((b) => b.label === "Lecture de la Torah");
    expect(lectures.length).toBeGreaterThanOrEqual(6);
    for (const lecture of lectures) expect(lecture.halakhot?.length ?? 0).toBeGreaterThan(0);
  });

  it("remplace le tahanoun par les sli'hot du jeûne, chacun les siennes", () => {
    // Le tahanoun ordinaire ne se dit pas ces jours-là : la clé reste celle
    // de tous les jours, l'exception des jeûnes la retire (voir condition
    // dans build-sidour : les versions publiées ne lisent que `when`).
    const ordinaire = blocks.find((b) => b.label === "Ta'hanoun (supplications)")!;
    expect(ordinaire.when).toBe("tahanoun");
    expect(ordinaire.unless).toBe("selihot-tsom");
    // Chaque jeûne ouvre ses propres sli'hot, dans le fil (plain).
    const propres = [
      ["tsom-guedalia", "Sli'hot du jeûne de Guedalia", "אבלה נפשי"],
      ["tsom-tevet", "Sli'hot du 10 Tévet", "וארץ שפל רומי"],
      ["tsom-esther", "Sli'hot du jeûne d'Esther", "אגגי בהעמיקו"],
      ["tsom-tamouz", "Sli'hot du 17 Tamouz", "אזי בבגדי"],
    ] as const;
    for (const [when, label, texte] of propres) {
      const bloc = blocks.find((b) => b.when === when && b.label === label)!;
      expect(bloc.plain).toBe(true);
      expect(sansSignes(bloc.lines.join(" "))).toContain(texte);
    }
    // Le jeûne de Guedalia a son second piyout, et le psaume qui le ferme.
    const guedalia = blocks.find((b) => b.label === "Sli'hot du jeûne de Guedalia")!;
    expect(sansSignes(guedalia.lines.join(" "))).toContain("יקם דם עבדיך");
    expect(sansSignes(guedalia.lines.at(-1)!)).toContain("נספר תהלתך");
    // The order of the Ari zal, the owner's (December 20, 2026): what every
    // day says first, the vidouy and the nefilat apayim; then what is proper
    // to the fast, its sli'hot and its piyout; then what is common to the
    // four, down to « Chouv mé'harone » (the « Vaye'hal Moché » readings,
    // further on, carry the same key).
    const yehiChem = blocks.findIndex((b) => b.when === "sans-tahanoun");
    const communs = blocks.filter((b, i) => b.when === "selihot-tsom" && i < yehiChem);
    expect(communs.map((b) => b.label).filter(Boolean)).toEqual([
      "Vidouy",
      "Nefilat apayim",
      "Sli'hot communes aux quatre jeûnes",
    ]);
    expect(sansSignes(communs[0].lines[0])).toContain("אנא יהוה");
    expect(communs[0].paragraphs![0].rubric!.fr).toContain("comme chaque jour");
    const nefila = blocks.findIndex((b) => b.label === "Nefilat apayim");
    expect(sansSignes(blocks[nefila].lines[1])).toContain("לדוד אליך");
    // The sli'hot of the day come after the nefilat apayim, and before what
    // is common to the four.
    const communes = blocks.findIndex((b) => b.label === "Sli'hot communes aux quatre jeûnes");
    for (const [, label] of propres) {
      const at = blocks.findIndex((b) => b.label === label);
      expect(at).toBeGreaterThan(nefila);
      expect(at).toBeLessThan(communes);
    }
    // The piyout of each fast follows the sli'hot of the four, one per fast.
    const tamouz = blocks.findIndex((b) => b.label === "Sli'hot du 17 Tamouz");
    expect(blocks.slice(tamouz + 1, tamouz + 5).map((b) => b.when)).toEqual([
      "tsom-guedalia",
      "tsom-tevet",
      "tsom-esther",
      "tsom-tamouz",
    ]);
    expect(sansSignes(blocks[tamouz + 3].lines[0])).toContain("אויב גבר");
    // The vidouy and Vaya'avor are said once: in the common part, only the
    // vidouy of the sli'hot (« Achamnou mikol 'am »), and the end.
    const commun = blocks.slice(communes, yehiChem).map((b) => sansSignes(JSON.stringify(b.lines)));
    expect(commun.join(" ")).toContain("אשמנו מכל");
    expect(commun.join(" ")).not.toContain("אל ארך אפים אתה ובעל הרחמים");
    expect(sansSignes(communs.at(-1)!.lines[0])).toContain("שוב מחרון אפך");
    // Le tout entre le tahanoun ordinaire et « Yehi chem », que le Kaddich
    // suit quel que soit le jour.
    const ordinaireIndex = blocks.indexOf(ordinaire);
    for (const bloc of communs) expect(blocks.indexOf(bloc)).toBeGreaterThan(ordinaireIndex);
  });

  it("ne met ni talit ni téfilines le matin de Tich'a beAv", () => {
    const talit = blocks.findIndex((b) => b.label === "Le talit et les téfilines");
    // Les deux blocs, celui qui porte le titre et celui des téfilines qui le
    // suit sans titre.
    for (const bloc of [blocks[talit], blocks[talit + 1]]) {
      expect(bloc.when).toBe("sans-tisha-beav");
      // Dans le fil, non en encadré d'ajout : ils se disent presque tous les
      // jours, ce n'est pas une addition du calendrier.
      expect(bloc.plain).toBe(true);
    }
  });
});

describe("Cha'harit : Moussaf, et les Kaddich qui l'entourent", () => {
  // Les jours de Moussaf, la source passe d'Ouva letsion au psaume du jour
  // sans Kaddich, dit un demi-Kaddich avant Moussaf, puis après la
  // répétition « Yehi chem » et le Kaddich Titkabal ; le Kaddich yehé
  // chelama vient après Barkhi nafchi, ou après le psaume de la fête.
  const entry = sidourEntries.find((e) => resolveFilePath(e).includes("chaharit"))!;
  const blocks = parseContent(entry, loadRaw(entry)).sections[0].blocks ?? [];
  /** Les titres qui se lisent ce jour-là, d'Achré à Kavé. */
  function titres(hd: HDate): string[] {
    const occ = activeOccasions(hd, false);
    const lus = blocks.filter((b) => saidOn(b.when, occ, b.unless));
    const debut = lus.findIndex((b) => b.label === "Achré");
    const fin = lus.findIndex((b) => b.label === "Kavé · Ein kélohénou");
    return lus.slice(debut + 1, fin).flatMap((b) => (b.label ? [b.label] : []));
  }
  const MOUSSAF = [
    "Beit Ya'akov",
    "Dans une maison endeuillée",
    "Demi-Kaddich (le 'hazan)",
    "Moussaf",
    "Kedoucha de Moussaf (Keter)",
    "Modim dérabanan",
    "Birkat kohanim",
    "Kaddich Titkabal (le 'hazan)",
    "Kaddich yehé chelama",
  ];

  it("garde l'ordre de semaine les autres jours", () => {
    // Le dimanche 14 Hechvan 5787.
    expect(titres(new HDate(14, months.CHESHVAN, 5787))).toEqual([
      "Kaddich Titkabal (le 'hazan)",
      "Tefila leDavid",
      "Beit Ya'akov",
      "Dans une maison endeuillée",
      "Kaddich yehé chelama",
    ]);
  });

  it("à Roch 'Hodech : la répétition entière, puis le Kaddich qui ferme Moussaf", () => {
    const hd = new HDate(1, months.CHESHVAN, 5787);
    expect(titres(hd)).toEqual(MOUSSAF);
    // Barkhi nafchi, avant le Kaddich yehé chelama.
    const occ = activeOccasions(hd, false);
    const lus = blocks.filter((b) => saidOn(b.when, occ, b.unless));
    const barkhi = lus.findIndex((b) => sansSignes(b.lines[0] ?? "").startsWith("ברכי נפשי"));
    expect(lus[barkhi + 1].label).toBe("Kaddich yehé chelama");
  });

  it("à Roch 'Hodech Tévet, 'Al hanissim entre dans le Modim de Moussaf", () => {
    const occ = activeOccasions(new HDate(1, months.TEVET, 5787), false);
    expect(occ.has("rosh-chodesh-hanouka")).toBe(true);
    const lus = blocks.filter((b) => saidOn(b.when, occ, b.unless));
    const moussaf = lus.findIndex((b) => b.label === "Moussaf");
    const nissim = lus.findIndex((b, i) => i > moussaf && b.when === "rosh-chodesh-hanouka");
    expect(nissim).toBeGreaterThan(moussaf);
    expect(lus[nissim - 1].label).toBe("Modim dérabanan");
    expect(sansSignes(lus[nissim].lines.join(" "))).toContain("בימי מתתיה");
    // Les autres Roch 'Hodech, non.
    const cheshvan = activeOccasions(new HDate(1, months.CHESHVAN, 5787), false);
    expect(
      blocks.filter((b) => b.when === "rosh-chodesh-hanouka" && saidOn(b.when, cheshvan)),
    ).toEqual([]);
  });

  it("à 'Hol haMoed : le même ordre, le psaume de la fête avant le Kaddich yehé chelama", () => {
    expect(titres(new HDate(17, months.TISHREI, 5787))).toEqual(MOUSSAF);
  });
});

describe("Cha'harit : 'Hol haMoed et le loulav de Souccot", () => {
  const entry = sidourEntries.find((e) => resolveFilePath(e).includes("chaharit"))!;
  const brut = (
    loadRaw(entry) as {
      blocks: { label?: string; when?: string; lines: unknown[] }[];
    }
  ).blocks;
  const blocks = parseContent(entry, loadRaw(entry)).sections[0].blocks ?? [];
  const indexOf = (label: string, when: string) =>
    brut.findIndex((b) => b.label === label && b.when === when);

  it("prend le loulav juste avant le Hallel", () => {
    const loulav = indexOf("Les brahot du loulav", "loulav");
    const hallel = brut.findIndex((b) => b.label === "Hallel");
    expect(loulav).toBeGreaterThan(0);
    expect(hallel).toBe(loulav + 1);
    const bloc = blocks.find((b) => b.labelText?.fr === "Les brahot du loulav")!;
    const texte = sansSignes(bloc.lines.join(" "));
    expect(texte).toContain("על נטילת לולב");
    expect(texte).toContain("שהחיינו");
    // Les six côtés, dans l'ordre de l'usage, en didascalie du dernier
    // paragraphe : le na'anou'a se fait, il ne se dit pas.
    expect(texte).toContain("דרום, צפון, מזרח, מעלה, מטה, מערב");
  });

  it("dit, avant les brahot, ce que le sidour fait dire avant de prendre le loulav", () => {
    const avant = indexOf("Avant de prendre le loulav", "loulav");
    const brahot = indexOf("Les brahot du loulav", "loulav");
    expect(avant).toBeGreaterThan(0);
    expect(brahot).toBe(avant + 1);
    const bloc = blocks.find((b) => b.labelText?.fr === "Avant de prendre le loulav")!;
    const texte = sansSignes(bloc.lines.join(" "));
    expect(texte).toContain("לשם יחוד קדשא בריך הוא");
    expect(texte).toContain("והריני מוכן לנענע");
    expect(texte).toContain("רבון עלמא");
    // Le verset « Vihi no'am » se dit deux fois.
    const noam = (bloc.paragraphs ?? []).find((p) => p.rubric?.he.includes("ויכפול"))!;
    expect(noam.repeat).toBe(2);
  });

  it("ouvre le cadran des six côtés au titre des brahot du loulav", () => {
    const bloc = blocks.find((b) => b.labelText?.fr === "Les brahot du loulav")!;
    expect(bloc.naanouim).toBe(true);
    // La didascalie les nomme dans la langue du lecteur : la ligne qui suit
    // ne les porte qu'en hébreu.
    const cotes = (bloc.paragraphs ?? []).at(-1)!.rubric!;
    expect(cotes.fr).toContain("sud, nord, est, haut, bas, ouest");
    expect(cotes.en).toContain("south, north, east, up, down, west");
  });

  it("pose le cadran des six côtés à chaque na'anou'a du Hallel", () => {
    // Les deux « Hodou » et « Ana Hachem hochia na » : la didascalie qui dit
    // où agiter porte le cadran, les jours où l'on prend le loulav.
    const hallel = blocks.find((b) => b.labelText?.fr === "Hallel")!;
    const consignes = (hallel.paragraphs ?? [])
      .flatMap((p) => p.runs)
      .filter((run) => run.kind === "rubric" && run.naanouim);
    expect(consignes).toHaveLength(3);
    for (const run of consignes) expect(run.when).toBe("loulav");
  });

  it("ne met pas les téfilines à 'Hol haMoed, et le dit au talit", () => {
    // Le bloc des téfilines se retire (`unless`), celui du talit reste, avec
    // la consigne du jour.
    const tefilines = blocks.find((b) => b.halakhot?.[0].fr.startsWith("On pose d'abord"))!;
    expect(tefilines.when).toBe("sans-tisha-beav");
    expect(tefilines.unless).toBe("hol-hamoed");
    const talit = blocks.find((b) => b.labelText?.fr === "Le talit et les téfilines")!;
    expect(talit.unless).toBeUndefined();
    expect(talit.halakhot?.find((h) => h.when === "hol-hamoed")?.fr).toContain("téfilines");
  });

  it("dit les Hochanot entre le Hallel et le Kaddich Titkabal", () => {
    const hallel = brut.findIndex((b) => b.label === "Hallel");
    const hochanot = brut.findIndex(
      (b) =>
        b.when === "loulav" &&
        (b as { labelText?: { fr: string } }).labelText?.fr === "Les Hochanot",
    );
    // Entre les deux, seuls des blocs d'autres jours (le Titkabal de Roch
    // Hodech) : ce jour-là, le lecteur passe du Hallel aux Hochanot.
    expect(hochanot).toBeGreaterThan(hallel);
    for (const bloc of brut.slice(hallel + 1, hochanot)) {
      expect(["rosh-chodesh", "hanouka"]).toContain(bloc.when);
    }
    // Le Kaddich Titkabal de 'Hol haMoed suit.
    const titkabal = brut.findIndex((b, i) => i > hochanot && b.when === "hol-hamoed");
    expect(titkabal).toBe(hochanot + 1);
    // Le bloc dit où lire la suite, le livre Moadim, et y renvoie.
    const bloc = blocks.find((b) => b.labelText?.fr === "Les Hochanot")!;
    expect(bloc.halakhot?.[0].fr).toContain("livre Moadim");
    expect(sansSignes(bloc.lines[0])).toContain("ארחץ בנקיון כפי");
    expect(bloc.link).toMatchObject({ corpus: "moadim", slug: "hochanot" });
    // La fin des Hochanot ramène au Kaddich Titkabal qui les suit : il porte
    // le repère que leur renvoi nomme.
    const retour = blocks[blocks.indexOf(bloc) + 1];
    expect(retour.when).toBe("hol-hamoed");
    expect(retour.anchor).toBe("apres-hochanot");
  });

  it("lit les korbanot du jour, selon Erets Israël ou la diaspora", () => {
    const JOURS = ["", "", "השני", "השלישי", "הרביעי", "החמישי", "הששי", "השביעי"];
    for (let jour = 2; jour <= 7; jour++) {
      const bloc = blocks.find((b) => b.when === `souccot-${jour}`)!;
      const lignes = bloc.paragraphs ?? [];
      // En Terre d'Israël, le passage du jour, lu par les quatre appelés.
      const israel = lignes.filter((p) => p.when === "eretz-israel");
      expect(israel).toHaveLength(1);
      expect(sansSignes(bloc.lines[lignes.indexOf(israel[0])])).toMatch(
        new RegExp(`^וביום ${JOURS[jour]} `),
      );
      // En diaspora, la veille et le jour ; le deuxième jour y est Yom Tov.
      const diaspora = lignes.filter((p) => p.when === "houts-laarets");
      expect(diaspora).toHaveLength(jour === 2 ? 0 : 3);
      if (jour > 2) {
        const texte = (p: (typeof diaspora)[number]) => sansSignes(bloc.lines[lignes.indexOf(p)]);
        expect(texte(diaspora[0])).toMatch(new RegExp(`^וביום ${JOURS[jour - 1]} `));
        expect(texte(diaspora[1])).toMatch(new RegExp(`^וביום ${JOURS[jour]} `));
        expect(texte(diaspora[2])).toMatch(new RegExp(`^וביום ${JOURS[jour - 1]} `));
        expect(texte(diaspora[2])).toContain(`וביום ${JOURS[jour]} `);
      }
    }
  });

  it("marque les na'anou'im du Hallel aux trois endroits du sidour", () => {
    const hallel = blocks.find((b) => b.label === "Hallel")!;
    // Les didascalies sont glissées dans le fil du texte, et ne paraissent
    // que les jours où l'on porte le loulav.
    const didascalies = (hallel.paragraphs ?? []).flatMap((p) =>
      p.runs.filter((run) => run.kind === "rubric"),
    );
    expect(didascalies).toHaveLength(3);
    for (const run of didascalies) expect(run.when).toBe("loulav");
    // Le premier « Hodou », « Ana Hachem hochia na », et le « Hodou » de la
    // fin, une seule fois bien que le verset se redise.
    const paragraphes = (hallel.paragraphs ?? []).filter((p) =>
      p.runs.some((run) => run.kind === "rubric"),
    );
    for (const paragraphe of paragraphes) {
      const hebreu = paragraphe.runs.filter((run) => run.kind === "he");
      // Tout paragraphe garde de l'hébreu sans condition : une version qui
      // ignore « loulav » perd la consigne, jamais le verset.
      expect(hebreu.some((run) => !run.when && !run.unless)).toBe(true);
    }
    // sansSignes retire aussi le maqaf : « כי־טוב » s'y lit « כיטוב ».
    const hebreuDe = (index: number) =>
      sansSignes(paragraphes[index].runs.map((r) => (r.kind === "he" ? r.text : "")).join(""));
    expect(hebreuDe(0)).toContain("הודו ליהוה כיטוב");
    // Celle de « Ana » ferme le paragraphe d'avant. Le sien porte le verset
    // deux fois, et c'est tout : chacun le dit deux fois, pas quatre.
    const ana = (hallel.paragraphs ?? [])[(hallel.paragraphs ?? []).indexOf(paragraphes[1]) + 1];
    expect(ana.repeat).toBeUndefined();
    const texteAna = sansSignes(ana.runs.map((r) => (r.kind === "he" ? r.text : "")).join(""));
    expect(texteAna.match(/אנא יהוה הושיעה נא/g)).toHaveLength(2);
    expect(hebreuDe(1)).toContain("זההיום עשה יהוה");
    const fin = paragraphes[2].runs;
    const rang = fin.findIndex((run) => run.kind === "rubric");
    expect(rang).toBeGreaterThan(0);
    const suivant = fin[rang + 1];
    expect(sansSignes(suivant.kind === "he" ? suivant.text : "")).toMatch(/^הודו ליהוה כיטוב/);
  });

  it("ferme le Hallel entier par Yehalelou'ha, l'abrégé seulement hors d'Israël", () => {
    const hallel = brut.find((b) => b.label === "Hallel")!;
    const lignes = hallel.lines as { when?: string; he?: string }[];
    const fins = lignes.slice(-2);
    expect(fins.map((l) => l.when)).toEqual(["hallel-complet", "hallel-brakha-houts-laarets"]);
    for (const fin of fins) expect(sansSignes(String(fin.he))).toContain("יהללוך");
  });

  it("enchaîne Kaddich, lecture de la Torah et Moussaf à 'Hol haMoed", () => {
    // Le même enchaînement qu'à Roch Hodech, et dans le même ordre : le
    // Titkabal entier (la source ne fait exception que pour 'Hanouka), la
    // sortie du séfer, le demi-Kaddich du dernier appelé.
    // Les blocs des autres jours s'intercalent dans le fichier (la lecture
    // de 'Hanouka, celle de Roch Hodech) : c'est leur ordre relatif qui
    // compte, un seul jeu s'affichant le jour venu.
    const rangs = [
      "Kaddich Titkabal (le 'hazan)",
      "Lecture de la Torah",
      "Demi-Kaddich (le dernier appelé)",
      "Moussaf",
      "Kedoucha de Moussaf (Keter)",
      "Modim dérabanan",
    ].map((label) => indexOf(label, "hol-hamoed"));
    expect(rangs.some((rang) => rang < 0)).toBe(false);
    expect(rangs).toEqual([...rangs].sort((a, b) => a - b));
  });

  it("nomme la fête dans le Moussaf, et n'y garde rien du Chabbat", () => {
    const moussaf = blocks.filter((b) => b.when === "hol-hamoed" && b.lines.length > 3);
    const runs = moussaf.flatMap((b) => b.paragraphs ?? []).flatMap((p) => p.runs);
    const nomme = (cle: string) =>
      runs.flatMap((r) => (r.kind === "he" && r.when === cle ? [sansSignes(r.text)] : []));
    expect(nomme("sukkot").join(" ")).toContain("חג הסכות");
    expect(nomme("pesach").join(" ")).toContain("חג המצות");
    // La source écrit les ajouts du Chabbat et de Yom Tov en petit corps ;
    // la recette prend le segment sans eux, il ne doit donc rien en rester.
    const tout = sansSignes(moussaf.flatMap((b) => b.lines).join(" "));
    expect(tout).not.toContain("שבתות למנוחה");
    expect(tout).not.toContain("רצה נא במנוחתנו");
    // Le Keter de 'Hol haMoed, non celui de Yom Tov : « ועמך ישראל ».
    const keter = blocks.find(
      (b) => b.when === "hol-hamoed" && b.label === "Kedoucha de Moussaf (Keter)",
    )!;
    expect(sansSignes(keter.lines.join(" "))).toContain("ועמך ישראל קבוצי מטה");
  });

  it("dit Birkat kohanim dans la répétition du Moussaf, avant Sim chalom", () => {
    // Entre « Vé'al koulam » et Sim chalom, comme dans la 'Amida de semaine :
    // les cohanim, ou à défaut « Élohénou… barkhénou » dit par le 'hazan.
    const debut = indexOf("Moussaf", "hol-hamoed");
    const kohanim = brut.findIndex(
      (b, i) => i > debut && b.label === "Birkat kohanim" && b.when === "hol-hamoed",
    );
    expect(kohanim).toBeGreaterThan(debut);
    const texte = (i: number) => sansSignes(JSON.stringify(brut[i].lines));
    expect(texte(kohanim - 1)).toContain("ועל כלם");
    expect(texte(kohanim + 1)).toContain("שים שלום");
    expect(texte(kohanim)).toContain("ברכנו בברכה המשלשת");
  });

  it("ferme l'office par le psaume de la fête, dans l'ordre que donne la source", () => {
    // Après la répétition : Yehi chem, le Titkabal, le psaume de la fête, le
    // Kaddich yehé chelama ; puis Kavé, comme les autres jours.
    const debut = indexOf("Moussaf", "hol-hamoed");
    const kave = brut.findIndex((b, i) => i > debut && b.label === "Kavé · Ein kélohénou");
    const fin = brut.slice(debut, kave);
    // Les deux Kaddichs se ressemblent (le Titkabal finit aussi sur « yehé
    // chelama rabba ») : on les reconnaît à leur titre, le reste au texte.
    const rang = (motif: string) =>
      fin.findIndex((b) => b.label === motif || sansSignes(JSON.stringify(b)).includes(motif));
    const ordre = [
      "יהי שם יהוה מברך",
      "Kaddich Titkabal (le 'hazan)",
      "כאיל תערג",
      "Kaddich yehé chelama",
    ].map(rang);
    expect(ordre.every((r) => r >= 0)).toBe(true);
    expect(ordre).toEqual([...ordre].sort((a, b) => a - b));
    // Le psaume nomme sa fête : le 42 à Souccot, le 107 à Pessah.
    const psaume = (cle: string) =>
      blocks
        .filter((b) => b.when === "hol-hamoed")
        .flatMap((b) => b.paragraphs ?? [])
        .filter((p) => p.when === cle)
        .map((p) => sansSignes(p.runs.map((r) => ("text" in r ? r.text : "")).join(" ")));
    expect(psaume("sukkot").join(" ")).toContain("כאיל תערג");
    expect(psaume("pesach").join(" ")).toContain("גאולי יהוה");
  });
});

describe("Arvit : le compte du 'Omer", () => {
  const entry = sidourEntries.find((e) => resolveFilePath(e).includes("arvit"))!;
  const blocks = parseContent(entry, loadRaw(entry)).sections[0].blocks ?? [];

  it("donne les quarante-neuf soirs, chacun avec sa bénédiction", () => {
    const soirs = blocks.filter((b) => /^omer-\d/.test(b.when ?? ""));
    expect(soirs).toHaveLength(49);
    expect(soirs.map((b) => b.when)).toEqual(Array.from({ length: 49 }, (_, i) => `omer-${i + 1}`));
    for (const soir of soirs) {
      // La bénédiction finit sur « hayom », le compte l'achève : les deux
      // doivent être dans le même bloc, ou la phrase se coupe en deux.
      expect(sansSignes(soir.lines.join(" "))).toContain("על ספירת העמר");
      expect(sansSignes(soir.lines.join(" "))).toContain("לעמר");
    }
    expect(sansSignes(soirs[0].lines.join(" "))).toContain("יום אחד לעמר");
    expect(sansSignes(soirs[48].lines.join(" "))).toContain("תשעה וארבעים יום");
  });

  it("l'encadre de son ouverture et de sa clôture, et le met à la fin", () => {
    const saison = blocks.filter((b) => b.when === "omer");
    expect(saison).toHaveLength(2);
    expect(saison[0].label).toBe("Sefirat ha'omer");
    expect(sansSignes(saison[1].lines.join(" "))).toContain("אנא בכח");
    // Après 'Alénou : le compte se dit l'office fini.
    const alenou = blocks.findIndex((b) => b.label === "'Alénou léchabéa'h");
    const premierSoir = blocks.findIndex((b) => b.when === "omer-1");
    expect(premierSoir).toBeGreaterThan(alenou);
  });
});

describe("Cha'harit : ce qui s'ajoute au psaume du jour", () => {
  const entry = sidourEntries.find((e) => resolveFilePath(e).includes("chaharit"))!;
  const blocks = parseContent(entry, loadRaw(entry)).sections[0].blocks ?? [];

  it("suit le psaume du jour, sans le remplacer", () => {
    // Les six psaumes de la semaine d'abord, puis ceux des dates : on dit les
    // deux, l'un après l'autre.
    const dernierJour = blocks.map((b) => b.when).lastIndexOf("jour-5");
    const dates = blocks
      .map((b, i) => ({ when: b.when ?? "", i }))
      .filter(({ when }) => when.startsWith("chir-"));
    expect(dates.map(({ when }) => when)).toEqual([
      "chir-tsom-tichri",
      "chir-lendemain-kippour",
      "chir-hanouka",
      "chir-pourim",
      "chir-tsom-tamouz",
    ]);
    for (const { i } of dates) expect(i).toBeGreaterThan(dernierJour);
  });

  it("ne dit Hochiénou qu'une fois le vendredi", () => {
    // The source closes Friday's psalm (93) with Hoshienu, which the block
    // after the psalms of the day says every day already.
    // Friday 19 Heshvan 5787.
    // Only from the psalm of the day to the Kaddish: the verse is quoted
    // elsewhere in the morning (Hodu, the supplications).
    const debut = blocks.findIndex((b) => b.when === "jour-0");
    const fin = blocks.findIndex((b) => b.label === "Kaddich yehé chelama");
    const occ = activeOccasions(new HDate(19, months.CHESHVAN, 5787), false);
    const lus = blocks.slice(debut, fin).filter((b) => saidOn(b.when, occ, b.unless) && !b.fold);
    const texte = sansSignes(lus.map((b) => b.lines.join(" ")).join(" "));
    expect(texte.split("וקבצנו מןהגוים להדות").length - 1).toBe(1);
  });

  it("garde à part le psaume de la maison endeuillée, replié", () => {
    // Aucun calendrier ne sait où l'on prie : il est là tous les jours, mais
    // fermé, et c'est le lecteur qui l'ouvre.
    const avel = blocks.find((b) => b.fold === "avel")!;
    expect(avel).toBeDefined();
    expect(avel.when).toBeUndefined();
    expect(sansSignes(avel.lines.join(" "))).toContain("שמעוזאת כלהעמים");
  });
});

describe("Cha'harit : la Torah de la semaine", () => {
  const entry = sidourEntries.find((e) => resolveFilePath(e).includes("chaharit"))!;
  const content = parseContent(entry, loadRaw(entry));

  it("Yehalelou ne s'affiche que les jours où le séfer est sorti", () => {
    const blocks = content.sections[0].blocks ?? [];
    const yehalelu = blocks.find((b) => b.when === "sefer-torah");
    expect(yehalelu).toBeDefined();
    // Nettoyé des signes (le paseq compris), c'est bien le psaume Yehalelou.
    const bare = yehalelu!.lines.join(" ").replace(/[֑-ׇ]/g, "").replace(/\s+/g, " ");
    expect(bare).toContain("יהללו אתשם יהוה");
  });

  it("la kedoucha de Ouva letsion marque ses voix, haute et basse", () => {
    const blocks = content.sections[0].blocks ?? [];
    // Le passage n'a plus de titre à lui (il se lit dans la suite d'Achré) :
    // on le retrouve à son premier mot.
    // À son premier mot, et à lui seul : le verset est cité ailleurs (la
    // seconde version de 'Anénou), le chercher dans le corps du texte
    // tomberait sur le mauvais bloc.
    const ouva = blocks.find((b) =>
      sansSignes(String(b.lines[0] ?? "")).startsWith("ובא לציון גואל"),
    )!;
    const rubrics = (ouva.paragraphs ?? [])
      .map((paragraph) => paragraph.rubric?.he ?? "")
      .filter(Boolean);
    expect(rubrics.filter((r) => r === "בקול רם:").length).toBeGreaterThanOrEqual(3);
    expect(rubrics.filter((r) => r === "בלחש:").length).toBeGreaterThanOrEqual(3);
  });

  it("porte le marqueur torahWeekly, conditionné au lundi/jeudi", () => {
    const marker = content.sections[0].blocks!.find((b) => b.torahWeekly);
    expect(marker).toBeDefined();
    expect(marker!.when).toBe("torah-semaine");
    expect(marker!.lines).toHaveLength(0);
  });

  // Yitro : la lecture de la semaine va de 18:1 à 18:12, quatre versets par
  // montée (voir src/datas/torahWeekday.json), là où la 1re montée du Chabbat
  // en compte bien davantage.
  const parashaEntry: TextStudyJsonEntry = {
    id: 999,
    name: "יתרו (Yitro)",
    livre: "Chemot",
    link: "https://www.sefaria.org/Parashat_Yitro",
    totalSections: 1,
    type: "Tanakh",
  };
  const parasha: WeeklyParasha = {
    names: ["Yitro"],
    entries: [parashaEntry],
    weekKey: "2026-08-29",
  };
  const versets = Array.from({ length: 20 }, (_, i) => `פסוק ${i + 1}`);
  const parashaContent: TextContent = {
    title: "Yitro",
    type: "Tanakh",
    sections: [
      {
        index: 1,
        label: "Yitro",
        he: versets,
        blocks: [
          { label: "1re montée", lines: versets.slice(0, 15), offset: 0 },
          { label: "2e montée", lines: versets.slice(15), offset: 15 },
        ],
      },
    ],
  };

  // The injected reading: the one block that carries the parasha's verses
  // (the parasha's name opens its first rubric).
  const weeklyReading = (section: TextContent["sections"][number]) =>
    section.blocks!.filter((b) =>
      (b.paragraphs ?? []).some((p) => p.rubric?.fr.startsWith("Parachat Yitro")),
    );

  it("s'injecte à la place du marqueur, offsets recalculés", () => {
    const before = content.sections[0];
    const injected = injectWeeklyTorah(content, parasha, parashaContent);
    const section = injected.sections[0];
    const torahBlocks = weeklyReading(section);

    expect(torahBlocks).toHaveLength(1);
    expect(torahBlocks[0].when).toBe("torah-semaine");
    expect(section.he.length).toBe(before.he.length + 12);
    // Les offsets se suivent exactement (marque-pages et translittération).
    let expected = 0;
    for (const block of section.blocks!) {
      expect(block.offset).toBe(expected);
      expected += block.lines.length;
    }
    // Le contenu d'origine n'est pas modifié (fonction pure).
    expect(before.blocks!.some((b) => b.torahWeekly)).toBe(true);
  });

  it("lit le début de la paracha en trois montées, pas la 1re du Chabbat", () => {
    const section = injectWeeklyTorah(content, parasha, parashaContent).sections[0];
    const [reading] = weeklyReading(section);

    // Les trois montées se suivent d'un trait depuis le premier verset, et
    // s'arrêtent avant la fin de la 1re montée du Chabbat.
    expect(reading.lines).toEqual(versets.slice(0, 12));
    const rubrics = reading.paragraphs!.map((p) => p.rubric?.fr ?? null);
    expect(rubrics.filter(Boolean)).toEqual([
      "Parachat Yitro. Cohen\u00a0:",
      "Lévi\u00a0:",
      "Israël\u00a0:",
    ]);
    // Quatre versets par montée : la didascalie ouvre le 1er, le 5e, le 9e.
    expect(rubrics.map((r, i) => (r ? i : -1)).filter((i) => i >= 0)).toEqual([0, 4, 8]);
  });

  // The owner's report of December 2026: the aliyot were headings on Monday
  // and Thursday (one entry each in the reading menu) and plain rubrics on a
  // fast day. Every Torah reading now has a single heading, "Lecture de la
  // Torah", and its aliyot as rubrics.
  it("ne fait pas des montées de la semaine des titres du menu", () => {
    const section = injectWeeklyTorah(content, parasha, parashaContent).sections[0];
    const [reading] = weeklyReading(section);
    expect(reading.label).toBe("");
    expect(reading.labelText).toBeUndefined();
  });

  it("chaque paracha de l'année a son découpage, et il tient dans son fichier", () => {
    // Un an de Chabbats : toutes les parachiot y passent. Chacune doit avoir
    // ses trois montées de semaine, et le fichier de la paracha doit porter
    // assez de versets pour les servir (les versets s'y suivent depuis le
    // premier, c'est ce qui permet de découper par nombres).
    const vues = new Set<string>();
    const samedi = new Date(2026, 0, 3, 12);
    for (let semaine = 0; semaine < 54; semaine++) {
      const parasha = getParashaForShabbat(samedi);
      samedi.setDate(samedi.getDate() + 7);
      if (!parasha) continue;
      const nom = parasha.names[0];
      if (vues.has(nom)) continue;
      vues.add(nom);
      const decoupage = TORAH_WEEKDAY[nom];
      expect(decoupage).toBeDefined();
      expect(decoupage).toHaveLength(3);
      const lus = decoupage.reduce((somme, aliyah) => somme + aliyah.n, 0);
      const versets = parseContent(parasha.entries[0], loadRaw(parasha.entries[0])).sections[0].he;
      expect(versets.length).toBeGreaterThanOrEqual(lus);
    }
    expect(vues.size).toBeGreaterThan(45);
  });

  it("sans découpage connu, s'en tient à la 1re montée du Chabbat", () => {
    const inconnue: WeeklyParasha = { ...parasha, names: ["Parasha inconnue"] };
    const section = injectWeeklyTorah(content, inconnue, parashaContent).sections[0];
    const torahBlocks = weeklyReading(section);

    expect(torahBlocks).toHaveLength(1);
    expect(torahBlocks[0].paragraphs![0].rubric!.fr).toBe("Parachat Yitro, 1re montée\u00a0:");
    expect(torahBlocks[0].lines).toEqual(versets.slice(0, 15));
  });

  it("revient inchangé sans montée à lire", () => {
    const parasha: WeeklyParasha = { names: [], entries: [], weekKey: "2026-08-29" };
    const empty: TextContent = { title: "", type: "Tanakh", sections: [] };
    expect(injectWeeklyTorah(content, parasha, empty)).toBe(content);
  });
});

/**
 * Les autres textes de liturgie (bénédictions, rites, Sli'hot) : ils n'ont ni
 * 'Amida ni horaires, mais ils passent par le même lecteur, et ce qui vaut
 * pour lui vaut pour eux.
 *
 * Le point qui compte vraiment : la source du siddour alterne des consignes en
 * hébreu et le texte qui se dit, et les scripts les séparent au petit corps et
 * à la vocalisation (voir dropInstructionSmalls). Une consigne restée dans le
 * fil se lirait comme une prière ; ce test la rattrape.
 */
describe.each(autresLiturgies.map((entry) => [resolveFilePath(entry), entry] as const))(
  "texte de liturgie %s",
  (_path, entry) => {
    const content: TextContent = parseContent(entry, loadRaw(entry));
    const blocks = content.sections[0]?.blocks ?? [];

    it("se parse en une section avec des blocs", () => {
      expect(content.sections).toHaveLength(1);
      expect(blocks.length).toBeGreaterThan(0);
      expect(content.sections[0].he.length).toBeGreaterThan(0);
    });

    it("donne ses didascalies et halakhot dans les trois langues", () => {
      for (const block of blocks) {
        if (block.labelText) expect(isFullRubric(block.labelText)).toBe(true);
        for (const halakha of block.halakhot ?? []) expect(isFullRubric(halakha)).toBe(true);
        for (const paragraph of block.paragraphs ?? []) {
          if (paragraph.rubric) expect(isFullRubric(paragraph.rubric)).toBe(true);
        }
      }
    });

    it("ne garde aucune consigne dans le texte qui se dit", () => {
      // Ce qui se lit est vocalisé, les consignes de la source ne le sont pas :
      // dix caractères hébreux d'affilée sans une seule voyelle, c'est une
      // consigne qui a échappé au tri.
      const signes = /[֑-ֽֿׁׂׄ-ׇ]/;
      // Le Nom s'écrit parfois sans voyelles au milieu d'un texte vocalisé
      // (le vidouy des Sli'hot) : ce n'est pas une consigne.
      const NOMS = /יהוה|אלהינו|אלהים|אלהי|אדני/g;
      // Ses lettres épelées non plus, quand une kavana les nomme une à une
      // (« (יו"ד ה"ה ו"ו ה"ה) », avant le loulav) : la même exception que le
      // moteur des recettes (assertSansConsigne).
      const LETTRES_EPELEES = /[א-ת]{1,2}["״][א-ת](?![א-ת])/g;
      const suites = content.sections[0].he
        .map((ligne) => ligne.replace(NOMS, " ").replace(LETTRES_EPELEES, " "))
        .flatMap((ligne) => ligne.match(/[א-ת"'׳״\s]{10,}/g) ?? [])
        .filter((suite) => !signes.test(suite) && suite.trim().length >= 10);
      expect(suites).toEqual([]);
    });

    it("n'utilise que des clés when connues du calendrier", () => {
      // Sur les blocs, sur les paragraphes, sur les fragments et sur les
      // halakhot, dans la condition (`when`) comme dans l'exception
      // (`unless`) : une clé inconnue masquerait un passage pour toujours,
      // ou le dirait tous les jours.
      const whens = blocks.flatMap((b) => [
        b.when,
        b.unless,
        ...(b.halakhot ?? []).flatMap((h) => [h.when, h.unless]),
        ...(b.paragraphs ?? []).flatMap((p) => [
          p.when,
          p.unless,
          ...p.runs.flatMap((run) => [run.when, run.unless]),
        ]),
      ]);
      const unknown = whens
        .filter((when): when is string => Boolean(when))
        .flatMap(keysOf)
        .filter((key) => !KNOWN_WHEN.has(key));
      expect(unknown).toEqual([]);
    });
  },
);
