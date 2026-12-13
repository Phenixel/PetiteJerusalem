<script setup lang="ts">
/**
 * Mon parcours (P2-Parcours) : où j'en suis. La lampe et la série, le mur
 * des cinq dernières semaines (on y touche un jour pour le compléter, on
 * écarte deux doigts dessus pour le mur entier), les volumes de l'étagère,
 * les habitudes et leur semaine. Quand un texte d'aujourd'hui manque sur
 * l'appareil, de quoi le télécharger.
 *
 * In the app, the reminders: an alarm clock at the top right, and under the
 * light the line of those still to come today. Both open "The hours of my
 * day" (ReminderSlotsSheet); the framed card that sat at the bottom is gone
 * (docs/design.md, "Reminders of the day").
 *
 * On y arrive par la lampe de l'accueil, ou par le profil. Dans l'app, tout
 * marche sans compte, sur ce téléphone ; un compte le fait suivre d'un
 * appareil à l'autre, et le site l'exige.
 *
 * On y revient aussi d'un objectif qu'on vient de créer : la page glisse
 * jusqu'à lui, et il arrive sous les yeux (le volume tombe sur sa planche,
 * l'habitude se glisse dans sa liste), une fois (useParcoursArrival).
 */
import { HDate } from "@hebcal/core";
import { computed, onBeforeUnmount, onMounted, ref } from "vue";
import { useI18n } from "vue-i18n";
import { useRouter } from "vue-router";
import DaySheet from "../../components/parcours/DaySheet.vue";
import HabitWeek from "../../components/parcours/HabitWeek.vue";
import OfflineTextsNotice from "../../components/parcours/OfflineTextsNotice.vue";
import ParcoursBack from "../../components/parcours/ParcoursBack.vue";
import ReminderSlotsSheet from "../../components/parcours/ReminderSlotsSheet.vue";
import RemindersLine from "../../components/parcours/RemindersLine.vue";
import LightCelebration from "../../components/parcours/LightCelebration.vue";
import LightsSheet from "../../components/parcours/LightsSheet.vue";
import StoneWall from "../../components/parcours/StoneWall.vue";
import StreakLight from "../../components/parcours/StreakLight.vue";
import AppIcon from "../../components/icons/AppIcon.vue";
import RollingNumber from "../../components/RollingNumber.vue";
import VolumeShelf from "../../components/parcours/VolumeShelf.vue";
import { prefersReducedMotion } from "../../composables/useMotion";
import { isNativeApp } from "../../composables/useNativeApp";
import { takeArrival } from "../../composables/useParcoursArrival";
import { useParcoursLamp } from "../../composables/useParcoursLamp";
import { useParcours } from "../../composables/useParcours";
import { useParcoursMeta } from "../../composables/useParcoursMeta";
import { useParcoursReminders } from "../../composables/useParcoursReminders";
import { useParcoursViews } from "../../composables/useParcoursViews";
import { usePinchOpen } from "../../composables/usePinchOpen";
import { useWallLabels } from "../../composables/useWallLabels";
import { useZmanimLocation } from "../../composables/useZmanimLocation";
import { analyticsService } from "../../services/analyticsService";
import { haptic } from "../../services/haptics";
import { localDayFrom } from "../../services/dateService";
import { addDays } from "../../services/parcours/days";
import { taskEntries } from "../../services/parcours/entries";
import type { DayKey } from "../../services/parcours/model";
import { liveObjectives, wallWeeks } from "../../services/parcours/schedule";
import { hebrewMonthName, isIsraelPlace } from "../../services/zmanimService";
import FeatureTour from "../../components/FeatureTour.vue";
import { useParcoursTours } from "../../composables/useParcoursTours";

useParcoursMeta("parcours.title", "/parcours");

const { t, locale } = useI18n();
const router = useRouter();
const store = useParcours();
const tours = useParcoursTours();
const views = useParcoursViews();
const labels = useWallLabels();
const { place } = useZmanimLocation();

/** Ce qu'il faut sur l'appareil pour lire les textes d'aujourd'hui sans connexion. */
const entries = computed(() => {
  const il = isIsraelPlace(place.value);
  const today = store.today.value;
  return store.todayTasks.value.flatMap((task) => {
    const objective = store.data.value.objectives[task.objectiveId];
    return objective ? taskEntries(task, objective, today, il) : [];
  });
});

/** Cinq semaines : de quoi voir un mois, et le geste de la semaine qui finit. */
const WEEKS = 5;

const weeks = computed(() =>
  wallWeeks(
    store.data.value,
    addDays(store.today.value, -7 * (WEEKS - 1)),
    store.today.value,
    store.today.value,
    store.context.value,
  ),
);
const initials = computed(() => labels.weekdayInitials());

