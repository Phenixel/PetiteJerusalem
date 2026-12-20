<script setup lang="ts">
/**
 * Renders the "Tehilim par intention" hub (/tehilim) and the intention pages
 * (/tehilim/:slug) from the shared `src/content/seoPages.ts` content. The hub
 * is the markup the prerender step serves to crawlers; an intention page is
 * the reading itself (TehilimIntentionReading), the texts one under the
 * other, where the prerendered body lists them. These pages are French-only
 * for now (the brief defers i18n).
 */
import { computed, onMounted, watch } from "vue";
import { useRoute } from "vue-router";
import { useI18n } from "vue-i18n";
import { tehilimPages, tehilimIntentionBySlug, SITE_URL } from "../content/seoPages";
import { seoService } from "../services/seoService";
import { useSeoContentNav } from "../composables/useSeoContentNav";
import SignupPromptModal from "../components/SignupPromptModal.vue";
import { analyticsService } from "../services/analyticsService";
import TehilimIntentionReading from "./Tehilim/TehilimIntentionReading.vue";

const route = useRoute();
const { t } = useI18n();
const { showAuthPrompt, onContentClick } = useSeoContentNav();

const page = computed(() => tehilimPages.find((p) => p.path === route.path) ?? null);
const intention = computed(() =>
  route.path.startsWith("/tehilim/")
    ? (tehilimIntentionBySlug.get(route.path.slice("/tehilim/".length)) ?? null)
    : null,
);

function applyMeta() {
  const p = page.value;
  if (!p) return;
  // Les autres pages de fond ont toutes leur événement de vue nommé
  // (home_viewed, zmanim_viewed, calendar_viewed, parasha_viewed) ; le hub des
  // Tehilim par intention n'avait que son $pageview. C'est pourtant la famille
  // de pages où l'intention d'arrivée compte le plus : `tehilim_day_opened`
  // ne dit rien de celle qui amène le visiteur.
  analyticsService.capture("tehilim_page_viewed", {
    // Le hub lui-même n'a pas d'intention : `null` le distingue de ses pages.
    intention: route.path === "/tehilim" ? null : route.path.replace("/tehilim/", ""),
  });
  const url = `${SITE_URL}${p.path}`;
  seoService.setMeta({
    title: p.title,
    description: p.description,
    canonical: url,
    og: { url, type: "article" },
  });
}

onMounted(applyMeta);
watch([() => route.path], applyMeta);
</script>

<template>
  <TehilimIntentionReading
    v-if="intention"
    :key="intention.slug"
    :intention="intention"
    @content-click="onContentClick"
  />
  <div v-else-if="page" class="seo-page" v-html="page.bodyHtml" @click="onContentClick"></div>
  <main v-else class="seo-article" @click="onContentClick">
    <h1>{{ t("tehilimIntentions.notFoundTitle") }}</h1>
    <p>
      {{ t("tehilimIntentions.notFoundDescription") }}
      <a href="/tehilim">{{ t("tehilimIntentions.notFoundLink") }}</a
      >.
    </p>
  </main>
  <SignupPromptModal v-model:show="showAuthPrompt" variant="auth" />
</template>
