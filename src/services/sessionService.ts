import { firestoreService, type SessionPage } from "./firestoreService";
import {
  reservationService,
  RANDOM_RESERVATION_TTL_MS,
  type ReservationForm,
  type ReservationSlot,
} from "./reservationService";
import { SessionFieldsRequiredError, SlotTakenError } from "./appError";
import { SearchService } from "./searchService";
import { authService, type User } from "./authService";
import { moderationService } from "./moderationService";
import { generateSlug } from "./slugService";
import { findPerpetualSession } from "./perpetualChain";
import type {
  Session,
  TextStudy,
  TextStudyReservation,
  TextStudiesJson,
  TextStudyJsonEntry,
} from "../models/models";
import { EnumTypeTextStudy } from "../models/typeTextStudy";
import { TextTypeService } from "./textTypeService";
import { deadlineOf, endOfLocalDay, localDayKey } from "./dateService";
import {
  NICHMAT_PLACES,
  NICHMAT_TEXT_ID,
  deadlineDayFor,
  isNichmat,
  isNichmatFinished,
  placesOf,
  progressOf,
  startToRecord,
} from "./nichmatChain";
import textStudiesJson from "../datas/textStudies.json";

/**
 * Avancement d'une chaîne, en places (sections). Une réservation « texte
 * entier » compte pour toutes les sections du texte : c'est ce que le
 * lecteur a pris, et ce qu'il reste à lire.
 */
export interface SessionReservationStats {
  total: number;
  reserved: number;
  read: number;
  participants: number;
  /** Places réservées, en pourcentage arrondi du total. */
  percentage: number;
  /** Places lues, en pourcentage arrondi du total. */
  readPercentage: number;
}

/**
 * Un participant d'une chaîne, tel que la barre d'avancement le nomme : celui
 * qui a pris des places, avec ce qu'il a pris et ce qu'il a lu.
 */
export interface SessionParticipant {
  /** Le compte, ou l'invité : de quoi distinguer deux homonymes. */
  key: string;
  /** Le nom donné en réservant, vide si la réservation n'en portait pas. */
  name: string;
  reserved: number;
  read: number;
}

/**
 * Les règles Firestore bornent le slug à 200 caractères : un titre long
 * (250 caractères latins) était refusé à la création, avec un message
 * générique. On coupe au dernier mot entier avant 180, ce qui laisse la
 * place d'un suffixe de doublon (« -3 », « -k3x9qz »).
 */
export const SLUG_BASE_MAX_LENGTH = 180;
export function truncateSlug(slug: string): string {
  if (slug.length <= SLUG_BASE_MAX_LENGTH) return slug;
  const cut = slug.slice(0, SLUG_BASE_MAX_LENGTH + 1);
  const lastHyphen = cut.lastIndexOf("-");
  const head = lastHyphen > 0 ? cut.slice(0, lastHyphen) : cut.slice(0, SLUG_BASE_MAX_LENGTH);
  return head.replace(/-+$/, "");
}

/**
 * Le rang d'un texte dans le catalogue, qui est l'ordre où ses livres se
 * lisent. Ce n'est pas celui des identifiants : un traité ajouté après coup
 * (Edouyot, 442) prend un identifiant neuf et se range pourtant à sa place
 * dans son seder, entre Shevuot et Avodah Zarah.
 */
const catalogRanks = new Map(
  (textStudiesJson as TextStudiesJson).textStudies.map((text, rank) => [String(text.id), rank]),
);
const catalogRank = (id: string): number => catalogRanks.get(id) ?? Number.MAX_SAFE_INTEGER;

/**
 * Qui tient cette réservation : un compte, un invité, ou personne de
 * nommable. Les deux comptages de participants (le nombre, puis les noms)
 * partagent cette règle, sinon la liste et le chiffre finiraient par diverger.
 */
function participantKey(reservation: TextStudyReservation): string | null {
  if (reservation.chosenById) return `user:${reservation.chosenById}`;
  if (reservation.chosenByGuestId) return `guest:${reservation.chosenByGuestId}`;
  return null;
}

class SessionService {
  /** One page of the public list: see firestoreService.getOngoingSessions. */
  async getOngoingSessions(after: SessionPage["next"] = null): Promise<SessionPage> {
    return await firestoreService.getOngoingSessions(after);
  }

