<script setup lang="ts">
import { ref, shallowRef, computed, onMounted, watch } from "vue";
import { useRoute, useRouter } from "vue-router";
import { useI18n } from "vue-i18n";
import type { ChiourDoc, SerieDoc } from "../../models/models";
import { studioService, type StudioAuthor } from "../../services/studioService";
import { STUDIO_SESSION_SEGMENT } from "../../services/secretLinks";
import { chiourService } from "../../services/chiourService";
import { byEpisode, nextEpisodeNumber } from "../../services/serieService";
import { seoService } from "../../services/seoService";
import { useToast } from "../../composables/useToast";
import AppIcon from "../../components/icons/AppIcon.vue";
import StudioChiourForm from "./StudioChiourForm.vue";
import StudioChiourSummary from "./StudioChiourSummary.vue";
import { useConfirm } from "../../composables/useConfirm";
import { forgetStudioToken, openStudioToken } from "./studioToken";

const route = useRoute();
const router = useRouter();
const { t, locale } = useI18n();
const { confirm } = useConfirm();
const toast = useToast();

/** The link's secret, kept here and for the tab, no longer in the address (studioToken.ts). */
const token = ref("");

/**
 * What the page shows before the studio itself. `closed`: the address of an
 * open studio, in a tab that never received the link. `offline`: the link
 * could not be checked, which says nothing about it.
 */
const access = ref<"loading" | "open" | "invalid" | "closed" | "offline">("loading");
const author = ref<StudioAuthor | null>(null);
const chiourim = shallowRef<ChiourDoc[]>([]);
const series = ref<(SerieDoc & { id: string })[]>([]);
const categorySuggestions = ref<string[]>([]);

// Navigation interne : accueil, page d'une série, ou formulaire.
// editing : undefined = fermé, null = ajout, ChiourDoc = édition.
const editing = ref<ChiourDoc | null | undefined>(undefined);
/**
 * Only the published lessons are there: said above the lists. The episodes are
 * then neither moved nor numbered, which would be done over the drafts.
 */
const draftsMissing = ref(false);
const openSerieId = ref<string | null>(null);
const formPresetSerieId = ref<string | null>(null);

// Mini-formulaire « Ajouter une série »
const addingSerie = ref(false);
const serieName = ref("");
const isCreatingSerie = ref(false);

const deletingSlug = ref<string | null>(null);
const isReordering = ref(false);

const episodeCountBySerie = computed(() => {
  const map = new Map<string, number>();
  chiourim.value.forEach((c) => {
    if (c.serieId) map.set(c.serieId, (map.get(c.serieId) ?? 0) + 1);
  });
  return map;
});

const openSerie = computed(() => series.value.find((s) => s.id === openSerieId.value) ?? null);

// Épisodes de la série ouverte, dans l'ordre de la série (voir byEpisode).
const serieEpisodes = computed(() =>
  chiourim.value.filter((c) => c.serieId === openSerieId.value).sort(byEpisode),
);

// Chiourim hors série sur l'accueil (les autres se gèrent depuis leur série).
const horsSerie = computed(() => chiourim.value.filter((c) => !c.serieId));
/** An author can have more than a thousand of them. */
const PAGE = 50;
const shown = ref(PAGE);

async function refresh() {
  if (!author.value) return;
  const [mine, mySeries] = await Promise.all([
    studioService.listMyChiourim(token.value, author.value.auteurId),
    studioService.listMySeries(author.value.auteurId),
  ]);
  chiourim.value = mine.chiourim;
  draftsMissing.value = mine.draftsMissing;
  series.value = mySeries;
}

/** Reads the lists again after a change: failing here does not undo it. */
async function reload() {
  try {
    await refresh();
  } catch (error) {
    console.error("Studio not read again:", error);
    toast.error(t("studio.unreachableHint"));
  }
}

async function openStudio() {
  if (!token.value) {
    access.value = "closed";
    return;
  }
  access.value = "loading";
  try {
    author.value = await studioService.resolveToken(token.value);
    if (!author.value) {
      forgetStudioToken();
      access.value = "invalid";
      return;
    }
    await refresh();
    access.value = "open";
  } catch (error) {
    console.error("Studio not loaded:", error);
    access.value = "offline";
    return;
  }
  // Suggestions de catégories : celles déjà utilisées dans le catalogue.
  chiourService
    .getCategories()
    .then((cats) => {
      categorySuggestions.value = cats;
    })
    .catch(() => {
      // Suggestions seulement : sans elles, le champ reste libre.
    });
}

