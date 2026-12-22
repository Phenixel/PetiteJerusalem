import type { Session, TextStudy, TextStudyReservation, ReservationRecord } from "../models/models";
import { db } from "../firebase/firestore";
import { doc, runTransaction, type Transaction } from "firebase/firestore";
import { FirebaseError } from "firebase/app";
import { firestoreService } from "./firestoreService";
import { isReservationShape } from "./reservationShape";
import { looksLikeEmail, normalizeEmail, guestService } from "./guestService";
import { guestContactService, type ClaimableContact } from "./guestContactService";
import { writeBookingDocuments } from "./bookingDocuments";
import { analyticsService } from "./analyticsService";
import { moderationService } from "./moderationService";
import { dayOfRecord, dayRecordTextId, isPlaceRecord } from "./nichmatChain";
import {
  AccountGuestRenameError,
  GuestEmailInvalidError,
  GuestEmailNotKeptError,
  GuestEmailRequiredError,
  GuestNameRequiredError,
  ReservationGoneError,
  ReservationOwnerRequiredError,
  SessionMissingError,
  SlotTakenError,
} from "./appError";

// Les vues et les tests l'importent d'ici, avec le service qui la lève.
export { ReservationGoneError } from "./appError";

export interface ReservationForm {
  name: string;
  email: string;
}

/** What a booking may carry besides its slot and its reader. */
export interface BookingOptions {
  expiresAt?: string;
  /**
   * The email a guest left. It never goes into the session, which everyone
   * can read: it is written apart, for the chain's owner alone (see
   * guestContactService).
   */
  guestEmail?: string;
}

/** Un emplacement réservable : un chapitre précis, ou le texte entier. */
export interface ReservationSlot {
  textStudyId: string;
  section?: number;
}

/** Ce qu'il faut d'une réservation pour savoir si elle tient encore. */
type Expirable = { expiresAt?: string; isCompleted: boolean };

export type TextDisplayStatus = {
  status: "available" | "fully_reserved" | "partially_reserved";
  reservedBy: string | null;
};

/**
 * Durée de vie d'une réservation issue du tirage aléatoire : non lue au bout
 * d'une heure, elle est considérée comme abandonnée et redevient prenable.
 * Le filet ne sert qu'aux départs qu'on ne voit pas venir (onglet fermé,
 * application tuée) : quitter la page libère le texte tout de suite, et rester
 * dessus repousse l'échéance (voir renewReservationExpiry).
 */
export const RANDOM_RESERVATION_TTL_MS = 60 * 60 * 1000;

class ReservationService {
  /** La dernière transaction de chaque chaîne, pour mettre la suivante en file. */
  private pendingBySession = new Map<string, Promise<void>>();

  /**
   * Une réservation à durée limitée (tirage aléatoire) qui n'a pas été lue à
   * temps : elle est ignorée par tous les affichages et remplacée à la
   * prochaine réservation du même emplacement.
   */
  isReservationExpired(reservation: Expirable): boolean {
    return (
      reservation.expiresAt !== undefined &&
      !reservation.isCompleted &&
      new Date(reservation.expiresAt).getTime() < Date.now()
    );
  }

  /** Les réservations qui tiennent encore leur emplacement. */
  activeReservations<T extends Expirable>(reservations: readonly T[]): T[] {
    return reservations.filter((r) => !this.isReservationExpired(r));
  }

  /**
   * Une réservation « texte entier » (section absente) couvre chacune de ses
   * sections ; demander « le chapitre 3 est-il pris ? » doit dire oui. Et
   * réciproquement, un chapitre pris interdit le texte entier.
   */
  private conflictsWithSlot(
    reservation: ReservationSlot,
    textStudyId: string,
    section: number | undefined,
  ): boolean {
    return (
      reservation.textStudyId === textStudyId &&
      (reservation.section === section ||
        reservation.section === undefined ||
        section === undefined)
    );
  }

  /**
   * La réservation qui tient un emplacement : celle de la section demandée,
   * ou celle du texte entier qui la couvre. Les réservations expirées ne
   * comptent pas : un tirage abandonné peut rester dans le tableau (le
   * ménage est borné par les règles Firestore), et c'est lui que trouvait
   * l'ancien `find` par texte et section, si bien qu'annuler ou marquer
   * « lu » tombait sur une réservation morte plutôt que sur la sienne.
   */
  findActiveReservation<T extends ReservationSlot & Expirable>(
    reservations: readonly T[],
    textStudyId: string,
    section: number | undefined,
  ): T | undefined {
    return (
      reservations.find(
        (r) =>
          r.textStudyId === textStudyId && r.section === section && !this.isReservationExpired(r),
      ) ??
      reservations.find(
        (r) =>
          r.textStudyId === textStudyId && r.section === undefined && !this.isReservationExpired(r),
      )
    );
  }

