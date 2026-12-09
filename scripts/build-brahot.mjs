/**
 * Builds the blessings and the rites around them (public/texts/tefila/*)
 * from the Siddur Edot HaMizrach of the public Sefaria export, as
 * build-sidour.mjs does for the three weekday services.
 *
 * Run with: node scripts/build-brahot.mjs
 *
 * These are the texts people look for outside the service: the bedtime
 * Shema, havdala, the traveler's prayer, the blessings on enjoyments, the
 * Hanukkah lighting, separating halla and maasrot, the blessing of the
 * trees, the brit mila, the hachkava, tikoun hatsot, Nichmat kol 'hai, and
 * the Tikoun haklali, which comes from a book of its own in the same export
 * (see tikounHaklali below).
 *
 * The recipe stays explicit, segment by segment: the source alternates
 * Hebrew instructions and the text itself, and each instruction kept becomes
 * a stage direction in the three languages (its Hebrew comes from the source,
 * the French and English are written here). The engine that reads them lives
 * in scripts/lib/tefila-recipe.mjs, shared with build-moadim.mjs.
 *
 * Texts license: the Sefaria "merged" export combines public domain sources.
 */

import { readFileSync } from "fs";
import { resolve, dirname } from "path";
import { fileURLToPath } from "url";
import { fetchMerged, fetchSiddur, TIKKUN_HAKLALI_URL } from "./lib/sefaria-siddur.mjs";
import { writeRecipes } from "./lib/tefila-recipe.mjs";

const __dirname = dirname(fileURLToPath(import.meta.url));
const OUT = resolve(__dirname, "../public/texts/tefila");

/**
 * Un verset du Tanakh que le site sert déjà, par chapitre et verset : un
 * texte de tefila qui en ajoute un le lit là plutôt que de le recopier, pour
 * qu'il reste le même des deux côtés, jusqu'à la place des voyelles. Le
 * fichier porte l'id de l'entrée du catalogue (voir src/datas/textStudies.json,
 * 324 pour Yeshayahou).
 */
function versetDuTanakh(id, chapitre, verset) {
  const livre = JSON.parse(readFileSync(resolve(OUT, `../tanakh/${id}.json`), "utf8")).he;
  const texte = livre[chapitre - 1]?.[verset - 1];
  if (!texte) throw new Error(`Verset introuvable : ${id} ${chapitre},${verset}`);
  return texte;
}

// ---------- Les recettes ----------

