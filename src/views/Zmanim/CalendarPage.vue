<script setup lang="ts">
// Page « Calendrier des fêtes » : une année hébraïque de fêtes et de jeûnes,
// avec leurs dates et, pour celles où le travail est interdit, l'heure
// d'entrée et l'heure de sortie.
//
// Comme la page des horaires, tout est calculé sur l'appareil (voir
// zmanimService) : les flèches parcourent les années sans rien charger, et la
// page continue de servir sans connexion.
import { computed, defineAsyncComponent, nextTick, onMounted, ref, watch } from "vue";
import type { HDate } from "@hebcal/core";
import { useRoute, useRouter } from "vue-router";
import { useI18n } from "vue-i18n";
import { localeMessagesReady } from "../../i18n";
import { analyticsService } from "../../services/analyticsService";
import { seoService } from "../../services/seoService";
import { SITE_URL } from "../../config/site";
import { useZmanimLocation } from "../../composables/useZmanimLocation";
import { useZmanimPlaceLabel } from "../../composables/useZmanimPlaceLabel";
import {
  formatCivilDay,
  formatHebrewDate,
  formatHebrewRangeStart,
  formatZmanTime,
  hebrewDayOf,
  isIsraelPlace,
  yearCalendar,
  type CalendarEntry,
} from "../../services/zmanimService";
import { describeLightingRule } from "../../services/zmanimRules";
import { useHebrewOccasions } from "../../composables/useHebrewOccasions";
import {
  occasionDateIn,
  type HebrewOccasion,
  type OccasionKind,
} from "../../services/hebrewOccasions";
import OccasionsModal from "./OccasionsModal.vue";
import WeekParasha from "./WeekParasha.vue";
import FeatureTour, { type TourStep } from "../../components/FeatureTour.vue";
import { tipsOffered } from "../../composables/useFeatureTips";
import type { IconName } from "../../components/icons/registry";
import { revealFromOrigin } from "../../composables/useRevealOrigin";
import { dateTimeFormat } from "../../services/intlCache";
import {
  festivalEntryKey,
  findFestivalBySlug,
  type SeoFestival,
} from "../../content/zmanimFestivals";
import { festivalLinks } from "../../content/festivalLinks";
import { festivalShortDates } from "../../content/festivalDates";
import { isSectionPath, localeOfPath, sectionPath, type SeoLocale } from "../../content/seoLocales";
import AppIcon from "../../components/icons/AppIcon.vue";
import PageTabs from "../../components/PageTabs.vue";
import AppDownloadButton from "../../components/AppDownloadButton.vue";
import { zmanimTabs } from "../../config/pageTabs";
import { isNativeApp } from "../../composables/useNativeApp";
import { useLocalePath } from "../../composables/useLocalePath";

// Le convertisseur ne se charge qu'à la première ouverture : pour nommer la
// paracha d'une bar-mitsvah, il tire le catalogue des textes, dont la page n'a
// pas besoin pour s'afficher.
const DateConverterModal = defineAsyncComponent(() => import("./DateConverterModal.vue"));

/** Les pages traduites suivent l'espace de langue de l'URL ouverte. */
const { localePath } = useLocalePath();

/** Les deux onglets de l'app : les horaires du jour, le calendrier de l'année. */
const tabs = computed(() => zmanimTabs(localePath));

const { t, locale } = useI18n();
const { place } = useZmanimLocation();
const placeLabel = useZmanimPlaceLabel(place);

const now = ref(new Date());
const todayHd = computed(() => hebrewDayOf(place.value, now.value));
const today = computed(() => todayHd.value.abs());

/**
 * L'année courante et ses fêtes. Le calcul est le plus lourd de la page (tout
 * le calendrier hébraïque de l'année, plus une entrée et une sortie par Yom
 * Tov) : il ne se fait qu'une fois, et sert à la fois à choisir l'année qui
 * s'ouvre et à la rendre.
 */
const currentYear = computed(() => todayHd.value.getFullYear());
const currentEntries = computed(() => yearCalendar(place.value, currentYear.value, locale.value));