  /**
   * Une réservation « texte entier » (section undefined) et des réservations
   * « par section » sont mutuellement exclusives pour un même texte. Les
   * réservations expirées ne comptent pas : l'appelant doit les retirer du
   * tableau qu'il écrit (voir pruneExpiredForSlots).
   */
  private findConflictingReservation(
    reservations: ReservationRecord[],
    textStudyId: string,
    section: number | undefined,
  ): ReservationRecord | undefined {
    return reservations.find(
      (r) => this.conflictsWithSlot(r, textStudyId, section) && !this.isReservationExpired(r),
    );
  }

  /**
   * Retire les réservations expirées des emplacements qu'on s'apprête à
   * réserver. Uniquement ceux-là, et au plus `budget` d'entre elles : les
   * règles Firestore n'acceptent une écriture du tableau que s'il grandit,
   * garde sa taille, ou perd exactement un élément. Un ménage plus large
   * ferait refuser la réservation elle-même ; ce qui reste en trop est de
   * toute façon ignoré par tous les affichages, et partira à la prochaine
   * réservation de son emplacement.
   *
   * Sans budget (état local d'une vue), tout ce qui occupe les emplacements
   * part : la vue ne doit plus rien trouver de mort à ces places.
   */
  pruneExpiredForSlots<T extends ReservationSlot & Expirable>(
    reservations: readonly T[],
    slots: readonly ReservationSlot[],
    budget: number = Number.POSITIVE_INFINITY,
  ): T[] {
    let remaining = budget;
    return reservations.filter((r) => {
      const droppable =
        remaining > 0 &&
        this.isReservationExpired(r) &&
        slots.some((slot) => this.conflictsWithSlot(r, slot.textStudyId, slot.section));
      if (droppable) remaining--;
      return !droppable;
    });
  }

  private buildRecord(
    id: string,
    slot: ReservationSlot,
    identity: {
      userId?: string;
      guestId?: string;
      name?: string;
      expiresAt?: string;
    },
  ): ReservationRecord {
    const record: ReservationRecord = {
      id,
      textStudyId: slot.textStudyId,
      isCompleted: false,
      createdAt: new Date().toISOString(),
    };
    // Pas de nom de repli persisté : c'est l'affichage qui dit « quelqu'un »
    // dans la langue du lecteur. Firestore refuse `undefined` : chaque champ
    // optionnel n'est posé que s'il a une valeur.
    if (identity.name) record.chosenByName = identity.name;
    if (slot.section !== undefined) record.section = slot.section;
    if (identity.userId) record.chosenById = identity.userId;
    if (identity.guestId) record.chosenByGuestId = identity.guestId;
    if (identity.expiresAt !== undefined) record.expiresAt = identity.expiresAt;
    return record;
  }

