<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from "vue";
import { useI18n } from "vue-i18n";
import type { DafBlock } from "../services/textService";
import TranslationText from "./TranslationText.vue";
import MarkedText from "./MarkedText.vue";
import BookmarkRibbon from "./BookmarkRibbon.vue";
import { talmudOpenings, type Leads } from "../services/pageForm";
import { layTextGradually, layTextNow } from "../composables/gradualLayout";
import { useScrollFrame } from "../composables/useScrollFrame";

/**
 * Une guemara : le texte d'un chapitre d'un seul tenant, un repère à chaque
 * changement de daf. Le même rendu dans le lecteur de la bibliothèque et dans
 * la lecture du jour ; seule la taille change (`variant`), la lecture du jour
 * posant plusieurs textes sur une page.
 *
 * `anchored` pose l'ancre du menu de lecture sur chaque daf (l'offset de sa
 * première ligne dans la section) ; `phoneticByDaf` remplace l'hébreu par sa
 * translittération quand le lecteur l'a demandée. Un bloc sans daf (traité
 * rangé par chapitre) n'a pas de repère.
 *
 * `translationByDaf` (les lignes traduites de chaque daf, alignées sur ses
 * lignes hébraïques) fait passer le daf d'un bloc à une suite de passages :
 * chaque phrase de la guemara suivie de sa traduction, pour qu'on sache ce
 * qui traduit quoi. Une traduction posée sous un daf entier ne se suivrait
 * pas.
 *
 * `selectable` découpe le texte en passages (ceux de Sefaria, de l'ordre
 * d'une phrase), sans rien changer à sa lecture d'un seul tenant : chacun se
 * touche comme un verset (bulle de commandes, marque-page, reprise de
 * lecture, commentaires) et porte sa ligne (`data-line`, l'index dans la
 * section). `leads` souligne, dans le passage étudié, les mots que citent ses
 * commentaires.
 *
 * Comme sur la page imprimée, le début de chaque Michna et de chaque Guemara
 * est en gras (« מתני׳ », « גמ׳ » et le mot qui suit, le premier mot du
 * traité, la formule qui clôt un chapitre, voir talmudOpenings).
 */
const props = withDefaults(
  defineProps<{
    blocks: DafBlock[];
    variant?: "reader" | "daily";
    anchored?: boolean;
    phoneticByDaf?: Map<string, string> | null;
    translationByDaf?: Map<string, string[]> | null;
    /** Une ligne hébraïque en lettres latines, quand la phonétique est demandée. */
    transliterate?: ((line: string) => string) | null;
    selectable?: boolean;
    selectedLine?: number | null;
    highlightedLine?: number | null;
    /** Les passages marqués d'un marque-page (BookmarkRibbon). */
    bookmarkedLines?: number[];
    /** Le passage étudié et les dibbourim de ses commentaires. */
    leads?: { line: number; leads: Leads } | null;
  }>(),
  {
    variant: "reader",
    anchored: false,
    phoneticByDaf: null,
    translationByDaf: null,
    transliterate: null,
    selectable: false,
    selectedLine: null,
    highlightedLine: null,
    bookmarkedLines: () => [],
    leads: null,
  },
);

const emit = defineEmits<{
  (e: "pick", event: MouseEvent, line: number, text: string): void;
}>();

function pick(event: MouseEvent, line: number, text: string): void {
  emit("pick", event, line, text);
}

/** Les mots en gras d'une ligne ; le tout premier passage du traité ouvre sa Michna. */
function lineOpenings(block: DafBlock, k: number, line: string): [number, number][] {
  const tractateStart = block.amud === 0 && (block.passages?.[k] ?? k) === 0;
  return talmudOpenings(line, tractateStart);
}

/**
 * The bold words of every line, worked out once per text. Called from the
 * template, talmudOpenings re-tokenized every passage on every render (a tap,
 * a selection, a bookmark) and handed each MarkedText a new array, which
 * re-rendered all of them: about 10 ms of script alone on a long chapter.
 */
