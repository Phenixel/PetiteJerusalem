<script setup lang="ts">
import { inject, nextTick, onBeforeUnmount, ref, toRef, watch } from "vue";
import { routeLocationKey } from "vue-router";
import { useOverlay } from "../composables/useOverlayStack";
import { lockPageScroll } from "../composables/usePageScrollLock";

/**
 * L'enveloppe commune des fenêtres modales.
 *
 * Chaque modale refaisait à sa façon ce qui doit être pareil partout : la
 * téléportation dans <body>, le fondu, le voile qui ferme au toucher, la
 * touche Échap, la fermeture quand la page change (une navigation laisserait
 * sinon la fenêtre par-dessus la page suivante), le défilement du document
 * bloqué derrière, et le retour Android qui doit fermer la fenêtre avant de
 * naviguer (useOverlayStack). Le clavier arrive dans la fenêtre à l'ouverture
 * (l'élément marqué `data-autofocus`, sinon le premier focalisable) et y
 * reste : Tab tourne dans la fenêtre.
 *
 * Le contenu reste au composant appelant, qui ne fournit que `open` et
 * répond à `close` en ramenant `open` à faux. Les classes du voile et du
 * cadre se remplacent pour les fenêtres qui ont leur propre habillage (le
 * miroir des téfilines) ; le slot `outside` pose du contenu sous le cadre,
 * dans le voile.
 */
const props = withDefaults(
  defineProps<{
    open: boolean;
    role?: "dialog" | "alertdialog";
    label?: string;
    labelledby?: string;
    describedby?: string;
    overlayClass?: string;
    panelClass?: string;
    /** The name of the Transition: the bottom sheet slides instead of fading. */
    transition?: string;
  }>(),
  {
    role: "dialog",
    label: undefined,
    labelledby: undefined,
    describedby: undefined,
    overlayClass: "modal-overlay",
    panelClass: "modal-panel animate-[scaleIn_0.3s_ease]",
    transition: "modal",
  },
);
const emit = defineEmits<{ close: [] }>();
const close = () => emit("close");

const panel = ref<HTMLElement | null>(null);

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

function focusables(): HTMLElement[] {
  return panel.value ? [...panel.value.querySelectorAll<HTMLElement>(FOCUSABLE)] : [];
}

/** Ce qui avait le clavier avant l'ouverture, pour le lui rendre après. */
let previouslyFocused: HTMLElement | null = null;

async function focusInitial(): Promise<void> {
  await nextTick();
  const root = panel.value;
  if (!root) return;
  const preferred = root.querySelector<HTMLElement>("[data-autofocus]");
  // A bottom sheet is still below the screen when it takes the keyboard:
  // brought into view, it would scroll the veil instead of rising.
  (preferred ?? focusables()[0] ?? root).focus({
    preventScroll: props.transition === "sheet-modal",
  });
}

function onKeydown(event: KeyboardEvent): void {
  if (event.key === "Escape") {
    event.preventDefault();
    close();
    return;
  }
  if (event.key !== "Tab") return;
  const items = focusables();
  if (items.length === 0) {
    event.preventDefault();
    panel.value?.focus();
    return;
  }
  const first = items[0];
  const last = items[items.length - 1];
  const active = document.activeElement;
  const inside = panel.value?.contains(active) ?? false;
  if (event.shiftKey && (active === first || !inside)) {
    event.preventDefault();
    last.focus();
  } else if (!event.shiftKey && (active === last || !inside)) {
    event.preventDefault();
    first.focus();
  }
}

/**
 * The page stays still behind the window (usePageScrollLock): the lock is
 * shared with the sheets, the tips and the video, so two windows open one
 * over the other, closed in any order, give the scrolling back only once the
 * last one is gone.
 */
let releaseScroll: (() => void) | null = null;
watch(
  () => props.open,
  (open) => {
    if (open && !releaseScroll) {
      previouslyFocused = document.activeElement as HTMLElement | null;
      releaseScroll = lockPageScroll();
      void focusInitial();
    } else if (!open && releaseScroll) {
      releaseScroll();
      releaseScroll = null;
      previouslyFocused?.focus?.();
      previouslyFocused = null;
    }
  },
  { immediate: true },
);
onBeforeUnmount(() => {
  releaseScroll?.();
  releaseScroll = null;
});

// Une navigation pendant que la fenêtre est ouverte (retour matériel, lien,
// notification) la referme. Hors routeur (tests unitaires), rien à suivre.
const route = inject(routeLocationKey, null);
if (route) {
  watch(
    () => route.fullPath,
    () => {
      if (props.open) close();
    },
  );
}

useOverlay(toRef(props, "open"), close);
</script>

<template>
  <Teleport to="body">
    <!-- `appear` : une fenêtre montée déjà ouverte (chargée à la demande) fond
         comme les autres au lieu de surgir. -->
    <Transition :name="transition" appear>
      <div v-if="open" :class="overlayClass" @click="close" @keydown="onKeydown">
        <div
          ref="panel"
          :class="[panelClass, 'outline-none']"
          :role="role"
          aria-modal="true"
          :aria-label="label"
          :aria-labelledby="labelledby"
          :aria-describedby="describedby"
          tabindex="-1"
          @click.stop
        >
          <slot />
        </div>
        <slot name="outside" />
      </div>
    </Transition>
  </Teleport>
</template>

<style scoped>
/* fadeIn est défini globalement dans main.css */
.modal-enter-active {
  animation: fadeIn 0.2s ease;
}
.modal-leave-active {
  animation: fadeIn 0.2s ease reverse;
}
</style>
