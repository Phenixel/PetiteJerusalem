<script setup lang="ts">
/**
 * La date hébraïque, sous la salutation de l'accueil (P2-Accueil). Elle
 * bascule à la chkia, comme les horaires : le soir, c'est déjà le jour qui
 * vient.
 *
 * Chargée à la demande (voir HomeView) : elle tire le calendrier hébraïque.
 */
import { computed } from "vue";
import { useI18n } from "vue-i18n";
import { useNow } from "../../../composables/useNow";
import { useZmanimLocation } from "../../../composables/useZmanimLocation";
import { formatHebrewDate, hebrewDateFor, rochHodechOn } from "../../../services/zmanimService";

const { locale } = useI18n();
const { place } = useZmanimLocation();
const now = useNow();

// In this layout the times card opens on the place, so Roch Hodech follows
// the date here, as it does on the card elsewhere (ZmanimCard).
const date = computed(() => {
  const hd = hebrewDateFor(place.value, now.value, now.value);
  const day = formatHebrewDate(hd, locale.value);
  const rochHodech = rochHodechOn(place.value, hd, locale.value);
  return rochHodech ? `${day} · ${rochHodech}` : day;
});
</script>

<template>
  <p>{{ date }}</p>
</template>
