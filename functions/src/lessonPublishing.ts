/**
 * Putting lessons online and taking them offline, from the administration
 * pages. A draft and its audio live apart from the published lessons
 * (lessonStore.js): publishing moves both, which a browser cannot do.
 */
import { onCall, HttpsError } from "firebase-functions/v2/https";
import { logger } from "firebase-functions/v2";
import { isOwner } from "./mcp/owner";
import { LessonError } from "./lessonStore";
import { lessons } from "./studio";

const MAX_LESSONS = 200;
/** Lessons moved at the same time: a copy inside the bucket is short. */
const AT_ONCE = 8;

export type PublishResult = { done: string[]; failed: { slug: string; reason: string }[] };

/** Moves each lesson; one that fails does not hold back the others. */
export async function setPublished(
  store: Pick<ReturnType<typeof lessons>, "publish" | "unpublish">,
  slugs: string[],
  published: boolean,
): Promise<PublishResult> {
  const result: PublishResult = { done: [], failed: [] };
  for (let i = 0; i < slugs.length; i += AT_ONCE) {
    await Promise.all(
      slugs.slice(i, i + AT_ONCE).map(async (slug) => {
        try {
          await (published ? store.publish(slug) : store.unpublish(slug));
          result.done.push(slug);
        } catch (error) {
          const reason = error instanceof LessonError ? error.code : "internal";
          logger.error("[lessons] not moved", { slug, published, error: String(error) });
          result.failed.push({ slug, reason });
        }
      }),
    );
  }
  return result;
}

export const adminPublishChiourim = onCall({ timeoutSeconds: 300 }, async (request) => {
  if (!isOwner(request.auth?.token)) {
    throw new HttpsError("permission-denied", "Réservé à l'administrateur.");
  }
  const { slugs, published } = (request.data ?? {}) as Record<string, unknown>;
  if (
    typeof published !== "boolean" ||
    !Array.isArray(slugs) ||
    slugs.length === 0 ||
    slugs.length > MAX_LESSONS ||
    slugs.some((s) => typeof s !== "string" || !s || s.length > 300 || s.includes("/"))
  ) {
    throw new HttpsError("invalid-argument", "Liste de chiourim invalide.");
  }
  return setPublished(lessons(), [...new Set(slugs as string[])], published);
});
