import { computed, ref, type ComputedRef, type Ref } from "vue";
import type { Session, TextStudyReservation } from "../models/models";
import type { User } from "../services/authService";
import type { ReservationForm } from "../services/reservationService";
import type { sessionService as SessionServiceInstance } from "../services/sessionService";
import { ReservationGoneError, SlotTakenError } from "../services/appError";
import { analyticsService } from "../services/analyticsService";
import { useToast } from "./useToast";

export type SessionService = typeof SessionServiceInstance;

/** What a page of a reading chain gives to `useSessionReservation`. */
export interface SessionReservationOptions {
  /** The chain on the screen; its `reservations` are kept up to date here. */
  session: Ref<Session | null>;
  currentUser: Ref<User | null>;
  /** The guest's name and email, as typed. */
  form: Ref<ReservationForm>;
  /**
   * The service, asked for at each use: the reader loads it on demand, with
   * the first chain (it brings the whole Firestore SDK). A type import only
   * here, for the same reason: `initialBundle.test.ts` holds it.
   */
  service: () => SessionService;
  /** `source` of the events of a reservation, and of those of a mark. */
  source: string;
  markSource?: string;
  /** What the page says. Functions, read when it is said: the language may change. */
  texts: {
    /** To a guest whose name, or email, is missing. */
    guestIntro: () => string;
    reserveSuccess: () => string;
    reserveError: () => string;
    cancelError: () => string;
    updateError: () => string;
  };
  /**
   * The place went to someone else (an expired draw): its reservation has
   * left the chain. By default the error's own message is shown.
   */
  onGone?: () => void;
}

export interface SessionReservations {
  /** A write is on its way: the commands wait. */
  isReserving: Ref<boolean>;
  /** Does the creator ask guests for an email? Off on the older chains. */
  guestEmailRequired: ComputedRef<boolean>;
  /** The reservation that holds a place; a draw that expired unread holds none. */
  reservationAt: (textStudyId: string, section: number | undefined) => TextStudyReservation | null;
  /** Is it this reader's, by account or by this device? */
  isMine: (reservation: TextStudyReservation | null) => boolean;
  /** Takes a place; false when it could not be, the reader has been told why. */
  reserve: (textStudyId: string, section: number) => Promise<boolean>;
  /** Gives a place back, without asking; false when it could not be. */
  cancel: (reservation: TextStudyReservation) => Promise<boolean>;
  /** Marks a place read, or unread again. */
  toggleRead: (reservation: TextStudyReservation) => Promise<boolean>;
  /** Takes a reservation out of the local chain, without writing. */
  forget: (reservationId: string) => void;
}

/**
 * Reserving a place of a reading chain, giving it back, marking it read: the
 * three writes a chain knows, with what they change on the screen, what they
 * say to the reader and what they count. Nothing here knows the page: the
 * reader has one place in view, the page of the chain has them all.
 */
