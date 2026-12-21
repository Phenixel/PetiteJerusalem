<script setup lang="ts">
import { useI18n } from "vue-i18n";
import { useRoute } from "vue-router";

/** The two readings of the user messages: one by one, or by topic. */
const { t } = useI18n();
const route = useRoute();
const tabs = [
  { to: "/admin/messages", key: "messages" },
  { to: "/admin/messages/sujets", key: "topics" },
] as const;
</script>

<template>
  <div class="inline-flex gap-1 rounded-btn bg-black/5 p-1 dark:bg-white/10">
    <router-link
      v-for="tab in tabs"
      :key="tab.to"
      :to="tab.to"
      class="rounded-control px-3.5 py-1.5 text-sm font-semibold transition-colors"
      :class="
        route.path === tab.to
          ? 'bg-surface text-text-primary shadow-card'
          : 'text-text-secondary hover:text-text-primary'
      "
      :aria-current="route.path === tab.to ? 'page' : undefined"
    >
      {{ t(`admin.support.tabs.${tab.key}`) }}
    </router-link>
  </div>
</template>
