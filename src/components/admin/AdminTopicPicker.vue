<script setup lang="ts">
import { computed, nextTick, ref } from "vue";
import { useI18n } from "vue-i18n";
import AppSelect from "../AppSelect.vue";
import { useToast } from "../../composables/useToast";
import { adminService } from "../../services/adminService";
import { sameTitle, TOPIC_TITLE_MAX, type SupportTopic } from "../../services/supportTopics";

/**
 * Files a message under a topic, or under a new one named on the spot. It
 * saves by itself, then tells the page (`filed`), with the topic it created.
 */
const props = defineProps<{
  id: string;
  threadId: string;
  topicId: string | null;
  topics: SupportTopic[];
}>();
const emit = defineEmits<{ filed: [topicId: string | null, created?: SupportTopic] }>();

const { t } = useI18n();
const toast = useToast();

/** Not an id Firestore could give a topic. */
const CREATE = "/new";
const busy = ref(false);
const naming = ref(false);
const title = ref("");
const input = ref<HTMLInputElement | null>(null);

const options = computed(() => [
  { value: CREATE, label: t("admin.support.topics.create") },
  // The solved ones stay choosable: a problem that comes back is filed there.
  ...[...props.topics]
    .sort((a, b) => Number(!!a.closedAt) - Number(!!b.closedAt) || a.title.localeCompare(b.title))
    .map((topic) => ({ value: topic.id, label: topic.title })),
]);

async function file(topicId: string | null, created?: SupportTopic) {
  await adminService.updateSupportThread(props.threadId, { topicId });
  toast.success(t("admin.support.topics.filed"));
  emit("filed", topicId, created);
}

async function run(action: () => Promise<void>) {
  busy.value = true;
  try {
    await action();
  } catch (error) {
    console.error("Erreur lors du classement du message:", error);
    toast.error(t("admin.error"));
  } finally {
    busy.value = false;
  }
}

const choice = computed({
  get: () => (naming.value ? CREATE : (props.topicId ?? "")),
  set: (value: string) => {
    naming.value = value === CREATE;
    if (naming.value) void nextTick(() => input.value?.focus());
    else if (value !== (props.topicId ?? "")) void run(() => file(value || null));
  },
});

function create() {
  const name = title.value.trim();
  if (!name) return;
  void run(async () => {
    const known = props.topics.find((topic) => sameTitle(topic.title, name));
    if (known) await file(known.id);
    else {
      const id = await adminService.createSupportTopic(name);
      await file(id, { id, title: name, createdAt: Date.now(), closedAt: null });
    }
    naming.value = false;
    title.value = "";
  });
}
</script>

<template>
  <div class="space-y-2">
    <AppSelect
      :id="id"
      v-model="choice"
      :options="options"
      :placeholder="t('admin.support.topics.none')"
      :disabled="busy"
    />
    <form v-if="naming" class="flex gap-2" @submit.prevent="create">
      <input
        ref="input"
        v-model="title"
        type="text"
        class="field min-w-0 flex-1"
        :maxlength="TOPIC_TITLE_MAX"
        :aria-label="t('admin.support.topics.titleLabel')"
        :placeholder="t('admin.support.topics.createPlaceholder')"
      />
      <button type="submit" class="btn btn-primary btn-sm" :disabled="busy || !title.trim()">
        {{ t("admin.support.topics.createAction") }}
      </button>
    </form>
  </div>
</template>