const openingsByBlock = computed(
  () =>
    new Map(
      props.blocks.map((block) => [
        block,
        block.lines.map((line, k) => lineOpenings(block, k, line)),
      ]),
    ),
);

function openings(block: DafBlock, k: number, line: string): [number, number][] {
  return openingsByBlock.value.get(block)?.[k] ?? lineOpenings(block, k, line);
}

const { t } = useI18n();

/** L'index de la première ligne de chaque daf dans la section (ancres, passages). */
const offsets = computed(() => {
  const out: number[] = [];
  let offset = 0;
  for (const block of props.blocks) {
    out.push(offset);
    offset += block.lines.length;
  }
  return out;
});
function offsetOf(index: number): number {
  return offsets.value[index] ?? 0;
}

/**
 * A chapter with its translation is the longest page of the app: in the
 * reader, it is laid out from the top (gradualLayout). The daily reading
 * already leaves its far sections out (DailyReadingItem).
 */
const passages = ref<HTMLElement[]>([]);
const scrollFrame = useScrollFrame();
watch(
  () => (props.variant === "reader" ? props.translationByDaf : null),
  (translation) => {
    if (!translation || !passages.value.length) return;
    // `ref` in a v-for does not promise the order of the list.
    const units = [...passages.value].sort(
      (a, b) => Number(a.dataset.unit) - Number(b.dataset.unit),
    );
    // Of the screen, not of the window: asking for that one lays the text out.
    const width = Math.min(screen.width, 768) - 48;
    // About 9.5 px per Hebrew letter at 41 px a line, 7.7 px per Latin one at 28.
    const lines = (el: Element | undefined, letter: number) =>
      Math.ceil(((el?.textContent?.length ?? 0) * letter) / width);
    layTextGradually(
      units,
      (index) => {
        const [hebrew, translated] = units[index].children;
        return 8 + lines(hebrew, 9.5) * 41 + lines(translated, 7.7) * 28;
      },
      scrollFrame.value.scrollY <= scrollFrame.value.viewport,
    );
  },
  { flush: "post", immediate: true },
);
onBeforeUnmount(layTextNow);

/** Le passage porte un marque-page : le signet se pose avant lui. */
function bookmarked(line: number): boolean {
  return props.bookmarkedLines.includes(line);
}
</script>

