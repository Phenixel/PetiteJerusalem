<script setup lang="ts">
import { sessionService } from "../../../services/sessionService";
import { reservationService } from "../../../services/reservationService";
import { appendHebrewNumeral, formatNumberWithHebrew } from "../../../services/hebrewNumerals";
import { computed, ref, toRef } from "vue";
import { useI18n } from "vue-i18n";
import type { Session, TextStudy, TextStudyReservation } from "../../../models/models";
import type { User } from "../../../services/authService";
import {
  chaptersOf,
  slotKey,
  useReservationIndex,
  type TextDisplayStatus,
} from "../../../composables/useReservationIndex";
import { haptic } from "../../../services/haptics";
import AppIcon from "../../../components/icons/AppIcon.vue";
import FoldChevron from "../../../components/icons/FoldChevron.vue";
import CheckMark from "../../../components/CheckMark.vue";
import CheckRing from "../../../components/CheckRing.vue";
import CollapseTransition from "../../../components/CollapseTransition.vue";
import SwipeRow from "../../../components/SwipeRow.vue";

const props = defineProps<{
  groupedTextStudies: Record<string, TextStudy[]>;
  session: Session;
  currentUser: User | null;
  guestEmail: string;
  selectedItems: Set<string>;
  /** Several Tehilim taken, one still to read: « Tout lire maintenant » heads « Mes réservations ». */
  readAll?: boolean;
  /**
   * The perpetual chain: psalms are picked to be read right away, not
   * reserved (services/sessionBatchReading.ts). The words follow.
   */
  readNow?: boolean;
  /** The name of the reader's own group, at the top (« Mes réservations » by default). */
  myGroup?: string;
}>();

const emit = defineEmits<{
  // Toujours une section : les textes à un seul chapitre passent 1, jamais
  // « le texte entier ».
  (e: "item-click", textId: string, section: number): void;
  (e: "toggle-completion", textId: string, section: number): void;
  (e: "toggle-select-all", textId: string): void;
  // Dépliage d'un texte pour voir ses chapitres : passage obligé avant de
  // cocher une section. La page parente en fait une étape de funnel.
  (e: "text-expanded", textId: string): void;
  // Départ vers le lecteur depuis la chaîne (bouton « Lire » d'un texte, icône
  // de lecture d'un chapitre). La page parente en fait une étape de funnel :
  // le lecteur porte sa propre barre de réservation, une partie des
  // réservations part donc d'ici et pas de la case à cocher.
  (e: "read-clicked", textId: string, section?: number): void;
  // « Tout lire maintenant »: the reader's Tehilim, one after the other
  // (SessionReadingPage).
  (e: "read-all"): void;
}>();

const expandedTexts = ref<Set<string>>(new Set());

const toggleTextExpansion = (textId: string) => {
  if (expandedTexts.value.has(textId)) {
    expandedTexts.value.delete(textId);
  } else {
    expandedTexts.value.add(textId);
    emit("text-expanded", textId);
  }
};

const { t } = useI18n();

const myGroupName = computed(() => props.myGroup ?? t("detailSession.myReservations"));

const formatBookName = (bookName: string) => {
  // The reader's group (« Mes réservations ») is a virtual key set by the
  // parent page, not a book name: it does not go through the formatter.
  if (bookName === myGroupName.value) return bookName;
  return sessionService.formatBookName(bookName);
};

// Nom affiché sur les badges « Réservé par / Lu par ».
const reservedByName = (name: string | null | undefined) =>
  name || t("detailSession.textList.someone");

/*
 * Tout ce que le gabarit affiche est préparé ici, une fois par changement de
 * réservations, de sélection ou de dépliage : une ligne par chapitre, avec sa
 * réservation, son état coché et ce qu'on a le droit d'en faire. Avant, le
 * gabarit appelait six à quinze fonctions par ligne (« est-ce réservé ? »,
 * « par qui ? », « puis-je annuler ? »), réévaluées à chaque rendu pour
 * chaque carte et chaque section.
 */
const texts = computed(() => Object.values(props.groupedTextStudies).flat());
const { activeReservations, reservationAt, statusOf, availableSections } = useReservationIndex(
  toRef(props, "session"),
  texts,
);