/** Le Chema du coucher : segments de « Bedtime Shema ». */
const chemaAlHamita = {
  file: "chema-al-hamita",
  title: "קריאת שמע שעל המיטה (Chema al Hamita)",
  // « Hachkivénou » n'est pas dans le Chema du coucher de ce siddour : on le
  // prend dans Arvit (segment 10 de « The Shema »), sous un nom, à la suite
  // des segments du coucher.
  src: (t) =>
    Object.assign([...t["Bedtime Shema"]], {
      hachkivenou: t["Weekday Arvit"]["The Shema"][10],
    }),
  blocks: [
    {
      halakha: {
        fr: "Le Chema du coucher est l'une des quatre lectures du Chema de la journée : on le dit avec attention.",
        en: "The bedtime Shema is one of the four daily readings of the Shema: say it attentively.",
      },
      halakhaSeg: 7,
      lines: [{ seg: 2 }],
    },
    {
      // « Ribono chel olam » se dit tous les soirs, mais la prière sur nos
      // propres fautes (« Yehi ratson... chélo ehéta od », jusqu'à « vé'holayim
      // raïm ») est en petites lettres dans le sidour : elle tombe les soirs
      // où l'on ne dit pas le vidouy, Chabbat, fêtes, 'Hol haMoed et autres
      // jours sans tahanoun. Sefaria ne garde pas ces petites lettres : on
      // coupe le segment à la main, et la partie retirée porte la même clé
      // que le vidouy (`unless`, voir docs/compatibilite-textes.md).
      lines: [
        {
          seg: 4,
          until: "יְהִי רָצוֹן",
          rubric: {
            fr: "Avant la bénédiction Hamapil, on pardonne à qui nous a fait du tort :",
            en: "Before the Hamapil blessing, forgive whoever wronged you:",
          },
          rubricSeg: 3,
        },
        {
          seg: 4,
          from: "יְהִי רָצוֹן",
          until: "יִהְיוּ לְרָצוֹן",
          tight: true,
          unless: "sans-tahanoun-nuit",
        },
        { seg: 4, from: "יִהְיוּ לְרָצוֹן", tight: true },
      ],
    },
    {
      // La bénédiction Hamapil, deux fois : dite en entier tant qu'on se
      // couche avant hatsot halayla, et, passé hatsot, avec le Nom et la
      // royauté entre parenthèses, qui se pensent au lieu de se dire. La
      // source les écrit toujours entre parenthèses : c'est la forme d'après
      // hatsot, le retrait des parenthèses donne celle d'avant.
      //
      // La forme ordinaire porte l'exception (`unless`) et la forme d'après
      // hatsot la condition (`when`) : une version de l'app qui ne connaît pas
      // encore « apres-hatsot » ignore la première et masque la seconde, et
      // affiche donc la bénédiction entière, ce qui est le cas de presque
      // toutes les nuits (voir docs/compatibilite-textes.md).
      halakha: {
        fr: "Passé hatsot halayla, le Nom et la royauté de cette bénédiction se pensent, ils ne se prononcent pas.",
        en: "Past chatzot halayla, the Name and kingship of this blessing are thought, not spoken.",
        when: "apres-hatsot",
      },
      halakhaSeg: 5,
      lines: [
        { seg: 6, strip: ["(", ")"], unless: "apres-hatsot" },
        { seg: 6, when: "apres-hatsot" },
      ],
    },
    {
      label: "Chema Israël",
      lines: [
        { seg: 8 },
        { seg: 9, muted: true },
        { seg: 10 },
        { seg: 11 },
        { seg: 12 },
        {
          seg: 13,
          from: "יְהֹוָה אֱלֹהֵיכֶם",
          rubric: {
            fr: "On reprend les trois derniers mots :",
            en: "The last three words are repeated:",
            he: "וחוזר ואומר",
          },
        },
      ],
    },
    {
      lines: [
        { seg: 14 },
        // « Hiné mitato chélichlomo » se dit trois fois : la source le note
        // en petit à la fin du verset (« ג' פעמים »).
        {
          seg: 15,
          repeat: 3,
          rubric: {
            fr: "On dit ce verset trois fois :",
            en: "This verse is said three times:",
            he: "ג' פעמים",
          },
        },
        { seg: 16 },
        { seg: 17 },
        {
          // Hachkivénou, que certains ajoutent au coucher (retour du 13
          // octobre 2026) : sans la bénédiction qui le ferme à Arvit, qui ne
          // se dit qu'à l'office.
          seg: "hachkivenou",
          until: "בָּרוּךְ אַתָּה",
          muted: true,
          rubric: {
            fr: "Certains ajoutent Hachkivénou, sans la bénédiction finale\u00a0:",
            en: "Some add Hashkivenu, without the closing blessing:",
            he: "יש מוסיפים השכיבנו, בלא חתימה",
          },
        },
      ],
    },
    {
      label: "Vidouy",
      // Pas de vidouy les nuits sans tahanoun : la nuit de Chabbat, celles
      // des jours où le tahanoun tombe, la sortie de Chabbat jusqu'à hatsot,
      // la sortie d'une fête ou de Roch Hodech (voir nightWithoutTachanun).
      // `unless` : une version qui ne connaît pas la clé affiche le vidouy,
      // comme avant (voir docs/compatibilite-textes.md).
      unless: "sans-tahanoun-nuit",
      halakha: {
        fr: "Debout, la tête inclinée. Il ne se dit pas les soirs où l'on ne dit pas tahanoun.",
        en: "Standing, head bowed. It is not said on evenings when tahanun is omitted.",
      },
      halakhaSeg: 18,
      lines: [{ seg: 19 }],
    },
    {
      label: "Ana bekhoah",
      halakha: {
        fr: "On le dit en entier chaque nuit, puis on répète trois fois le verset de la nuit.",
        en: "Say it in full each night, then repeat the verse of that night three times.",
      },
      halakhaSeg: 20,
      // Les sept versets se disent tous, chaque nuit : la source les marque
      // « ליל א », « ליל ב »… pour dire lequel se répète ensuite, pas pour
      // n'en faire lire qu'un.
      lines: [
        { seg: 21 },
        { seg: 22 },
        { seg: 23 },
        { seg: 24 },
        { seg: 25 },
        { seg: 26 },
        { seg: 27 },
        { seg: 28, muted: true },
      ],
    },
    {
      // Le verset de cette nuit, trois fois : seul celui du soir s'affiche, et
      // il s'écrit autant de fois qu'il se dit (les reprises en plus clair).
      // La nuit appartient au jour hébraïque qui commence à la chkia (voir
      // tefilaHebrewDay) : la nuit ליל א est celle de « jour-0 », la nuit de
      // Chabbat celle de « jour-6 ».
      label: "Le verset de cette nuit",
      lines: [
        { seg: 21, when: "jour-0", repeat: 3 },
        { seg: 22, when: "jour-1", repeat: 3 },
        { seg: 23, when: "jour-2", repeat: 3 },
        { seg: 24, when: "jour-3", repeat: 3 },
        { seg: 25, when: "jour-4", repeat: 3 },
        { seg: 26, when: "jour-5", repeat: 3 },
        { seg: 27, when: "jour-6", repeat: 3 },
      ],
    },
    {
      lines: [
        {
          // Nafchi ivitikha balayla (Yeshayahou 26,9), absent de ce siddour :
          // lu dans le corpus du Tanakh que le site sert déjà.
          he: versetDuTanakh(324, 26, 9),
          rubric: { fr: "Certains ajoutent :", en: "Some add:", he: "יש מוסיפים" },
          muted: true,
        },
        { seg: 29 },
      ],
    },
  ],
};

/** La havdala, sur la coupe : segments de « Havdalah / Havdala ». */
const havdala = {
  file: "havdala",
  title: "הבדלה (Havdala)",
  src: (t) => t["Havdalah"]["Havdala"],
  blocks: [
    { lines: [{ seg: 1 }, { seg: 2 }] },
    {
      lines: [
        {
          seg: 4,
          rubric: {
            fr: "La coupe dans la main droite, les parfums dans la gauche :",
            en: "Cup in the right hand, spices in the left:",
          },
          rubricSeg: 3,
        },
        { seg: 5 },
        { seg: 6 },
        { seg: 7 },
      ],
    },
    {
      label: "Les bénédictions",
      halakha: {
        fr: "À la sortie d'un Yom Tov qui n'est pas une sortie de Chabbat, on ne dit ni les parfums ni la flamme.",
        en: "At the close of a festival that is not the close of Shabbat, the spices and the flame are omitted.",
      },
      halakhaSeg: 10,
      lines: [
        { seg: 8 },
        { seg: 9 },
        { seg: 11 },
        {
          seg: 13,
          rubric: {
            fr: "On replie les doigts de la main droite vers la paume, face à la flamme :",
            en: "Curl the fingers of the right hand toward the palm, facing the flame:",
            he: "כשיברך על הנר, יכוף ראשי אצבעותיו הימנים אל תוך כפו",
          },
        },
        { seg: 14 },
      ],
    },
    {
      label: "Après avoir bu",
      lines: [
        {
          seg: 16,
          rubric: {
            fr: "On boit un révi'it, puis on dit la bénédiction d'après :",
            en: "Drink a revi'it, then say the blessing after it:",
          },
          rubricSeg: 15,
        },
        { seg: 20 },
      ],
    },
  ],
};

