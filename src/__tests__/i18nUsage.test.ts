import { describe, it, expect } from "vitest";
import fr from "../locales/frAll";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

type TranslationObject = { [key: string]: string | TranslationObject };

function getAllKeys(obj: TranslationObject, prefix = ""): Set<string> {
  const keys = new Set<string>();
  for (const key in obj) {
    const fullKey = prefix ? `${prefix}.${key}` : key;
    const value = obj[key];
    if (typeof value === "object" && value !== null) {
      const nestedKeys = getAllKeys(value as TranslationObject, fullKey);
      nestedKeys.forEach((k) => keys.add(k));
    } else {
      keys.add(fullKey);
    }
  }
  return keys;
}

function getSourceFiles(dir: string, fileList: string[] = []): string[] {
  const files = fs.readdirSync(dir);
  files.forEach((file) => {
    const filePath = path.join(dir, file);
    const stat = fs.statSync(filePath);
    if (stat.isDirectory()) {
      if (file !== "node_modules" && file !== ".git") {
        getSourceFiles(filePath, fileList);
      }
    } else {
      if (
        (file.endsWith(".vue") || file.endsWith(".ts") || file.endsWith(".js")) &&
        !file.endsWith(".d.ts") &&
        !file.includes("test") && // Avoid checking test files themselves
        !file.includes("spec")
      ) {
        fileList.push(filePath);
      }
    }
  });
  return fileList;
}

