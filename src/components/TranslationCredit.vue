<script setup lang="ts">
import { computed } from "vue";
import { useI18n } from "vue-i18n";
import type { TranslationSource } from "../services/textService";

/**
 * Who translated the text shown: their name, and nothing else. It sits at the
 * head of the text, with the AI notice when there is one, so the reader knows
 * whose words they read before reading them (owner's decision, December 2026).
 *
 * The name leads to the translation on Sefaria, whose page gives the edition
 * and the license: CC licenses accept being credited through a link to what
 * carries them, and the reading page stays uncluttered.
 */
const props = defineProps<{ sources: TranslationSource[] }>();

const { t } = useI18n();

/** One name per translator, even when they sign several sources of the text. */
const translators = computed(() => {
  const seen = new Set<string>();
  return props.sources.filter((source) => {
    const name = source.by ?? source.name;
    if (seen.has(name)) return false;
    seen.add(name);
    return true;
  });
});
</script>

<template>
  <p class="text-sm text-text-secondary">
    {{ t("textReading.translation.credit") }}
    <template v-for="(source, index) in translators" :key="source.url"
      ><template v-if="index > 0">, </template
      ><a
        :href="source.url"
        target="_blank"
        rel="noopener"
        class="underline underline-offset-2 hover:text-primary transition-colors"
        >{{ source.by ?? source.name }}</a
      ></template
    >
  </p>
</template>
