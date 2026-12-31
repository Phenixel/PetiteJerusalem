/**
 * Social sharing previews for dynamic pages.
 *
 * The site is a Vue SPA: social crawlers (WhatsApp, Facebook, X, LinkedIn…)
 * don't run JavaScript, so a shared link to a specific session or chiour shows
 * a generic preview. Static pages are handled at build time by
 * `scripts/prerender-seo.mjs`, but dynamic pages depend on data only known at
 * runtime (Firestore sessions, the chiourim webhook).
 *
 * This HTTP function is wired in `firebase.json` for the dynamic routes. For
 * every request it fetches the SPA shell once (cached), resolves the page data,
 * and injects page-specific <title> / description / Open Graph / Twitter tags.
 * The response depends only on the URL, so it is safe to cache on the CDN, and
 * the SPA still boots normally for human visitors.
 */
import { onRequest } from "firebase-functions/v2/https";
import { setGlobalOptions } from "firebase-functions/v2";
import { initializeApp } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
import type { OgCardOptions } from "./ogCard";
import { slugOwnerIndex } from "./sessionSlug";
import { buildDescriptions, buildIndex } from "./chiourimIndex";
import { chiourOf, getSnapshot, serieOf, type Snapshot } from "./chiourimIndexStore";
import { sendCompressed } from "./httpCompress";
import { injectMeta, type Meta } from "./shellMeta";
import {
  type ChiourimPage,
  type TexteIndex,
  auteurPage,
  chiourPage,
  chiourimSitemap,
  clamp,
  findAuteurName,
  hubPage,
  podcastFeed,
  seriePage,
} from "./chiourimSeo";

initializeApp();
const db = getFirestore();

// Cap concurrency to keep costs bounded; previews are tiny and cached.
setGlobalOptions({ maxInstances: 3 });

// Rappel quotidien de lecture (push FCM vers l'app mobile).
export { dailyReadingReminder } from "./dailyReminder";
// Notification de test à la demande (bouton dans les réglages de l'app).
export { sendTestNotification } from "./testNotification";
// Studio auteurs : dépôt de chiourim via lien secret (/studio/:token).
export {
  studioSubmitChiour,
  studioUpdateChiour,
  studioDeleteChiour,
  studioCreateSerie,
  studioReorderSerie,
  studioListDrafts,
} from "./studio";
// Lessons put online or taken offline from the administration pages.
export { adminPublishChiourim } from "./lessonPublishing";
// Modération : compteur de signalements + masquage auto au 3e signalement.
export { onSessionReported } from "./moderation";
// What a deleted account leaves, erased at once then again an hour later.
export { finishAccountDeletions, onAccountDeleted } from "./accountCleanup";
// Nous écrire : les fils de messages des utilisateurs et les réponses de
// l'équipe (backoffice /admin/messages), voir docs/feedback.md.
export {
  submitFeedback,
  listSupportThreads,
  replySupportThread,
  forgetSupportThreads,
  onSupportThreadWritten,
} from "./feedback";
// Informations de l'équipe : notification par canal FCM à la publication.
export { onAnnouncementWritten } from "./announcements";
// Chaîne perpétuelle de Tehilim : un tour fini, elle repart à zéro.
export { onPerpetualSessionUpdated } from "./perpetualChain";
// What a deleted session leaves: the emails of its guests go with it.
export { onSessionDeleted } from "./sessionCleanup";
// The bookings of a session, kept in step with their documents.
export { onSessionBookingsChanged } from "./bookingGuard";
// MCP server: lets an assistant (a Claude connector) read the user messages,
// with the owner's consent. Served on the site's domain, see docs/mcp.md.
export { mcp } from "./mcp";
// Authors' Telegram bot: drop off a lesson through a chat (docs/telegram.md).
export { telegramWebhook, onTelegramSubmission, retryTelegramSubmissions } from "./telegram";
// A class, a series or an author changed: rebuild the catalog the site and the
// app read, and tell IndexNow (Bing, ChatGPT search) of a class just published.
export {
  onChiourPublished,
  onSerieWritten,
  onAuteurWritten,
  refreshChiourimIndex,
} from "./chiourIndexNow";