describe("i18n usage", () => {
  const definedKeys = getAllKeys(fr as TranslationObject);
  const srcDir = path.resolve(__dirname, "..");
  const files = getSourceFiles(srcDir);

  it("should have all used keys defined in fr.json", () => {
    const missingKeys: { file: string; key: string }[] = [];
    const usedKeys = new Set<string>();

    // Regex to capture t("key") or $t('key')
    // Matches: t("key"), t('key'), $t("key"), $t('key')
    // Also matches in template {{ t('key') }} or :label="t('key')"
    const regex = /\b(?:t|\$t)\s*\(\s*["']([^"']+)["']\s*\)/g;

    files.forEach((filePath) => {
      const content = fs.readFileSync(filePath, "utf-8");
      let match;
      while ((match = regex.exec(content)) !== null) {
        const key = match[1];
        usedKeys.add(key);
        // Basic check: if the key contains dynamic parts (e.g. ${...}), skipping might be safer,
        // but for now let's assume simple string literals as per user request.
        // If the key is not in defined keys, it's missing.
        if (!definedKeys.has(key)) {
          // Check if it's a dynamic key pattern we might want to ignore?
          // For now, report everything.
          missingKeys.push({
            file: path.relative(srcDir, filePath),
            key: key,
          });
        }
      }
    });

    if (missingKeys.length > 0) {
      const errorMessage = missingKeys.map((k) => `File: ${k.file} -> Key: ${k.key}`).join("\n");
      console.error("Missing Keys Found:\n" + errorMessage);
      expect(
        missingKeys,
        `Found ${missingKeys.length} missing translation keys:\n${errorMessage}`,
      ).toEqual([]);
    }
  });

  /**
   * Le miroir : aucune clé de fr.ts ne doit rester sans lecteur. Une clé
   * morte se traduit trois fois pour rien, et masque celles qui manquent.
   *
   * Une clé compte comme lue dès que son nom apparaît, entre guillemets,
   * quelque part dans les sources (src, scripts, functions) : `t("…")`,
   * `te("…")`, un `labelKey: "…"` passé plus loin à `t`, un tableau de clés.
   * Les familles atteintes par une clé construite (`t(\`zmanim.names.${key}\`)`)
   * sont listées ici par leur préfixe.
   */
  it("n'a aucune clé de fr.ts sans lecteur dans les sources", () => {
    const DYNAMIC_PREFIXES = [
      "admin.chiourim.filters.",
      "admin.chiourim.sort.",
      "admin.sessions.filters.",
      // Nous écrire : statuts et natures des messages (backoffice et /contact).
      "admin.support.filters.",
      "admin.support.kinds.",
      "admin.support.statuses.",
      "admin.support.tabs.",
      "admin.support.topics.filters.",
      // Statistics, by store, platform and source (AdminStatsPage).
      "admin.stats.platforms.",
      "admin.stats.stores.",
      "admin.stats.sources.",
      "support.statuses.",
      "support.kinds.",
      "support.thread.statusHelp.",
      // Le corpus d'un livre à rattacher à un cours (ChiourTexteField).
      "chiourim.texte.types.",
      // Les informations de l'équipe : leur nature, et les langues de leurs
      // traductions (voir services/announcements, AdminAnnouncementEditPage).
      "admin.announcements.filters.",
      "admin.announcements.kindHint.",
      "admin.announcements.lang.",
      "announcements.kinds.",
      // Codes d'erreur des services (useToast.errorFromException).
      "errors.",
      // Le formulaire de support : type de demande et contexte joint.
      "feedback.context.",
      "feedback.kinds.",
      // Le souhait de la fête en cours sur l'accueil (voir HolidayGreeting).
      "home.holiday.",
      "home.sidourNow.names.",
      "moderation.reasons.",
      "occasions.kinds.",
      // Mon parcours : les moments, les unités, les sedarim, les modèles
      // d'habitude et les options, nommés par leur clé (voir
      // composables/useParcoursViews et components/parcours).
      "home.edit.blocks.",
      "parcours.aliyot.ordinals.",
      "parcours.anchorKicker.",
      "parcours.anchorPoints.",
      "parcours.anchors.",
      "parcours.catchUp.options.",
      "parcours.catchUp.results.",
      "parcours.corpus.",
      "parcours.create.moments.",
      "parcours.create.partsTitle.",
      "parcours.create.rhythmNotes.",
      "parcours.create.anchorOpens.",
      "parcours.create.rhythms.",
      "parcours.cycles.",
      "parcours.day.during.",
      "parcours.ends.",
      "parcours.habits.",
      "parcours.habitAbout.",
      "parcours.kicker.",
      "parcours.lights.captions.",
      "parcours.lights.names.",
      "parcours.moments.",
      "parcours.pace.",
      "parcours.reminders.notify.titles.",
      "parcours.rhythms.",
      "parcours.sedarim.",
      "parcours.settings.rhythmValue.",
      "parcours.tefilot.",
      "parcours.units.",
      "parcours.volume.all.",
      "parcours.wall.legendItems.",
      "parcours.wall.status.",
      "parcours.weekdays.",
      // Le tutoriel de Mon parcours (composables/useParcoursTours).
      "tips.parcours.",
      "parcours.when.",
      "occasions.notify.",
      "occasions.reminders.",
      "occasions.when.",
      "profile.appearances.",
      "profile.fontsHebrew.",
      "profile.fontsLatin.",
      "profile.themes.",
      "seo.",
      "studio.form.",
      "textReading.autoScroll.speeds.",
      "textReading.fold.",
      "textReading.kotel.points.",
      "textReading.kotel.rose.",
      // Les langues d'une traduction, nommées par leur code (fr, en) : le
      // choix du menu de lecture et la phrase qui dit laquelle on montre.
      "textReading.translation.langs.",
      "textReading.translation.langAdj.",
      "textReading.zman.",
      // Les limites du 'hamets, dont le cadre construit les intitulés selon
      // que le 14 Nissan tombe un Chabbat ou non (voir ChametzTimes.vue).
      "zmanim.chametz.",
      // La raison pour laquelle l'avis suivi ne donne pas un horaire ici
      // aujourd'hui (voir services/zmanimService, ZmanimGap).
      "zmanim.gap.",
      "zmanim.hints.",
      "zmanim.names.",
      // Les deux avis du calcul des horaires (voir services/zmanimOpinions).
      "zmanim.opinions.ovadia.",
      "zmanim.opinions.posen.",
      "zmanim.periods.",
      "zmanim.tachanun.",
    ];

    const roots = ["src", "scripts", "functions/src"]
      .map((dir) => path.resolve(srcDir, "..", dir))
      .filter((dir) => fs.existsSync(dir));
    const sources = roots
      .flatMap((dir) => getSourceFiles(dir))
      .filter((file) => !file.includes(`${path.sep}locales${path.sep}`))
      .map((file) => fs.readFileSync(file, "utf-8"))
      .join("\n");
    const quoted = new Set<string>();
    for (const match of sources.matchAll(/["'`]([A-Za-z0-9_.]+)["'`]/g)) quoted.add(match[1]);

    const unused = [...definedKeys].filter(
      (key) => !quoted.has(key) && !DYNAMIC_PREFIXES.some((prefix) => key.startsWith(prefix)),
    );
    expect(unused, `clés de fr.ts sans lecteur :\n${unused.join("\n")}`).toEqual([]);
  });
});