  /**
   * Relit les réservations d'une session dans une transaction : `change` les
   * reçoit à jour, et n'écrit (`write`) que s'il a quelque chose à changer.
   * Une session disparue lève SessionMissingError, sauf si `ifMissing` dit
   * quoi rendre à la place.
   *
   * Le rappel peut être rejoué en cas de contention : ce qu'il compte, il le
   * rend, il ne l'accumule jamais au-dehors.
   *
   * Les transactions d'une même chaîne passent l'une après l'autre. Lancées
   * ensemble (sept sections cochées en quarante secondes, en septembre 2026),
   * chacune invalidait celles encore ouvertes ; le SDK relançait la plus
   * lente, qui reperdait contre le clic suivant, jusqu'à épuiser ses essais
   * (« the stored version does not match the required base version »). Un
   * double appui sur le même interrupteur pouvait aussi finir hors d'ordre.
   */
  private updateReservations<T>(
    sessionId: string,
    change: (
      reservations: ReservationRecord[],
      write: (next: ReservationRecord[]) => void,
      booking: {
        transaction: Transaction;
        sessionId: string;
        ownerId: string;
        withDocuments: boolean;
      },
    ) => T,
    ifMissing?: () => T,
    claimed?: ReadonlySet<string>,
  ): Promise<T> {
    const sfDocRef = doc(db, "sessions", sessionId);
    // Le nombre d'essais reste celui du SDK (cinq). Il rejoue aussi une
    // panne de réseau, avec une attente qui grandit : dix essais tenaient
    // l'interrupteur « Lu » plus d'une minute hors ligne (huit secondes à
    // cinq), et la file ferait attendre d'autant chaque coche suivante.
    const attempt = (withDocuments: boolean) =>
      runTransaction(db, async (transaction) => {
        const sfDoc = await transaction.get(sfDocRef);
        if (!sfDoc.exists()) {
          if (ifMissing) return ifMissing();
          throw new SessionMissingError();
        }
        const data = sfDoc.data() as { reservations?: unknown[]; personId?: unknown };
        const stored = Array.isArray(data.reservations) ? data.reservations : [];
        // Une entrée sans forme de réservation (isReservationShape) n'est ni lue
        // ni retirée : elle est reposée telle quelle, en tête de tableau (les
        // règles lisent la réservation ajoutée à la fin, writtenWithABooking). Les
        // règles comptent la taille du tableau (+1, -1, égale) ; l'écarter en
        // passant changerait le compte et ferait refuser l'écriture.
        const reservations = stored.filter(isReservationShape);
        const unreadable = stored.filter((r) => !isReservationShape(r));
        const ownerId = typeof data.personId === "string" ? data.personId : "";
        // `change` may edit the list it is given: the state of before is copied.
        const before = reservations.map((r) => ({ ...r }));
        return change(
          reservations,
          (next) => {
            const session = { id: sessionId, ownerId };
            const list = withDocuments
              ? writeBookingDocuments(transaction, session, before, next, claimed)
              : next;
            transaction.update(sfDocRef, { reservations: [...unreadable, ...list] });
          },
          { transaction, sessionId, ownerId, withDocuments },
        );
      });
    // The list alone is still what every screen reads: when the rules refuse
    // the documents (not deployed yet, a proof lost), the booking goes on
    // without them, as it does for the older versions of the app. The guest's
    // email still goes with it, or the booking is refused (bookWithGuestEmail).
    const run = () =>
      attempt(true).catch((error: unknown) => {
        if (!(error instanceof FirebaseError) || error.code !== "permission-denied") throw error;
        return attempt(false).then((result) => {
          console.warn("Booking written without its document:", error);
          return result;
        });
      });
    // Une transaction à la fois par chaîne, sur cet appareil : la suivante
    // part quand la précédente a fini, réussie ou non.
    const previous = this.pendingBySession.get(sessionId) ?? Promise.resolve();
    const current = previous.then(run, run);
    const settled = current.then(
      () => undefined,
      () => undefined,
    );
    this.pendingBySession.set(sessionId, settled);
    void settled.then(() => {
      if (this.pendingBySession.get(sessionId) === settled) this.pendingBySession.delete(sessionId);
    });
    return current;
  }

  /**
   * Writes the guest's email next to the chain, once: a guest who already
   * holds a booking under this identifier left it with that one. Says whether
   * it was written.
   */
  private keepGuestEmail(
    booking: {
      transaction: Transaction;
      sessionId: string;
      ownerId: string;
      withDocuments: boolean;
    },
    existing: readonly ReservationRecord[],
    guestId: string | undefined,
    guestEmail: string | undefined,
  ): boolean {
    if (!guestId || !guestEmail?.trim()) return false;
    if (existing.some((r) => r.chosenByGuestId === guestId)) return false;
    guestContactService.addToBooking(booking.transaction, booking.sessionId, {
      ownerId: booking.ownerId,
      guestId,
      email: guestEmail,
      proven: booking.withDocuments,
    });
    return true;
  }

  /**
   * Books with the guest's email. When the rules refuse, either the email is
   * already there, left by a guest who cancelled everything and books again,
   * and the booking goes on without it; or it was not kept, and saying so is
   * better than a booking whose email is lost.
   */
  private async bookWithGuestEmail(
    sessionId: string,
    guestId: string | undefined,
    guestEmail: string | undefined,
    book: (guestEmail: string | undefined) => Promise<boolean>,
  ): Promise<void> {
    if (!guestId || !guestEmail?.trim()) {
      await book(undefined);
      return;
    }
    try {
      if (await book(guestEmail)) guestService.rememberLeftEmail(sessionId, guestId);
    } catch (error) {
      if ((error as { code?: unknown } | null)?.code !== "permission-denied") throw error;
      if (!guestService.hasLeftEmail(sessionId, guestId)) throw new GuestEmailNotKeptError();
      await book(undefined);
    }
  }

  /**
   * Signing in will look for this device's bookings in the chains noted here.
   * Noted before the booking leaves: one whose answer is lost is there all the
   * same, and a chain noted for nothing costs one read.
   */
  private rememberGuestBooking(sessionId: string, guestId: string | undefined): void {
    if (guestId && guestService.getAllGuestIds().includes(guestId)) {
      guestService.rememberGuestSession(sessionId);
    }
  }