  /** The sessions an account created, finished ones included. */
  async getSessionsCreatedBy(personId: string): Promise<Session[]> {
    return await firestoreService.getSessionsCreatedBy(personId);
  }

  /**
   * La chaîne perpétuelle ouverte au public, par une requête sur le seul
   * champ `perpetual` : lire toute la collection (réservations comprises)
   * pour une chaîne coûtait autant de documents qu'il y a de sessions.
   */
  async getPerpetualSession(): Promise<Session | null> {
    return findPerpetualSession(await firestoreService.getPerpetualSessions());
  }

  async getSessionById(sessionId: string): Promise<Session | null> {
    return await firestoreService.getSessionById(sessionId);
  }

  async resolveSession(slugOrId: string): Promise<Session | null> {
    const bySlug = await firestoreService.getSessionBySlug(slugOrId);
    if (bySlug) return bySlug;
    return await firestoreService.getSessionById(slugOrId);
  }

  private getTextStudiesByTypeSync(type: EnumTypeTextStudy): TextStudy[] {
    // Le JSON nomme les types comme l'interface les affiche.
    const label = TextTypeService.formatType(type);
    const all = (textStudiesJson as TextStudiesJson).textStudies;

    // Nichmat 40: one text, whose forty sections are the forty places.
    const matches = (t: TextStudyJsonEntry) =>
      type === EnumTypeTextStudy.Nichmat ? String(t.id) === NICHMAT_TEXT_ID : t.type === label;

    return all.filter(matches).map((t: TextStudyJsonEntry) => ({
      id: String(t.id),
      name: t.name,
      livre: t.livre,
      link: t.link,
      totalSections: type === EnumTypeTextStudy.Nichmat ? NICHMAT_PLACES : t.totalSections,
      type,
      createdAt: new Date(),
    })) as unknown as TextStudy[];
  }

  async getTextStudiesByType(type: EnumTypeTextStudy): Promise<TextStudy[]> {
    return this.getTextStudiesByTypeSync(type);
  }

  /**
   * Renvoie les textes d'une session après application de son filtre
   * `selectedBooks` (les livres retenus à la création). Sert d'assise aux
   * statistiques d'aperçu, au filtre de disponibilité et au tirage aléatoire.
   */
  getSessionTextStudies(session: Session): TextStudy[] {
    const texts = this.getTextStudiesByTypeSync(session.type);
    if (session.selectedBooks && session.selectedBooks.length > 0) {
      return texts.filter((text) => session.selectedBooks!.includes(text.livre));
    }
    return texts;
  }

  /**
   * L'avancement d'une chaîne, le même pour la carte d'aperçu, la barre de
   * progression de la page publique, la page de gestion et les événements de
   * clôture (quatre calculs divergents auparavant). Les tirages abandonnés
   * (expirés sans lecture) ne comptent plus : leur emplacement est redevenu
   * disponible, l'aperçu doit le dire.
   *
   * `textStudies` évite de refiltrer le corpus quand l'appelant a déjà les
   * textes de la chaîne sous la main.
   */
  getSessionReservationStats(
    session: Session,
    textStudies: TextStudy[] = this.getSessionTextStudies(session),
  ): SessionReservationStats {
    if (isNichmat(session)) return this.nichmatStats(session);
    const sectionsByText = new Map(textStudies.map((text) => [text.id, text.totalSections]));
    const total = textStudies.reduce((acc, text) => acc + text.totalSections, 0);

    let reserved = 0;
    let read = 0;
    const participants = new Set<string>();
    for (const r of reservationService.activeReservations(session.reservations ?? [])) {
      const places = r.section === undefined ? (sectionsByText.get(r.textStudyId) ?? 1) : 1;
      reserved += places;
      if (r.isCompleted) read += places;
      const who = participantKey(r);
      if (who) participants.add(who);
    }

    // L'arrondi ne dit jamais « 100 % » tant qu'il reste une place : sur le
    // Talmud (327 places), 326 réservées donnaient 100 et la carte « Complet ».
    const percent = (count: number) => {
      if (total <= 0) return 0;
      const rounded = Math.round((count / total) * 100);
      return count < total ? Math.min(rounded, 99) : rounded;
    };
    return {
      total,
      reserved,
      read,
      participants: participants.size,
      percentage: percent(reserved),
      readPercentage: percent(read),
    };
  }