/**
 * L'année ouverte : celle où l'on est, sauf dans les derniers jours d'Eloul,
 * où toutes ses fêtes sont passées. On ouvre alors sur la suivante : la page
 * sert à voir ce qui vient.
 */
const openingYear = computed(() =>
  currentEntries.value.some((entry) => entry.last.abs() >= today.value)
    ? currentYear.value
    : currentYear.value + 1,
);

/** Décalage en années par rapport à celle qui s'ouvre. */
const yearOffset = ref(0);
const year = computed(() => openingYear.value + yearOffset.value);

const entries = computed(() =>
  year.value === currentYear.value
    ? currentEntries.value
    : yearCalendar(place.value, year.value, locale.value),
);

/**
 * Les dates personnelles de l'année affichée, mêlées aux fêtes.
 *
 * Elles ne viennent pas du calendrier hébraïque mais de l'utilisateur (voir
 * useHebrewOccasions) : un anniversaire, un leilouy nichmat. Elles se lisent
 * au même endroit que les fêtes, parce que c'est la même question, « qu'est-ce
 * qui vient cette année ».
 *
 * Le site les porte comme l'app : elles suivent le compte, et se posent donc
 * aussi bien depuis un navigateur. Seul le rappel reste l'affaire du
 * téléphone, qui est le seul à pouvoir le faire sonner.
 */
const { occasions } = useHebrewOccasions();
const occasionsOpen = ref(false);

/** The parashah cycle of the place, for the week a personal date falls in. */
const inIsrael = computed(() => isIsraelPlace(place.value));

/**
 * « Mes dates » est le bouton le plus touché des pages du calendrier, et la
 * fenêtre n'envoyait rien (docs/audit-usage-posthog-2026-10.md, 5.8).
 * `occasions_count` : combien de dates la personne a déjà inscrites.
 */
function openOccasions(source: "calendar_button" | "calendar_row"): void {
  occasionsOpen.value = true;
  analyticsService.capture("occasions_opened", {
    source,
    occasions_count: occasions.value.length,
  });
}

/**
 * Le convertisseur de dates : une date hébraïque en date civile, l'inverse,
 * et le jour d'une bar-mitsvah. Monté à la première ouverture, puis gardé,
 * pour que la fenêtre se referme en fondu et retrouve ce qu'on y avait réglé.
 */
const converterOpen = ref(false);
const converterLoaded = ref(false);

function openConverter(): void {
  converterLoaded.value = true;
  converterOpen.value = true;
  analyticsService.capture("date_converter_opened", { source: "calendar_button" });
}

/**
 * L'astuce du calendrier (voir FeatureTour) : ses propres dates. Le bouton
 * se voit, mais peu de gens savent ce qu'une date posée là fait ensuite
 * (elle revient sur l'accueil la semaine venue, et l'app la rappelle).
 */
const occasionsButton = ref<HTMLElement | null>(null);

const occasionsTip = computed<TourStep[]>(() => [
  {
    key: "occasions",
    title: t("tips.calendar.occasions.title"),
    text: t("tips.calendar.occasions.text"),
    target: () => occasionsButton.value,
    radius: 9999,
  },
]);

const KIND_ICONS: Record<OccasionKind, IconName> = {
  yahrzeit: "candle",
  birthday: "cake",
  other: "calendar",
};

/** Une ligne du calendrier : une fête de l'année, ou une date personnelle. */
type CalendarRow =
  | { key: string; abs: number; entry: CalendarEntry; occasion?: undefined }
  | { key: string; abs: number; entry?: undefined; occasion: HebrewOccasion; date: HDate };

const rows = computed<CalendarRow[]>(() => {
  const festivals: CalendarRow[] = entries.value.map((entry) => ({
    key: entry.key,
    abs: entry.first.abs(),
    entry,
  }));
  const personal: CalendarRow[] = occasions.value.map((occasion) => {
    const date = occasionDateIn(occasion, year.value);
    return { key: `occasion-${occasion.id}`, abs: date.abs(), occasion, date };
  });
  const all = [...festivals, ...personal].sort((a, b) => a.abs - b.abs);
  // Ce qui est passé descend en bas de la liste, dans son ordre : on lit
  // d'abord ce qui vient.
  const past = all.filter(isPastRow);
  return [...all.filter((row) => !isPastRow(row)), ...past];
});