  async createReservation(
    sessionId: string,
    textStudyId: string,
    section: number | undefined,
    userId: string | undefined,
    guestId: string | undefined,
    userName: string | undefined,
    guestName: string | undefined,
    options?: BookingOptions,
  ): Promise<string> {
    if (!userId && !guestId) {
      throw new ReservationOwnerRequiredError();
    }

    // Modération App Store : le nom d'invité s'affiche publiquement sur la session.
    moderationService.assertClean(guestName);
    this.assertGuestEmailValid(options?.guestEmail);

    const reservationId = crypto.randomUUID();
    this.rememberGuestBooking(sessionId, guestId);

    const book = (guestEmail: string | undefined) =>
      this.updateReservations(sessionId, (existing, write, booking) => {
        if (this.findConflictingReservation(existing, textStudyId, section) !== undefined) {
          throw new SlotTakenError();
        }

        // Un tirage aléatoire abandonné sur cet emplacement cède sa place.
        const reservations = this.pruneExpiredForSlots(existing, [{ textStudyId, section }], 2);

        reservations.push(
          this.buildRecord(
            reservationId,
            { textStudyId, section },
            { userId, guestId, name: userName || guestName, expiresAt: options?.expiresAt },
          ),
        );
        write(reservations);
        return this.keepGuestEmail(booking, existing, guestId, guestEmail);
      });
    await this.bookWithGuestEmail(sessionId, guestId, options?.guestEmail, book);

    firestoreService.invalidateSessionsCache();
    return reservationId;
  }

  async createBatchReservations(
    sessionId: string,
    items: ReservationSlot[],
    userId: string | undefined,
    guestId: string | undefined,
    userName: string | undefined,
    guestName: string | undefined,
    options?: BookingOptions,
  ): Promise<string[]> {
    if (!userId && !guestId) {
      throw new ReservationOwnerRequiredError();
    }

    // Modération App Store : le nom d'invité s'affiche publiquement sur la session.
    moderationService.assertClean(guestName);
    this.assertGuestEmailValid(options?.guestEmail);

    if (items.length === 0) return [];

    const reservationIds = items.map(() => crypto.randomUUID());
    this.rememberGuestBooking(sessionId, guestId);

    const book = (guestEmail: string | undefined) =>
      this.updateReservations(sessionId, (existing, write, booking) => {
        // Les emplacements demandés dont le tirage a expiré sont libérés.
        const reservations = this.pruneExpiredForSlots(existing, items, items.length + 1);

        const newReservations = items.map((item, index) => {
          if (
            this.findConflictingReservation(reservations, item.textStudyId, item.section) !==
            undefined
          ) {
            throw new SlotTakenError();
          }
          return this.buildRecord(reservationIds[index], item, {
            userId,
            guestId,
            name: userName || guestName,
            expiresAt: options?.expiresAt,
          });
        });

        reservations.push(...newReservations);
        write(reservations);
        return this.keepGuestEmail(booking, existing, guestId, guestEmail);
      });
    await this.bookWithGuestEmail(sessionId, guestId, options?.guestEmail, book);

    firestoreService.invalidateSessionsCache();
    return reservationIds;
  }

  async deleteReservation(sessionId: string, reservationId: string): Promise<void> {
    await this.updateReservations(sessionId, (reservations, write) => {
      const filtered = reservations.filter((r) => r.id !== reservationId);
      // Déjà partie (emplacement repris après expiration, ménage du
      // créateur) : les règles n'acceptent qu'une suppression qui retire
      // vraiment un élément, écrire ici ne ferait qu'une erreur de plus.
      if (filtered.length === reservations.length) return;
      write(filtered);
    });
    firestoreService.invalidateSessionsCache();
  }

  /**
   * Supprime plusieurs réservations en une seule transaction : la page de
   * gestion permet d'en cocher un lot, et les supprimer une par une laisserait
   * un état partiel si l'une d'elles échouait.
   */
  async deleteReservations(sessionId: string, reservationIds: string[]): Promise<void> {
    if (reservationIds.length === 0) return;

    const idsToRemove = new Set(reservationIds);

    await this.updateReservations(sessionId, (reservations, write) => {
      // A Nichmat 40 place takes its day reads with it: they carry no
      // identity, and whoever takes the place next would inherit them.
      const freedPlaces = new Set(
        reservations.filter((r) => idsToRemove.has(r.id) && isPlaceRecord(r)).map((r) => r.section),
      );
      write(
        reservations.filter(
          (r) => !idsToRemove.has(r.id) && !(dayOfRecord(r) !== null && freedPlaces.has(r.section)),
        ),
      );
    });

    firestoreService.invalidateSessionsCache();
  }

