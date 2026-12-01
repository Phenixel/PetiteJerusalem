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
} from "./studio";
// Modération : compteur de signalements + masquage auto au 3e signalement.
export { onSessionReported } from "./moderation";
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
// MCP server: lets an assistant (a Claude connector) read the user messages,
// with the owner's consent. Served on the site's domain, see docs/mcp.md.
export { mcp } from "./mcp";
// Authors' Telegram bot: drop off a lesson through a chat (docs/telegram.md).
export { telegramWebhook, onTelegramSubmission } from "./telegram";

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

type Meta = {
  title: string;
  description: string;
  url: string;
  type?: string;
  /** Overrides the default OG/Twitter image (e.g. a per-session card). */
  image?: string;
  /**
   * Données structurées (schema.org) de la page, posées dans le <head>. Les
   * pages statiques en ont depuis le prérendu ; les pages dynamiques n'en
   * avaient aucune, un chiour n'était donc jamais reconnu comme un audio.
   */
  jsonLd?: Record<string, unknown>[];
};

/** Escape a value so it is safe inside a double-quoted HTML attribute. */
function escapeAttr(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/** Trim a description to a clean length for previews. */
function clamp(text: string, max = 200): string {
  const clean = text.replace(/\s+/g, " ").trim();
  if (clean.length <= max) return clean;
  return `${clean.slice(0, max - 1).trimEnd()}…`;
}

function setTitle(html: string, title: string): string {
  // Fonction de remplacement, pas une chaîne : `$'`, `$&` ou `$1` dans un nom
  // de session seraient interprétés par String.replace (un titre « $' »
  // recopiait tout le HTML qui suit dans la balise).
  return html.replace(/<title>[\s\S]*?<\/title>/, () => `<title>${escapeAttr(title)}</title>`);
}

function setMeta(html: string, attr: "name" | "property", value: string, content: string): string {
  const re = new RegExp(
    `(<meta\\b[^>]*\\b${attr}="${value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}"[^>]*\\bcontent=")[\\s\\S]*?(")`,
  );
  return html.replace(re, (_m, p1, p2) => `${p1}${escapeAttr(content)}${p2}`);
}

function setCanonical(html: string, href: string): string {
  return html.replace(
    /(<link\b[^>]*rel="canonical"[^>]*href=")[^"]*(")/,
    (_m, p1, p2) => `${p1}${escapeAttr(href)}${p2}`,
  );
}

/** Build a small crawlable body so non-JS bots see real content, not an empty SPA shell. */
function bodyFor(meta: Meta): string {
  return (
    `<main class="seo-article">` +
    `<h1>${escapeAttr(meta.title.split(" | ")[0])}</h1>` +
    `<p>${escapeAttr(meta.description)}</p>` +
    `<p><a href="${escapeAttr(meta.url)}">Voir sur Petite Jérusalem</a></p>` +
    `</main>`
  );
}

/** Inject page-specific metadata + crawlable body into the (empty) SPA shell. */
function injectMeta(shell: string, meta: Meta): string {
  let html = shell;
  const image = meta.image ?? OG_IMAGE;
  html = setTitle(html, meta.title);
  html = setMeta(html, "name", "description", meta.description);
  html = setMeta(html, "property", "og:title", meta.title);
  html = setMeta(html, "property", "og:description", meta.description);
  html = setMeta(html, "property", "og:url", meta.url);
  html = setMeta(html, "property", "og:type", meta.type ?? "website");
  html = setMeta(html, "property", "og:image", image);
  html = setMeta(html, "name", "twitter:title", meta.title);
  html = setMeta(html, "name", "twitter:description", meta.description);
  html = setMeta(html, "name", "twitter:image", image);
  // Per-session cards are 1200×630; keep the dimensions in sync with the image.
  if (meta.image) {
    html = setMeta(html, "property", "og:image:width", "1200");
    html = setMeta(html, "property", "og:image:height", "630");
  }
  html = setCanonical(html, meta.url);
  if (meta.jsonLd?.length) {
    const blocks = meta.jsonLd
      // `<` échappé : un « </script> » dans un nom fermerait la balise.
      .map(
        (obj) =>
          `<script type="application/ld+json">${JSON.stringify(obj).replace(/</g, "\\u003c")}</script>`,
      )
      .join("\n    ");
    html = html.replace("</head>", `    ${blocks}\n  </head>`);
  }
  // The shell ships an empty `<div id="app"></div>`; fill it. Vue clears and
  // re-renders #app on mount, so human visitors are unaffected.
  html = html.replace(
    /(<div id="app">)(<\/div>)/,
    (_m, open, close) => `${open}${bodyFor(meta)}${close}`,
  );
  return html;
}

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

// ---- Chiourim (Firestore, cached) ----

type ChiourPreview = {
  name: string;
  description: string;
  auteur: string | null;
  /** L'URL de l'audio et sa durée (secondes), pour les données structurées. */
  mediaUrl?: string | null;
  duration?: number | null;
  /** The class's series: its title no longer repeats it, the preview says it. */
  serieId?: string | null;
};

/**
 * A class's title followed by its series, unless it already contains it:
 * « Chapitre 3 (2/7) · Shaar Habitahon ». Copy of `titleWithSerie`
 * (src/composables/useChiourPlayback.ts), so the preview of a shared link
 * says what the page's tab says.
 */
function titleWithSerie(title: string, serieName: string | null | undefined): string {
  const fold = (value: string) =>
    value
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase();
  if (!serieName || fold(title).includes(fold(serieName))) return title;
  return `${title} · ${serieName}`;
}

let chiourimCache: { data: ChiourPreview[]; ts: number } | null = null;
const CHIOURIM_TTL = 10 * 60 * 1000;

function chiourSlug(name: string): string {
  return name
    .trim()
    .replace(/\s+/g, "-")
    .replace(/[/'"""''`?#]/g, "");
}

async function getChiourim(): Promise<ChiourPreview[]> {
  if (chiourimCache && Date.now() - chiourimCache.ts < CHIOURIM_TTL) {
    return chiourimCache.data;
  }
  const snap = await db.collection("chiourim").get();
  const data: ChiourPreview[] = snap.docs
    // Brouillons exclus : pas d'aperçu social pour un chiour non publié.
    .filter((d) => d.data().published !== false)
    .map((d) => {
      const x = d.data();
      return {
        name: (x.name as string) ?? "",
        description: (x.description as string) ?? "",
        auteur: (x.auteur as string | null) ?? null,
        mediaUrl: (x.mediaUrl as string | null) ?? null,
        duration: (x.duration as number | null) ?? null,
        serieId: (x.serieId as string | null) ?? null,
      };
    });
  chiourimCache = { data, ts: Date.now() };
  return data;
}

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
  // L'id du document EST le slug (comme côté client) : un seul doc suffit dans
  // le cas courant. Le scan du catalogue ne reste qu'en filet de sécurité pour
  // d'éventuels documents hérités dont l'id ne suit pas cette convention.
  let found: ChiourPreview | null = null;
  const direct = await db.collection("chiourim").doc(slug).get();
  const directData = direct.exists ? direct.data() : undefined;
  if (directData && directData.published !== false && directData.name) {
    found = {
      name: (directData.name as string) ?? "",
      description: (directData.description as string) ?? "",
      auteur: (directData.auteur as string | null) ?? null,
      mediaUrl: (directData.mediaUrl as string | null) ?? null,
      duration: (directData.duration as number | null) ?? null,
      serieId: (directData.serieId as string | null) ?? null,
    };
  } else {
    const chiourim = await getChiourim();
    found = chiourim.find((c) => chiourSlug(c.name) === slug) ?? null;
  }
  if (!found) return null;

  const serie = found.serieId
    ? await db
        .collection("series")
        .doc(found.serieId)
        .get()
        .catch(() => null)
    : null;
  const name = titleWithSerie(found.name, serie?.data()?.name as string | undefined);

  const description = found.description
    ? clamp(found.description)
    : "Écoutez ce chiour : cours et leçons de Torah sur Petite Jérusalem.";

  const author = found.auteur ? ` par ${found.auteur}` : "";
  const url = `${SITE_URL}/chiourim/${slug}`;

  // Un chiour est un enregistrement audio : le dire à schema.org (AudioObject)
  // permet aux moteurs de le classer comme tel, avec sa durée et son auteur.
  const audio: Record<string, unknown> = {
    "@context": "https://schema.org",
    "@type": "AudioObject",
    name,
    description,
    url,
    inLanguage: "fr",
    isAccessibleForFree: true,
    publisher: { "@type": "Organization", name: "Petite Jérusalem", url: `${SITE_URL}/` },
  };
  if (found.auteur) audio.author = { "@type": "Person", name: found.auteur };
  if (found.mediaUrl) audio.contentUrl = found.mediaUrl;
  if (found.duration) audio.duration = isoDuration(found.duration);

  return {
    title: `${name}${author} | Chiour | Petite Jérusalem`,
    description,
    url,
    type: "article",
    jsonLd: [
      breadcrumb([
        { name: "Accueil", path: "/" },
        { name: "Chiourim", path: "/chiourim" },
        { name, path: `/chiourim/${slug}` },
      ]),
      audio,
    ],
  };
}

/** 754 secondes → « PT12M34S », la durée telle que schema.org l'attend. */
function isoDuration(seconds: number): string {
  const total = Math.max(0, Math.round(seconds));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  return `PT${h ? `${h}H` : ""}${m ? `${m}M` : ""}${s || (!h && !m) ? `${s}S` : ""}`;
}

/** /chiourim/serie/:id : un seul document, pas le catalogue entier. */
async function resolveSerieMeta(serieId: string): Promise<Meta | null> {
  const snap = await db.collection("series").doc(serieId).get();
  const data = snap.exists ? snap.data() : undefined;
  if (!data?.name) return null;
  const name = data.name as string;
  const description = data.description
    ? clamp(data.description as string)
    : `Tous les épisodes de la série « ${name} » : cours et leçons de Torah à écouter sur Petite Jérusalem.`;
  return {
    title: `${name} | Série de chiourim | Petite Jérusalem`,
    description,
    url: `${SITE_URL}/chiourim/serie/${serieId}`,
    type: "website",
  };
}

async function resolveAuteurMeta(slug: string): Promise<Meta | null> {
  const chiourim = await getChiourim();
  const author = chiourim
    .map((c) => c.auteur)
    .find((a): a is string => !!a && chiourSlug(a) === slug);
  if (!author) return null;

  const count = chiourim.filter((c) => c.auteur === author).length;

  return {
    title: `${author} | Chiourim | Petite Jérusalem`,
    description: `Tous les chiourim de ${author} sur Petite Jérusalem : ${count} cours et leçons de Torah à écouter.`,
    url: `${SITE_URL}/chiourim/auteur/${slug}`,
    type: "website",
  };
}

async function resolveMeta(pathname: string): Promise<Meta | null> {
  const segments = pathname.split("/").filter(Boolean).map(decodeURIComponent);

  // /share-reading/session/:slug
  if (segments[0] === "share-reading" && segments[1] === "session" && segments[2]) {
    return resolveSessionMeta(segments[2]);
  }

  // /chiourim/auteur/:slug
  if (segments[0] === "chiourim" && segments[1] === "auteur" && segments[2]) {
    return resolveAuteurMeta(segments[2]);
  }

  // /chiourim/serie/:id (avant /chiourim/:slug, qui aurait cherché un chiour « serie »)
  if (segments[0] === "chiourim" && segments[1] === "serie" && segments[2]) {
    return resolveSerieMeta(segments[2]);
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
    meta = await resolveMeta(req.path);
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
  );

  // Le CDN absorbe le trafic (la réponse ne dépend que de l'URL) mais le
  // navigateur revalide à chaque visite : ce HTML référence des chunks hashés,
  // le laisser vieillir en cache navigateur recréerait des pages cassées
  // après chaque déploiement (même politique que le no-cache du hosting).
  res.set("Cache-Control", "public, max-age=0, s-maxage=600, stale-while-revalidate=86400");
  res.set("Content-Type", "text/html; charset=utf-8");
  res.status(200).send(html);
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
    // Depends only on the session content; cache hard on the CDN.
    res.set("Cache-Control", "public, max-age=600, s-maxage=86400");
    res.set("Content-Type", "image/png");
    res.status(200).send(png);
  } catch (err) {
    console.error("[ogImage] failed:", err);
    res.redirect(302, SESSION_FALLBACK_IMAGE);
  }
});
