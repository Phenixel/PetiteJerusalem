import { computed, type Ref } from "vue";
import { useI18n } from "vue-i18n";
import { useRouter } from "vue-router";
import { useToast } from "../../../composables/useToast";
import type { Session, TextStudy } from "../../../models/models";
import { EnumTypeTextStudy } from "../../../models/typeTextStudy";
import { analyticsService } from "../../../services/analyticsService";
import type { User } from "../../../services/authService";
import { sessionService } from "../../../services/sessionService";
import { isOffline } from "../../../services/userPreferencesService";

/** The random draw of a Tehilim chain: one tap, and a free psalm opens. */
export function useRandomDraw(options: {
  session: Ref<Session | null>;
  textStudies: Ref<TextStudy[]>;
  currentUser: Ref<User | null>;
  isSlotReserved: (textStudyId: string, section?: number) => boolean;
}) {
  const { session, textStudies, currentUser, isSlotReserved } = options;
  const { t } = useI18n();
  const router = useRouter();
  const toast = useToast();

  const availableCount = computed(
    () => textStudies.value.filter((text) => !isSlotReserved(text.id, 1)).length,
  );

  /** Nothing left to draw, no card: it would only offer a dead button. */
  const isOffered = computed(
    () => session.value?.type === EnumTypeTextStudy.Tehilim && availableCount.value > 0,
  );

  /**
   * Opens a free psalm, drawn at random, with nothing asked first: even a
   * visitor who filled in nothing leaves with a text.
   *
   * The draw itself is local and instant; the booking is what costs a round
   * trip to Firestore (a transaction, which reads the document on the server
   * before it writes). Waiting for it here left the reader in front of a
   * spinning button for a text already chosen: the page opens at once, and
   * the reading page books while the text shows.
   */
  function draw(): void {
    const current = session.value;
    if (!current) return;

    analyticsService.capture("random_tehilim_clicked", {
      session_id: current.id,
      available_count: availableCount.value,
      is_guest: currentUser.value == null,
      source: "session_page",
    });

    // A booking is a Firestore transaction, which does not run offline: said
    // here, rather than opening a reading nobody can hold.
    if (isOffline()) {
      toast.error(t("detailSession.randomDraw.offline"));
      return;
    }

    const text = sessionService.pickRandomAvailableText(current, textStudies.value);
    if (!text) {
      toast.error(t("detailSession.randomDraw.noneAvailable"));
      return;
    }

    void router.push({
      name: "text-reading",
      params: { textId: text.id },
      query: { session: current.slug ?? current.id, tirage: "1" },
    });
  }

  return { isOffered, draw };
}
