<script setup lang="ts">
/**
 * The opinion followed for the times, in a window from the times page.
 *
 * It is the site's door: its settings page is for accounts only, and the
 * choice of the opinion must stay within everyone's reach. In the app, it
 * lives in the Preferences tab of the settings (see ProfilePage).
 */
import { useI18n } from "vue-i18n";
import AppModal from "../../components/AppModal.vue";
import ZmanimOpinionPicker from "../../components/settings/ZmanimOpinionPicker.vue";
import CandleLightingPicker from "../../components/settings/CandleLightingPicker.vue";

defineProps<{ show: boolean }>();
const emit = defineEmits<{ (e: "update:show", value: boolean): void }>();

const { t } = useI18n();

function close(): void {
  emit("update:show", false);
}
</script>

<template>
  <AppModal
    :open="show"
    :title="t('zmanim.opinions.title')"
    header-class="mb-1"
    panel-class="modal-panel !max-w-sm animate-[scaleIn_0.3s_ease]"
    @close="close"
  >
    <p class="mb-3 text-sm text-text-secondary leading-relaxed">
      {{ t("zmanim.opinions.description") }}
    </p>

    <ZmanimOpinionPicker source="zmanim" />

    <p class="mt-3 text-sm text-text-secondary leading-relaxed">
      {{ t("zmanim.opinions.note") }}
    </p>

    <!-- The lighting follows the community, not the opinion: the window
           therefore no longer closes at the first choice, one more setting
           waits below. -->
    <CandleLightingPicker class="mt-5 border-t border-line pt-4" />
  </AppModal>
</template>
