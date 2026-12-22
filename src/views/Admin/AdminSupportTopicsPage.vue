<script setup lang="ts">
import { computed, onMounted, ref } from "vue";
import { useI18n } from "vue-i18n";
import AdminEmpty from "../../components/admin/AdminEmpty.vue";
import AdminFilterBar from "../../components/admin/AdminFilterBar.vue";
import AdminSectionHeader from "../../components/admin/AdminSectionHeader.vue";
import AdminSkeleton from "../../components/admin/AdminSkeleton.vue";
import AdminStatus from "../../components/admin/AdminStatus.vue";
import AdminSupportStatus from "../../components/admin/AdminSupportStatus.vue";
import AdminSupportTabs from "../../components/admin/AdminSupportTabs.vue";
import AdminThreadGist from "../../components/admin/AdminThreadGist.vue";
import AdminTopicPicker from "../../components/admin/AdminTopicPicker.vue";
import { useAdminQueryFilter } from "../../composables/useAdminQueryFilter";
import { refreshAdminSummary } from "../../composables/useAdminSummary";
import { useConfirm } from "../../composables/useConfirm";
import { useToast } from "../../composables/useToast";
import { adminService } from "../../services/adminService";
import { formatAgo } from "../../services/adminFormat";
import { searchItems } from "../../services/fuzzySearch";
import type { AdminSupportThread } from "../../services/support";
import {
  isOver,
  summarizeTopics,
  TOPIC_TITLE_MAX,
  unfiledThreads,
  type SupportTopic,
  type TopicSummary,
} from "../../services/supportTopics";

/**
 * The user messages by problem: how many people report each one, so that the
 * most widespread gets fixed first. The messages filed nowhere wait in their
 * own tab, each with its picker.
 */
const { t } = useI18n();
const toast = useToast();
const { confirm } = useConfirm();

const isLoading = ref(true);
const busy = ref(false);
const threads = ref<AdminSupportThread[]>([]);
const topics = ref<SupportTopic[]>([]);

const FILTERS = ["open", "over", "unfiled"] as const;
type Filter = (typeof FILTERS)[number];
const filter = useAdminQueryFilter<Filter>(FILTERS, "open");
const search = ref("");

async function load() {
  [threads.value, topics.value] = await Promise.all([
    adminService.listSupportThreads(),
    adminService.listSupportTopics(),
  ]);
}
onMounted(async () => {
  try {
    await load();
  } catch (error) {
    console.error("Erreur lors du chargement des sujets:", error);
    toast.error(t("admin.error"));
  } finally {
    isLoading.value = false;
  }
});

const summaries = computed(() => summarizeTopics(topics.value, threads.value));
const unfiled = computed(() => unfiledThreads(topics.value, threads.value));
const ofFilter = computed(() =>
  summaries.value.filter((s) => isOver(s) === (filter.value === "over")),
);
const filterItems = computed(() => {
  const over = summaries.value.filter(isOver).length;
  const counts = {
    open: summaries.value.length - over,
    over,
    unfiled: unfiled.value.length,
  };
  return FILTERS.map((id) => ({
    id,
    label: t(`admin.support.topics.filters.${id}`),
    count: counts[id],
  }));
});

const textOf = (list: AdminSupportThread[]) => ({
  text: list.flatMap((th) => th.messages.map((m) => m.text)).join("\n"),
  long: true,
});
const shownTopics = computed(() =>
  searchItems(ofFilter.value, search.value, (s) => [s.topic.title, textOf(s.threads)]),
);
const shownUnfiled = computed(() =>
  searchItems(unfiled.value, search.value, (th) => [textOf([th])]),
);
const EMPTY: Record<Filter, string> = {
  open: "admin.support.topics.noneOpen",
  over: "admin.support.topics.noneOver",
  unfiled: "admin.support.topics.noneUnfiled",
};
const emptyMessage = computed(() =>
  t(search.value ? "admin.support.topics.noMatch" : EMPTY[filter.value]),
);
const isEmpty = computed(() =>
  filter.value === "unfiled" ? !shownUnfiled.value.length : !shownTopics.value.length,
);

