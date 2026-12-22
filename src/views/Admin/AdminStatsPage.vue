<script setup lang="ts">
import { computed, onMounted, ref } from "vue";
import { useI18n } from "vue-i18n";
import AdminChart from "../../components/admin/AdminChart.vue";
import AdminEmpty from "../../components/admin/AdminEmpty.vue";
import AdminSectionHeader from "../../components/admin/AdminSectionHeader.vue";
import AdminSkeleton from "../../components/admin/AdminSkeleton.vue";
import AdminStatus from "../../components/admin/AdminStatus.vue";
import AppIcon from "../../components/icons/AppIcon.vue";
import { adminService } from "../../services/adminService";
import { formatAgo, formatCount } from "../../services/adminFormat";
import {
  activeDevices,
  allReviews,
  dailyPeople,
  downloadsIn,
  downloadTrend,
  PLATFORMS,
  STORES,
  topCountries,
  weeklyDownloads,
  type AdminStats,
  type Platform,
  type Store,
} from "../../services/adminStats";
import { dateTimeFormat, numberFormat } from "../../services/intlCache";

/**
 * The figures of the app in one place: downloads of both stores since the
 * launch, people who open it, ratings and reviews. Read once a day by the CI
 * (docs/statistiques.md); a source that fails or was never set up says so
 * here rather than showing a zero that would read as a fact.
 */
const { t } = useI18n();

const stats = ref<AdminStats | null>(null);
const failed = ref(false);

onMounted(async () => {
  try {
    stats.value = await adminService.getStats();
  } catch (error) {
    console.error("Erreur lors du chargement des statistiques:", error);
    failed.value = true;
  }
});

const COLORS: Record<Platform, string> = {
  ios: "var(--chart-ios)",
  android: "var(--chart-android)",
  web: "var(--chart-web)",
};
const seriesOf = <K extends Platform>(ids: K[]) =>
  ids.map((id) => ({ id, label: t(`admin.stats.platforms.${id}`), color: COLORS[id] }));
const storeSeries = computed(() => seriesOf(STORES));
const platformSeries = computed(() => seriesOf(PLATFORMS));

/** Not read yet: a zero would read as a fact. */
const UNKNOWN = "?";
const percent = (value: number) =>
  numberFormat("fr", { style: "percent", signDisplay: "exceptZero" }).format(value);

/** « +12 % sur les 30 jours d'avant », or nothing when there is no before. */
const change = (current: number, previous: number) =>
  previous > 0 ? t("admin.stats.change", { change: percent(current / previous - 1) }) : "";

const known = (store: Store) => (stats.value?.[store].updatedAt ?? 0) > 0;

interface Tile {
  label: string;
  value: string;
  details: string[];
}

const tiles = computed<Tile[]>(() => {
  const s = stats.value;
  if (!s) return [];
  const stores = STORES.filter(known);
  const byStore = (count: (store: Store) => number) =>
    STORES.map(
      (store) =>
        `${t(`admin.stats.platforms.${store}`)} : ${known(store) ? formatCount(count(store)) : UNKNOWN}`,
    );
  const trends = stores.map((store) => downloadTrend(s[store].days));
  const current = trends.reduce((n, trend) => n + trend.current, 0);
  const previous = trends.reduce((n, trend) => n + trend.previous, 0);
  const devices = activeDevices(s.android);
  const people = s.usage.last30.all;
  return [
    {
      label: t("admin.stats.tiles.total"),
      value: stores.length
        ? formatCount(stores.reduce((n, store) => n + downloadsIn(s[store].days), 0))
        : UNKNOWN,
      details: byStore((store) => downloadsIn(s[store].days)),
    },
    {
      label: t("admin.stats.tiles.month"),
      value: stores.length ? formatCount(current) : UNKNOWN,
      details: [change(current, previous)],
    },
    {
      label: t("admin.stats.tiles.people"),
      value: people === undefined ? UNKNOWN : formatCount(people),
      details: [
        change(people ?? 0, s.usage.previous30.all ?? 0),
        PLATFORMS.filter((p) => s.usage.last30[p] !== undefined)
          .map((p) => `${t(`admin.stats.platforms.${p}`)} ${formatCount(s.usage.last30[p]!)}`)
          .join(" · "),
      ],
    },
    {
      label: t("admin.stats.tiles.devices"),
      value: devices === null ? UNKNOWN : formatCount(devices),
      details: [t("admin.stats.devicesHint")],
    },
  ].map((tile) => ({ ...tile, details: tile.details.filter(Boolean) }));
});