// Le site de l'environnement : la production par défaut, celui de staging
// sur le projet petite-jerusalem-staging (functions/.env.petite-jerusalem-staging,
// que firebase-tools charge au déploiement vers ce projet, voir docs/staging.md).
const SITE_URL = process.env.SITE_URL || "https://petite-jerusalem.fr";
// The designer's share banners (public/og/, mapped by src/content/ogBanners.ts):
// the general one, and the reading sharing one for a session card that fails.
const OG_IMAGE = `${SITE_URL}/og/site-fr.png`;
const SESSION_FALLBACK_IMAGE = `${SITE_URL}/og/partage-lectures-fr.png`;

const DEFAULT_TITLE = "Petite Jérusalem | Partage de lectures et d'études de Torah";
const DEFAULT_DESCRIPTION =
  "Créez et rejoignez des sessions de partage de lectures et d'études de Torah. Réservez des textes, étudiez à plusieurs et suivez votre progression.";

/** Le fil d'Ariane schema.org d'une page dynamique. */
function breadcrumb(items: { name: string; path: string }[]): Record<string, unknown> {
  return {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: items.map((it, i) => ({
      "@type": "ListItem",
      position: i + 1,
      name: it.name,
      item: `${SITE_URL}${it.path}`,
    })),
  };
}

// ---- SPA shell (fetched once, cached in the warm instance) ----

let shellCache: { html: string; ts: number; etag: string | null } | null = null;
// Short: a site release deletes the old hashed chunks, and a warm instance
// that kept the previous shell would serve pages whose main script no longer
// exists (a blank page, which the CDN could then keep). Revalidating with the
// ETag makes a refresh cost a 304 without a body.
const SHELL_TTL = 60 * 1000;

async function getShell(): Promise<string | null> {
  if (shellCache && Date.now() - shellCache.ts < SHELL_TTL) {
    return shellCache.html;
  }
  // Fetch the bare SPA shell ("/app" → app.html, an empty `<div id="app"></div>`)
  // rather than "/", because "/" now ships prerendered homepage body content that
  // would otherwise leak into every dynamic preview. app.html carries the
  // up-to-date asset hashes and is served statically (not routed to this function).
  try {
    // Bounded delay: without it, a human visitor would wait for the timeout
    // of the whole function before the fallback redirect to the shell.
    const res = await fetch(`${SITE_URL}/app`, {
      headers: {
        "User-Agent": "PetiteJerusalem-SocialPreview",
        ...(shellCache?.etag ? { "If-None-Match": shellCache.etag } : {}),
      },
      signal: AbortSignal.timeout(5000),
    });
    if (res.status === 304 && shellCache) {
      shellCache.ts = Date.now();
      return shellCache.html;
    }
    if (!res.ok) throw new Error(`shell fetch: HTTP ${res.status}`);
    const html = await res.text();
    shellCache = { html, ts: Date.now(), etag: res.headers.get("etag") };
    return html;
  } catch (err) {
    // Origin unreachable: a stale shell (old asset hashes) is better than a
    // 500 on a page humans visit; without any cache, the caller redirects to
    // the static shell.
    console.error("[socialPreview] shell fetch failed:", err);
    return shellCache?.html ?? null;
  }
}

// ---- Chiourim (chiourimIndexStore.ts) ----

/** A file built once per snapshot and per instance. */
function perSnapshot(build: (snapshot: Snapshot) => string): () => Promise<string> {
  let made: { from: Snapshot; text: string } | null = null;
  return async () => {
    const snapshot = await getSnapshot();
    if (made?.from !== snapshot) made = { from: snapshot, text: build(snapshot) };
    return made.text;
  };
}

type ServedFile = { text: () => Promise<string>; type: string; cache: string; cors?: boolean };

/** Read by the app (src/services/chiourimCatalog.ts), on the web and in the stores. */
const APP_FILE_CACHE = "public, max-age=300, s-maxage=300, stale-while-revalidate=600";

