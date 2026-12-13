import { onBeforeUnmount, onMounted, ref, type Ref } from "vue";

/**
 * The reading column and the free room around it, for the magnifier of the
 * form of the page (pageZoom.ts). Measured on a mark without height, which
 * the component lays at the head of its content: `ruler`.
 *
 * The column can move without changing width (the commentaries' column pushes
 * it aside, the volet of the study desk is pulled by its edge): it is measured
 * again when the reading page changes class, and when the root says that a
 * side or a chosen width has changed.
 */

/** L'écart gardé entre la page agrandie et le bord de l'écran, ou le volet. */
const GUTTER = 16;

export function useReadingColumn(): {
  ruler: Ref<HTMLElement | null>;
  column: Ref<number>;
  free: Ref<{ left: number; right: number }>;
} {
  const ruler = ref<HTMLElement | null>(null);
  const column = ref(0);
  const free = ref({ left: 0, right: 0 });

  function measure(): void {
    const rect = ruler.value?.getBoundingClientRect();
    if (!rect?.width) return;
    // The commentaries' column of a wide screen bounds the room, and so does
    // the volet of the study desk, each on either side.
    let start = 0;
    let end = document.documentElement.clientWidth;
    for (const el of document.querySelectorAll(".commentary-panel.sheet-docked, .study-volet")) {
      const panel = el.getBoundingClientRect();
      if (!panel.width) continue;
      if (panel.left >= rect.right) end = Math.min(end, panel.left);
      else if (panel.right <= rect.left) start = Math.max(start, panel.right);
    }
    column.value = rect.width;
    free.value = { left: rect.left - start - GUTTER, right: end - rect.right - GUTTER };
  }

  let frame = 0;
  const remeasure = (): void => {
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(measure);
  };
  let resizes: ResizeObserver | null = null;
  let moves: MutationObserver | null = null;

  onMounted(() => {
    measure();
    window.addEventListener("resize", remeasure);
    if (typeof ResizeObserver !== "undefined" && ruler.value) {
      resizes = new ResizeObserver(remeasure);
      resizes.observe(ruler.value);
    }
    if (typeof MutationObserver !== "undefined") {
      moves = new MutationObserver(remeasure);
      const page = ruler.value?.closest("main");
      if (page) moves.observe(page, { attributes: true, attributeFilter: ["class"] });
      moves.observe(document.documentElement, {
        attributes: true,
        attributeFilter: ["style", "data-study-volet", "data-side-rail"],
      });
    }
  });

  onBeforeUnmount(() => {
    cancelAnimationFrame(frame);
    window.removeEventListener("resize", remeasure);
    resizes?.disconnect();
    moves?.disconnect();
  });

  return { ruler, column, free };
}