  /**
   * Nichmat 40 counts places: taken out of forty, and read once their forty
   * days are all ticked. The day reads are not reservations of their own
   * (see services/nichmatChain.ts).
   */
  private nichmatStats(session: Session): SessionReservationStats {
    const progress = progressOf(session);
    const participants = new Set(
      progress.places.map((p) => participantKey(p.reservation)).filter(Boolean),
    );
    const percent = (count: number) => {
      const rounded = Math.round((count / NICHMAT_PLACES) * 100);
      return count < NICHMAT_PLACES ? Math.min(rounded, 99) : rounded;
    };
    return {
      total: NICHMAT_PLACES,
      reserved: progress.places.length,
      read: progress.completedPlaces,
      participants: participants.size,
      percentage: percent(progress.places.length),
      readPercentage: percent(progress.completedPlaces),
    };
  }

  /**
   * Les participants d'une chaîne, nommés, du plus engagé au moins engagé.
   *
   * Le chiffre de la barre d'avancement dit combien ils sont ; la liste dit
   * qui. Comme le chiffre, elle compte les places (une réservation « texte
   * entier » vaut toutes ses sections) et laisse de côté les tirages expirés.
   */
  getSessionParticipants(
    session: Session,
    textStudies: TextStudy[] = this.getSessionTextStudies(session),
  ): SessionParticipant[] {
    const sectionsByText = new Map(textStudies.map((text) => [text.id, text.totalSections]));
    const byParticipant = new Map<string, SessionParticipant>();

    for (const r of reservationService.activeReservations(session.reservations ?? [])) {
      const key = participantKey(r);
      if (!key) continue;
      const places = r.section === undefined ? (sectionsByText.get(r.textStudyId) ?? 1) : 1;
      const participant = byParticipant.get(key) ?? { key, name: "", reserved: 0, read: 0 };
      // Le nom peut manquer d'une réservation à l'autre : on garde le premier
      // qui en porte un.
      if (!participant.name && r.chosenByName) participant.name = r.chosenByName;
      participant.reserved += places;
      if (r.isCompleted) participant.read += places;
      byParticipant.set(key, participant);
    }

    return [...byParticipant.values()].sort(
      (a, b) => b.reserved - a.reserved || a.name.localeCompare(b.name),
    );
  }

  /**
   * Un texte est « entièrement réservé » lorsqu'il ne reste aucune section
   * disponible. Utilisé par le filtre « disponibles uniquement ».
   */
  isTextFullyReserved(textStudy: TextStudy, session: Session): boolean {
    return (
      reservationService.getTextDisplayStatus(textStudy.id, textStudy, session).status ===
      "fully_reserved"
    );
  }

  async getBooksByType(type: EnumTypeTextStudy): Promise<string[]> {
    // Nichmat 40 reads a single text: no book to choose.
    if (type === EnumTypeTextStudy.Nichmat) return [];
    const texts = await this.getTextStudiesByType(type);
    const books = new Set(texts.map((t) => t.livre));
    return Array.from(books);
  }

  // === MÉTHODES D'AUTHENTIFICATION ===

  async getCurrentUser(): Promise<User | null> {
    return await authService.getCurrentUser();
  }

  // === MÉTHODES DE RÉSERVATION ===
  // Les délégations qui restent ici ont des appelants hors du périmètre du
  // partage de lectures (la page de lecture) ; les vues du partage passent
  // directement par reservationService.

  async deleteReservation(sessionId: string, reservationId: string): Promise<void> {
    return await reservationService.deleteReservation(sessionId, reservationId);
  }

  canUserDeleteReservation(
    reservation: TextStudyReservation,
    currentUser: User | null,
    guestEmail?: string,
  ): boolean {
    return reservationService.canUserDeleteReservation(reservation, currentUser, guestEmail);
  }

  async createReservationForUser(
    sessionId: string,
    textStudyId: string,
    section: number | undefined,
    currentUser: User | null,
    reservationForm: ReservationForm,
    guestEmailRequired: boolean = false,
  ): Promise<string> {
    return await reservationService.createReservationForUser(
      sessionId,
      textStudyId,
      section,
      currentUser,
      reservationForm,
      guestEmailRequired,
    );
  }

  createLocalReservation(
    reservationId: string,
    textStudyId: string,
    section: number | undefined,
    currentUser: User | null,
    reservationForm: ReservationForm,
  ): TextStudyReservation {
    return reservationService.createLocalReservation(
      reservationId,
      textStudyId,
      section,
      currentUser,
      reservationForm,
    );
  }