  /**
   * Corrige le nom d'un invité inscrit par le créateur de la session. Un même
   * invité (identifié par `chosenByGuestId`) peut avoir réservé plusieurs
   * chapitres : on les renomme tous d'un coup, sinon la correction d'une faute
   * de frappe demanderait autant de modifications que de réservations.
   * Les réservations rattachées à un compte ne sont pas modifiables : leur nom
   * vient du profil de la personne.
   *
   * @returns le nombre de réservations renommées.
   */
  async renameGuest(sessionId: string, reservationId: string, newName: string): Promise<number> {
    const trimmedName = newName.trim();
    if (!trimmedName) {
      throw new GuestNameRequiredError();
    }
    moderationService.assertClean(trimmedName);

    const renamedCount = await this.updateReservations(sessionId, (reservations, write) => {
      const target = reservations.find((r) => r.id === reservationId);
      if (!target) {
        throw new ReservationGoneError();
      }
      if (target.chosenById) {
        throw new AccountGuestRenameError();
      }

      // Sans `chosenByGuestId` (donnée héritée), seule la réservation ciblée
      // peut être rattachée à l'invité de façon fiable.
      const shouldRename = (r: ReservationRecord) =>
        target.chosenByGuestId
          ? !r.chosenById && r.chosenByGuestId === target.chosenByGuestId
          : r.id === reservationId;

      let count = 0;
      const updated = reservations.map((r) => {
        if (!shouldRename(r)) return r;
        count++;
        return { ...r, chosenByName: trimmedName };
      });

      if (count > 0) write(updated);
      return count;
    });

    if (renamedCount > 0) {
      firestoreService.invalidateSessionsCache();
    }
    return renamedCount;
  }

  /**
   * Every identity a guest of this device may have booked under: the random
   * identifiers drawn here, and the emails, which bookings made by older
   * versions of the app carry as their identifier. The form empties on
   * reload, hence the emails kept on the device.
   */
  getGuestIdentifiers(guestEmail?: string): string[] {
    const typed = guestEmail?.trim();
    return [
      ...new Set([
        ...(typed ? [typed] : []),
        ...guestService.getAllGuestIds(),
        ...guestService.getGuestEmails(),
      ]),
    ];
  }

  /**
   * « Ma » réservation, pour les listes du tableau de bord : faite avec mon
   * compte, ou en invité depuis ce navigateur (par email ou par l'identité
   * locale) avant que je crée mon compte. Les deux copies de ce test
   * (accueil du partage, « Je participe ») ignoraient l'identité locale : les
   * réservations d'un invité sans email disparaissaient de ses chaînes dès
   * qu'il se connectait.
   */
  isOwnReservation(
    reservation: Pick<TextStudyReservation, "chosenById" | "chosenByGuestId">,
    user: { id: string; email: string } | null,
  ): boolean {
    if (user && reservation.chosenById === user.id) return true;
    if (!reservation.chosenByGuestId) return false;
    return this.getGuestIdentifiers(user?.email).includes(reservation.chosenByGuestId);
  }

  /**
   * Les réservations encore valables d'un compte dans une chaîne. Une
   * réservation expirée (un tirage abandonné, une place de la chaîne
   * perpétuelle non lue en 24 heures) n'est plus la sienne nulle part
   * ailleurs : « Je participe » la comptait encore, et la cocher faisait
   * revivre une place libre, ou échouait si elle avait été reprise.
   */
  ownActiveReservations<T extends TextStudyReservation>(
    reservations: readonly T[] | undefined,
    user: { id: string; email: string } | null,
  ): T[] {
    if (!user) return [];
    return this.activeReservations(reservations ?? []).filter((r) =>
      this.isOwnReservation(r, user),
    );
  }

  canUserDeleteReservation(
    reservation: TextStudyReservation,
    currentUser: { id: string; email: string } | null,
    guestEmail?: string,
  ): boolean {
    if (currentUser) {
      return reservation.chosenById === currentUser.id;
    }

    if (!reservation.chosenByGuestId) {
      return false;
    }

    return this.getGuestIdentifiers(guestEmail).includes(reservation.chosenByGuestId);
  }

  isTextOrSectionReserved(
    textStudyId: string,
    section: number | undefined,
    session: Session,
  ): { isReserved: boolean; reservedBy?: string } {
    const reservation = this.findActiveReservation(
      session.reservations || [],
      textStudyId,
      section,
    );

    if (reservation) {
      return {
        isReserved: true,
        // Never the identifier: on a booking made by an older version of the
        // app, it is the guest's email. The view says « someone » instead.
        reservedBy: reservation.chosenByName,
      };
    }

    return { isReserved: false };
  }

