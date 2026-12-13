import { readonly, ref } from "vue";

/**
 * Is the screen wide enough to read side by side? The text, its commentaries
 * in a column next to it (CommentaryPanel.vue), and the commands of a
 * passage in a bubble next to it (ReadingSelectionMenu.vue). Otherwise, as
 * on a phone, they rise from the bottom of the screen in a bottom sheet, app
 * and site alike.
 *
 * Two conditions:
 *
 * - at least 640 px wide, where a phone stops being one: a tablet, a
 *   computer, an open foldable (from about 690 to 880 px depending on the
 *   model) or a phone held in landscape;
 * - and the device held in landscape. In portrait, an open foldable or a
 *   tablet reads like a phone: a column of 300 px of commentaries next to
 *   a column of text just as narrow made both hard to read, where the bottom
 *   sheet gives the text the whole width.
 *
 * The orientation is the screen's (`screen.orientation`), not the window's:
 * on Android the keyboard shrinks the web view, and an open foldable in
 * portrait would otherwise turn "landscape" while a field is being typed in.
 * It also leaves a desktop browser window alone, however narrow and tall it
 * is made. Where the browser does not give it (iOS before 16.4), the
 * window's orientation stands in.
 *
 * It follows the screen live: unfolding, folding or turning the device moves
 * the panel. The result is also written on the root as the `side-by-side`
 * class, for the rule of TextReadingPage.vue that sets the text to the left
 * of the panel (`--study-width`, main.css): CSS alone cannot read the
 * screen's orientation.
 */
export const SIDE_BY_SIDE_QUERY = "(min-width: 640px)";
const PORTRAIT_QUERY = "(orientation: portrait)";

const canMatch = typeof window !== "undefined" && typeof window.matchMedia === "function";
const widthQuery = canMatch ? window.matchMedia(SIDE_BY_SIDE_QUERY) : null;
const portraitQuery = canMatch ? window.matchMedia(PORTRAIT_QUERY) : null;

/** How the screen is turned, where the browser gives it. */
export function screenOrientation(): ScreenOrientation | undefined {
  return typeof screen !== "undefined" ? screen.orientation : undefined;
}

function heldInPortrait(): boolean {
  const type = screenOrientation()?.type;
  if (type) return type.startsWith("portrait");
  return portraitQuery?.matches ?? false;
}

function compute(): boolean {
  return (widthQuery?.matches ?? false) && !heldInPortrait();
}

const wide = ref(compute());

function update(): void {
  wide.value = compute();
  if (typeof document !== "undefined") {
    document.documentElement.classList.toggle("side-by-side", wide.value);
  }
}

update();
widthQuery?.addEventListener?.("change", update);
portraitQuery?.addEventListener?.("change", update);
screenOrientation()?.addEventListener?.("change", update);

/** True when the text and its commentaries fit side by side. */
export const sideBySide = readonly(wide);