/** « jeudi 3 décembre 2026 », le jour civil d'une date personnelle. */
function civilOf(date: HDate): string {
  return formatCivilDay(date.greg(), locale.value);
}

/**
 * La première fête qui n'est pas encore passée : celle qu'on cherche du
 * regard. Elle n'a de sens que sur l'année qui s'ouvre : dans une année à
 * venir, tout est « pas encore passé », et la première entrée n'est pas pour
 * autant la prochaine fête.
 */
const nextKey = computed(() =>
  year.value === openingYear.value
    ? (entries.value.find((entry) => entry.last.abs() >= today.value)?.key ?? null)
    : null,
);
/**
 * Ce qui est derrière nous s'efface : le dernier jour d'une fête pour un bloc,
 * le jour lui-même pour une date personnelle.
 */
const isPastDay = (abs: number) => abs < today.value;
const isPastRow = (row: CalendarRow): boolean =>
  isPastDay(row.entry ? row.entry.last.abs() : row.abs);

/**
 * Ce qu'on vient chercher : la prochaine fête, et celle que l'adresse ouvre.
 *
 * Sa carte prend la couleur du thème, pleine, et son texte passe à la
 * couleur qui s'écrit dessus.
 * Elle a porté un cadre et un fond teintés, tous deux en transparence, et ni
 * l'un ni l'autre ne la désignait : un cadre de plus dans une liste qui n'est
 * faite que de cadres passe inaperçu, et un fond à quelques pour cent de la
 * couleur ne se détache pas du beige. Une carte pleine, elle, se voit d'un
 * bout à l'autre de la page.
 *
 * Le texte posé sur la teinte (`on-brand` : le brun sur l'orange clair, le
 * blanc sur une teinte de fête) y descend en trois tons, comme sur le
 * bandeau du profil : le nom et les heures à plein, les dates et les
 * intitulés en dessous, la date hébraïque plus bas encore. Sans quoi tout se
 * vaudrait et la carte ne se lirait plus.
 */
const isAhead = (key: string): boolean => key === nextKey.value || key === festivalKey.value;

/** Le fond de la carte. */
const surface = (key: string): string => (isAhead(key) ? "bg-brand" : "");
/** Le nom de la fête, et ses heures. */
const ink = (key: string): string => (isAhead(key) ? "text-on-brand" : "text-text-primary");
/** Ce qui les accompagne : les dates civiles, les intitulés des heures. */
const subInk = (key: string): string => (isAhead(key) ? "text-on-brand/85" : "text-text-secondary");
/** La date hébraïque, d'un ton plus bas. */
const fadedInk = (key: string): string =>
  isAhead(key) ? "text-on-brand/70" : "text-text-secondary/80";
/** Le filet qui sépare les heures des dates sur un téléphone. */
const divider = (key: string): string => (isAhead(key) ? "border-on-brand/25" : "border-line");

/** « Chabbat Roch Hachana » : le Chabbat qui prolonge une fête est du même bloc. */
function title(entry: CalendarEntry): string {
  if (!entry.period?.shabbat) return entry.name;
  return `${t("zmanim.shabbat.title")} ${entry.name}`;
}

const clock = (date: Date) => formatZmanTime(date, place.value.tzid, locale.value);

/** « jeudi 22 avril 2027 », ou « du jeudi 22 au vendredi 23 avril 2027 ». */
function civilRange(entry: CalendarEntry): string {
  const from = entry.first.greg();
  const to = entry.last.greg();
  if (entry.first.abs() === entry.last.abs()) return formatCivilDay(from, locale.value);
  const short = dateTimeFormat(locale.value, { weekday: "long", day: "numeric" });
  return t("calendar.range", { from: short.format(from), to: formatCivilDay(to, locale.value) });
}