/** Half a year of weeks: enough to see a trend, few enough to read. */
const weeks = computed(() => (stats.value ? weeklyDownloads(stats.value).slice(-26) : []));
const people = computed(() => (stats.value ? dailyPeople(stats.value.usage) : []));
const countries = computed(() => (stats.value ? topCountries(stats.value) : []));
const reviews = computed(() => (stats.value ? allReviews(stats.value) : []));
const shownReviews = ref(10);

const shortDay = (day: string) =>
  dateTimeFormat("fr", { day: "numeric", month: "short", timeZone: "UTC" }).format(new Date(day));
const weekLabel = (day: string) => t("admin.stats.weekOf", { day: shortDay(day) });

const countryNames = new Intl.DisplayNames("fr", { type: "region" });
function countryName(code: string | null): string {
  if (code === null) return t("admin.stats.otherCountries");
  return /^[A-Z]{2}$/.test(code)
    ? (countryNames.of(code) ?? code)
    : t("admin.stats.unknownCountry");
}

const rating = (value: number) =>
  numberFormat("fr", { minimumFractionDigits: 1, maximumFractionDigits: 2 }).format(value);

/** What each source says of itself: up to date, failing, or not set up yet. */
const sources = computed(() => {
  const s = stats.value;
  if (!s) return [];
  return [
    { id: "ios", ...s.ios },
    { id: "android", ...s.android },
    { id: "usage", ...s.usage },
    { id: "reviewsIos", ...s.reviews.ios },
    { id: "reviewsAndroid", ...s.reviews.android },
  ].map(({ id, updatedAt, error }) => ({
    id,
    error,
    updatedAt,
    label: t(`admin.stats.sources.${id}`),
    state: updatedAt
      ? t("admin.stats.readOn", { when: formatAgo(new Date(updatedAt), t) })
      : t("admin.stats.neverRead"),
  }));
});
const nothingYet = computed(() => sources.value.every((s) => !s.error && !s.updatedAt));
</script>