  /**
   * Re-reads the reservations of a chain, in place, after a conflict
   * (SlotTakenError): the view held the slot as free, and the transaction
   * refused it. Without this re-read the section keeps showing as available,
   * so the reader taps again and gets the same refusal (four attempts in one
   * minute on 16 October 2026, `reservation_failed` with `reason: "conflict"`).
   * The session object is mutated, like the local additions made after a
   * successful reservation, so the views' reservation index rebuilds on its
   * own. A chain that has disappeared leaves the local state untouched: the
   * conflict message has already been shown, and the page says it on its next
   * load.
   */
  async refreshReservations(session: Session): Promise<void> {
    const latest = await this.getSessionById(session.id);
    if (!latest) return;
    session.reservations = Array.isArray(latest.reservations) ? latest.reservations : [];
  }

  async createBatchReservationsForUser(
    sessionId: string,
    items: ReservationSlot[],
    currentUser: User | null,
    reservationForm: ReservationForm,
    guestEmailRequired: boolean = false,
    /**
     * Texts read right away (the perpetual chain, see
     * services/sessionBatchReading.ts): each reservation carries
     * `expiresAt`, and a guest needs no name, like for the draw: the
     * reservation then goes out under `anonymousName`.
     */
    readNow?: { expiresAt: string; anonymousName: string },
  ): Promise<string[]> {
    if (currentUser) {
      return await reservationService.createBatchReservations(
        sessionId,
        items,
        currentUser.id,
        undefined,
        currentUser.name,
        undefined,
        ...(readNow ? [{ expiresAt: readNow.expiresAt }] : []),
      );
    }
    if (!readNow) reservationService.assertGuestFormValid(reservationForm, guestEmailRequired);
    return await reservationService.createBatchReservations(
      sessionId,
      items,
      undefined,
      reservationService.resolveGuestId(reservationForm),
      undefined,
      readNow ? reservationForm.name.trim() || readNow.anonymousName : reservationForm.name,
      ...reservationService.guestOptions(reservationForm, readNow?.expiresAt),
    );
  }

  /**
   * Les textes d'une chaîne dont l'emplacement est encore libre. Purement
   * local : aucun aller-retour réseau, c'est ce qui permet d'annoncer un
   * tirage sans faire attendre.
   */
  private availableTextPool(session: Session, textStudies: TextStudy[]): TextStudy[] {
    return textStudies.filter(
      (text) => !reservationService.isTextOrSectionReserved(text.id, 1, session).isReserved,
    );
  }

  /**
   * Désigne un texte libre au hasard, sans rien réserver ni rien attendre. La
   * page de la chaîne s'en sert pour ouvrir la lecture tout de suite ; la
   * réservation part ensuite, depuis la page de lecture, pendant que le texte
   * s'affiche. Renvoie null quand plus rien n'est disponible.
   */
  pickRandomAvailableText(session: Session, textStudies: TextStudy[]): TextStudy | null {
    const pool = this.availableTextPool(session, textStudies);
    if (pool.length === 0) return null;
    return pool[Math.floor(Math.random() * pool.length)];
  }