/** « 12 janvier 2027 » when the link stops working within the month, or null. */
const expiresSoon = computed(() => {
  const at = author.value?.expiresAt;
  if (!at || at - Date.now() > 30 * 86_400_000) return null;
  return new Intl.DateTimeFormat(locale.value, { dateStyle: "long" }).format(at);
});

function readAddress() {
  const opened = openStudioToken(String(route.params.token ?? ""));
  token.value = opened.token;
  if (!opened.hideAddress) return;
  // Through the router: a bare history.replaceState would be undone by its
  // next navigation, which writes back the address it remembers.
  void router.replace({ name: "studio", params: { token: STUDIO_SESSION_SEGMENT } });
}

onMounted(() => {
  // Page privée par nature (lien secret) : pas d'indexation.
  seoService.setMeta({ title: t("studio.title"), robots: "noindex, nofollow" });
  readAddress();
  void openStudio();
});

// Another link pasted into the same tab: the page is reused, not mounted again.
watch(
  () => route.params.token,
  (param) => {
    if (route.name !== "studio" || !param || param === STUDIO_SESSION_SEGMENT) return;
    const before = token.value;
    readAddress();
    if (token.value !== before) void openStudio();
  },
);

function openAdd(presetSerieId: string | null = null) {
  formPresetSerieId.value = presetSerieId;
  editing.value = null;
}

function openEdit(chiour: ChiourDoc) {
  formPresetSerieId.value = null;
  editing.value = chiour;
}

function closeForm() {
  editing.value = undefined;
  formPresetSerieId.value = null;
}

async function onSaved() {
  toast.success(editing.value ? t("studio.form.updateSuccess") : t("studio.form.success"));
  closeForm();
  await reload();
}

async function createSerie() {
  const name = serieName.value.trim();
  if (!name) return;
  isCreatingSerie.value = true;
  try {
    const serieId = await studioService.createSerie(token.value, name);
    serieName.value = "";
    addingSerie.value = false;
    toast.success(t("studio.serieCreated"));
    await reload();
    openSerieId.value = serieId;
  } catch (error) {
    console.error("Erreur lors de la création de la série:", error);
    toast.error(t("studio.form.error"));
  } finally {
    isCreatingSerie.value = false;
  }
}

async function moveEpisode(index: number, delta: number) {
  const target = index + delta;
  const list = [...serieEpisodes.value];
  if (!openSerieId.value || target < 0 || target >= list.length) return;
  [list[index], list[target]] = [list[target], list[index]];

  isReordering.value = true;
  try {
    await studioService.reorderSerie(
      token.value,
      openSerieId.value,
      list.map((c) => c.slug),
    );
    // Reflet local immédiat : le serveur a réattribué episode = 1..n.
    list.forEach((c, i) => {
      c.episode = i + 1;
    });
    chiourim.value = [...chiourim.value];
  } catch (error) {
    console.error("Erreur lors du réordonnancement:", error);
    toast.error(t("studio.form.error"));
    await reload();
  } finally {
    isReordering.value = false;
  }
}

async function removeChiour(chiour: ChiourDoc) {
  const accepted = await confirm({
    title: t("studio.deleteConfirm"),
    confirmLabel: t("common.delete"),
    danger: true,
  });
  if (!accepted) return;
  deletingSlug.value = chiour.slug;
  try {
    await studioService.deleteChiour(token.value, chiour.slug);
    toast.success(t("studio.deleted"));
    await reload();
  } catch (error) {
    console.error("Erreur lors de la suppression du chiour:", error);
    toast.error(t("studio.form.error"));
  } finally {
    deletingSlug.value = null;
  }
}
</script>

