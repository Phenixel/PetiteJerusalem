<script setup lang="ts">
/**
 * An intention page (/tehilim/:slug) as a reading: what is read for the
 * intention, step by step, the texts one under the other.
 *
 * The page used to list psalm numbers, each leading to its page: one came to
 * read the Tehilim for a sick person and left with seven round trips to
 * make. Now one reads them here, in order, as on the Tehilim of the day; for
 * a deceased person the page goes further, through the whole order (psalm
 * 119 by the letters of the name, the Mishna, the Kaddish, the hachkava).
 *
 * The website opens with the lead that search engines read and ends with how
 * to share the reading, the questions and the other intentions. The app
 * opens with one sentence saying what the page holds, and ends with the
 * reading: no links to other pages under it.
 */
import { computed } from "vue";
import { useI18n } from "vue-i18n";
import {
  intentionAppIntro,
  intentionSteps,
  intentionWebFooterHtml,
  type IntentionStep,
  type TehilimIntention,
} from "../../content/seoPages";
import { psalmEntries } from "../../services/dailyCycles";
import { appendHebrewNumeral } from "../../services/hebrewNumerals";
import { isNativeApp } from "../../composables/useNativeApp";
import { useReadingPinch } from "../../composables/useReadingPinch";
import { useAutoScroll } from "../../composables/useAutoScroll";
import { useKeepAwake } from "../../composables/useKeepAwake";
import { useEntriesTranslation } from "../../composables/useEntriesTranslation";
import BookEncadrement from "../../components/BookEncadrement.vue";
import ReadingMenu from "../../components/ReadingMenu.vue";
import ReadingProgressBar from "../../components/ReadingProgressBar.vue";
import ReadingSizeControl from "../../components/ReadingSizeControl.vue";
import DailyReadingItem from "../Library/DailyReadingItem.vue";
import IntentionPassage from "./IntentionPassage.vue";

const props = defineProps<{ intention: TehilimIntention }>();
const emit = defineEmits<{ "content-click": [event: MouseEvent] }>();

const { t } = useI18n();

// Native app: pinching the page enlarges the text read, not the page.
useReadingPinch();
// A double tap on the text scrolls the page by itself (AutoScrollPill).
useAutoScroll();
// The screen stays on while the page is read.
useKeepAwake();

const steps = computed(() =>
  intentionSteps(props.intention).map((step, index) => ({
    step,
    id: `etape-${index + 1}`,
    entries: step.kind === "psalms" ? psalmEntries(step.psalms) : [],
  })),
);

/** The psalms' translation: its setting in the reading menu. */
const translation = useEntriesTranslation(() => steps.value.flatMap((s) => s.entries));

/**
 * What is said before reading Tehilim, and after: once, around the psalms
 * of the reading (psalm 119 included), not around those read apart (the
 * shiva).
 */
const isTehilimStep = (step: IntentionStep) =>
  (step.kind === "psalms" && !step.apart) || step.kind === "psalm119";
const firstTehilim = computed(() => steps.value.findIndex((s) => isTehilimStep(s.step)));
const lastTehilim = computed(() => {
  const indexes = steps.value.flatMap((s, index) => (isTehilimStep(s.step) ? [index] : []));
  return indexes.length ? indexes[indexes.length - 1] : -1;
});

/** A long reading gets its contents at the top, to go to a step. */
const showContents = computed(() => steps.value.length > 2);
const intro = computed(() =>
  isNativeApp ? intentionAppIntro(props.intention) : props.intention.lead,
);
const footerHtml = computed(() => (isNativeApp ? "" : intentionWebFooterHtml(props.intention)));

function goTo(id: string) {
  document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "start" });
}
</script>