// Réservations annulables par le visiteur courant. Évalué une fois par
// changement de réservations ou d'identité : la version précédente relisait
// le localStorage (identité invitée) à chaque appel.
const cancellableIds = computed(() => {
  const ids = new Set<string>();
  for (const reservation of activeReservations.value) {
    if (
      reservationService.canUserDeleteReservation(reservation, props.currentUser, props.guestEmail)
    ) {
      ids.add(reservation.id);
    }
  }
  return ids;
});

// Textes dont toutes les sections sont réservées ET lues : « Lu par » plutôt
// que « Réservé par ».
const fullyReadTexts = computed(() => {
  const readByText = new Map<string, { sections: Set<number>; allRead: boolean }>();
  for (const r of activeReservations.value) {
    if (r.section === undefined) continue;
    const entry = readByText.get(r.textStudyId) ?? { sections: new Set(), allRead: true };
    entry.sections.add(r.section);
    if (!r.isCompleted) entry.allRead = false;
    readByText.set(r.textStudyId, entry);
  }
  const ids = new Set<string>();
  for (const text of texts.value) {
    const entry = readByText.get(text.id);
    if (entry && entry.allRead && entry.sections.size >= text.totalSections) ids.add(text.id);
  }
  return ids;
});

interface ChapterRow {
  chapter: number;
  reservation: TextStudyReservation | undefined;
  reserved: boolean;
  reservedBy: string | null;
  completed: boolean;
  selected: boolean;
  /** Réservé par quelqu'un d'autre : la ligne ne réagit plus. */
  locked: boolean;
  canCancel: boolean;
}

interface TextCard {
  text: TextStudy;
  status: TextDisplayStatus;
  fullyRead: boolean;
  expanded: boolean;
  /** La ligne unique des textes à un seul chapitre. */
  single: ChapterRow | null;
  availableCount: number;
  allAvailableSelected: boolean;
  hasSelection: boolean;
  /** Les lignes de chapitres, seulement quand la carte est dépliée. */
  rows: ChapterRow[];
}

const rowOf = (text: TextStudy, chapter: number): ChapterRow => {
  const reservation = reservationAt(text.id, chapter);
  const reserved = reservation !== undefined;
  const canCancel = reserved && cancellableIds.value.has(reservation.id);
  return {
    chapter,
    reservation,
    reserved,
    reservedBy: reservation?.chosenByName || null,
    completed: reservation?.isCompleted === true,
    selected: props.selectedItems.has(slotKey(text.id, chapter)),
    locked: reserved && !canCancel,
    canCancel,
  };
};

const cardOf = (text: TextStudy): TextCard => {
  const expanded = text.totalSections > 1 && expandedTexts.value.has(text.id);
  const available = availableSections(text);
  const availableKeys = available.map((section) => slotKey(text.id, section));
  const rows = expanded
    ? chaptersOf(text.totalSections).map((chapter) => rowOf(text, chapter))
    : [];
  return {
    text,
    status: statusOf(text),
    fullyRead: fullyReadTexts.value.has(text.id),
    expanded,
    single: text.totalSections === 1 ? rowOf(text, 1) : null,
    availableCount: available.length,
    allAvailableSelected:
      availableKeys.length > 0 && availableKeys.every((key) => props.selectedItems.has(key)),
    // Anneau de surbrillance de la carte : au moins une section cochée.
    hasSelection: chaptersOf(text.totalSections).some((chapter) =>
      props.selectedItems.has(slotKey(text.id, chapter)),
    ),
    rows,
  };
};

const groupedCards = computed(() => {
  const groups: Record<string, TextCard[]> = {};
  for (const [bookName, bookTexts] of Object.entries(props.groupedTextStudies)) {
    groups[bookName] = bookTexts.map(cardOf);
  }
  return groups;
});

/**
 * The mark of a one-chapter card carries its word beside the ring, so it is
 * not a CheckRing: it answers the hand here, as the ring does.
 */
const toggleSingle = (card: TextCard) => {
  haptic(card.single?.completed ? "undo" : "done");
  emit("toggle-completion", card.text.id, 1);
};