/** La prière du voyageur : segments de « Traveler's Prayer ». */
const tefilatHaderekh = {
  file: "tefilat-haderekh",
  title: "תפלת הדרך (Tefilat Haderekh)",
  src: (t) => t["Assorted Blessings and Prayers"]["Traveler's Prayer"],
  blocks: [
    {
      halakha: {
        fr: "Elle se dit une fois sorti de la ville, pour un trajet d'au moins une parsa (72 minutes) hors de la ville.",
        en: "Say it once out of town, for a journey of at least a parsa (72 minutes) outside the city.",
      },
      halakhaSeg: 1,
      lines: [{ seg: 2 }],
    },
    {
      label: "Versets de protection",
      lines: [
        {
          seg: 4,
          rubric: { fr: "Certains ajoutent ces versets :", en: "Some add these verses:" },
          rubricSeg: 3,
        },
        { seg: 5 },
        { seg: 6 },
        { seg: 7 },
        { seg: 8 },
      ],
    },
  ],
};

/** Les bénédictions sur ce dont on jouit : segments de « Blessings on Enjoyments ». */
const birkotHanehenin = {
  file: "birkot-hanehenin",
  title: "ברכות הנהנין (Birkot Hanehenin)",
  src: (t) => t["Blessings on Enjoyments"],
  blocks: [
    {
      label: "Avant de manger",
      variants: true,
      lines: [
        {
          seg: 2,
          rubric: {
            fr: "Sur un plat ou une pâtisserie des cinq céréales (le pain excepté), et sur le riz :",
            en: "On a dish or pastry of the five grains (bread excepted), and on rice:",
          },
          rubricSeg: 1,
        },
        { seg: 4, rubric: { fr: "Sur le vin :", en: "On wine:" }, rubricSeg: 3 },
        {
          seg: 6,
          rubric: { fr: "Sur les fruits de l'arbre :", en: "On fruit of the tree:" },
          rubricSeg: 5,
        },
        {
          seg: 8,
          rubric: { fr: "Sur les fruits de la terre :", en: "On fruit of the ground:" },
          rubricSeg: 7,
        },
        {
          seg: 10,
          rubric: {
            fr: "Sur ce qui ne pousse pas de la terre (viande, poisson, laitage) et sur les boissons autres que le vin :",
            en: "On what does not grow from the ground (meat, fish, dairy) and on drinks other than wine:",
          },
          rubricSeg: 9,
        },
      ],
    },
    {
      label: "Après avoir mangé",
      halakha: {
        fr: "Après un kazayit de fruits de l'arbre (hors des sept espèces), de fruits de la terre ou de ce qui ne pousse pas de la terre, ou un révi'it bu d'un trait.",
        en: "After a kazayit of fruit of the tree (outside the seven species), fruit of the ground, or what does not grow from the ground, or a revi'it drunk at once.",
      },
      halakhaSeg: 11,
      lines: [{ seg: 12 }],
    },
    {
      label: "Sur les parfums",
      variants: true,
      lines: [
        {
          seg: 14,
          rubric: { fr: "Sur le parfum d'un arbre :", en: "On the fragrance of a tree:" },
          rubricSeg: 13,
        },
        {
          seg: 16,
          rubric: { fr: "Sur le parfum d'une herbe :", en: "On the fragrance of a herb:" },
          rubricSeg: 15,
        },
        {
          seg: 18,
          rubric: {
            fr: "Sur un parfum qui n'est ni arbre ni herbe, ou dont on doute :",
            en: "On a fragrance that is neither tree nor herb, or when in doubt:",
          },
          rubricSeg: 17,
        },
      ],
    },
    {
      label: "Chéhéhéyanou",
      halakha: {
        fr: "Sur un vêtement qui réjouit, et sur un fruit nouveau de l'année qui se distingue de l'ancien.",
        en: "On a garment that gladdens, and on a new fruit of the year that is distinguishable from last year's.",
      },
      halakhaSeg: 19,
      lines: [{ seg: 20 }],
    },
  ],
};

/**
 * Nichmat kol 'haï: segments of the Shabbat « Pesukei D'Zimra ». The
 * weekday Cha'harit does not carry it, and it is also said on its own (as
 * a thanksgiving, or as a segoula), so it gets a page of its own. It runs up
 * to Yichtaba'h, which closes it, without the closing blessing of
 * Yichtaba'h: that blessing ends the Pesukei dezimra, it is not said here.
 */
const nichmat = {
  file: "nichmat-kol-hai",
  title: "נשמת כל חי (Nichmat Kol 'Hai)",
  src: (t) => t["Shabbat Shacharit"]["Pesukei D'Zimra"],
  blocks: [
    {
      halakha: {
        fr: "Nichmat se dit le Chabbat et les jours de fête, à la fin des Pessouké dezimra. En le disant, on pense à recevoir le supplément d'âme du jour.",
        en: "Nishmat is said on Shabbat and festivals, at the end of Pesukei dezimra. While saying it, one intends to receive the additional soul of the day.",
      },
      halakhaSeg: 18,
      lines: [
        { seg: 19 },
        { seg: 20 },
        { seg: 21 },
        { seg: 22 },
        { seg: 23, lead: true },
        { seg: 24, tight: true },
        { seg: 25, tight: true },
        { seg: 26, tight: true },
        { seg: 27 },
      ],
    },
    {
      label: "Yichtaba'h",
      halakha: {
        fr: "Les louanges de Yichtaba'h se disent posément, comme on énonce les louanges d'un roi, et non d'un seul souffle. Certains les comptent sur leurs doigts.",
        en: "The praises of Yishtabach are said calmly, as one sets out a king's praises, not in a single breath. Some count them on their fingers.",
      },
      halakhaSeg: 28,
      lines: [{ seg: 29, until: "בָּרוּךְ אַתָּה" }],
    },
  ],
};

