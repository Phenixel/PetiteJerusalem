<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from "vue";
import { useI18n } from "vue-i18n";
import { useRouter } from "vue-router";
import { useOnboarding } from "../../composables/useOnboarding";
import { useConsent, type ConsentChoice } from "../../composables/useConsent";
import { prefersReducedMotion } from "../../composables/useMotion";
import { useCoverBar } from "../../composables/useBottomChrome";
import { useFocusTrap } from "../../composables/useFocusTrap";
import { pushOverlay } from "../../composables/useOverlayStack";
import { lockPageScroll } from "../../composables/usePageScrollLock";
import { authService } from "../../services/authService";
import { analyticsService } from "../../services/analyticsService";
import AppIcon from "../icons/AppIcon.vue";
import OnboardingConsentStep from "./OnboardingConsentStep.vue";
import OnboardingSettingsStep from "./OnboardingSettingsStep.vue";
import OnboardingOfflineStep from "./OnboardingOfflineStep.vue";
import OnboardingEssentialsStep from "./OnboardingEssentialsStep.vue";
import OnboardingGesturesStep from "./OnboardingGesturesStep.vue";

/**
 * L'introduction de première ouverture : quelques réglages, l'essentiel en
 * trois lignes, puis, pour qui le veut, les gestes de la lecture.
 *
 * Elle comptait six pages avec le consentement, des captures animées dès la
 * troisième, et près de la moitié des gens la passaient, presque tous dès la
 * première page après le consentement. Elle en compte maintenant cinq avec le
 * consentement (quatre sans) :
 * - consent : la mesure d'audience, qui demande un choix explicite ;
 * - settings : langue, clair ou sombre, thème ;
 * - offline : les textes à emporter, le seul réglage qui fasse quelque chose ;
 * - essentials : ce que contient l'app, et la lecture du jour à composer ;
 * - gestures : les gestes de la lecture, en captures.
 *
 * Every page can be skipped with a discreet « Passer » at the top right, and
 * « Continuer » stays pinned at the bottom of the screen. On a page taller
 * than the screen, it first scrolls down to show the rest, then moves on once
 * the end is in view: two iPhone sessions (4.1.0, 4.1.1) tapped all over the
 * settings page without ever finding a « Continuer » left below the fold
 * (see docs/design.md).
 *
 * Rien n'y est définitif : tout se retrouve ensuite dans les écrans concernés.
 *
 * App native seulement (voir useOnboarding), et le composant n'est monté que
 * lorsqu'elle doit s'afficher (App.vue) : son chunk ne pèse rien pour qui l'a
 * déjà vue, ni pour les visiteurs du site.
 */

const { t } = useI18n();
const router = useRouter();
const { completeOnboarding } = useOnboarding();
const { choice, setChoice } = useConsent();

/**
 * La page du consentement n'a lieu d'être que si le choix n'a pas déjà été
 * fait : les utilisateurs d'avant l'introduction ont répondu à la bannière,
 * leur décision tient, on ne la remet pas en jeu. Figée à l'ouverture, pour
 * que répondre ne fasse pas disparaître la page en cours de lecture.
 */
const steps = ["consent", "settings", "offline", "essentials", "gestures"].filter(
  (step) => step !== "consent" || choice.value === null,
);

const index = ref(0);
const current = computed(() => steps[index.value]);
const isLast = computed(() => index.value === steps.length - 1);

/** Compte connecté : ses réglages partent chez Firestore, sinon ils restent sur l'appareil. */
const userId = ref<string | null>(null);
const stopAuth = authService.onAuthChanged((user) => {
  userId.value = user?.id ?? null;
});

function goTo(next: number): void {
  index.value = Math.min(Math.max(next, 0), steps.length - 1);
}

// Retour Android : la page précédente de l'introduction s'il y en a une,
// sinon rien du tout. Sans cette inscription, le geste minimisait l'app à
// sa toute première ouverture, en plein milieu des explications.
const removeOverlay = pushOverlay(() => {
  if (index.value > 0) goTo(index.value - 1);
});

/**
 * Fin de l'introduction, par la dernière page ou par un raccourci.
 *
 * « Me fixer un objectif » (via `daily`, le nom d'avant, quand il menait à
 * la lecture du jour) est sur la page de l'essentiel, après tout ce qu'il
 * faut lire : il termine l'introduction avant de conduire au premier
 * objectif de Mon parcours, sans les gestes, qu'on peut passer. Plus tôt, il
 * la coupait en deux (l'introduction, notée comme vue, ne revenait jamais).
 */
function finish(via: string): void {
  const toDaily = via === "daily";
  analyticsService.capture("onboarding_finished", {
    via,
    step: current.value,
    wants_daily_reading: toDaily,
  });
  completeOnboarding();
  if (toDaily) void router.push("/parcours/nouveau");
}

function onConsent(newChoice: ConsentChoice): void {
  setChoice(newChoice);
  goTo(index.value + 1);
}

let releaseScroll: (() => void) | null = null;
onMounted(() => {
  analyticsService.capture("onboarding_started", { steps: steps.length });
  // The page behind must not scroll under the introduction, which has its
  // own scrolling (the shared lock, see usePageScrollLock).
  releaseScroll = lockPageScroll();
});

