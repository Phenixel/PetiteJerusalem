<script setup lang="ts">
import { useI18n } from "vue-i18n";
import AppIcon from "./icons/AppIcon.vue";
import { isNativeApp } from "../composables/useNativeApp";
import { liveValue } from "../composables/liveInput";

/**
 * The one search field of the app: the magnifier, an input that follows the
 * typing (see liveInput), and a cross that clears it.
 *
 * It started as the catalog's field (the library, the daily reading's
 * composition), then six pages had drawn their own next to it: two without
 * the cross, four that kept the magnifier on the left in Hebrew. They are
 * all this one now (docs/design.md, "One search field").
 *
 * - The magnifier and the cross are placed with logical insets: in Hebrew
 *   the magnifier is on the right, where the text starts.
 * - The keyboard shows its search key (`enterkeyhint`), and the field is
 *   announced as a search box, named by `label` or by its placeholder.
 * - Alone on its line it is centered and, in the app, sticky under the
 *   status bar so it stays in reach while the list scrolls. `bare` gives
 *   only the field, for a page that places it in a row of its own (next to
 *   a filter button, in a sticky band it already has).
 *
 * The model is named `term` (`v-model:term`): the field itself reads the
 * input event, never a `v-model` set on the input.
 */
withDefaults(
  defineProps<{
    placeholder: string;
    /** What screen readers call the field; the placeholder by default. */
    label?: string;
    /** Only the field: the page places it and decides whether it sticks. */
    bare?: boolean;
    /** The field floats over a list that scrolls under it: it takes a shadow. */
    raised?: boolean;
    /** In a window: the field takes the focus when it opens (`data-autofocus`). */
    autofocus?: boolean;
  }>(),
  { bare: false, raised: false, autofocus: false },
);

const emit = defineEmits<{ (e: "clear"): void }>();
const term = defineModel<string>("term", { required: true });
const { t } = useI18n();

function clear(): void {
  term.value = "";
  emit("clear");
}
</script>

<template>
  <div
    :class="
      bare
        ? 'search-field relative'
        : [isNativeApp ? 'app-sticky-search' : '', 'flex justify-center']
    "
  >
    <div :class="bare ? 'contents' : 'search-field relative w-full md:w-96'">
      <AppIcon
        name="search"
        :size="16"
        class="absolute start-4 top-1/2 -translate-y-1/2 text-text-secondary/70 pointer-events-none"
      />
      <input
        :value="term"
        @input="term = liveValue($event)"
        type="text"
        role="searchbox"
        inputmode="search"
        enterkeyhint="search"
        autocomplete="off"
        :data-autofocus="autofocus ? '' : undefined"
        :placeholder="placeholder"
        :aria-label="label ?? placeholder"
        class="field !ps-11 !pe-10"
        :class="{ 'shadow-card': raised }"
      />
      <button
        v-if="term"
        type="button"
        class="absolute end-1.5 top-1/2 -translate-y-1/2 p-1.5 text-text-secondary/70 hover:text-text-primary transition-colors"
        :aria-label="t('common.clearSearch')"
        @click="clear"
      >
        <AppIcon name="x" :size="14" />
      </button>
    </div>
  </div>
</template>
