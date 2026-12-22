<script setup lang="ts">
import { useI18n } from "vue-i18n";
import AdminEmpty from "./AdminEmpty.vue";

/** A list that could not be read: not to be taken for an empty one. */
defineEmits<{ retry: [] }>();
const { t } = useI18n();
</script>

<template>
  <AdminEmpty icon="alert-triangle" :message="t('admin.loadError')">
    <button type="button" class="btn btn-soft" @click="$emit('retry')">
      {{ t("common.retry") }}
    </button>
  </AdminEmpty>
</template>
