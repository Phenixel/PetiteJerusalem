<script setup lang="ts">
import { computed } from "vue";
import { useI18n } from "vue-i18n";
import { sessionService } from "../../../services/sessionService";
import { TextTypeService } from "../../../services/textTypeService";
import { DateService, deadlineOf, localDayFrom } from "../../../services/dateService";
import { isNichmat, phaseOf } from "../../../services/nichmatChain";
import type { Session } from "../../../models/models";
import AppIcon from "../../../components/icons/AppIcon.vue";

const { t } = useI18n();

const props = defineProps<{
  session: Session;
  isOwner?: boolean;
  hasReported?: boolean;
}>();

/**
 * Nichmat 40 gives its forty days where an ordinary chain gives its
 * deadline: from when to when, or that it waits for its readers.
 */
const nichmatDates = computed(() => {
  if (!isNichmat(props.session)) return null;
  const phase = phaseOf(props.session);
  if (phase.kind === "waiting") return t("nichmat.chipWaiting");
  const format = (day: string) => DateService.formatDate(localDayFrom(day) ?? new Date());
  return t("nichmat.dates", { start: format(phase.start), end: format(phase.end) });
});

const emit = defineEmits<{
  (e: "share"): void;
  (e: "manage"): void;
  (e: "edit"): void;
  (e: "report"): void;
  (e: "instructions"): void;
}>();
</script>

<template>
  <div class="mb-12 text-center max-w-3xl mx-auto">
    <!-- Le nom de la chaîne est le titre de la page : son seul h1. -->
    <h1
      class="ph-sensitive break-words text-4xl md:text-5xl font-bold text-text-primary mb-4 tracking-tight"
      data-ph-mask
    >
      {{ session.name }}
    </h1>
    <p class="ph-sensitive text-text-secondary text-lg mb-6" data-ph-mask>
      {{ session.description }}
    </p>
    <div class="flex flex-wrap items-center justify-center gap-2">
      <span class="chip bg-primary/10 text-primary">{{
        TextTypeService.formatType(session.type)
      }}</span>
      <!-- La chaîne perpétuelle n'a ni date limite ni créateur à nommer : elle
           dit qu'elle ne s'arrête pas, et où elle en est. -->
      <template v-if="session.perpetual">
        <span class="chip bg-black/5 text-text-secondary dark:bg-white/10">{{
          t("perpetual.continuous")
        }}</span>
        <span class="chip bg-black/5 text-text-secondary dark:bg-white/10">{{
          t("perpetual.cycle", { n: session.cycle ?? (session.completedCycles ?? 0) + 1 })
        }}</span>
      </template>
      <template v-else>
        <span v-if="nichmatDates" class="chip bg-black/5 text-text-secondary dark:bg-white/10">{{
          nichmatDates
        }}</span>
        <span v-else class="chip bg-black/5 text-text-secondary dark:bg-white/10">{{
          t("common.dateLimitValue", { date: DateService.formatDate(deadlineOf(session)) })
        }}</span>
        <span
          class="ph-sensitive chip bg-black/5 text-text-secondary dark:bg-white/10"
          data-ph-mask
          >{{ t("common.createdByValue", { name: session.creatorName }) }}</span
        >
        <!-- Over, closed by its creator or past its deadline: nothing else on
             the page says it. -->
        <span
          v-if="sessionService.isSessionFinished(session)"
          class="chip bg-black/5 text-text-primary dark:bg-white/10"
          >{{ t("common.finished") }}</span
        >
      </template>
      <!-- Comment on réserve : une pastille parmi celles qui décrivent la
           chaîne, plutôt qu'un bloc qui repousse les textes vers le bas. Seule
           de la rangée à porter une icône : les autres énoncent, celle-ci
           s'ouvre. -->
      <!-- How to reserve texts: Nichmat 40 has none, its page says what to do. -->
      <button
        v-if="!nichmatDates"
        type="button"
        class="chip bg-primary/10 text-primary transition-colors hover:bg-primary/20"
        :title="t('detailSession.instructions.title')"
        @click="emit('instructions')"
      >
        <AppIcon name="info" :size="12" />
        {{ t("detailSession.instructions.title") }}
      </button>
      <button
        v-if="isOwner"
        @click="emit('manage')"
        class="btn btn-primary !px-3.5 !py-1.5 !text-sm"
        :title="t('detailSession.manageSession')"
      >
        <AppIcon name="settings" :size="14" />
        {{ t("common.manage") }}
      </button>
      <!-- Corriger un intitulé ou une date depuis la page où on s'en aperçoit -->
      <button
        v-if="isOwner && sessionService.canEditSession(session)"
        @click="emit('edit')"
        class="btn btn-soft !px-3.5 !py-1.5 !text-sm"
        :title="t('common.edit')"
      >
        <AppIcon name="pencil" :size="14" />
        {{ t("common.edit") }}
      </button>
      <button
        @click="emit('share')"
        class="btn btn-soft !px-3.5 !py-1.5 !text-sm"
        :title="t('common.share')"
      >
        <AppIcon name="share" :size="14" />
        {{ t("common.share") }}
      </button>
      <!-- Signalement (modération App Store) : ouvert à tous sauf au créateur,
           désactivé une fois la session signalée depuis cet appareil, sauf
           sur la chaîne perpétuelle, où l'on signale un nom après l'autre
           (moderationService.isReportLocked). -->
      <button
        v-if="!isOwner"
        @click="emit('report')"
        class="btn btn-soft !px-3.5 !py-1.5 !text-sm"
        :disabled="hasReported"
        :title="hasReported ? t('moderation.alreadyReported') : t('moderation.reportButton')"
      >
        <AppIcon name="flag" :size="14" />
        {{ hasReported ? t("moderation.reported") : t("moderation.reportButton") }}
      </button>
    </div>
  </div>
</template>
