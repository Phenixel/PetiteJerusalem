<script setup lang="ts">
/**
 * The daily book (`/bibliotheque/lecture-du-jour`): everything read again
 * every day, one after the other, on a single page. It is the « Lecture du
 * jour » volume of the shelf, and the card of the same name in the stack. It
 * holds the daily texts (a psalm, a page one loves) and the Tehilim of the
 * day of the month or of the week (services/parcours/dailyBook.ts):
 *
 *  - one list in sections: the texts one chose (« Mes textes »), then the
 *    psalms of each Tehilim cycle under its name and its day, each in the
 *    order of the catalog. Readers could not tell, in a single list, which
 *    psalms the day gave and which they had taken. A psalm both chosen and
 *    given by the day shows in both sections, and says so above its name.
 *    Each is marked on its own (some read it twice): once one is read, the
 *    other says « Déjà lu dans « Mes textes » », and waits for its reader;
 *  - what is said before and after (the Yehi ratson of the Tehilim), once for
 *    everything read from the same corpus (encadrementBounds);
 *  - each text is marked read, and folds away; its chapters too, one by one,
 *    and the last one ticked ticks the text (the chapters read stay on the
 *    device for the day). The last psalm of a Tehilim cycle marks its task;
 *  - the reading menu, the text size, the auto-scroll, the screen kept on,
 *    the texts to download, the reminders (in the app: the line of the day's
 *    reminders, which opens « Les heures de ma journée »);
 *  - the list is composed right here: « Modifier ma liste » shows what the
 *    book holds, each removed with a tap; the Tehilim of the day and the
 *    search add several in a row.
 *
 * What is marked here is what the home stack marks: a single day.
 */
import { computed, ref, watch } from "vue";
import { useI18n } from "vue-i18n";
import type { TextStudyJsonEntry } from "../../models/models";
import { useDailyBook, type DailyReadingState } from "../../composables/useDailyBook";
import { useParcours } from "../../composables/useParcours";
import { useParcoursViews } from "../../composables/useParcoursViews";
import { useReadingPinch } from "../../composables/useReadingPinch";
import { useAutoScroll } from "../../composables/useAutoScroll";
import { useKeepAwake } from "../../composables/useKeepAwake";
import { useEntriesTranslation } from "../../composables/useEntriesTranslation";
import { anchorToElement } from "../../composables/scrollAnchor";
import { devicePreference } from "../../services/devicePreference";
import { encadrementBounds } from "../../services/encadrementService";
import { appendHebrewNumeral } from "../../services/hebrewNumerals";
import { trackDayViewed } from "../../services/parcours/tracking";
import { createCycle, createText } from "../../services/parcours/create";
import {
  dailySections,
  type DailyObjective,
  type DailySectionId,
} from "../../services/parcours/dailyBook";
import { corpusOf } from "../../content/etudeTexts";
import type { DayKey, TehilimCycleId } from "../../services/parcours/model";
import { analyticsService } from "../../services/analyticsService";
import { useToast } from "../../composables/useToast";
import { haptic } from "../../services/haptics";
import { SearchService } from "../../services/searchService";
import { pageTitle, seoService } from "../../services/seoService";
import { SITE_URL } from "../../config/site";
import AppIcon from "../../components/icons/AppIcon.vue";
import FoldChevron from "../../components/icons/FoldChevron.vue";
import ReadSlider from "../../components/ReadSlider.vue";
import RollingNumber from "../../components/RollingNumber.vue";
import SwapIcon from "../../components/icons/SwapIcon.vue";
import CollapseTransition from "../../components/CollapseTransition.vue";
import ProgressBar from "../../components/ProgressBar.vue";
import ReadingEncadrement from "../../components/ReadingEncadrement.vue";
import ReadingMenu from "../../components/ReadingMenu.vue";
import ReadingProgressBar from "../../components/ReadingProgressBar.vue";
import ReadingSizeControl from "../../components/ReadingSizeControl.vue";
import ReminderSlotsSheet from "../../components/parcours/ReminderSlotsSheet.vue";
import RemindersLine from "../../components/parcours/RemindersLine.vue";
import { isNativeApp } from "../../composables/useNativeApp";
import OfflineTextsNotice from "../../components/parcours/OfflineTextsNotice.vue";
import StepText from "../../components/parcours/create/StepText.vue";
import DailyReadingItem from "../Library/DailyReadingItem.vue";

