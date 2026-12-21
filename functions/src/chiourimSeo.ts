/**
 * The chiourim as search engines and podcast apps see them.
 *
 * The classes live in Firestore, so the build cannot prerender them: the
 * `socialPreview` function serves their pages, and this module builds what it
 * serves from the published catalog. It is pure (no Firebase import), so the
 * app's test suite covers it (src/__tests__/chiourimSeo.test.ts).
 *
 * - `/chiourim`: the hub, with every author, every series and the latest
 *   classes as real links. It listed every class until December 2026: past
 *   2,000, that was 290 kB of HTML before the first pixel, and more links
 *   than a crawler follows from one page.
 * - The author and series pages list all their classes, `CLASSES_PER_PAGE`
 *   at a time (`?page=2`), each page linking to all the others: every class
 *   is three links away from the hub, and in the sitemap (SEO.md, "Chiourim").
 * - `/chiourim/:slug`, `/chiourim/auteur/:slug`, `/chiourim/serie/:id`: a
 *   body with what the class page shows (author, series, duration, date, the
 *   text it studies, the other classes of its series and of its rav), each as
 *   a link, so the catalog is crawled as a web and not as isolated pages.
 * - `/sitemap-chiourim.xml`: the classes, authors and series, named by the
 *   sitemap index the build writes.
 * - `/chiourim/podcast.xml`: an RSS podcast feed, to submit to Apple
 *   Podcasts, Spotify and YouTube Music.
 */

export type CatalogChiour = {
  slug: string;
  name: string;
  description: string;
  auteur: string | null;
  auteurId?: string | null;
  serieId: string | null;
  episode: number | null;
  categories: string[];
  niveau?: string | null;
  mediaUrl: string | null;
  /** Seconds. */
  duration: number | null;
  /** Bytes, for the podcast enclosure. */
  fileSize: number | null;
  texteId: number | null;
  texteChapitre: number | null;
  createdAt: Date | null;
  updatedAt: Date | null;
};

export type CatalogSerie = {
  id: string;
  name: string;
  description: string;
  auteurId?: string;
  updatedAt: Date | null;
};

export type CatalogAuteur = {
  name: string;
  bio: string;
};

export type Catalog = {
  /** Published classes only. */
  chiourim: CatalogChiour[];
  series: Map<string, CatalogSerie>;
  /** By author name: the classes carry the name, the pages its slug. */
  auteurs: Map<string, CatalogAuteur>;
};

/**
 * What the build says about a library text (see buildTexteLinkIndex in
 * src/services/chiourTexte.ts), read from `dist/chiour-textes.json`.
 */
export type TexteLinkEntry = {
  title: string;
  path: string;
  multi: boolean;
  chapters: boolean;
  kind: "topic" | "aliya" | "siman" | "chapter";
  intro: boolean;
};
export type TexteIndex = Record<string, TexteLinkEntry>;

export type ChiourimPage = {
  title: string;
  description: string;
  url: string;
  type: string;
  jsonLd: Record<string, unknown>[];
  /** The crawlable body put in `<div id="app">`, replaced by Vue on mount. */
  body: string;
};

/** The hub's head: the same as its entry in src/content/seoPages.ts (a test checks it). */
export const HUB_TITLE = "Chiourim : cours et leçons de Torah à écouter | Petite Jérusalem";
export const HUB_DESCRIPTION =
  "Écoutez des chiourim : cours et leçons de Torah partagés par la communauté. Trouvez un cours par thème ou par rav et apprenez à votre rythme, gratuitement.";

const SIBLINGS = 12;

/** The latest classes linked from the hub. */
const HUB_LATEST = 50;

/** Classes listed on one author or series page. */
export const CLASSES_PER_PAGE = 100;

// ---- Small helpers ------------------------------------------------------

