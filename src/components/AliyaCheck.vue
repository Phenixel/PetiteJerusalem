<script setup lang="ts">
/**
 * The check of an aliyah of chnei mikra (DailyReadingItem, on the chnei
 * mikra page): the cursor that marks a reading as read (ReadSlider), named
 * after the aliyah, « Lue » once read.
 *
 * It sits where the aliyah ends, as every reading is marked at its end.
 * Whoever read it elsewhere ticks it from the list of the week's aliyot
 * (ChneiMikraAliyotSheet), without scrolling down.
 */
import { useI18n } from "vue-i18n";
import ReadSlider from "./ReadSlider.vue";

defineProps<{
  done: boolean;
  /** The aliyah's title (« Rishon », « Chlichi »...). */
  name: string;
}>();

const emit = defineEmits<{ (e: "toggle", done: boolean): void }>();

const { t } = useI18n();
</script>

<template>
  <ReadSlider
    :done="done"
    :name="name"
    :done-text="t('chneiMikra.aliyaDone')"
    :label="t('chneiMikra.aliyaCheck', { aliya: name })"
    @toggle="emit('toggle', $event)"
  />
</template>