onBeforeUnmount(() => {
  releaseScroll?.();
  releaseScroll = null;
  stopAuth();
  removeOverlay();
});

/** The scrolling surface of the introduction, back to the top on each page. */
const scroller = ref<HTMLElement | null>(null);
// Escape is worth « Passer », which every page offers. The keyboard lands on
// the introduction itself: its first control is « Passer ».
const { keepFocus } = useFocusTrap(ref(true), scroller, {
  onEscape: () => finish("escape"),
  initial: "root",
});
/** The pinned bar of « Continuer », measured so a scroll does not hide under it. */
const footer = ref<HTMLElement | null>(null);
// The messages (ToastContainer) stand above it, not on « Continuer ».
useCoverBar(footer);

/** Slack, in pixels, under which the page counts as scrolled to its end. */
const END_SLACK = 4;
/** What stays in view from one screenful to the next, so the reader keeps their place. */
const SCROLL_OVERLAP = 48;

/**
 * « Continuer »: while the end of the page is below the fold, it scrolls down
 * by about a screenful to show what is left; once the end is in view, it moves
 * on to the next page (or finishes on the last one).
 */
function onContinue(): void {
  const el = scroller.value;
  const remaining = el ? el.scrollHeight - el.clientHeight - el.scrollTop : 0;
  if (el && remaining > END_SLACK) {
    const pinned = footer.value?.offsetHeight ?? 0;
    const step = Math.max(el.clientHeight - pinned - SCROLL_OVERLAP, el.clientHeight / 2);
    el.scrollBy({
      top: Math.min(step, remaining),
      behavior: prefersReducedMotion() ? "auto" : "smooth",
    });
    return;
  }
  if (isLast.value) finish("finish");
  else goTo(index.value + 1);
}

// Which page was seen, and how far the introduction is followed: that tells
// whether the explanations are read or left before the end. Each page also
// opens at its top, or the next one would open halfway down.
watch(
  current,
  (step) => {
    if (scroller.value) scroller.value.scrollTop = 0;
    // The buttons of the consent page leave with it.
    void keepFocus();
    analyticsService.capture("onboarding_step_viewed", { step, index: index.value });
  },
  { immediate: true },
);
</script>

<template>
  <div
    ref="scroller"
    tabindex="-1"
    class="fixed inset-0 edge-pad z-[90] overflow-y-auto outline-none bg-bg-beige dark:bg-gray-900"
    role="dialog"
    aria-modal="true"
    :aria-label="t('onboarding.ariaLabel')"
  >
    <div
      class="mx-auto flex min-h-full w-full max-w-2xl flex-col px-6 pt-[calc(1.5rem+var(--safe-top))]"
      :class="{ 'pb-[calc(2rem+var(--safe-bottom))]': current === 'consent' }"
    >
      <!-- Progress, and the way out: a discreet « Passer » on every page. -->
      <header class="mb-6 flex items-center justify-between gap-4">
        <div class="flex items-center gap-2" :aria-label="t('onboarding.ariaProgress')">
          <span
            v-for="(step, i) in steps"
            :key="step"
            class="h-1.5 rounded-full transition-[width,background-color] duration-300"
            :class="
              i === index
                ? 'w-6 bg-primary'
                : i < index
                  ? 'w-3 bg-primary/50'
                  : 'w-3 bg-black/10 dark:bg-white/15'
            "
          ></span>
        </div>
        <button
          type="button"
          class="tap-area shrink-0 text-sm font-medium text-text-secondary transition-colors hover:text-primary"
          @click="finish('skip')"
        >
          {{ t("onboarding.skip") }}
        </button>
      </header>

      <main class="flex-1 animate-[fadeIn_0.35s_ease]" :key="current">
        <OnboardingConsentStep v-if="current === 'consent'" @choose="onConsent" />
        <OnboardingSettingsStep v-else-if="current === 'settings'" :user-id="userId" />
        <OnboardingOfflineStep v-else-if="current === 'offline'" />
        <OnboardingEssentialsStep v-else-if="current === 'essentials'" @compose="finish('daily')" />
        <OnboardingGesturesStep v-else />
      </main>

      <!-- Consent carries its own buttons (accept, decline): no « Continuer »
           may go over the choice, and the page keeps its own bottom padding.
           Elsewhere the bar is pinned to the bottom of the screen, so
           « Continuer » is always in view; it carries the safe-area padding. -->
      <footer
        v-if="current !== 'consent'"
        ref="footer"
        class="sticky bottom-0 z-10 -mx-6 mt-8 flex items-center justify-between gap-4 border-t border-black/5 bg-bg-beige px-6 pb-[calc(1.25rem+var(--safe-bottom))] pt-4 dark:border-white/10 dark:bg-gray-900"
      >
        <button v-if="index > 0" type="button" class="back-link tap-area" @click="goTo(index - 1)">
          <AppIcon name="arrow-left" :size="14" class="rtl:rotate-180" />
          {{ t("onboarding.back") }}
        </button>
        <span v-else></span>
        <button type="button" class="btn btn-primary" @click="onContinue">
          {{ isLast ? t("onboarding.finish") : t("onboarding.next") }}
        </button>
      </footer>
    </div>
  </div>
</template>