  getTextDisplayStatus(
    textStudyId: string,
    textStudy: TextStudy,
    session: Session,
  ): TextDisplayStatus {
    const textReservations = (session.reservations || []).filter(
      (r) => r.textStudyId === textStudyId && !this.isReservationExpired(r),
    );

    // Réservation du texte entier (section undefined) : le texte est pris.
    const fullReservation = textReservations.find((r) => r.section === undefined);
    if (fullReservation) {
      return { status: "fully_reserved", reservedBy: fullReservation.chosenByName || null };
    }

    const chapterReservations = textReservations.filter((r) => r.section !== undefined);
    if (chapterReservations.length === 0) {
      return { status: "available", reservedBy: null };
    }

    // Toutes les sections prises, par une ou plusieurs personnes : le texte
    // est complet, et on nomme tout le monde. L'ancienne version ne
    // reconnaissait que le cas d'une seule personne et laissait un texte
    // complet à plusieurs mains ressortir « disponible ».
    const takenSections = new Set(chapterReservations.map((r) => r.section)).size;
    if (takenSections >= textStudy.totalSections) {
      const names = [...new Set(chapterReservations.map((r) => r.chosenByName).filter(Boolean))];
      return { status: "fully_reserved", reservedBy: names.length > 0 ? names.join(", ") : null };
    }

    return { status: "partially_reserved", reservedBy: null };
  }

  /**
   * The public identifier of a guest's booking: random, drawn on this device,
   * one per email so that two people booking in turn on one phone stay two
   * guests. The email itself goes through guestEmailOf.
   */
  resolveGuestId(reservationForm: ReservationForm): string {
    const email = this.guestEmailOf(reservationForm);
    if (!email) return guestService.getOrCreateLocalGuestId();
    const guestId = guestService.guestIdForEmail(email);
    guestService.rememberGuestEmail(reservationForm.email);
    return guestId;
  }

  /** The email to keep for the chain's owner, if a usable one was typed. */
  guestEmailOf(reservationForm: ReservationForm): string | undefined {
    return looksLikeEmail(reservationForm.email)
      ? normalizeEmail(reservationForm.email)
      : undefined;
  }

  private assertGuestEmailValid(email: string | undefined): void {
    if (email?.trim() && !looksLikeEmail(email)) throw new GuestEmailInvalidError();
  }

  /**
   * The options a guest's booking goes out with, as the last arguments of
   * createReservation: none at all when there is nothing to say.
   */
  guestOptions(reservationForm: ReservationForm, expiresAt?: string): [] | [BookingOptions] {
    const guestEmail = this.guestEmailOf(reservationForm);
    if (!guestEmail && !expiresAt) return [];
    return [{ ...(expiresAt && { expiresAt }), ...(guestEmail && { guestEmail }) }];
  }

  /** Valide le formulaire invité selon l'exigence d'email de la session. */
  assertGuestFormValid(reservationForm: ReservationForm, guestEmailRequired: boolean): void {
    if (!reservationForm.name.trim()) {
      throw guestEmailRequired ? new GuestEmailRequiredError() : new GuestNameRequiredError();
    }
    if (guestEmailRequired && !reservationForm.email.trim()) {
      throw new GuestEmailRequiredError();
    }
    this.assertGuestEmailValid(reservationForm.email);
  }

  async createReservationForUser(
    sessionId: string,
    textStudyId: string,
    section: number | undefined,
    currentUser: { id: string; name: string; email: string } | null,
    reservationForm: ReservationForm,
    guestEmailRequired: boolean = false,
  ): Promise<string> {
    if (currentUser) {
      return this.createReservation(
        sessionId,
        textStudyId,
        section,
        currentUser.id,
        undefined,
        currentUser.name,
        undefined,
      );
    } else {
      this.assertGuestFormValid(reservationForm, guestEmailRequired);

      return this.createReservation(
        sessionId,
        textStudyId,
        section,
        undefined,
        this.resolveGuestId(reservationForm),
        undefined,
        reservationForm.name,
        ...this.guestOptions(reservationForm),
      );
    }
  }

  createLocalReservation(
    reservationId: string,
    textStudyId: string,
    section: number | undefined,
    currentUser: { id: string; name: string; email: string } | null,
    reservationForm: ReservationForm,
  ): TextStudyReservation {
    return {
      id: reservationId,
      textStudyId,
      section,
      chosenByName: currentUser?.name || reservationForm.name,
      isCompleted: false,
      createdAt: new Date(),
      ...(currentUser?.id && { chosenById: currentUser.id }),
      ...(!currentUser && { chosenByGuestId: this.resolveGuestId(reservationForm) }),
    };
  }

