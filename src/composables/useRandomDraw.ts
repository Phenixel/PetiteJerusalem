import { onBeforeUnmount, onMounted, ref, watch, type Ref } from "vue";
import { useI18n } from "vue-i18n";
import { onBeforeRouteLeave } from "vue-router";
import type { Session, TextStudyReservation } from "../models/models";
import type { User } from "../services/authService";
import type { ReservationForm } from "../services/reservationService";
import { ReservationGoneError } from "../services/appError";
import { analyticsService } from "../services/analyticsService";
import { isPerpetual, isRoundFinished, waitForNextRound } from "../services/perpetualChain";
import { isOffline } from "../services/userPreferencesService";
import { staysUnderPageSheet } from "../router/pageSheet";
import { useScrollFrame } from "./useScrollFrame";
import { useToast } from "./useToast";
import type { SessionReservations, SessionService } from "./useSessionReservation";

/** Between two checks of the time left: rare enough to cost nothing. */
const RENEW_CHECK_MS = 5 * 60 * 1000;
/** With less than this left, the term is put off. */
const RENEW_WHEN_REMAINING_MS = 20 * 60 * 1000;
/**
 * Beyond this silence (no scroll, no key, the tab never back in front), the
 * page is taken as abandoned: no more renewal, and the text can be taken
 * again at its term. It tells "I have been reading for two hours" from "I
 * left the tab open before going out".
 */
const PRESENCE_WINDOW_MS = 30 * 60 * 1000;
/** What going back to the chain waits for the draw to be given back, at most. */
const RELEASE_BEFORE_CHAIN_MS = 1500;

export interface RandomDrawOptions {
  session: Ref<Session | null>;
  currentUser: Ref<User | null>;
  form: Ref<ReservationForm>;
  service: () => SessionService;
  reservations: SessionReservations;
  /**
   * The text on the screen, its section (undefined until it is known, the
   * text still loading), and the reservation that holds them.
   */
  textId: Ref<string>;
  unit: Ref<number | undefined>;
  current: Ref<TextStudyReservation | null>;
  /** The page was reached by a draw (`?tirage=1`), in a chain. */
  isRandomDraw: Ref<boolean>;
  /** The address is still the page's (see useHeldRoute). */
  here: Ref<boolean>;
  /** Shows another text of the chain in place of this one, from its top. */
  openText: (textId: string) => void;
}

export interface RandomDraw {
  /** The reservation of the draw is on its way, the text already on the screen. */
  isClaiming: Ref<boolean>;
  isDrawingAnother: Ref<boolean>;
  /**
   * Reserves the text drawn, once the chain and the text are there. On
   * arrival only: going to the next or the previous text reserves nothing,
   * and `drawAnother` makes its own.
   */
  claimOnArrival: () => void;
  drawAnother: () => Promise<void>;
  /** To say that the text drawn went to someone else. */
  sayLost: () => void;
  /** Whether the reader is still in front of the text an action left from. */
  stillReading: (startedOnTextId: string) => boolean;
}

/**
 * The random draw of a reading chain ("Tirer un Téhilim", `?tirage=1`): the
 * reading page carries all of it. The text is already on the screen, its
 * reservation is made here; if it does not suit, another one is drawn; and if
 * the reader goes away without marking it read, the reservation is given
 * back, not to hold a text nobody will read.
 */