/** Escape text for HTML content and double-quoted attributes. */
export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/** The slug of a name, as the app builds it (chiourService.generateChiourSlug). */
export function chiourSlug(name: string): string {
  return name
    .trim()
    .replace(/\s+/g, "-")
    .replace(/[/'"""''`?#]/g, "");
}

/** A path segment, encoded the way a browser would request it. */
function seg(value: string): string {
  return encodeURIComponent(value);
}

export function chiourPath(slug: string): string {
  return `/chiourim/${seg(slug)}`;
}
export function auteurPath(name: string): string {
  return `/chiourim/auteur/${seg(chiourSlug(name))}`;
}
export function seriePath(id: string): string {
  return `/chiourim/serie/${seg(id)}`;
}

/** Trim a description to a clean length for the meta description. */
export function clamp(text: string, max = 200): string {
  const clean = text.replace(/\s+/g, " ").trim();
  if (clean.length <= max) return clean;
  return `${clean.slice(0, max - 1).trimEnd()}…`;
}

/** 754 seconds → « PT12M34S », the duration schema.org expects. */
export function isoDuration(seconds: number): string {
  const total = Math.max(0, Math.round(seconds));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  return `PT${h ? `${h}H` : ""}${m ? `${m}M` : ""}${s || (!h && !m) ? `${s}S` : ""}`;
}

/** 754 seconds → « 13 min », 4000 → « 1 h 07 ». */
export function humanDuration(seconds: number): string {
  const minutes = Math.max(1, Math.round(seconds / 60));
  if (minutes < 60) return `${minutes} min`;
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return `${h} h ${String(m).padStart(2, "0")}`;
}

/** 4000 seconds → « 01:06:40 », the podcast duration. */
function clockDuration(seconds: number): string {
  const total = Math.max(0, Math.round(seconds));
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${pad(Math.floor(total / 3600))}:${pad(Math.floor((total % 3600) / 60))}:${pad(total % 60)}`;
}

const frenchDate = new Intl.DateTimeFormat("fr-FR", {
  day: "numeric",
  month: "long",
  year: "numeric",
  timeZone: "Europe/Paris",
});

function isoDay(date: Date): string {
  return date.toISOString().slice(0, 10);
}

/**
 * A class's title followed by its series, unless it already contains it:
 * « Chapitre 3 (2/7) · Shaar Habitahon ». Copy of `titleWithSerie`
 * (src/composables/useChiourPlayback.ts), so the page says what its tab says.
 */
export function titleWithSerie(title: string, serieName: string | null | undefined): string {
  const fold = (value: string) => value.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
  if (!serieName || fold(title).includes(fold(serieName))) return title;
  return `${title} · ${serieName}`;
}

/** The library text a class studies, as a link: its address and its label. */
export function texteLink(
  index: TexteIndex | null,
  texteId: number | null,
  chapitre: number | null,
): { href: string; label: string } | null {
  if (!index || typeof texteId !== "number") return null;
  const entry = index[String(texteId)];
  if (!entry) return null;
  if (chapitre === null || !entry.chapters) return { href: entry.path, label: entry.title };
  const named =
    entry.intro && chapitre === 0
      ? "introduction"
      : `${{ topic: "sujet", aliya: "montée", siman: "siman", chapter: "chapitre" }[entry.kind]} ${chapitre}`;
  return {
    href: entry.multi ? `${entry.path}/${chapitre}` : `${entry.path}?chapitre=${chapitre}`,
    label: `${entry.title}, ${named}`,
  };
}

function breadcrumb(siteUrl: string, items: { name: string; path: string }[]) {
  return {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: items.map((it, i) => ({
      "@type": "ListItem",
      position: i + 1,
      name: it.name,
      item: `${siteUrl}${it.path}`,
    })),
  };
}

function itemList(
  siteUrl: string,
  name: string,
  items: { name: string; path: string }[],
  total = items.length,
  offset = 0,
) {
  return {
    "@context": "https://schema.org",
    "@type": "ItemList",
    name,
    numberOfItems: total,
    itemListElement: items.map((it, i) => ({
      "@type": "ListItem",
      position: offset + i + 1,
      name: it.name,
      url: `${siteUrl}${it.path}`,
    })),
  };
}

// ---- Catalog queries ----------------------------------------------------

/** Episode order, then title: how the app lists a series. */
function byEpisode(a: CatalogChiour, b: CatalogChiour): number {
  const x = a.episode ?? Number.MAX_SAFE_INTEGER;
  const y = b.episode ?? Number.MAX_SAFE_INTEGER;
  return x !== y ? x - y : a.name.localeCompare(b.name, "fr");
}

/** Newest first. */
function byNewest(a: CatalogChiour, b: CatalogChiour): number {
  return (b.createdAt?.getTime() ?? 0) - (a.createdAt?.getTime() ?? 0);
}

export function displayTitle(chiour: CatalogChiour, catalog: Catalog): string {
  const serie = chiour.serieId ? catalog.series.get(chiour.serieId) : undefined;
  return titleWithSerie(chiour.name, serie?.name);
}

/** The author names, in French order. */
function authorNames(catalog: Catalog): string[] {
  const names = new Set<string>();
  for (const c of catalog.chiourim) if (c.auteur) names.add(c.auteur);
  return [...names].sort((a, b) => a.localeCompare(b, "fr"));
}

export function findAuteurName(catalog: Catalog, slug: string): string | null {
  return authorNames(catalog).find((name) => chiourSlug(name) === slug) ?? null;
}

function chiourLi(chiour: CatalogChiour, catalog: Catalog, withAuthor = true): string {
  const title = displayTitle(chiour, catalog);
  const extras = [
    withAuthor && chiour.auteur ? chiour.auteur : null,
    chiour.duration ? humanDuration(chiour.duration) : null,
  ].filter(Boolean);
  return (
    `<li><a href="${escapeHtml(chiourPath(chiour.slug))}">${escapeHtml(title)}</a>` +
    (extras.length ? ` (${escapeHtml(extras.join(", "))})` : "") +
    `</li>`
  );
}

function list(items: string[]): string {
  return items.length ? `<ul>${items.join("")}</ul>` : "";
}

/** One page of a long list, and the links to the others. */
type Slice<T> = {
  items: T[];
  page: number;
  offset: number;
  path: string;
  nav: string;
  suffix: string;
};

function pageOf<T>(all: T[], asked: number, path: string): Slice<T> {
  const pages = Math.max(1, Math.ceil(all.length / CLASSES_PER_PAGE));
  const page = Number.isInteger(asked) ? Math.min(Math.max(asked, 1), pages) : 1;
  const offset = (page - 1) * CLASSES_PER_PAGE;
  const address = (n: number) => (n === 1 ? path : `${path}?page=${n}`);
  const links = Array.from({ length: pages }, (_, i) => i + 1).map((n) =>
    n === page ? `<strong>${n}</strong>` : `<a href="${escapeHtml(address(n))}">${n}</a>`,
  );
  return {
    items: all.slice(offset, offset + CLASSES_PER_PAGE),
    page,
    offset,
    path: address(page),
    nav: pages > 1 ? `<p>Pages : ${links.join(" ")}</p>` : "",
    suffix: page > 1 ? `, page ${page}` : "",
  };
}

function paragraphs(text: string): string {
  return text
    .split(/\n\s*\n/)
    .map((p) => p.replace(/\s+/g, " ").trim())
    .filter(Boolean)
    .map((p) => `<p>${escapeHtml(p)}</p>`)
    .join("");
}

const FOOTER =
  `<p>Petite Jérusalem est gratuit : écoutez les cours dans le navigateur ou dans l'application, ` +
  `suivez une série épisode par épisode et lisez le texte étudié dans la ` +
  `<a href="/bibliotheque">bibliothèque</a>.</p>`;

// ---- Pages --------------------------------------------------------------

/** Every author's classes, read once: an author has up to a thousand of them. */
function byAuthor(catalog: Catalog): Map<string, CatalogChiour[]> {
  const groups = new Map<string, CatalogChiour[]>();
  for (const c of catalog.chiourim) {
    if (!c.auteur) continue;
    const own = groups.get(c.auteur);
    if (own) own.push(c);
    else groups.set(c.auteur, [c]);
  }
  return groups;
}

/** The series some classes belong to, in French order. */
function seriesOf(chiourim: CatalogChiour[], catalog: Catalog): CatalogSerie[] {
  const ids = new Set(chiourim.map((c) => c.serieId).filter((id): id is string => !!id));
  return [...ids]
    .map((id) => catalog.series.get(id))
    .filter((s): s is CatalogSerie => !!s)
    .sort((a, b) => a.name.localeCompare(b.name, "fr"));
}

/** `/chiourim`: every author, every series and the latest classes as links. */
export function hubPage(catalog: Catalog, siteUrl: string): ChiourimPage {
  const names = authorNames(catalog);
  const groups = byAuthor(catalog);
  const authors = names.map((name) => {
    const own = groups.get(name) ?? [];
    const series = seriesOf(own, catalog);
    return (
      `<li><a href="${escapeHtml(auteurPath(name))}">${escapeHtml(name)}</a> (${own.length} cours)` +
      (series.length
        ? `<br>Séries : ${series
            .map((s) => `<a href="${escapeHtml(seriePath(s.id))}">${escapeHtml(s.name)}</a>`)
            .join(", ")}`
        : "") +
      `</li>`
    );
  });
  const newest = [...catalog.chiourim].sort(byNewest).slice(0, HUB_LATEST);
  // No author page lists a class without an author: the hub is their only way in.
  const listed = new Set(newest);
  const anonymous = catalog.chiourim.filter((c) => !c.auteur && !listed.has(c)).sort(byNewest);
  const sections = [
    authors.length
      ? `<section class="seo-section"><h2>Les rabbanim et leurs séries</h2>${list(authors)}</section>`
      : "",
    newest.length
      ? `<section class="seo-section"><h2>Les derniers cours</h2>${list(newest.map((c) => chiourLi(c, catalog)))}</section>`
      : "",
    anonymous.length
      ? `<section class="seo-section"><h2>Autres cours</h2>${list(anonymous.map((c) => chiourLi(c, catalog)))}</section>`
      : "",
  ];

  const count = catalog.chiourim.length;
  const body =
    `<main class="seo-article">` +
    `<h1>Chiourim : cours et leçons de Torah</h1>` +
    `<p class="seo-lead">Écoutez des <strong>chiourim</strong>, des cours de Torah partagés par la communauté` +
    (count ? ` : ${count} cours de ${names.length} rabbanim` : "") +
    `. Parcourez les leçons par rav ou par série et apprenez à votre rythme.</p>` +
    sections.join("") +
    `<section class="seo-section"><p>Vous préférez étudier un texte vous-même ? Lisez les sources en ` +
    `<a href="/bibliotheque">bibliothèque</a> ou lancez un <a href="/share-reading">partage de lectures</a> ` +
    `avec votre communauté.</p></section>` +
    `</main>`;

  return {
    title: HUB_TITLE,
    description: HUB_DESCRIPTION,
    url: `${siteUrl}/chiourim`,
    type: "website",
    jsonLd: [
      breadcrumb(siteUrl, [
        { name: "Accueil", path: "/" },
        { name: "Chiourim", path: "/chiourim" },
      ]),
      itemList(
        siteUrl,
        "Chiourim",
        newest.map((c) => ({ name: displayTitle(c, catalog), path: chiourPath(c.slug) })),
      ),
    ],
    body,
  };
}

/** `/chiourim/:slug`: the class, what it studies, and its neighbors. */
export function chiourPage(
  chiour: CatalogChiour,
  catalog: Catalog,
  texteIndex: TexteIndex | null,
  siteUrl: string,
): ChiourimPage {
  const name = displayTitle(chiour, catalog);
  const serie = chiour.serieId ? catalog.series.get(chiour.serieId) : undefined;
  const url = `${siteUrl}${chiourPath(chiour.slug)}`;
  const description = chiour.description
    ? clamp(chiour.description)
    : `Écoutez ce chiour${chiour.auteur ? ` de ${chiour.auteur}` : ""} : cours et leçons de Torah sur Petite Jérusalem.`;
  const texte = texteLink(texteIndex, chiour.texteId, chiour.texteChapitre);

  const facts: string[] = [];
  if (chiour.auteur) {
    facts.push(
      `Par <a href="${escapeHtml(auteurPath(chiour.auteur))}">${escapeHtml(chiour.auteur)}</a>`,
    );
  }
  if (serie) {
    facts.push(
      `${chiour.episode ? `Épisode ${chiour.episode} de la série` : "Série"} ` +
        `<a href="${escapeHtml(seriePath(serie.id))}">${escapeHtml(serie.name)}</a>`,
    );
  }
  if (chiour.duration) facts.push(`Durée : ${humanDuration(chiour.duration)}`);
  if (chiour.createdAt) facts.push(`En ligne depuis le ${frenchDate.format(chiour.createdAt)}`);
  if (chiour.categories.length) facts.push(`Thèmes : ${escapeHtml(chiour.categories.join(", "))}`);

  const sameSerie = serie
    ? catalog.chiourim
        .filter((c) => c.serieId === serie.id && c.slug !== chiour.slug)
        .sort(byEpisode)
        .slice(0, SIBLINGS)
    : [];
  const shown = new Set(sameSerie.map((c) => c.slug));
  const sameAuthor = chiour.auteur
    ? catalog.chiourim
        .filter((c) => c.auteur === chiour.auteur && c.slug !== chiour.slug && !shown.has(c.slug))
        .sort(byNewest)
        .slice(0, SIBLINGS)
    : [];

  const body =
    `<main class="seo-article">` +
    `<h1>${escapeHtml(name)}</h1>` +
    (facts.length ? `<p class="seo-lead">${facts.join(" · ")}</p>` : "") +
    (chiour.description ? paragraphs(chiour.description) : `<p>${escapeHtml(description)}</p>`) +
    (texte
      ? `<p>Le texte étudié : <a href="${escapeHtml(texte.href)}">${escapeHtml(texte.label)}</a>, à lire dans la bibliothèque.</p>`
      : "") +
    (sameSerie.length
      ? `<section class="seo-section"><h2>Dans la même série</h2>${list(sameSerie.map((c) => chiourLi(c, catalog, false)))}</section>`
      : "") +
    (sameAuthor.length
      ? `<section class="seo-section"><h2>Du même rav</h2>${list(sameAuthor.map((c) => chiourLi(c, catalog, false)))}</section>`
      : "") +
    `<p><a href="/chiourim">Tous les chiourim</a></p>` +
    FOOTER +
    `</main>`;

  // A class is a recording: schema.org says so (AudioObject), with its
  // duration, its author and its date.
  const audio: Record<string, unknown> = {
    "@context": "https://schema.org",
    "@type": "AudioObject",
    name,
    description,
    url,
    inLanguage: "fr",
    isAccessibleForFree: true,
    publisher: { "@type": "Organization", name: "Petite Jérusalem", url: `${siteUrl}/` },
  };
  if (chiour.auteur) audio.author = { "@type": "Person", name: chiour.auteur };
  if (chiour.mediaUrl) audio.contentUrl = chiour.mediaUrl;
  if (chiour.duration) audio.duration = isoDuration(chiour.duration);
  if (chiour.createdAt) {
    audio.uploadDate = isoDay(chiour.createdAt);
    audio.datePublished = isoDay(chiour.createdAt);
  }
  if (serie) {
    audio.isPartOf = {
      "@type": "CreativeWorkSeries",
      name: serie.name,
      url: `${siteUrl}${seriePath(serie.id)}`,
    };
  }
  if (texte) audio.about = { "@type": "Book", name: texte.label, url: `${siteUrl}${texte.href}` };

  const author = chiour.auteur ? ` par ${chiour.auteur}` : "";
  return {
    title: `${name}${author} | Chiour | Petite Jérusalem`,
    description,
    url,
    type: "article",
    jsonLd: [
      breadcrumb(siteUrl, [
        { name: "Accueil", path: "/" },
        { name: "Chiourim", path: "/chiourim" },
        ...(chiour.auteur ? [{ name: chiour.auteur, path: auteurPath(chiour.auteur) }] : []),
        { name, path: chiourPath(chiour.slug) },
      ]),
      audio,
    ],
    body,
  };
}

/** `/chiourim/auteur/:slug`: the rav, their series and their classes. */
export function auteurPage(
  name: string,
  catalog: Catalog,
  siteUrl: string,
  asked = 1,
): ChiourimPage {
  const own = catalog.chiourim.filter((c) => c.auteur === name).sort(byNewest);
  const bio = catalog.auteurs.get(name)?.bio?.trim() ?? "";
  const series = seriesOf(own, catalog);
  const path = auteurPath(name);
  const slice = pageOf(own, asked, path);

  const body =
    `<main class="seo-article">` +
    `<h1>${escapeHtml(name)}</h1>` +
    `<p class="seo-lead">Les chiourim de ${escapeHtml(name)} sur Petite Jérusalem : ${own.length} cours et leçons de Torah à écouter.</p>` +
    (bio ? paragraphs(bio) : "") +
    (series.length
      ? `<section class="seo-section"><h2>Séries</h2>${list(
          series.map(
            (s) => `<li><a href="${escapeHtml(seriePath(s.id))}">${escapeHtml(s.name)}</a></li>`,
          ),
        )}</section>`
      : "") +
    `<section class="seo-section"><h2>Tous ses cours${slice.suffix}</h2>${list(slice.items.map((c) => chiourLi(c, catalog, false)))}${slice.nav}</section>` +
    `<p><a href="/chiourim">Tous les chiourim</a></p>` +
    FOOTER +
    `</main>`;

  return {
    title: `${name}${slice.suffix} | Chiourim | Petite Jérusalem`,
    description: bio
      ? clamp(bio)
      : `Tous les chiourim de ${name} sur Petite Jérusalem : ${own.length} cours et leçons de Torah à écouter.`,
    url: `${siteUrl}${slice.path}`,
    type: "profile",
    jsonLd: [
      breadcrumb(siteUrl, [
        { name: "Accueil", path: "/" },
        { name: "Chiourim", path: "/chiourim" },
        { name, path },
      ]),
      {
        "@context": "https://schema.org",
        "@type": "ProfilePage",
        url: `${siteUrl}${path}`,
        mainEntity: {
          "@type": "Person",
          name,
          ...(bio ? { description: clamp(bio, 300) } : {}),
        },
      },
      itemList(
        siteUrl,
        `Chiourim de ${name}`,
        slice.items.map((c) => ({ name: displayTitle(c, catalog), path: chiourPath(c.slug) })),
        own.length,
        slice.offset,
      ),
    ],
    body,
  };
}

/** `/chiourim/serie/:id`: the series and its episodes in order. */
export function seriePage(
  serie: CatalogSerie,
  catalog: Catalog,
  siteUrl: string,
  asked = 1,
): ChiourimPage {
  const episodes = catalog.chiourim.filter((c) => c.serieId === serie.id).sort(byEpisode);
  const author = episodes.find((c) => c.auteur)?.auteur ?? null;
  const path = seriePath(serie.id);
  const slice = pageOf(episodes, asked, path);
  const description = serie.description
    ? clamp(serie.description)
    : `Tous les épisodes de la série « ${serie.name} » : cours et leçons de Torah à écouter sur Petite Jérusalem.`;

  const body =
    `<main class="seo-article">` +
    `<h1>${escapeHtml(serie.name)}</h1>` +
    `<p class="seo-lead">Série de ${episodes.length} chiourim` +
    (author ? ` de <a href="${escapeHtml(auteurPath(author))}">${escapeHtml(author)}</a>` : "") +
    `.</p>` +
    (serie.description ? paragraphs(serie.description) : "") +
    `<section class="seo-section"><h2>Épisodes${slice.suffix}</h2><ol start="${slice.offset + 1}">${slice.items
      .map((c) => {
        const extras = c.duration ? ` (${humanDuration(c.duration)})` : "";
        return `<li><a href="${escapeHtml(chiourPath(c.slug))}">${escapeHtml(c.name)}</a>${escapeHtml(extras)}</li>`;
      })
      .join("")}</ol>${slice.nav}</section>` +
    `<p><a href="/chiourim">Tous les chiourim</a></p>` +
    FOOTER +
    `</main>`;

  return {
    title: `${serie.name}${slice.suffix} | Série de chiourim | Petite Jérusalem`,
    description,
    url: `${siteUrl}${slice.path}`,
    type: "website",
    jsonLd: [
      breadcrumb(siteUrl, [
        { name: "Accueil", path: "/" },
        { name: "Chiourim", path: "/chiourim" },
        ...(author ? [{ name: author, path: auteurPath(author) }] : []),
        { name: serie.name, path },
      ]),
      {
        "@context": "https://schema.org",
        "@type": "CreativeWorkSeries",
        name: serie.name,
        description,
        url: `${siteUrl}${path}`,
        inLanguage: "fr",
        ...(author ? { author: { "@type": "Person", name: author } } : {}),
        hasPart: slice.items.map((c) => ({
          "@type": "AudioObject",
          name: c.name,
          url: `${siteUrl}${chiourPath(c.slug)}`,
        })),
      },
    ],
    body,
  };
}

// ---- Sitemap and podcast feed --------------------------------------------

function latest(dates: (Date | null)[]): Date | null {
  let best: Date | null = null;
  for (const d of dates) if (d && (!best || d > best)) best = d;
  return best;
}

/** `/sitemap-chiourim.xml`: the classes, their authors and their series. */
export function chiourimSitemap(catalog: Catalog, siteUrl: string, today: Date): string {
  const entries: { path: string; lastmod: Date | null; priority: string }[] = [];
  for (const c of catalog.chiourim) {
    entries.push({
      path: chiourPath(c.slug),
      lastmod: c.updatedAt ?? c.createdAt,
      priority: "0.6",
    });
  }
  const groups = byAuthor(catalog);
  for (const name of authorNames(catalog)) {
    const own = groups.get(name) ?? [];
    entries.push({
      path: auteurPath(name),
      lastmod: latest(own.map((c) => c.updatedAt ?? c.createdAt)),
      priority: "0.6",
    });
  }
  const serieIds = new Set(
    catalog.chiourim.map((c) => c.serieId).filter((id): id is string => !!id),
  );
  for (const id of serieIds) {
    const serie = catalog.series.get(id);
    if (!serie) continue;
    const episodes = catalog.chiourim.filter((c) => c.serieId === id);
    entries.push({
      path: seriePath(id),
      lastmod: latest([serie.updatedAt, ...episodes.map((c) => c.updatedAt ?? c.createdAt)]),
      priority: "0.6",
    });
  }
  const urls = entries
    .map(
      (e) =>
        `  <url>\n    <loc>${escapeHtml(`${siteUrl}${e.path}`)}</loc>\n` +
        `    <lastmod>${isoDay(e.lastmod ?? today)}</lastmod>\n` +
        `    <changefreq>monthly</changefreq>\n    <priority>${e.priority}</priority>\n  </url>`,
    )
    .join("\n");
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>\n`;
}

/** The MIME type of an audio file, from its address. */
function audioType(url: string): string {
  const ext = (url.split("?")[0].match(/\.([a-z0-9]+)$/i)?.[1] ?? "").toLowerCase();
  return (
    { m4a: "audio/x-m4a", mp4: "audio/mp4", aac: "audio/aac", wav: "audio/wav", ogg: "audio/ogg" }[
      ext
    ] ?? "audio/mpeg"
  );
}

/** Wrap text in CDATA, splitting any `]]>` it contains. */
function cdata(text: string): string {
  return `<![CDATA[${text.replace(/]]>/g, "]]]]><![CDATA[>")}]]>`;
}

/**
 * `/chiourim/podcast.xml`: every published class with an audio, newest first,
 * as an RSS 2.0 podcast (the iTunes tags Apple Podcasts and Spotify read).
 */
export function podcastFeed(catalog: Catalog, siteUrl: string, now: Date): string {
  const episodes = catalog.chiourim
    .filter((c) => c.mediaUrl)
    .sort(byNewest)
    .slice(0, 300);
  const items = episodes
    .map((c) => {
      const title = displayTitle(c, catalog);
      const link = `${siteUrl}${chiourPath(c.slug)}`;
      const summary = [
        c.description.trim(),
        c.auteur ? `Un cours de ${c.auteur}.` : "",
        `Écouter sur Petite Jérusalem : ${link}`,
      ]
        .filter(Boolean)
        .join("\n\n");
      return [
        "    <item>",
        `      <title>${escapeHtml(title)}</title>`,
        `      <link>${escapeHtml(link)}</link>`,
        `      <guid isPermaLink="false">petite-jerusalem-chiour-${escapeHtml(c.slug)}</guid>`,
        `      <description>${cdata(summary)}</description>`,
        `      <enclosure url="${escapeHtml(c.mediaUrl!)}" length="${c.fileSize ?? 0}" type="${audioType(c.mediaUrl!)}"/>`,
        ...(c.createdAt ? [`      <pubDate>${c.createdAt.toUTCString()}</pubDate>`] : []),
        ...(c.duration
          ? [`      <itunes:duration>${clockDuration(c.duration)}</itunes:duration>`]
          : []),
        ...(c.auteur ? [`      <itunes:author>${escapeHtml(c.auteur)}</itunes:author>`] : []),
        ...(c.episode ? [`      <itunes:episode>${c.episode}</itunes:episode>`] : []),
        "      <itunes:explicit>false</itunes:explicit>",
        "    </item>",
      ].join("\n");
    })
    .join("\n");

  const lastBuild = latest(episodes.map((c) => c.createdAt)) ?? now;
  return [
    `<?xml version="1.0" encoding="UTF-8"?>`,
    `<rss version="2.0" xmlns:itunes="http://www.itunes.com/dtds/podcast-1.0.dtd" xmlns:atom="http://www.w3.org/2005/Atom">`,
    "  <channel>",
    "    <title>Chiourim | Petite Jérusalem</title>",
    `    <link>${siteUrl}/chiourim</link>`,
    `    <atom:link href="${siteUrl}/chiourim/podcast.xml" rel="self" type="application/rss+xml"/>`,
    "    <language>fr</language>",
    `    <description>${escapeHtml(HUB_DESCRIPTION)}</description>`,
    `    <lastBuildDate>${lastBuild.toUTCString()}</lastBuildDate>`,
    "    <copyright>Les auteurs des cours</copyright>",
    "    <itunes:author>Petite Jérusalem</itunes:author>",
    `    <itunes:summary>${escapeHtml(HUB_DESCRIPTION)}</itunes:summary>`,
    "    <itunes:owner>",
    "      <itunes:name>Petite Jérusalem</itunes:name>",
    "      <itunes:email>contact@phenixel.fr</itunes:email>",
    "    </itunes:owner>",
    `    <itunes:image href="${siteUrl}/podcast/chiourim.jpg"/>`,
    `    <image><url>${siteUrl}/podcast/chiourim.jpg</url><title>Chiourim | Petite Jérusalem</title><link>${siteUrl}/chiourim</link></image>`,
    `    <itunes:category text="Religion &amp; Spirituality"><itunes:category text="Judaism"/></itunes:category>`,
    "    <itunes:explicit>false</itunes:explicit>",
    "    <itunes:type>episodic</itunes:type>",
    items,
    "  </channel>",
    "</rss>",
    "",
  ].join("\n");
}

// ---- IndexNow on publish --------------------------------------------------

type ChiourFields = { published?: unknown; name?: unknown };

/** A class becomes visible: created published, or a draft just published. */
export function isPublishTransition(
  before: ChiourFields | undefined,
  after: ChiourFields | undefined,
): boolean {
  const visible = (d: ChiourFields | undefined) => !!d && d.published !== false && !!d.name;
  return visible(after) && !visible(before);
}

/**
 * Did a document change what the catalog says? `null` stands for a document
 * the public does not see. A count of listens changes nothing here.
 */
export function changesCatalog(before: object | null, after: object | null): boolean {
  return JSON.stringify(before) !== JSON.stringify(after);
}

/** The pages a newly published class changes: its own, its author's, its series', the hub. */
export function publishedUrls(chiour: CatalogChiour, siteUrl: string): string[] {
  return [
    `${siteUrl}${chiourPath(chiour.slug)}`,
    ...(chiour.auteur ? [`${siteUrl}${auteurPath(chiour.auteur)}`] : []),
    ...(chiour.serieId ? [`${siteUrl}${seriePath(chiour.serieId)}`] : []),
    `${siteUrl}/chiourim`,
  ];
}