const habits = computed(() => liveObjectives(store.data.value).filter((o) => o.kind === "habit"));
const empty = computed(() => liveObjectives(store.data.value).length === 0);
const lamp = useParcoursLamp();

/** Mes lumières : la lumière touchée les ouvre, gagnées et encore dans l'ombre. */
const lightsOpen = ref(false);
const lightName = computed(() => t(`parcours.lights.names.${lamp.light.value.id}`));
function openLights(): void {
  lightsOpen.value = true;
  analyticsService.capture("parcours_lights_opened", { source: "parcours" });
}

const picked = ref<DayKey | null>(null);

/**
 * The reminders ring on the phone (parcoursReminderService): the site has
 * nothing to schedule, it shows neither the clock nor the line.
 */
const remindersShown = isNativeApp;
const reminders = useParcoursReminders();
const remindersOpen = ref(false);
const remindersSource = ref("parcours_header");
function openReminders(source: string): void {
  remindersSource.value = source;
  remindersOpen.value = true;
}

/** « depuis Iyar 5785 » : le mois hébraïque du premier jour du parcours. */
const since = computed(() => {
  const first = store.begun.value;
  const date = first ? localDayFrom(first) : null;
  if (!date) return "";
  date.setHours(12);
  const hd = new HDate(date);
  const month = `${hebrewMonthName(hd.getMonth(), hd.getFullYear(), locale.value)} ${hd.getFullYear()}`;
  return t("parcours.wall.allSince", { month });
});

// Deux doigts écartés sur le mur : le mur entier.
const wall = ref<HTMLElement | null>(null);
usePinchOpen(wall, () => void router.push("/parcours/mur"));

/** L'objectif qu'on vient de créer, le temps de son arrivée. */
const arriving = ref<string | null>(takeArrival());
/** Ce que dit un lecteur d'écran : « Séder Toharot est sur votre étagère ». */
const arrivedNote = ref("");
const timers: ReturnType<typeof setTimeout>[] = [];

/** Le temps que la page glisse jusqu'à lui, puis qu'il touche la planche. */
const SCROLL_AFTER_MS = 120;
const LANDS_AFTER_MS = 940;
const ARRIVAL_MS = 2600;

function welcome(id: string): void {
  const objective = store.data.value.objectives[id];
  if (!objective) {
    arriving.value = null;
    return;
  }
  const still = prefersReducedMotion();
  arrivedNote.value = t(
    objective.kind === "habit" ? "parcours.arrived.habit" : "parcours.arrived.volume",
    { title: views.objectiveTitle(objective) },
  );
  // Après la position que le routeur rend au retour : la page glisse jusqu'à lui.
  timers.push(
    setTimeout(() => {
      const target = document.querySelector<HTMLElement>("[data-arriving]");
      if (!target) return;
      const behavior = still ? "auto" : "smooth";
      // Un volume : l'étagère défile aussi de côté jusqu'à lui.
      if (objective.kind !== "habit") {
        target.scrollIntoView({ behavior, block: "center", inline: "center" });
        return;
      }
      // Une habitude : la page seule. La ligne, encore décalée par son entrée,
      // déborde de sa carte ; la centrer de côté faisait glisser la liste.
      const box = target.getBoundingClientRect();
      window.scrollTo({
        top: window.scrollY + box.top + box.height / 2 - window.innerHeight / 2,
        behavior,
      });
    }, SCROLL_AFTER_MS),
  );
  // Le volume touche la planche : un battement.
  if (!still && objective.kind !== "habit") {
    timers.push(setTimeout(() => haptic("tick"), LANDS_AFTER_MS));
  }
  timers.push(setTimeout(() => (arriving.value = null), ARRIVAL_MS));
}

onBeforeUnmount(() => timers.forEach(clearTimeout));

onMounted(() => {
  if (arriving.value) welcome(arriving.value);
  analyticsService.capture("parcours_viewed", {
    objectives_count: liveObjectives(store.data.value).length,
    streak: store.streak.value.current,
    signed_in: store.signedIn.value,
  });
});
</script>

