/**
 * What a change to a published lesson, a series or an author sets off: the
 * catalog's snapshot is rebuilt (chiourimIndexStore.ts), and a lesson that
 * just became visible is announced to IndexNow.
 *
 * IndexNow: the site's pages are submitted after each deployment
 * (scripts/indexnow.mjs), but a class is published from the backoffice or an
 * author's studio at any time, without a deployment: Bing (and ChatGPT search,
 * which reads Bing's index) would only learn of it at the next one. Google
 * does not use IndexNow; it reads the classes' sitemap (/sitemap-chiourim.xml).
 */
import { onDocumentWritten } from "firebase-functions/v2/firestore";
import { onSchedule } from "firebase-functions/v2/scheduler";
import { logger } from "firebase-functions/v2";
import { changesCatalog, isPublishTransition, publishedUrls } from "./chiourimSeo";
import { catchUpSnapshot, chiourOf, refreshSnapshot, serieOf } from "./chiourimIndexStore";

const PRODUCTION = "https://petite-jerusalem.fr";
const SITE_URL = process.env.SITE_URL || PRODUCTION;
// The ownership key, served at the root of the site (public/<key>.txt).
const KEY = "7928be0e14242cf92e167550affa3215";

/** Room and time to read the whole collection, and to wait for a batch to end. */
const BUILDER = { memory: "512MiB", timeoutSeconds: 300 } as const;

const rebuild = () =>
  refreshSnapshot().catch((error) => {
    logger.error("[chiourimIndex] not rebuilt", { error: String(error) });
  });

export const onSerieWritten = onDocumentWritten(
  { ...BUILDER, document: "series/{serieId}" },
  async (event) => {
    const of = (data?: FirebaseFirestore.DocumentData) =>
      data ? serieOf(event.params.serieId, data) : null;
    if (changesCatalog(of(event.data?.before?.data()), of(event.data?.after?.data()))) {
      await rebuild();
    }
  },
);

export const onAuteurWritten = onDocumentWritten(
  { ...BUILDER, document: "auteurs/{auteurId}" },
  async (event) => {
    const of = (data?: FirebaseFirestore.DocumentData) =>
      data ? { name: data.name, bio: data.bio } : null;
    if (changesCatalog(of(event.data?.before?.data()), of(event.data?.after?.data()))) {
      await rebuild();
    }
  },
);

/** The safety net: a rebuild that failed, and a full one every day. */
export const refreshChiourimIndex = onSchedule({ ...BUILDER, schedule: "every 60 minutes" }, () =>
  catchUpSnapshot(),
);

export const onChiourPublished = onDocumentWritten(
  { ...BUILDER, document: "chiourim/{chiourId}" },
  async (event) => {
    const before = event.data?.before?.data();
    const after = event.data?.after?.data();
    // Released apps count a listen on the lesson itself: nothing to rebuild for
    // that, nor for a draft from before the drafts' own collection.
    const of = (data?: FirebaseFirestore.DocumentData) =>
      data ? chiourOf(event.params.chiourId, data) : null;
    if (!changesCatalog(of(before), of(after))) return;
    await rebuild();
    if (!isPublishTransition(before, after) || !after) return;
    // Staging is not indexed, the local emulators are nowhere: nothing to tell
    // a search engine about them.
    if (SITE_URL !== PRODUCTION || process.env.FUNCTIONS_EMULATOR === "true") return;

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
  },
);
