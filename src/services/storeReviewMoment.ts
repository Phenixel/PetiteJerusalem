import { shallowRef } from "vue";
import { isNativeApp } from "../config/platform";
import type { ReviewTrigger } from "./storeReview";

/**
 * A good moment to ask for a store rating, noted where it happens and
 * honoured later on a calm page (composables/useStoreReviewPrompt.ts). Kept
 * apart from storeReview.ts so that noting one (from parcours/tracking.ts)
 * loads neither the plugin nor the rule. In memory only: it dies with the app.
 */
export const pendingReviewMoment = shallowRef<{ trigger: ReviewTrigger; at: number } | null>(null);

export function noteReviewMoment(trigger: ReviewTrigger, now: number = Date.now()): void {
  if (!isNativeApp) return;
  pendingReviewMoment.value = { trigger, at: now };
}
