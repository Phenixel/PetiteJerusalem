<script setup lang="ts">
import { ref, shallowRef, onMounted, computed, watch } from "vue";
import { useRoute, useRouter } from "vue-router";
import { useI18n } from "vue-i18n";
import { chiourService, sortedCategories } from "../../services/chiourService";
import { byEpisode, serieService, type Serie } from "../../services/serieService";
import type { Chiour } from "../../models/models";
import AppIcon from "../../components/icons/AppIcon.vue";
import ChiourCover from "../../components/chiourim/ChiourCover.vue";
import ChiourRail from "../../components/chiourim/ChiourRail.vue";
import ChiourTrackRow from "../../components/chiourim/ChiourTrackRow.vue";
import SerieTile from "../../components/chiourim/SerieTile.vue";
import BigPlayButton from "../../components/chiourim/BigPlayButton.vue";
import { formatMinutes, totalDuration } from "../../components/chiourim/duration";
import { useChiourPlayback } from "../../composables/useChiourPlayback";
import { useDebouncedValue } from "../../composables/useDebouncedValue";
import { seoService } from "../../services/seoService";
import { analyticsService } from "../../services/analyticsService";
import CatalogSearchField from "../../components/CatalogSearchField.vue";
import { SITE_URL } from "../../config/site";

/**
 * Un rav, comme un artiste : son nom, ce qu'il enseigne, ses séries en
 * rangée, puis ses cours. La recherche resserre tout en une liste.
 */

const route = useRoute();
const router = useRouter();
const { t, locale } = useI18n();
const { player, playFrom } = useChiourPlayback();

const auteurName = ref<string | null>(null);
const auteurSeed = ref("");
const chiourim = shallowRef<Chiour[]>([]);
const allSeries = shallowRef<Serie[]>([]);
const isLoading = ref(true);
const error = ref<string | null>(null);
/** The network failed: trying again makes sense, unlike for a missing author. */
const canRetry = ref(false);
const searchTerm = ref("");
const searched = useDebouncedValue(searchTerm, 120);

/** An author can have more than a thousand lessons: a page of rows at a time. */
const PAGE = 50;
const shown = ref(PAGE);
watch(searched, () => (shown.value = PAGE));

/** Moves when the descriptions join the lessons: a search then reads them too. */
const descriptionsRead = ref(0);
watch([searched, chiourim], async ([term, list]) => {
  if (term.trim() && (await chiourService.completeDescriptions(list))) descriptionsRead.value += 1;
});

const filteredChiourim = computed(() => {
  void descriptionsRead.value;
  return chiourService.filterBySearch(chiourim.value, searched.value, allSeries.value);
});
const searching = computed(() => searched.value.trim() !== "");

/** Ses séries, avec leurs épisodes, les plus récentes d'abord. */
const serieGroups = computed(() =>
  allSeries.value
    .map((serie) => ({
      serie,
      episodes: chiourim.value.filter((c) => c.serieId === serie.id).sort(byEpisode),
    }))
    .filter((group) => group.episodes.length > 0)
    .sort(
      (a, b) =>
        Math.max(0, ...b.episodes.map((c) => c.addedAt ?? 0)) -
        Math.max(0, ...a.episodes.map((c) => c.addedAt ?? 0)),
    ),
);

const horsSerie = computed(() => {
  const known = new Set(allSeries.value.map((s) => s.id));
  return chiourim.value
    .filter((c) => !c.serieId || !known.has(c.serieId))
    .sort((a, b) => (b.addedAt ?? 0) - (a.addedAt ?? 0));
});

const categories = computed(() => sortedCategories(chiourim.value));
const totalLabel = computed(() => formatMinutes(totalDuration(chiourim.value), locale.value));

/** Ce que lance le grand bouton : les cours hors série, puis les séries, dans l'ordre affiché. */
const playOrder = computed(() => [
  ...horsSerie.value,
  ...serieGroups.value.flatMap((g) => g.episodes),
]);
const playingHere = computed(() => chiourim.value.some((c) => c.slug === player.track.value?.slug));