/** Acher yatsar et ce qui l'entoure : segments de « Morning Blessings ». */
const acherYatsar = {
  file: "acher-yatsar",
  title: "אשר יצר (Acher Yatsar)",
  src: (t) => t["Preparatory Prayers"]["Morning Blessings"],
  blocks: [
    {
      label: "Sur le lavage des mains",
      lines: [{ seg: 2 }],
    },
    {
      halakha: {
        fr: "Après être allé aux toilettes, dans la demi-heure qui suit.",
        en: "After relieving oneself, within the following half hour.",
      },
      halakhaSeg: 3,
      lines: [{ seg: 4 }],
    },
    {
      label: "Elohaï nechama",
      halakha: {
        fr: "Elle suit Acher yatsar sans qu'on parle entre les deux.",
        en: "It follows Asher yatzar with no talking in between.",
      },
      halakhaSeg: 5,
      lines: [{ seg: 6 }],
    },
  ],
};

/** Hanerot halalou as the siddour Patah Eliyahou prints it (page 316). */
const HANEROT_HALALOU =
  "הַנֵּרוֹת הַלָּלוּ אָנוּ מַדְלִיקִין עַל הַנִּסִּים וְעַל הַפֻּרְקָן וְעַל הַגְּבוּרוֹת וְעַל הַתְּשׁוּעוֹת וְעַל הַנִּפְלָאוֹת וְעַל הַנֶּחָמוֹת, שֶׁעָשִׂיתָ לַאֲבוֹתֵינוּ בַּיָּמִים הָהֵם בַּזְּמַן הַזֶּה, עַל יְדֵי כֹּהֲנֶיךָ הַקְּדוֹשִׁים. וְכָל שְׁמוֹנַת יְמֵי חֲנֻכָּה הַנֵּרוֹת הַלָּלוּ קֹדֶשׁ הֵם, וְאֵין לָנוּ רְשׁוּת לְהִשְׁתַּמֵּשׁ בָּהֶם, אֶלָּא לִרְאוֹתָם בִּלְבָד, כְּדֵי לְהוֹדוֹת לִשְׁמְךָ עַל נִסֶּיךָ וְעַל יְשׁוּעוֹתֶיךָ וְעַל נִפְלְאוֹתֶיךָ:";

/** L'allumage de Hanouka : segments de « Hanukkah / Menorah Lighting ». */
const nerotHanouka = {
  file: "nerot-hanouka",
  title: "נרות חנוכה (Nerot Hanouka)",
  src: (t) => t["Hanukkah"]["Menorah Lighting"],
  blocks: [
    { lines: [{ seg: 2 }] },
    {
      label: "Les bénédictions",
      lines: [
        { seg: 3 },
        { seg: 4 },
        {
          seg: 6,
          rubric: { fr: "Le premier soir, on ajoute :", en: "On the first night, add:" },
          rubricSeg: 5,
        },
      ],
    },
    {
      lines: [
        {
          // Hanerot halalou is not Sefaria's segment 8 (a shorter version,
          // without hapourkan, hagevourot and hane'hamot): the owner gave
          // the text of the siddour Patah Eliyahou, page 316, on December 9, 2026.
          he: HANEROT_HALALOU,
          rubric: {
            fr: "Une fois la première bougie allumée :",
            en: "Once the first light is kindled:",
          },
          rubricSeg: 7,
        },
        { seg: 9 },
      ],
    },
    {
      label: "Maoz tsour",
      lines: [
        { seg: 15, lead: true },
        { seg: 16 },
        { seg: 17 },
        { seg: 18 },
        { seg: 19 },
        { seg: 20 },
      ],
    },
    // Vihi noam and Yochev besseter come last, after Maoz tsour (owner's
    // choice, December 7, 2026): the psalm is written once, its six other
    // readings behind the "read it 7 times" button (`repeatFolded`). Named,
    // so that the reader's section chip no longer says « Maoz tsour » there.
    {
      label: "Vihi noam",
      halakha: {
        fr: "Chaque soir après l'allumage, on dit Vihi noam, puis le psaume Yochev besseter sept fois.",
        en: "Each night after kindling, say Vihi noam, then the psalm Yoshev beseter seven times.",
      },
      halakhaSeg: 10,
      lines: [
        { seg: 11 },
        { seg: 12, strip: ["(תהילים צ״א:א׳-ב׳)"], repeat: 7, repeatFolded: true },
      ],
    },
  ],
};

/** Le prélèvement de la halla : segments de « Separating Hallah ». */
const hafrashatHalla = {
  file: "hafrashat-halla",
  title: "הפרשת חלה (Hafrashat Halla)",
  src: (t) => t["Assorted Blessings and Prayers"]["Separating Hallah"],
  blocks: [
    {
      halakha: {
        fr: "On prélève avec bénédiction à partir de 1 566,5 g de farine.",
        en: "Separate with a blessing from 1,566.5 g of flour.",
      },
      halakhaSeg: 4,
      lines: [
        {
          seg: 7,
          rubric: { fr: "Avant de prélever, on dit :", en: "Before separating, say:" },
          rubricSeg: 6,
        },
      ],
    },
    {
      halakha: {
        fr: "La part prélevée se brûle ; on ne la jette pas avant de l'avoir brûlée.",
        en: "What is separated is burned; it is not thrown away before being burned.",
      },
      halakhaSeg: 2,
      lines: [
        {
          seg: 9,
          rubric: {
            fr: "Puis on prend un morceau de pâte, si petit soit-il :",
            en: "Then take a piece of dough, however small:",
          },
          rubricSeg: 8,
        },
      ],
    },
  ],
};

/** Teroumot et maasrot : segments de « Separating Tithes ». */
/** Les consignes que la source glisse dans les formules de prélèvement. */
const MINIM = [
  "אם מעשר כמה מינים יחד יאמר: כָּל־מִין עַל מִינוֹ",
  "ביותר ממין אחד יאמר: כָּל־מִין עַל מִינוֹ",
];

