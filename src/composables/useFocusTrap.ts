import { nextTick, onScopeDispose, watch, type Ref } from "vue";

/**
 * The keyboard of a window that covers the page (AppModal, the introduction,
 * the video of what changed, the required update, the study table).
 *
 * A window that says `aria-modal` promises that nothing exists behind it. The
 * keyboard has to keep that promise: it comes into the window when it opens,
 * Tab goes round inside, Escape is for the window on top alone, and what had
 * the keyboard before gets it back at the end. Without it, Tab went on
 * through the page hidden underneath, out of sight.
 */
export interface FocusTrapOptions {
  /** Escape. Left out, the key does nothing: the window has no way out. */
  onEscape?: () => void;
  /**
   * Where the keyboard lands: on the first control ("first", or the element
   * marked `data-autofocus`), or on the window itself ("root", for a window
   * whose first control is the way out: Enter must not close it at once).
   */
  initial?: "first" | "root";
  /** Do not scroll to what takes the keyboard (a sheet still rising). */
  preventScroll?: () => boolean;
}

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), summary, [tabindex]:not([tabindex="-1"])';

/** Can this element take the keyboard now? Not when hidden or put to sleep. */
function reachable(element: HTMLElement): boolean {
  if (element.tabIndex < 0 || element.closest("[inert], [hidden]")) return false;
  return element.checkVisibility?.({ visibilityProperty: true }) ?? true;
}

/**
 * The windows open right now, the last opened on top: the only one that
 * answers the keyboard. A key pressed while the keyboard is outside every
 * window (the button that had it left the page) goes to it too.
 */
const openWindows: symbol[] = [];

/** `root` is the window; it needs `tabindex="-1"` to hold the keyboard itself. */
export function useFocusTrap(
  open: Ref<boolean>,
  root: Ref<HTMLElement | null>,
  options: FocusTrapOptions = {},
) {
  const self = Symbol("window");
  /** The window as it was listened to: `root` is empty once it has left. */
  let listened: HTMLElement | null = null;
  let previouslyFocused: HTMLElement | null = null;
  let active = false;

  const onTop = (): boolean => openWindows[openWindows.length - 1] === self;

  const focusables = (): HTMLElement[] =>
    root.value ? [...root.value.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(reachable) : [];

  function onKeydown(event: KeyboardEvent): void {
    if (!onTop()) return;
    if (event.key === "Escape") {
      // A list open inside the window has taken the key to close itself: one
      // Escape closes one thing.
      if (event.defaultPrevented || !options.onEscape) return;
      event.preventDefault();
      options.onEscape();
      return;
    }
    if (event.key !== "Tab") return;
    const items = focusables();
    if (items.length === 0) {
      event.preventDefault();
      root.value?.focus();
      return;
    }
    const first = items[0];
    const last = items[items.length - 1];
    const focused = document.activeElement;
    // On the window itself, the keyboard is before its first control.
    const inside = focused !== root.value && (root.value?.contains(focused) ?? false);
    if (event.shiftKey && (focused === first || !inside)) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && (focused === last || !inside)) {
      event.preventDefault();
      first.focus();
    }
  }

  /**
   * The key pressed inside has been answered already, on its way up. So has
   * one that a window above took to close itself: that window may be gone by
   * the time the key gets here, and one Escape closes one window.
   */
  function onDocumentKeydown(event: KeyboardEvent): void {
    if (event.defaultPrevented || listened?.contains(event.target as Node | null)) return;
    onKeydown(event);
  }

  async function enter(): Promise<void> {
    active = true;
    previouslyFocused = document.activeElement as HTMLElement | null;
    openWindows.push(self);
    document.addEventListener("keydown", onDocumentKeydown);
    await nextTick();
    if (!active || !root.value) return;
    listened = root.value;
    listened.addEventListener("keydown", onKeydown);
    const target =
      root.value.querySelector<HTMLElement>("[data-autofocus]") ??
      (options.initial === "root" ? root.value : (focusables()[0] ?? root.value));
    target.focus({ preventScroll: options.preventScroll?.() ?? false });
  }

  function leave(): void {
    if (!active) return;
    active = false;
    const index = openWindows.indexOf(self);
    if (index !== -1) openWindows.splice(index, 1);
    document.removeEventListener("keydown", onDocumentKeydown);
    listened?.removeEventListener("keydown", onKeydown);
    listened = null;
    previouslyFocused?.focus?.();
    previouslyFocused = null;
  }

  watch(open, (isOpen) => (isOpen ? void enter() : leave()), { immediate: true });
  onScopeDispose(leave);

  /**
   * To call when the window changes what it shows: the control that had the
   * keyboard may have left with the step before, and the keyboard with it.
   */
  async function keepFocus(): Promise<void> {
    await nextTick();
    if (onTop() && root.value && !root.value.contains(document.activeElement)) {
      root.value.focus({ preventScroll: true });
    }
  }

  return { keepFocus };
}
