<script setup lang="ts">
import { computed } from "vue";
import { useI18n } from "vue-i18n";
import AppIcon from "../icons/AppIcon.vue";
import { dateTimeFormat } from "../../services/intlCache";
import {
  ANNOUNCEMENT_ICONS,
  isOngoingIncident,
  isPollOpen,
  localized,
  type Announcement,
  type HomeOutcome,
} from "../../services/announcements";
import { useAnnouncements } from "../../composables/useAnnouncements";

/**
 * Une information de l'équipe, telle que l'accueil la montre.
 *
 * - « preview » : pas encore lue. Sa nature, sa date, le titre et le début du
 *   texte, de quoi savoir de quoi il s'agit sans ouvrir.
 * - « compact » : déjà lue, ou un incident dont on connaît l'existence. Une
 *   ligne, comme les autres raccourcis du moment.
 *
 * `outcome`: what it says stopped being true while it was on screen (incident
 * resolved, poll closed, announcement withdrawn). The card says so in the room
 * it already has: what it said stays underneath, unseen, to hold its size.
 *
 * `noLink` en fait une simple surface (l'aperçu du backoffice).
 */
const props = defineProps<{
  announcement: Announcement;
  mode: "preview" | "compact";
  unreadCount?: number;
  noLink?: boolean;
  outcome?: HomeOutcome;
}>();

defineEmits<{ (e: "open"): void }>();

const { t, locale } = useI18n();
const { installed } = useAnnouncements();

const a = computed(() => props.announcement);
const openIncident = computed(() => isOngoingIncident(a.value, installed.value));
const title = computed(() => localized(a.value.title, locale.value));
const excerpt = computed(() => localized(a.value.body, locale.value).replace(/\s+/g, " ").trim());
const date = computed(() =>
  a.value.publishedAt
    ? dateTimeFormat(locale.value, { day: "numeric", month: "long" }).format(a.value.publishedAt)
    : "",
);
const openPoll = computed(() => isPollOpen(a.value));
const subtitle = computed(() =>
  openIncident.value
    ? t("announcements.home.incident")
    : openPoll.value
      ? t("announcements.home.poll")
      : [t(`announcements.kinds.${a.value.kind}`), date.value].filter(Boolean).join(" · "),
);

const withdrawn = computed(() => props.outcome === "withdrawn");
/** A withdrawn announcement has no page any more: its card leads to the list. */
const target = computed(() => (withdrawn.value ? "/informations" : `/informations/${a.value.id}`));
const outcomeChip = computed(() => {
  if (props.outcome === "resolved")
    return { icon: "check" as const, label: t("announcements.resolved") };
  const icon = ANNOUNCEMENT_ICONS[a.value.kind];
  return props.outcome === "closed"
    ? { icon, label: t("announcements.poll.closedChip") }
    : { icon, label: t(`announcements.kinds.${a.value.kind}`) };
});
const outcomeText = computed(() =>
  props.outcome === "resolved" ? t("announcements.home.resolved") : t("announcements.home.closed"),
);
</script>

<template>
  <component
    :is="noLink ? 'div' : 'RouterLink'"
    :to="noLink ? undefined : target"
    class="card group block"
    :class="[mode === 'preview' ? 'p-4 md:p-5' : 'p-4', { 'card-hover': !noLink }]"
    @click="$emit('open')"
  >
    <span class="grid">
      <span class="layer" :class="{ invisible: outcome }">
        <!-- Aperçu : la nature, puis le titre et le début du texte -->
        <template v-if="mode === 'preview'">
          <span class="flex flex-wrap items-center gap-2 text-xs text-text-secondary">
            <span
              class="chip"
              :class="openIncident ? 'bg-warning/10 text-warning' : 'bg-primary/10 text-primary'"
            >
              <AppIcon :name="ANNOUNCEMENT_ICONS[a.kind]" :size="12" />
              {{ t(`announcements.kinds.${a.kind}`) }}
            </span>
            <span class="chip bg-brand text-on-brand">{{ t("announcements.new") }}</span>
            <span class="ms-auto">{{ date }}</span>
          </span>
          <span
            class="mt-2.5 block text-lg font-bold leading-snug text-text-primary"
            :class="{ 'transition-colors group-hover:text-primary': !noLink }"
          >
            {{ title }}
          </span>
          <span class="mt-1 line-clamp-2 text-sm leading-relaxed text-text-secondary">
            {{ excerpt }}
          </span>
          <span class="mt-3 flex flex-wrap items-center justify-between gap-2 text-sm">
            <span class="font-semibold text-primary">{{
              openPoll ? t("announcements.home.vote") : t("announcements.home.readMore")
            }}</span>
            <span v-if="(unreadCount ?? 0) > 1" class="text-xs text-text-secondary">
              {{
                t(
                  "announcements.home.othersUnread",
                  { n: (unreadCount ?? 0) - 1 },
                  (unreadCount ?? 0) - 1,
                )
              }}
            </span>
          </span>
        </template>

        <!-- Déjà lue : une ligne -->
        <span v-else class="flex items-center gap-3">
          <span class="min-w-0">
            <span
              class="block font-medium leading-snug text-text-primary"
              :class="{ 'transition-colors group-hover:text-primary': !noLink }"
            >
              {{ title }}
            </span>
            <span class="block text-xs text-text-secondary">{{ subtitle }}</span>
          </span>
        </span>
      </span>

      <span v-if="outcome" class="layer flex flex-col" :data-outcome="outcome">
        <span v-if="mode === 'preview'" class="mb-2.5 flex text-xs">
          <span
            class="chip"
            :class="
              outcome === 'resolved'
                ? 'bg-success/10 text-success'
                : 'bg-black/5 text-text-secondary dark:bg-white/10'
            "
          >
            <AppIcon :name="outcomeChip.icon" :size="12" />
            {{ outcomeChip.label }}
          </span>
        </span>
        <span
          class="block leading-snug text-text-primary"
          :class="mode === 'preview' ? 'text-lg font-bold' : 'font-medium'"
        >
          {{ withdrawn ? t("announcements.home.withdrawn") : title }}
        </span>
        <span
          v-if="!withdrawn"
          class="text-text-secondary"
          :class="mode === 'preview' ? 'mt-1 text-sm leading-relaxed' : 'text-xs'"
        >
          {{ outcomeText }}
        </span>
        <span v-if="mode === 'preview'" class="mt-auto pt-3 text-sm font-semibold text-primary">
          {{ withdrawn ? t("announcements.all") : t("announcements.home.readMore") }}
        </span>
        <span v-else-if="withdrawn" class="text-xs text-text-secondary">
          {{ t("announcements.all") }}
        </span>
      </span>
    </span>
  </component>
</template>

<style scoped>
/* What the card says, and what became of it, in one same cell. */
.layer {
  grid-area: 1 / 1;
  min-width: 0;
}
</style>
