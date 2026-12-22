import { ref, watch, type Ref } from "vue";
import { chiourService } from "../services/chiourService";
import type { Chiour } from "../models/models";

/**
 * The descriptions of the lessons, for a search. The light catalog leaves them
 * out (two thirds of its weight): they are asked for once the field is
 * touched, so that they are there by the first letters and the results do not
 * change order under the reader's eyes.
 *
 * `read` moves when they join the lessons: a list computed from them follows it.
 */
export function useLessonDescriptions(term: Ref<string>, chiourim: Ref<Chiour[]>) {
  const read = ref(0);
  let wanted = false;

  async function complete(): Promise<void> {
    if (await chiourService.completeDescriptions(chiourim.value)) read.value += 1;
  }

  function prepare(): void {
    wanted = true;
    void complete();
  }

  // Every letter asks again: after a failure, the next one has another try.
  watch([term, chiourim], ([typed]) => {
    if (wanted || typed.trim()) void complete();
  });

  return { read, prepare };
}