/** What this function serves besides pages, all from the same catalog. */
const FILES: Record<string, ServedFile> = {
  "/chiourim/index.json": {
    text: perSnapshot((s) => JSON.stringify(buildIndex(s.catalog, s.builtAt))),
    type: "application/json; charset=utf-8",
    cache: APP_FILE_CACHE,
    cors: true,
  },
  "/chiourim/descriptions.json": {
    text: perSnapshot((s) => JSON.stringify(buildDescriptions(s.catalog, s.builtAt))),
    type: "application/json; charset=utf-8",
    cache: APP_FILE_CACHE,
    cors: true,
  },
  "/sitemap-chiourim.xml": {
    text: perSnapshot((s) => chiourimSitemap(s.catalog, SITE_URL, new Date())),
    type: "application/xml; charset=utf-8",
    cache: "public, max-age=600, s-maxage=3600",
  },
  "/chiourim/podcast.xml": {
    text: perSnapshot((s) => podcastFeed(s.catalog, SITE_URL, new Date())),
    type: "application/rss+xml; charset=utf-8",
    cache: "public, max-age=600, s-maxage=3600",
  },
};

// The library texts a class can study, written by the build next to the site
// (dist/chiour-textes.json): the functions cannot import the catalog.
let texteIndexCache: { data: TexteIndex | null; ts: number } | null = null;
const TEXTE_INDEX_TTL = 60 * 60 * 1000;

