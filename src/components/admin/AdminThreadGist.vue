<script setup lang="ts">
import { computed } from "vue";
import { useI18n } from "vue-i18n";
import { threadGist } from "../../services/supportTopics";
import type { AdminSupportThread } from "../../services/support";

/**
 * A message on one line of a list: what the person wrote, then the passage it
 * is about when it was sent from a text.
 */
const props = defineProps<{ thread: AdminSupportThread }>();
const { t } = useI18n();
const gist = computed(() => threadGist(props.thread));
</script>

<template>
  <span class="line-clamp-2" dir="auto">
    {{ gist.text || t("admin.support.topics.noText") }}
    <span v-if="gist.place" class="font-normal text-text-secondary">· {{ gist.place }}</span>
  </span>
</template>