const handleCardClick = (card: TextCard) => {
  if (card.single) {
    // Texte à un seul chapitre : la carte bascule la réservation.
    if (!card.single.locked) emit("item-click", card.text.id, 1);
  } else if (!card.expanded) {
    toggleTextExpansion(card.text.id);
  }
};
</script>

<template>
  <div class="space-y-12">
    <div
      v-for="(cards, bookName) in groupedCards"
      :key="bookName"
      class="animate-[fadeIn_0.5s_ease]"
    >
      <div class="mb-6 flex flex-wrap items-center justify-between gap-3">
        <h3 class="text-2xl font-bold text-text-primary">
          {{ formatBookName(String(bookName)) }}
        </h3>
        <button
          v-if="readAll && bookName === myGroupName"
          type="button"
          class="btn btn-primary"
          @click="emit('read-all')"
        >
          <AppIcon name="book" :size="16" />
          {{ t("detailSession.batchReading.button") }}
        </button>
      </div>

      <!-- items-start : une carte dépliée s'allonge seule, sans étirer ses
           voisines repliées à la même hauteur. -->
      <div class="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-6 items-start">
        <div
          v-for="card in cards"
          :key="card.text.id"
          class="card flex flex-col"
          :class="{ 'ring-2 ring-primary/50': card.hasSelection }"
        >
          <!-- En-tête du texte -->
          <div
            class="p-5 rounded-t-card transition-colors"
            :class="{
              'cursor-pointer hover:bg-black/[0.03] dark:hover:bg-white/5':
                (!card.single && !card.expanded) || (card.single && !card.single.locked),
              'cursor-not-allowed opacity-60': card.single?.locked,
            }"
            @click="handleCardClick(card)"
          >
            <div class="flex justify-between items-start gap-3">
              <div class="flex-1 min-w-0">
                <h4
                  class="font-bold text-lg text-text-primary leading-tight truncate mb-1"
                  :title="appendHebrewNumeral(card.text.name)"
                >
                  {{ appendHebrewNumeral(card.text.name) }}
                </h4>
                <!-- Case à cocher directe pour les textes à un seul chapitre -->
                <label
                  v-if="card.single"
                  class="inline-flex items-center gap-2 cursor-pointer mt-1"
                  @click.stop
                  :class="{ 'opacity-60 cursor-not-allowed': card.single.locked }"
                >
                  <input
                    type="checkbox"
                    class="w-5 h-5 rounded accent-primary cursor-pointer"
                    :checked="card.single.reserved || card.single.selected"
                    @change="emit('item-click', card.text.id, 1)"
                    :disabled="card.single.locked"
                  />
                  <!-- Taken: the chip below says by whom, « Réserver »
                       ("Reserve") beside a ticked box said the opposite. -->
                  <span
                    class="text-sm font-medium text-text-secondary"
                    :class="{ 'sr-only': card.single.reserved }"
                  >
                    {{
                      card.single.reserved
                        ? t("detailSession.textList.reserved")
                        : card.single.selected
                          ? t(
                              readNow
                                ? "detailSession.textList.picked"
                                : "detailSession.textList.selected",
                            )
                          : t(
                              readNow
                                ? "detailSession.textList.pick"
                                : "detailSession.textList.reserve",
                            )
                    }}
                  </span>
                </label>
              </div>

              <div class="flex items-center gap-2 self-start">
                <router-link
                  :to="{
                    name: 'text-reading',
                    params: { textId: card.text.id },
                    query: { session: session.slug || session.id },
                  }"
                  class="btn btn-soft !px-3.5 !py-2 text-sm hover:!text-primary"
                  :title="t('detailSession.textList.readThisText')"
                  @click.stop="emit('read-clicked', card.text.id)"
                >
                  <AppIcon name="book-open" :size="15" />
                  {{ t("detailSession.textList.read") }}
                </router-link>
                <button
                  v-if="!card.single"
                  @click.stop="toggleTextExpansion(card.text.id)"
                  class="icon-btn"
                  :class="{ 'bg-black/5 text-text-primary dark:bg-white/10': card.expanded }"
                >
                  <FoldChevron :open="card.expanded" :size="15" />
                </button>
              </div>
            </div>
          </div>

          <!-- Statut global du texte -->
          <div class="px-5 pb-4">
            <!-- Texte à un seul chapitre réservé : réservé ou lu, par qui -->
            <div
              v-if="card.single?.reserved"
              class="flex flex-col sm:flex-row sm:items-center justify-between gap-3"
            >
              <span
                class="ph-sensitive chip"
                data-ph-mask
                :class="
                  card.single.completed
                    ? 'bg-green-600/10 text-green-700 dark:text-green-300'
                    : 'bg-amber-500/10 text-amber-700 dark:text-amber-200'
                "
              >
                <AppIcon :name="card.single.completed ? 'circle-check' : 'user-clock'" :size="12" />
                {{
                  card.single.completed
                    ? t("detailSession.textList.readBy", {
                        name: reservedByName(card.single.reservedBy),
                      })
                    : t(
                        readNow
                          ? "detailSession.textList.beingReadBy"
                          : "detailSession.textList.reservedBy",
                        { name: reservedByName(card.single.reservedBy) },
                      )
                }}
              </span>

              <!-- Read or not, only for our own reservation: the ring every
                   list marks with (CheckMark), not a switch. -->
              <button
                v-if="card.single.canCancel"
                type="button"
                role="checkbox"
                class="inline-flex min-h-11 items-center gap-2 self-start text-xs font-medium text-text-secondary"
                :aria-checked="card.single.completed"
                :aria-label="t('detailSession.textList.completed')"
                @click.stop="toggleSingle(card)"
              >
                <CheckMark :checked="card.single.completed" :size="20" />
                {{ t("detailSession.textList.completed") }}
              </button>
            </div>
            <!-- Pour les textes à plusieurs chapitres -->
            <div v-else-if="!card.single">
              <span
                v-if="card.status.status === 'fully_reserved'"
                class="ph-sensitive chip"
                data-ph-mask
                :class="
                  card.fullyRead
                    ? 'bg-green-600/10 text-green-700 dark:text-green-300'
                    : 'bg-red-600/10 text-red-700 dark:text-red-300'
                "
              >
                <AppIcon v-if="card.fullyRead" name="circle-check" :size="12" />
                {{
                  card.fullyRead
                    ? t("detailSession.textList.readBy", {
                        name: reservedByName(card.status.reservedBy),
                      })
                    : t("detailSession.textList.reservedBy", {
                        name: reservedByName(card.status.reservedBy),
                      })
                }}
              </span>
              <span
                v-else-if="card.status.status === 'partially_reserved'"
                class="chip bg-amber-500/10 text-amber-700 dark:text-amber-200"
              >
                {{ t("detailSession.textList.partiallyReserved") }}
              </span>
              <!-- "Available" stays without a color: green says "read"
                   everywhere else (the ring, the reader's button), and two
                   meanings for one tint made the list unreadable. Nothing =
                   free, a color = someone has it. The same chip as at the
                   chapter level, further down. -->
              <span v-else class="chip bg-black/5 text-text-secondary dark:bg-white/10">
                {{ t("detailSession.textList.available") }}
              </span>
            </div>
            <span v-else class="chip bg-black/5 text-text-secondary dark:bg-white/10">
              {{ t("detailSession.textList.available") }}
            </span>
          </div>

          <!-- The chapters of the text (unfolded), only when there are several -->
          <CollapseTransition>
            <div v-if="card.expanded">
              <div class="px-5 pb-1 flex items-center justify-between gap-3">
                <h5 class="text-xs font-semibold text-text-secondary">
                  {{
                    t("detailSession.textList.availableSections", {
                      count: card.text.totalSections,
                    })
                  }}
                </h5>
                <button
                  v-if="card.availableCount > 1"
                  @click.stop="emit('toggle-select-all', card.text.id)"
                  class="text-xs font-semibold text-primary hover:underline"
                >
                  {{
                    card.allAvailableSelected
                      ? t("detailSession.textList.deselectAll")
                      : t("detailSession.textList.selectAll")
                  }}
                </button>
              </div>

              <!-- No maximum height: a scroll per card, inside the page's own
                   scroll, made the bottom chapters impossible to reach. -->
              <div class="p-2">
                <!-- One of our reservations is swiped right once read, back to
                     undo; the other rows do not move. -->
                <SwipeRow
                  v-for="row in card.rows"
                  :key="row.chapter"
                  own-ring
                  :done="row.completed"
                  :disabled="!(row.reserved && row.canCancel)"
                  :label="t('detailSession.textList.readToggle')"
                  @toggle="emit('toggle-completion', card.text.id, row.chapter)"
                >
                  <div
                    class="flex items-center justify-between py-2.5 px-3 rounded-sm transition-colors cursor-pointer select-none"
                    :class="{
                      'bg-green-600/5 hover:bg-green-600/10 dark:bg-green-500/10 dark:hover:bg-green-500/15':
                        row.completed,
                      'bg-amber-500/10 hover:bg-amber-500/15 dark:bg-amber-500/5 dark:hover:bg-amber-500/10':
                        row.reserved && !row.completed,
                      'hover:bg-black/[0.03] dark:hover:bg-white/5': !row.reserved,
                      'opacity-60 cursor-not-allowed': row.locked,
                    }"
                    @click="!row.locked && emit('item-click', card.text.id, row.chapter)"
                  >
                    <!-- Checkbox + Chapitre -->
                    <div class="flex items-center gap-3 flex-shrink-0">
                      <input
                        type="checkbox"
                        class="w-4 h-4 rounded accent-primary pointer-events-none"
                        :checked="row.reserved || row.selected"
                        :disabled="row.locked"
                      />
                      <span class="font-medium text-sm text-text-primary"
                        >{{ t("common.chapter") }} {{ formatNumberWithHebrew(row.chapter) }}</span
                      >
                    </div>

                    <!-- Status, at the end of the row -->
                    <div class="flex items-center gap-3">
                      <!-- Reserved -->
                      <template v-if="row.reserved">
                        <!-- Read or not, only for our reservations: the row is
                           swiped (SwipeRow), or its ring touched. -->
                        <CheckRing
                          v-if="row.canCancel"
                          :checked="row.completed"
                          :label="t('detailSession.textList.readToggle')"
                          :title="t('detailSession.textList.readToggle')"
                          :target="36"
                          :size="20"
                          @toggle="emit('toggle-completion', card.text.id, row.chapter)"
                        />

                        <!-- Badge de statut compact -->
                        <span
                          class="ph-sensitive chip"
                          data-ph-mask
                          :class="
                            row.completed
                              ? 'bg-green-600/10 text-green-700 dark:text-green-300'
                              : 'bg-amber-500/10 text-amber-700 dark:text-amber-200'
                          "
                        >
                          <AppIcon :name="row.completed ? 'check' : 'user'" :size="11" />
                          {{ row.reservedBy || t("detailSession.textList.reserved") }}
                        </span>
                      </template>

                      <!-- Selected (waiting to be confirmed) -->
                      <span v-else-if="row.selected" class="chip bg-primary/10 text-primary">
                        <AppIcon name="plus" :size="11" />
                        {{ t("detailSession.textList.selected") }}
                      </span>

                      <!-- Si disponible -->
                      <span v-else class="chip bg-black/5 text-text-secondary dark:bg-white/10">
                        {{ t("detailSession.textList.available") }}
                      </span>

                      <!-- Lien lecture interne -->
                      <router-link
                        :to="{
                          name: 'text-reading-section',
                          params: { textId: card.text.id, section: row.chapter },
                          query: { session: session.slug || session.id },
                        }"
                        class="w-8 h-8 flex items-center justify-center rounded-control text-text-secondary hover:text-primary hover:bg-black/5 dark:hover:bg-white/10 transition-colors flex-shrink-0"
                        :title="t('detailSession.textList.readThisChapter')"
                        @click.stop="emit('read-clicked', card.text.id, row.chapter)"
                      >
                        <AppIcon name="book-reader" :size="16" />
                      </router-link>
                    </div>
                  </div>
                </SwipeRow>
              </div>
            </div>
          </CollapseTransition>
        </div>
      </div>
    </div>
  </div>
</template>