/** Where it is seen: « iOS, Android ». */
const platforms = (list: AdminSupportThread[]) =>
  [...new Set(list.map((th) => t(`feedback.context.${th.platform}`)))].join(", ");

function onFiled(threadId: string, topicId: string | null, created?: SupportTopic) {
  if (created) topics.value = [...topics.value, created];
  threads.value = threads.value.map((th) => (th.id === threadId ? { ...th, topicId } : th));
}

/** Runs a change, then reads everything back: counts and order follow. */
async function change(action: () => Promise<void>) {
  busy.value = true;
  try {
    await action();
    await load();
    void refreshAdminSummary(true);
  } catch (error) {
    console.error("Erreur lors de la mise à jour du sujet:", error);
    toast.error(t("admin.error"));
  } finally {
    busy.value = false;
  }
}

const renaming = ref<string | null>(null);
const newTitle = ref("");
function startRename({ topic }: TopicSummary) {
  renaming.value = topic.id;
  newTitle.value = topic.title;
}
async function rename({ topic }: TopicSummary) {
  const title = newTitle.value.trim();
  if (title && title !== topic.title) {
    await change(() => adminService.renameSupportTopic(topic.id, title));
  }
  renaming.value = null;
}

async function close({ topic, waiting }: TopicSummary) {
  const accepted = await confirm({
    title: t("admin.support.topics.closeConfirm"),
    message: t("admin.support.topics.closeHint", { n: waiting.length }, waiting.length),
    confirmLabel: t("admin.support.topics.close"),
  });
  if (!accepted) return;
  await change(() =>
    adminService.closeSupportTopic(
      topic.id,
      waiting.map((th) => th.id),
    ),
  );
}

async function remove({ topic, threads: own }: TopicSummary) {
  const accepted = await confirm({
    title: t("admin.support.topics.deleteConfirm"),
    message: t("admin.support.topics.deleteHint"),
    confirmLabel: t("common.delete"),
    danger: true,
  });
  if (!accepted) return;
  await change(() =>
    adminService.deleteSupportTopic(
      topic.id,
      own.map((th) => th.id),
    ),
  );
}
</script>

