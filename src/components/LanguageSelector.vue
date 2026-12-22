<script setup lang="ts">
import { ref } from "vue";
import { useLocale } from "../composables/useLocale";
import { useI18n } from "vue-i18n";
import AppIcon from "./icons/AppIcon.vue";
import FoldChevron from "./icons/FoldChevron.vue";

defineProps<{
  variant?: "default" | "compact";
  dropup?: boolean;
}>();

const { currentLocaleOption, availableLocales, setLocale } = useLocale();
const { t } = useI18n();

const isOpen = ref(false);
const button = ref<HTMLButtonElement | null>(null);

function toggleDropdown() {
  isOpen.value = !isOpen.value;
}

function selectLocale(code: "fr" | "en" | "he") {
  setLocale(code);
  isOpen.value = false;
}

function handleClickOutside(event: MouseEvent) {
  const target = event.target as HTMLElement;
  if (!target.closest(".language-selector")) {
    isOpen.value = false;
  }
}

function handleKeydown(event: KeyboardEvent) {
  // The key is spent on the list: a window around it stays (useFocusTrap). The
  // keyboard goes back to the button, the option it was on leaves.
  if (event.key !== "Escape" || !isOpen.value) return;
  event.preventDefault();
  isOpen.value = false;
  button.value?.focus();
}
</script>

<template>
  <div
    class="language-selector relative"
    @keydown="handleKeydown"
    v-click-outside="handleClickOutside"
  >
    <button
      ref="button"
      @click="toggleDropdown"
      class="flex items-center gap-2 px-3 py-2 rounded-btn bg-black/5 hover:bg-black/10 transition-colors cursor-pointer dark:bg-white/10 dark:hover:bg-white/15"
      :aria-expanded="isOpen"
      :aria-label="t('common.language')"
    >
      <span class="text-lg">{{ currentLocaleOption.flag }}</span>
      <span v-if="variant !== 'compact'" class="text-sm font-medium text-text-primary">
        {{ currentLocaleOption.label }}
      </span>
      <FoldChevron :open="isOpen" :size="12" class="text-text-secondary" />
    </button>

    <Transition :name="dropup ? 'dropup' : 'dropdown'">
      <div
        v-if="isOpen"
        class="absolute right-0 min-w-[140px] bg-surface rounded-xl shadow-pop overflow-hidden z-50"
        :class="dropup ? 'bottom-full mb-2' : 'top-full mt-2'"
      >
        <button
          v-for="locale in availableLocales"
          :key="locale.code"
          @click="selectLocale(locale.code)"
          class="flex items-center gap-3 w-full px-4 py-2.5 hover:bg-black/5 transition-colors text-left dark:hover:bg-white/10"
          :class="{
            'bg-primary/10 dark:bg-primary/20': locale.code === currentLocaleOption.code,
          }"
        >
          <span class="text-lg">{{ locale.flag }}</span>
          <span class="text-sm font-medium text-text-primary">
            {{ locale.label }}
          </span>
          <AppIcon
            v-if="locale.code === currentLocaleOption.code"
            name="check"
            :size="12"
            class="text-primary ml-auto"
          />
        </button>
      </div>
    </Transition>
  </div>
</template>

<style scoped>
/* A menu: mid speed in, and a shorter way out (docs/design.md, "Three
   speeds, and a shorter way out"). */
.dropdown-enter-active,
.dropup-enter-active {
  transition:
    opacity var(--motion-mid) var(--ease-enter),
    transform var(--motion-mid) var(--ease-enter);
}
.dropdown-leave-active,
.dropup-leave-active {
  transition:
    opacity var(--motion-exit-mid) var(--ease-exit),
    transform var(--motion-exit-mid) var(--ease-exit);
}

.dropdown-enter-from,
.dropdown-leave-to {
  opacity: 0;
  transform: translateY(-8px);
}

.dropup-enter-from,
.dropup-leave-to {
  opacity: 0;
  transform: translateY(8px);
}
</style>