<template>
  <main class="mx-auto w-full max-w-5xl px-4 pb-10 pt-[18px] md:px-6 md:py-12">
    <div class="flex items-center justify-between">
      <ParcoursBack to="/" :label="t('parcours.day.back')" />
      <!-- The alarm clock, not the clock of the tab bar (the times of the day). -->
      <button
        v-if="remindersShown"
        type="button"
        class="icon-btn relative -me-2 text-text-primary"
        :aria-label="t('parcours.reminders.title')"
        @click="openReminders('parcours_header')"
      >
        <AppIcon name="alarm-clock" :size="21" />
        <span
          v-if="reminders.activeSlots.value.length > 0"
          class="absolute end-1.5 top-1.5 h-[7px] w-[7px] rounded-full bg-primary ring-2 ring-page"
          aria-hidden="true"
        />
      </button>
    </div>
    <h1 class="mt-1 text-center text-[30px] font-bold md:text-4xl">
      {{ t("parcours.title") }}
    </h1>

    <div class="md:grid md:grid-cols-2 md:gap-12">
      <div>
        <!-- La lumière de la série, en grand : la lampe d'abord, puis la bougie,
             la lanterne... La flamme baisse un jour manqué, elle ne s'éteint pas.
             La toucher ouvre Mes lumières. -->
        <section class="mt-[18px] flex flex-col items-center text-center">
          <button
            type="button"
            class="press-feedback rounded-card"
            data-tour="parcours-light"
            :aria-label="t('parcours.lights.openLabel', { name: lightName })"
            @click="openLights"
          >
            <StreakLight :light="lamp.light.value.id" :level="lamp.level.value" :width="168" />
          </button>
          <p class="mt-1.5 flex items-baseline gap-2">
            <span class="font-display text-[44px] font-bold leading-none text-primary">
              <RollingNumber :value="store.streak.value.current" />
            </span>
            <span class="text-base font-bold">
              {{ t("parcours.streak.days", store.streak.value.current) }}
            </span>
          </p>
          <p class="mt-1.5 text-sm text-text-secondary">
            {{ t("parcours.streak.best", { n: store.streak.value.best }) }}
          </p>
          <p class="mt-1 text-sm text-text-secondary">
            <span class="font-bold text-text-primary">{{ lightName }}</span>
            <template v-if="lamp.next.value">
              ·
              {{
                t(
                  "parcours.lights.next",
                  { n: lamp.next.value.from - lamp.days.value },
                  lamp.next.value.from - lamp.days.value,
                )
              }}
            </template>
          </p>
          <RemindersLine
            v-if="remindersShown"
            class="mt-2"
            @open="openReminders('parcours_line')"
          />
        </section>

        <OfflineTextsNotice class="mt-6" :entries="entries" />

        <!-- Le mur : une pierre par jour, une colonne par semaine, nommée par sa
             paracha. C'est le bout droit du grand mur : le passé est à gauche. -->
        <section :aria-label="t('parcours.wall.title')">
          <h2 class="parcours-h2">
            <RouterLink to="/parcours/mur" class="hover:text-primary">
              {{ t("parcours.wall.title") }}
            </RouterLink>
          </h2>
          <div ref="wall" class="wall-pinch flex gap-2" data-tour="parcours-wall">
            <div
              class="flex w-4 flex-none flex-col text-xs font-bold text-text-secondary"
              aria-hidden="true"
            >
              <span
                v-for="(initial, i) in initials"
                :key="i"
                class="flex items-center"
                :class="i === 6 ? 'h-[37px]' : 'h-[30px]'"
              >
                {{ initial }}
              </span>
            </div>
            <StoneWall
              class="flex-1"
              :weeks="weeks"
              :selected="picked"
              variant="compact"
              @pick="(day) => (picked = day)"
            >
              <template #footer="{ week }">
                <span class="mt-1.5 truncate text-center text-[11px] font-bold text-text-secondary">
                  {{ labels.weekLabel(week.week) }}
                </span>
              </template>
            </StoneWall>
          </div>
          <p class="mt-3 text-[13px] leading-relaxed text-text-secondary">
            {{ t("parcours.wall.legend") }}
          </p>
          <RouterLink
            to="/parcours/mur"
            class="card card-hover press-feedback mt-3 flex items-center justify-between gap-3 px-4 py-3"
          >
            <span>
              <span class="block text-[15px] font-bold">{{ t("parcours.wall.all") }}</span>
              <span class="block text-[13px] text-text-secondary">
                {{ t("parcours.wall.allHint") }}
              </span>
            </span>
            <span v-if="since" class="text-sm font-bold text-primary">{{ since }}</span>
          </RouterLink>
        </section>
      </div>

      <div>
        <!-- Rien encore : le parcours commence par un objectif. -->
        <section v-if="empty" class="mt-10 text-center md:mt-0">
          <p class="text-lg font-bold">{{ t("parcours.empty.title") }}</p>
          <p class="mt-1 text-text-secondary">{{ t("parcours.empty.text") }}</p>
          <RouterLink to="/parcours/nouveau" class="btn btn-primary mt-4">
            {{ t("parcours.empty.cta") }}
          </RouterLink>
        </section>

        <template v-else>
          <section>
            <h2 class="parcours-h2">{{ t("parcours.shelf.title") }}</h2>
            <VolumeShelf :arriving="arriving" />
          </section>

          <!-- Mes habitudes : un nom, et sa semaine en petites cases. -->
          <section v-if="habits.length">
            <h2 class="parcours-h2">{{ t("parcours.habits.title") }}</h2>
            <div class="card divide-y divide-line overflow-hidden">
              <RouterLink
                v-for="habit in habits"
                :key="habit.id"
                :to="`/parcours/objectif/${habit.id}`"
                class="habit-row flex min-h-14 items-center gap-3 px-3.5 py-2.5 hover:bg-surface-soft"
                :class="{ 'is-arriving': habit.id === arriving }"
                :data-arriving="habit.id === arriving ? '' : undefined"
              >
                <span class="min-w-0 flex-1">
                  <span class="block text-[15px] font-bold">{{ views.objectiveTitle(habit) }}</span>
                  <span class="block text-[13px] text-text-secondary">
                    {{ views.whenLabel(habit) }}
                  </span>
                </span>
                <HabitWeek :objective="habit" />
              </RouterLink>
            </div>
          </section>
        </template>

        <div class="card mt-3.5 divide-y divide-line overflow-hidden">
          <RouterLink
            to="/parcours/nouveau"
            data-tour="parcours-new"
            class="flex min-h-14 items-center px-3.5 text-[15px] font-bold text-primary hover:bg-surface-soft"
          >
            {{ t("parcours.links.new") }}
          </RouterLink>
        </div>

        <!-- Sans compte, dans l'app : tout marche, mais sur ce téléphone seulement. -->
        <p
          v-if="isNativeApp && !store.signedIn.value"
          class="mt-6 text-center text-[13px] text-text-secondary"
        >
          {{ t("parcours.guest.text") }}
          <RouterLink to="/login?redirect=/parcours" class="font-bold text-primary">
            {{ t("parcours.guest.cta") }}
          </RouterLink>
        </p>
      </div>
    </div>

    <DaySheet :day="picked" source="parcours_wall" @close="picked = null" />
    <LightsSheet :open="lightsOpen" @close="lightsOpen = false" />
    <ReminderSlotsSheet
      v-if="remindersShown"
      :open="remindersOpen"
      :source="remindersSource"
      @close="remindersOpen = false"
    />
    <LightCelebration v-if="!empty" />
    <p class="sr-only" aria-live="polite">{{ arrivedNote }}</p>
    <!-- Le tutoriel : la lumière, le mur, l'étagère, un objectif de plus (aussi sur le site). -->
    <FeatureTour v-if="!empty" tip="parcours-page" :steps="tours.page.value" web />
  </main>