/** « 15 Nissan 5787 », ou « du 15 au 16 Nissan 5787 » sur plusieurs jours. */
function hebrewRange(entry: CalendarEntry): string {
  const last = formatHebrewDate(entry.last, locale.value);
  if (entry.first.abs() === entry.last.abs()) return last;
  const first = formatHebrewRangeStart(entry.first, entry.last, locale.value);
  return t("calendar.range", { from: first, to: last });
}

/** Racine de la page : cible du dévoilement circulaire (bouton rond natif). */
const root = ref<HTMLElement | null>(null);

// ---- /calendrier/:fete : la page d'une fête ------------------------------
//
// Même page, ouverte sur une fête : l'année affichée devient celle de sa
// prochaine occurrence, et son cadre est mis en avant. Les crawlers, eux,
// reçoivent une page prérendue qui porte ses dates sur plusieurs années
// (voir src/content/zmanimSeoPages.ts).

const route = useRoute();
const router = useRouter();

/** La fête demandée par l'URL, ou null sur /calendrier. */
const festival = ref<SeoFestival | null>(null);

/** L'entrée mise en avant : la prochaine occurrence de la fête demandée. */
const festivalKey = computed(() => {
  const wanted = festival.value;
  if (!wanted) return null;
  return festivalEntryKey(entries.value, wanted, calendarLocale.value, today.value);
});

/**
 * L'année civile de l'occurrence mise en avant, celle du titre (« Roch Hachana
 * 2026 ») : la même que porte la page prérendue (zmanimSeoPages), qui date
 * son titre de la première occurrence à venir.
 */
const festivalEntry = computed(() => {
  const key = festivalKey.value;
  return key ? (entries.value.find((e) => e.key === key) ?? null) : null;
});
const festivalYear = computed(() =>
  festivalEntry.value ? festivalEntry.value.first.greg().getFullYear() : new Date().getFullYear(),
);
/**
 * Les dates courtes de cette occurrence (« 10-11 octobre »), celles que le
 * prérendu met dans le titre. Vide tant que l'occurrence n'est pas calculée :
 * le titre retombe alors sur sa forme sans dates.
 */
const festivalDates = computed(() => {
  const entry = festivalEntry.value;
  if (!entry) return "";
  return festivalShortDates(entry.first.greg(), entry.last.greg(), calendarLocale.value);
});

/**
 * La langue dans laquelle le calendrier est calculé : celle de l'interface,
 * ramenée aux trois langues du site. C'est elle qui nomme les fêtes, donc elle
 * qui sert à reconnaître celle de l'URL.
 */
const calendarLocale = computed<SeoLocale>(() => {
  const code = locale.value as string;
  return code === "en" || code === "he" ? code : "fr";
});

/** Le titre et le canonique : /calendrier, ou /calendrier/<fete>. */
function applyMeta(): void {
  const wanted = festival.value;
  // Chaque fête a une adresse par langue : le canonique suit celle de la page
  // ouverte, et le nom affiché suit la langue de l'interface.
  const pathLocale = localeOfPath(route.path);
  const url = `${SITE_URL}${
    wanted
      ? sectionPath("calendrier", pathLocale, wanted.slugs[pathLocale])
      : sectionPath("calendrier", pathLocale)
  }`;
  const label = wanted?.labels[calendarLocale.value] ?? "";
  seoService.setMeta({
    title: wanted
      ? festivalDates.value
        ? t("seo.festivalTitle", {
            festival: label,
            year: festivalYear.value,
            dates: festivalDates.value,
          })
        : t("seo.festivalTitleUndated", { festival: label, year: festivalYear.value })
      : t("seo.calendarTitle"),
    description: wanted
      ? festivalDates.value
        ? t("seo.festivalDescription", {
            festival: label,
            year: festivalYear.value,
            dates: festivalDates.value,
          })
        : t("seo.festivalDescriptionUndated", { festival: label })
      : t("seo.calendarDescription"),
    canonical: url,
    og: { url },
  });
}

/**
 * Applique la fête de l'URL : on avance d'année en année jusqu'à celle qui la
 * porte (jamais plus d'une, une fête tombant une fois par an, mais l'année en
 * cours peut l'avoir déjà passée), puis on amène son cadre à l'écran. Un slug
 * inconnu ramène au calendrier plutôt que d'afficher une page vide.
 */