function playMain() {
  if (playingHere.value) {
    player.toggle();
    return;
  }
  const first = playOrder.value.find((c) => c.mediaUrl);
  if (first) playFrom(playOrder.value, first, "auteur", auteurName.value);
}

// The same author can be applied twice (cache, then fresh catalog): one event
// per author actually opened.
let trackedAuteurSlug: string | null = null;

function applyAuteur(name: string, own: Chiour[], slug: string): void {
  auteurName.value = name;
  chiourim.value = own;
  auteurSeed.value = own.find((c) => c.auteurId)?.auteurId ?? name;
  if (trackedAuteurSlug !== slug) {
    trackedAuteurSlug = slug;
    shown.value = PAGE;
    analyticsService.capture("chiour_auteur_opened", {
      auteur: name,
      auteur_slug: slug,
      chiourim_count: own.length,
    });
  }
  serieService
    .getAllSeries()
    .then((series) => {
      allSeries.value = series;
    })
    .catch(() => {});
  seoService.setMeta({
    title: `${name} | ${t("chiourim.title")} | Petite Jerusalem`,
    description: t("auteurPage.seoDescription", { auteur: name }),
    canonical: SITE_URL + `/chiourim/auteur/${slug}`,
  });
}

const loadAuteur = async () => {
  const slug = String(route.params.auteur ?? "");
  // The page is being left (its address no longer names an author).
  if (!slug) return;
  error.value = null;
  canRetry.value = false;

  // At once from the catalog already read, even an old one.
  const cached = chiourService.getCachedChiourim();
  const known = cached && chiourService.findAuteurBySlug(cached, slug);
  if (known) applyAuteur(known, chiourService.filterByAuteur(cached, known), slug);
  isLoading.value = !known;
  if (known && !chiourService.isCacheStale()) return;

  try {
    const found = await chiourService.getChiourimOfAuteur(slug);
    // Another author was opened meanwhile: its own load fills the page.
    if (route.params.auteur !== slug) return;
    if (found) applyAuteur(found.auteur, found.chiourim, slug);
    else if (!known) error.value = t("auteurPage.notFound");
  } catch (err) {
    if (known || route.params.auteur !== slug) return;
    console.error("Author not loaded:", err);
    error.value = t("chiourim.loadError");
    canRetry.value = true;
  } finally {
    if (route.params.auteur === slug) isLoading.value = false;
  }
};

onMounted(loadAuteur);
watch(() => route.params.auteur, loadAuteur);
</script>

