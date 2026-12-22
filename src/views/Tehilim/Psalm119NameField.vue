<script setup lang="ts">
/**
 * The name whose letters choose the stanzas of psalm 119 (see
 * psalm119Letters). Typed with the phone's keyboard when it writes Hebrew, or
 * with the twenty-two letters under the field, for the many who read Hebrew
 * without a Hebrew keyboard.
 *
 * The name stays on the page: it is neither kept nor sent.
 *
 * Each key of these letters answers the finger with one light beat, as a
 * phone's own keyboard does (docs/design.md, "Touch answers"); the phone's
 * keyboard typing in the field beats by itself, so the field does not.
 */
import { computed } from "vue";
import { useI18n } from "vue-i18n";
import { ALEPH_BET, hebrewLetters } from "../../services/psalm119Letters";
import { haptic } from "../../services/haptics";
import AppIcon from "../../components/icons/AppIcon.vue";

const props = defineProps<{
  /** The letters read after the name (נשמה, קרע שטן). */
  suffix: string;
}>();
const name = defineModel<string>({ required: true });

const { t, locale } = useI18n();
/**
 * The erase key follows the interface, inside letters that run from right to
 * left in every language: `rtl:` would turn its arrow round in French too.
 */
const rtl = computed(() => locale.value === "he");

const nameLetters = computed(() => hebrewLetters(name.value));
const suffixLetters = computed(() => hebrewLetters(props.suffix));

function type(letter: string) {
  haptic("tick");
  name.value += letter;
}

/** The last letter goes, with whatever follows it (a space, a vowel). */
function erase() {
  haptic("tick");
  const chars = [...name.value];
  while (chars.length > 0) {
    const removed = chars.pop()!;
    if (hebrewLetters(removed).length > 0) break;
  }
  name.value = chars.join("");
}
</script>

<template>
  <div class="rounded-xl bg-black/[0.04] p-4 dark:bg-white/[0.05]">
    <label for="psalm119-name" class="block text-sm font-semibold text-text-primary">
      {{ t("tehilimIntentions.nameField.label") }}
    </label>
    <input
      id="psalm119-name"
      v-model="name"
      type="text"
      dir="rtl"
      lang="he"
      autocomplete="off"
      autocapitalize="off"
      spellcheck="false"
      class="mt-2 w-full rounded-control border border-line bg-surface px-4 py-2.5 font-hebrew text-xl text-text-primary"
      :placeholder="t('tehilimIntentions.nameField.placeholder')"
    />

    <!-- The twenty-two letters, in the order of the stanzas: right to left,
         as on a Hebrew keyboard. -->
    <div
      dir="rtl"
      class="mt-3 flex flex-wrap gap-1.5"
      role="group"
      :aria-label="t('tehilimIntentions.nameField.letters')"
    >
      <button
        v-for="letter in ALEPH_BET"
        :key="letter"
        type="button"
        lang="he"
        class="h-9 min-w-9 rounded-btn bg-surface px-2 font-hebrew text-lg text-text-primary shadow-card hover:text-primary"
        @click="type(letter)"
      >
        {{ letter }}
      </button>
      <button
        type="button"
        :dir="rtl ? 'rtl' : 'ltr'"
        class="inline-flex h-9 items-center gap-1.5 rounded-btn bg-surface px-3 text-sm font-medium text-text-secondary shadow-card hover:text-primary disabled:opacity-50"
        :disabled="name === ''"
        @click="erase"
      >
        <AppIcon name="arrow-left" :size="14" :class="{ 'rotate-180': rtl }" />
        {{ t("tehilimIntentions.nameField.erase") }}
      </button>
    </div>

    <!-- What will be read, letter by letter: the name, then the suffix. -->
    <p class="mt-3 text-sm text-text-secondary">
      {{ t("tehilimIntentions.nameField.order") }}
      <span dir="rtl" lang="he" class="font-hebrew text-base text-text-primary">
        <template v-if="nameLetters.length">{{ nameLetters.join(" ") }} · </template
        >{{ suffixLetters.join(" ") }}
      </span>
    </p>
  </div>
</template>