  /**
   * Réserve un texte tiré au sort, y compris pour un visiteur sans compte ni
   * nom : la réservation part alors avec l'identité invitée locale, au nom
   * `anonymousName`. Elle porte une date d'expiration : non lue au bout d'une
   * heure sans signe de vie, elle redevient prenable (contrairement aux
   * réservations choisies à la main, qui n'expirent jamais).
   *
   * `preferred` est le texte déjà annoncé au lecteur, celui qu'il a sous les
   * yeux : il passe en tête pour que la réservation confirme ce qu'il voit
   * plutôt que de le déplacer. En cas de course (texte pris entre-temps, le
   * cache des sessions peut avoir 60 s de retard), on repioche parmi les
   * restants. Renvoie null quand plus aucun texte n'est disponible.
   */
  async reserveRandomAvailableText(
    session: Session,
    textStudies: TextStudy[],
    currentUser: User | null,
    reservationForm: ReservationForm,
    anonymousName: string,
    preferred?: TextStudy | null,
  ): Promise<{ text: TextStudy; reservation: TextStudyReservation } | null> {
    const pool = this.availableTextPool(session, textStudies);
    // Le texte annoncé peut manquer au vivier (déjà pris selon le cache) : on
    // le tente quand même, la transaction tranchera.
    const preferredIndex = preferred ? pool.findIndex((text) => text.id === preferred.id) : -1;
    if (preferredIndex >= 0) pool.splice(preferredIndex, 1);
    if (preferred) pool.unshift(preferred);
    if (pool.length === 0) return null;

    const guestName = currentUser ? undefined : reservationForm.name.trim() || anonymousName;
    const guestId = currentUser ? undefined : reservationService.resolveGuestId(reservationForm);
    const guestEmail = currentUser ? undefined : reservationService.guestEmailOf(reservationForm);

    // Le texte annoncé d'abord, puis les autres au hasard.
    let first = preferred != null;
    while (pool.length > 0) {
      const index = first ? 0 : Math.floor(Math.random() * pool.length);
      first = false;
      const [text] = pool.splice(index, 1);
      const expiresAt = new Date(Date.now() + RANDOM_RESERVATION_TTL_MS).toISOString();
      try {
        const reservationId = await reservationService.createReservation(
          session.id,
          text.id,
          1,
          currentUser?.id,
          guestId,
          currentUser?.name,
          guestName,
          { expiresAt, ...(guestEmail && { guestEmail }) },
        );

        const reservation: TextStudyReservation = {
          id: reservationId,
          textStudyId: text.id,
          section: 1,
          chosenByName: currentUser?.name || guestName,
          isCompleted: false,
          createdAt: new Date(),
          expiresAt,
          ...(currentUser ? { chosenById: currentUser.id } : { chosenByGuestId: guestId }),
        };
        return { text, reservation };
      } catch (error) {
        // Pris entre-temps : on repioche. Toute autre erreur remonte.
        if (error instanceof SlotTakenError) continue;
        throw error;
      }
    }

    return null;
  }

  /**
   * Repousse l'échéance d'un tirage d'une heure de plus. Renvoie la nouvelle
   * échéance pour que l'appelant la reporte sur son état local.
   */
  async renewRandomReservation(sessionId: string, reservationId: string): Promise<string> {
    const expiresAt = new Date(Date.now() + RANDOM_RESERVATION_TTL_MS).toISOString();
    await reservationService.renewReservationExpiry(sessionId, reservationId, expiresAt);
    return expiresAt;
  }

  /** Voir reservationService.isReservationExpired. */
  isReservationExpired(reservation: { expiresAt?: string; isCompleted: boolean }): boolean {
    return reservationService.isReservationExpired(reservation);
  }

  createLocalReservations(
    items: ReservationSlot[],
    reservationIds: string[],
    currentUser: User | null,
    reservationForm: ReservationForm,
  ): TextStudyReservation[] {
    return items.map((item, index) =>
      reservationService.createLocalReservation(
        reservationIds[index],
        item.textStudyId,
        item.section,
        currentUser,
        reservationForm,
      ),
    );
  }

  private async createSession(
    sessionData: Omit<Session, "id" | "createdAt" | "reservations">,
  ): Promise<string> {
    return await firestoreService.createSession({ ...sessionData, reservations: [] });
  }

  private async generateUniqueSlug(baseName: string, excludeSessionId?: string): Promise<string> {
    // Un nom écrit entièrement en alphabet non latin (hébreu…) donne un slug
    // vide une fois les caractères hors a-z0-9 supprimés : sans base de repli,
    // la session serait stockée avec slug "" et les liens ?session= seraient vides.
    const base = truncateSlug(generateSlug(baseName)) || "session";
    const existing = await firestoreService.getSessionBySlug(base);
    if (!existing || existing.id === excludeSessionId) return base;

    // Suffixes séquentiels d'abord (slugs lisibles : nom-1, nom-2…), mais
    // bornés : chaque essai coûte une requête Firestore, et un nom très
    // populaire en enchaînerait autant que de doublons. Au-delà, un suffixe
    // aléatoire court règle la question en un seul essai supplémentaire.
    for (let counter = 1; counter <= 3; counter++) {
      const candidate = `${base}-${counter}`;
      const found = await firestoreService.getSessionBySlug(candidate);
      if (!found || found.id === excludeSessionId) return candidate;
    }
    return `${base}-${Math.random().toString(36).slice(2, 8)}`;
  }