<template>
  <main class="mx-auto max-w-5xl [:root:not(.native-app)_&]:min-h-screen px-6 py-12">
    <button @click="router.push('/chiourim')" class="back-link mb-8">
      <AppIcon name="chevron-left" :size="14" class="rtl:rotate-180" />
      {{ t("detailChiour.backToList") }}
    </button>

    <!-- Chargement -->
    <div v-if="isLoading" class="skeleton" aria-hidden="true">
      <div class="flex flex-col items-center gap-6 md:flex-row md:items-end">
        <div class="h-44 w-44 rounded-full bg-black/10 md:h-56 md:w-56 dark:bg-white/10"></div>
        <div class="flex-1 space-y-3">
          <div class="h-9 w-2/3 rounded-lg bg-black/10 dark:bg-white/10"></div>
          <div class="h-4 w-40 rounded bg-black/10 dark:bg-white/10"></div>
        </div>
      </div>
    </div>

    <!-- Erreur -->
    <div v-else-if="error" class="flex flex-col items-center justify-center py-16 text-center">
      <AppIcon name="alert-triangle" :size="32" class="text-red-500 mb-4" />
      <p class="text-text-primary font-medium mb-6">{{ error }}</p>
      <button v-if="canRetry" class="btn btn-soft" @click="loadAuteur">
        {{ t("common.retry") }}
      </button>
    </div>

    <div v-else-if="auteurName" class="animate-[fadeIn_0.3s_ease]">
      <!-- En-tête : le rav -->
      <header
        class="flex flex-col items-center gap-6 text-center md:flex-row md:items-end md:text-start"
      >
        <ChiourCover :seed="auteurSeed" :label="auteurName" size="lg" round class="shadow-pop" />
        <div class="min-w-0 flex-1">
          <h1
            dir="auto"
            class="font-display text-3xl font-bold tracking-tight text-text-primary md:text-5xl"
          >
            {{ auteurName }}
          </h1>
          <p class="mt-3 text-text-secondary">
            {{ t("chiourim.coursesCount", { count: chiourim.length }, chiourim.length) }}
            <template v-if="totalLabel"> · {{ totalLabel }}</template>
          </p>
          <div
            v-if="categories.length"
            class="mt-3 flex flex-wrap justify-center gap-2 md:justify-start"
          >
            <span v-for="cat in categories" :key="cat" class="chip bg-primary/10 text-primary">
              {{ cat }}
            </span>
          </div>
        </div>
      </header>

      <div class="mt-6 flex items-center gap-3">
        <!-- A few lessons are read at a glance: nothing to search. -->
        <CatalogSearchField
          v-if="chiourim.length > 5"
          v-model:term="searchTerm"
          bare
          class="min-w-0 flex-1 sm:max-w-xs"
          :placeholder="t('auteurPage.searchPlaceholder')"
        />
        <BigPlayButton
          v-if="playOrder.some((c) => c.mediaUrl)"
          class="ms-auto"
          :playing="playingHere && player.isPlaying.value"
          :label="
            playingHere && player.isPlaying.value
              ? t('audioPlayer.pause')
              : playingHere
                ? t('chiourim.resumeShort')
                : t('chiourim.listen')
          "
          @click="playMain"
        />
      </div>

      <!-- Recherche : une seule liste -->
      <section v-if="searching" class="mt-8">
        <div v-if="filteredChiourim.length" class="-mx-2">
          <ChiourTrackRow
            v-for="chiour in filteredChiourim.slice(0, shown)"
            :key="chiour.slug"
            :chiour="chiour"
            :list="filteredChiourim"
            source="auteur"
            :context="auteurName"
          />
          <div v-if="filteredChiourim.length > shown" class="mt-4 flex justify-center">
            <button class="btn btn-soft" @click="shown += PAGE">
              {{ t("chiourim.showMore") }}
            </button>
          </div>
        </div>
        <div v-else class="flex flex-col items-center justify-center py-16 text-center">
          <AppIcon name="search" :size="32" class="text-text-secondary/40 mb-4" />
          <p class="text-text-secondary text-lg">{{ t("chiourim.noResults") }}</p>
          <button @click="searchTerm = ''" class="mt-4 text-primary font-medium hover:underline">
            {{ t("common.clearSearch") }}
          </button>
        </div>
      </section>

      <template v-else>
        <ChiourRail v-if="serieGroups.length" class="mt-10" :title="t('chiourim.series')">
          <SerieTile
            v-for="group in serieGroups"
            :key="group.serie.id"
            :to="`/chiourim/serie/${group.serie.id}`"
            :seed="group.serie.id"
            :name="group.serie.name"
            :cover-sub="auteurName"
            :sub="
              t('chiourim.coursesCount', { count: group.episodes.length }, group.episodes.length)
            "
          />
        </ChiourRail>

        <section v-if="horsSerie.length" class="mt-10">
          <h2 class="mb-3 font-display text-2xl font-bold tracking-tight text-text-primary">
            {{ serieGroups.length ? t("serie.outOfSerie") : t("chiourim.allCourses") }}
          </h2>
          <div class="-mx-2">
            <ChiourTrackRow
              v-for="chiour in horsSerie.slice(0, shown)"
              :key="chiour.slug"
              :chiour="chiour"
              :list="horsSerie"
              source="auteur"
              :context="auteurName"
              :subtitle="chiour.categories.join(' · ')"
            />
          </div>
          <div v-if="horsSerie.length > shown" class="mt-4 flex justify-center">
            <button class="btn btn-soft" @click="shown += PAGE">
              {{ t("chiourim.showMore") }}
            </button>
          </div>
        </section>
      </template>
    </div>
  </main>
</template>