const { t } = useI18n();
const toast = useToast();
const store = useParcours();
const views = useParcoursViews();
const book = useDailyBook();
// In the app, pinching the page enlarges the text read, not the page.
useReadingPinch();

const today = computed(() => store.today.value);

/** A reading of the day, on the page. */
interface Reading extends DailyReadingState {
  /** Above the name, small: the book (« Tehilim », « Pirké Avot »). */
  kicker: string;
  title: string;
}

/** The day's readings, in the order of the catalog. */
const daily = computed<Reading[]>(() =>
  book.readings.value.map((reading) => ({
    ...reading,
    kicker: SearchService.formatBookName(reading.entry.livre),
    title: appendHebrewNumeral(reading.entry.name),
  })),
);
/** The day's readings in their sections: one's texts, then each Tehilim cycle. */
const bookSections = computed(() => dailySections(daily.value));
/** A heading above each section, once there are two to tell apart. */
const showSectionHeads = computed(() => bookSections.value.length > 1);
/** « Mes psaumes » when one chose only psalms, otherwise « Mes textes ». */
const textsArePsalms = computed(() =>
  daily.value
    .filter((reading) => reading.textTask !== null)
    .every((reading) => corpusOf(reading.entry) === "tehilim"),
);

function sectionTitle(id: DailySectionId): string {
  if (id !== "texts") return t(`parcours.cycles.${id}.title`);
  return textsArePsalms.value
    ? t("parcours.daily.sectionPsalms")
    : t("parcours.daily.sectionTexts");
}

/** The name of a section, and what it reads today. */
function sectionHead(id: DailySectionId, readings: Reading[]): { title: string; sub: string } {
  if (id === "texts") {
    return {
      title: sectionTitle(id),
      sub: textsArePsalms.value
        ? t("parcours.units.psalm", { n: readings.length }, readings.length)
        : t("parcours.daily.texts", { n: readings.length }, readings.length),
    };
  }
  return {
    title: sectionTitle(id),
    sub: `${views.tehilimCycleDay(id, today.value)} · ${views.cycleReading(id, today.value)}`,
  };
}

/** Above a psalm both chosen and given by the day: the two sections that show it. */
function shownTwice(reading: Reading): string | null {
  if (!reading.twin) return null;
  const cycle = reading.section === "texts" ? reading.twin : reading.section;
  return t("parcours.daily.shownTwice", {
    first: sectionTitle("texts"),
    second: sectionTitle(cycle),
  });
}

/** Under its name, while it is still to mark here: the section where it was already read today. */
function alreadyRead(reading: Reading): string | null {
  if (!reading.twin || !reading.doneElsewhere || reading.done) return null;
  return t("parcours.daily.alreadyRead", { section: sectionTitle(reading.twin) });
}

/** The texts' translation: its setting in the reading menu. */
const translation = useEntriesTranslation(() => daily.value.map((reading) => reading.entry));

// The Yehi ratson and the like: once for everything read from the same
// corpus, the sections keeping every psalm of the page in a row (dailySections).
const textBounds = computed(() => {
  const shown = bookSections.value.flatMap((section) => section.readings);
  return encadrementBounds(
    shown.map((reading) => reading.entry),
    (_entry, i) => shown[i].key,
  );
});

const doneCount = computed(() => book.doneCount.value);
const allDone = computed(() => daily.value.length > 0 && doneCount.value === daily.value.length);
const percent = computed(() =>
  daily.value.length === 0 ? 0 : Math.round((doneCount.value / daily.value.length) * 100),
);

// --- The list: what the book holds, to remove or to add, on the page itself. ---

/** What the book holds: the daily texts in the order of the catalog, then the Tehilim cycles. */
const listed = computed(() => book.objectives.value);
const takenTexts = computed(() =>
  listed.value.flatMap((objective) => (objective.kind === "text" ? [objective.textId] : [])),
);
const takenCycles = computed(() =>
  listed.value.flatMap((objective) => (objective.kind === "cycle" ? [objective.cycle] : [])),
);
/** « Mes Tehilim journaliers » when it holds only psalms, otherwise « Lecture du jour ». */
const name = computed(() => views.dailyName(listed.value));

/** The list opened: at once when there is nothing to read yet. */
const editing = ref(false);
/** The reminders of the day, opened from the line at the bottom (in the app). */
const remindersOpen = ref(false);
watch(
  () => listed.value.length === 0,
  (empty) => {
    if (empty) editing.value = true;
  },
  { immediate: true },
);

/**
 * Removed at a touch, without asking: the message that says so carries
 * « Annuler » for a few seconds, which puts the text back as it was.
 */
