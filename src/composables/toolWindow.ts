import { computed, ref, type ComputedRef } from "vue";
import { analyticsService } from "../services/analyticsService";

/**
 * The shared state of a Sidour tool's window (the Kotel compass, the
 * tefillin mirror, the six directions, the moon finder).
 *
 * It is app-wide: the title or menu that opens a window and the window
 * itself live in separate trees of components, and the window is mounted
 * once, by the liturgy reader or by the Sidour page.
 *
 * Opening sends the tool's event with where it was opened from. The reading
 * menu offers a tool while a text that carries it is on screen: a counter
 * rather than a flag, while one reading page replaces another (the next one
 * mounts before the previous one unmounts).
 */
export interface ToolWindow<Source extends string> {
  /** The window is open. */
  isOpen: ComputedRef<boolean>;
  open: (source: Source) => void;
  close: () => void;
  addOffer: () => void;
  removeOffer: () => void;
  /** A text on screen carries the tool: the reading menu offers it. */
  offered: ComputedRef<boolean>;
}

export function toolWindow<Source extends string>(openedEvent: string): ToolWindow<Source> {
  const open = ref(false);
  const offering = ref(0);
  return {
    isOpen: computed(() => open.value),
    open(source) {
      open.value = true;
      analyticsService.capture(openedEvent, { source });
    },
    close() {
      open.value = false;
    },
    addOffer() {
      offering.value += 1;
    },
    removeOffer() {
      offering.value = Math.max(0, offering.value - 1);
    },
    offered: computed(() => offering.value > 0),
  };
}
