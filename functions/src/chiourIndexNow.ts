/**
 * IndexNow when a class is published.
 *
 * The site's pages are submitted after each deployment (scripts/indexnow.mjs),
 * but a class is published from the backoffice or an author's studio at any
 * time, without a deployment: Bing (and ChatGPT search, which reads Bing's
 * index) would only learn of it at the next one. This trigger tells IndexNow
 * as soon as a class becomes visible. Google does not use IndexNow; it reads
 * the classes' sitemap (/sitemap-chiourim.xml).
 */
import { onDocumentWritten } from "firebase-functions/v2/firestore";
import { logger } from "firebase-functions/v2";
import { isPublishTransition, publishedUrls } from "./chiourimSeo";

const PRODUCTION = "https://petite-jerusalem.fr";
const SITE_URL = process.env.SITE_URL || PRODUCTION;
// The ownership key, served at the root of the site (public/<key>.txt).
const KEY = "7928be0e14242cf92e167550affa3215";

export const onChiourPublished = onDocumentWritten("chiourim/{chiourId}", async (event) => {
  const before = event.data?.before?.data();
  const after = event.data?.after?.data();
  if (!isPublishTransition(before, after) || !after) return;
  // Staging is not indexed: nothing to tell a search engine about it.
  if (SITE_URL !== PRODUCTION) return;

  const urlList = publishedUrls(
    {
      slug: (after.slug as string) || event.params.chiourId,
      name: after.name as string,
      auteur: (after.auteur as string | null) ?? null,
      serieId: (after.serieId as string | null) ?? null,
      description: "",
      episode: null,
      categories: [],
      mediaUrl: null,
      duration: null,
      fileSize: null,
      texteId: null,
      texteChapitre: null,
      createdAt: null,
      updatedAt: null,
    },
    SITE_URL,
  );
  try {
    const res = await fetch("https://api.indexnow.org/indexnow", {
      method: "POST",
      headers: { "Content-Type": "application/json; charset=utf-8" },
      body: JSON.stringify({
        host: new URL(SITE_URL).host,
        key: KEY,
        keyLocation: `${SITE_URL}/${KEY}.txt`,
        urlList,
      }),
      signal: AbortSignal.timeout(10_000),
    });
    // 200 accepted, 202 accepted with the key still being checked.
    if (res.status === 200 || res.status === 202) {
      logger.info("[indexnow] class submitted", { urls: urlList });
    } else {
      logger.warn("[indexnow] refused", { status: res.status, body: await res.text() });
    }
  } catch (err) {
    // A missed ping is caught up by the next deployment's submission.
    logger.warn("[indexnow] failed", { error: String(err) });
  }
});