function removeObjective(objective: DailyObjective): void {
  const stored = store.data.value.objectives[objective.id];
  store.removeObjective(objective.id);
  analyticsService.capture("parcours_objective_removed", {
    kind: objective.kind,
    source: "daily_page",
  });
  if (!stored) return;
  toast.undoable(t("common.removedNamed", { name: views.objectiveTitle(objective) }), () => {
    store.saveObjective(stored);
    analyticsService.capture("removal_undone", { what: "daily_objective" });
  });
}

/** The search starts again empty once its texts are added. */
const searchKey = ref(0);
/** What was ticked in the search and the Tehilim of the day, taken at once. */
function add(entries: TextStudyJsonEntry[], cycles: TehilimCycleId[]): void {
  const now = Date.now();
  cycles.forEach((cycle, i) => {
    if (takenCycles.value.includes(cycle)) return;
    store.saveObjective(createCycle(cycle, today.value, now + i));
    analyticsService.capture("parcours_objective_created", {
      kind: "cycle",
      cycle,
      source: "daily_page",
    });
  });
  entries.forEach((entry, i) => {
    const objective = createText(Number(entry.id), today.value, now + cycles.length + i);
    store.saveObjective(objective);
    analyticsService.capture("parcours_objective_created", {
      kind: "text",
      text_id: objective.textId,
      texts_count: entries.length,
      source: "daily_page",
    });
  });
  haptic("done");
  searchKey.value++;
}

const hasReading = computed(() => daily.value.length > 0);
// A double tap on the text: the page scrolls by itself; the screen stays on.
useAutoScroll(() => hasReading.value);
useKeepAwake(() => hasReading.value);

/** What the device needs to read all of it offline. */
const offlineEntries = computed(() => daily.value.map((reading) => reading.entry));

// --- Folding a text: a title touched, or a reading marked. ---
const collapsed = ref<Set<string>>(new Set());
const articles = new Map<string, HTMLElement>();
function setArticle(key: string, el: unknown): void {
  if (el instanceof HTMLElement) articles.set(key, el);
  else articles.delete(key);
}
function setCollapsed(key: string, value: boolean): void {
  const next = new Set(collapsed.value);
  if (value) next.add(key);
  else next.delete(key);
  collapsed.value = next;
}
const toggleCollapse = (key: string) => setCollapsed(key, !collapsed.value.has(key));

/** Marks a reading read or not: read, it folds away; unmarked, it opens again. */
function toggleDone(reading: Reading): void {
  const done = !reading.done;
  book.setRead(reading, done, "daily_page");
  setCollapsed(reading.key, done);
  if (done) anchorToElement(articles.get(reading.key) ?? null);
}

// --- Les chapitres d'un texte, cochés un à un, le temps de la journée, sur l'appareil. ---
interface SectionsRead {
  day: DayKey;
  read: Record<string, number[]>;
}
const sectionsStore = devicePreference<SectionsRead>(
  "pj_daily_sections",
  (raw) => {
    try {
      const value = raw ? (JSON.parse(raw) as SectionsRead) : null;
      return value && typeof value.day === "string" && value.read ? value : null;
    } catch {
      return null;
    }
  },
  JSON.stringify,
);
const sections = ref<SectionsRead>(sectionsStore.read() ?? { day: "", read: {} });
const sectionsToday = computed(() =>
  sections.value.day === today.value ? sections.value.read : {},
);
const sectionIndexes = new Map<string, number[]>();

function toggleSection(reading: Reading, index: number): void {
  const current = new Set(sectionsToday.value[reading.key] ?? []);
  if (current.has(index)) current.delete(index);
  else current.add(index);
  sections.value = {
    day: today.value,
    read: { ...sectionsToday.value, [reading.key]: [...current] },
  };
  sectionsStore.write(sections.value);
  // The last chapter ticked ticks the text, like « Marquer comme lu ».
  const all = sectionIndexes.get(reading.key) ?? [];
  if (!reading.done && all.length > 0 && all.every((i) => current.has(i))) toggleDone(reading);
}

const sectionsRead = (reading: Reading): number => sectionsToday.value[reading.key]?.length ?? 0;

// L'arrivée sur la lecture du jour, comme le portefeuille déplié de l'accueil.
trackDayViewed(store.data.value, store.context.value, today.value, "page");

seoService.setMeta({
  title: pageTitle(t("parcours.daily.title")),
  description: t("parcours.daily.seoDescription"),
  canonical: SITE_URL + "/bibliotheque/lecture-du-jour",
});
</script>