<template>
  <main class="mx-auto px-6 py-12" @click="emit('content-click', $event)">
    <div class="max-w-3xl mx-auto">
      <h1 class="text-3xl md:text-4xl font-bold text-text-primary tracking-tight pb-1">
        {{ intention.h1 }}
      </h1>
      <p class="mt-3 text-text-secondary leading-relaxed" v-html="intro"></p>

      <p v-if="!isNativeApp" class="mt-5">
        <a class="seo-cta-button" href="/share-reading/new-session">
          {{ t("tehilimIntentions.shareCta") }}
        </a>
      </p>

      <nav v-if="showContents" class="mt-8" :aria-label="t('tehilimIntentions.contents')">
        <p class="mb-2 text-sm font-semibold text-text-secondary">
          {{ t("tehilimIntentions.contents") }}
        </p>
        <ol class="flex flex-wrap gap-2">
          <li v-for="(item, index) in steps" :key="item.id">
            <button type="button" class="intention-chip" @click="goTo(item.id)">
              <span class="text-text-secondary">{{ index + 1 }}.</span> {{ item.step.title }}
            </button>
          </li>
        </ol>
      </nav>

      <div class="mt-8 flex justify-end">
        <!-- Text size (the same setting as the library reader). -->
        <ReadingSizeControl />
      </div>

      <div class="mt-6 space-y-12">
        <section v-for="(item, index) in steps" :id="item.id" :key="item.id" class="scroll-mt-24">
          <BookEncadrement
            v-if="index === firstTehilim"
            corpus="tehilim"
            part="before"
            class="mb-8"
          />

          <h2 class="text-2xl font-bold text-text-primary">
            <span v-if="showContents" class="text-text-secondary">{{ index + 1 }}.</span>
            {{ item.step.title }}
          </h2>
          <p
            v-if="item.step.note"
            class="mt-2 text-sm text-text-secondary leading-relaxed"
            v-html="item.step.note"
          ></p>

          <div class="mt-6">
            <div v-if="item.step.kind === 'psalms'" class="space-y-10">
              <section v-for="entry in item.entries" :key="entry.id">
                <h3 class="mb-4 text-lg font-bold text-text-primary">
                  {{ appendHebrewNumeral(entry.name) }}
                </h3>
                <DailyReadingItem :entry="entry" source="tehilim_intention" />
              </section>
            </div>
            <IntentionPassage v-else :step="item.step" :intention="intention.slug" />
          </div>

          <BookEncadrement
            v-if="index === lastTehilim"
            corpus="tehilim"
            part="after"
            class="mt-10"
          />
        </section>
      </div>

      <!-- The website: how to share the reading, the questions, the other
           intentions. The app ends with the reading. -->
      <div v-if="footerHtml" class="seo-article intention-footer" v-html="footerHtml"></div>
    </div>

    <!-- As on the other readings: the reading menu and the progress at the
         bottom of the screen. -->
    <ReadingMenu
      :translation-langs="translation.langs.value"
      :translation-lang="translation.lang.value"
    />
    <ReadingProgressBar />
  </main>
</template>

<style scoped>
/* The contents: one chip per step, the whole step title on it. */
.intention-chip {
  display: inline-flex;
  align-items: baseline;
  gap: 0.25rem;
  min-height: 2.25rem;
  padding: 0.4rem 0.85rem;
  border-radius: var(--radius-btn);
  background: var(--color-surface);
  box-shadow: var(--shadow-card);
  font-size: 0.875rem;
  font-weight: 600;
  color: var(--color-text-primary);
}
.intention-chip:hover {
  color: var(--color-primary);
}

/* The share button of the website, as the prerendered page draws it (.seo-cta). */
.seo-cta-button {
  display: inline-block;
  padding: 0.75rem 1.5rem;
  border-radius: var(--radius-btn);
  background: var(--color-brand);
  color: var(--color-on-brand);
  font-weight: 700;
}

/* The prerendered article's styles, without its own page margins: it sits
   at the end of this page. */
.intention-footer {
  max-width: none;
  padding: 1.5rem 0 0;
}
</style>