  async markReservationAsCompleted(
    sessionId: string,
    reservationId: string,
    isCompleted: boolean,
  ): Promise<void> {
    await this.updateReservations(sessionId, (reservations, write) => {
      const reservationIndex = reservations.findIndex((r) => r.id === reservationId);
      if (reservationIndex === -1) {
        throw new ReservationGoneError();
      }

      const target = { ...reservations[reservationIndex], isCompleted };
      // Lue, la réservation devient définitive : son échéance n'a plus lieu
      // d'être. La garder rendrait le texte immédiatement prenable si le
      // lecteur se ravisait plus tard (« remettre en non lu » après l'heure).
      if (isCompleted) delete target.expiresAt;
      reservations[reservationIndex] = target;
      write(reservations);
    });
    firestoreService.invalidateSessionsCache();
  }

  /**
   * Nichmat 40: ticks (or unticks) the reading of `day` for the place
   * `place` (see services/nichmatChain.ts). A tick adds an entry, an untick
   * removes it: the rules accept one entry more or one less. Ticking a day
   * already ticked, or unticking one that is not, writes nothing.
   *
   * @throws ReservationGoneError if the place is no longer taken.
   */
  async setNichmatDayRead(
    sessionId: string,
    place: number,
    day: number,
    read: boolean,
  ): Promise<void> {
    const textStudyId = dayRecordTextId(day);
    await this.updateReservations(sessionId, (reservations, write) => {
      if (!reservations.some((r) => isPlaceRecord(r) && r.section === place)) {
        throw new ReservationGoneError();
      }
      const index = reservations.findIndex(
        (r) => r.textStudyId === textStudyId && r.section === place,
      );
      if (read) {
        if (index >= 0 && reservations[index].isCompleted) return;
        if (index >= 0) {
          // Unticked by a published version, which only knows « read »:
          // ticked again, the entry keeps its place.
          reservations[index] = { ...reservations[index], isCompleted: true };
        } else {
          reservations.push({
            id: crypto.randomUUID(),
            textStudyId,
            section: place,
            isCompleted: true,
            createdAt: new Date().toISOString(),
          });
        }
        write(reservations);
        return;
      }
      if (index < 0) return;
      reservations.splice(index, 1);
      write(reservations);
    });
    firestoreService.invalidateSessionsCache();
  }

  /**
   * Repousse l'échéance d'un tirage tant que son lecteur est là. Sans cela,
   * une lecture qui dure (un long Téhilim, une pause, un retour) verrait son
   * texte redevenir prenable sous ses yeux. La taille du tableau ne bouge pas :
   * les règles Firestore acceptent l'écriture comme un simple changement de
   * statut.
   *
   * @throws ReservationGoneError si l'emplacement a déjà été repris.
   */
  async renewReservationExpiry(
    sessionId: string,
    reservationId: string,
    expiresAt: string,
  ): Promise<void> {
    await this.updateReservations(sessionId, (reservations, write) => {
      const index = reservations.findIndex((r) => r.id === reservationId);
      if (index === -1) {
        throw new ReservationGoneError();
      }
      // Une réservation déjà lue n'a plus d'échéance : rien à repousser.
      if (reservations[index].isCompleted || reservations[index].expiresAt === undefined) return;

      reservations[index] = { ...reservations[index], expiresAt };
      write(reservations);
    });
    firestoreService.invalidateSessionsCache();
  }

