import { computed, ref, watch, type Ref } from "vue";
import { useI18n } from "vue-i18n";
import { mealNight } from "../services/mealStart";
import { isDeviceClock } from "../services/zmanim/timeZone";
import { formatZmanTime, type ZmanimPlace } from "../services/zmanimService";
import { useConfirm } from "./useConfirm";

/**
 * "Did you start eating before 17:02?": asked when Birkat Hamazon opens on an
 * evening whose text depends on it (services/mealStart). "Before" keeps the
 * text of the day that has just ended; "after", or the window closed without
 * an answer, leaves the evening's. The page then says which one it follows
 * (MealStartNote), and the question can be asked again from there: closed
 * without an answer that time, the window leaves the one already given.
 *
 * The answer is worth this opening only: another meal may follow in the same
 * evening. Nothing is stored.
 *
 * Nor is it asked with the sunset of Paris, taken for want of a place, on a
 * phone that lives at another hour: the hour would be wrong.
 *
 * Whoever is reading while the sun sets began to eat before it: they are not
 * interrupted, and the text stays the one they are reading.
 */

/** The reader's clock ticks every 30 s; past this, the page was asleep. */
const FOLLOWED_MS = 2 * 60_000;

export function useMealStart(
  /** Birkat Hamazon is on the page, its text loaded. */
  reading: Readonly<Ref<boolean>>,
  place: Readonly<Ref<ZmanimPlace>>,
  now: Readonly<Ref<Date>>,
) {
  const { t, locale } = useI18n();
  const { confirm } = useConfirm();

  const placed = computed(
    () => place.value.source !== "default" || isDeviceClock(place.value.tzid, now.value),
  );
  const night = computed(() =>
    reading.value && placed.value ? mealNight(place.value, now.value) : null,
  );
  const answer = ref<{ tonight: number; before: boolean } | null>(null);
  /** Before sunset or not; null as long as there is nothing to ask or no answer. */
  const startedBefore = computed(() =>
    answer.value && answer.value.tonight === night.value?.tonight ? answer.value.before : null,
  );
  const time = computed(() =>
    night.value ? formatZmanTime(night.value.sunset, place.value.tzid, locale.value) : "",
  );

  async function ask(): Promise<void> {
    if (!night.value) return;
    const { tonight } = night.value;
    const before = await confirm({
      title: t("textReading.meal.title", { time: time.value }),
      message: t("textReading.meal.message"),
      confirmLabel: t("textReading.meal.before"),
      cancelLabel: t("textReading.meal.after"),
      whenClosed: startedBefore.value ?? false,
    });
    // The page may have been left on the question.
    if (reading.value) answer.value = { tonight, before };
  }

  watch(
    [reading, () => night.value?.tonight ?? null, now],
    ([open, tonight, at], [wasOpen, wasTonight, was]) => {
      if (!open) {
        answer.value = null;
        return;
      }
      if (tonight === null || (wasOpen && tonight === wasTonight)) return;
      const sunset = night.value!.sunset.getTime();
      const readThrough =
        wasOpen === true &&
        was !== undefined &&
        was.getTime() < sunset &&
        at.getTime() - was.getTime() < FOLLOWED_MS &&
        document.visibilityState === "visible";
      if (readThrough) answer.value = { tonight, before: true };
      else void ask();
    },
    { immediate: true },
  );

  return { startedBefore, time, ask };
}