<template>
  <!-- Le daf est unique dans une section, l'index protège un fichier abîmé
       qui répéterait un daf : sans lui, deux clés égales feraient sauter le
       rendu au mauvais bloc. -->
  <template v-for="(block, index) in blocks" :key="`${index}-${block.daf}`">
    <p
      v-if="block.daf"
      :data-block-anchor="anchored ? offsetOf(index) : undefined"
      :class="
        variant === 'daily'
          ? 'my-4 text-xs font-semibold text-primary/70 dark:text-primary text-center'
          : 'mt-6 mb-2 text-sm font-semibold text-primary'
      "
    >
      {{ t("textReading.labels.daf", { daf: block.daf }) }}
    </p>
    <!-- A page of the book without gemara (Nazir 33b): what it prints is said. -->
    <p
      v-if="block.comments"
      class="text-sm text-text-secondary"
      :class="variant === 'daily' ? 'text-center' : ''"
    >
      {{ t("textReading.pageForm.tosafotOnly", block.comments) }}
    </p>
    <!-- Avec la traduction : passage par passage, l'hébreu puis sa traduction. -->
    <div v-else-if="translationByDaf" class="space-y-5">
      <div
        v-for="(line, lineIndex) in block.lines"
        :key="lineIndex"
        ref="passages"
        :data-unit="offsetOf(index) + lineIndex"
      >
        <BookmarkRibbon v-if="bookmarked(offsetOf(index) + lineIndex)" />
        <p
          v-if="!transliterate"
          dir="rtl"
          class="font-hebrew text-text-primary daf-he"
          :class="variant === 'daily' ? 'daf-he-daily' : ''"
        >
          <span
            v-if="selectable"
            :data-line="offsetOf(index) + lineIndex"
            class="reading-pick daf-passage"
            :class="{
              'bg-primary/10': highlightedLine === offsetOf(index) + lineIndex,
              'reading-selected':
                selectedLine === offsetOf(index) + lineIndex &&
                highlightedLine !== offsetOf(index) + lineIndex,
            }"
            @click="pick($event, offsetOf(index) + lineIndex, line)"
            @contextmenu="pick($event, offsetOf(index) + lineIndex, line)"
            ><MarkedText
              :text="line"
              :strong="openings(block, lineIndex, line)"
              :leads="leads?.line === offsetOf(index) + lineIndex ? leads.leads : null"
          /></span>
          <MarkedText v-else :text="line" :strong="openings(block, lineIndex, line)" />
        </p>
        <p v-else dir="ltr" class="leading-relaxed italic text-text-secondary daf-tl">
          {{ transliterate(line) }}
        </p>
        <p
          v-if="translationByDaf.get(block.daf)?.[lineIndex]"
          dir="ltr"
          class="mt-2 text-text-secondary daf-tr"
        >
          <TranslationText :text="translationByDaf.get(block.daf)![lineIndex]" />
        </p>
      </div>
    </div>
    <p
      v-else-if="!phoneticByDaf && selectable"
      dir="rtl"
      class="font-hebrew text-text-primary daf-he"
      :class="variant === 'daily' ? 'daf-he-daily' : ''"
    >
      <template v-for="(line, k) in block.lines" :key="k"
        ><BookmarkRibbon v-if="bookmarked(offsetOf(index) + k)" /><span
          :data-line="offsetOf(index) + k"
          class="reading-pick daf-passage"
          :class="{
            'bg-primary/10': highlightedLine === offsetOf(index) + k,
            'reading-selected':
              selectedLine === offsetOf(index) + k && highlightedLine !== offsetOf(index) + k,
          }"
          @click="pick($event, offsetOf(index) + k, line)"
          @contextmenu="pick($event, offsetOf(index) + k, line)"
          ><MarkedText
            :text="line"
            :strong="openings(block, k, line)"
            :leads="leads?.line === offsetOf(index) + k ? leads.leads : null" /></span
        >{{ " " }}</template
      >
    </p>
    <p
      v-else-if="!phoneticByDaf"
      dir="rtl"
      class="font-hebrew text-text-primary daf-he"
      :class="variant === 'daily' ? 'daf-he-daily' : ''"
    >
      <template v-for="(line, k) in block.lines" :key="k"
        ><MarkedText :text="line" :strong="openings(block, k, line)" />{{ " " }}</template
      >
    </p>
    <p v-else dir="ltr" class="leading-relaxed italic text-text-secondary daf-tl">
      {{ phoneticByDaf.get(block.daf) }}
    </p>
  </template>
</template>

<style scoped>
/* Sizes follow the A− / A+ control (useReadingSize), inherited from the
   page through `--reading-scale`. The Hebrew line height is deliberately
   tighter than leading-loose: enough air for the vowels and the
   cantillation marks, without stretching the reading. Justified, like every
   reading: the text fills the width of the screen. */
.daf-he {
  font-size: calc(1.5rem * var(--reading-scale, 1));
  line-height: 1.7;
  text-align: justify;
}
.daf-he-daily {
  font-size: calc(1.25rem * var(--reading-scale, 1));
}
/* Un passage se touche sans se voir : le texte se lit d'un seul tenant, seul
   le passage choisi prend un fond. */
.daf-passage {
  border-radius: var(--radius-sm);
  transition: background-color 0.5s;
  -webkit-box-decoration-break: clone;
  box-decoration-break: clone;
}
.daf-tl {
  font-family: var(--font-reading);
  font-size: calc(1.125rem * var(--reading-scale, 1));
  text-align: justify;
  hyphens: auto;
}
.daf-tr {
  font-family: var(--font-reading);
  font-size: calc(1.0625rem * var(--reading-scale, 1));
  line-height: 1.65;
  text-align: justify;
  hyphens: auto;
}
</style>
