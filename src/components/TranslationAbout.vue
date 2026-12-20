<script setup lang="ts">
import TranslationAiNotice from "./TranslationAiNotice.vue";
import TranslationCredit from "./TranslationCredit.vue";
import type { TranslationSource } from "../services/textService";

/**
 * Where the translation shown comes from, at the head of what it translates:
 * its translator, then the AI notice when it is one. Drawn the same way above
 * a text, above the commentaries and above the daily reading (see "Crediting a
 * translation" in docs/traductions.md); the caller only places it.
 */
defineProps<{ sources: TranslationSource[] | undefined }>();
</script>

<template>
  <div v-if="sources?.length" class="space-y-1">
    <TranslationCredit :sources="sources" />
    <TranslationAiNotice :sources="sources" />
  </div>
</template>