</template>

<style scoped>
.parcours-h2 {
  margin: 38px 0 12px;
  font-family: var(--font-display);
  font-size: 20px;
  font-weight: 700;
}
/* Deux doigts écartés ouvrent le mur entier : la page ne zoome pas dessus. */
.wall-pinch {
  touch-action: pan-x pan-y;
}
/*
 * L'habitude qu'on vient de créer : sa ligne se glisse dans la liste, dans
 * la teinte du thème qui s'efface, et les cases de sa semaine se posent une
 * à une. Le délai laisse la page glisser jusqu'à elle.
 */
.habit-row.is-arriving {
  --arrive-delay: 0.45s;
  --arrive-from: 36px;
  animation: habit-arrives 1.9s ease-out var(--arrive-delay) backwards;
}
[dir="rtl"] .habit-row.is-arriving {
  --arrive-from: -36px;
}
.habit-row.is-arriving :deep(.habit-week i) {
  animation: cell-sets 0.32s ease-out calc(var(--arrive-delay) + 0.4s + var(--i) * 70ms) backwards;
}
@keyframes habit-arrives {
  0% {
    opacity: 0;
    transform: translateX(var(--arrive-from));
    background-color: color-mix(in srgb, var(--color-brand) 18%, transparent);
  }
  22% {
    opacity: 1;
    transform: none;
  }
  60% {
    background-color: color-mix(in srgb, var(--color-brand) 18%, transparent);
  }
  100% {
    background-color: transparent;
  }
}
@keyframes cell-sets {
  0% {
    opacity: 0;
    transform: scale(0.2);
  }
  70% {
    transform: scale(1.25);
  }
}
@media (prefers-reduced-motion: reduce) {
  .habit-row.is-arriving,
  .habit-row.is-arriving :deep(.habit-week i) {
    animation: none;
  }
}
</style>
