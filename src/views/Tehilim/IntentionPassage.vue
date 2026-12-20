<script setup lang="ts">
/**
 * A step of an intention page that reads part of a text rather than whole
 * psalms (see IntentionStep in content/seoPages): a few mishnayot of a
 * chapter, the stanzas of psalm 119 for the letters of a name, or passages
 * of a tefila text (the Kaddish, the hachkava).
 *
 * The text is read from the library, as the reader serves it: the same file,
 * downloaded with its book in the app. Only the part the step names is shown.
 */
import { computed, onMounted, ref, shallowRef, watch } from "vue";
import { useI18n } from "vue-i18n";
import type { IntentionStep } from "../../content/seoPages";
import { entryByCorpusSlug, latinName } from "../../content/etudeTexts";
import {
  loadText,
  MissingTextFileError,
  type TextBlock,
  type TextContent,
} from "../../services/textService";
import { stanzasFor } from "../../services/psalm119Letters";
import { isEntryAvailableOffline } from "../../services/offlineLibraryService";
import { ensureManifestLoaded } from "../../services/offlineTextStore";
import { useOnline } from "../../composables/useOnline";
import { useReadingSize } from "../../composables/useReadingSize";
import { analyticsService } from "../../services/analyticsService";
import LiturgyText from "../TextReading/LiturgyText.vue";
import SegmentedControl from "../../components/SegmentedControl.vue";
import Psalm119NameField from "./Psalm119NameField.vue";

type PassageStep = Exclude<IntentionStep, { kind: "psalms" }>;

const props = defineProps<{
  step: PassageStep;
  /** The intention's slug, for the audience measure. */
  intention: string;
}>();

const { t } = useI18n();
const online = useOnline();
// The A− / A+ setting of the reader: these passages read at the size of the
// psalms around them.
const readingSize = useReadingSize();

const entry = computed(() => {
  if (props.step.kind === "psalm119") return entryByCorpusSlug("tehilim", "119");
  const [corpus, slug] = props.step.text.split("/");
  return entryByCorpusSlug(corpus, slug);
});

const loading = ref(true);
const failed = ref(false);
const notDownloaded = ref(false);
// shallowRef: a whole parsed text, always replaced as a whole.
const content = shallowRef<TextContent | null>(null);

async function load() {
  const target = entry.value;
  loading.value = true;
  failed.value = false;
  notDownloaded.value = false;
  try {
    if (!target) throw new MissingTextFileError();
    // Offline, a text that is not on the device will not come from the
    // network: say so rather than wait for the failure.
    await ensureManifestLoaded();
    if (!online.value && !isEntryAvailableOffline(target)) {
      notDownloaded.value = true;
      return;
    }
    content.value = await loadText(target);
  } catch {
    if (!online.value) notDownloaded.value = true;
    else failed.value = true;
  } finally {
    loading.value = false;
  }
}

onMounted(load);
// Back online: a text left on its "not downloaded" message loads at last.
watch(online, (isOnline) => {
  if (isOnline && (notDownloaded.value || failed.value)) void load();
});

// --- Mishnayot: the lines of a chapter, each with its place ---
const mishnayot = computed(() => {
  const step = props.step;
  if (step.kind !== "mishna" || !content.value || !entry.value) return [];
  const section = content.value.sections.find((s) => s.index === step.chapter);
  if (!section) return [];
  const name = latinName(entry.value);
  return section.he.slice(step.from - 1, step.to).map((text, i) => ({
    place: `${name} ${step.chapter}, ${step.from + i}`,
    text,
  }));
});

// --- Psalm 119: the stanzas of the name, then of the suffix ---
const name = ref("");
const stanzas = computed(() => {
  const step = props.step;
  if (step.kind !== "psalm119" || !content.value) return [];
  const blocks = content.value.sections[0]?.blocks ?? [];
  return stanzasFor(name.value, step.suffix)
    .map((stanza, rank) => ({ ...stanza, rank, block: blocks[stanza.index] }))
    .filter((stanza): stanza is typeof stanza & { block: TextBlock } => Boolean(stanza.block));
});

