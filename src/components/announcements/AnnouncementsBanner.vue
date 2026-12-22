<script setup lang="ts">
import { onMounted, onUnmounted } from "vue";
import { useAnnouncements } from "../../composables/useAnnouncements";
import { analyticsService } from "../../services/analyticsService";
import type { HomeHighlight } from "../../services/announcements";
import AnnouncementHomeCard from "./AnnouncementHomeCard.vue";

/**
 * Les informations de l'équipe, sur l'accueil, quand il y a quelque chose à
 * dire (voir homeHighlights) : une annonce pas encore lue en aperçu, titre et
 * début du texte ; lue, une ligne pendant une semaine (sauf une note de
 * version) ; un incident en cours tant qu'il n'est pas réglé, pour tous ou
 * sur cet appareil par la version qui le corrige ; un sondage ouvert tant
 * que l'appareil n'y a pas répondu. Le reste du temps, rien : la liste
 * complète est au pied de page du site et dans le profil de l'app.
 */
const { highlights, homeOutcomes, loadHome, setHomeOnScreen } = useAnnouncements();

// Only what the home page can show, not the whole list (see getHome). From
// here on what is shown is settled: a card that came later would push the
// page down under the reader's eyes (see setHomeOnScreen).
onMounted(() => {
  setHomeOnScreen(true);
  void loadHome();
});
onUnmounted(() => setHomeOnScreen(false));

function opened(h: HomeHighlight): void {
  analyticsService.capture("announcement_opened", {
    id: h.announcement.id,
    source: "home",
    mode: h.mode,
  });
}
</script>

<template>
  <AnnouncementHomeCard
    v-for="h in highlights"
    :key="h.announcement.id"
    :announcement="h.announcement"
    :mode="h.mode"
    :unread-count="h.unreadCount"
    :outcome="homeOutcomes.get(h.announcement.id)"
    @open="opened(h)"
  />
</template>
