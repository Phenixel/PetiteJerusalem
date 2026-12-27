import { computed, ref, watch, type ComputedRef, type Ref } from "vue";
import { useI18n } from "vue-i18n";
import type { PrayerName, Session, TextStudyReservation } from "../../models/models";
import type { User } from "../../services/authService";
import { analyticsService } from "../../services/analyticsService";
import { useConfirm } from "../../composables/useConfirm";
import { useRandomDraw } from "../../composables/useRandomDraw";
import {
  useSessionReservation,
  type SessionService,
} from "../../composables/useSessionReservation";

export interface ChainReadingOptions {
  /** `?session=`, null outside of a chain. */
  sessionSlug: Ref<string | null>;
  /** The page was opened by a draw (`?tirage=1`). */
  drawn: Ref<boolean>;
  /** The address is still the reader's (see useHeldRoute). */
  here: Ref<boolean>;
  textId: Ref<string>;
  /** What is reserved: the chapter, 1 for a text of one section, undefined on the list. */
  unit: ComputedRef<number | undefined>;
  /** Shows another text of the chain in place of this one, from its top. */
  openText: (textId: string) => void;
  /** "Back": to the chain. */
  exit: () => void;
}

/**
 * The text read for a reading chain (`?session=`): the chain it belongs to,
 * the reservation of the passage on the screen, and the random draw. The
 * page only shows the frame (SessionReservationCard, `cardProps`).
 */
