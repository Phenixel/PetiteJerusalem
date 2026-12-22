import { computed, reactive, ref, watch, type ComputedRef, type Ref } from "vue";
import { useMiniPlayerVisible } from "./audioPlayerState";
import { isNativeApp } from "./useNativeApp";
import { tableBarVisible } from "./useReadingTable";
import { useSideRail } from "./useSideRail";

/**
 * La place que prend la barre de la table d'étude (ReadingTableBar) : la
 * barre elle-même (3 rem), l'écart qui la sépare de ce qui est dessous, et
 * la tête des livres qui dépasse au-dessus (jusqu'à 1,4 rem pour le livre
 * sorti du rang) : un bouton flottant posé juste au-dessus ne la touche pas.
 */
export const TABLE_BAR_REM = 5;

/** La hauteur de chaque volet ouvert au bas de l'écran, en px. */
const openSheets = reactive(new Map<symbol, number>());

/**
 * Un volet annonce sa hauteur (0 ou `null` : il n'occupe plus le bas de
 * l'écran). Rend de quoi la mettre à jour sans se tromper de volet.
 */
export function bottomSheetSlot(): (height: number | null) => void {
  const id = Symbol("sheet");
  return (height) => {
    if (height && height > 0) openSheets.set(id, height);
    else openSheets.delete(id);
  };
}

/** La hauteur du plus haut des volets ouverts, 0 s'il n'y en a pas. */
export function openSheetHeight(): number {
  let highest = 0;
  for (const h of openSheets.values()) highest = Math.max(highest, h);
  return highest;
}

/**
 * The pinned bar of a page that covers the whole screen (the introduction),
 * in px, the safe area of the bottom included; null when there is none. It
 * takes the place of everything listed below: the tab bar and the mini player
 * are under the page. A toast lay across its top edge.
 */
const coverBar = ref<number | null>(null);

/** Follows the bar of a covering page, which grows with the size of the text. */
export function useCoverBar(bar: Ref<HTMLElement | null>): void {
  watch(
    bar,
    (element, _, onCleanup) => {
      if (!element) return;
      const measure = () => (coverBar.value = element.offsetHeight);
      measure();
      const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(measure);
      observer?.observe(element);
      onCleanup(() => {
        observer?.disconnect();
        coverBar.value = null;
      });
    },
    { flush: "post", immediate: true },
  );
}

/**
 * Hauteur occupée en bas de l'écran par les barres fixes empilées :
 *   1. la bottom bar de l'app native (toujours présente dans l'app) ;
 *   2. le mini-lecteur audio, posé juste au-dessus, quand il est ouvert ;
 *   3. la barre de la table d'étude, au-dessus encore, quand un texte y est
 *      posé (`table: false` pour s'arrêter sous elle, ce que fait la barre
 *      elle-même pour se placer).
 *
 * Sert à ancrer les éléments flottants du bas (barre de sélection multiple,
 * toasts, bouton retour-en-haut) AU-DESSUS de ces barres, pour qu'ils ne
 * soient plus masqués par la bottom bar native, le bug remonté sur l'app.
 *
 * Un bottom sheet ouvert au bas de l'écran (commandes d'un passage, panneau
 * des commentaires, BottomSheet.vue) s'y empile aussi, à sa hauteur du
 * moment : la pastille du défilement automatique et les toasts passent
 * au-dessus de lui au lieu de disparaître dessous, et le suivent quand on le
 * tire.
 *
 * Retourne une expression CSS `calc(...)` à passer en `style="{ bottom }"`.
 * `extra` ajoute un écart supplémentaire (ex. marge visuelle des toasts).
 */
export function useBottomChromeHeight(
  extra = "0px",
  { table = true }: { table?: boolean } = {},
): ComputedRef<string> {
  const isMiniPlayerVisible = useMiniPlayerVisible();
  const { sideRail } = useSideRail();
  return computed(() => {
    // Close to the bar: higher, a toast reached the button of the page above it.
    if (coverBar.value !== null) return `calc(0.5rem + ${coverBar.value}px)`;
    const layers: string[] = [extra];
    // What is kept at the bottom: in the app, the tab bar and the gesture
    // area under it; with the tabs in the side rail (a foldable iPhone) or on
    // the web, only the safe area of the bottom.
    const onTabBar = isNativeApp && !sideRail.value;
    if (onTabBar) layers.push("var(--tab-bar-height)", "var(--safe-bottom)");
    // An open sheet: we go above it. Where no tab bar lies under it (the
    // web, the side rail), it goes down to the edge of the screen and holds
    // the safe area itself; it also covers the mini player.
    const sheet = openSheetHeight();
    if (sheet > 0) {
      layers.push(`${Math.round(sheet)}px`);
      return `calc(${layers.join(" + ")})`;
    }
    if (!onTabBar) {
      layers.push(isNativeApp ? "var(--safe-bottom)" : "env(safe-area-inset-bottom, 0px)");
    }
    // Mini-lecteur audio empilé par-dessus (même hauteur web/natif).
    if (isMiniPlayerVisible.value) layers.push("4.5rem");
    if (table && tableBarVisible.value) layers.push(`${TABLE_BAR_REM}rem`);
    return `calc(${layers.join(" + ")})`;
  });
}