<template>
  <main class="mx-auto w-full max-w-3xl px-6 pb-16 pt-[18px] md:py-12">
    <RouterLink to="/" class="back-link mb-5">
      <AppIcon name="arrow-left" :size="14" class="rtl:rotate-180" />
      {{ t("common.home") }}
    </RouterLink>

    <h1 class="font-display text-3xl font-bold md:text-4xl">{{ name.title }}</h1>
    <!-- Composer sa liste, et la taille du texte comme dans le lecteur. -->
    <div class="mt-3 flex min-h-11 flex-wrap items-center justify-between gap-3">
      <button
        v-if="listed.length"
        type="button"
        class="add-link"
        :aria-expanded="editing"
        @click="editing = !editing"
      >
        <SwapIcon :name="editing ? 'check' : 'pencil'" :size="14" />
        {{ editing ? t("parcours.daily.editDone") : t("parcours.daily.edit") }}
      </button>
      <ReadingSizeControl v-if="hasReading" class="ms-auto" />
    </div>

    <!-- Ma liste : les textes du jour, chacun retirable d'un toucher, et la
         recherche pour en ajouter plusieurs d'affilée. -->
    <section v-if="editing" class="mt-4">
      <ul v-if="listed.length" class="card divide-y divide-line overflow-hidden">
        <li
          v-for="objective in listed"
          :key="objective.id"
          class="flex min-h-14 items-center gap-3 px-4"
        >
          <RouterLink
            :to="`/parcours/objectif/${objective.id}`"
            class="min-w-0 flex-1 py-2.5 text-[15px] font-bold"
          >
            {{ views.objectiveTitle(objective) }}
          </RouterLink>
          <button
            type="button"
            class="remove-btn"
            :aria-label="t('parcours.daily.remove', { name: views.objectiveTitle(objective) })"
            @click="removeObjective(objective)"
          >
            <AppIcon name="x" :size="16" />
          </button>
        </li>
      </ul>
      <p class="mt-5 text-[15px] font-bold">{{ t("parcours.daily.addTitle") }}</p>
      <StepText
        :key="searchKey"
        class="mt-2"
        :taken="takenTexts"
        :taken-cycles="takenCycles"
        @pick="add"
      />
    </section>

    <!-- Nothing today: what to compose one's reading with. -->
    <div v-if="!hasReading" class="flex flex-col items-center py-16 text-center">
      <AppIcon name="book" :size="32" class="mb-4 text-primary/50" />
      <p class="text-xl font-semibold">{{ t("parcours.daily.emptyTitle") }}</p>
      <p class="mt-2 max-w-sm text-text-secondary">{{ t("parcours.daily.emptyText") }}</p>
    </div>

    <template v-else>
      <OfflineTextsNotice class="mt-6" :entries="offlineEntries" />

      <!-- La journée : où l'on en est. -->
      <div v-if="daily.length" class="card mt-6 p-5">
        <div v-if="allDone" class="flex items-start gap-3">
          <p class="font-semibold">{{ t("parcours.daily.allDone") }}</p>
        </div>
        <template v-else>
          <div class="mb-2 flex items-center justify-between">
            <span class="text-sm font-medium">
              {{ t("parcours.daily.progress", { done: doneCount, total: daily.length }) }}
            </span>
            <span class="text-sm font-semibold text-primary"
              ><RollingNumber :value="percent" /> %</span
            >
          </div>
          <ProgressBar :value="percent" :label="name.title" />
        </template>
      </div>

      <!-- The sections: the texts one chose, then each Tehilim cycle under
           its name and its day. -->
      <div class="mt-10 space-y-16">
        <section
          v-for="section in bookSections"
          :key="section.id"
          class="space-y-12"
          :aria-labelledby="showSectionHeads ? `daily-section-${section.id}` : undefined"
        >
          <header v-if="showSectionHeads">
            <h2 :id="`daily-section-${section.id}`" class="font-display text-2xl font-bold">
              {{ sectionHead(section.id, section.readings).title }}
            </h2>
            <p class="mt-1 text-sm text-text-secondary">
              {{ sectionHead(section.id, section.readings).sub }}
            </p>
          </header>
          <template v-for="reading in section.readings" :key="reading.key">
            <!-- What is said before: once, at the first text of the corpus. -->
            <ReadingEncadrement
              v-if="textBounds.get(reading.key)?.before"
              :blocks="textBounds.get(reading.key)!.before!"
              :title="t('encadrement.before')"
            />

            <article
              :ref="(el) => setArticle(reading.key, el)"
              :class="{ 'opacity-60': reading.done }"
            >
              <header class="mb-4">
                <button
                  type="button"
                  class="group flex w-full items-start gap-3 text-start"
                  :aria-expanded="!collapsed.has(reading.key)"
                  @click="toggleCollapse(reading.key)"
                >
                  <FoldChevron
                    :open="!collapsed.has(reading.key)"
                    :size="13"
                    class="mt-1.5 text-text-secondary/60"
                  />
                  <span class="min-w-0">
                    <!-- A psalm one chose that the day gives too: it shows in both sections. -->
                    <span v-if="shownTwice(reading)" class="mb-1 block text-xs text-text-secondary">
                      {{ shownTwice(reading) }}
                    </span>
                    <span class="block text-xs font-semibold text-primary">
                      {{ reading.kicker }}
                    </span>
                    <span
                      class="flex items-center gap-2 text-lg font-bold group-hover:text-primary"
                    >
                      {{ reading.title }}
                      <AppIcon
                        v-if="reading.done"
                        name="circle-check"
                        :size="15"
                        class="text-primary"
                      />
                      <!-- Lecture par chapitres entamée : où l'on en est. -->
                      <span
                        v-else-if="
                          (reading.entry.totalSections ?? 1) > 1 && sectionsRead(reading) > 0
                        "
                        class="sections-chip"
                      >
                        {{ sectionsRead(reading) }}/{{ reading.entry.totalSections }}
                      </span>
                    </span>
                    <!-- Read in the other section: said here, and left to the reader to mark. -->
                    <span
                      v-if="alreadyRead(reading)"
                      class="mt-1 flex items-center gap-1.5 text-sm font-semibold text-primary"
                    >
                      <AppIcon name="check" :size="13" class="flex-none" />
                      {{ alreadyRead(reading) }}
                    </span>
                  </span>
                </button>
              </header>

              <CollapseTransition>
                <div v-show="!collapsed.has(reading.key)">
                  <DailyReadingItem
                    :entry="reading.entry"
                    :read-sections="sectionsToday[reading.key] ?? []"
                    @toggle-section="(i) => toggleSection(reading, i)"
                    @sections-loaded="(indexes) => sectionIndexes.set(reading.key, indexes)"
                  />
                  <ReadSlider
                    class="mt-6"
                    :done="reading.done"
                    :name="
                      reading.done ? t('parcours.daily.readToday') : t('parcours.daily.markRead')
                    "
                    :label="t('parcours.daily.markRead')"
                    @toggle="toggleDone(reading)"
                  />
                </div>
              </CollapseTransition>
            </article>

            <!-- What is said after: once, at the last text of the corpus. -->
            <ReadingEncadrement
              v-if="textBounds.get(reading.key)?.after"
              :blocks="textBounds.get(reading.key)!.after!"
              :title="t('encadrement.after')"
            />
          </template>
        </section>
      </div>

      <template v-if="isNativeApp">
        <div class="mt-12 text-center">
          <RemindersLine @open="remindersOpen = true" />
        </div>
        <ReminderSlotsSheet
          :open="remindersOpen"
          source="daily_page"
          @close="remindersOpen = false"
        />
      </template>
    </template>

    <!-- Comme les autres textes : le menu de lecture et la progression au bas de l'écran. -->
    <template v-if="hasReading">
      <ReadingMenu
        :share-title="name.title"
        :translation-langs="translation.langs.value"
        :translation-lang="translation.lang.value"
      />
      <ReadingProgressBar />
    </template>
  </main>
</template>

<style scoped>
.add-link {
  display: inline-flex;
  min-height: 40px;
  align-items: center;
  gap: 6px;
  color: var(--color-primary);
  font-size: 15px;
  font-weight: 700;
}
.remove-btn {
  display: grid;
  flex: none;
  width: 36px;
  height: 36px;
  place-items: center;
  border-radius: var(--radius-pill);
  color: var(--color-text-secondary);
}
.remove-btn:hover {
  background: color-mix(in srgb, var(--color-text-primary) 8%, transparent);
  color: var(--color-text-primary);
}
.sections-chip {
  padding: 2px 8px;
  border-radius: var(--radius-pill);
  background: color-mix(in srgb, var(--color-primary) 12%, transparent);
  color: var(--color-primary);
  font-size: 12px;
  font-weight: 600;
}
</style>