export function useChainReading(options: ChainReadingOptions) {
  const { sessionSlug, drawn, here, textId, unit } = options;
  const { t } = useI18n();
  const { confirm } = useConfirm();

  const session = ref<Session | null>(null);
  const currentUser = ref<User | null>(null);
  const form = ref({ name: "", email: "" });
  /** Perpetual chain: the names one reads for (see PrayerNamesLine). */
  const prayerNames = ref<PrayerName[]>([]);

  /**
   * The service of the reading chains, loaded with the first chain (`load`):
   * it brings the whole Firestore SDK with it (about 170 kB gzip), which every
   * reader of a psalm used to wait for before seeing the text, chain or not.
   * Every use sits behind `session.value`, which this service alone fills.
   * Held by initialBundle.test.ts.
   */
  let sessionService!: SessionService;
  const service = () => sessionService;

  const isSessionMode = computed(() => sessionSlug.value !== null && session.value !== null);
  const isRandomDraw = computed(() => isSessionMode.value && drawn.value);

  const guestIntroText = computed(() =>
    reservations.guestEmailRequired.value
      ? t("textReading.guestIntro")
      : t("textReading.guestIntroNameOnly"),
  );

  const reservations = useSessionReservation({
    session,
    currentUser,
    form,
    service,
    source: "reading_page",
    texts: {
      guestIntro: () => guestIntroText.value,
      reserveSuccess: () => t("textReading.reserveSuccess"),
      reserveError: () => t("textReading.reserveError"),
      cancelError: () => t("textReading.cancelError"),
      updateError: () => t("textReading.updateError"),
    },
    onGone: () => draw.sayLost(),
  });

  const findReservation = (section: number | undefined): TextStudyReservation | null =>
    reservations.reservationAt(textId.value, section);
  const current = computed(() => findReservation(unit.value));
  const isMine = computed(() => reservations.isMine(current.value));

  const draw = useRandomDraw({
    session,
    currentUser,
    form,
    service,
    reservations,
    textId,
    unit,
    current,
    isRandomDraw,
    here,
    openText: options.openText,
  });

  const showReservationBar = computed(
    () => isSessionMode.value && unit.value !== undefined && !draw.isClaiming.value,
  );
  const reservedStatus = computed(() => {
    if (!session.value || unit.value === undefined) return { isReserved: false } as const;
    return sessionService.isTextOrSectionReserved(textId.value, unit.value, session.value);
  });
  /** Who holds the section, when it is someone else. */
  const reservedByName = computed(() =>
    "reservedBy" in reservedStatus.value ? (reservedStatus.value.reservedBy ?? null) : null,
  );

  // The way into the reservation funnel: the reader reaches a free section and
  // the reservation bar shows. It was the missing step between session_viewed
  // and reservation_confirm_clicked: the loss to measure is there, between
  // seeing the form and pressing "Confirmer".
  const canReserveNow = computed(
    () => showReservationBar.value && !reservedStatus.value.isReserved,
  );

  // Once per place only: going from text to text (goToText) does not create
  // the component again, and the guest form changes the computeds at each key.
  let lastReservationStartKey: string | null = null;
  watch([canReserveNow, unit], ([canReserve, place]) => {
    if (!canReserve || !session.value) return;
    const key = `${session.value.id}#${textId.value}#${place}`;
    if (lastReservationStartKey === key) return;
    lastReservationStartKey = key;
    analyticsService.capture("reservation_started", {
      session_id: session.value.id,
      text_type: session.value.type,
      sections_count: 1,
      is_guest: currentUser.value == null,
      source: "reading_page",
    });
  });

  // The same signal as on the page of the chain: the first key in the guest
  // form, once per visit (see trackGuestFormFilled in DetailSession.vue).
  let hasTrackedGuestForm = false;
  function trackGuestFormFilled(field: "name" | "email"): void {
    if (hasTrackedGuestForm || !session.value) return;
    hasTrackedGuestForm = true;
    analyticsService.capture("guest_form_filled", {
      session_id: session.value.id,
      field,
      // Always true here: the form only shows on a free section already open,
      // there is nothing to tick first.
      has_selection: true,
      source: "reading_page",
    });
  }

  async function reserve(): Promise<void> {
    if (unit.value !== undefined) await reservations.reserve(textId.value, unit.value);
  }

  async function cancel(): Promise<void> {
    const reservation = current.value;
    const from = textId.value;
    if (!reservation || !isMine.value) return;
    // « Annuler » as a way out of « Annuler cette réservation ? » said both.
    const sure = await confirm({
      title: t("textReading.cancelConfirm"),
      confirmLabel: t("textReading.cancel"),
      cancelLabel: t("textReading.keep"),
      danger: true,
    });
    if (!sure) return;
    // In a draw, cancelling is giving this text up: the reader is brought
    // back to the chain, where they can draw another one. Unless they left
    // for another page or text while the server answered: they are where they
    // wanted to go.
    if ((await reservations.cancel(reservation)) && draw.stillReading(from)) options.exit();
  }

  async function toggleRead(): Promise<void> {
    if (current.value) await reservations.toggleRead(current.value);
  }

  /** Reads the chain, once the text is on the screen. */
  async function load(): Promise<void> {
    // Left while the text was loading: nothing is reserved for who has gone.
    if (!sessionSlug.value || !here.value) return;
    // The chain may be missing (deleted, offline) without the text itself
    // missing: the reader stays usable, only the reservation bar does not
    // appear.
    try {
      ({ sessionService } = await import("../../services/sessionService"));
      currentUser.value = await sessionService.getCurrentUser();
      session.value = await sessionService.resolveSession(sessionSlug.value);
    } catch (e) {
      console.error("Chaîne de lecture indisponible:", e);
    }
    // Perpetual chain: for whom one reads. The service only loads there;
    // without the names, the reading takes place all the same.
    const chain = session.value;
    if (chain?.perpetual) {
      void import("../../services/prayerNameService")
        .then(({ prayerNameService }) =>
          prayerNameService.board(chain.id, currentUser.value?.id ?? null),
        )
        .then((board) => {
          prayerNames.value = board.listed;
        })
        .catch((e) => console.error("Noms de la chaîne indisponibles:", e));
    }
    draw.claimOnArrival();
  }

  /** What the two frames, above the text and under it, share. */
  const cardProps = computed(() => ({
    sessionSlug: sessionSlug.value ?? "",
    sessionName: session.value?.name ?? "",
    isMine: isMine.value,
    isCompleted: current.value?.isCompleted ?? false,
    isReserved: reservedStatus.value.isReserved,
    reservedBy: reservedByName.value,
    isReserving: reservations.isReserving.value,
    isGuest: !currentUser.value,
    guestIntroText: guestIntroText.value,
    guestEmailRequired: reservations.guestEmailRequired.value,
    canDrawAnother: isRandomDraw.value,
    isDrawing: draw.isDrawingAnother.value,
    onToggleRead: toggleRead,
    onCancel: cancel,
    onReserve: reserve,
    onDrawAnother: draw.drawAnother,
    onGuestFirstInput: trackGuestFormFilled,
  }));

  return { isSessionMode, showReservationBar, findReservation, prayerNames, form, cardProps, load };
}