const teroumotOumaasrot = {
  file: "teroumot-oumaasrot",
  title: "תרומות ומעשרות (Teroumot ouMaasrot)",
  src: (t) => t["Assorted Blessings and Prayers"]["Separating Tithes"],
  blocks: [
    {
      label: "Tevel douteux",
      halakha: {
        fr: "Tout ce qui pousse en terre d'Israël chez un juif est soumis aux teroumot et maasrot ; ce dont on ignore s'il a été prélevé se prélève sans bénédiction. Quand le prélèvement porte sur plusieurs espèces à la fois, chaque formule reçoit כָּל־מִין עַל מִינוֹ.",
        en: "Whatever grows in the Land of Israel on Jewish-owned land is subject to terumot and maasrot; produce of unknown status is separated without a blessing. When several species are separated at once, each formula takes כָּל־מִין עַל מִינוֹ.",
        he: "כל גידולי קרקע הגדלים בארץ ישראל בבעלות יהודי חייבים בתרומות ומעשרות, וספק טבל מפרישים בלי ברכה. ביותר ממין אחד יאמר בכל נוסח: כָּל־מִין עַל מִינוֹ",
      },
      lines: [
        {
          seg: 4,
          strip: MINIM,
          rubric: {
            fr: "On sépare un peu plus d'un centième des fruits et l'on dit :",
            en: "Set aside slightly more than one hundredth of the produce and say:",
          },
          rubricSeg: 3,
        },
        { seg: 5, strip: MINIM },
      ],
    },
    {
      label: "Tevel certain",
      halakha: {
        fr: "Quand on est le producteur et que l'on sait quand chaque fruit a poussé et a été cueilli, on prélève avec la bénédiction.",
        en: "When you are the grower and know when each fruit formed and was picked, separate with the blessing.",
      },
      halakhaSeg: 7,
      lines: [{ seg: 8 }, { seg: 9, strip: MINIM }],
    },
    {
      label: "Maaser cheni",
      lines: [
        {
          seg: 11,
          strip: MINIM,
          rubric: {
            fr: "Les fruits des années 1, 2, 4 et 5 du cycle chemita sont soumis au maaser cheni :",
            en: "Produce of years 1, 2, 4 and 5 of the shemita cycle is subject to maaser sheni:",
          },
          rubricSeg: 10,
        },
        {
          seg: 13,
          rubric: {
            fr: "On le rachète sur une perouta, et avant le rachat on dit :",
            en: "It is redeemed on a perutah; before redeeming, say:",
          },
          rubricSeg: 12,
        },
        {
          seg: 15,
          rubric: { fr: "Puis la formule du rachat :", en: "Then the wording of the redemption:" },
          rubricSeg: 14,
        },
      ],
    },
    {
      label: "Maaser ani",
      lines: [
        {
          seg: 17,
          strip: MINIM,
          rubric: {
            fr: "Les fruits des années 3 et 6 sont soumis au maaser ani, qui ne se rachète pas :",
            en: "Produce of years 3 and 6 is subject to maaser ani, which is not redeemed:",
          },
          rubricSeg: 16,
        },
      ],
    },
    {
      label: "Neta revaï",
      lines: [
        {
          seg: 19,
          rubric: {
            fr: "Pour des fruits de quatrième année encore non rachetés :",
            en: "For fourth-year produce not yet redeemed:",
          },
          rubricSeg: 18,
        },
        {
          seg: 21,
          rubric: { fr: "Puis la formule du rachat :", en: "Then the wording of the redemption:" },
          rubricSeg: 20,
        },
      ],
    },
  ],
};

/** La bénédiction des arbres : segments de « Nissan / Blessing of the Trees ». */
const birkatHailanot = {
  file: "birkat-hailanot",
  title: "ברכת האילנות (Birkat Hailanot)",
  src: (t) => t["Nissan"]["Blessing of the Trees"],
  blocks: [
    {
      halakha: {
        fr: "Au mois de Nissan, devant deux arbres fruitiers en fleur, une fois l'an.",
        en: "In the month of Nisan, before two blossoming fruit trees, once a year.",
        he: "בחודש ניסן, על שני אילני מאכל שהוציאו פרח, פעם אחת בשנה",
      },
      lines: [{ seg: 2 }, { seg: 3 }, { seg: 4 }],
    },
    { lines: [{ seg: 5 }, { seg: 6 }, { seg: 7 }] },
    { label: "La bénédiction", lines: [{ seg: 8 }] },
    {
      lines: [
        {
          seg: 10,
          rubric: {
            fr: "Après la bénédiction, on dit cette demande :",
            en: "After the blessing, say this request:",
          },
          rubricSeg: 9,
        },
        { seg: 11 },
        { seg: 12 },
        { seg: 13 },
      ],
    },
  ],
};

