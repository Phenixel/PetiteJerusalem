<script setup lang="ts">
/**
 * The window at the foot of the screen that offers what joined the downloaded
 * books since: new translations, new commentaries
 * (composables/useAdditionsPrompt.ts decides when).
 *
 * Closing it any other way than by its buttons (the cross, the veil, a swipe
 * down, back) counts as « Plus tard »: the library keeps offering them.
 */
import { computed, ref, watch } from "vue";
import { useI18n } from "vue-i18n";
import {
  acceptAdditions,
  additionsSheet,
  declineAdditions,
} from "../composables/useAdditionsPrompt";
import { useBookDownload } from "../composables/useBookDownload";
import { useDownloadSize } from "../composables/useDownloadSize";
import { useToast } from "../composables/useToast";
import {
  booksWithAdditions,
  remainingBytesOfBooks,
  type OfflineBook,
} from "../services/offlineLibraryService";
import BottomSheet from "./parcours/BottomSheet.vue";

const { t } = useI18n();
const toast = useToast();
const size = useDownloadSize();
const { downloadAll } = useBookDownload();

// Kept while the window slides back down: its text must not empty.
const books = ref<OfflineBook[]>([]);
watch(additionsSheet, (offered) => offered && (books.value = offered), { immediate: true });
const weight = ref("");
watch(books, (offered) => (weight.value = size(remainingBytesOfBooks(offered))), {
  immediate: true,
});
const count = computed(() => books.value.length);

async function download(): Promise<void> {
  const accepted = acceptAdditions();
  toast.info(t("downloads.additions.started"));
  await downloadAll(accepted, "additions");
  // What is missing has already been said, by downloadAll.
  if (booksWithAdditions(accepted).length === 0) toast.success(t("downloads.additions.done"));
}
</script>

<template>
  <BottomSheet
    :open="additionsSheet !== null"
    :label="t('downloads.additions.sheetTitle')"
    @close="declineAdditions"
  >
    <p class="font-display text-[26px] font-bold leading-tight">
      {{ t("downloads.additions.sheetTitle") }}
    </p>
    <p class="mt-1.5 text-[15px] leading-normal text-text-secondary">
      {{ t("downloads.additions.sheetText") }}
    </p>
    <p class="mt-3 text-[15px] font-semibold tabular-nums">
      {{ t("downloads.additions.line", { count, size: weight }, count) }}
    </p>
    <button type="button" class="btn btn-primary additions-now" @click="download">
      {{ t("downloads.download") }}
    </button>
    <button type="button" class="btn btn-soft additions-later" @click="declineAdditions">
      {{ t("appUpdate.later") }}
    </button>
  </BottomSheet>
</template>

<style scoped>
.additions-now,
.additions-later {
  width: 100%;
  min-height: 48px;
  font-size: 15px;
  font-weight: 700;
}

.additions-now {
  margin-top: 20px;
}

.additions-later {
  margin-top: 10px;
}
</style>