  async createSessionWithValidation(
    name: string,
    description: string,
    type: EnumTypeTextStudy,
    dateLimit: string,
    personId: string,
    creatorName: string,
    selectedBooks?: string[],
    guestEmailRequired: boolean = false,
  ): Promise<string> {
    if (!name || !description || !type || !dateLimit || !personId || !creatorName) {
      throw new SessionFieldsRequiredError();
    }

    // Modération App Store : pas de terme interdit dans le titre ni la description.
    moderationService.assertClean(name, description);

    const slug = await this.generateUniqueSlug(name);

    return await this.createSession({
      name,
      description,
      type,
      // Champ `date` (YYYY-MM-DD) : la chaîne court jusqu'à la fin de ce jour-là.
      dateLimit: endOfLocalDay(dateLimit),
      dateLimitDay: dateLimit,
      personId,
      creatorName,
      slug,
      selectedBooks,
      guestEmailRequired,
    });
  }

  /**
   * A Nichmat 40 chain: forty places, and a start chosen now (`startDay`,
   * YYYY-MM-DD) or, when null, the day after the fortieth place is taken.
   * Its deadline is the last of the forty days, or a year away while it
   * waits for its readers: the lists and the published versions of the app
   * read it (see deadlineDayFor).
   */
  async createNichmatSession(
    name: string,
    description: string,
    startDay: string | null,
    personId: string,
    creatorName: string,
    guestEmailRequired: boolean = false,
  ): Promise<string> {
    if (!name || !description || !personId || !creatorName) {
      throw new SessionFieldsRequiredError();
    }
    moderationService.assertClean(name, description);
    const slug = await this.generateUniqueSlug(name);
    const deadlineDay = deadlineDayFor(startDay, localDayKey());

    return await this.createSession({
      name,
      description,
      type: EnumTypeTextStudy.Nichmat,
      dateLimit: endOfLocalDay(deadlineDay),
      dateLimitDay: deadlineDay,
      personId,
      creatorName,
      slug,
      guestEmailRequired,
      ...(startDay ? { startDay } : { startsWhenFull: true }),
    });
  }

  /**
   * A chain that waited for its readers has its start once the fortieth
   * place is taken: its creator's app records it, with the deadline that
   * follows, so that a place freed later does not move the forty days.
   * Returns the session as recorded, or null when there was nothing to do.
   */
  async recordNichmatStart(session: Session, currentUser: User | null): Promise<Session | null> {
    if (!isNichmat(session) || !this.canManageSession(session, currentUser)) return null;
    const startDay = startToRecord(session);
    if (!startDay) return null;
    const deadlineDay = deadlineDayFor(startDay);
    const changes = {
      startDay,
      dateLimit: endOfLocalDay(deadlineDay),
      dateLimitDay: deadlineDay,
      updatedAt: new Date(),
    };
    await firestoreService.updateSession(session.id, changes);
    return { ...session, ...changes };
  }

  /** The places of a Nichmat 40 chain still free. */
  nichmatFreePlaces(session: Session): number {
    return NICHMAT_PLACES - placesOf(session).size;
  }

  /**
   * Les types des chaînes que la liste publique « En cours » montre : ni
   * masquées, ni d'un créateur bloqué, ni terminées, ni la chaîne perpétuelle.
   */
  listedTypes(sessions: Session[], blockedCreatorIds: string[] = []): EnumTypeTextStudy[] {
    const blocked = new Set(blockedCreatorIds);
    const types = new Set<EnumTypeTextStudy>();
    for (const s of sessions) {
      if (s.hidden === true || blocked.has(s.personId)) continue;
      if (s.perpetual === true || this.isSessionFinished(s)) continue;
      types.add(s.type);
    }
    return Array.from(types);
  }