<template>
  <AdminSkeleton v-if="isLoading" />

  <div v-else class="animate-[fadeIn_0.3s_ease]">
    <AdminSectionHeader
      :title="t('admin.nav.support')"
      :description="t('admin.support.topics.summary')"
    >
      <AdminSupportTabs />
    </AdminSectionHeader>

    <AdminFilterBar
      v-model:filter="filter"
      v-model:search="search"
      :filters="filterItems"
      :search-placeholder="t('admin.support.topics.searchPlaceholder')"
    />

    <AdminEmpty v-if="isEmpty" :icon="search ? 'search' : 'circle-check'" :message="emptyMessage" />

    <!-- The messages filed nowhere, each with its picker -->
    <ul v-else-if="filter === 'unfiled'" class="card divide-y divide-line">
      <li
        v-for="th in shownUnfiled"
        :key="th.id"
        class="flex flex-col gap-3 p-3 md:flex-row md:items-start md:gap-4 md:p-4"
      >
        <router-link :to="`/admin/messages/${th.id}`" class="group min-w-0 flex-1">
          <span class="block break-words font-semibold text-text-primary group-hover:text-primary">
            <AdminThreadGist :thread="th" />
          </span>
          <span class="mt-0.5 block text-sm text-text-secondary">
            {{ t(`admin.support.kinds.${th.kind}`) }} · {{ t(`feedback.context.${th.platform}`) }} ·
            {{ formatAgo(new Date(th.createdAt), t) }}
          </span>
        </router-link>
        <AdminTopicPicker
          :id="`topic-of-${th.id}`"
          class="md:w-72"
          :aria-label="t('admin.support.topics.label')"
          :thread-id="th.id"
          :topic-id="null"
          :topics="topics"
          @filed="(topicId, created) => onFiled(th.id, topicId, created)"
        />
      </li>
    </ul>

    <!-- The topics; one opens on its messages -->
    <ul v-else class="card divide-y divide-line overflow-hidden">
      <li v-for="s in shownTopics" :key="s.topic.id">
        <details class="group">
          <summary
            class="flex cursor-pointer list-none items-center gap-4 p-3 transition-colors hover:bg-black/[0.02] md:p-4 dark:hover:bg-white/[0.03] [&::-webkit-details-marker]:hidden"
          >
            <span class="min-w-0 flex-1">
              <span class="block break-words font-semibold text-text-primary">
                {{ s.topic.title }}
                <AdminStatus
                  v-if="s.cameBack"
                  class="ml-1"
                  tone="danger"
                  :label="t('admin.support.topics.cameBack')"
                />
                <AdminStatus
                  v-else-if="isOver(s)"
                  class="ml-1"
                  tone="success"
                  :label="t('admin.support.topics.over')"
                />
              </span>
              <span class="mt-0.5 block text-sm text-text-secondary">
                {{ t("admin.support.messagesCount", { n: s.threads.length }, s.threads.length) }} ·
                {{ t("admin.support.topics.waiting", { n: s.waiting.length }, s.waiting.length) }}
                <template v-if="s.threads.length"> · {{ platforms(s.threads) }}</template> ·
                {{ t("admin.support.topics.last", { when: formatAgo(new Date(s.lastAt), t) }) }}
              </span>
            </span>
            <strong class="shrink-0 text-right tabular-nums text-text-primary">
              {{ t("admin.support.topics.people", { n: s.people }, s.people) }}
            </strong>
          </summary>

          <div class="border-t border-line bg-black/[0.02] p-3 md:p-4 dark:bg-white/[0.02]">
            <ul class="space-y-2">
              <li v-for="th in s.threads" :key="th.id" class="flex items-start gap-3">
                <router-link
                  :to="`/admin/messages/${th.id}`"
                  class="min-w-0 flex-1 break-words text-sm text-text-primary hover:text-primary"
                >
                  <AdminThreadGist :thread="th" />
                </router-link>
                <AdminSupportStatus :status="th.status" />
              </li>
            </ul>
            <form
              v-if="renaming === s.topic.id"
              class="mt-4 flex gap-2"
              @submit.prevent="rename(s)"
            >
              <input
                v-model="newTitle"
                type="text"
                class="field min-w-0 flex-1"
                :maxlength="TOPIC_TITLE_MAX"
                :aria-label="t('admin.support.topics.titleLabel')"
              />
              <button type="submit" class="btn btn-primary btn-sm" :disabled="busy">
                {{ t("admin.support.topics.rename") }}
              </button>
            </form>
            <div v-else class="mt-4 flex flex-wrap gap-2">
              <button
                v-if="s.topic.closedAt"
                type="button"
                class="btn btn-soft btn-sm"
                :disabled="busy"
                @click="change(() => adminService.reopenSupportTopic(s.topic.id))"
              >
                {{ t("admin.support.topics.reopen") }}
              </button>
              <button
                v-if="!isOver(s)"
                type="button"
                class="btn btn-primary btn-sm"
                :disabled="busy"
                @click="close(s)"
              >
                {{ t("admin.support.topics.close") }}
              </button>
              <button
                type="button"
                class="btn btn-soft btn-sm"
                :disabled="busy"
                @click="startRename(s)"
              >
                {{ t("admin.support.topics.rename") }}
              </button>
              <button
                type="button"
                class="btn btn-soft btn-sm hover:!bg-red-600/10 hover:!text-red-600 dark:hover:!text-red-400"
                :disabled="busy"
                @click="remove(s)"
              >
                {{ t("admin.support.topics.delete") }}
              </button>
            </div>
          </div>
        </details>
      </li>
    </ul>
  </div>
</template>
