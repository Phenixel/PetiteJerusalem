/** What the header covers at the top of the page, with a little air. */
const HEADER_OFFSET = 90;

/**
 * Quand un bloc au-dessus du point de lecture se replie, la page « remonte »
 * et le lecteur perd sa place. Cet utilitaire ramène doucement un repère
 * (titre du texte ou du chapitre) près du haut de l'écran, pour que la suite
 * de la lecture se retrouve juste en dessous.
 */
export function anchorToElement(el: HTMLElement | null, offset = HEADER_OFFSET): void {
  if (!el) return;
  const top = el.getBoundingClientRect().top;
  // Déjà confortablement visible : ne pas bouger.
  if (top >= 0 && top <= window.innerHeight * 0.5) return;
  window.scrollTo({ top: window.scrollY + top - offset, behavior: "smooth" });
}

/**
 * Brings a verse to the screen and highlights it long enough for the eye to
 * find it (back to a bookmark, reading resumed). `highlight` receives `key`
 * during the highlight, then null, unless another highlight took over in the
 * meantime.
 *
 * Returns what cancels the end of the highlight: a component unmounted before
 * it has no reason to leave a timer writing in a ref nobody reads any more.
 */
export function scrollToVerse<K>(
  find: () => Element | null | undefined,
  key: K,
  highlight: { value: K | null },
  duration = 2600,
): () => void {
  const el = find();
  if (!(el instanceof HTMLElement)) return () => {};
  // A passage taller than the screen (a topic of the Pélé Yoets, a long séif)
  // would open on its middle: it is its first line that is looked for.
  const { top, height } = el.getBoundingClientRect();
  if (height > window.innerHeight - 2 * HEADER_OFFSET)
    window.scrollTo({ top: window.scrollY + top - HEADER_OFFSET, behavior: "smooth" });
  else el.scrollIntoView({ behavior: "smooth", block: "center" });
  highlight.value = key;
  const timer = setTimeout(() => {
    if (highlight.value === key) highlight.value = null;
  }, duration);
  return () => clearTimeout(timer);
}