  sortSessionsByDate(sessions: Session[]): Session[] {
    return [...sessions].sort(
      (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
    );
  }

  groupTextStudiesByBook(textStudies: TextStudy[]): Record<string, TextStudy[]> {
    const grouped: Record<string, TextStudy[]> = {};

    textStudies.forEach((textStudy) => {
      if (!grouped[textStudy.livre]) {
        grouped[textStudy.livre] = [];
      }
      grouped[textStudy.livre].push(textStudy);
    });

    Object.keys(grouped).forEach((bookName) => {
      grouped[bookName] = this.sortTextStudiesByType(grouped[bookName]);
    });

    return grouped;
  }

  private sortTextStudiesByType(textStudies: TextStudy[]): TextStudy[] {
    return [...textStudies].sort((a, b) => {
      if (a.type === EnumTypeTextStudy.Tehilim) {
        const aNumber = this.extractTehilimNumber(a.name);
        const bNumber = this.extractTehilimNumber(b.name);
        if (aNumber !== null && bNumber !== null) {
          return aNumber - bNumber;
        }
      }

      return catalogRank(a.id) - catalogRank(b.id);
    });
  }

  private extractTehilimNumber(tehilimName: string): number | null {
    const match = tehilimName.match(/Tehilim\s+(\d+)/);
    return match ? parseInt(match[1], 10) : null;
  }

  isTextOrSectionReserved(
    textStudyId: string,
    section: number | undefined,
    session: Session,
  ): { isReserved: boolean; reservedBy?: string } {
    return reservationService.isTextOrSectionReserved(textStudyId, section, session);
  }

  formatBookName(bookName: string): string {
    return SearchService.formatBookName(bookName);
  }

  async markReservationAsCompleted(
    sessionId: string,
    reservationId: string,
    isCompleted: boolean,
  ): Promise<void> {
    return await reservationService.markReservationAsCompleted(
      sessionId,
      reservationId,
      isCompleted,
    );
  }

  async updateSession(
    sessionId: string,
    sessionData: {
      name: string;
      description: string;
      dateLimit: string;
      slug?: string;
      guestEmailRequired?: boolean;
    },
  ): Promise<void> {
    // Même filtre qu'à la création : une session propre ne doit pas pouvoir
    // devenir problématique par une modification ultérieure.
    moderationService.assertClean(sessionData.name, sessionData.description);
    try {
      // Le slug est l'identifiant public qui compose le lien de partage. On ne
      // le régénère JAMAIS lors d'un renommage : sinon tous les liens déjà
      // partagés deviennent « session introuvable ». On n'en génère un que pour
      // les sessions héritées qui n'en ont pas encore.
      const slug =
        sessionData.slug?.trim() || (await this.generateUniqueSlug(sessionData.name, sessionId));
      await firestoreService.updateSession(sessionId, {
        name: sessionData.name,
        description: sessionData.description,
        // Même règle qu'à la création : la journée limite compte entière. La
        // modale donne un jour (YYYY-MM-DD), que `new Date` aurait lu à minuit
        // UTC, soit la veille au soir à l'ouest de Greenwich.
        dateLimit: endOfLocalDay(sessionData.dateLimit),
        dateLimitDay: sessionData.dateLimit,
        slug,
        updatedAt: new Date(),
        ...(sessionData.guestEmailRequired !== undefined && {
          guestEmailRequired: sessionData.guestEmailRequired,
        }),
      });
    } catch (error) {
      console.error("Erreur lors de la mise à jour de la session:", error);
      throw error;
    }
  }

  async endSession(sessionId: string): Promise<void> {
    try {
      await firestoreService.updateSession(sessionId, {
        isEnded: true,
        endedAt: new Date(),
        updatedAt: new Date(),
      });
    } catch (error) {
      console.error("Erreur lors de la fin de session:", error);
      throw error;
    }
  }

  canEditSession(session: Session): boolean {
    return !session.isEnded;
  }

  /**
   * Terminée : close par son créateur, ou date limite dépassée. La journée de
   * la date limite compte entière (voir endOfLocalDay).
   */
  isSessionFinished(session: Session): boolean {
    if (session.isEnded) return true;
    // La chaîne perpétuelle ne finit pas : sa date limite lointaine n'est là
    // que pour les versions de l'app qui ne la connaissent pas.
    if (session.perpetual) return false;
    // Nichmat 40 ends with its forty days, wherever they fall.
    if (isNichmat(session)) return isNichmatFinished(session);
    return Date.now() > deadlineOf(session).getTime();
  }

  canEndSession(session: Session): boolean {
    return !session.isEnded && !session.perpetual;
  }

  // === MÉTHODES DE GESTION POUR LES CRÉATEURS ===

  canManageSession(session: Session, currentUser: User | null): boolean {
    if (!currentUser) return false;
    return session.personId === currentUser.id;
  }
}

export const sessionService = new SessionService();