/** La brit mila : segments de « Assorted Blessings and Prayers / Brit Mila ». */
const britMila = {
  file: "brit-mila",
  title: "ברית מילה (Brit Mila)",
  src: (t) => t["Assorted Blessings and Prayers"]["Brit Mila"],
  blocks: [
    {
      label: "Avant la mila",
      lines: [
        {
          seg: 2,
          strip: ["ואביו יאמר:"],
          rubric: { fr: "Prière à dire avant la mila :", en: "Prayer said before the mila:" },
          rubricSeg: 1,
        },
        {
          seg: 4,
          rubric: { fr: "Prière du sandak :", en: "The sandak's prayer:" },
          rubricSeg: 3,
        },
      ],
    },
    {
      label: "L'entrée de l'enfant",
      lines: [
        {
          seg: 6,
          rubric: {
            fr: "Quand on apporte l'enfant, l'assemblée se lève et dit :",
            en: "As the child is brought in, the congregation rises and says:",
          },
          rubricSeg: 5,
        },
        {
          seg: 8,
          rubric: {
            fr: "Le père prend l'enfant dans ses bras et dit :",
            en: "The father takes the child in his arms and says:",
          },
          rubricSeg: 7,
        },
        {
          seg: 10,
          rubric: { fr: "Puis le père dit :", en: "Then the father says:" },
          rubricSeg: 9,
        },
        {
          seg: 12,
          rubric: { fr: "L'assemblée répond :", en: "The congregation answers:" },
          rubricSeg: 11,
        },
        {
          seg: 14,
          rubric: {
            fr: "En terre d'Israël, on ajoute ces versets :",
            en: "In the Land of Israel, these verses are added:",
          },
          rubricSeg: 13,
        },
        {
          seg: 16,
          rubric: { fr: "Puis on dit :", en: "Then say:" },
          rubricSeg: 15,
        },
        { seg: 17, repeat: 2 },
        { seg: 18, repeat: 2 },
        { seg: 19, repeat: 2 },
      ],
    },
    {
      label: "La mila",
      lines: [
        {
          seg: 20,
          from: "הֲרֵינִי",
          rubric: {
            fr: "Le père désigne le mohel comme son envoyé :",
            en: "The father appoints the mohel as his agent:",
            he: "אומר אבי הבן",
          },
        },
        {
          seg: 21,
          from: "בִּרְשׁוּת",
          rubric: { fr: "Puis le père dit :", en: "Then the father says:", he: "ואומר אבי הבן" },
        },
        {
          seg: 23,
          rubric: { fr: "Debout, il bénit :", en: "Standing, he blesses:" },
          rubricSeg: 22,
        },
        {
          seg: 25,
          rubric: {
            fr: "L'assemblée et le mohel répondent :",
            en: "The congregation and the mohel answer:",
          },
          rubricSeg: 24,
        },
        {
          seg: 27,
          rubric: {
            fr: "On pose l'enfant sur le siège d'Élie, et l'on dit :",
            en: "The child is laid on Elijah's chair, and one says:",
          },
          rubricSeg: 26,
        },
        {
          seg: 29,
          rubric: {
            fr: "Le mohel bénit avant de circoncire :",
            en: "The mohel blesses before circumcising:",
          },
          rubricSeg: 28,
        },
        {
          seg: 31,
          rubric: {
            fr: "Après la mila, le père bénit :",
            en: "After the mila, the father blesses:",
          },
          rubricSeg: 30,
        },
      ],
    },
    {
      label: "Sur la coupe",
      lines: [
        {
          seg: 33,
          rubric: { fr: "On prend une coupe de vin :", en: "A cup of wine is taken:" },
          rubricSeg: 32,
        },
        { seg: 34 },
        {
          seg: 36,
          rubric: { fr: "Puis on prend un myrte :", en: "Then a myrtle is taken:" },
          rubricSeg: 35,
        },
        { seg: 37 },
        {
          seg: 38,
          from: "אֱלֹהֵינוּ",
          rubric: {
            fr: "On goûte à la coupe et l'on dit (le père dit ce qui est entre parenthèses) :",
            en: "Taste from the cup and say (the father says what is in parentheses):",
            he: "טועם מן הכוס ואומר",
          },
        },
        { seg: 39 },
      ],
    },
  ],
};

/** La hachkava : segments de « Fast Days and Mourning / Mourning ». */
const hachkava = {
  file: "hachkava",
  title: "השכבה (Hachkava)",
  src: (t) => t["Fast Days and Mourning"]["Mourning"],
  blocks: [
    {
      label: "Pour un homme",
      lines: [{ seg: 20 }],
    },
    {
      label: "Pour un homme d'étude",
      lines: [
        {
          seg: 22,
          rubric: {
            fr: "Pour un homme grand en Torah et en crainte du Ciel, on dit :",
            en: "For a man great in Torah and in fear of Heaven, one says:",
          },
          rubricSeg: 21,
        },
        { seg: 23 },
      ],
    },
    {
      label: "Pour une femme",
      lines: [
        {
          seg: 26,
          rubric: { fr: "Certains disent :", en: "Some say:" },
          rubricSeg: 25,
        },
        { seg: 27 },
      ],
    },
    {
      label: "Pour une femme de valeur",
      lines: [
        {
          seg: 29,
          rubric: {
            fr: "Pour une femme grande et estimée, certains disent :",
            en: "For a great and esteemed woman, some say:",
          },
          rubricSeg: 28,
        },
        { seg: 30 },
      ],
    },
    {
      label: "Bénédiction du cimetière",
      lines: [{ seg: 32 }],
    },
  ],
};

/** Les autres bénédictions : sections de « Assorted Blessings and Prayers ». */
const brahotChonot = {
  file: "brahot-chonot",
  title: "ברכות שונות (Brahot Chonot)",
  // Chaque bénédiction est une section à elle : la recette les met bout à bout
  // en numérotant les segments dans l'ordre où elles sont listées ici.
  src: (t) => {
    const a = t["Assorted Blessings and Prayers"];
    return [
      ...a["Mezuza"],
      ...a["Building a Fence"],
      ...a["Tevillat Kelim"],
      ...a["Rainbow"],
      ...a["Blessings on Lighting and Thunder"],
      ...a["Prayer for Taking Medicine"],
    ];
  },
  blocks: [
    {
      label: "Mezouza",
      halakha: {
        fr: "La mezouza se fixe au montant droit en entrant, dans le tiers supérieur du chambranle.",
        en: "The mezuzah is affixed to the right doorpost as one enters, in the upper third of the frame.",
        he: "קובע אותה במזוזת ימין הנכנס, בתחילת שליש העליון של גובה השער",
      },
      lines: [
        { seg: 2 },
        {
          seg: 4,
          rubric: {
            fr: "Une fois fixée, on l'embrasse et l'on dit :",
            en: "Once affixed, kiss it and say:",
          },
          rubricSeg: 3,
        },
      ],
    },
    {
      label: "Maaké",
      halakha: {
        fr: "On pose une balustrade au toit d'une maison habitée, non à celui d'un simple débarras.",
        en: "A parapet is placed on the roof of a dwelling, not on that of a mere storeroom.",
        he: "מצות עשה לעשות מעקה לגגו אם הבית שתחת הגג הוא בית דירה",
      },
      lines: [{ seg: 7 }],
    },
    {
      label: "Tevilat kelim",
      halakha: {
        fr: "Pour un seul ustensile, on dit כְּלִי au lieu de כֵּלִים.",
        en: "For a single vessel, say כְּלִי instead of כֵּלִים.",
        he: "על כלי אחד אומר כְּלִי",
      },
      lines: [
        {
          seg: 11,
          strip: ["על כלי אחד אומר כְּלִי"],
          rubric: {
            fr: "Avant de tremper une vaisselle de métal ou de verre achetée à un non-juif :",
            en: "Before immersing metal or glass tableware bought from a non-Jew:",
          },
          rubricSeg: 10,
        },
      ],
    },
    {
      label: "Sur l'arc-en-ciel",
      halakha: {
        fr: "On regarde brièvement, le temps de la bénédiction, sans s'attarder.",
        en: "Look only briefly, for the blessing, without lingering.",
      },
      halakhaSeg: 13,
      lines: [{ seg: 14 }],
    },
    {
      label: "Éclairs et tonnerre",
      halakha: {
        fr: "L'usage est de bénir sans le Nom ni la royauté.",
        en: "The custom is to bless without the Name and kingship.",
      },
      halakhaSeg: 16,
      lines: [
        {
          seg: 17,
          from: "בָּרוּךְ",
          rubric: { fr: "Sur les éclairs :", en: "On lightning:", he: "על הברקים מברך" },
        },
        {
          seg: 19,
          rubric: { fr: "Sur le tonnerre :", en: "On thunder:" },
          rubricSeg: 18,
        },
      ],
    },
    {
      label: "Avant de prendre un remède",
      lines: [
        {
          seg: 22,
          rubric: {
            fr: "Avant de prendre un remède, on dit :",
            en: "Before taking a medicine, say:",
          },
          rubricSeg: 21,
        },
      ],
    },
  ],
};

