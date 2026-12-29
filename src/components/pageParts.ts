import { defineAsyncComponent, type Component } from "vue";

/**
 * The parts of a page that are chunks of their own, because they pull the
 * times engine (@hebcal/core), Firestore or a corpus of texts.
 *
 * A part that arrives after its page is drawn pushes down what is under it.
 * So the route of the page waits for the parts the reader is about to see
 * (loadParts), and the page is drawn once, whole; the page before it, or the
 * prerendered one, stays on screen meanwhile.
 */
type Loader = () => Promise<{ default: Component }>;

export interface PagePart {
  name: string;
  load: () => Promise<unknown>;
  /** Brings its code in ahead of time; a failure is forgotten, `load` asks again. */
  warm: () => Promise<unknown>;
}

export function pagePart<L extends Loader>(name: string, loader: L) {
  const component = defineAsyncComponent(
    loader as unknown as () => Promise<Awaited<ReturnType<L>>["default"]>,
  );
  // Vue's own loader, the one the component calls when it is drawn: once it
  // has answered, the component is drawn in the same frame as its parent.
  const load = (component as unknown as { __asyncLoader: () => Promise<unknown> }).__asyncLoader;
  return { name, component, load, warm: loader };
}

let warming = 0;
/** Whether parts are being brought in ahead of time (see warmParts). */
export const isWarming = (): boolean => warming > 0;

/**
 * Brings parts in for a page the reader may open next. It can fail without
 * them knowing: Vite announces every import that fails, and the app answers
 * by reloading the page (main.ts), which here would take away the one they
 * are reading for one they have not asked for.
 */
export async function warmParts(parts: readonly PagePart[]): Promise<void> {
  warming++;
  await Promise.allSettled(parts.map(({ warm }) => warm()));
  warming--;
}

/**
 * On a slow network the page does not wait for ever: past this, it is drawn
 * with what is there, and the rest comes in afterwards.
 */
const PARTS_WAIT_MS = 3_000;

/**
 * The parts, and what else the page needs, loaded before it is drawn. A part
 * that fails does not hold the page back; it is asked for again when it is
 * drawn, and its error is handled there.
 */
export async function loadParts(
  parts: readonly PagePart[],
  others: readonly Promise<unknown>[] = [],
  waitMs = PARTS_WAIT_MS,
): Promise<void> {
  const all = Promise.allSettled([...parts.map(({ load }) => load()), ...others]);
  let timer: ReturnType<typeof setTimeout> | undefined;
  await Promise.race([all, new Promise<void>((resolve) => (timer = setTimeout(resolve, waitMs)))]);
  clearTimeout(timer);
}