// Typing a name is the step being used: measured once per page, without the
// name, which never leaves the device.
let nameMeasured = false;
watch(name, (value) => {
  if (nameMeasured || value.trim() === "") return;
  nameMeasured = true;
  analyticsService.capture("psalm_119_name_entered", { intention: props.intention });
});

// --- Tefila: the blocks the step names, or those of the reader's choice ---
const choice = ref("0");
const choiceOptions = computed(() =>
  props.step.kind === "tefila" && props.step.choices
    ? props.step.choices.map((option, index) => ({ id: String(index), label: option.label }))
    : [],
);
const tefilaBlocks = computed(() => {
  const step = props.step;
  if (step.kind !== "tefila" || !content.value) return [];
  const labels = step.choices
    ? (step.choices[Number(choice.value)]?.blocks ?? [])
    : (step.blocks ?? []);
  const blocks = content.value.sections.flatMap((section) => section.blocks ?? []);
  return labels
    .map((label) => blocks.find((block) => block.label === label))
    .filter((block): block is TextBlock => Boolean(block));
});

// No occasion here: these passages are said as they are.
const noOccasions = new Set<string>();
</script>

<template>
  <div class="reading-scaled" :style="{ '--reading-scale': readingSize.scale.value }">
    <!-- The name first: the stanzas follow it as it is typed. -->
    <Psalm119NameField
      v-if="step.kind === 'psalm119'"
      v-model="name"
      :suffix="step.suffix"
      class="mb-6"
    />

    <SegmentedControl
      v-if="choiceOptions.length"
      v-model="choice"
      :options="choiceOptions"
      :label="step.title"
      class="mb-5"
    />

    <div v-if="loading" class="skeleton space-y-3 py-2">
      <div class="h-5 bg-black/10 rounded w-full dark:bg-white/10"></div>
      <div class="h-5 bg-black/10 rounded w-5/6 dark:bg-white/10"></div>
    </div>

    <p v-else-if="notDownloaded" class="py-2 text-sm text-text-secondary">
      {{ t("dailyReading.offline.notDownloaded") }}
    </p>

    <p v-else-if="failed || !content" class="py-2 text-sm text-text-secondary">
      {{ t("dailyReading.loadError") }}
      <button type="button" class="ms-2 text-primary hover:underline" @click="load">
        {{ t("textReading.retry") }}
      </button>
    </p>

    <template v-else-if="step.kind === 'mishna'">
      <div v-for="mishna in mishnayot" :key="mishna.place" class="mb-5">
        <p class="mb-2 text-xs font-semibold text-primary/70 dark:text-primary text-center">
          {{ mishna.place }}
        </p>
        <p dir="rtl" lang="he" class="font-hebrew text-text-primary passage-he">
          {{ mishna.text }}
        </p>
      </div>
    </template>

    <template v-else-if="step.kind === 'psalm119'">
      <div v-for="stanza in stanzas" :key="`${stanza.part}-${stanza.rank}`" class="mb-5">
        <p class="mb-2 text-xs font-semibold text-primary/70 dark:text-primary text-center">
          {{ stanza.block.label }}
        </p>
        <p dir="rtl" lang="he" class="font-hebrew text-text-primary passage-he">
          <template v-for="(line, index) in stanza.block.lines" :key="index">
            {{ line }}<br />
          </template>
        </p>
      </div>
    </template>

    <LiturgyText
      v-else
      :blocks="tefilaBlocks"
      :show-phonetic="false"
      :occasions="noOccasions"
      :recent-changes="noOccasions"
      :anchored="false"
    />
  </div>
</template>

<style scoped>
/* The size and line height of the psalms read on the same page
   (DailyReadingItem's .daily-he), so a step does not change the reading. */
.passage-he {
  font-size: calc(1.25rem * var(--reading-scale, 1));
  line-height: 1.7;
  text-align: justify;
}
</style>