/** Le tikoun hatsot : sections de « The Midnight Rite ». */
const tikounHatsot = {
  file: "tikoun-hatsot",
  title: "תיקון חצות (Tikoun Hatsot)",
  src: (t) => {
    const m = t["The Midnight Rite"];
    return [...m["LeShem Yichud"], ...m["Tikkun Rachel"], ...m["Tikkun Leah"]];
  },
  blocks: [
    {
      halakha: {
        fr: "Il ne se dit pas les nuits de Chabbat ni de fête. Tikoun Rahel ne se dit pas les nuits où l'on ne dit pas tahanoun, ni du 1er Nissan à la fin du mois.",
        en: "It is not said on Shabbat or festival nights. Tikkun Rachel is omitted on nights when tahanun is not said, and from 1 Nisan to the end of the month.",
      },
      halakhaSeg: 1,
      lines: [{ seg: 2 }, { seg: 3 }],
    },
    {
      label: "Tikoun Rahel",
      lines: [
        { seg: 5 },
        { seg: 6 },
        { seg: 7 },
        { seg: 8 },
        { seg: 9 },
        {
          seg: 10,
          from: "אוֹי לִי",
          rubric: {
            fr: "À la fin des versets de lamentation :",
            en: "At the end of the verses of lament:",
            he: "בסוף פסוקי הקינות יאמר",
          },
        },
        { seg: 11 },
        { seg: 12 },
      ],
    },
    {
      label: "Tikoun Léa",
      lines: [
        { seg: 14 },
        { seg: 15 },
        {
          seg: 17,
          rubric: {
            fr: "Ce psaume ne se dit pas les jours sans tahanoun :",
            en: "This psalm is not said on days without tahanun:",
          },
          rubricSeg: 16,
        },
        { seg: 18 },
        { seg: 19 },
        { seg: 20 },
        { seg: 21 },
        {
          seg: 23,
          rubric: {
            fr: "Ce qui suit ne se dit pas les jours sans tahanoun :",
            en: "What follows is not said on days without tahanun:",
          },
          rubricSeg: 22,
        },
        { seg: 24 },
      ],
    },
    {
      label: "Pour finir sur une consolation",
      halakha: {
        fr: "L'usage est de finir le tikoun Léa par Mélekh rahaman et le psaume Bechouv, pour conclure sur une consolation.",
        en: "The custom is to end Tikkun Leah with Melekh rachaman and the psalm Beshuv, closing on consolation.",
      },
      halakhaSeg: 25,
      lines: [{ seg: 26 }, { seg: 27 }],
    },
  ],
};

/** The ten psalms of the Tikoun haklali, in the order they are said. */
const PSAUMES_DU_TIKOUN = [
  [16, "טז"],
  [32, "לב"],
  [41, "מא"],
  [42, "מב"],
  [59, "נט"],
  [77, "עז"],
  [90, "צ"],
  [105, "קה"],
  [137, "קלז"],
  [150, "קנ"],
];

/** At Rabbi Na'hman's grave: the source adds a passage there twice. */
const SUR_SA_TOMBE = {
  fr: "Sur la tombe de Rabbi Na'hman, on ajoute :",
  en: "At Rabbi Nachman's grave, add:",
  he: "ואם יהיה על קברו הקדוש יאמר",
};

/**
 * Tikoun haklali: the ten psalms Rabbi Na'hman of Breslev gave as the
 * general remedy, from the "Tikkun HaKlali" book of the Sefaria export
 * (Other Liturgy Works), not from the siddur, which does not carry it.
 *
 * The source has thirteen segments: the opening (Hareini mekacher, the
 * first verses of Lekhou neranena, Hareini mezamen), the ten psalms, a short
 * prayer, and Rabbi Nathan's prayer in one segment of 18,000 characters. Each
 * segment opens with its title in bold (the psalm number, « תפלה מר' נתן »):
 * the title goes, the psalms get theirs in the three languages. Rabbi
 * Nathan's prayer is cut at the source's line breaks, one paragraph per
 * line: seg 12 is its first paragraph. The verses said after the psalms
 * (Mi yiten mitsion, Outechouat tsadikim) close the segment of psalm 150,
 * in small type: they get a block of their own.
 */