  /**
   * Moves the bookings made as a guest to the account that signs in: those of
   * this device, and those whose email is the account's, if it is verified.
   *
   * Three places say where they are, none of which reads every chain, except
   * once, on a device whose identity is older than the list it now keeps
   * (guestService.getGuestSessionIds). A device that never booked as a guest
   * reads nothing.
   */
  async migrateGuestReservations(
    userEmail: string,
    userId: string,
    userName: string,
    localGuestId?: string | null,
  ): Promise<number> {
    const accountEmail = normalizeEmail(userEmail);
    const emailGuestId = guestService.knownGuestIdForEmail(userEmail);
    const guestIds = new Set(
      [localGuestId, ...guestService.getRetiredGuestIds(), emailGuestId].filter((id) => !!id),
    );
    const contacts = await guestContactService.claimableBy(userEmail);
    const contactsBySession = new Map<string, ClaimableContact[]>();
    for (const contact of contacts) {
      contactsBySession.set(contact.sessionId, [
        ...(contactsBySession.get(contact.sessionId) ?? []),
        contact,
      ]);
    }
    const isOwnGuestReservation = (sessionId: string, r: { chosenByGuestId?: string }): boolean => {
      const guestId = r.chosenByGuestId;
      if (!guestId) return false;
      return (
        guestIds.has(guestId) ||
        // Booked by an older version of the app: the email is the identifier.
        (accountEmail !== "" && normalizeEmail(guestId) === accountEmail) ||
        (contactsBySession.get(sessionId)?.some((contact) => contact.guestId === guestId) ?? false)
      );
    };

    const deviceSessions = await this.deviceGuestSessions(localGuestId);
    // Une session masquée par la modération refuse toute écriture sur ses
    // réservations (règle sessionNotHidden) : la tenter levait, et la boucle
    // s'arrêtait là, laissant à l'invité les réservations des suivantes.
    const candidates = new Set([...deviceSessions.ids, ...contactsBySession.keys()]);

    let migratedCount = 0;
    // The chains where the device still has bookings to move, for the next
    // sign-in: one that failed, or another guest's of the same device.
    const remaining: string[] = [];
    const deviceIds = new Set(this.getGuestIdentifiers());
    for (const sessionId of candidates) {
      // Une session en échec (refus, réseau) ne prive pas les suivantes ; la
      // prochaine connexion la reprendra.
      try {
        // Le compteur est retourné par la transaction (le callback peut être
        // rejoué en cas de contention : ne jamais accumuler à l'intérieur).
        const outcome = await this.updateReservations(
          sessionId,
          (fresh, write) => {
            let count = 0;
            let others = false;
            const updated = fresh.map((r) => {
              if (!isOwnGuestReservation(sessionId, r)) {
                others ||= r.chosenByGuestId !== undefined && deviceIds.has(r.chosenByGuestId);
                return r;
              }
              count++;
              return this.givenToAccount(r, userId, userName);
            });

            if (count > 0) write(updated);
            return { count, others };
          },
          // Session supprimée entre-temps : rien à rattacher.
          () => ({ count: 0, others: false }),
          new Set(contactsBySession.get(sessionId)?.map((contact) => contact.guestId)),
        );
        migratedCount += outcome.count;
        if (outcome.others && deviceSessions.ids.includes(sessionId)) remaining.push(sessionId);
        // The account now answers for these bookings: the email has no
        // reason to stay behind.
        await guestContactService
          .remove(sessionId, contactsBySession.get(sessionId) ?? [])
          .catch((error) => console.warn("Guest contact not removed:", error));
      } catch (error) {
        if (deviceSessions.ids.includes(sessionId)) remaining.push(sessionId);
        console.warn(`Réservations invité de la session ${sessionId} non rattachées:`, error);
      }
    }
    if (deviceSessions.complete) {
      guestService.setGuestSessionIds([...new Set([...deviceSessions.hidden, ...remaining])]);
    }

    if (migratedCount > 0) {
      firestoreService.invalidateSessionsCache();
      // Preuve chiffrée du funnel « invité qui réserve → compte » : des
      // réservations invité viennent d'être rattachées à un compte.
      analyticsService.capture("guest_reservations_migrated", { migrated_count: migratedCount });
    }
    return migratedCount;
  }

  /**
   * The chains this device booked in as a guest. From its own list when it is
   * complete; otherwise from every chain, once, which completes the list.
   * `hidden` are those the moderation closed: nothing can be written there
   * now, they wait for a later sign-in.
   */
  private async deviceGuestSessions(
    localGuestId: string | null | undefined,
  ): Promise<{ ids: string[]; hidden: string[]; complete: boolean }> {
    if (!localGuestId && !guestService.hasGuestIdentity()) {
      return { ids: [], hidden: [], complete: false };
    }
    const known = guestService.getGuestSessionIds();
    if (known !== null) return { ids: known, hidden: [], complete: true };

    const identifiers = new Set(this.getGuestIdentifiers());
    if (localGuestId) identifiers.add(localGuestId);
    const own = (await firestoreService.getSessions()).filter((s) =>
      (s.reservations ?? []).some((r) => r.chosenByGuestId && identifiers.has(r.chosenByGuestId)),
    );
    return {
      ids: own.filter((s) => !s.hidden).map((s) => s.id),
      hidden: own.filter((s) => s.hidden).map((s) => s.id),
      complete: true,
    };
  }

  /** A guest's booking, taken over by an account. */
  private givenToAccount(
    r: ReservationRecord,
    userId: string,
    userName: string,
  ): ReservationRecord {
    const updated: ReservationRecord = {
      id: r.id,
      textStudyId: r.textStudyId,
      chosenByName: userName,
      chosenById: userId,
      isCompleted: r.isCompleted,
      createdAt: r.createdAt,
    };
    if (r.section !== undefined) updated.section = r.section;
    // Un tirage en cours garde son échéance : le compte reprend la
    // réservation telle quelle, sans la rendre définitive.
    if (r.expiresAt !== undefined) updated.expiresAt = r.expiresAt;
    return updated;
  }
}

export const reservationService = new ReservationService();
