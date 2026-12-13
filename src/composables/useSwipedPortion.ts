import { useI18n } from "vue-i18n";
import { useParcours } from "./useParcours";
import { useParcoursViews } from "./useParcoursViews";
import { useToast } from "./useToast";
import { haptic } from "../services/haptics";
import type { ProgramObjective } from "../services/parcours/model";
import type { Task } from "../services/parcours/schedule";

/**
 * The portion of a program, swiped to the right on its page (at the day or
 * at the week): it is done, and leaves the card. The message that says so
 * carries « Annuler » for a few seconds, the way back the card itself no
 * longer offers (docs/design.md, "What a gesture did without asking can be
 * taken back").
 */
export function useSwipedPortion() {
  const { t } = useI18n();
  const toast = useToast();
  const store = useParcours();
  const views = useParcoursViews();

  return function markPortionDone(task: Task, program: ProgramObjective): void {
    const day = store.today.value;
    haptic("done");
    store.setDone(task, day, true, "objective_swipe");
    toast.undoable(t("common.doneNamed", { name: views.portionText(task, program) }), () =>
      store.setDone(task, day, false, "objective_undo"),
    );
  };
}