const tikounHaklali = {
  file: "tikoun-haklali",
  title: "תיקון הכללי (Tikoun Haklali)",
  src: (t) => {
    const sansTitre = (s) => s.replace(/^<b>[^<]*<\/b><br>/, "");
    const [, ...priere] = t[12].split("<br>");
    return [...t.slice(0, 12).map(sansTitre), ...priere];
  },
  blocks: [
    {
      halakha: {
        fr: "Rabbi Na'hman de Breslev a désigné ces dix psaumes comme le tikoun général, qui répare l'atteinte à l'alliance. On les dit dans cet ordre, de préférence le jour même d'un accident nocturne, après s'être trempé au mikvé si possible ; on peut aussi les dire chaque jour.",
        en: "Rabbi Nachman of Breslov designated these ten psalms as the general remedy, which repairs a blemish of the covenant. They are said in this order, preferably on the very day of a nocturnal emission, after immersing in a mikveh if possible; they may also be said every day.",
        he: "עשרה מזמורים אלו גילה רבי נחמן מברסלב לתיקון הכללי. אומרים אותם כסדרם, ובפרט ביום שאירע מקרה לילה, אחר טבילה במקוה אם אפשר.",
      },
      lines: [
        {
          seg: 0,
          until: "לְכוּ נְרַנְּנָה",
          rubric: {
            fr: "Avant les dix psaumes, il est bon de dire :",
            en: "Before the ten psalms, it is good to say:",
            he: "טוב לומר זאת לפני אמירת העשרה מזמורים",
          },
        },
        { seg: 0, from: "לְכוּ נְרַנְּנָה", until: "הֲרֵינִי מְזַמֵּן" },
        { seg: 0, from: "הֲרֵינִי מְזַמֵּן" },
      ],
    },
    ...PSAUMES_DU_TIKOUN.map(([numero, hebreu], i) => ({
      label: `Psaume ${numero}`,
      labelText: { fr: `Psaume ${numero}`, en: `Psalm ${numero}`, he: `תהלים ${hebreu}` },
      lines: [numero === 150 ? { seg: i + 1, until: "מִי יִתֵּן" } : { seg: i + 1 }],
    })),
    {
      label: "Après les dix psaumes",
      labelText: {
        fr: "Après les dix psaumes",
        en: "After the ten psalms",
        he: "אחר אמירת העשרה מזמורים",
      },
      lines: [{ seg: 10, from: "מִי יִתֵּן" }],
    },
    {
      label: "Une courte prière",
      labelText: { fr: "Une courte prière", en: "A short prayer", he: "תפלה קצרה" },
      lines: [{ seg: 11, from: "רִבּוֹנוֹ שֶׁל עוֹלָם" }],
    },
    {
      // The paragraphs the source opens with words in bold start a new
      // movement of the prayer; the others carry on the sentence before
      // them, and are read tight under it.
      label: "La prière de Rabbi Nathan",
      labelText: {
        fr: "La prière de Rabbi Nathan",
        en: "Rabbi Nathan's prayer",
        he: "תפלה מר' נתן",
      },
      halakha: {
        fr: "Rabbi Nathan de Breslev, l'élève de Rabbi Na'hman, a composé cette prière pour qu'on la dise après les dix psaumes.",
        en: "Rabbi Nathan of Breslov, Rabbi Nachman's disciple, composed this prayer to be said after the ten psalms.",
        he: "תפלה שחיבר רבי נתן מברסלב, תלמיד רבי נחמן, לאומרה אחר העשרה מזמורים",
      },
      lines: [
        { seg: 12 },
        { seg: 13 },
        { seg: 14, tight: true },
        // The parenthesis that names Rabbi Na'hman carries an asterisk,
        // the mark of a note the source does not give.
        { seg: 15, strip: ["*"], tight: true },
        {
          seg: 16,
          from: "וּבִפְרָט",
          until: ")",
          rubric: {
            fr: "Si on le dit pour un accident survenu cette nuit, on ajoute :",
            en: "If one says it for an emission that happened that night, add:",
            he: "אם אומר חס ושלום בשביל מקרה שנזדמן לו באותו הלילה יאמר",
          },
          muted: true,
        },
        { seg: 17, tight: true },
        { seg: 18 },
        { seg: 19, tight: true },
        { seg: 20 },
        { seg: 21 },
        { seg: 22 },
        { seg: 23 },
        { seg: 24 },
        { seg: 25, tight: true },
        { seg: 26 },
        { seg: 27 },
        { seg: 28, tight: true },
        { seg: 29 },
        { seg: 30 },
        { seg: 31 },
        { seg: 32 },
        { seg: 33 },
        { seg: 34 },
        {
          seg: 35,
          from: "וּבִזְכוּת הַצַּדִּיק הַזֶּה",
          until: ")",
          rubric: SUR_SA_TOMBE,
          muted: true,
        },
        { seg: 36 },
        { seg: 37, tight: true },
        { seg: 38 },
        { seg: 39, from: "וּבִפְרָט עַל מָקוֹם", until: ")", rubric: SUR_SA_TOMBE, muted: true },
        { seg: 39, from: "וְרַחֵם עָלַי", tight: true },
        { seg: 40 },
        { seg: 41, tight: true },
        { seg: 42 },
        { seg: 43, tight: true },
        { seg: 44, tight: true },
        { seg: 45, tight: true },
        { seg: 46, tight: true },
        { seg: 47 },
        { seg: 48, tight: true },
        { seg: 49, tight: true },
      ],
    },
  ],
};

const RECIPES = [
  acherYatsar,
  birkatHailanot,
  birkotHanehenin,
  brahotChonot,
  britMila,
  chemaAlHamita,
  hachkava,
  hafrashatHalla,
  havdala,
  nerotHanouka,
  nichmat,
  teroumotOumaasrot,
  tefilatHaderekh,
  tikounHatsot,
];

console.log("Téléchargement du Siddur Edot HaMizrach (export Sefaria)…");
const text = await fetchSiddur();

writeRecipes(RECIPES, text, OUT);

console.log("Téléchargement du Tikkun HaKlali (export Sefaria)…");
writeRecipes([tikounHaklali], await fetchMerged(TIKKUN_HAKLALI_URL), OUT);
console.log("Terminé.");
