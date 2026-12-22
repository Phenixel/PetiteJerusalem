/**
 * Single source of truth for SEO content of statically-known pages.
 *
 * Petite Jérusalem is a Vue SPA: the served HTML body is an empty
 * `<div id="app"></div>`, so crawlers that don't run JavaScript (Bing, the AI
 * crawlers like GPTBot, ClaudeBot, PerplexityBot…) see no content at all. This
 * module holds the real, crawlable body content + per-page metadata + JSON-LD
 * for every page we want indexed.
 *
 * It is imported from TWO places so the markup never drifts:
 *  - `scripts/prerender-seo.mjs` (Node, via jiti) writes one static HTML file
 *    per route into `dist/` at build time, so that file already contains the
 *    body, so a non-JS crawler sees the full content.
 *  - `src/views/ContentPage.vue` renders the long-form landing pages
 *    (`/finir-le-chass`, `/partage-tehilim`) from the very same `bodyHtml`, so
 *    a human visitor and a crawler get identical content.
 *
 * Keep this module free of any browser- or Node-only API (no `window`, no
 * `localStorage`, no `node:*`): it must run in both environments.
 */

// Constantes d'identité du site : définies dans src/config/site.ts (module
// minuscule) pour que les vues qui n'ont besoin que de SITE_URL n'embarquent
// pas ce fichier de contenu (~94 kB) dans leur chunk. Ré-exportées ici pour
// le prerender et les consommateurs historiques.
import { SITE_URL, SITE_NAME, OG_IMAGE, LOGO_IMAGE, searchTitle } from "../config/site";
import { APPLE_APP_ID } from "../config/stores";
import { ZMANIM_GUIDE } from "./zmanimGuideStrings";
import { ogImageOf } from "./ogBanners";
import {
  DEFAULT_SEO_LOCALE,
  HREFLANG,
  alternatesOf,
  fileForPath,
  sectionPath,
  type SeoSection,
  HTML_DIR,
  HTML_LANG,
  OG_LOCALE,
  SEO_LOCALES,
  type Alternates,
  type SeoLocale,
} from "./seoLocales";

export { SITE_URL, SITE_NAME, OG_IMAGE, LOGO_IMAGE };