async function applyRouteFestival(): Promise<void> {
  const raw = route.params.fete;
  const slug = typeof raw === "string" ? raw.toLowerCase() : "";
  if (!slug) {
    festival.value = null;
    applyMeta();
    return;
  }
  const found = findFestivalBySlug(slug);
  if (!found) {
    void router.replace(sectionPath("calendrier", localeOfPath(route.path)));
    return;
  }
  // Slug d'une autre langue (le sélecteur de langue traduit la section, pas
  // le slug de la fête) : on rétablit l'adresse canonique de cet espace, pour
  // que l'URL partagée soit celle que le prérendu et les hreflang déclarent.
  const pathLocale = localeOfPath(route.path);
  if (slug !== found.slugs[pathLocale]) {
    void router.replace(sectionPath("calendrier", pathLocale, found.slugs[pathLocale]));
    return;
  }
  festival.value = found;
  yearOffset.value = 0;
  for (let step = 0; step < 2 && !festivalKey.value; step++) yearOffset.value += 1;
  applyMeta();
  await nextTick();
  const key = festivalKey.value;
  if (!key) return;
  root.value
    ?.querySelector(`[data-entry="${CSS.escape(key)}"]`)
    ?.scrollIntoView({ block: "center" });
}

watch(
  () => route.params.fete,
  () => {
    if (isSectionPath(route.path, "calendrier")) void applyRouteFestival();
  },
);

// Les messages en et he arrivent par import dynamique : le titre se repose
// quand ils sont là.
watch([locale, localeMessagesReady], applyMeta);

/**
 * Ce qu'on dit et ce qu'on lit le jour de la fête ouverte.
 *
 * La page prérendue portait déjà ces liens, mais Vue remplace son contenu au
 * montage : un visiteur venu d'un moteur sur /calendrier/souccot voyait le
 * calendrier de l'année et rien d'autre. Sur les 231 arrivés par la recherche
 * en trente jours, 3 % ont ouvert une seconde page. C'est ce bloc-là qui
 * manquait, du côté des gens.
 */
const goFurther = computed(() => (festival.value ? festivalLinks(festival.value.slugs.fr) : []));

/** Le slug français, clé stable de la fête, celle que porte le suivi. */
const holidaySlug = computed(() => festival.value?.slugs.fr ?? null);

function trackCta(ctaType: "internal_link" | "app_store" | "play_store", target: string): void {
  analyticsService.capture("calendar_cta_clicked", {
    holiday: holidaySlug.value,
    cta_type: ctaType,
    target,
  });
}

onMounted(() => {
  revealFromOrigin(root.value);
  void applyRouteFestival();
  analyticsService.capture("calendar_viewed", {
    // `festival` existe depuis l'origine : on ne la renomme pas. `holiday`
    // porte la même valeur, sous le nom qu'emploient les événements de
    // conversion (`calendar_cta_clicked`), pour que les deux se croisent
    // sans traitement particulier.
    festival: holidaySlug.value,
    holiday: holidaySlug.value,
  });
});
</script>