export function useSessionReservation(options: SessionReservationOptions): SessionReservations {
  const { session, currentUser, form, service, source, markSource = source, texts } = options;
  const toast = useToast();
  const isReserving = ref(false);
  const isGuest = () => currentUser.value == null;
  const messageOf = (e: unknown) => (e instanceof Error ? e.message : String(e));

  const guestEmailRequired = computed(() => session.value?.guestEmailRequired === true);

  function reservationAt(
    textStudyId: string,
    section: number | undefined,
  ): TextStudyReservation | null {
    if (!session.value || section === undefined) return null;
    return (
      session.value.reservations.find(
        (r) =>
          r.textStudyId === textStudyId &&
          r.section === section &&
          !service().isReservationExpired(r),
      ) ?? null
    );
  }

  function isMine(reservation: TextStudyReservation | null): boolean {
    return (
      !!reservation &&
      service().canUserDeleteReservation(reservation, currentUser.value, form.value.email)
    );
  }

  function forget(reservationId: string): void {
    const s = session.value;
    if (s) s.reservations = s.reservations.filter((r) => r.id !== reservationId);
  }

  async function reserve(textStudyId: string, section: number): Promise<boolean> {
    const s = session.value;
    if (!s) return false;
    analyticsService.capture("reservation_confirm_clicked", {
      session_id: s.id,
      sections_count: 1,
      is_guest: isGuest(),
      source,
    });
    if (isGuest() && (!form.value.name || (guestEmailRequired.value && !form.value.email))) {
      analyticsService.capture("reservation_failed", {
        session_id: s.id,
        reason: !form.value.name ? "missing_name" : "missing_email",
        source,
      });
      toast.info(texts.guestIntro());
      return false;
    }
    isReserving.value = true;
    try {
      const id = await service().createReservationForUser(
        s.id,
        textStudyId,
        section,
        currentUser.value,
        form.value,
        guestEmailRequired.value,
      );
      const local = service().createLocalReservation(
        id,
        textStudyId,
        section,
        currentUser.value,
        form.value,
      );
      s.reservations = [...s.reservations, local];
      analyticsService.capture("reservation_completed", {
        session_id: s.id,
        text_type: s.type,
        sections_count: 1,
        is_guest: isGuest(),
        guest_has_email: isGuest() && form.value.email.trim() !== "",
        source,
      });
      toast.success(texts.reserveSuccess());
      return true;
    } catch (e) {
      analyticsService.capture("reservation_failed", {
        session_id: s.id,
        reason: e instanceof SlotTakenError ? "conflict" : "error",
        error_message: messageOf(e),
        source,
      });
      // The section was taken while the passage was open: the chain is re-read
      // so the bar says who holds it instead of still offering it. Without it
      // the reader pressed "Reserve" again and again on the same section (four
      // attempts in one minute, in October 2026).
      if (e instanceof SlotTakenError) await service().refreshReservations(s);
      // The message shown comes from the error's code (errors.*), never from
      // the raw message of the service.
      toast.errorFromException(e, texts.reserveError());
      return false;
    } finally {
      isReserving.value = false;
    }
  }

  async function cancel(reservation: TextStudyReservation): Promise<boolean> {
    const s = session.value;
    if (!s) return false;
    isReserving.value = true;
    try {
      await service().deleteReservation(s.id, reservation.id);
      s.reservations = s.reservations.filter((r) => r.id !== reservation.id);
      analyticsService.capture("reservation_cancelled", {
        session_id: s.id,
        is_guest: isGuest(),
        source,
      });
      return true;
    } catch (e) {
      // A cancellation that fails leaves the section shown as reserved, and
      // the reader believes it was given back: it is counted.
      analyticsService.capture("reservation_cancel_failed", {
        session_id: s.id,
        is_guest: isGuest(),
        error_message: messageOf(e),
        source,
      });
      toast.errorFromException(e, texts.cancelError());
      return false;
    } finally {
      isReserving.value = false;
    }
  }

  async function toggleRead(reservation: TextStudyReservation): Promise<boolean> {
    const s = session.value;
    if (!s) return false;
    const next = !reservation.isCompleted;
    isReserving.value = true;
    try {
      await service().markReservationAsCompleted(s.id, reservation.id, next);
      reservation.isCompleted = next;
      // The transaction erased the term of the draw: the local state follows,
      // or marking it unread would bring an expired reservation back here
      // while it has become a lasting one in the database.
      if (next) delete reservation.expiresAt;
      s.reservations = [...s.reservations];
      analyticsService.capture("section_marked_read", {
        session_id: s.id,
        marked: next,
        is_guest: isGuest(),
        source: markSource,
      });
      return true;
    } catch (e) {
      analyticsService.capture("section_mark_read_failed", {
        session_id: s.id,
        marked: next,
        is_guest: isGuest(),
        error_message: messageOf(e),
        source: markSource,
      });
      // The draw had expired and someone took the place: it is not a failure,
      // it is a place lost, and it is said otherwise.
      if (e instanceof ReservationGoneError) {
        forget(reservation.id);
        if (options.onGone) {
          options.onGone();
          return false;
        }
      }
      toast.errorFromException(e, texts.updateError());
      return false;
    } finally {
      isReserving.value = false;
    }
  }

  return {
    isReserving,
    guestEmailRequired,
    reservationAt,
    isMine,
    reserve,
    cancel,
    toggleRead,
    forget,
  };
}
