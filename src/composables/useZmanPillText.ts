import { useI18n } from "vue-i18n";
import { zmanPhase, zmanTarget, type ZmanPlan } from "../services/tefilaZman";
import { useZmanCountdown, useZmanDuration } from "./useZmanCountdown";

/**
 * What the pill of a moment of prayer says (ZmanPill.vue): « Min'ha jusqu'à
 * 18:51 », « Arvit à partir de 19:31 », and how long until that time
 * (« dans 3 h », « encore 2 h 21 »; nothing once it has passed). Shared by
 * the reader and the times page, so the two pills always read alike.
 */
export function useZmanPillText(): (
  plan: ZmanPlan,
  now: Date,
  clock: (date: Date) => string,
) => { text: string; left: string } {
  const { t } = useI18n();
  const countdown = useZmanCountdown();
  const duration = useZmanDuration();

  return (plan, now, clock) => {
    const phase = zmanPhase(plan, now);
    const target = zmanTarget(plan, phase);
    const name = t(`textReading.zman.${plan.moment}.name`);
    const text = t(`textReading.zman.pill.${phase}`, { name, time: clock(target) });
    if (phase === "after") return { text, left: "" };
    const left =
      phase === "before"
        ? countdown(target, now)
        : t("textReading.zman.left", { duration: duration(target, now) });
    return { text, left };
  };
}