<template>
  <main ref="root" class="flex-1 mx-auto w-full max-w-3xl px-6 py-10">
    <!-- App native : le calendrier est le second onglet des horaires, et les
         onglets tiennent lieu de titre (voir PageTabs). Sur le site, rien
         au-dessus du titre : le bandeau porte déjà « Horaires », et un lien de
         retour en disait une seconde fois. -->
    <PageTabs
      v-if="isNativeApp"
      :tabs="tabs"
      event="zmanim_tab_switched"
      :label="t('zmanim.navTitle')"
    />

    <h1
      class="text-center text-2xl md:text-3xl font-bold text-text-primary tracking-tight"
      :class="isNativeApp ? 'sr-only' : ''"
    >
      {{ t("calendar.title") }}
    </h1>
    <p class="mt-2 flex items-center justify-center gap-1.5">
      <span class="font-semibold text-text-primary">{{ placeLabel }}</span>
    </p>
    <p class="mt-3 text-center text-sm text-text-secondary leading-relaxed">
      {{ t("calendar.description") }}
    </p>

    <!-- Ses propres dates : anniversaires, leilouy nichmat. Elles se posent
         ici parce qu'elles se lisent ici, au milieu des fêtes de l'année. À
         côté, le convertisseur : d'une date hébraïque à la date civile, et
         retour, la question qu'on se pose devant un calendrier. -->
    <div class="mt-4 flex flex-wrap justify-center gap-2">
      <button
        ref="occasionsButton"
        type="button"
        class="btn btn-soft"
        @click="openOccasions('calendar_button')"
      >
        <AppIcon name="calendar" :size="16" class="text-primary" />
        {{ t("occasions.open") }}
      </button>
      <button type="button" class="btn btn-soft" @click="openConverter">
        <AppIcon name="rotate" :size="16" class="text-primary" />
        {{ t("converter.open") }}
      </button>
    </div>

    <!-- Année affichée : les flèches parcourent le calendrier sans rien recharger -->
    <div class="mx-auto mt-8 flex max-w-md items-center justify-between gap-3">
      <button
        type="button"
        class="icon-btn tap-area"
        :aria-label="t('calendar.previousYear')"
        @click="yearOffset--"
      >
        <AppIcon name="chevron-left" :size="18" class="rtl:rotate-180" />
      </button>
      <p class="text-lg font-semibold text-text-primary">{{ t("calendar.year", { year }) }}</p>
      <button
        type="button"
        class="icon-btn tap-area"
        :aria-label="t('calendar.nextYear')"
        @click="yearOffset++"
      >
        <AppIcon name="chevron-right" :size="18" class="rtl:rotate-180" />
      </button>
    </div>
    <div v-if="yearOffset !== 0" class="mt-3 text-center">
      <button type="button" class="btn btn-soft" @click="yearOffset = 0">
        {{ t("calendar.backToCurrent") }}
      </button>
    </div>

    <!-- Les fêtes à la suite. Celles qui sont passées s'effacent et descendent
         en bas de la liste, la prochaine prend la couleur du thème, pleine :
         c'est elle qu'on vient chercher. -->
    <ul class="mt-6 flex flex-col gap-3">
      <li
        v-for="row in rows"
        :key="row.key"
        :data-entry="row.key"
        class="card p-4"
        :class="[isPastRow(row) ? 'opacity-55' : '', surface(row.key)]"
      >
        <!-- Une fête de l'année : son nom, ses dates, et ses heures quand le
             travail y est interdit. Sur un téléphone, les heures se rangent
             sous les dates ; côte à côte, un libellé long (« Allumage après
             la sortie du Chabbat ») prenait toute la carte et le nom de la
             fête n'avait plus que la largeur d'un mot. -->
        <div
          v-if="row.entry"
          class="flex flex-col gap-2.5 sm:flex-row sm:items-start sm:justify-between sm:gap-6"
        >
          <div class="min-w-0">
            <p class="font-semibold text-pretty" :class="ink(row.key)">{{ title(row.entry) }}</p>
            <p class="text-sm text-pretty" :class="subInk(row.key)">
              {{ civilRange(row.entry) }}
            </p>
            <p class="text-xs" :class="fadedInk(row.key)">{{ hebrewRange(row.entry) }}</p>
          </div>
          <!-- Les heures de la fête. Chacune finit sa ligne, comme sur la page
               des horaires : le regard descend la colonne des chiffres sans
               les chercher. -->
          <dl
            v-if="row.entry.period"
            class="flex flex-col gap-1 border-t pt-2.5 text-sm sm:max-w-72 sm:shrink-0 sm:border-t-0 sm:pt-0"
            :class="divider(row.key)"
          >
            <div class="flex items-baseline justify-between gap-3">
              <dt class="text-xs" :class="subInk(row.key)">{{ t("calendar.start") }}</dt>
              <dd class="shrink-0 font-semibold tabular-nums" :class="ink(row.key)">
                {{ clock(row.entry.period.start) }}
              </dd>
            </div>
            <!-- Les allumages des soirs suivants, entre l'entrée et la
                 sortie : le deuxième soir d'une fête, le vendredi pris dans
                 un bloc (voir zmanimService, RestLighting). -->
            <div
              v-for="lighting in row.entry.period.lightings"
              :key="lighting.at.getTime()"
              class="flex items-baseline justify-between gap-3"
            >
              <dt class="text-xs" :class="subInk(row.key)">
                {{ describeLightingRule(lighting.rule, t) }}
              </dt>
              <dd class="shrink-0 font-semibold tabular-nums" :class="ink(row.key)">
                {{ clock(lighting.at) }}
              </dd>
            </div>
            <div v-if="row.entry.period.end" class="flex items-baseline justify-between gap-3">
              <dt class="text-xs" :class="subInk(row.key)">{{ t("calendar.end") }}</dt>
              <dd class="shrink-0 font-semibold tabular-nums" :class="ink(row.key)">
                {{ clock(row.entry.period.end) }}
              </dd>
            </div>
          </dl>
        </div>

        <!-- Une date à soi : la toucher rouvre son réglage, là où on l'a
             posée. L'icône dit ce qu'elle commémore, sans l'écrire. -->
        <button
          v-else
          type="button"
          class="ph-sensitive flex w-full items-start gap-2.5 text-start"
          :aria-labelledby="`edit-${row.occasion.id}-${row.date.abs()}`"
          @click="openOccasions('calendar_row')"
        >
          <span :id="`edit-${row.occasion.id}-${row.date.abs()}`" hidden data-ph-mask>
            {{ t("occasions.editAria", { name: row.occasion.name }) }}
          </span>
          <AppIcon
            :name="KIND_ICONS[row.occasion.kind]"
            :size="17"
            class="mt-0.5 shrink-0 text-primary"
          />
          <span class="min-w-0">
            <span class="block font-semibold text-text-primary" data-ph-mask>{{
              row.occasion.name
            }}</span>
            <span class="block text-sm text-text-secondary">{{ civilOf(row.date) }}</span>
            <span class="block text-xs text-text-secondary/80">
              {{ formatHebrewDate(row.date, locale) }}
            </span>
            <WeekParasha
              tag="span"
              :date="row.date"
              :il="inIsrael"
              :links="false"
              class="mt-0.5 block text-xs text-text-secondary/80"
            />
          </span>
        </button>
      </li>
    </ul>

    <!-- A festival opened from a search engine: what is said and read that
         day, then the app. Without this block the page led nowhere. The
         website only: in the app the page ends with the festival, without
         links to other pages under it. -->
    <section v-if="goFurther.length && !isNativeApp" class="card mt-8 p-5">
      <h2 class="font-semibold text-text-primary">{{ t("calendar.goFurther") }}</h2>
      <ul class="mt-3 flex flex-col gap-2">
        <li v-for="link in goFurther" :key="link.id">
          <RouterLink
            class="text-primary underline-offset-2 hover:underline"
            :to="link.path(calendarLocale)"
            @click="trackCta('internal_link', link.path(calendarLocale))"
          >
            {{ link.labels[calendarLocale] }}
          </RouterLink>
        </li>
      </ul>
      <!-- Le site seul : dans l'app, elle est déjà là (voir AppDownloadButton). -->
      <div class="mt-5 border-t border-line pt-4">
        <AppDownloadButton
          source="calendar_festival"
          @download="(store) => trackCta(store === 'apple' ? 'app_store' : 'play_store', store)"
        />
      </div>
    </section>

    <p class="mt-5 border-t border-line pt-3 text-xs text-text-secondary leading-relaxed">
      {{ t("zmanim.disclaimer") }}
    </p>

    <OccasionsModal v-model:show="occasionsOpen" :today="todayHd" :place="place" />
    <DateConverterModal
      v-if="converterLoaded"
      :open="converterOpen"
      :today="todayHd"
      :place="place"
      @close="converterOpen = false"
    />

    <!-- L'astuce des dates à soi, une fois (occasionsTip). -->
    <FeatureTour v-if="tipsOffered" tip="calendar-occasions" :steps="occasionsTip" />
  </main>
</template>