/** Escape a value so it is safe inside a double-quoted HTML attribute. */
export function escapeAttr(value: string): string {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export type SeoPage = {
  /** Output file inside `dist/` (served thanks to `cleanUrls: true`). */
  file: string;
  /** Route path, also used to build the canonical URL. */
  path: string;
  title: string;
  description: string;
  /** Overrides the default `index, follow` when set (e.g. `noindex, follow`). */
  robots?: string;
  /**
   * Crawlable HTML injected inside `<div id="app">…</div>`. For SPA pages it is
   * pre-paint content that Vue replaces on mount; for landing pages it is the
   * actual content `ContentPage.vue` renders, so the two always match.
   */
  bodyHtml: string;
  /** schema.org objects emitted as <script type="application/ld+json"> in <head>. */
  jsonLd?: Record<string, unknown>[];
  /** Sitemap hints. `false` keeps the page out of the sitemap (e.g. /login). */
  sitemap?: { priority: number; changefreq: string } | false;
  /** La langue de la page. Absente, c'est le français (les pages historiques). */
  locale?: SeoLocale;
  /**
   * Les chemins de la même page dans les autres langues. Ce sont eux qui
   * deviennent les `hreflang` du `<head>` et du sitemap : sans eux, un moteur
   * n'a aucun moyen de savoir que la version anglaise existe.
   */
  alternates?: Alternates;
  /**
   * Served by the `socialPreview` function, not by a static file: the page
   * lists data that only exists at runtime (the chiourim, in Firestore). The
   * build writes no file for it, so the hosting rewrite reaches the function
   * (a static file would win over it); the page stays in the sitemap, and
   * its title and description here are the ones the function serves
   * (functions/src/chiourimSeo.ts, a test checks they match).
   */
  servedByFunction?: true;
};

// ---- Shared HTML building blocks ---------------------------------------

export const breadcrumb = (items: { name: string; path: string }[]): Record<string, unknown> => ({
  "@context": "https://schema.org",
  "@type": "BreadcrumbList",
  itemListElement: items.map((it, i) => ({
    "@type": "ListItem",
    position: i + 1,
    name: it.name,
    item: `${SITE_URL}${it.path}`,
  })),
});

export const faqJsonLd = (faq: { q: string; a: string }[]): Record<string, unknown> => ({
  "@context": "https://schema.org",
  "@type": "FAQPage",
  mainEntity: faq.map((f) => ({
    "@type": "Question",
    name: f.q,
    acceptedAnswer: { "@type": "Answer", text: f.a },
  })),
});

/** Render a FAQ block both as visible HTML and (separately) as FAQPage JSON-LD. */
export const faqHtml = (faq: { q: string; a: string }[], heading: string): string => `
  <section class="seo-section" aria-labelledby="faq-title">
    <h2 id="faq-title">${heading}</h2>
    <dl>
      ${faq.map((f) => `<dt>${f.q}</dt>\n      <dd>${f.a}</dd>`).join("\n      ")}
    </dl>
  </section>`;

/**
 * Le pied de page interne, injecté dans chaque page statique : c'est lui qui
 * donne aux crawlers les liens du site depuis n'importe quelle page.
 *
 * Une version par langue : sur une page anglaise, un pied de page français
 * enverrait le visiteur (et le moteur) vers des adresses qu'il ne comprend
 * pas. Les sections non traduites (bibliothèque, chiourim) gardent leur unique
 * adresse, avec un libellé traduit.
 */
const FOOTER_STRINGS: Record<Locale, { links: [SeoSection | string, string][]; tagline: string }> =
  {
    fr: {
      links: [
        ["home", "Accueil"],
        ["/share-reading", "Partage de lectures"],
        ["/bibliotheque", "Bibliothèque"],
        ["/chiourim", "Chiourim"],
        ["finirLeChass", "Finir le Chass"],
        ["partageTehilim", "Partage de Tehilim"],
        ["/tehilim", "Tehilim par intention"],
        ["paracha", "Paracha de la semaine"],
        ["horaires", "Horaires de Chabbat"],
        ["calendrier", "Calendrier des fêtes"],
        ["zmanim", "Les zmanim expliqués"],
        ["aPropos", "À propos"],
        ["mentionsLegales", "Mentions légales"],
        ["conditions", "Conditions d'utilisation"],
        ["confidentialite", "Confidentialité"],
      ],
      tagline:
        "Petite Jérusalem : étudier et partager la Torah, ensemble. Gratuit, en français, en anglais et en hébreu.",
    },
    en: {
      links: [
        ["home", "Home"],
        ["/share-reading", "Shared readings"],
        ["/bibliotheque", "Library"],
        ["/chiourim", "Shiurim"],
        ["finirLeChass", "Finish the Shas"],
        ["partageTehilim", "Share Tehillim"],
        ["/tehilim", "Tehillim by intention"],
        ["paracha", "Parashat hashavua"],
        ["horaires", "Shabbat times"],
        ["calendrier", "Holiday calendar"],
        ["zmanim", "Zmanim explained"],
        ["aPropos", "About"],
        ["mentionsLegales", "Legal notice"],
        ["conditions", "Terms of use"],
        ["confidentialite", "Privacy"],
      ],
      tagline:
        "Petite Jérusalem: learning and sharing Torah, together. Free, in French, English and Hebrew.",
    },
    he: {
      links: [
        ["home", "דף הבית"],
        ["/share-reading", "קריאה משותפת"],
        ["/bibliotheque", "ספרייה"],
        ["/chiourim", "שיעורים"],
        ["finirLeChass", "לסיים את הש״ס"],
        ["partageTehilim", "חלוקת תהילים"],
        ["/tehilim", "תהילים לפי כוונה"],
        ["paracha", "פרשת השבוע"],
        ["horaires", "זמני שבת"],
        ["calendrier", "לוח החגים"],
        ["zmanim", "זמני היום ההלכתיים"],
        ["aPropos", "אודות"],
        ["mentionsLegales", "מידע משפטי"],
        ["conditions", "תנאי שימוש"],
        ["confidentialite", "פרטיות"],
      ],
      tagline: "פטיט ירושלים: ללמוד ולחלוק תורה, יחד. בחינם, בצרפתית, באנגלית ובעברית.",
    },
  };

/** Le pied de page d'une langue. */
export function footerHtml(locale: Locale = "fr"): string {
  const { links, tagline } = FOOTER_STRINGS[locale];
  const nav = links
    .map(([target, label]) => {
      const href = target.startsWith("/") ? target : sectionPath(target as SeoSection, locale);
      return `<a href="${href}">${label}</a>`;
    })
    .join("\n      ");
  return `
  <footer class="seo-footer" role="contentinfo">
    <nav aria-label="${locale === "he" ? "ניווט באתר" : locale === "en" ? "Site navigation" : "Navigation du site"}">
      ${nav}
    </nav>
    <p>${tagline}</p>
  </footer>`;
}

/** Le pied de page français, pour les consommateurs historiques et les tests. */
export const staticFooterHtml = footerHtml("fr");

// ---- Pages backed by an existing Vue view (static body = pre-paint) -----

/**
 * L'accueil anglais et hébreu (/en, /he).
 *
 * L'accueil français reste dans `appPages`, à la racine : c'est l'historique,
 * et le x-default. Les deux autres sont écrits ici, avec les liens de leur
 * langue quand la section est traduite, et les adresses uniques sinon
 * (bibliothèque, chiourim, partage de lectures).
 */
const HOME_STRINGS: Record<
  "en" | "he",
  { title: string; description: string; body: (l: Record<string, string>) => string }
> = {
  en: {
    title: "Petite Jérusalem | Learn and share Torah together, and finish the Shas",
    description:
      "A free platform to learn and share Torah together: split the Talmud to finish the Shas, read Tehillim together for a refuah shelemah or in someone's memory, and follow the progress through to the siyum.",
    body: (l) => `
  <main class="seo-article">
    <h1>Learning and sharing Torah, together</h1>
    <p class="seo-lead">
      Petite Jérusalem is a <strong>free</strong> platform for organising collective learning of
      Jewish texts. Split a text between several people, reserve your own portions and follow
      everyone's progress through to the siyum, wherever you are.
    </p>

    <section class="seo-section">
      <h2>What can you do here?</h2>
      <ul class="seo-cards">
        <li>
          <h3><a href="/share-reading">Shared readings</a></h3>
          <p>Create a session, pick a text (Talmud / Gemara, Tehillim, Mishnah, Tanakh) and split
          the portions between the participants.</p>
        </li>
        <li>
          <h3><a href="/bibliotheque">Library</a></h3>
          <p>Read Tehillim, Mishnah, Talmud and Tanakh online, in Hebrew with transliteration.</p>
        </li>
        <li>
          <h3><a href="/chiourim">Shiurim</a></h3>
          <p>Listen to Torah classes shared by the community, by rav or by topic.</p>
        </li>
        <li>
          <h3><a href="${l.horaires}">Shabbat times</a></h3>
          <p>Candle lighting and havdalah times for your city, all the
          <a href="${l.zmanim}">zmanim of the day</a> and the
          <a href="${l.calendrier}">Jewish holiday calendar</a> with its dates.</p>
        </li>
      </ul>
    </section>

    <section class="seo-section">
      <h2>Built for learning together</h2>
      <ul>
        <li><a href="${l.finirLeChass}">Finish the Shas together</a>: split the masechtot and dapim of the Talmud Bavli through to the siyum haShas.</li>
        <li><a href="${l.partageTehilim}">Share Tehillim</a>: split the 150 Psalms for a refuah shelemah, an iluy neshamah or for someone's success.</li>
        <li>Organise learning in someone's memory, for a hilula or for the success of an event.</li>
        <li><a href="${l.paracha}">The weekly parasha</a>, with its text and the times of that Shabbat.</li>
      </ul>
      <p><a class="seo-cta" href="/share-reading">Create a shared reading</a></p>
    </section>
  </main>`,
  },
  he: {
    title: "פטיט ירושלים | ללמוד ולחלוק תורה יחד, ולסיים את הש״ס",
    description:
      "פלטפורמה חינמית ללימוד ולחלוקת תורה יחד: חלוקת הש״ס לסיום משותף, קריאת תהילים לרפואה שלמה או לעילוי נשמה, ומעקב אחר ההתקדמות עד הסיום.",
    body: (l) => `
  <main class="seo-article">
    <h1>ללמוד ולחלוק תורה, יחד</h1>
    <p class="seo-lead">
      פטיט ירושלים היא פלטפורמה <strong>חינמית</strong> לארגון לימוד משותף של מקורות יהודיים.
      חלקו טקסט בין כמה אנשים, הזמינו את החלקים שלכם ועקבו אחר ההתקדמות של כולם עד הסיום, מכל
      מקום.
    </p>

    <section class="seo-section">
      <h2>מה אפשר לעשות כאן?</h2>
      <ul class="seo-cards">
        <li>
          <h3><a href="/share-reading">קריאה משותפת</a></h3>
          <p>פתחו מפגש, בחרו טקסט (תלמוד, תהילים, משנה, תנ״ך) וחלקו את החלקים בין המשתתפים.</p>
        </li>
        <li>
          <h3><a href="/bibliotheque">ספרייה</a></h3>
          <p>קראו תהילים, משנה, תלמוד ותנ״ך אונליין, בעברית ובתעתיק.</p>
        </li>
        <li>
          <h3><a href="/chiourim">שיעורים</a></h3>
          <p>האזינו לשיעורי תורה שהקהילה שיתפה, לפי רב או לפי נושא.</p>
        </li>
        <li>
          <h3><a href="${l.horaires}">זמני שבת</a></h3>
          <p>זמני הדלקת נרות וצאת השבת בעיר שלכם, כל <a href="${l.zmanim}">זמני היום</a>
          ו<a href="${l.calendrier}">לוח החגים</a> עם התאריכים.</p>
        </li>
      </ul>
    </section>

    <section class="seo-section">
      <h2>בנוי ללימוד משותף</h2>
      <ul>
        <li><a href="${l.finirLeChass}">לסיים את הש״ס יחד</a>: חלוקת המסכתות והדפים של התלמוד הבבלי עד סיום הש״ס.</li>
        <li><a href="${l.partageTehilim}">חלוקת תהילים</a>: חלוקת 150 הפרקים לרפואה שלמה, לעילוי נשמה או להצלחה.</li>
        <li>ארגון לימוד לעילוי נשמה, להילולא או להצלחת אירוע.</li>
        <li><a href="${l.paracha}">פרשת השבוע</a>, עם הטקסט שלה וזמני אותה שבת.</li>
      </ul>
      <p><a class="seo-cta" href="/share-reading">פתיחת מפגש קריאה משותפת</a></p>
    </section>
  </main>`,
  },
};

/** L'accueil anglais et hébreu, à leur adresse préfixée. */
const localizedHomePages: SeoPage[] = (["en", "he"] as const).map((locale) => {
  const s = HOME_STRINGS[locale];
  const path = sectionPath("home", locale);
  const links = Object.fromEntries(
    (
      ["horaires", "calendrier", "zmanim", "paracha", "finirLeChass", "partageTehilim"] as const
    ).map((section) => [section, sectionPath(section, locale)]),
  );
  return {
    file: fileForPath(path),
    path,
    locale,
    alternates: alternatesOf("home"),
    title: s.title,
    description: s.description,
    sitemap: { priority: 0.9, changefreq: "weekly" },
    bodyHtml: s.body(links),
    jsonLd: [
      {
        "@context": "https://schema.org",
        "@type": "WebApplication",
        name: SITE_NAME,
        url: `${SITE_URL}${path}`,
        applicationCategory: "LifestyleApplication",
        operatingSystem: "Web",
        inLanguage: locale,
        offers: { "@type": "Offer", price: "0", priceCurrency: "EUR" },
        description: s.description,
      },
    ],
  };
});

export const appPages: SeoPage[] = [
  {
    file: "index.html",
    path: "/",
    locale: "fr",
    // L'accueil existe dans les trois langues : il doit déclarer ses sœurs,
    // sinon /en et /he restent invisibles depuis la page la plus visitée.
    alternates: alternatesOf("home"),
    title: "Petite Jérusalem | Partager l'étude de la Torah et finir le Chass",
    description:
      "Plateforme gratuite pour étudier et partager la Torah à plusieurs : répartissez le Talmud pour finir le Chass, lisez les Tehilim à plusieurs pour une refoua chelema ou à la mémoire d'un proche, suivez la progression jusqu'au siyoum.",
    sitemap: { priority: 1.0, changefreq: "weekly" },
    bodyHtml: `
  <main class="seo-article">
    <h1>Étudier et partager la Torah, à plusieurs</h1>
    <p class="seo-lead">
      Petite Jérusalem est une plateforme <strong>gratuite</strong> pour organiser
      l'étude collective des textes juifs. Répartissez un texte entre plusieurs personnes, réservez
      vos passages et suivez la progression de tous jusqu'au siyoum, où que vous soyez.
    </p>

    <section class="seo-section">
      <h2>Que pouvez-vous faire ?</h2>
      <ul class="seo-cards">
        <li>
          <h3><a href="/share-reading">Partage de lectures</a></h3>
          <p>Créez une session, choisissez un texte (Talmud / Guemara, Tehilim, Michna, Tanakh) et
          répartissez les passages entre les participants.</p>
        </li>
        <li>
          <h3><a href="/bibliotheque">Bibliothèque</a></h3>
          <p>Lisez les Tehilim, la Michna, le Talmud et le Tanakh en ligne, en hébreu et en
          phonétique.</p>
        </li>
        <li>
          <h3><a href="/chiourim">Chiourim</a></h3>
          <p>Écoutez des cours et leçons de Torah partagés par la communauté, par rav ou par thème.</p>
        </li>
        <li>
          <h3><a href="/horaires">Horaires de Chabbat</a></h3>
          <p>L'heure d'allumage des bougies et de sortie de Chabbat pour votre ville, tous les
          <a href="/zmanim">zmanim du jour</a> et le
          <a href="/calendrier">calendrier des fêtes juives</a> avec leurs dates.</p>
        </li>
      </ul>
    </section>

    <section class="seo-section">
      <h2>Pensé pour vos limoud collectifs</h2>
      <ul>
        <li><a href="/finir-le-chass">Finir le Chass à plusieurs</a> : se répartir les massekhtot et les dapim du Talmud Bavli jusqu'au siyoum haShass.</li>
        <li><a href="/partage-tehilim">Chaîne de Tehilim</a> : répartir les 150 Psaumes pour une refoua chelema (guérison), un ilouï nechama (à la mémoire d'un défunt) ou une hatslakha.</li>
        <li>Organiser un limoud à la mémoire d'un proche, pour une hiloula ou pour la réussite d'un événement.</li>
      </ul>
      <p><a class="seo-cta" href="/share-reading">Créer une session de partage</a></p>
    </section>
  </main>`,
    jsonLd: [
      {
        "@context": "https://schema.org",
        "@type": "WebApplication",
        name: SITE_NAME,
        url: `${SITE_URL}/`,
        applicationCategory: "LifestyleApplication",
        operatingSystem: "Web",
        inLanguage: "fr-FR",
        offers: { "@type": "Offer", price: "0", priceCurrency: "EUR" },
        description:
          "Plateforme gratuite pour étudier et partager la Torah à plusieurs : se répartir le Talmud pour finir le Chass, lire les Tehilim à plusieurs, suivre la progression d'un limoud collectif.",
      },
    ],
  },
  {
    file: "share-reading.html",
    path: "/share-reading",
    title: "Partage de lectures : étudier la Torah à plusieurs | Petite Jérusalem",
    description:
      "Créez une session de partage : choisissez un texte (Talmud, Tehilim, Michna, Tanakh), répartissez les passages entre les participants, partagez le lien et suivez la progression du limoud jusqu'au siyoum.",
    sitemap: { priority: 0.9, changefreq: "daily" },
    bodyHtml: `
  <main class="seo-article">
    <h1>Partage de lectures : étudier la Torah à plusieurs</h1>
    <p class="seo-lead">
      Le partage de lectures permet de <strong>se répartir un texte entre plusieurs personnes</strong>
      pour le terminer ensemble : finir le Chass, lire un sefer Tehilim complet, étudier la Michna ou
      le Tanakh. Chacun réserve ses passages, les lit à son rythme, et tout le monde suit l'avancée
      commune.
    </p>

    <section class="seo-section">
      <h2>Comment ça marche</h2>
      <ol>
        <li>Créez une session et donnez-lui un nom (par exemple « Finir le Chass à la mémoire de… »).</li>
        <li>Choisissez le type de texte (Talmud / Guemara, Tehilim, Michna, Tanakh) et les parties à inclure.</li>
        <li>Partagez le lien (ou le QR code) avec votre communauté, votre famille ou vos amis.</li>
        <li>Chaque participant réserve les passages qu'il prend en charge, même sans compte.</li>
        <li>Suivez la progression en temps réel jusqu'à ce que le texte soit terminé : c'est le siyoum.</li>
      </ol>
      <p><a class="seo-cta" href="/share-reading/new-session">Créer une session</a></p>
    </section>

    <section class="seo-section">
      <h2>Exemples d'utilisation</h2>
      <ul>
        <li><a href="/finir-le-chass">Finir le Chass</a> (terminer le Talmud) à plusieurs.</li>
        <li><a href="/partage-tehilim">Partager les Tehilim</a> pour un malade (refoua chelema) ou à la mémoire d'un proche.</li>
        <li>Étudier la Parasha de la semaine en groupe.</li>
        <li>Préparer un siyoum pour une hiloula ou un événement familial.</li>
      </ul>
    </section>
  </main>`,
    jsonLd: [
      breadcrumb([
        { name: "Accueil", path: "/" },
        { name: "Partage de lectures", path: "/share-reading" },
      ]),
      {
        "@context": "https://schema.org",
        "@type": "HowTo",
        name: "Organiser un partage de lecture de Torah à plusieurs",
        inLanguage: "fr-FR",
        step: [
          {
            "@type": "HowToStep",
            name: "Créer une session",
            text: "Créez une session et nommez-la.",
          },
          {
            "@type": "HowToStep",
            name: "Choisir le texte",
            text: "Choisissez le texte (Talmud, Tehilim, Michna, Tanakh) et les parties.",
          },
          {
            "@type": "HowToStep",
            name: "Partager le lien",
            text: "Partagez le lien ou le QR code avec les participants.",
          },
          {
            "@type": "HowToStep",
            name: "Réserver les passages",
            text: "Chaque participant réserve les passages qu'il prend en charge.",
          },
          {
            "@type": "HowToStep",
            name: "Suivre la progression",
            text: "Suivez l'avancée jusqu'au siyoum.",
          },
        ],
      },
    ],
  },
  {
    file: "bibliotheque.html",
    path: "/bibliotheque",
    title: "Bibliothèque : Tehilim, Michna, Talmud et Tanakh | Petite Jérusalem",
    description:
      "Lisez et étudiez gratuitement les textes juifs en ligne : Tehilim (Psaumes), Michna, Talmud et Tanakh, en hébreu et en phonétique. Réservez vos passages et suivez vos lectures.",
    sitemap: { priority: 0.8, changefreq: "weekly" },
    bodyHtml: `
  <main class="seo-article">
    <h1>Bibliothèque : lire les textes de la Torah en ligne</h1>
    <p class="seo-lead">
      Accédez gratuitement aux grands corpus de l'étude juive, en hébreu et en phonétique, pour les
      lire seul ou les <a href="/share-reading">partager à plusieurs</a>.
    </p>
    <section class="seo-section">
      <h2>Les textes disponibles</h2>
      <ul>
        <li><strong><a href="/bibliotheque/tehilim">Tehilim</a></strong> (Psaumes) : les <a href="/bibliotheque/tehilim/1">150 chapitres</a> du livre de Tehilim, en hébreu et en phonétique.</li>
        <li><strong><a href="/bibliotheque/michna">Michna</a></strong> : les six ordres (sedarim) de la Michna, traité par traité.</li>
        <li><strong><a href="/bibliotheque/talmud">Talmud Bavli</a></strong> : les traités (massekhtot) du Talmud de Babylone.</li>
        <li><strong><a href="/bibliotheque/tanakh">Tanakh</a></strong> : la Torah paracha par paracha, les Neviim (Prophètes) et les Ketouvim (Écrits).</li>
        <li><strong><a href="/bibliotheque/moussar">Moussar</a></strong> : les dix portes de 'Hovot Halévavot, dont le <a href="/bibliotheque/moussar/chaar-habitahon">Chaar Habita'hon</a>, et le Pélé Yoets, sujet par sujet.</li>
        <li><strong><a href="/bibliotheque/halakha">Halakha</a></strong> : le Choulhan Aroukh loi par loi (dont les <a href="/bibliotheque/halakha/hilkhot-chabbat">Hilkhot Chabbat</a>), avec la Michna Broura, le Chakh et les autres commentaires séif par séif, et le Kitsour Choulhan Aroukh.</li>
      </ul>
      <p>Et la liturgie, à lire sur son écran, a sa page : le <a href="/sidour">Sidour</a>, avec les prières
      de la semaine, les brahot (dont le <a href="/bibliotheque/brahot/birkat-hamazon">Birkat Hamazon</a>)
      et les textes des fêtes (dont les <a href="/bibliotheque/moadim/slihot">Sli'hot</a>).</p>
      <p>Envie d'avancer en groupe ? Lancez un <a href="/share-reading">partage de lectures</a> ou
      organisez de quoi <a href="/finir-le-chass">finir le Chass</a> ensemble.</p>
    </section>
  </main>`,
    jsonLd: [
      breadcrumb([
        { name: "Accueil", path: "/" },
        { name: "Bibliothèque", path: "/bibliotheque" },
      ]),
      {
        "@context": "https://schema.org",
        "@type": "ItemList",
        name: "Textes disponibles à l'étude",
        itemListElement: (
          [
            ["Tehilim", "/bibliotheque/tehilim"],
            ["Michna", "/bibliotheque/michna"],
            ["Talmud Bavli", "/bibliotheque/talmud"],
            ["Tanakh", "/bibliotheque/tanakh"],
            ["Moussar", "/bibliotheque/moussar"],
            ["Halakha", "/bibliotheque/halakha"],
            ["Sidour", "/sidour"],
          ] as const
        ).map(([n, path], i) => ({
          "@type": "ListItem",
          position: i + 1,
          name: n,
          url: `${SITE_URL}${path}`,
        })),
      },
    ],
  },
  {
    file: "chiourim.html",
    path: "/chiourim",
    servedByFunction: true,
    title: "Chiourim : cours et leçons de Torah à écouter | Petite Jérusalem",
    description:
      "Écoutez des chiourim : cours et leçons de Torah partagés par la communauté. Trouvez un cours par thème ou par rav et apprenez à votre rythme, gratuitement.",
    sitemap: { priority: 0.8, changefreq: "weekly" },
    bodyHtml: `
  <main class="seo-article">
    <h1>Chiourim : cours et leçons de Torah</h1>
    <p class="seo-lead">
      Écoutez des <strong>chiourim</strong>, des cours de Torah partagés par la communauté. Parcourez
      les leçons par rav ou par thème et apprenez à votre rythme.
    </p>
    <section class="seo-section">
      <p>Vous préférez étudier un texte vous-même ? Lisez les sources en
      <a href="/bibliotheque">bibliothèque</a> ou lancez un <a href="/share-reading">partage de lectures</a>
      avec votre communauté.</p>
    </section>
  </main>`,
    jsonLd: [
      breadcrumb([
        { name: "Accueil", path: "/" },
        { name: "Chiourim", path: "/chiourim" },
      ]),
    ],
  },
  {
    file: "login.html",
    path: "/login",
    title: "Connexion | Petite Jérusalem",
    description:
      "Connectez-vous pour créer des sessions de partage de lectures, réserver des textes et suivre vos études.",
    robots: "noindex, follow",
    sitemap: false,
    bodyHtml: `
  <main class="seo-article">
    <h1>Connexion à Petite Jérusalem</h1>
    <p>Connectez-vous pour créer des sessions de partage de lectures, réserver des textes et suivre
    vos études.</p>
  </main>`,
  },
];

// ---- Long-form landing pages (rendered by ContentPage.vue) --------------

const finirLeChassFaq = [
  {
    q: "Comment finir le Chass à plusieurs ?",
    a: "Créez une session de partage sur Petite Jérusalem, choisissez le Talmud et les traités à étudier, puis partagez le lien. Chaque participant réserve les dapim qu'il prend en charge ; le texte est terminé quand tous les passages ont été lus : c'est le siyoum haShass.",
  },
  {
    q: "Combien de personnes faut-il pour terminer le Talmud ?",
    a: "Il n'y a pas de minimum : à deux comme à plusieurs centaines. Plus il y a de participants, plus chacun a peu de passages à lire et plus le Chass se termine vite.",
  },
  {
    q: "Peut-on dédier l'étude à la mémoire d'un proche ?",
    a: "Oui. Beaucoup organisent un limoud pour un ilouï nechama (élévation de l'âme d'un défunt), une refoua chelema (guérison d'un malade) ou une hatslakha. Indiquez la dédicace dans le nom et la description de la session.",
  },
  {
    q: "Est-ce gratuit ?",
    a: "Oui, Petite Jérusalem est entièrement gratuit, et l'on peut participer même sans créer de compte.",
  },
];

const partageTehilimFaq = [
  {
    q: "Comment créer une chaîne de Tehilim ?",
    a: "Créez une session de type Tehilim sur Petite Jérusalem, sélectionnez les chapitres, puis partagez le lien (WhatsApp, courriel, QR code). Chacun réserve les Tehilim qu'il lit ; le sefer complet (150 chapitres) se termine bien plus vite à plusieurs, et la chaîne peut être relancée autant de fois qu'on veut.",
  },
  {
    q: "Peut-on lire les Tehilim pour un malade ?",
    a: "Oui. Le partage de Tehilim est souvent organisé pour une refoua chelema (guérison). Vous pouvez préciser le nom de la personne et l'intention dans la description de la session.",
  },
  {
    q: "Et à la mémoire d'un défunt ?",
    a: "Le partage de Tehilim convient aussi pour un ilouï nechama, à la mémoire d'un proche, notamment pour une hiloula ou un anniversaire de décès.",
  },
  {
    q: "Faut-il un compte pour participer ?",
    a: "Non, on peut réserver et lire des Tehilim en tant qu'invité. Créer un compte gratuit permet de retrouver ses lectures et de suivre sa progression.",
  },
];

export type Locale = "fr" | "en" | "he";

export type LandingLocaleContent = {
  title: string;
  description: string;
  bodyHtml: string;
  jsonLd?: Record<string, unknown>[];
};

export type LandingPage = {
  /** La section, qui donne son segment d'URL dans chaque langue. */
  section: SeoSection;
  sitemap?: { priority: number; changefreq: string } | false;
  /** Le chemin de la page dans chaque langue (`/en/finish-the-shas`…). */
  paths: Record<Locale, string>;
  /** Same content in every supported language, picked at runtime by ContentPage. */
  locales: Record<Locale, LandingLocaleContent>;
};

/**
 * Une page d'atterrissage, dans les trois langues, chacune à son adresse.
 *
 * Le contenu est bâti avec le chemin de sa propre langue : le fil d'Ariane et
 * le JSON-LD d'une page anglaise doivent pointer vers l'URL anglaise, pas vers
 * la française.
 */
function landingPage<S>(
  section: SeoSection,
  sitemap: LandingPage["sitemap"],
  strings: Record<Locale, S>,
  build: (path: string, s: S) => LandingLocaleContent,
): LandingPage {
  const paths = Object.fromEntries(
    SEO_LOCALES.map((locale) => [locale, sectionPath(section, locale)]),
  ) as Record<Locale, string>;
  const locales = Object.fromEntries(
    SEO_LOCALES.map((locale) => [locale, build(paths[locale], strings[locale])]),
  ) as Record<Locale, LandingLocaleContent>;
  return { section, sitemap, paths, locales };
}

/** Localized strings for one landing page; the HTML structure is shared across languages. */
type LandingStrings = {
  lang: string; // BCP-47 tag for JSON-LD inLanguage
  title: string;
  description: string;
  h1: string;
  lead: string;
  whyTitle: string;
  whyIntro?: string;
  why: string[];
  howTitle: string;
  how: string[];
  cta: string;
  faqHeading: string;
  faq: { q: string; a: string }[];
  breadcrumbHome: string;
  breadcrumbName: string;
  articleHeadline: string;
};

/** Build one locale's content from its strings; the markup is identical across languages. */
function buildLanding(path: string, s: LandingStrings): LandingLocaleContent {
  const bodyHtml = `
  <main class="seo-article">
    <h1>${s.h1}</h1>
    <p class="seo-lead">${s.lead}</p>

    <section class="seo-section">
      <h2>${s.whyTitle}</h2>
      ${s.whyIntro ? `<p>${s.whyIntro}</p>` : ""}
      <ul>
        ${s.why.map((li) => `<li>${li}</li>`).join("\n        ")}
      </ul>
    </section>

    <section class="seo-section">
      <h2>${s.howTitle}</h2>
      <ol>
        ${s.how.map((li) => `<li>${li}</li>`).join("\n        ")}
      </ol>
      <p><a class="seo-cta" href="/share-reading/new-session">${s.cta}</a></p>
    </section>

    ${faqHtml(s.faq, s.faqHeading)}
  </main>`;

  return {
    title: s.title,
    description: s.description,
    bodyHtml,
    jsonLd: [
      breadcrumb([
        { name: s.breadcrumbHome, path: "/" },
        { name: s.breadcrumbName, path },
      ]),
      {
        "@context": "https://schema.org",
        "@type": "Article",
        headline: s.articleHeadline,
        inLanguage: s.lang,
        author: { "@type": "Organization", name: SITE_NAME },
        publisher: {
          "@type": "Organization",
          name: SITE_NAME,
          logo: { "@type": "ImageObject", url: LOGO_IMAGE },
        },
      },
      faqJsonLd(s.faq),
    ],
  };
}

// ---- Legal / policy pages: simple heading + rich-text sections ----------

type LegalSection = { heading: string; html: string };

type LegalStrings = {
  lang: string; // BCP-47 tag for JSON-LD inLanguage
  title: string;
  description: string;
  h1: string;
  /** "Last updated" line; omitted on pages where it makes no sense (e.g. à propos). */
  updated?: string;
  intro: string;
  sections: LegalSection[];
  breadcrumbHome: string;
  breadcrumbName: string;
};

/** Build one locale's content for a policy page (no FAQ/why/how structure, just sections). */
function buildLegal(path: string, s: LegalStrings): LandingLocaleContent {
  const bodyHtml = `
  <main class="seo-article legal-page">
    <h1>${s.h1}</h1>
    <p class="seo-lead">${s.intro}</p>
    ${s.updated ? `<p class="legal-updated"><em>${s.updated}</em></p>` : ""}
    ${s.sections
      .map(
        (sec) =>
          `<section class="seo-section">\n      <h2>${sec.heading}</h2>\n      ${sec.html}\n    </section>`,
      )
      .join("\n    ")}
  </main>`;

  return {
    title: s.title,
    description: s.description,
    bodyHtml,
    jsonLd: [
      breadcrumb([
        { name: s.breadcrumbHome, path: "/" },
        { name: s.breadcrumbName, path },
      ]),
    ],
  };
}

// ---- confidentialite: localized strings ----
//
// Facts reflected here (kept in sync with the actual code, see
// src/services/authService.ts, userPreferencesService.ts, reservationService.ts,
// firestore.rules): Firebase Auth (email/password, Google, Apple) is the only
// account data; userPreferences/{uid} holds theme/fonts/reading progress/FCM
// tokens/reminder settings and is deleted on account deletion (deleteAccount());
// shared reading sessions are public, with the display names of their readers;
// a guest's email is kept apart, read by the creator of the session and the
// admin only (docs/chaines-reservations.md); the names of the perpetual chain
// are public, their author is not shown (docs/chaine-perpetuelle.md);
// audience measurement is PostHog (EU cloud), loaded only after opt-in consent
// (ConsentBanner / analyticsService), with session replay inputs masked, and
// reached through PostHog's managed proxy on e.petite-jerusalem.fr (Cloudflare,
// see POSTHOG_HOST); no ad tracker anywhere. Since 4.0.0 every reminder is a
// local notification: no version sends a position anymore, and what older ones
// left in userPreferences is erased by parcoursReminderService. PostHog still
// infers an approximate city from the connection (GeoIP), and discards the IP.
// The store forms and the iOS privacy manifest (scripts/setup-ios.mjs) declare
// the same list: see "App privacy" in docs/ios-release-plan.md.

const PRIVACY_FR: LegalStrings = {
  lang: "fr-FR",
  title: "Politique de confidentialité | Petite Jérusalem",
  description:
    "Quelles données Petite Jérusalem collecte, pourquoi, et comment les supprimer. Compte facultatif, aucune publicité, mesure d'audience soumise à votre accord.",
  h1: "Politique de confidentialité",
  intro:
    "Cette page explique quelles données Petite Jérusalem collecte, pourquoi, et comment les gérer ou les supprimer.",
  updated: "Dernière mise à jour : 22 décembre 2026",
  sections: [
    {
      heading: "Qui est responsable de vos données ?",
      html: `<p>Petite Jérusalem est un projet indépendant édité par Phenixel. Pour toute question sur vos données, écrivez à <a href="mailto:contact@phenixel.fr">contact@phenixel.fr</a>.</p>`,
    },
    {
      heading: "Peut-on utiliser Petite Jérusalem sans compte ?",
      html: `<p>Oui. La lecture des textes, la bibliothèque et le téléchargement hors ligne sont accessibles sans créer de compte. Un compte gratuit (email/mot de passe, Google ou Apple) sert uniquement à retrouver ses préférences, sa progression de lecture et à recevoir un rappel de lecture quotidien.</p>`,
    },
    {
      heading: "Quelles données sont collectées ?",
      html: `<ul>
        <li><strong>Si vous créez un compte</strong> : adresse email et nom affiché, fournis par vous ou par Google/Apple lors de la connexion.</li>
        <li><strong>Préférences et progression</strong> : thème, polices choisies, liste et progression de vos lectures quotidiennes.</li>
        <li><strong>Notifications</strong> : si vous les acceptez, un identifiant technique (jeton) de votre appareil, pour les informations de l'équipe et les réponses à vos messages. Les rappels (lecture, horaires, Chabbat) sont programmés sur votre téléphone, sans passer par un serveur. Avant la version 4.0 de l'application, le rappel de lecture était envoyé par notre serveur : il enregistrait les heures choisies, la langue et, pour le rappel d'avant-chkia, votre position arrondie au dixième de degré (environ 11 km) et votre fuseau horaire. Cette position est effacée du serveur quand le rappel passe sur votre téléphone, à l'ouverture d'une version récente.</li>
        <li><strong>Messages à l'équipe</strong> : ce que vous nous écrivez depuis le site ou l'application, la page et la version d'où vous écrivez et, si vous le laissez, un email ou un numéro de téléphone pour vous répondre.</li>
        <li><strong>Partage de lecture</strong> : si vous créez ou rejoignez une session partagée (Talmud, Tehilim…), le nom que vous indiquez et les passages que vous réservez sont publics : les sessions en cours sont listées sur le site. Si vous participez sans compte et laissez un email, seule la personne qui a créé la session peut le lire, pour vous joindre au sujet de vos lectures (et l'équipe, qui administre le service). Un compte ouvert ensuite avec ce même email, une fois vérifié, retrouve ainsi vos réservations.</li>
        <li><strong>Chaîne perpétuelle de Tehilim</strong> : le nom que vous confiez (prénom, prénom de la mère, intention et, pour un défunt, la date hébraïque du décès si vous l'indiquez) est public : il s'affiche sur la page de la chaîne et à qui y lit un Tehilim. Le vôtre n'apparaît pas à côté. Vous pouvez le corriger ou le retirer à tout moment ; ne confiez le nom d'un proche qu'avec son accord ou celui de sa famille.</li>
        <li><strong>Horaires (zmanim)</strong> : si vous demandez les horaires de votre position, vos coordonnées sont enregistrées dans le stockage local de votre appareil pour le calcul, qui se fait entièrement hors ligne. Elles ne sont envoyées nulle part ; choisir une ville dans la liste les remplace.</li>
      </ul>
      <p>Nous ne collectons aucune donnée à des fins publicitaires et n'utilisons aucun traceur publicitaire.</p>`,
    },
    {
      heading: "Mesure d'audience et cookies",
      html: `<p>Avec votre accord (bannière affichée à la première visite), nous utilisons PostHog pour comprendre comment l'application est utilisée et corriger ses bugs : pages vues, interactions, erreurs techniques, et enregistrements de session dans lesquels tout ce que vous tapez est masqué. Ces données passent par une adresse de notre domaine (e.petite-jerusalem.fr), que Cloudflare relaie vers PostHog, et sont hébergées dans l'Union européenne. PostHog déduit de votre connexion une ville approximative, sans conserver l'adresse IP. Si vous êtes connecté à votre compte, ces données y sont rattachées.</p>
      <p>Tant que vous n'avez pas accepté, aucun cookie ni traceur de mesure d'audience n'est déposé. Vous pouvez retirer ou donner votre accord à tout moment via le lien « Gérer les cookies » en bas de page (ou, dans l'application, depuis l'onglet Profil, qui s'appelle Réglages sans compte).</p>`,
    },
    {
      heading: "Où sont hébergées ces données ?",
      html: `<p>Petite Jérusalem utilise Firebase (Google) comme sous-traitant technique : authentification, base de données (Firestore), fonctions serveur et hébergement du site. Les données sont hébergées sur l'infrastructure Google (principalement aux États-Unis). Google agit uniquement en tant que prestataire technique et n'utilise pas ces données à ses propres fins. Les données de mesure d'audience sont traitées par PostHog et hébergées dans l'Union européenne ; Cloudflare, sous-traitant de PostHog, les achemine et peut les faire transiter par un serveur situé hors de l'Union.</p>`,
    },
    {
      heading: "Pourquoi ces données sont-elles utilisées ?",
      html: `<ul>
        <li>vous authentifier et sécuriser votre compte ;</li>
        <li>personnaliser votre expérience de lecture (thème, police, progression) ;</li>
        <li>vous envoyer, si vous les activez, vos rappels de lecture ;</li>
        <li>faire fonctionner le partage de lecture entre participants.</li>
      </ul>`,
    },
    {
      heading: "Combien de temps sont-elles conservées ?",
      html: `<p>Vos préférences et votre progression sont conservées tant que votre compte existe. Si vous supprimez votre compte (Profil → Sécurité), votre compte d'authentification <strong>et</strong> vos préférences (thème, progression, tokens de notification) sont supprimés immédiatement. Les noms que vous avez confiés à la chaîne perpétuelle et vos messages à l'équipe le sont aussi. Les sessions de lecture partagée que vous avez créées, et ce que vous avez lu dans celles des autres, restent visibles, car d'autres y lisent : notre serveur en retire ensuite votre nom et votre email.</p>
      <p>Pour finir ce nettoyage, le serveur garde l'identifiant technique de votre compte, en général moins de trois heures, le temps d'un second passage qui efface ce qu'un appareil encore connecté aurait réécrit. Il garde aussi une empreinte de votre adresse email, si vous l'aviez confirmée : un code qui permet de la reconnaître sans l'écrire, effacé dès que le premier passage est allé au bout. Si un passage échoue, il est refait, et ce dont il a besoin est gardé jusqu'à ce qu'il réussisse.</p>
      <p>L'email laissé par un invité est supprimé au plus tard avec la session, ou avec le compte qui en a confirmé l'adresse.</p>`,
    },
    {
      heading: "Vos droits",
      html: `<p>Conformément au RGPD, vous disposez d'un droit d'accès, de rectification, de suppression et d'opposition sur vos données. Vous pouvez :</p>
      <ul>
        <li>supprimer votre compte et vos données à tout moment depuis Profil → Sécurité ;</li>
        <li>nous écrire à <a href="mailto:contact@phenixel.fr">contact@phenixel.fr</a> pour toute autre demande ;</li>
        <li>introduire une réclamation auprès de la CNIL (cnil.fr) ou de l'autorité de protection des données compétente.</li>
      </ul>`,
    },
    {
      heading: "Sécurité",
      html: `<p>Les échanges avec l'application sont chiffrés (HTTPS/TLS). L'accès à vos données dans la base est restreint par des règles techniques : seul votre compte peut lire ou modifier vos propres préférences.</p>`,
    },
    {
      heading: "Mineurs",
      html: `<p>Petite Jérusalem est une application à contenu religieux et éducatif adaptée à tous les publics. Elle ne collecte pas sciemment de données visant spécifiquement des enfants en dehors du fonctionnement normal d'un compte familial.</p>`,
    },
    {
      heading: "Modifications de cette politique",
      html: `<p>Cette politique peut évoluer avec l'application. La date de dernière mise à jour est indiquée en haut de cette page.</p>`,
    },
  ],
  breadcrumbHome: "Accueil",
  breadcrumbName: "Confidentialité",
};

const PRIVACY_EN: LegalStrings = {
  lang: "en-US",
  title: "Privacy Policy | Petite Jérusalem",
  description:
    "What data Petite Jérusalem collects, why, and how to delete it. Optional account, no ads, analytics only with your consent.",
  h1: "Privacy Policy",
  intro:
    "This page explains what data Petite Jérusalem collects, why, and how to manage or delete it.",
  updated: "Last updated: December 22, 2026",
  sections: [
    {
      heading: "Who is responsible for your data?",
      html: `<p>Petite Jérusalem is an independent project run by Phenixel. For any question about your data, write to <a href="mailto:contact@phenixel.fr">contact@phenixel.fr</a>.</p>`,
    },
    {
      heading: "Can I use Petite Jérusalem without an account?",
      html: `<p>Yes. Reading texts, browsing the library, and offline downloads are all available without creating an account. A free account (email/password, Google, or Apple) is only needed to keep your preferences, reading progress, and receive a daily reading reminder.</p>`,
    },
    {
      heading: "What data is collected?",
      html: `<ul>
        <li><strong>If you create an account</strong>: your email address and display name, provided by you or by Google/Apple when you sign in.</li>
        <li><strong>Preferences and progress</strong>: theme, chosen fonts, your daily reading list and progress.</li>
        <li><strong>Notifications</strong>: if you accept them, a technical device token, for the team's announcements and the replies to your messages. Reminders (reading, zmanim, Shabbat) are scheduled on your phone, without going through a server. Before version 4.0 of the app, the reading reminder was sent by our server: it stored the times you chose, the language and, for the before-shkia reminder, your location rounded to a tenth of a degree (about 11 km) and your time zone. That location is erased from the server when the reminder moves to your phone, as you open a recent version.</li>
        <li><strong>Messages to the team</strong>: what you write to us from the site or the app, the page and version you write from and, if you leave one, an email or a phone number to reply to you.</li>
        <li><strong>Shared reading</strong>: if you create or join a shared session (Talmud, Tehilim…), the name you provide and the passages you reserve are public: ongoing sessions are listed on the site. If you take part without an account and leave an email, only the person who created the session can read it, to reach you about your readings (and the team, which runs the service). An account opened later with that same email, once verified, finds your reservations that way.</li>
        <li><strong>Perpetual Tehilim chain</strong>: the name you entrust (first name, mother's first name, intention and, for someone who has passed away, the Hebrew date of death if you give it) is public: it shows on the page of the chain and to whoever reads a Tehilim there. Your own name does not appear beside it. You can correct or remove it at any time; only entrust a relative's name with their agreement or their family's.</li>
        <li><strong>Zmanim</strong>: if you ask for the times of your location, your coordinates are saved in your device's local storage for the computation, which happens entirely offline. They are never sent anywhere; picking a city from the list replaces them.</li>
      </ul>
      <p>We do not collect any data for advertising purposes and do not use any ad trackers.</p>`,
    },
    {
      heading: "Analytics and cookies",
      html: `<p>With your consent (a banner is shown on your first visit), we use PostHog to understand how the app is used and fix its bugs: page views, interactions, technical errors, and session recordings in which everything you type is masked. This data goes through an address of our own domain (e.petite-jerusalem.fr), which Cloudflare relays to PostHog, and is hosted in the European Union. PostHog infers an approximate city from your connection, without keeping the IP address. If you are signed in, this data is tied to your account.</p>
      <p>Until you accept, no analytics cookie or tracker is set. You can withdraw or give your consent at any time via the "Manage cookies" link at the bottom of the page (or, in the app, from the Profile tab, called Settings without an account).</p>`,
    },
    {
      heading: "Where is this data hosted?",
      html: `<p>Petite Jérusalem uses Firebase (Google) as its technical processor: authentication, database (Firestore), server functions, and site hosting. Data is hosted on Google's infrastructure (primarily in the United States). Google acts solely as a technical provider and does not use this data for its own purposes. Analytics data is processed by PostHog and hosted in the European Union; Cloudflare, a processor of PostHog, carries it and may route it through a server outside the Union.</p>`,
    },
    {
      heading: "Why is this data used?",
      html: `<ul>
        <li>to authenticate you and secure your account;</li>
        <li>to personalize your reading experience (theme, font, progress);</li>
        <li>to send you your reading reminders, if you enable them;</li>
        <li>to power shared reading between participants.</li>
      </ul>`,
    },
    {
      heading: "How long is it kept?",
      html: `<p>Your preferences and progress are kept for as long as your account exists. If you delete your account (Profile → Security), both your authentication account <strong>and</strong> your preferences (theme, progress, notification tokens) are deleted immediately. So are the names you entrusted to the perpetual chain and your messages to the team. Shared reading sessions you created, and what you read in those of others, remain visible, because others read in them: our server then takes your name and your email out of them.</p>
      <p>To finish this cleanup, the server keeps the technical identifier of your account, usually for less than three hours, for a second pass that erases what a device still signed in may have written again. It also keeps a fingerprint of your email address, if you had confirmed it: a code that lets it recognise the address without writing it down, erased as soon as the first pass is complete. If a pass fails, it is done again, and what it needs is kept until it succeeds.</p>
      <p>The email left by a guest is deleted with the session at the latest, or with the account that confirmed the address.</p>`,
    },
    {
      heading: "Your rights",
      html: `<p>Under GDPR, you have the right to access, rectify, delete, and object to the processing of your data. You can:</p>
      <ul>
        <li>delete your account and data at any time from Profile → Security;</li>
        <li>write to us at <a href="mailto:contact@phenixel.fr">contact@phenixel.fr</a> for any other request;</li>
        <li>file a complaint with the CNIL (cnil.fr) or your local data protection authority.</li>
      </ul>`,
    },
    {
      heading: "Security",
      html: `<p>All communication with the app is encrypted (HTTPS/TLS). Access to your data in the database is technically restricted: only your account can read or modify your own preferences.</p>`,
    },
    {
      heading: "Minors",
      html: `<p>Petite Jérusalem is a religious and educational app suitable for all audiences. It does not knowingly collect data specifically targeting children beyond the normal operation of a family account.</p>`,
    },
    {
      heading: "Changes to this policy",
      html: `<p>This policy may evolve along with the app. The last update date is shown at the top of this page.</p>`,
    },
  ],
  breadcrumbHome: "Home",
  breadcrumbName: "Privacy",
};

const PRIVACY_HE: LegalStrings = {
  lang: "he-IL",
  title: "מדיניות פרטיות | פטיט ירושלים",
  description:
    "אילו נתונים פטיט ירושלים אוספת, מדוע וכיצד למחוק אותם. חשבון אופציונלי, ללא פרסומות, מדידת שימוש רק בהסכמתכם.",
  h1: "מדיניות פרטיות",
  intro: "עמוד זה מסביר אילו נתונים פטיט ירושלים אוספת, מדוע, וכיצד לנהל או למחוק אותם.",
  updated: "עודכן לאחרונה: 22 בדצמבר 2026",
  sections: [
    {
      heading: "מי אחראי על הנתונים שלך?",
      html: `<p>פטיט ירושלים הוא פרויקט עצמאי המנוהל על ידי Phenixel. לכל שאלה בנוגע לנתונים שלך, כתבו אל <a href="mailto:contact@phenixel.fr">contact@phenixel.fr</a>.</p>`,
    },
    {
      heading: "האם אפשר להשתמש בפטיט ירושלים בלי חשבון?",
      html: `<p>כן. קריאת הטקסטים, עיון בספרייה והורדה לשימוש לא מקוון זמינים ללא יצירת חשבון. חשבון חינמי (אימייל/סיסמה, Google או Apple) נדרש רק כדי לשמור את ההעדפות שלך, את התקדמות הקריאה ולקבל תזכורת קריאה יומית.</p>`,
    },
    {
      heading: "אילו נתונים נאספים?",
      html: `<ul>
        <li><strong>אם אתם יוצרים חשבון</strong>: כתובת האימייל והשם המוצג שלכם, שסופקו על ידכם או על ידי Google/Apple בעת ההתחברות.</li>
        <li><strong>העדפות והתקדמות</strong>: ערכת נושא, גופנים שנבחרו, רשימת הקריאה היומית וההתקדמות בה.</li>
        <li><strong>התראות</strong>: אם תאשרו אותן, אסימון מכשיר טכני, עבור עדכוני הצוות והתשובות להודעות שלכם. התזכורות (קריאה, זמני היום, שבת) נקבעות בטלפון שלכם, בלי לעבור דרך שרת. לפני גרסה 4.0 של האפליקציה נשלחה תזכורת הקריאה מהשרת שלנו: הוא שמר את השעות שבחרתם, את השפה, ובתזכורת טרום-השקיעה גם את מיקומכם מעוגל לעשירית מעלה (כ-11 ק״מ) ואת אזור הזמן שלכם. מיקום זה נמחק מהשרת כשהתזכורת עוברת לטלפון שלכם, בפתיחת גרסה עדכנית.</li>
        <li><strong>הודעות לצוות</strong>: מה שתכתבו לנו מהאתר או מהאפליקציה, העמוד והגרסה שמהם כתבתם, וגם כתובת אימייל או מספר טלפון לצורך מענה, אם תשאירו אותם.</li>
        <li><strong>שיתוף קריאה</strong>: אם תיצרו או תצטרפו לפגישת קריאה משותפת (תלמוד, תהילים...), השם שתמסרו והקטעים שתזמינו גלויים לכול: הפגישות הפעילות מופיעות באתר. אם תשתתפו ללא חשבון ותשאירו אימייל, רק מי שיצר את הפגישה יכול לקרוא אותו, כדי ליצור אתכם קשר בנוגע לקריאות שלכם (וכן הצוות, המפעיל את השירות). חשבון שייפתח בהמשך עם אותו אימייל, לאחר אימותו, ימצא כך את ההזמנות שלכם.</li>
        <li><strong>שרשרת התהילים התמידית</strong>: השם שתמסרו (שם פרטי, שם האם, הכוונה, ולנפטר גם התאריך העברי של הפטירה אם תציינו אותו) גלוי לכול: הוא מופיע בעמוד השרשרת ולמי שקורא בה תהילים. השם שלכם אינו מופיע לצידו. אפשר לתקן או להסיר אותו בכל עת; מסרו שם של קרוב רק בהסכמתו או בהסכמת משפחתו.</li>
        <li><strong>זמני היום</strong>: אם תבקשו את הזמנים למיקומכם, הקואורדינטות נשמרות באחסון המקומי של המכשיר לצורך החישוב, המתבצע כולו ללא חיבור לאינטרנט. הן אינן נשלחות לשום מקום; בחירת עיר מהרשימה מחליפה אותן.</li>
      </ul>
      <p>איננו אוספים נתונים לצרכי פרסום ואיננו משתמשים בעוקבים פרסומיים.</p>`,
    },
    {
      heading: "מדידת שימוש ועוגיות",
      html: `<p>בהסכמתכם (באנר המוצג בביקור הראשון), אנו משתמשים ב-PostHog כדי להבין כיצד נעשה שימוש באפליקציה ולתקן תקלות: צפיות בעמודים, אינטראקציות, שגיאות טכניות והקלטות שימוש שבהן כל מה שאתם מקלידים מוסתר. נתונים אלה עוברים דרך כתובת בדומיין שלנו (e.petite-jerusalem.fr), ש-Cloudflare מעבירה אל PostHog, ומאוחסנים באיחוד האירופי. PostHog מסיקה מהחיבור שלכם עיר משוערת, בלי לשמור את כתובת ה-IP. אם אתם מחוברים לחשבון, נתונים אלה משויכים אליו.</p>
      <p>כל עוד לא אישרתם, לא מוצבת אף עוגיית מדידה. תוכלו לתת או לבטל את הסכמתכם בכל עת דרך הקישור «ניהול עוגיות» בתחתית העמוד (או באפליקציה, בלשונית הפרופיל, שנקראת הגדרות ללא חשבון).</p>`,
    },
    {
      heading: "היכן מאוחסנים הנתונים?",
      html: `<p>פטיט ירושלים משתמשת ב-Firebase (Google) כמעבד טכני: אימות, מסד נתונים (Firestore), פונקציות שרת ואירוח האתר. הנתונים מאוחסנים על תשתית Google (בעיקר בארצות הברית). Google פועלת אך ורק כספקית טכנית ואינה משתמשת בנתונים אלה למטרותיה שלה. נתוני מדידת השימוש מעובדים על ידי PostHog ומאוחסנים באיחוד האירופי; Cloudflare, מעבדת משנה של PostHog, מעבירה אותם ועשויה להעביר אותם דרך שרת מחוץ לאיחוד.</p>`,
    },
    {
      heading: "מדוע נעשה שימוש בנתונים אלה?",
      html: `<ul>
        <li>לאמת אתכם ולאבטח את חשבונכם;</li>
        <li>להתאים אישית את חוויית הקריאה שלכם (ערכת נושא, גופן, התקדמות);</li>
        <li>לשלוח לכם את תזכורות הקריאה שלכם, אם תפעילו אותן;</li>
        <li>להפעיל את שיתוף הקריאה בין המשתתפים.</li>
      </ul>`,
    },
    {
      heading: "כמה זמן הם נשמרים?",
      html: `<p>ההעדפות וההתקדמות שלכם נשמרות כל עוד החשבון שלכם קיים. אם תמחקו את חשבונכם (פרופיל ← אבטחה), הן חשבון האימות והן ההעדפות שלכם (ערכת נושא, התקדמות, אסימוני התראה) יימחקו באופן מיידי. כך גם השמות שמסרתם לשרשרת התמידית וההודעות שלכם לצוות. פגישות קריאה משותפת שיצרתם, ומה שקראתם בפגישות של אחרים, יישארו גלויים, כי אחרים קוראים בהן: השרת שלנו מסיר מהם לאחר מכן את שמכם ואת האימייל שלכם.</p>
      <p>כדי להשלים את הניקוי, השרת שומר את המזהה הטכני של חשבונכם, בדרך כלל פחות משלוש שעות, לצורך מעבר שני המוחק את מה שמכשיר שעדיין מחובר עלול היה לכתוב מחדש. הוא שומר גם טביעת אצבע דיגיטלית של כתובת האימייל שלכם, אם אימתתם אותה: קוד המאפשר לזהות את הכתובת בלי לרשום אותה, הנמחק ברגע שהמעבר הראשון הושלם. אם מעבר נכשל, הוא מתבצע שוב, ומה שדרוש לו נשמר עד שיצליח.</p>
      <p>האימייל שהשאיר אורח נמחק לכל המאוחר יחד עם הפגישה, או יחד עם החשבון שאימת את הכתובת.</p>`,
    },
    {
      heading: "הזכויות שלכם",
      html: `<p>בהתאם ל-GDPR, יש לכם זכות גישה, תיקון, מחיקה והתנגדות לגבי הנתונים שלכם. תוכלו:</p>
      <ul>
        <li>למחוק את חשבונכם ואת נתוניכם בכל עת דרך פרופיל ← אבטחה;</li>
        <li>לכתוב אלינו אל <a href="mailto:contact@phenixel.fr">contact@phenixel.fr</a> לכל בקשה אחרת;</li>
        <li>להגיש תלונה לרשות הגנת המידע הרלוונטית.</li>
      </ul>`,
    },
    {
      heading: "אבטחה",
      html: `<p>כל התקשורת עם האפליקציה מוצפנת (HTTPS/TLS). הגישה לנתונים שלכם במסד הנתונים מוגבלת מבחינה טכנית: רק החשבון שלכם יכול לקרוא או לשנות את ההעדפות שלכם.</p>`,
    },
    {
      heading: "קטינים",
      html: `<p>פטיט ירושלים היא אפליקציה בעלת תוכן דתי וחינוכי המתאימה לכל הקהלים. היא אינה אוספת ביודעין נתונים המכוונים במיוחד לילדים מעבר לפעולה הרגילה של חשבון משפחתי.</p>`,
    },
    {
      heading: "שינויים במדיניות זו",
      html: `<p>מדיניות זו עשויה להשתנות יחד עם האפליקציה. תאריך העדכון האחרון מוצג בראש עמוד זה.</p>`,
    },
  ],
  breadcrumbHome: "בית",
  breadcrumbName: "פרטיות",
};

// ---- a-propos: localized strings ----
//
// Kept in sync with the features actually shipped (bibliothèque Tehilim/Michna/
// Talmud/Tanakh, partage de lecture, hors ligne, rappel quotidien, chiourim).

const ABOUT_FR: LegalStrings = {
  lang: "fr-FR",
  title: "À propos | Petite Jérusalem",
  description:
    "Petite Jérusalem est une plateforme gratuite et sans publicité pour étudier et partager la Torah : Tehilim, Michna, Talmud, Tanakh, chiourim.",
  h1: "À propos de Petite Jérusalem",
  intro:
    "Petite Jérusalem est une plateforme gratuite dédiée à l'étude et au partage de la Torah, seul ou à plusieurs.",
  sections: [
    {
      heading: "Notre mission",
      html: `<p>Faciliter l'accès à l'étude des textes sacrés en offrant une plateforme intuitive, accessible et sans publicité. Petite Jérusalem est née du désir d'aider notre communauté : simplifier la création de chaînes d'étude collectives (pour une refoua chelema, un ilouï nichmat, un mariage ou toute autre intention) et permettre à chacun d'étudier à son rythme, où qu'il soit.</p>`,
    },
    {
      heading: "Ce que propose Petite Jérusalem",
      html: `<ul>
        <li><strong>Une bibliothèque complète</strong> : Tehilim, Michna, Talmud et Tanakh, en lecture libre et gratuite, avec suivi de progression.</li>
        <li><strong>Le partage de lecture</strong> : créez une session collective (finir le Chass, réciter les Tehilim à plusieurs…), partagez le lien, et chacun réserve sa part ; la progression du groupe est suivie en temps réel.</li>
        <li><strong>La lecture hors ligne</strong> : téléchargez les textes pour étudier sans connexion.</li>
        <li><strong>Des rappels de lecture</strong> : une notification à l'heure de votre choix, et un dernier appel avant la chkia s'il vous reste des textes à lire.</li>
        <li><strong>Des chiourim</strong> : des cours audio pour approfondir l'étude.</li>
        <li><strong>Trois langues</strong> : l'interface est disponible en français, en anglais et en hébreu.</li>
      </ul>`,
    },
    {
      heading: "Un projet indépendant",
      html: `<p>Petite Jérusalem est un projet indépendant édité par Phenixel, sans publicité et sans exploitation commerciale de vos données. Le service est entièrement gratuit.</p>`,
    },
    {
      heading: "Nous contacter",
      html: `<p>Une question, une suggestion, une envie de contribuer ? Écrivez-nous à <a href="mailto:contact@phenixel.fr">contact@phenixel.fr</a>. Votre retour est précieux pour améliorer la plateforme.</p>`,
    },
  ],
  breadcrumbHome: "Accueil",
  breadcrumbName: "À propos",
};

const ABOUT_EN: LegalStrings = {
  lang: "en-US",
  title: "About | Petite Jérusalem",
  description:
    "Petite Jérusalem is a free, ad-free platform to study and share Torah: Tehilim, Mishna, Talmud, Tanakh, audio classes.",
  h1: "About Petite Jérusalem",
  intro:
    "Petite Jérusalem is a free platform dedicated to studying and sharing Torah, on your own or together with others.",
  sections: [
    {
      heading: "Our mission",
      html: `<p>Making the study of sacred texts easier through an intuitive, accessible, ad-free platform. Petite Jérusalem was born from a desire to help our community: simplifying collective study chains (for a refuah shlema, an ilui nishmat, a wedding or any other intention) and letting everyone study at their own pace, wherever they are.</p>`,
    },
    {
      heading: "What Petite Jérusalem offers",
      html: `<ul>
        <li><strong>A complete library</strong>: Tehilim, Mishna, Talmud and Tanakh, free to read, with progress tracking.</li>
        <li><strong>Shared reading</strong>: create a collective session (finish Shas, recite Tehilim together…), share the link, and everyone reserves their part; the group's progress is tracked in real time.</li>
        <li><strong>Offline reading</strong>: download the texts to study without a connection.</li>
        <li><strong>Reading reminders</strong>: a notification at the time you choose, plus a last call before shkia if you still have texts to read.</li>
        <li><strong>Audio classes (chiourim)</strong>: recorded classes to deepen your study.</li>
        <li><strong>Three languages</strong>: the interface is available in French, English and Hebrew.</li>
      </ul>`,
    },
    {
      heading: "An independent project",
      html: `<p>Petite Jérusalem is an independent project published by Phenixel, with no ads and no commercial use of your data. The service is entirely free.</p>`,
    },
    {
      heading: "Contact us",
      html: `<p>A question, a suggestion, a desire to contribute? Write to us at <a href="mailto:contact@phenixel.fr">contact@phenixel.fr</a>. Your feedback helps us improve the platform.</p>`,
    },
  ],
  breadcrumbHome: "Home",
  breadcrumbName: "About",
};

const ABOUT_HE: LegalStrings = {
  lang: "he-IL",
  title: "אודות | פטיט ירושלים",
  description:
    "פטיט ירושלים היא פלטפורמה חינמית וללא פרסומות ללימוד ושיתוף תורה: תהילים, משנה, תלמוד, תנ״ך ושיעורים.",
  h1: "אודות פטיט ירושלים",
  intro: "פטיט ירושלים היא פלטפורמה חינמית ללימוד ושיתוף תורה, לבד או יחד עם אחרים.",
  sections: [
    {
      heading: "המשימה שלנו",
      html: `<p>להנגיש את לימוד הטקסטים הקדושים באמצעות פלטפורמה אינטואיטיבית, נגישה וללא פרסומות. פטיט ירושלים נולדה מתוך רצון לעזור לקהילה שלנו: לפשט יצירת שרשראות לימוד משותפות (לרפואה שלמה, לעילוי נשמת, לחתונה או לכל כוונה אחרת) ולאפשר לכל אחד ללמוד בקצב שלו, בכל מקום.</p>`,
    },
    {
      heading: "מה מציעה פטיט ירושלים",
      html: `<ul>
        <li><strong>ספרייה מלאה</strong>: תהילים, משנה, תלמוד ותנ״ך, בקריאה חופשית וחינמית, עם מעקב התקדמות.</li>
        <li><strong>שיתוף קריאה</strong>: צרו פגישה משותפת (סיום הש״ס, אמירת תהילים יחד...), שתפו את הקישור, וכל אחד שומר לעצמו חלק; התקדמות הקבוצה נעקבת בזמן אמת.</li>
        <li><strong>קריאה לא מקוונת</strong>: הורידו את הטקסטים כדי ללמוד ללא חיבור לאינטרנט.</li>
        <li><strong>תזכורת יומית</strong>: קבלו התראה יומית כדי לא להפסיק את רצף הקריאה.</li>
        <li><strong>שיעורים</strong>: שיעורי אודיו להעמקת הלימוד.</li>
        <li><strong>שלוש שפות</strong>: הממשק זמין בצרפתית, באנגלית ובעברית.</li>
      </ul>`,
    },
    {
      heading: "פרויקט עצמאי",
      html: `<p>פטיט ירושלים הוא פרויקט עצמאי המנוהל על ידי Phenixel, ללא פרסומות וללא שימוש מסחרי בנתונים שלכם. השירות חינמי לחלוטין.</p>`,
    },
    {
      heading: "צרו קשר",
      html: `<p>שאלה, הצעה, רצון לתרום? כתבו לנו אל <a href="mailto:contact@phenixel.fr">contact@phenixel.fr</a>. המשוב שלכם יקר לנו לשיפור הפלטפורמה.</p>`,
    },
  ],
  breadcrumbHome: "בית",
  breadcrumbName: "אודות",
};

// ---- mentions-legales: localized strings ----

const LEGAL_FR: LegalStrings = {
  lang: "fr-FR",
  title: "Mentions légales | Petite Jérusalem",
  description:
    "Mentions légales et conditions générales d'utilisation du site petite-jerusalem.fr : éditeur, hébergement, propriété intellectuelle.",
  h1: "Mentions légales",
  updated: "Dernière mise à jour : 19 juillet 2026",
  intro:
    "Mentions légales et conditions générales d'utilisation du site et de l'application Petite Jérusalem.",
  sections: [
    {
      heading: "Éditeur du site",
      html: `<p>Petite Jérusalem est un projet indépendant édité par Phenixel.</p>
      <ul>
        <li>Directeur de la publication : Yonathan Cardoso</li>
        <li>Contact : <a href="mailto:contact@phenixel.fr">contact@phenixel.fr</a></li>
      </ul>`,
    },
    {
      heading: "Hébergement",
      html: `<p>Le site est hébergé par Firebase Hosting (Google) :</p>
      <ul>
        <li>Google Cloud EMEA Limited, 70 Sir John Rogerson's Quay, Dublin 2, Irlande</li>
      </ul>`,
    },
    {
      heading: "Propriété intellectuelle",
      html: `<p>L'interface, les éléments graphiques et les développements du site sont la propriété de Phenixel. Toute reproduction ou adaptation, même partielle, est interdite sans accord écrit préalable.</p>
      <p>Les textes de la bibliothèque (Tehilim, Michna, Talmud, Tanakh) appartiennent au patrimoine commun ; ils sont issus de sources ouvertes, notamment <a href="https://www.sefaria.org" target="_blank" rel="noopener noreferrer">Sefaria</a>. Les chiourim (cours audio) restent la propriété de leurs auteurs respectifs.</p>`,
    },
    {
      heading: "Responsabilité",
      html: `<p>Petite Jérusalem ne saurait être tenue responsable des dommages directs ou indirects causés au matériel de l'utilisateur lors de l'accès au site, résultant de l'utilisation d'un matériel inadapté, d'un bug ou d'une incompatibilité.</p>`,
    },
    {
      heading: "Conditions générales d'utilisation",
      html: `<p><strong>Acceptation.</strong> L'accès et l'utilisation du site petite-jerusalem.fr et de l'application sont soumis aux présentes conditions. En les utilisant, vous acceptez d'y être lié.</p>
      <p><strong>Accès.</strong> Le service est accessible gratuitement à tout utilisateur disposant d'un accès à Internet. Les frais d'accès (matériel, connexion) restent à la charge de l'utilisateur.</p>
      <p><strong>Inscription.</strong> La création d'un compte est facultative et gratuite. L'utilisateur s'engage à fournir des informations exactes.</p>
      <p><strong>Utilisation.</strong> L'utilisateur s'engage à utiliser le service conformément aux lois en vigueur. Il s'interdit notamment de publier des contenus illicites ou portant atteinte aux droits d'autrui (par exemple dans le nom affiché d'une session de lecture partagée), d'utiliser le service à des fins commerciales sans autorisation, ou de tenter d'accéder de manière non autorisée aux systèmes du site.</p>
      <p><strong>Données personnelles.</strong> Le traitement des données personnelles est décrit dans notre <a href="/confidentialite">politique de confidentialité</a>.</p>
      <p><strong>Modification.</strong> Phenixel se réserve le droit de modifier les présentes conditions à tout moment ; les modifications prennent effet dès leur publication.</p>
      <p><strong>Loi applicable.</strong> Les présentes conditions sont régies par la loi française. En cas de litige, et après tentative de résolution amiable, les tribunaux français seront seuls compétents.</p>`,
    },
  ],
  breadcrumbHome: "Accueil",
  breadcrumbName: "Mentions légales",
};

const LEGAL_EN: LegalStrings = {
  lang: "en-US",
  title: "Legal Notice | Petite Jérusalem",
  description:
    "Legal notice and terms of use for petite-jerusalem.fr: publisher, hosting, intellectual property.",
  h1: "Legal Notice",
  updated: "Last updated: July 19, 2026",
  intro: "Legal notice and terms of use for the Petite Jérusalem website and app.",
  sections: [
    {
      heading: "Publisher",
      html: `<p>Petite Jérusalem is an independent project published by Phenixel.</p>
      <ul>
        <li>Publication director: Yonathan Cardoso</li>
        <li>Contact: <a href="mailto:contact@phenixel.fr">contact@phenixel.fr</a></li>
      </ul>`,
    },
    {
      heading: "Hosting",
      html: `<p>The site is hosted by Firebase Hosting (Google):</p>
      <ul>
        <li>Google Cloud EMEA Limited, 70 Sir John Rogerson's Quay, Dublin 2, Ireland</li>
      </ul>`,
    },
    {
      heading: "Intellectual property",
      html: `<p>The interface, graphic elements and code of the site are the property of Phenixel. Any reproduction or adaptation, even partial, is forbidden without prior written consent.</p>
      <p>The library texts (Tehilim, Mishna, Talmud, Tanakh) belong to the common heritage; they come from open sources, notably <a href="https://www.sefaria.org" target="_blank" rel="noopener noreferrer">Sefaria</a>. The chiourim (audio classes) remain the property of their respective authors.</p>`,
    },
    {
      heading: "Liability",
      html: `<p>Petite Jérusalem cannot be held liable for direct or indirect damage to the user's equipment when accessing the site, resulting from unsuitable hardware, a bug or an incompatibility.</p>`,
    },
    {
      heading: "Terms of use",
      html: `<p><strong>Acceptance.</strong> Access to and use of petite-jerusalem.fr and the app are subject to these terms. By using them, you agree to be bound by them.</p>
      <p><strong>Access.</strong> The service is free for any user with Internet access. Access costs (hardware, connection) remain the user's responsibility.</p>
      <p><strong>Registration.</strong> Creating an account is optional and free. The user agrees to provide accurate information.</p>
      <p><strong>Use.</strong> The user agrees to use the service in accordance with applicable law. In particular, they must not publish unlawful content or content infringing the rights of others (for example in the display name of a shared reading session), use the service commercially without authorization, or attempt unauthorized access to the site's systems.</p>
      <p><strong>Personal data.</strong> The processing of personal data is described in our <a href="/confidentialite">privacy policy</a>.</p>
      <p><strong>Changes.</strong> Phenixel reserves the right to modify these terms at any time; changes take effect upon publication.</p>
      <p><strong>Governing law.</strong> These terms are governed by French law. In the event of a dispute, and after an attempt at amicable resolution, the French courts shall have sole jurisdiction.</p>`,
    },
  ],
  breadcrumbHome: "Home",
  breadcrumbName: "Legal Notice",
};

const LEGAL_HE: LegalStrings = {
  lang: "he-IL",
  title: "מידע משפטי | פטיט ירושלים",
  description: "מידע משפטי ותנאי שימוש של petite-jerusalem.fr: מוציא לאור, אחסון, קניין רוחני.",
  h1: "מידע משפטי",
  updated: "עודכן לאחרונה: 19 ביולי 2026",
  intro: "מידע משפטי ותנאי שימוש של אתר ואפליקציית פטיט ירושלים.",
  sections: [
    {
      heading: "המוציא לאור",
      html: `<p>פטיט ירושלים הוא פרויקט עצמאי המנוהל על ידי Phenixel.</p>
      <ul>
        <li>מנהל הפרסום: Yonathan Cardoso</li>
        <li>יצירת קשר: <a href="mailto:contact@phenixel.fr">contact@phenixel.fr</a></li>
      </ul>`,
    },
    {
      heading: "אחסון",
      html: `<p>האתר מאוחסן על ידי Firebase Hosting (Google):</p>
      <ul>
        <li>Google Cloud EMEA Limited, 70 Sir John Rogerson's Quay, דבלין 2, אירלנד</li>
      </ul>`,
    },
    {
      heading: "קניין רוחני",
      html: `<p>הממשק, האלמנטים הגרפיים והפיתוחים של האתר הם רכושה של Phenixel. כל שעתוק או עיבוד, גם חלקי, אסור ללא הסכמה מראש ובכתב.</p>
      <p>טקסטי הספרייה (תהילים, משנה, תלמוד, תנ״ך) שייכים למורשת המשותפת; הם מגיעים ממקורות פתוחים, בייחוד <a href="https://www.sefaria.org" target="_blank" rel="noopener noreferrer">ספריא</a>. השיעורים (שיעורי אודיו) נשארים רכושם של מחבריהם.</p>`,
    },
    {
      heading: "אחריות",
      html: `<p>פטיט ירושלים אינה אחראית לנזקים ישירים או עקיפים לציוד המשתמש בעת הגישה לאתר, הנובעים משימוש בציוד לא מתאים, מתקלה או מאי-תאימות.</p>`,
    },
    {
      heading: "תנאי שימוש",
      html: `<p><strong>הסכמה.</strong> הגישה והשימוש באתר petite-jerusalem.fr ובאפליקציה כפופים לתנאים אלה. בשימוש בהם, אתם מסכימים להיות מחויבים להם.</p>
      <p><strong>גישה.</strong> השירות חינמי לכל משתמש בעל גישה לאינטרנט. עלויות הגישה (ציוד, חיבור) הן באחריות המשתמש.</p>
      <p><strong>הרשמה.</strong> יצירת חשבון היא אופציונלית וחינמית. המשתמש מתחייב למסור מידע מדויק.</p>
      <p><strong>שימוש.</strong> המשתמש מתחייב להשתמש בשירות בהתאם לחוק. בפרט, אסור לפרסם תוכן בלתי חוקי או פוגעני (למשל בשם המוצג בפגישת קריאה משותפת), להשתמש בשירות למטרות מסחריות ללא אישור, או לנסות לגשת ללא הרשאה למערכות האתר.</p>
      <p><strong>נתונים אישיים.</strong> עיבוד הנתונים האישיים מתואר ב<a href="/confidentialite">מדיניות הפרטיות</a> שלנו.</p>
      <p><strong>שינויים.</strong> Phenixel שומרת לעצמה את הזכות לשנות תנאים אלה בכל עת; השינויים נכנסים לתוקף עם פרסומם.</p>
      <p><strong>הדין החל.</strong> תנאים אלה כפופים לדין הצרפתי. במקרה של מחלוקת, ולאחר ניסיון ליישוב ידידותי, לבתי המשפט בצרפת תהיה סמכות שיפוט בלעדית.</p>`,
    },
  ],
  breadcrumbHome: "בית",
  breadcrumbName: "מידע משפטי",
};

// ---- conditions-utilisation: localized strings ----
//
// Conditions d'utilisation dédiées au contenu publié par les utilisateurs
// (sessions de partage de lecture). Exigence App Store 1.2 : des conditions
// que l'utilisateur accepte (lien à l'inscription, voir loginView), avec une
// clause de TOLÉRANCE ZÉRO pour les contenus répréhensibles et les
// utilisateurs abusifs, et la description des outils de modération
// (signalement, masquage, blocage, voir docs/moderation.md).

const TERMS_FR: LegalStrings = {
  lang: "fr-FR",
  title: "Conditions d'utilisation | Petite Jérusalem",
  description:
    "Conditions d'utilisation de Petite Jérusalem : règles de publication, tolérance zéro pour les contenus abusifs, signalement et modération.",
  h1: "Conditions d'utilisation",
  updated: "Dernière mise à jour : 8 août 2026",
  intro:
    "En utilisant Petite Jérusalem, et en particulier en créant un compte ou en publiant une session de partage de lecture, vous acceptez les présentes conditions.",
  sections: [
    {
      heading: "Le service",
      html: `<p>Petite Jérusalem est un service gratuit d'étude et de partage de textes de la tradition juive : bibliothèque de lecture, sessions de lecture partagée, chiourim, horaires. La création d'un compte est facultative et gratuite ; l'utilisateur s'engage à fournir des informations exactes.</p>`,
    },
    {
      heading: "Contenus publiés par les utilisateurs",
      html: `<p>Certains contenus sont écrits par les utilisateurs et visibles par les autres : le titre et la description des sessions de partage de lecture, le nom affiché du créateur et les noms des participants. Vous êtes seul responsable des contenus que vous publiez.</p>`,
    },
    {
      heading: "Tolérance zéro pour les contenus abusifs",
      html: `<p>Petite Jérusalem applique une <strong>tolérance zéro</strong> à l'égard des contenus répréhensibles et des utilisateurs abusifs. Il est notamment interdit de publier :</p>
      <ul>
        <li>des contenus haineux, discriminatoires, antisémites, racistes ou faisant l'apologie de la violence ;</li>
        <li>des insultes, du harcèlement, des menaces ou des attaques personnelles ;</li>
        <li>des contenus obscènes, pornographiques ou choquants ;</li>
        <li>du spam, de la publicité ou des contenus trompeurs ;</li>
        <li>des contenus illicites ou portant atteinte aux droits d'autrui.</li>
      </ul>
      <p>Tout manquement peut entraîner, sans préavis, le masquage ou la suppression du contenu et le blocage ou la suppression du compte.</p>`,
    },
    {
      heading: "Signalement et modération",
      html: `<p>Un filtre automatique bloque les termes manifestement injurieux ou haineux à la publication. Chaque session peut être <strong>signalée</strong> par n'importe quel visiteur (bouton « Signaler » sur la page de la session) ; une session signalée par plusieurs personnes est <strong>masquée automatiquement</strong> en attendant son examen. Les signalements sont examinés rapidement, en règle générale sous 24 heures, et donnent lieu au retrait des contenus contraires aux présentes conditions. Chaque utilisateur peut aussi <strong>bloquer</strong> un créateur pour ne plus voir ses contenus sur son appareil.</p>
      <p>Pour signaler un contenu ou un abus, vous pouvez également écrire à <a href="mailto:contact@phenixel.fr">contact@phenixel.fr</a>.</p>`,
    },
    {
      heading: "Comptes",
      html: `<p>Vous pouvez supprimer votre compte et vos données à tout moment depuis Profil → Sécurité. Phenixel se réserve le droit de suspendre ou supprimer un compte utilisé en violation des présentes conditions.</p>`,
    },
    {
      heading: "Données personnelles",
      html: `<p>Le traitement des données personnelles est décrit dans la <a href="/confidentialite">politique de confidentialité</a>.</p>`,
    },
    {
      heading: "Modification et droit applicable",
      html: `<p>Phenixel peut modifier les présentes conditions à tout moment ; les modifications prennent effet dès leur publication sur cette page. Les présentes conditions sont régies par la loi française. Voir aussi les <a href="/mentions-legales">mentions légales</a>.</p>`,
    },
  ],
  breadcrumbHome: "Accueil",
  breadcrumbName: "Conditions d'utilisation",
};

const TERMS_EN: LegalStrings = {
  lang: "en-US",
  title: "Terms of Use | Petite Jérusalem",
  description:
    "Terms of use for Petite Jérusalem: publishing rules, zero tolerance for abusive content, reporting and moderation.",
  h1: "Terms of Use",
  updated: "Last updated: August 8, 2026",
  intro:
    "By using Petite Jérusalem, in particular by creating an account or publishing a shared reading session, you agree to these terms.",
  sections: [
    {
      heading: "The service",
      html: `<p>Petite Jérusalem is a free service for studying and sharing texts of the Jewish tradition: reading library, shared reading sessions, chiourim, halachic times. Creating an account is optional and free; users agree to provide accurate information.</p>`,
    },
    {
      heading: "User-generated content",
      html: `<p>Some content is written by users and visible to others: the title and description of shared reading sessions, the creator's display name and participants' names. You are solely responsible for the content you publish.</p>`,
    },
    {
      heading: "Zero tolerance for abusive content",
      html: `<p>Petite Jérusalem applies <strong>zero tolerance</strong> towards objectionable content and abusive users. It is in particular forbidden to publish:</p>
      <ul>
        <li>hateful, discriminatory, antisemitic or racist content, or content glorifying violence;</li>
        <li>insults, harassment, threats or personal attacks;</li>
        <li>obscene, pornographic or shocking content;</li>
        <li>spam, advertising or misleading content;</li>
        <li>unlawful content or content infringing the rights of others.</li>
      </ul>
      <p>Any breach may lead, without notice, to the content being hidden or removed and the account being blocked or deleted.</p>`,
    },
    {
      heading: "Reporting and moderation",
      html: `<p>An automatic filter blocks clearly offensive or hateful terms at publication time. Any visitor can <strong>report</strong> a session (the “Report” button on the session page); a session reported by several people is <strong>hidden automatically</strong> pending review. Reports are reviewed promptly, as a rule within 24 hours, and content that breaches these terms is removed. Every user can also <strong>block</strong> a creator to stop seeing their content on their device.</p>
      <p>To report content or abuse, you can also write to <a href="mailto:contact@phenixel.fr">contact@phenixel.fr</a>.</p>`,
    },
    {
      heading: "Accounts",
      html: `<p>You can delete your account and data at any time from Profile → Security. Phenixel reserves the right to suspend or delete an account used in breach of these terms.</p>`,
    },
    {
      heading: "Personal data",
      html: `<p>The processing of personal data is described in the <a href="/confidentialite">privacy policy</a>.</p>`,
    },
    {
      heading: "Changes and governing law",
      html: `<p>Phenixel may change these terms at any time; changes take effect as soon as they are published on this page. These terms are governed by French law. See also the <a href="/mentions-legales">legal notice</a>.</p>`,
    },
  ],
  breadcrumbHome: "Home",
  breadcrumbName: "Terms of Use",
};

const TERMS_HE: LegalStrings = {
  lang: "he-IL",
  title: "תנאי שימוש | פטיט ירושלים",
  description:
    "תנאי השימוש של פטיט ירושלים: כללי פרסום, אפס סובלנות לתוכן פוגעני, דיווח וניהול תוכן.",
  h1: "תנאי שימוש",
  updated: "עדכון אחרון: 8 באוגוסט 2026",
  intro:
    "בשימוש בפטיט ירושלים, ובפרט ביצירת חשבון או בפרסום מפגש קריאה משותפת, אתם מסכימים לתנאים אלה.",
  sections: [
    {
      heading: "השירות",
      html: `<p>פטיט ירושלים הוא שירות חינמי ללימוד ולשיתוף טקסטים מהמסורת היהודית: ספריית קריאה, מפגשי קריאה משותפת, שיעורים וזמני היום. יצירת חשבון היא אופציונלית וחינמית; המשתמש מתחייב למסור מידע מדויק.</p>`,
    },
    {
      heading: "תוכן שנכתב על ידי משתמשים",
      html: `<p>חלק מהתוכן נכתב על ידי המשתמשים וגלוי לאחרים: כותרת ותיאור של מפגשי קריאה משותפת, השם המוצג של היוצר ושמות המשתתפים. אתם האחראים הבלעדיים לתוכן שאתם מפרסמים.</p>`,
    },
    {
      heading: "אפס סובלנות לתוכן פוגעני",
      html: `<p>פטיט ירושלים נוקטת מדיניות של <strong>אפס סובלנות</strong> כלפי תוכן פסול ומשתמשים פוגעניים. אסור בפרט לפרסם:</p>
      <ul>
        <li>תוכן שנאה, מפלה, אנטישמי, גזעני או מהלל אלימות;</li>
        <li>עלבונות, הטרדה, איומים או התקפות אישיות;</li>
        <li>תוכן מגונה, פורנוגרפי או מזעזע;</li>
        <li>ספאם, פרסומת או תוכן מטעה;</li>
        <li>תוכן בלתי חוקי או הפוגע בזכויות אחרים.</li>
      </ul>
      <p>כל הפרה עלולה להוביל, ללא התראה מוקדמת, להסתרת התוכן או להסרתו ולחסימת החשבון או למחיקתו.</p>`,
    },
    {
      heading: "דיווח וניהול תוכן",
      html: `<p>מסנן אוטומטי חוסם ביטויים פוגעניים בעת הפרסום. כל מבקר יכול <strong>לדווח</strong> על מפגש (כפתור «דיווח» בעמוד המפגש); מפגש שדווח על ידי כמה אנשים <strong>מוסתר אוטומטית</strong> עד לבדיקתו. הדיווחים נבדקים במהירות, ככלל בתוך 24 שעות, ותוכן המפר תנאים אלה מוסר. כל משתמש יכול גם <strong>לחסום</strong> יוצר כדי לא לראות יותר את התוכן שלו במכשירו.</p>
      <p>לדיווח על תוכן או שימוש לרעה אפשר גם לכתוב אל <a href="mailto:contact@phenixel.fr">contact@phenixel.fr</a>.</p>`,
    },
    {
      heading: "חשבונות",
      html: `<p>אפשר למחוק את החשבון והנתונים בכל עת דרך פרופיל ← אבטחה. Phenixel שומרת לעצמה את הזכות להשעות או למחוק חשבון המשמש בניגוד לתנאים אלה.</p>`,
    },
    {
      heading: "נתונים אישיים",
      html: `<p>עיבוד הנתונים האישיים מתואר ב<a href="/confidentialite">מדיניות הפרטיות</a>.</p>`,
    },
    {
      heading: "שינויים והדין החל",
      html: `<p>Phenixel רשאית לשנות תנאים אלה בכל עת; השינויים נכנסים לתוקף עם פרסומם בעמוד זה. תנאים אלה כפופים לדין הצרפתי. ראו גם את <a href="/mentions-legales">המידע המשפטי</a>.</p>`,
    },
  ],
  breadcrumbHome: "בית",
  breadcrumbName: "תנאי שימוש",
};

// ---- finir-le-chass: localized strings ----

const FINIR_FR: LandingStrings = {
  lang: "fr-FR",
  title: "Finir le Chass à plusieurs : se répartir le Talmud | Petite Jérusalem",
  description:
    "Organisez l'étude collective du Talmud pour finir le Chass à plusieurs : créez une session, répartissez les traités et les dapim, suivez la progression jusqu'au siyoum haShass. Gratuit, en français, en anglais et en hébreu.",
  h1: "Finir le Chass à plusieurs",
  lead: "« Finir le Chass », c'est terminer l'étude de l'ensemble du Talmud Bavli, ses 63 traités (massekhtot). Seul, cela demande des années ; à plusieurs, en se répartissant les passages, un groupe ou une communauté peut y arriver en bien moins de temps. Petite Jérusalem est l'outil gratuit qui organise ce partage.",
  whyTitle: "Pourquoi finir le Chass ensemble ?",
  whyIntro:
    "L'achèvement de l'étude du Talmud (le siyoum haShass) est un grand moment. On l'organise souvent collectivement&nbsp;:",
  why: [
    "pour un <strong>ilouï nechama</strong>, à la mémoire et pour l'élévation de l'âme d'un proche&nbsp;;",
    "pour une <strong>refoua chelema</strong>, la guérison d'un malade&nbsp;;",
    "pour une <strong>hatslakha</strong>, la réussite d'un projet, d'un mariage, d'une naissance&nbsp;;",
    "à l'occasion d'une <strong>hiloula</strong> ou d'un événement communautaire.",
  ],
  howTitle: "Comment l'organiser sur Petite Jérusalem",
  how: [
    'Créez une <a href="/share-reading">session de partage</a> et nommez-la (par ex. « Siyoum haShass à la mémoire de… »).',
    "Choisissez le Talmud et les traités à couvrir, puis répartissez-les en passages.",
    "Partagez le lien avec les participants : famille, amis, kehila.",
    "Chacun réserve les dapim qu'il étudie, puis les marque comme lus.",
    "Suivez l'avancée commune jusqu'au siyoum.",
  ],
  cta: "Créer une session pour finir le Chass",
  faqHeading: "Questions fréquentes",
  faq: finirLeChassFaq,
  breadcrumbHome: "Accueil",
  breadcrumbName: "Finir le Chass",
  articleHeadline: "Finir le Chass à plusieurs : se répartir le Talmud en ligne",
};

const FINIR_EN: LandingStrings = {
  lang: "en",
  title: "Finish the Shas together: split the Talmud online | Petite Jérusalem",
  description:
    "Organize collective Talmud study to finish the Shas together: create a session, split the tractates and dapim, and follow the progress to the siyum haShas. Free and online.",
  h1: "Finish the Shas together",
  lead: "'Finishing the Shas' means completing the study of the entire Babylonian Talmud, its 63 tractates (masechtot). Alone it takes years; together, by splitting the passages, a group or community can do it in far less time. Petite Jérusalem is the free tool that organizes this sharing.",
  whyTitle: "Why finish the Shas together?",
  whyIntro:
    "Completing the Talmud (the siyum haShas) is a major milestone. It is often organized collectively:",
  why: [
    "for an <strong>ilui neshama</strong>, in memory and for the elevation of a loved one's soul;",
    "for a <strong>refua shlema</strong>, the recovery of someone who is ill;",
    "for <strong>hatzlacha</strong>, success in a project, a wedding or a birth;",
    "for a <strong>hilula</strong> or a community event.",
  ],
  howTitle: "How to organize it on Petite Jérusalem",
  how: [
    "Create a <a href=\"/share-reading\">sharing session</a> and name it (e.g. 'Siyum haShas in memory of…').",
    "Choose the Talmud and the tractates to cover, then split them into passages.",
    "Share the link with the participants: family, friends, community.",
    "Everyone reserves the dapim they study, then marks them as read.",
    "Follow the shared progress to the siyum.",
  ],
  cta: "Create a session to finish the Shas",
  faqHeading: "Frequently asked questions",
  faq: [
    {
      q: "How do you finish the Shas with several people?",
      a: "Create a sharing session on Petite Jérusalem, choose the Talmud and the tractates to study, then share the link. Each participant reserves the dapim they take on; the text is finished once every passage has been learned, which is the siyum haShas.",
    },
    {
      q: "How many people are needed to finish the Talmud?",
      a: "There is no minimum: from two people to several hundred. The more participants, the fewer passages each one has, and the faster the Shas is completed.",
    },
    {
      q: "Can the study be dedicated in someone's memory?",
      a: "Yes. Many organize a study for an ilui neshama (elevation of a departed soul), a refua shlema (recovery of someone ill) or hatzlacha. State the dedication in the session's name and description.",
    },
    {
      q: "Is it free?",
      a: "Yes, Petite Jérusalem is completely free, and you can take part even without creating an account.",
    },
  ],
  breadcrumbHome: "Home",
  breadcrumbName: "Finish the Shas",
  articleHeadline: "Finish the Shas together: split the Talmud online",
};

const FINIR_HE: LandingStrings = {
  lang: "he",
  title: "לסיים את הש״ס יחד: חלוקת התלמוד אונליין | Petite Jérusalem",
  description:
    "ארגנו לימוד משותף של התלמוד כדי לסיים את הש״ס יחד: צרו סשן, חלקו את המסכתות והדפים, ועקבו אחר ההתקדמות עד סיום הש״ס. בחינם ואונליין.",
  h1: "לסיים את הש״ס יחד",
  lead: "'לסיים את הש״ס' פירושו להשלים את לימוד כל התלמוד הבבלי, 63 המסכתות שלו. לבד זה אורך שנים; יחד, בחלוקת הקטעים, קבוצה או קהילה יכולה לעשות זאת בזמן קצר בהרבה. Petite Jérusalem הוא הכלי החינמי שמארגן את השיתוף הזה.",
  whyTitle: "למה לסיים את הש״ס יחד?",
  whyIntro: "סיום לימוד התלמוד (סיום הש״ס) הוא רגע גדול. לרוב מארגנים אותו במשותף:",
  why: [
    "ל<strong>עילוי נשמה</strong>, לזכר ולעילוי נשמתו של אדם יקר;",
    "ל<strong>רפואה שלמה</strong> של חולה;",
    "ל<strong>הצלחה</strong> בפרויקט, בחתונה או בלידה;",
    "לרגל <strong>הילולה</strong> או אירוע קהילתי.",
  ],
  howTitle: "איך מארגנים ב-Petite Jérusalem",
  how: [
    'צרו <a href="/share-reading">סשן שיתוף</a> ותנו לו שם (למשל «סיום הש״ס לעילוי נשמת…»).',
    "בחרו את התלמוד ואת המסכתות לכיסוי, וחלקו אותן לקטעים.",
    "שתפו את הקישור עם המשתתפים: משפחה, חברים, קהילה.",
    "כל אחד מזמין את הדפים שהוא לומד, ומסמן אותם כנקראו.",
    "עקבו אחר ההתקדמות המשותפת עד הסיום.",
  ],
  cta: "צרו סשן לסיום הש״ס",
  faqHeading: "שאלות נפוצות",
  faq: [
    {
      q: "איך מסיימים את הש״ס בכמה אנשים?",
      a: "צרו סשן שיתוף ב-Petite Jérusalem, בחרו את התלמוד ואת המסכתות ללימוד, ושתפו את הקישור. כל משתתף מזמין את הדפים שעליהם הוא אחראי; הטקסט מסתיים כשכל הקטעים נלמדו, וזהו סיום הש״ס.",
    },
    {
      q: "כמה אנשים צריך כדי לסיים את התלמוד?",
      a: "אין מינימום: משניים ועד מאות. ככל שיש יותר משתתפים, לכל אחד יש פחות קטעים, והש״ס מסתיים מהר יותר.",
    },
    {
      q: "אפשר להקדיש את הלימוד לזכר אדם יקר?",
      a: "כן. רבים מארגנים לימוד לעילוי נשמה, לרפואה שלמה של חולה או להצלחה. ציינו את ההקדשה בשם הסשן ובתיאורו.",
    },
    {
      q: "האם זה בחינם?",
      a: "כן, Petite Jérusalem חינמי לחלוטין, ואפשר להשתתף גם בלי ליצור חשבון.",
    },
  ],
  breadcrumbHome: "בית",
  breadcrumbName: "לסיים את הש״ס",
  articleHeadline: "לסיים את הש״ס יחד: חלוקת התלמוד אונליין",
};

// ---- partage-tehilim: localized strings ----

const TEHILIM_FR: LandingStrings = {
  lang: "fr-FR",
  title: "Chaîne de Tehilim : répartir les 150 Psaumes | Petite Jérusalem",
  description:
    "Créez une chaîne de Tehilim gratuite : répartissez les 150 Psaumes entre plusieurs personnes pour les terminer ensemble, pour un malade (refoua chelema), à la mémoire d'un proche (ilouï nechama) ou pour une hatslakha. Sans compte obligatoire.",
  h1: "Chaîne de Tehilim : partager les Psaumes à plusieurs",
  lead: "Lire un sefer Tehilim entier (les 150 Psaumes) prend du temps. En se répartissant les chapitres entre plusieurs personnes, ce qu'on appelle une chaîne de Tehilim (ou partage de Tehilim), on peut le terminer en quelques minutes. Petite Jérusalem permet de créer cette chaîne gratuitement, de partager son lien et de suivre les chapitres déjà lus.",
  whyTitle: "Pour quelle intention ?",
  why: [
    "<strong>Refoua chelema</strong> : pour la guérison d'un malade.",
    "<strong>Ilouï nechama</strong> : à la mémoire et pour l'élévation de l'âme d'un défunt.",
    "<strong>Hatslakha</strong> : pour la réussite d'un projet, d'un examen, d'un mariage.",
    "Pour une <strong>hiloula</strong>, un Shabbat ou un événement communautaire.",
  ],
  howTitle: "Comment partager les Tehilim",
  how: [
    'Créez une <a href="/share-reading">session</a> de type Tehilim et précisez l\'intention dans la description.',
    "Sélectionnez les chapitres (ou tout le sefer).",
    "Partagez le lien : chacun réserve et lit ses chapitres, même en tant qu'invité.",
    "Suivez en temps réel les Tehilim déjà lus jusqu'à terminer le sefer.",
  ],
  cta: "Créer un partage de Tehilim",
  faqHeading: "Questions fréquentes",
  faq: partageTehilimFaq,
  breadcrumbHome: "Accueil",
  breadcrumbName: "Partage de Tehilim",
  articleHeadline: "Chaîne de Tehilim : répartir les 150 Psaumes à plusieurs",
};

const TEHILIM_EN: LandingStrings = {
  lang: "en",
  title: "Share Tehilim: split the Psalms among a group | Petite Jérusalem",
  description:
    "Split the 150 Tehilim among several people to finish them together: for someone ill (refua shlema), in memory of a loved one (ilui neshama) or for hatzlacha. Free, no account required.",
  h1: "Share Tehilim with several people",
  lead: "Reading a whole sefer Tehilim (the 150 Psalms) takes time. By splitting the chapters among several people, it can be finished in a few minutes. Petite Jérusalem lets you organize this sharing for free and track the chapters already read.",
  whyTitle: "For which intention?",
  why: [
    "<strong>Refua shlema</strong>: for the recovery of someone who is ill.",
    "<strong>Ilui neshama</strong>: in memory and for the elevation of a departed soul.",
    "<strong>Hatzlacha</strong>: for success in a project, an exam or a wedding.",
    "For a <strong>hilula</strong>, a Shabbat or a community event.",
  ],
  howTitle: "How to share the Tehilim",
  how: [
    'Create a <a href="/share-reading">session</a> of type Tehilim and state the intention in the description.',
    "Select the chapters (or the whole sefer).",
    "Share the link: everyone reserves and reads their chapters, even as a guest.",
    "Track in real time the Tehilim already read until the sefer is finished.",
  ],
  cta: "Create a Tehilim sharing",
  faqHeading: "Frequently asked questions",
  faq: [
    {
      q: "How do you split the Tehilim among several people?",
      a: "Create a Tehilim session on Petite Jérusalem, select the chapters, then share the link. Everyone reserves the Tehilim they read; the full sefer (150 chapters) is finished far faster together.",
    },
    {
      q: "Can you read Tehilim for someone who is ill?",
      a: "Yes. Sharing Tehilim is often organized for a refua shlema (recovery). You can state the person's name and the intention in the session description.",
    },
    {
      q: "And in memory of someone who has passed away?",
      a: "Sharing Tehilim is also fitting for an ilui neshama, in memory of a loved one, in particular for a hilula or a yahrzeit.",
    },
    {
      q: "Do you need an account to take part?",
      a: "No, you can reserve and read Tehilim as a guest. A free account lets you find your readings again and track your progress.",
    },
  ],
  breadcrumbHome: "Home",
  breadcrumbName: "Share Tehilim",
  articleHeadline: "Share Tehilim: split the Psalms among several people",
};

const TEHILIM_HE: LandingStrings = {
  lang: "he",
  title: "חלוקת תהילים: חלוקת הפרקים בין כמה אנשים | Petite Jérusalem",
  description:
    "חלקו את 150 פרקי התהילים בין כמה אנשים כדי לסיים אותם יחד: לרפואה שלמה של חולה, לעילוי נשמת אדם יקר או להצלחה. בחינם, ללא צורך בחשבון.",
  h1: "חלוקת תהילים בין כמה אנשים",
  lead: "קריאת ספר תהילים שלם (150 הפרקים) אורכת זמן. בחלוקת הפרקים בין כמה אנשים אפשר לסיים אותו בכמה דקות. Petite Jérusalem מאפשר לארגן את החלוקה הזו בחינם ולעקוב אחר הפרקים שכבר נקראו.",
  whyTitle: "לאיזו כוונה?",
  why: [
    "<strong>רפואה שלמה</strong>: לרפואתו של חולה.",
    "<strong>עילוי נשמה</strong>: לזכר ולעילוי נשמתו של נפטר.",
    "<strong>הצלחה</strong>: להצלחה בפרויקט, במבחן או בחתונה.",
    "לרגל <strong>הילולה</strong>, שבת או אירוע קהילתי.",
  ],
  howTitle: "איך לחלק את התהילים",
  how: [
    'צרו <a href="/share-reading">סשן</a> מסוג תהילים וציינו את הכוונה בתיאור.',
    "בחרו את הפרקים (או את כל הספר).",
    "שתפו את הקישור: כל אחד מזמין וקורא את הפרקים שלו, גם כאורח.",
    "עקבו בזמן אמת אחר התהילים שכבר נקראו עד לסיום הספר.",
  ],
  cta: "צרו חלוקת תהילים",
  faqHeading: "שאלות נפוצות",
  faq: [
    {
      q: "איך מחלקים את התהילים בין כמה אנשים?",
      a: "צרו סשן מסוג תהילים ב-Petite Jérusalem, בחרו את הפרקים, ושתפו את הקישור. כל אחד מזמין את התהילים שהוא קורא; הספר השלם (150 פרקים) מסתיים הרבה יותר מהר יחד.",
    },
    {
      q: "אפשר לקרוא תהילים לרפואת חולה?",
      a: "כן. חלוקת תהילים מאורגנת לעיתים קרובות לרפואה שלמה. אפשר לציין את שם האדם ואת הכוונה בתיאור הסשן.",
    },
    {
      q: "ולעילוי נשמת נפטר?",
      a: "חלוקת תהילים מתאימה גם לעילוי נשמה, לזכר אדם יקר, במיוחד לרגל הילולה או יום השנה לפטירה.",
    },
    {
      q: "צריך חשבון כדי להשתתף?",
      a: "לא, אפשר להזמין ולקרוא תהילים כאורח. חשבון חינמי מאפשר למצוא שוב את הקריאות שלך ולעקוב אחר ההתקדמות.",
    },
  ],
  breadcrumbHome: "בית",
  breadcrumbName: "חלוקת תהילים",
  articleHeadline: "חלוקת תהילים: חלוקת הפרקים בין כמה אנשים",
};

export const landingPages: LandingPage[] = [
  landingPage(
    "finirLeChass",
    { priority: 0.7, changefreq: "monthly" },
    { fr: FINIR_FR, en: FINIR_EN, he: FINIR_HE },
    buildLanding,
  ),
  landingPage(
    "partageTehilim",
    { priority: 0.7, changefreq: "monthly" },
    { fr: TEHILIM_FR, en: TEHILIM_EN, he: TEHILIM_HE },
    buildLanding,
  ),
  landingPage(
    "confidentialite",
    { priority: 0.1, changefreq: "yearly" },
    { fr: PRIVACY_FR, en: PRIVACY_EN, he: PRIVACY_HE },
    buildLegal,
  ),
  landingPage(
    "aPropos",
    { priority: 0.3, changefreq: "yearly" },
    { fr: ABOUT_FR, en: ABOUT_EN, he: ABOUT_HE },
    buildLegal,
  ),
  landingPage(
    "mentionsLegales",
    { priority: 0.1, changefreq: "yearly" },
    { fr: LEGAL_FR, en: LEGAL_EN, he: LEGAL_HE },
    buildLegal,
  ),
  landingPage(
    "conditions",
    { priority: 0.1, changefreq: "yearly" },
    { fr: TERMS_FR, en: TERMS_EN, he: TERMS_HE },
    buildLegal,
  ),
];

/**
 * Les pages d'atterrissage, une par langue, pour le prérendu et le sitemap.
 * Elles étaient déjà écrites en anglais et en hébreu, et n'étaient servies à
 * personne : seul le français était prérendu, et rien ne disait aux moteurs
 * que les deux autres existaient.
 */
const landingAsSeoPages: SeoPage[] = landingPages.flatMap((p) =>
  SEO_LOCALES.map((locale) => ({
    file: fileForPath(p.paths[locale]),
    path: p.paths[locale],
    locale,
    alternates: alternatesOf(p.section),
    sitemap: p.sitemap,
    ...p.locales[locale],
  })),
);

// ---- Tehilim par intention (hub + intention pages) ----------------------
//
// Evergreen utility pages answering "which Tehilim to read for …" queries
// (a malade / refoua chelema, mariage, parnassa…). The page opened in the
// site or the app is the reading itself (TehilimIntentionReading.vue): what
// is read for the intention, step by step, the texts one under the other.
// The prerendered body below is what a crawler reads: the same steps, each
// linked to its text. French-only for now (the brief defers i18n). The lists
// are provisional and to be revalidated by a competent person, so each page
// carries a prudent disclaimer.

const TEHILIM_HUB_PATH = "/tehilim";
const SHARE_NEW_SESSION = "/share-reading/new-session";

/** Canonical reading page for Tehilim chapter N. */
const tehilimReaderHref = (n: number): string => `/bibliotheque/tehilim/${n}`;

const intentionPath = (slug: string): string => `${TEHILIM_HUB_PATH}/${slug}`;

/**
 * One step of what is read for an intention, in reading order. A text is
 * named by its catalog key (« corpus/slug », as /bibliotheque/<key> serves
 * it). `note` is inline HTML, shown above the text in the page and in the
 * prerendered body.
 */
export type IntentionStep =
  /** Whole psalms, one under the other. `apart`: read at another time (the shiva). */
  | { kind: "psalms"; title: string; psalms: number[]; note?: string; apart?: boolean }
  /**
   * The stanzas of psalm 119 for the letters of a name, then for the letters
   * of `suffix` (נשמה for a deceased person, קרע שטן for a sick one).
   */
  | { kind: "psalm119"; title: string; suffix: string; note?: string }
  /** Mishnayot `from` to `to` (inclusive, counted from 1) of a chapter. */
  | {
      kind: "mishna";
      title: string;
      text: string;
      chapter: number;
      from: number;
      to: number;
      note?: string;
    }
  /**
   * Passages of a tefila text, by the label of their block. `choices` lets
   * the reader pick one set of blocks (the hachkava for a man or a woman).
   */
  | {
      kind: "tefila";
      title: string;
      text: string;
      blocks?: string[];
      choices?: { label: string; blocks: string[] }[];
      note?: string;
    };

/** A step that reads part of a text rather than whole psalms (IntentionPassage.vue). */
export type PassageStep = Exclude<IntentionStep, { kind: "psalms" }>;

type Intention = {
  /** URL slug, lowercase and without accents (e.g. "refoua-chelema"). */
  slug: string;
  title: string;
  description: string;
  h1: string;
  /** Intro paragraph(s), inline HTML. */
  lead: string;
  /**
   * In the app, where the SEO lead is not shown: one sentence saying what the
   * page holds. Without it, the page names its psalms.
   */
  appIntro?: string;
  /** Short label + blurb used on the hub card and breadcrumb. */
  cardTitle: string;
  cardDesc: string;
  /** Slugs of related intentions for internal linking (unknown slugs are ignored). */
  related: string[];
  faq: { q: string; a: string }[];
} & (
  | {
      /** Recommended psalm numbers, in reading order: the whole reading. */
      psalms: number[];
      /** Optional extra note shown under the psalm list (inline HTML). */
      psalmsNote?: string;
      steps?: never;
    }
  | {
      /** What is read, step by step, when it is more than psalms alone. */
      steps: IntentionStep[];
      psalms?: never;
      psalmsNote?: never;
    }
);

const INTENTIONS: Intention[] = [
  {
    slug: "refoua-chelema",
    title: "Tehilim pour un malade (refoua chelema) | Petite Jérusalem",
    description:
      "Quels Tehilim lire pour la refoua chelema (guérison d'un malade) : psaumes 20, 121, 6, 30 et 38, à lire seul ou à plusieurs pour aller plus vite.",
    h1: "Tehilim pour la guérison d'un malade (refoua chelema)",
    lead: "La <strong>refoua chelema</strong> est la prière pour la guérison complète d'un malade. On a coutume de lire certains Tehilim (Psaumes) en pensant à la personne souffrante. Lus à plusieurs, en se répartissant les chapitres, ils se terminent bien plus vite.",
    steps: [
      {
        kind: "psalms",
        title: "Les Tehilim",
        psalms: [20, 121, 6, 30, 38],
        note: "L'usage est de prier pour la personne avec son prénom hébraïque suivi de celui de sa mère (par ex. «&nbsp;Untel ben Unetelle&nbsp;»).",
      },
      {
        kind: "psalm119",
        title: "Le psaume 119, selon le prénom",
        suffix: "קרע שטן",
        note: "Beaucoup ajoutent les strophes du psaume 119 qui commencent par les lettres du prénom du malade, puis celles des mots קרע שטן («&nbsp;déchire l'accusateur&nbsp;»).",
      },
    ],
    cardTitle: "Refoua chelema (guérison d'un malade)",
    cardDesc: "Les psaumes à lire pour la guérison d'une personne malade.",
    related: ["accouchement", "protection"],
    faq: [
      {
        q: "Quels Tehilim lire pour un malade ?",
        a: "On lit traditionnellement les psaumes 20, 121, 6, 30 et 38 pour une refoua chelema. Beaucoup ajoutent le psaume 119 selon les lettres du prénom du malade. En cas de doute, demandez conseil à votre rav.",
      },
      {
        q: "Comment lire les Tehilim pour la guérison à plusieurs ?",
        a: "Créez une session de partage de Tehilim sur Petite Jérusalem, indiquez le nom du malade, puis partagez le lien. Chacun lit quelques psaumes et l'on termine bien plus vite, ensemble.",
      },
      {
        q: "Faut-il mentionner le nom du malade ?",
        a: "L'usage est de prier pour la personne en utilisant son prénom hébraïque suivi de celui de sa mère (par ex. « Untel ben Unetelle »). Vous pouvez l'indiquer dans la description de la session de partage.",
      },
      {
        q: "Est-ce gratuit ?",
        a: "Oui, Petite Jérusalem est entièrement gratuit, et l'on peut participer même sans créer de compte.",
      },
    ],
  },
  {
    slug: "mariage",
    title: "Tehilim pour le mariage (zivoug) | Petite Jérusalem",
    description:
      "Quels Tehilim lire pour trouver son conjoint (zivoug) : psaumes 32, 38, 70, 71, 121, 124 et 133, à lire seul ou à plusieurs pour aller plus vite.",
    h1: "Tehilim pour trouver son conjoint (zivoug)",
    lead: "Le <strong>zivoug</strong> désigne l'âme sœur, le conjoint que l'on cherche à rencontrer. On a coutume de lire certains Tehilim (Psaumes) en priant pour trouver son conjoint et fonder un foyer. Lus à plusieurs, ils se terminent plus vite.",
    psalms: [32, 38, 70, 71, 121, 124, 133],
    psalmsNote:
      "Certains lisent aussi les psaumes 23 et 25, notamment avant et le jour du mariage.",
    cardTitle: "Mariage (zivoug)",
    cardDesc: "Les psaumes à lire pour trouver son conjoint et fonder un foyer.",
    related: ["reussite", "parnassa"],
    faq: [
      {
        q: "Quels Tehilim lire pour trouver son conjoint ?",
        a: "On lit traditionnellement les psaumes 32, 38, 70, 71, 121, 124 et 133 pour le zivoug. Certains ajoutent les psaumes 23 et 25. En cas de doute, demandez conseil à votre rav.",
      },
      {
        q: "Peut-on lire ces Tehilim à plusieurs ?",
        a: "Oui. Créez une session de partage de Tehilim, indiquez l'intention (et le prénom concerné), puis partagez le lien : chacun lit quelques psaumes et l'on termine bien plus vite, ensemble.",
      },
      {
        q: "Quand les lire ?",
        a: "Il n'y a pas de moment imposé ; beaucoup les lisent régulièrement. Les psaumes 23 et 25 sont en particulier lus avant et le jour du mariage.",
      },
    ],
  },
  {
    slug: "parnassa",
    title: "Tehilim pour la parnassa (subsistance) | Petite Jérusalem",
    description:
      "Quels Tehilim lire pour la parnassa (subsistance, réussite financière) : psaumes 23, 24 et 32, et la cure de 40 jours (20, 21, 23, 24, 29, 91).",
    h1: "Tehilim pour la parnassa (subsistance)",
    lead: "La <strong>parnassa</strong> est la subsistance, ce qui permet de subvenir à ses besoins. On a coutume de lire certains Tehilim (Psaumes) en priant pour une parnassa sereine et une réussite dans son travail.",
    psalms: [23, 24, 32],
    psalmsNote:
      "Il existe aussi une coutume de « cure » sur 40 jours&nbsp;: lire chaque jour les psaumes 20, 21, 23, 24, 29 et 91.",
    cardTitle: "Parnassa (subsistance)",
    cardDesc: "Les psaumes à lire pour la subsistance et la réussite financière.",
    related: ["reussite", "protection"],
    faq: [
      {
        q: "Quels Tehilim lire pour la parnassa ?",
        a: "On cite souvent les psaumes 23, 24 et 32 pour la parnassa. Une coutume consiste aussi à lire pendant 40 jours les psaumes 20, 21, 23, 24, 29 et 91. En cas de doute, demandez conseil à votre rav.",
      },
      {
        q: "Comment les lire à plusieurs ?",
        a: "Créez une session de partage de Tehilim, précisez l'intention, partagez le lien : chacun lit ses psaumes et l'on avance ensemble.",
      },
      {
        q: "Qu'est-ce que la cure de 40 jours ?",
        a: "C'est l'usage de lire chaque jour, pendant 40 jours consécutifs, un ensemble de psaumes (ici 20, 21, 23, 24, 29 et 91) avec une intention particulière.",
      },
    ],
  },
  {
    slug: "protection",
    title: "Tehilim pour la protection | Petite Jérusalem",
    description:
      "Quels Tehilim lire pour la protection (danger, voyage, mauvais œil) : psaumes 91, 121, 20, 120, 3 et 34, à lire seul ou à plusieurs.",
    h1: "Tehilim pour la protection (danger, voyage, mauvais œil)",
    lead: "On a coutume de lire certains Tehilim (Psaumes) pour demander la <strong>protection</strong> de D.ieu&nbsp;: avant un voyage, en cas de danger, ou contre le mauvais œil (ayin hara).",
    psalms: [91, 121, 20, 120, 3, 34],
    psalmsNote:
      "Contre le mauvais œil (ayin hara), on cite en particulier le psaume 31. Pour un voyage, on récite aussi la Tefilat haderekh (prière du voyageur).",
    cardTitle: "Protection (danger, voyage)",
    cardDesc: "Les psaumes à lire pour la protection, le voyage et contre le mauvais œil.",
    related: ["refoua-chelema", "accouchement"],
    faq: [
      {
        q: "Quels Tehilim lire pour être protégé ?",
        a: "On cite souvent les psaumes 91, 121, 20, 120, 3 et 34 pour la protection. Contre le mauvais œil, on ajoute le psaume 31. En cas de doute, demandez conseil à votre rav.",
      },
      {
        q: "Quel psaume lire avant un voyage ?",
        a: "Le psaume 121 est très lu avant un voyage, en plus de la Tefilat haderekh (prière du voyageur).",
      },
      {
        q: "Peut-on les lire à plusieurs ?",
        a: "Oui. Créez une session de partage de Tehilim, indiquez l'intention et partagez le lien pour lire ensemble.",
      },
    ],
  },
  {
    slug: "iloui-nechama",
    title: "Tehilim et prières pour un défunt (ilouï nechama) | Petite Jérusalem",
    description:
      "Ce qu'on lit pour un défunt : les Tehilim 33, 16, 17, 72, 91, 104 et 130, le psaume 119 selon le prénom, la Michna (Mikvaot 7), le Kaddich et la Hachkava.",
    h1: "Tehilim et prières à la mémoire d'un défunt (ilouï nechama)",
    lead: "L'<strong>ilouï nechama</strong> est l'élévation de l'âme d'un défunt. Sur la tombe, à la hiloula (l'anniversaire du décès) ou pendant le deuil, on lit des Tehilim (Psaumes), on étudie la Michna à sa mémoire, puis on dit le Kaddich et la Hachkava. Tout est ici, dans l'ordre, les textes les uns sous les autres.",
    appIntro:
      "Ce qu'on lit à la mémoire d'un défunt, dans l'ordre&nbsp;: les Tehilim, le psaume 119 selon son prénom, la Michna, le Kaddich et la Hachkava.",
    steps: [
      {
        kind: "tefila",
        title: "En arrivant au cimetière",
        text: "brahot/hachkava",
        blocks: ["Bénédiction du cimetière"],
        note: "Qui n'a pas vu de tombes juives depuis trente jours dit cette bénédiction en arrivant au cimetière. À la maison, on commence directement par les Tehilim.",
      },
      {
        kind: "psalms",
        title: "Les Tehilim",
        psalms: [33, 16, 17, 72, 91, 104, 130],
        note: "Les sept psaumes que l'on lit sur la tombe ou à la mémoire du défunt, dans cet ordre.",
      },
      {
        kind: "psalm119",
        title: "Le psaume 119, selon le prénom",
        suffix: "נשמה",
        note: "Le psaume 119 compte vingt-deux strophes de huit versets, une par lettre de l'alphabet. On lit celles des lettres du prénom du défunt, puis celles du mot נשמה (nechama, l'âme).",
      },
      {
        kind: "tefila",
        title: "Kaddich",
        text: "sidour/kaddich",
        blocks: ["Kaddich yehé chelama"],
        note: "Après les Tehilim, s'il y a un minyan (dix hommes), on dit le Kaddich.",
      },
      {
        kind: "mishna",
        title: "L'étude de la Michna",
        text: "michna/mikvaot",
        chapter: 7,
        from: 4,
        to: 7,
        note: "On étudie à la mémoire du défunt les michnayot 4 à 7 du chapitre 7 de Mikvaot&nbsp;: leurs premières lettres forment le mot נשמה (l'âme). Beaucoup y ajoutent des michnayot qui commencent par les lettres du prénom du défunt.",
      },
      {
        kind: "mishna",
        title: "Rabbi 'Hanania ben 'Akachia",
        text: "michna/makkot",
        chapter: 3,
        from: 16,
        to: 16,
        note: "L'étude se conclut par cette michna, avant le Kaddich 'al Israël.",
      },
      {
        kind: "tefila",
        title: "Kaddich 'al Israël",
        text: "sidour/kaddich",
        blocks: ["Kaddich 'al Israël"],
        note: "Le Kaddich qui suit une étude, avec un minyan.",
      },
      {
        kind: "tefila",
        title: "La Hachkava",
        text: "brahot/hachkava",
        choices: [
          { label: "Pour un homme", blocks: ["Pour un homme", "Pour un homme d'étude"] },
          { label: "Pour une femme", blocks: ["Pour une femme", "Pour une femme de valeur"] },
        ],
        note: "La prière pour le repos de l'âme du défunt. À la place du nom, on dit le prénom du défunt suivi de celui de son père ou de sa mère, selon l'usage.",
      },
      {
        kind: "psalms",
        title: "Pendant les sept jours de deuil",
        psalms: [49],
        apart: true,
        note: "Dans la maison de deuil, on a coutume de lire le psaume 49 après les offices, pendant la chiv'a. Les jours où l'on ne dit pas les supplications (ta'hanoun), beaucoup lisent à la place le psaume 16.",
      },
    ],
    cardTitle: "Ilouï nechama (mémoire d'un défunt)",
    cardDesc:
      "Les psaumes, la Michna, le Kaddich et la Hachkava, pour l'élévation de l'âme d'un proche disparu.",
    related: ["refoua-chelema", "protection"],
    faq: [
      {
        q: "Quels Tehilim lire pour un défunt ?",
        a: "On lit traditionnellement les psaumes 33, 16, 17, 72, 91, 104 et 130 pour un ilouï nechama, ainsi que les sections du psaume 119 correspondant aux lettres du prénom du défunt et au mot נשמה. En cas de doute, demandez conseil à votre rav.",
      },
      {
        q: "Qu'est-ce que le psaume 119 selon le prénom ?",
        a: "Le psaume 119 est divisé en sections de huit versets, une par lettre de l'alphabet hébraïque. On lit les sections correspondant aux lettres du prénom du défunt, puis celles du mot נשמה (Nechama).",
      },
      {
        q: "Quelles michnayot étudier pour un défunt ?",
        a: "Les michnayot 4 à 7 du chapitre 7 de Mikvaot, qui commencent par les lettres du mot נשמה, et des michnayot qui commencent par les lettres du prénom du défunt. On conclut par la michna de Rabbi 'Hanania ben 'Akachia et le Kaddich 'al Israël.",
      },
      {
        q: "Que dit-on après les Tehilim et l'étude ?",
        a: "Avec un minyan, le Kaddich après les Tehilim et le Kaddich 'al Israël après l'étude. On termine par la Hachkava, la prière pour le repos de l'âme, dite pour un homme ou pour une femme.",
      },
      {
        q: "Comment organiser une lecture à plusieurs ?",
        a: "Créez une session de partage de Tehilim à la mémoire du défunt et partagez le lien à la famille et aux proches : chacun lit quelques psaumes, souvent avant la hiloula.",
      },
    ],
  },
  {
    slug: "accouchement",
    title: "Tehilim pour l'accouchement et la grossesse | Petite Jérusalem",
    description:
      "Quels Tehilim lire pour la grossesse et l'accouchement : surtout le psaume 20, ainsi que 22, 91 et 1, à lire seul ou à plusieurs.",
    h1: "Tehilim pour la grossesse et l'accouchement",
    lead: "On a coutume de lire des Tehilim (Psaumes) pour une grossesse sereine et un accouchement facile, pour la mère comme pour l'enfant à naître.",
    psalms: [20, 22, 91, 1],
    psalmsNote:
      "Le psaume 20 est le plus cité. Une liste élargie attribuée au Rav 'Haïm Kanievsky comprend les psaumes 1 à 4, 21 à 24, 33 à 47, 72 à 86 et 90.",
    cardTitle: "Grossesse & accouchement",
    cardDesc: "Les psaumes à lire pour une grossesse et un accouchement sereins.",
    related: ["refoua-chelema", "protection"],
    faq: [
      {
        q: "Quel Tehilim lire pour un accouchement ?",
        a: "Le psaume 20 est le plus cité pour l'accouchement ; on lit aussi les psaumes 22, 91 et 1. En cas de doute, demandez conseil à votre rav.",
      },
      {
        q: "Y a-t-il une liste plus longue ?",
        a: "Oui, une liste élargie attribuée au Rav 'Haïm Kanievsky comprend les psaumes 1 à 4, 21 à 24, 33 à 47, 72 à 86 et 90.",
      },
      {
        q: "Peut-on les lire à plusieurs ?",
        a: "Oui. La famille et les amis peuvent se répartir les psaumes via une session de partage, pour les terminer ensemble avant l'accouchement.",
      },
    ],
  },
  {
    slug: "reussite",
    title: "Tehilim pour la réussite (hatslakha) | Petite Jérusalem",
    description:
      "Quels Tehilim lire pour la réussite (hatslakha), pour un examen, un projet ou une entreprise : psaumes 4, 20, 32 et 90, à lire seul ou à plusieurs.",
    h1: "Tehilim pour la réussite (hatslakha)",
    lead: "La <strong>hatslakha</strong> est la réussite, la bénédiction dans ce que l'on entreprend&nbsp;: un examen, un projet, une nouvelle entreprise. On a coutume de lire des Tehilim (Psaumes) pour la demander.",
    psalms: [4, 20, 32, 90],
    psalmsNote:
      'Plusieurs de ces psaumes rejoignent ceux que l\'on lit pour la <a href="/tehilim/parnassa">parnassa</a>.',
    cardTitle: "Réussite (hatslakha)",
    cardDesc: "Les psaumes à lire pour la réussite d'un examen, d'un projet ou d'une entreprise.",
    related: ["parnassa", "mariage"],
    faq: [
      {
        q: "Quels Tehilim lire pour réussir un examen ou un projet ?",
        a: "On cite les psaumes 4, 20, 32 et 90 pour la hatslakha (réussite). En cas de doute, demandez conseil à votre rav.",
      },
      {
        q: "Quelle différence avec la parnassa ?",
        a: "La parnassa concerne spécifiquement la subsistance et la réussite financière ; la hatslakha vise la réussite en général. Les listes se recoupent en partie.",
      },
      {
        q: "Peut-on les lire à plusieurs ?",
        a: "Oui. Créez une session de partage de Tehilim, précisez l'intention et partagez le lien pour lire ensemble.",
      },
    ],
  },
];

const intentionBySlug = new Map(INTENTIONS.map((i) => [i.slug, i]));

/** What the intention pages read, by slug (TehilimIntentionReading.vue). */
export type TehilimIntention = Intention;
export const tehilimIntentionBySlug: ReadonlyMap<string, TehilimIntention> = intentionBySlug;

/** The steps of an intention: its own, or its psalms (with their note) as the one step. */
export function intentionSteps(it: Intention): IntentionStep[] {
  if (it.steps) return it.steps;
  return [{ kind: "psalms", title: "Les Tehilim", psalms: it.psalms, note: it.psalmsNote }];
}

/** « 20, 121, 6, 30 et 38 »: numbers listed the French way. */
function frenchList(numbers: number[]): string {
  if (numbers.length <= 1) return numbers.join("");
  return `${numbers.slice(0, -1).join(", ")} et ${numbers[numbers.length - 1]}`;
}

/** The sentence the app shows under the title, where the site has its lead (inline HTML). */
export function intentionAppIntro(it: Intention): string {
  if (it.appIntro) return it.appIntro;
  const psalms = intentionSteps(it).flatMap((step) => (step.kind === "psalms" ? step.psalms : []));
  return `${psalms.length > 1 ? "Les Tehilim" : "Le Tehilim"} ${frenchList(psalms)}, à lire les uns après les autres.`;
}

/** Where a step's text is read in the library (the prerendered body links to it). */
function stepTextHref(step: PassageStep): string {
  if (step.kind === "psalm119") return tehilimReaderHref(119);
  if (step.kind === "mishna") return `/bibliotheque/${step.text}/${step.chapter}`;
  return `/bibliotheque/${step.text}`;
}

/** One step in the prerendered body: its title, its note, and where its text is read. */
function stepHtml(step: IntentionStep): string {
  const note = step.note ? `<p>${step.note}</p>` : "";
  const body =
    step.kind === "psalms"
      ? `<ul class="tehilim-psalms">
        ${step.psalms.map((n) => `<li><a href="${tehilimReaderHref(n)}">Tehilim ${n}</a></li>`).join("\n        ")}
      </ul>`
      : `<p><a href="${stepTextHref(step)}">Lire le texte</a></p>`;
  return `<h3>${step.title}</h3>
      ${note}
      ${body}`;
}

/**
 * The end of an intention page on the website, after the reading: how to
 * share it, the questions, the other intentions. The app ends with the
 * reading, without links to other pages under it.
 */
export function intentionWebFooterHtml(it: Intention): string {
  const related = it.related
    .map((slug) => intentionBySlug.get(slug))
    .filter((r): r is Intention => Boolean(r))
    .map((r) => `<li><a href="${intentionPath(r.slug)}">${r.cardTitle}</a></li>`)
    .join("\n        ");

  return `
    <section class="seo-section">
      <h2>Comment partager ces Tehilim</h2>
      <ol>
        <li>Créez une <a href="${SHARE_NEW_SESSION}">session de partage</a> de type Tehilim et précisez l'intention (et le nom concerné) dans la description.</li>
        <li>Sélectionnez les chapitres à lire, ou tout le sefer Tehilim.</li>
        <li>Partagez le lien avec votre famille, vos amis ou votre communauté&nbsp;: chacun réserve et lit ses chapitres, même sans compte.</li>
        <li>Suivez la progression en temps réel jusqu'à terminer les Tehilim ensemble.</li>
      </ol>
      <p><a class="seo-cta" href="${SHARE_NEW_SESSION}">Organiser un partage de Tehilim</a></p>
    </section>

    ${faqHtml(it.faq, "Questions fréquentes")}

    <section class="seo-section">
      <h2>Autres intentions &amp; ressources</h2>
      <ul>
        ${related ? related + "\n        " : ""}<li><a href="${TEHILIM_HUB_PATH}">Toutes les intentions (Tehilim par intention)</a></li>
        <li><a href="/partage-tehilim">Partage de Tehilim à plusieurs</a></li>
        <li><a href="/bibliotheque">Bibliothèque</a></li>
      </ul>
    </section>`;
}

/** Build one intention page (body + head metadata + JSON-LD) as a SeoPage. */
function buildIntention(it: Intention): SeoPage {
  const path = intentionPath(it.slug);
  const steps = intentionSteps(it);

  const bodyHtml = `
  <main class="seo-article">
    <h1>${it.h1}</h1>
    <p class="seo-lead">${it.lead}</p>

    <p><a class="seo-cta" href="${SHARE_NEW_SESSION}">Organiser un partage de Tehilim pour cette intention</a></p>

    <section class="seo-section" aria-labelledby="psaumes-title">
      <h2 id="psaumes-title">${steps.length > 1 ? "Ce qu'on lit, dans l'ordre" : "Psaumes (Tehilim) à lire"}</h2>
      ${steps.map(stepHtml).join("\n      ")}
    </section>
${intentionWebFooterHtml(it)}
  </main>`;

  return {
    file: `tehilim/${it.slug}.html`,
    path,
    title: it.title,
    description: it.description,
    sitemap: { priority: 0.8, changefreq: "monthly" },
    bodyHtml,
    jsonLd: [
      breadcrumb([
        { name: "Accueil", path: "/" },
        { name: "Tehilim par intention", path: TEHILIM_HUB_PATH },
        { name: it.cardTitle, path },
      ]),
      faqJsonLd(it.faq),
    ],
  };
}

/** Build the hub page listing every intention. */
function buildTehilimHub(): SeoPage {
  const rows = INTENTIONS.map(
    (it) => `
        <li>
          <a href="${intentionPath(it.slug)}">
            <span class="tehilim-list-title">${it.cardTitle}</span>
            <span class="tehilim-list-desc">${it.cardDesc}</span>
          </a>
        </li>`,
  ).join("");

  const bodyHtml = `
  <main class="seo-article">
    <h1>Tehilim par intention</h1>
    <p class="seo-lead">
      À chaque moment de la vie correspondent des Tehilim (Psaumes) que l'on a coutume de lire&nbsp;:
      pour la guérison d'un malade, à la mémoire d'un défunt, pour la subsistance ou la protection…
      Retrouvez les psaumes traditionnellement lus pour chaque intention, et organisez un partage
      pour les terminer à plusieurs.
    </p>

    <p><a class="seo-cta" href="${SHARE_NEW_SESSION}">Organiser un partage de Tehilim</a></p>

    <section class="seo-section">
      <h2>Choisir une intention</h2>
      <ul class="tehilim-list">${rows}
      </ul>
    </section>

    <section class="seo-section seo-web-only">
      <h2>Lire les Tehilim à plusieurs</h2>
      <p>
        Lire un sefer Tehilim entier (150 psaumes) prend du temps&nbsp;; en se répartissant les
        chapitres, un groupe peut le terminer en quelques minutes. Découvrez comment
        <a href="/partage-tehilim">partager les Tehilim à plusieurs</a> ou lancez directement une
        <a href="${SHARE_NEW_SESSION}">session de partage</a>.
      </p>
    </section>
  </main>`;

  return {
    file: "tehilim.html",
    path: TEHILIM_HUB_PATH,
    title: "Tehilim par intention : quels psaumes lire | Petite Jérusalem",
    description:
      "Quels Tehilim (Psaumes) lire selon l'intention : guérison d'un malade (refoua chelema), à la mémoire d'un défunt, parnassa, protection… Listes des psaumes et partage à plusieurs.",
    sitemap: { priority: 0.9, changefreq: "monthly" },
    bodyHtml,
    jsonLd: [
      breadcrumb([
        { name: "Accueil", path: "/" },
        { name: "Tehilim par intention", path: TEHILIM_HUB_PATH },
      ]),
      {
        "@context": "https://schema.org",
        "@type": "ItemList",
        name: "Tehilim par intention",
        itemListElement: INTENTIONS.map((it, i) => ({
          "@type": "ListItem",
          position: i + 1,
          name: it.cardTitle,
          url: `${SITE_URL}${intentionPath(it.slug)}`,
        })),
      },
    ],
  };
}

// ---- Guides : pages de fond servies par SeoGuidePage.vue ----------------
//
// Pages explicatives, sans heure calculée : elles répondent aux recherches
// « c'est quoi alot hachahar », « à quelle heure finit le Chéma », « plag
// hamin'ha » que les pages d'horaires ne peuvent pas porter (elles portent des
// heures, pas des définitions). Le contenu vit ici, dans seoPages.ts, et non
// dans zmanimSeoPages.ts : rien à calculer, donc rien qui demande hebcal.
//
// Les trois langues, chacune à son adresse (/zmanim, /en/zmanim, /he/zmanim) :
// le texte est écrit dans chaque langue, pas transposé du français, parce
// qu'on ne cherche pas « fin du Chéma » en anglais mais « sof zman shema ».

/** Une page de fond, dans une langue, à son adresse. */
function buildGuidePage(locale: Locale): SeoPage {
  const path = sectionPath("zmanim", locale);
  const s = ZMANIM_GUIDE[locale]({
    horaires: sectionPath("horaires", locale),
    calendrier: sectionPath("calendrier", locale),
  });
  const sections = s.sections
    .map(
      (section) => `
    <section class="seo-section">
      <h2>${section.h2}</h2>
      ${section.html}
    </section>`,
    )
    .join("\n");

  return {
    file: fileForPath(path),
    path,
    locale,
    alternates: alternatesOf("zmanim"),
    title: s.title,
    description: s.description,
    sitemap: { priority: 0.7, changefreq: "monthly" },
    bodyHtml: `
  <main class="seo-article">
    <h1>${s.h1}</h1>
    <p class="seo-lead">${s.lead}</p>
${sections}

    ${faqHtml(s.faq, s.faqHeading)}
  </main>`,
    jsonLd: [
      breadcrumb([
        { name: s.breadcrumbHome, path: sectionPath("home", locale) },
        { name: s.breadcrumbName, path },
      ]),
      faqJsonLd(s.faq),
      {
        "@context": "https://schema.org",
        "@type": "Article",
        headline: s.headline,
        inLanguage: s.lang,
        mainEntityOfPage: `${SITE_URL}${path}`,
        publisher: { "@type": "Organization", name: SITE_NAME, url: SITE_URL },
      },
    ],
  };
}

/** Pages de fond, rendues à l'identique par le prérendu et par SeoGuidePage.vue. */
export const guidePages: SeoPage[] = SEO_LOCALES.map(buildGuidePage);

export const tehilimHub: SeoPage = buildTehilimHub();
export const tehilimIntentionPages: SeoPage[] = INTENTIONS.map(buildIntention);
/** Hub + intention pages, consumed at runtime by TehilimPage.vue. */
export const tehilimPages: SeoPage[] = [tehilimHub, ...tehilimIntentionPages];

/** All pages that the prerender script turns into static HTML files. */
export const allPages: SeoPage[] = [
  ...appPages,
  ...localizedHomePages,
  ...landingAsSeoPages,
  ...tehilimPages,
  ...guidePages,
];

// ---- Pure HTML transforms (shared by prerender + tests) -----------------

function replaceTitle(html: string, title: string): string {
  return html.replace(
    /<title>[\s\S]*?<\/title>/,
    `<title>${escapeAttr(searchTitle(title))}</title>`,
  );
}

function replaceMetaContent(
  html: string,
  attr: "name" | "property",
  value: string,
  content: string,
): string {
  const re = new RegExp(
    `(<meta\\b[^>]*\\b${attr}="${value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}"[^>]*\\bcontent=")[\\s\\S]*?(")`,
  );
  return html.replace(re, (_m, p1, p2) => `${p1}${escapeAttr(content)}${p2}`);
}

function replaceCanonical(html: string, href: string): string {
  return html.replace(
    /(<link\b[^>]*rel="canonical"[^>]*href=")[^"]*(")/,
    (_m, p1, p2) => `${p1}${escapeAttr(href)}${p2}`,
  );
}

/**
 * Inject page-specific `<head>` metadata (title, description, OG/Twitter,
 * canonical, robots) into the built `index.html` template. Pure; unit-tested.
 */
export function injectMeta(template: string, page: SeoPage): string {
  const url = `${SITE_URL}${page.path}`;
  const locale = page.locale ?? DEFAULT_SEO_LOCALE;
  let html = template;

  html = replaceLang(html, locale);
  html = replaceTitle(html, page.title);
  html = replaceMetaContent(html, "name", "description", page.description);
  html = replaceMetaContent(html, "property", "og:title", page.title);
  html = replaceMetaContent(html, "property", "og:description", page.description);
  html = replaceMetaContent(html, "property", "og:url", url);
  html = replaceMetaContent(html, "name", "twitter:title", page.title);
  html = replaceMetaContent(html, "name", "twitter:description", page.description);
  // The section's banner, in the page's language (src/content/ogBanners.ts).
  const image = ogImageOf(page.path, locale);
  html = replaceMetaContent(html, "property", "og:image", image.url);
  html = replaceMetaContent(html, "property", "og:image:alt", image.alt);
  html = replaceMetaContent(html, "name", "twitter:image", image.url);
  html = replaceCanonical(html, url);
  // Smart App Banner iOS : l'app doit s'ouvrir sur la page que Safari
  // affiche, pas sur l'accueil (voir index.html).
  html = replaceMetaContent(
    html,
    "name",
    "apple-itunes-app",
    `app-id=${APPLE_APP_ID}, app-argument=${url}`,
  );

  if (page.robots) {
    html = replaceMetaContent(html, "name", "robots", page.robots);
  }

  html = replaceOgLocale(html, locale);
  html = injectAlternates(html, page.alternates);

  return html;
}

/**
 * `lang` et `dir` du document : sans eux, une page hébraïque s'affiche de
 * gauche à droite tant que Vue n'a pas pris la main, et se déclare française
 * aux moteurs.
 */
function replaceLang(html: string, locale: SeoLocale): string {
  const dir = HTML_DIR[locale];
  return html.replace(
    /<html\b[^>]*>/,
    `<html lang="${HTML_LANG[locale]}"${dir === "rtl" ? ' dir="rtl"' : ""}>`,
  );
}

/** `og:locale` suit la langue de la page ; les autres deviennent alternates. */
function replaceOgLocale(html: string, locale: SeoLocale): string {
  const others = SEO_LOCALES.filter((l) => l !== locale);
  const alternates = others
    .map((l) => `<meta property="og:locale:alternate" content="${OG_LOCALE[l]}" />`)
    .join("\n    ");
  return html
    .replace(
      /<meta property="og:locale" content="[^"]*" \/>/,
      `<meta property="og:locale" content="${OG_LOCALE[locale]}" />`,
    )
    .replace(/\s*<meta property="og:locale:alternate" content="[^"]*" \/>/g, "")
    .replace(/(<meta property="og:locale" content="[^"]*" \/>)/, `$1\n    ${alternates}`);
}

/**
 * Les `hreflang` : chaque langue déclare ses sœurs, et se déclare elle-même
 * (Google le demande). Le français porte en plus `x-default` : c'est la page
 * servie à qui ne parle aucune des trois.
 */
function injectAlternates(html: string, alternates?: Alternates): string {
  if (!alternates) return html;
  const links = SEO_LOCALES.filter((locale) => alternates[locale]).map(
    (locale) =>
      `<link rel="alternate" hreflang="${HREFLANG[locale]}" href="${escapeAttr(`${SITE_URL}${alternates[locale]}`)}" />`,
  );
  const fallback = alternates[DEFAULT_SEO_LOCALE];
  if (fallback) {
    links.push(
      `<link rel="alternate" hreflang="x-default" href="${escapeAttr(`${SITE_URL}${fallback}`)}" />`,
    );
  }
  if (!links.length) return html;
  return html.replace("</head>", `    ${links.join("\n    ")}\n  </head>`);
}

/** Inject crawlable body content + extra JSON-LD into the shell. Pure. */
export function injectBody(template: string, page: SeoPage): string {
  let html = template;

  const body = `${page.bodyHtml}\n${footerHtml(page.locale ?? DEFAULT_SEO_LOCALE)}`;
  // The built shell ships an empty `<div id="app"></div>`; fill it so non-JS
  // crawlers see the content. Vue clears and re-renders #app on mount.
  html = html.replace(/(<div id="app">)(<\/div>)/, (_m, open, close) => `${open}${body}${close}`);

  if (page.jsonLd?.length) {
    const blocks = page.jsonLd
      // `<` échappé : un « </script> » dans un contenu fermerait la balise.
      .map(
        (obj) =>
          `<script type="application/ld+json">\n${JSON.stringify(obj).replace(/</g, "\\u003c")}\n</script>`,
      )
      .join("\n    ");
    html = html.replace("</head>", `    ${blocks}\n  </head>`);
  }

  return html;
}

/** Full transform: built shell + page → final static HTML. Pure. */
export function renderPage(template: string, page: SeoPage): string {
  return injectBody(injectMeta(template, page), page);
}

/**
 * Le shell `app.html` servi par la réécriture attrape-tout : toutes les routes
 * non prérendues (/profile, /share-reading/new-session…) sont servies par lui.
 * Il ne doit donc revendiquer ni le canonique ni l'og:url de l'accueil, sinon
 * chaque route profonde se déclare copie de la page d'accueil auprès des
 * moteurs (motif « Page en double » de la Search Console). Les vues posent le
 * bon canonique au montage (seoService), y compris en le créant s'il manque.
 */
export function buildAppShell(template: string): string {
  return template
    .replace(/<link rel="canonical"[^>]*>\s*/, "")
    .replace(/<meta property="og:url"[^>]*>\s*/, "");
}

/** Les `<xhtml:link>` d'une entrée de sitemap : la même page, langue par langue. */
function alternateLinks(alternates?: Alternates): string[] {
  if (!alternates) return [];
  const links = SEO_LOCALES.filter((locale) => alternates[locale]).map(
    (locale) =>
      `    <xhtml:link rel="alternate" hreflang="${HREFLANG[locale]}" href="${SITE_URL}${alternates[locale]}" />`,
  );
  const fallback = alternates[DEFAULT_SEO_LOCALE];
  if (fallback) {
    links.push(
      `    <xhtml:link rel="alternate" hreflang="x-default" href="${SITE_URL}${fallback}" />`,
    );
  }
  return links;
}

export type SitemapEntry = {
  path: string;
  priority: number;
  changefreq: string;
  /** Les URL sœurs, quand la page existe dans plusieurs langues. */
  alternates?: Alternates;
  /**
   * La date de dernière modification (AAAA-MM-JJ) de cette page, quand on la
   * connaît (dernier commit du fichier dont elle est faite, voir
   * scripts/lib/lastmod.mjs). Absente, c'est la date passée au sitemap.
   */
  lastmod?: string;
};

/** Les entrées de sitemap des pages déclarées ici (celles qui l'acceptent). */
export function sitemapEntriesOfPages(): SitemapEntry[] {
  return allPages
    .filter((p) => p.sitemap !== false)
    .map((p) => {
      const s = p.sitemap || { priority: 0.5, changefreq: "weekly" };
      return {
        path: p.path,
        priority: s.priority,
        changefreq: s.changefreq,
        alternates: p.alternates,
      };
    });
}

/**
 * Un fichier sitemap (urlset) à partir d'entrées. `lastmod` est la date par
 * défaut (AAAA-MM-JJ) des entrées qui n'en portent pas.
 */
export function buildSitemapFile(lastmod: string, entries: SitemapEntry[]): string {
  const urls = entries
    .map((s) =>
      [
        "  <url>",
        `    <loc>${SITE_URL}${s.path === "/" ? "/" : s.path}</loc>`,
        ...alternateLinks(s.alternates),
        `    <lastmod>${s.lastmod ?? lastmod}</lastmod>`,
        `    <changefreq>${s.changefreq}</changefreq>`,
        `    <priority>${s.priority.toFixed(1)}</priority>`,
        "  </url>",
      ].join("\n"),
    )
    .join("\n");

  // xmlns:xhtml n'est déclaré que si des alternates existent : un espace de
  // noms inutilisé dans chaque sitemap n'apprendrait rien à personne.
  const xhtml = urls.includes("<xhtml:link") ? ' xmlns:xhtml="http://www.w3.org/1999/xhtml"' : "";
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"${xhtml}>\n${urls}\n</urlset>\n`;
}

/**
 * Build sitemap.xml from the indexable pages, plus any `extra` URLs (e.g. the
 * 150 Tehilim chapter pages, which are generated outside `allPages` to keep the
 * SPA bundle small). `lastmod` is an ISO date string.
 */
export function buildSitemap(lastmod: string, extra: SitemapEntry[] = []): string {
  return buildSitemapFile(lastmod, [...sitemapEntriesOfPages(), ...extra]);
}

/**
 * L'index de sitemaps servi à /sitemap.xml : un fichier par famille de pages
 * (pages du site, bibliothèque, horaires, calendrier). Un seul fichier de
 * 2 000 URL marchait, mais la Search Console ne rend compte de l'indexation
 * que sitemap par sitemap : avec un fichier par famille, on voit lequel
 * décroche. `files` sont des noms de fichiers à la racine du site.
 */
export function buildSitemapIndex(lastmod: string, files: string[]): string {
  const items = files
    .map((file) =>
      [
        "  <sitemap>",
        `    <loc>${SITE_URL}/${file}</loc>`,
        `    <lastmod>${lastmod}</lastmod>`,
        "  </sitemap>",
      ].join("\n"),
    )
    .join("\n");
  return `<?xml version="1.0" encoding="UTF-8"?>\n<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${items}\n</sitemapindex>\n`;
}