async function getTexteIndex(): Promise<TexteIndex | null> {
  if (texteIndexCache && Date.now() - texteIndexCache.ts < TEXTE_INDEX_TTL) {
    return texteIndexCache.data;
  }
  try {
    const res = await fetch(`${SITE_URL}/chiour-textes.json`, {
      headers: { "User-Agent": "PetiteJerusalem-SocialPreview" },
      signal: AbortSignal.timeout(3000),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    texteIndexCache = { data: (await res.json()) as TexteIndex, ts: Date.now() };
  } catch (err) {
    // No link to the text rather than no page: retry in a minute.
    console.error("[socialPreview] chiour-textes.json:", err);
    texteIndexCache = {
      data: texteIndexCache?.data ?? null,
      ts: Date.now() - TEXTE_INDEX_TTL + 60_000,
    };
  }
  return texteIndexCache.data;
}

const asMeta = (page: ChiourimPage): Meta => page;

// ---- Metadata resolution per route ----

type SessionDoc = { name?: string; description?: string; type?: string; hidden?: boolean };

/**
 * Sessions lues pour un même slug. Une collision en compte deux ; au-delà de
 * cette borne, ce n'est plus une collision, et l'aperçu n'a pas à tout lire.
 */
const SLUG_CANDIDATES = 20;

/**
 * Fetch a session by slug (then by document id), like the client does.
 *
 * Un slug repris par une autre session ne lui donne pas l'aperçu de
 * l'original (voir sessionSlug.ts). La session dont le slug est l'identifiant
 * est lue à part : la chaîne perpétuelle se trouve ainsi quel que soit le
 * nombre de copies, et c'est aussi le repli quand aucun slug ne répond.
 */
async function fetchSession(slug: string): Promise<SessionDoc | null> {
  const [bySlug, byId] = await Promise.all([
    db.collection("sessions").where("slug", "==", slug).limit(SLUG_CANDIDATES).get(),
    // Un slug n'est pas toujours un identifiant de document valide : ce
    // n'est alors celui d'aucune session, sans faire échouer la recherche.
    Promise.resolve()
      .then(() => db.collection("sessions").doc(slug).get())
      .catch(() => null),
  ]);
  const docSnap =
    (byId?.exists && byId.get("perpetual") === true) || bySlug.empty
      ? byId
      : bySlug.docs[slugOwnerIndex(bySlug.docs.map((d) => d.data()))];
  if (!docSnap || !docSnap.exists) return null;
  const data = docSnap.data() as SessionDoc | undefined;
  // Session masquée par la modération : pas d'aperçu social ni de carte OG.
  if (data?.hidden === true) return null;
  return data?.name ? data : null;
}

async function resolveSessionMeta(slug: string): Promise<Meta | null> {
  const data = await fetchSession(slug);
  if (!data?.name) return null;

  const description = data.description
    ? clamp(data.description)
    : "Rejoignez cette session de partage de lecture et d'étude de Torah sur Petite Jérusalem.";

  return {
    title: `${data.name} | Session de partage de lecture | Petite Jérusalem`,
    description,
    url: `${SITE_URL}/share-reading/session/${slug}`,
    type: "article",
    // Per-session Open Graph card (intention + name), generated by `ogImage`.
    image: `${SITE_URL}/og/session/${encodeURIComponent(slug)}.png`,
    jsonLd: [
      breadcrumb([
        { name: "Accueil", path: "/" },
        { name: "Partage de lectures", path: "/share-reading" },
        { name: data.name, path: `/share-reading/session/${slug}` },
      ]),
    ],
  };
}

/** Build the OG card options (label + title) for a session. */
async function resolveSessionCard(slug: string): Promise<OgCardOptions | null> {
  const data = await fetchSession(slug);
  if (!data?.name) return null;
  return {
    title: data.name,
    label: data.type === "Tehilim" ? "Chaîne de Tehilim" : "Partage d'étude",
    callToAction: data.type === "Tehilim" ? "Rejoignez la chaîne." : "Rejoignez le partage.",
  };
}

async function resolveChiourMeta(slug: string): Promise<Meta | null> {
  const { catalog } = await getSnapshot();
  let found = catalog.chiourim.find((c) => c.slug === slug) ?? null;
  if (!found) {
    // Published since the snapshot was built: the document id is the slug
    // (as on the client), one read is enough.
    const direct = await db.collection("chiourim").doc(slug).get();
    found = direct.exists ? chiourOf(direct.id, direct.data()!) : null;
  }
  if (!found) return null;
  return asMeta(chiourPage(found, catalog, await getTexteIndex(), SITE_URL));
}

async function resolveSerieMeta(serieId: string, page: number): Promise<Meta | null> {
  const { catalog } = await getSnapshot();
  let serie = catalog.series.get(serieId) ?? null;
  if (!serie) {
    const snap = await db.collection("series").doc(serieId).get();
    serie = snap.exists ? serieOf(snap.id, snap.data()!) : null;
  }
  return serie ? asMeta(seriePage(serie, catalog, SITE_URL, page)) : null;
}

async function resolveAuteurMeta(slug: string, page: number): Promise<Meta | null> {
  const { catalog } = await getSnapshot();
  const name = findAuteurName(catalog, slug);
  return name ? asMeta(auteurPage(name, catalog, SITE_URL, page)) : null;
}

async function resolveMeta(pathname: string, page: number): Promise<Meta | null> {
  const segments = pathname.split("/").filter(Boolean).map(decodeURIComponent);

  // /share-reading/session/:slug
  if (segments[0] === "share-reading" && segments[1] === "session" && segments[2]) {
    return resolveSessionMeta(segments[2]);
  }

  // /chiourim: the hub, with the authors, the series and the latest classes as
  // links (served here, not prerendered, since the classes live in Firestore).
  if (segments[0] === "chiourim" && segments.length === 1) {
    return asMeta(hubPage((await getSnapshot()).catalog, SITE_URL));
  }

  // /chiourim/auteur/:slug
  if (segments[0] === "chiourim" && segments[1] === "auteur" && segments[2]) {
    return resolveAuteurMeta(segments[2], page);
  }

  // /chiourim/serie/:id (avant /chiourim/:slug, qui aurait cherché un chiour « serie »)
  if (segments[0] === "chiourim" && segments[1] === "serie" && segments[2]) {
    return resolveSerieMeta(segments[2], page);
  }

  // /chiourim/:slug
  if (segments[0] === "chiourim" && segments[1]) {
    return resolveChiourMeta(segments[1]);
  }

  return null;
}

// Ces deux routes servent aussi les visiteurs humains (liens partagés) : leur
// concurrence est dimensionnée à part du plafond global de 3 instances, pour
// qu'un lien qui circule (diffusion WhatsApp) ne mette pas les visiteurs en
// file d'attente derrière les callables studio et le rappel quotidien.
export const socialPreview = onRequest({ maxInstances: 10 }, async (req, res) => {
  const file = Object.hasOwn(FILES, req.path) ? FILES[req.path] : null;
  if (file) {
    // Set before anything can fail: the store apps read these from their own
    // origin, and a refusal without it hides the reason.
    if (file.cors) res.set("Access-Control-Allow-Origin", "*");
    try {
      const text = await file.text();
      res.set("Cache-Control", file.cache);
      res.set("Content-Type", file.type);
      await sendCompressed(req, res, text);
    } catch (err) {
      console.error(`[socialPreview] ${req.path} failed:`, err);
      res.set("Cache-Control", "no-store");
      res.status(503).send("");
    }
    return;
  }

  const shell = await getShell();
  if (!shell) {
    // Origine injoignable et aucun shell en cache : on renvoie le visiteur
    // vers le shell statique plutôt que d'échouer.
    res.set("Cache-Control", "no-store");
    res.redirect(302, `${SITE_URL}/app`);
    return;
  }

  let meta: Meta | null = null;
  try {
    meta = await resolveMeta(req.path, Number(req.query.page ?? 1));
  } catch (err) {
    // On any data error, fall back to the default shell rather than 500.
    console.error("[socialPreview] resolveMeta failed:", err);
  }

  const html = injectMeta(
    shell,
    meta ?? {
      title: DEFAULT_TITLE,
      description: DEFAULT_DESCRIPTION,
      url: `${SITE_URL}${req.path}`,
    },
    OG_IMAGE,
  );

  // Le CDN absorbe le trafic (la réponse ne dépend que de l'URL) mais le
  // navigateur revalide à chaque visite : ce HTML référence des chunks hashés,
  // le laisser vieillir en cache navigateur recréerait des pages cassées
  // après chaque déploiement (même politique que le no-cache du hosting).
  // A session can be hidden by the moderation, a lesson taken offline: they
  // leave the shared links within the ten minutes (firebase.json says the same
  // to the CDN).
  //
  // No `stale-while-revalidate`: it is the CDN's turn to be told that this
  // HTML does not keep. It names hashed chunks, and a release deletes those of
  // the release before; served stale, it hands a visitor a page whose files
  // are gone. `s-maxage` alone bounds that to ten minutes, where the 3000 s
  // of the sharing pages, and the 86400 s of the others, bounded it to just
  // under an hour and to a day. The cost is one call to this function per URL
  // and per ten minutes, which the shell cache above already answers without
  // going to the origin.
  res.set("Cache-Control", "public, max-age=0, s-maxage=600");
  res.set("Content-Type", "text/html; charset=utf-8");
  await sendCompressed(req, res, html);
});

/**
 * Per-session Open Graph image. Wired in firebase.json for /og/session/**.
 * Returns a 1200×630 PNG with the session name + label; on any error (unknown
 * session, render failure) it redirects to the static reading sharing banner,
 * so shared links never end up without a preview.
 */
export const ogImage = onRequest({ maxInstances: 5 }, async (req, res) => {
  try {
    const last = req.path.split("/").filter(Boolean).pop() ?? "";
    const slug = decodeURIComponent(last).replace(/\.png$/i, "");
    const card = slug ? await resolveSessionCard(slug) : null;

    if (!card) {
      res.redirect(302, SESSION_FALLBACK_IMAGE);
      return;
    }

    // Import différé : le binaire natif resvg (et 1,3 Mo de polices) ne se
    // charge qu'ici, pas au démarrage à froid des callables, du trigger de
    // modération et du rappel planifié, qui partagent ce codebase.
    const { renderOgPng } = await import("./ogCard");
    const png = renderOgPng(card);
    // Depends only on the session, but a hidden one must leave the shared
    // links within the hour: 10 minutes in a browser, 30 in the CDN, and 20
    // more at most while the CDN fetches it again.
    res.set("Cache-Control", "public, max-age=600, s-maxage=1800, stale-while-revalidate=1200");
    res.set("Content-Type", "image/png");
    res.status(200).send(png);
  } catch (err) {
    console.error("[ogImage] failed:", err);
    res.redirect(302, SESSION_FALLBACK_IMAGE);
  }
});