<template>
  <p v-if="failed" class="card p-8 text-center text-text-secondary">{{ t("admin.error") }}</p>
  <AdminSkeleton v-else-if="!stats" />

  <div v-else class="stats animate-[fadeIn_0.3s_ease]">
    <AdminSectionHeader :title="t('admin.nav.stats')" :description="t('admin.stats.description')" />

    <AdminEmpty v-if="nothingYet" icon="hourglass" :message="t('admin.stats.nothingYet')" />

    <div v-else class="space-y-6">
      <div class="grid grid-cols-2 gap-3 lg:grid-cols-4 md:gap-4">
        <div v-for="tile in tiles" :key="tile.label" class="card flex flex-col gap-1 p-4 md:p-5">
          <span class="text-sm font-semibold text-text-secondary">{{ tile.label }}</span>
          <span class="font-display text-3xl font-bold tabular-nums text-text-primary md:text-4xl">
            {{ tile.value }}
          </span>
          <span v-for="detail in tile.details" :key="detail" class="text-xs text-text-secondary">
            {{ detail }}
          </span>
        </div>
      </div>

      <section v-if="weeks.length" class="card p-4 md:p-5">
        <h3 class="mb-3 text-lg font-bold text-text-primary">
          {{ t("admin.stats.weeklyTitle") }}
        </h3>
        <AdminChart
          kind="columns"
          :points="weeks"
          :series="storeSeries"
          :point-label="weekLabel"
          :tick-label="shortDay"
          :label="t('admin.stats.weeklyTitle')"
        />
      </section>

      <section v-if="people.length" class="card p-4 md:p-5">
        <h3 class="text-lg font-bold text-text-primary">{{ t("admin.stats.peopleTitle") }}</h3>
        <p class="mb-3 text-sm text-text-secondary">{{ t("admin.stats.peopleHint") }}</p>
        <AdminChart
          kind="lines"
          :points="people"
          :series="platformSeries"
          :point-label="shortDay"
          :tick-label="shortDay"
          :label="t('admin.stats.peopleTitle')"
        />
      </section>

      <div class="grid items-start gap-6 lg:grid-cols-5">
        <section v-if="countries.length" class="card p-4 md:p-5 lg:col-span-2">
          <h3 class="mb-3 text-lg font-bold text-text-primary">
            {{ t("admin.stats.countriesTitle") }}
          </h3>
          <ul class="space-y-3">
            <li v-for="row in countries" :key="row.code ?? 'other'">
              <p class="flex justify-between gap-3 text-sm">
                <span class="text-text-primary">{{ countryName(row.code) }}</span>
                <span class="tabular-nums text-text-secondary">
                  {{ t("admin.stats.countryDetail", { ios: row.ios, android: row.android }) }}
                  <strong class="ml-2 text-text-primary">{{ formatCount(row.total) }}</strong>
                </span>
              </p>
              <div class="mt-1 flex h-2 gap-0.5">
                <span
                  v-for="store in STORES.filter((id) => row[id] > 0)"
                  :key="store"
                  class="rounded-sm"
                  :style="{
                    width: `${(row[store] / countries[0].total) * 100}%`,
                    backgroundColor: COLORS[store],
                  }"
                ></span>
              </div>
            </li>
          </ul>
        </section>

        <section class="card p-4 md:p-5 lg:col-span-3">
          <h3 class="mb-3 text-lg font-bold text-text-primary">
            {{ t("admin.stats.reviewsTitle") }}
          </h3>
          <p
            v-for="store in STORES.filter((id) => stats!.reviews[id].rating)"
            :key="store"
            class="text-sm text-text-secondary"
          >
            {{ t(`admin.stats.stores.${store}`) }} :
            <strong class="text-text-primary">
              {{ rating(stats.reviews[store].rating!.average) }} / 5
            </strong>
            <template v-if="stats.reviews[store].rating!.count">
              {{
                t(
                  "admin.stats.ratingCount",
                  { n: stats.reviews[store].rating!.count },
                  stats.reviews[store].rating!.count!,
                )
              }}
            </template>
          </p>
          <p v-if="!reviews.length" class="mt-3 text-sm text-text-secondary">
            {{ t("admin.stats.noReviews") }}
          </p>
          <ul v-else class="mt-3 divide-y divide-line">
            <li v-for="review in reviews.slice(0, shownReviews)" :key="review.id" class="py-3">
              <p class="flex flex-wrap items-center gap-2 text-sm text-text-secondary">
                <strong class="text-text-primary">{{ review.rating }} / 5</strong>
                {{ review.author }} · {{ t(`admin.stats.stores.${review.store}`) }} ·
                {{ formatAgo(new Date(review.at), t) }}
                <AdminStatus v-if="review.reply" tone="success" :label="t('admin.stats.replied')" />
              </p>
              <p v-if="review.title" class="mt-1 font-semibold text-text-primary" dir="auto">
                {{ review.title }}
              </p>
              <p class="mt-1 whitespace-pre-line break-words text-text-primary" dir="auto">
                {{ review.text }}
              </p>
            </li>
          </ul>
          <button
            v-if="reviews.length > shownReviews"
            type="button"
            class="btn btn-soft btn-sm mt-2"
            @click="shownReviews += 10"
          >
            {{ t("admin.showMore", { n: Math.min(10, reviews.length - shownReviews) }) }}
          </button>
          <p class="mt-4 flex flex-wrap gap-2">
            <a
              href="https://appstoreconnect.apple.com/apps/6798778029/distribution/activity/ios/ratingsResponses"
              target="_blank"
              rel="noopener"
              class="btn btn-soft btn-sm"
            >
              {{ t("admin.stats.answerOn", { store: t("admin.stats.stores.ios") }) }}
              <AppIcon name="external-link" :size="12" />
            </a>
            <a
              href="https://play.google.com/console/developers/app/4972487680990946890/user-feedback/reviews"
              target="_blank"
              rel="noopener"
              class="btn btn-soft btn-sm"
            >
              {{ t("admin.stats.answerOn", { store: t("admin.stats.stores.android") }) }}
              <AppIcon name="external-link" :size="12" />
            </a>
          </p>
        </section>
      </div>
    </div>

    <section class="mt-8 text-sm text-text-secondary">
      <h3 class="mb-2 font-semibold">{{ t("admin.stats.sourcesTitle") }}</h3>
      <ul class="space-y-1">
        <li v-for="s in sources" :key="s.id" class="flex flex-wrap items-center gap-2">
          {{ s.label }} : {{ s.state }}
          <AdminStatus v-if="s.error" tone="danger" :label="t('admin.stats.sourceFailed')" />
          <span v-if="s.error" class="w-full break-words text-xs">{{ s.error }}</span>
        </li>
      </ul>
    </section>
  </div>
</template>

<style scoped>
/* One color per platform on every chart, checked for color blindness and
   contrast on the light and dark surfaces (docs/design.md). */
.stats {
  --chart-ios: #328cdc;
  --chart-android: #d46d01;
  --chart-web: #7c5cc4;
}
.dark .stats {
  --chart-web: #8f72d8;
}
</style>