export function useRandomDraw(options: RandomDrawOptions): RandomDraw {
  const { session, currentUser, form, service, reservations } = options;
  const { textId, unit, current, isRandomDraw, here } = options;
  const { t } = useI18n();
  const toast = useToast();
  const { isMine } = reservations;

  /**
   * The frame is hidden until the reservation lands: showing "Réserver" for
   * half a second, then turning to "Vous avez réservé ce passage", would let
   * one believe there is something to do while everything is under way.
   */
  const isClaiming = ref(false);
  const isDrawingAnother = ref(false);

  /**
   * The reservation made on arrival, as long as it is in flight. The page of
   * the chain goes on without waiting for the Firestore transaction: the text
   * shows while the reservation leaves. Whatever decides of its fate (going
   * away, drawing another) must therefore wait for it first, or it would rule
   * on a reservation that does not exist yet.
   */
  let pendingClaim: Promise<void> | null = null;

  /**
   * The reservations made by a draw from this page. They alone are given back
   * when one leaves without reading: on the perpetual chain, a place reserved
   * by hand carries a term too (24 hours, set by the Cloud Function), and the
   * term alone no longer tells a draw from a choice.
   */
  const drawnReservationIds = new Set<string>();

  /**
   * A draw of this reader's, to give back if they leave without reading.
   * Outside of the perpetual chain, only a drawn reservation carries a term:
   * that lets a draw of an earlier visit, opened again here, go too.
   *
   * The term is required in every case: marked read, the reservation becomes
   * lasting and loses it (see toggleRead). Marked unread again, it stays the
   * reader's, even drawn from here; they do not give it back by leaving.
   */
  function isOwnUnreadDraw(s: Session, r: TextStudyReservation): boolean {
    if (r.isCompleted || service().isReservationExpired(r)) return false;
    if (r.expiresAt === undefined) return false;
    if (!isMine(r)) return false;
    return drawnReservationIds.has(r.id) || !isPerpetual(s);
  }

  /**
   * Is the reader still in front of the text the action left from? A
   * reservation leaves without holding the navigation back: when it returns,
   * the page may have been left, and replacing the route would bring the
   * reader back by force.
   */
  function stillReading(startedOnTextId: string): boolean {
    return here.value && isRandomDraw.value && textId.value === startedOnTextId;
  }

  function captureDrawn(s: Session): void {
    analyticsService.capture("reservation_completed", {
      session_id: s.id,
      text_type: s.type,
      sections_count: 1,
      is_guest: currentUser.value == null,
      guest_has_email: currentUser.value == null && form.value.email.trim() !== "",
      source: "random_button",
    });
  }

  function drawFailed(s: Session, e: unknown): void {
    analyticsService.capture("reservation_failed", {
      session_id: s.id,
      reason: "error",
      error_message: e instanceof Error ? e.message : String(e),
      source: "random_button",
    });
    toast.errorFromException(e, t("textReading.reserveError"));
  }

  /**
   * Reserves the text drawn, on arrival on the page. The text was already
   * announced to the reader: it comes first, and they are only moved if
   * someone took it in the meantime.
   */
  async function claimDrawnText(): Promise<void> {
    const s = session.value;
    if (!s || unit.value === undefined) return;
    // Already mine (back on a reading under way, a link opened again).
    if (isMine(current.value)) return;

    const from = textId.value;
    const textStudies = service().getSessionTextStudies(s);
    // The text announced comes first, unless it was taken on the way: no use
    // spending a transaction to be refused, another is kept and shown.
    const announced = service().isTextOrSectionReserved(from, unit.value, s).isReserved
      ? null
      : (textStudies.find((text) => text.id === from) ?? null);

    isClaiming.value = true;
    try {
      const result = await service().reserveRandomAvailableText(
        s,
        textStudies,
        currentUser.value,
        form.value,
        t("detailSession.randomDraw.anonymous"),
        announced,
      );
      if (!result) {
        toast.info(t("detailSession.randomDraw.noneAvailable"));
        return;
      }
      drawnReservationIds.add(result.reservation.id);
      s.reservations = [...s.reservations, result.reservation];
      captureDrawn(s);
      // The text announced was taken on the way: the one really kept is
      // shown, unless the reader has already gone.
      if (result.text.id !== from && stillReading(from)) options.openText(result.text.id);
    } catch (e) {
      drawFailed(s, e);
    } finally {
      isClaiming.value = false;
    }
  }

  let lastActivityAt = Date.now();
  let renewTimer: ReturnType<typeof setInterval> | null = null;

  function noteReadingActivity(): void {
    lastActivityAt = Date.now();
  }

  function onVisibilityChange(): void {
    if (document.visibilityState === "visible") noteReadingActivity();
  }

  /** The place went to someone else: said to the reader, not as a failure. */
  function sayLost(): void {
    toast.info(t("textReading.drawLost"));
  }

  /**
   * Puts the term of the draw off as long as the reader is there. Without
   * it, a reading longer than an hour would see its text taken under one's
   * eyes; with it, only a page really abandoned lets the term fall.
   */
  async function renewDrawIfNeeded(): Promise<void> {
    const s = session.value;
    const r = current.value;
    if (!s || !r || r.expiresAt === undefined || r.isCompleted || !isMine(r)) return;
    if (Date.now() - lastActivityAt > PRESENCE_WINDOW_MS) return;
    if (new Date(r.expiresAt).getTime() - Date.now() > RENEW_WHEN_REMAINING_MS) return;

    try {
      r.expiresAt = await service().renewRandomReservation(s.id, r.id);
      s.reservations = [...s.reservations];
    } catch (e) {
      if (e instanceof ReservationGoneError) {
        reservations.forget(r.id);
        sayLost();
        return;
      }
      // Network cut, write refused: without noise. At worst the term falls
      // and the text is given back, which is just what the term is for.
      console.error("Renouvellement du tirage impossible :", e);
    }
  }

  // A scroll is a sign of presence, like a key or a finger.
  const scrollFrame = useScrollFrame();
  watch(() => scrollFrame.value.scrollY, noteReadingActivity);

  /** Cuts the wait for the next round when the reader leaves the page. */
  const nextRoundWait = new AbortController();

  onMounted(() => {
    window.addEventListener("pointerdown", noteReadingActivity, { passive: true });
    window.addEventListener("keydown", noteReadingActivity, { passive: true });
    document.addEventListener("visibilitychange", onVisibilityChange);
    renewTimer = setInterval(() => void renewDrawIfNeeded(), RENEW_CHECK_MS);
  });

  onBeforeUnmount(() => {
    nextRoundWait.abort();
    window.removeEventListener("pointerdown", noteReadingActivity);
    window.removeEventListener("keydown", noteReadingActivity);
    document.removeEventListener("visibilitychange", onVisibilityChange);
    if (renewTimer !== null) clearInterval(renewTimer);
    renewTimer = null;
    // Left for good while the times' window was over it: see the route guard.
    if (underPageSheet) void releaseUnread();
  });

  /**
   * Perpetual chain: the local copy of the chain dates from the opening of
   * the page. When it has no free place left, the chain may have started
   * again since, and it has when the reader has just read the last Tehilim
   * of the round. It is read again; if its round is all read, the Cloud
   * Function has not reset it yet (cold start): this is said, and the next
   * round is waited for by a few bounded tries (waitForNextRound). Gives the
   * chain read again, or null if the next round did not come.
   */
  async function refreshPerpetualChain(s: Session): Promise<Session | null> {
    const load = () => service().getSessionById(s.id);
    let latest = await load();
    if (latest && isRoundFinished(latest)) {
      toast.info(t("perpetual.roundDone"));
      latest = await waitForNextRound(latest, load, { signal: nextRoundWait.signal });
    }
    if (!latest || nextRoundWait.signal.aborted) return null;
    if (!Array.isArray(latest.reservations)) latest.reservations = [];
    return latest;
  }

  async function drawAnother(): Promise<void> {
    let s = session.value;
    if (!s || isDrawingAnother.value) return;
    const from = textId.value;
    // The reservation of the arrival may still be in flight: without this
    // wait, a text not reserved yet would be given back, and stay taken.
    await pendingClaim;
    analyticsService.capture("random_tehilim_clicked", {
      session_id: s.id,
      is_guest: currentUser.value == null,
      source: "reading_page",
    });
    if (isOffline()) {
      toast.error(t("detailSession.randomDraw.offline"));
      return;
    }
    isDrawingAnother.value = true;
    try {
      const reserve = (chain: Session) =>
        service().reserveRandomAvailableText(
          chain,
          service().getSessionTextStudies(chain),
          currentUser.value,
          form.value,
          t("detailSession.randomDraw.anonymous"),
        );
      let result = await reserve(s);
      if (!result && isPerpetual(s)) {
        const latest = await refreshPerpetualChain(s);
        // Page left during the wait: nothing to say, nothing to draw.
        if (nextRoundWait.signal.aborted) return;
        if (latest) {
          session.value = latest;
          s = session.value;
          result = await reserve(s);
        }
      }
      if (!result) {
        toast.info(t("detailSession.randomDraw.noneAvailable"));
        return;
      }

      // The new draw first, then the release: were nothing left, the reader
      // keeps at least the text they have. It joins the local state before
      // the release: if that one fails (network cut), it is theirs all the
      // same, and followed. Only a draw is given back; a place chosen by hand
      // is not returned to draw another.
      drawnReservationIds.add(result.reservation.id);
      const previous = current.value;
      s.reservations = [...s.reservations, result.reservation];
      if (previous && isOwnUnreadDraw(s, previous)) {
        try {
          await service().deleteReservation(s.id, previous.id);
          s.reservations = s.reservations.filter((x) => x.id !== previous.id);
          drawnReservationIds.delete(previous.id);
          analyticsService.capture("reservation_cancelled", {
            session_id: s.id,
            is_guest: currentUser.value == null,
            source: "random_redraw",
          });
        } catch (e) {
          // The previous one will expire by itself within the hour.
          console.error("Libération du tirage précédent impossible :", e);
        }
      }

      captureDrawn(s);
      noteReadingActivity();
      if (stillReading(from)) options.openText(result.text.id);
    } catch (e) {
      drawFailed(s, e);
    } finally {
      isDrawingAnother.value = false;
    }
  }

  /**
   * Gives back the draw left unread on `forTextId`. Only reservations that
   * come from the draw are concerned: one chosen by hand is never touched.
   */
  async function releaseUnread(forTextId: string = textId.value): Promise<void> {
    // These two reads must stay BEFORE any `await`: the function is called
    // from a navigation guard, and it would go on after the change of route,
    // when `?tirage=1` is gone from the address. Waiting first would mean
    // never giving anything back again when leaving the page.
    const isDraw = isRandomDraw.value;
    const s = session.value;
    if (!isDraw || !s) return;

    // The reservation of the arrival may still be in flight: what is not
    // made yet cannot be given back.
    await pendingClaim;

    // The draw of this text, and it alone: neither a place chosen by hand,
    // nor an old expired draw of the same text, which the server has already
    // removed (giving that one back would leave the new one taken an hour).
    const r = s.reservations.find((x) => x.textStudyId === forTextId && isOwnUnreadDraw(s, x));
    if (!r) return;
    s.reservations = s.reservations.filter((x) => x.id !== r.id);
    drawnReservationIds.delete(r.id);
    try {
      await service().deleteReservation(s.id, r.id);
      analyticsService.capture("reservation_cancelled", {
        session_id: s.id,
        is_guest: currentUser.value == null,
        source: "random_leave",
      });
    } catch (e) {
      // The reader's leaving is never held for this: at worst, the term will
      // free the text by itself in an hour.
      console.error("Erreur lors de la libération du tirage :", e);
    }
  }

  // Another text on the same page (next, previous): the same rule as when
  // leaving, the draw left unread is given back. After "Un autre Téhilim",
  // the old draw has already been withdrawn: nothing to do.
  watch(textId, (_, previous) => {
    if (previous) void releaseUnread(previous);
  });

  // Leaving the page (back to the chain, elsewhere) without having read: the
  // text drawn is given back for someone else to take.
  //
  // Towards the page of the chain, the navigation waits for the release, a
  // second and a half at most: that page reads the chain on arrival, and read
  // it between the making of the draw and its withdrawal. It then showed the
  // text as reserved by the reader, with its "Lu" switch, which answered
  // "Réservation introuvable" (section_mark_read_failed, September 2026).
  // Elsewhere, the release delays nothing.
  //
  // The times opened as a window over this page (router/pageSheet.ts) do not
  // leave it: the draw is kept, and released when the page really goes (the
  // route guard does not run a second time then).
  let underPageSheet = false;
  onBeforeRouteLeave((to, from) => {
    underPageSheet = staysUnderPageSheet(to, from);
    if (underPageSheet) return;
    const releasing = releaseUnread();
    if (to.name !== "detail-session") return;
    return Promise.race([
      releasing,
      new Promise((resolve) => setTimeout(resolve, RELEASE_BEFORE_CHAIN_MS)),
    ]).then(() => undefined);
  });

  return {
    isClaiming,
    isDrawingAnother,
    claimOnArrival: () => {
      if (isRandomDraw.value && here.value) pendingClaim = claimDrawnText();
    },
    drawAnother,
    sayLost,
    stillReading,
  };
}