<template>
  <!-- data-ph-mask: lessons not published yet, masked in the session replay. -->
  <main data-ph-mask class="mx-auto max-w-3xl px-6 py-12 min-h-screen">
    <!-- Le temps de vérifier le lien : l'en-tête de la page est déjà là,
         seule la zone de contenu attend. -->
    <template v-if="access === 'loading'">
      <div class="text-center mb-10">
        <p class="text-sm font-semibold text-primary mb-2">
          {{ t("studio.title") }}
        </p>
      </div>
      <div class="text-center py-16 text-text-secondary" aria-busy="true">
        <AppIcon name="spinner" :size="24" class="animate-spin mx-auto mb-4" />
        {{ t("common.loading") }}
      </div>
    </template>

    <!-- Link refused, link missing from this tab, or no network to check it -->
    <div
      v-else-if="access !== 'open' || !author"
      class="card p-8 text-center animate-[fadeIn_0.5s_ease]"
    >
      <AppIcon name="alert-triangle" :size="32" class="mx-auto mb-4 text-text-secondary" />
      <template v-if="access === 'offline'">
        <h1 class="text-2xl font-bold text-text-primary mb-2">{{ t("studio.unreachable") }}</h1>
        <p class="text-text-secondary mb-6">{{ t("studio.unreachableHint") }}</p>
        <button class="btn btn-primary" @click="openStudio">{{ t("common.retry") }}</button>
      </template>
      <template v-else-if="access === 'closed'">
        <h1 class="text-2xl font-bold text-text-primary mb-2">{{ t("studio.linkMissing") }}</h1>
        <p class="text-text-secondary">{{ t("studio.linkMissingHint") }}</p>
      </template>
      <template v-else>
        <h1 class="text-2xl font-bold text-text-primary mb-2">{{ t("studio.invalidLink") }}</h1>
        <p class="text-text-secondary">{{ t("studio.invalidLinkHint") }}</p>
      </template>
    </div>

    <template v-else>
      <div class="text-center mb-10 animate-[fadeIn_0.5s_ease]">
        <p class="text-sm font-semibold text-primary mb-2">
          {{ t("studio.title") }}
        </p>
        <h1 class="text-3xl md:text-4xl font-bold text-text-primary mb-3 tracking-tight">
          {{ t("studio.hello", { name: author.auteurName }) }}
        </h1>
        <p class="text-text-secondary text-lg">{{ t("studio.intro") }}</p>
        <p v-if="expiresSoon" class="mt-3 text-sm text-text-secondary">
          {{ t("studio.linkExpiresSoon", { date: expiresSoon }) }}
        </p>
      </div>

      <div
        v-if="draftsMissing && editing === undefined"
        class="card p-4 mb-8 flex flex-wrap items-center gap-3"
        role="status"
      >
        <AppIcon name="alert-triangle" :size="18" class="shrink-0 text-text-secondary" />
        <p class="flex-1 min-w-48 text-sm text-text-primary">{{ t("studio.draftsMissing") }}</p>
        <button class="btn btn-soft" @click="reload">{{ t("common.retry") }}</button>
      </div>

      <!-- The form (a new lesson, or one to change) -->
      <div v-if="editing !== undefined" class="card p-6 md:p-8 animate-[fadeIn_0.3s_ease]">
        <h2 class="text-xl font-bold text-text-primary mb-6">
          {{ editing ? t("studio.editChiour") : t("studio.addChiour") }}
        </h2>
        <StudioChiourForm
          :key="editing?.slug ?? 'new'"
          :token="token"
          :series="series"
          :category-suggestions="categorySuggestions"
          :chiour="editing"
          :preset-serie-id="formPresetSerieId"
          :preset-episode="
            formPresetSerieId && !draftsMissing ? nextEpisodeNumber(serieEpisodes) : null
          "
          @saved="onSaved"
          @cancel="closeForm"
        />
      </div>

      <!-- Page d'une série : épisodes ordonnés + réordonnancement -->
      <template v-else-if="openSerie">
        <button
          class="inline-flex items-center gap-1.5 text-sm text-text-secondary hover:text-primary mb-6"
          @click="openSerieId = null"
        >
          <AppIcon name="arrow-left" :size="14" class="rtl:rotate-180" />
          {{ t("studio.serieView.back") }}
        </button>

        <div class="flex flex-wrap items-center justify-between gap-4 mb-2">
          <h2 class="text-2xl font-bold text-text-primary flex items-center gap-2">
            {{ openSerie.name }}
          </h2>
          <button class="btn btn-primary" @click="openAdd(openSerie.id)">
            <AppIcon name="plus" :size="15" />
            {{ t("studio.serieView.addChiour") }}
          </button>
        </div>
        <p class="text-sm text-text-secondary mb-6">
          {{ t("serie.episodesCount", { count: serieEpisodes.length }, serieEpisodes.length) }}
          <template v-if="serieEpisodes.length > 1">
            · {{ t("studio.serieView.reorderHint") }}</template
          >
        </p>

        <p
          v-if="serieEpisodes.length === 0 && !draftsMissing"
          class="card p-8 text-center text-text-secondary"
        >
          {{ t("studio.serieView.empty") }}
        </p>

        <ul v-else class="space-y-2">
          <!-- Le titre occupe toute la ligne ; badge de statut et actions
               passent en dessous, pour rester lisible sur mobile. -->
          <li
            v-for="(chiour, index) in serieEpisodes"
            :key="chiour.slug"
            class="card p-3 md:p-4 flex items-start gap-3"
          >
            <!-- Réordonnancement -->
            <div class="flex flex-col gap-0.5 shrink-0">
              <button
                class="icon-btn !p-1 disabled:opacity-30"
                :disabled="index === 0 || isReordering || draftsMissing"
                :aria-label="t('studio.serieView.moveUp')"
                :title="t('studio.serieView.moveUp')"
                @click="moveEpisode(index, -1)"
              >
                <AppIcon name="chevron-up" :size="14" />
              </button>
              <button
                class="icon-btn !p-1 disabled:opacity-30"
                :disabled="index === serieEpisodes.length - 1 || isReordering || draftsMissing"
                :aria-label="t('studio.serieView.moveDown')"
                :title="t('studio.serieView.moveDown')"
                @click="moveEpisode(index, 1)"
              >
                <AppIcon name="chevron-down" :size="14" />
              </button>
            </div>

            <span
              class="flex items-center justify-center w-8 h-8 rounded-lg bg-secondary/10 text-secondary font-bold text-sm shrink-0"
            >
              {{ chiour.episode ?? "?" }}
            </span>

            <div class="flex-1 min-w-0">
              <StudioChiourSummary
                :chiour="chiour"
                :deleting="deletingSlug === chiour.slug"
                @edit="openEdit(chiour)"
                @remove="removeChiour(chiour)"
              />
            </div>
          </li>
        </ul>
      </template>

      <!-- Accueil du studio -->
      <template v-else>
        <!-- Actions principales -->
        <div class="flex flex-wrap gap-3 mb-8">
          <button class="btn btn-primary" @click="openAdd()">
            <AppIcon name="plus" :size="15" />
            {{ t("studio.addChiour") }}
          </button>
          <button class="btn btn-soft" @click="addingSerie = !addingSerie">
            <AppIcon name="book-open" :size="15" />
            {{ t("studio.addSerie") }}
          </button>
        </div>

        <!-- Mini-formulaire de création de série -->
        <form
          v-if="addingSerie"
          class="card p-4 mb-8 flex flex-col sm:flex-row gap-3 animate-[fadeIn_0.3s_ease]"
          @submit.prevent="createSerie"
        >
          <input
            v-model="serieName"
            type="text"
            :placeholder="t('studio.form.newSerieName')"
            required
            class="field flex-1"
          />
          <button type="submit" class="btn btn-primary" :disabled="isCreatingSerie">
            <AppIcon v-if="isCreatingSerie" name="spinner" :size="15" class="animate-spin" />
            {{ t("studio.createSerie") }}
          </button>
        </form>

        <!-- Vos séries : cartes cliquables -->
        <section v-if="series.length" class="mb-10">
          <h2 class="text-xl font-bold text-text-primary mb-4">{{ t("studio.yourSeries") }}</h2>
          <ul class="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <li v-for="serie in series" :key="serie.id">
              <button
                class="card card-hover p-4 flex items-center gap-3 w-full text-left"
                @click="openSerieId = serie.id"
              >
                <div class="min-w-0 flex-1">
                  <p class="font-semibold text-text-primary truncate">{{ serie.name }}</p>
                  <p class="text-sm text-text-secondary">
                    {{
                      t(
                        "serie.episodesCount",
                        { count: episodeCountBySerie.get(serie.id) ?? 0 },
                        episodeCountBySerie.get(serie.id) ?? 0,
                      )
                    }}
                  </p>
                </div>
              </button>
            </li>
          </ul>
          <p class="text-xs text-text-secondary/70 mt-2">{{ t("studio.seriesHint") }}</p>
        </section>

        <!-- Chiourim hors série -->
        <section>
          <h2 class="text-xl font-bold text-text-primary mb-5">
            {{ series.length ? t("studio.outOfSerie") : t("studio.yourChiourim") }}
          </h2>

          <p
            v-if="horsSerie.length === 0 && !draftsMissing"
            class="card p-8 text-center text-text-secondary"
          >
            {{ series.length ? t("studio.outOfSerieEmpty") : t("studio.empty") }}
          </p>

          <ul v-else class="space-y-3">
            <!-- Même disposition que la page série : titre pleine largeur,
                 statut et actions en dessous (lisible sur mobile). -->
            <li
              v-for="chiour in horsSerie.slice(0, shown)"
              :key="chiour.slug"
              class="card p-4 md:p-5"
            >
              <StudioChiourSummary
                :chiour="chiour"
                :deleting="deletingSlug === chiour.slug"
                @edit="openEdit(chiour)"
                @remove="removeChiour(chiour)"
              />
            </li>
          </ul>
          <div v-if="horsSerie.length > shown" class="mt-4 text-center">
            <button class="btn btn-soft" @click="shown += PAGE">
              {{ t("chiourim.showMore") }}
            </button>
          </div>
        </section>
      </template>
    </template>
  </main>
</template>
