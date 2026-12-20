import { authService, type User } from "./authService";
import { userPreferencesService } from "./userPreferencesService";

/**
 * Reprise de lecture et marque-pages.
 *
 * Toujours en localStorage (la bibliothèque est publique, la majorité des
 * lecteurs n'ont pas de compte), et synchronisé dans userPreferences pour les
 * connectés (reprise sur un autre appareil). En cas de conflit, la position la
 * plus récente gagne ; les marque-pages sont fusionnés par id.
 */

/** Dernière position de lecture dans un texte. */
export interface ReadingPosition {
  /** Id catalogue (textStudies.json), en string. */
  textId: string;
  /** Index de section (chapitre) pour les textes multi-sections, sinon null. */
  section: number | null;
  /** Index (base 0) de la ligne/verset dans la section. */
  line: number;
  /** Chemin canonique de lecture (/bibliotheque/…), sans query. */
  path: string;
  /** Libellé d'affichage ("Noah", "Shir Hashirim · Chapitre 2 (ב)"). */
  label: string;
  /** Epoch ms de la dernière mise à jour. */
  at: number;
}

/**
 * Espace des marque-pages : ceux posés dans la bibliothèque et ceux posés
 * dans la lecture quotidienne vivent séparément (même verset marquable des
 * deux côtés, listes indépendantes).
 */
export type BookmarkScope = "library" | "daily";

/** Marque-page posé par le lecteur sur un verset. */
export interface Bookmark {
  /** Un seul marque-page par verset et par espace (préfixe `daily:` pour la lecture quotidienne). */
  id: string;
  textId: string;
  section: number | null;
  line: number;
  path: string;
  label: string;
  at: number;
  /** Absent sur les marque-pages historiques : ils sont de la bibliothèque. */
  scope?: BookmarkScope;
}

/**
 * Textes liturgiques (Moadim, Brahot, Sidour) : ni « reprendre là où vous
 * étiez », ni marque-page. Une tefila se lit du début, on n'y revient pas à
 * un paragraphe. Le lecteur n'enregistre plus leurs positions ni leurs
 * marque-pages, et ceux hérités d'une version antérieure (localStorage ou
 * compte) sont purgés à la lecture, reconnus à leur chemin, pour ne pas
 * embarquer le catalogue ici.
 *
 * Les Sli'hot ont eu un corpus à elles avant de rejoindre les Moadim : leur
 * ancien chemin reste reconnu, sans quoi les positions qu'il a laissées ne
 * seraient jamais purgées.
 */
const LITURGY_PATH = /^\/bibliotheque\/(?:moadim|slihot|brahot|sidour)\//;

const POSITIONS_KEY = "pj-reading-positions";
/** Date du dernier « ignorer » sur la ligne de reprise de la bibliothèque. */
const RESUME_DISMISSED_KEY = "pj-reading-resume-dismissed";
const BOOKMARKS_KEY = "pj-bookmarks";
const TOMBSTONES_KEY = "pj-bookmark-tombstones";
/**
 * Le dernier compte fusionné sur cet appareil, et l'instant où il l'a quitté
 * (null tant qu'il est connecté). Absent : rien n'a encore appartenu à un
 * compte. Voir discardLeftBy.
 */
const OWNER_KEY = "pj-reading-owner";
const MAX_POSITIONS = 50;
const MAX_BOOKMARKS = 200;
const MAX_TOMBSTONES = 300;
/** Délai avant d'envoyer les positions au cloud (regroupe les scrolls). */
const CLOUD_SAVE_DELAY_MS = 8000;

export function bookmarkId(
  textId: string,
  section: number | null,
  line: number,
  scope: BookmarkScope = "library",
): string {
  const base = `${textId}#${section ?? 0}#${line}`;
  return scope === "daily" ? `daily:${base}` : base;
}

function readJson<T>(key: string, fallback: T): T {
  if (typeof localStorage === "undefined") return fallback;
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

function writeJson(key: string, value: unknown): void {
  if (typeof localStorage === "undefined") return;
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Stockage plein ou indisponible : la lecture reste possible sans reprise.
  }
}

/**
 * Sérialisation canonique (clés d'objets triées) pour comparer l'état local à
 * l'état cloud : Firestore renvoie les maps triées alphabétiquement alors que
 * les positions locales sont rangées par récence, un JSON.stringify naïf les
 * verrait toujours différentes et pousserait une écriture à chaque lancement.
 */
function stableStringify(value: unknown): string {
  return JSON.stringify(value, (_key, val: unknown) =>
    val && typeof val === "object" && !Array.isArray(val)
      ? Object.fromEntries(
          Object.entries(val as Record<string, unknown>).sort(([a], [b]) => a.localeCompare(b)),
        )
      : val,
  );
}

/** Les marque-pages, dans un ordre stable pour la comparaison ci-dessus. */
function sortedById(bookmarks: Bookmark[]): Bookmark[] {
  return [...bookmarks].sort((a, b) => a.id.localeCompare(b.id));
}

interface ReadingOwner {
  id: string;
  leftAt: number | null;
}

function readOwner(): ReadingOwner | null {
  const owner = readJson<Partial<ReadingOwner> | null>(OWNER_KEY, null);
  if (!owner || typeof owner.id !== "string") return null;
  return { id: owner.id, leftAt: typeof owner.leftAt === "number" ? owner.leftAt : null };
}

/** Garde les tombstones les plus récentes (l'inventaire ne grossit pas sans fin). */
function pruneTombstones(tombstones: Record<string, number>): Record<string, number> {
  const entries = Object.entries(tombstones)
    .sort(([, a], [, b]) => b - a)
    .slice(0, MAX_TOMBSTONES);
  return Object.fromEntries(entries);
}

class ReadingProgressService {
  private user: User | null = null;
  private cloudSaveTimer: ReturnType<typeof setTimeout> | null = null;
  private syncPromise: Promise<void> | null = null;
  private authStarted = false;
  /**
   * Le compte dont l'état a été lu et fusionné. Tant qu'il ne l'a pas été,
   * l'état local n'est qu'une partie du tout : l'écrire tel quel effacerait
   * du compte les marque-pages posés sur les autres appareils.
   */
  private syncedUserId: string | null = null;

  /**
   * Démarre l'écoute d'authentification (une fois) et, à la connexion,
   * fusionne l'état local avec celui du compte. À attendre avant de lire une
   * position quand la fraîcheur inter-appareils compte.
   */
  ensureSynced(): Promise<void> {
    if (!this.authStarted) {
      this.authStarted = true;
      this.syncPromise = new Promise((resolveFirst) => {
        let first = true;
        authService.onAuthChanged((user) => {
          this.user = user;
          if (user?.id !== this.syncedUserId) this.syncedUserId = null;
          this.noteDeparture(user?.id ?? null);
          const done = user ? this.syncWithCloud(user.id).catch(() => {}) : Promise.resolve();
          if (first) {
            first = false;
            void done.finally(() => resolveFirst());
          }
        });
      });
    }
    return this.syncPromise ?? Promise.resolve();
  }

  /**
   * Le dernier compte fusionné n'est plus celui qui est connecté (personne,
   * ou un autre) : on retient l'instant, une fois. Ce qui est daté d'avant
   * lui appartient, ce qui suivra non.
   */
  private noteDeparture(userId: string | null): void {
    const owner = readOwner();
    if (!owner || owner.leftAt !== null || owner.id === userId) return;
    writeJson(OWNER_KEY, { ...owner, leftAt: Date.now() });
  }

  /**
   * Un autre compte que le dernier fusionné arrive : ce que celui-là a laissé
   * sur l'appareil (tout ce qui date d'avant son départ) ne doit pas être
   * versé dans celui-ci. Ce qui a été lu ou marqué depuis, sans compte, reste
   * et rejoindra le compte, comme sur un appareil neuf.
   */
  private discardLeftBy(owner: ReadingOwner): void {
    const leftAt = owner.leftAt ?? Infinity;
    const positions = Object.entries(this.positions()).filter(([, p]) => p.at >= leftAt);
    writeJson(POSITIONS_KEY, Object.fromEntries(positions));
    writeJson(
      BOOKMARKS_KEY,
      this.bookmarksAll().filter((b) => b.at >= leftAt),
    );
    const tombstones = Object.entries(this.tombstones()).filter(([, at]) => at >= leftAt);
    writeJson(TOMBSTONES_KEY, Object.fromEntries(tombstones));
  }

  // ---- Positions ----

  private positions(): Record<string, ReadingPosition> {
    const byText = readJson<Record<string, ReadingPosition>>(POSITIONS_KEY, {});
    // Purge des positions liturgiques héritées : la prochaine écriture cloud
    // (savePosition/toggleBookmark) emporte aussi ce nettoyage côté compte.
    let changed = false;
    for (const [textId, position] of Object.entries(byText)) {
      if (LITURGY_PATH.test(position.path)) {
        delete byText[textId];
        changed = true;
      }
    }
    if (changed) writeJson(POSITIONS_KEY, byText);
    return byText;
  }

  /** Dernière position enregistrée pour un texte, sinon null. */
  getPosition(textId: string): ReadingPosition | null {
    return this.positions()[textId] ?? null;
  }

  /** Dernière position tous textes confondus. */
  getLastPosition(): ReadingPosition | null {
    const all = Object.values(this.positions());
    if (all.length === 0) return null;
    return all.reduce((a, b) => (b.at > a.at ? b : a));
  }

  /**
   * Ce que propose la bibliothèque : la dernière lecture, et elle seule.
   *
   * Les positions des autres textes restent en mémoire (chaque texte rouvre
   * là où on l'avait laissé), mais elles ne remontent pas ici : refermer la
   * ligne de reprise faisait défiler tout l'historique, un texte après
   * l'autre, jusqu'à ce qu'il n'en reste plus. Une fois refermée, la ligne ne
   * revient qu'avec une lecture plus récente que le refus.
   */
  getResumePosition(): ReadingPosition | null {
    const last = this.getLastPosition();
    if (!last) return null;
    return last.at > readJson<number>(RESUME_DISMISSED_KEY, 0) ? last : null;
  }

  /**
   * « Ignorer » : ce texte-là est fini, et la bibliothèque n'en propose pas un
   * plus ancien à la place.
   */
  dismissResume(textId: string): void {
    writeJson(RESUME_DISMISSED_KEY, Date.now());
    this.clearPosition(textId);
  }

  savePosition(position: Omit<ReadingPosition, "at">): void {
    const byText = this.positions();
    byText[position.textId] = { ...position, at: Date.now() };
    // Cap : on garde les lectures les plus récentes.
    const entries = Object.values(byText)
      .sort((a, b) => b.at - a.at)
      .slice(0, MAX_POSITIONS);
    writeJson(POSITIONS_KEY, Object.fromEntries(entries.map((p) => [p.textId, p])));
    this.scheduleCloudSave();
  }

  /** Oublie la position d'un texte (bouton « Ignorer » de la bannière). */
  clearPosition(textId: string): void {
    const byText = this.positions();
    if (!(textId in byText)) return;
    delete byText[textId];
    writeJson(POSITIONS_KEY, byText);
    this.scheduleCloudSave();
  }

  // ---- Marque-pages ----

  private bookmarksAll(): Bookmark[] {
    const all = readJson<Bookmark[]>(BOOKMARKS_KEY, []);
    // Purge des marque-pages liturgiques hérités, comme pour les positions :
    // la prochaine écriture cloud emporte le nettoyage côté compte.
    const kept = all.filter((b) => !LITURGY_PATH.test(b.path));
    if (kept.length !== all.length) writeJson(BOOKMARKS_KEY, kept);
    return kept;
  }

  getBookmarks(textId: string, scope: BookmarkScope = "library"): Bookmark[] {
    return this.bookmarksAll()
      .filter((b) => b.textId === textId && (b.scope ?? "library") === scope)
      .sort((a, b) => (a.section ?? 0) - (b.section ?? 0) || a.line - b.line);
  }

  /**
   * Every bookmark, of the library and of the daily reading, the latest first
   * (the page of the bookmarks keeps the library's, see bookmarkShelf.ts).
   */
  getAllBookmarks(): Bookmark[] {
    return this.bookmarksAll().sort((a, b) => b.at - a.at);
  }

  /** Nombre de marque-pages par texte (badges de la bibliothèque). */
  getBookmarkCounts(scope: BookmarkScope = "library"): Record<string, number> {
    const counts: Record<string, number> = {};
    for (const b of this.bookmarksAll()) {
      if ((b.scope ?? "library") !== scope) continue;
      counts[b.textId] = (counts[b.textId] ?? 0) + 1;
    }
    return counts;
  }

  /** Marque-pages supprimés (id → date), pour que la fusion ne les ressuscite pas. */
  private tombstones(): Record<string, number> {
    return readJson<Record<string, number>>(TOMBSTONES_KEY, {});
  }

  /**
   * Ajoute ou retire le marque-page du verset. Renvoie l'état final.
   *
   * Un seul marque-page par livre (le texte, dans son espace) : en poser un
   * nouveau retire ceux que le livre portait déjà, comme on déplace le ruban
   * d'un livre plutôt que d'en glisser un deuxième. Ceux qu'une version
   * précédente a laissés à plusieurs restent jusqu'au prochain posé.
   */
  toggleBookmark(bookmark: Omit<Bookmark, "id" | "at">): boolean {
    const scope = bookmark.scope ?? "library";
    const id = bookmarkId(bookmark.textId, bookmark.section, bookmark.line, scope);
    let all = this.bookmarksAll();
    const exists = all.some((b) => b.id === id);
    if (exists) {
      all = all.filter((b) => b.id !== id);
      writeJson(TOMBSTONES_KEY, pruneTombstones({ ...this.tombstones(), [id]: Date.now() }));
    } else {
      const now = Date.now();
      const sameBook = (b: Bookmark) =>
        b.textId === bookmark.textId && (b.scope ?? "library") === scope;
      const replaced = all.filter(sameBook);
      if (replaced.length) {
        all = all.filter((b) => !sameBook(b));
        // Des tombstones, pour que la fusion avec le compte ne les ramène pas.
        const tombstones = { ...this.tombstones() };
        for (const b of replaced) tombstones[b.id] = now;
        writeJson(TOMBSTONES_KEY, pruneTombstones(tombstones));
      }
      all = [...all, { ...bookmark, id, at: now }]
        .sort((a, b) => b.at - a.at)
        .slice(0, MAX_BOOKMARKS);
    }
    writeJson(BOOKMARKS_KEY, all);
    void this.pushToCloud();
    return !exists;
  }

  /**
   * Takes one bookmark away, as it is stored (the list of a text, the
   * bookmarks page), and leaves its tombstone for the merge with the account.
   */
  removeBookmark(bookmark: Bookmark): void {
    const all = this.bookmarksAll();
    if (!all.some((b) => b.id === bookmark.id)) return;
    writeJson(TOMBSTONES_KEY, pruneTombstones({ ...this.tombstones(), [bookmark.id]: Date.now() }));
    writeJson(
      BOOKMARKS_KEY,
      all.filter((b) => b.id !== bookmark.id),
    );
    void this.pushToCloud();
  }

  /**
   * Puts back a bookmark that `removeBookmark` just took away (« Annuler »),
   * and nothing else: unlike `toggleBookmark`, the other bookmarks of its
   * book stay. It is dated now, so that the removal's tombstone, already on
   * its way to the account, does not take it away again at the next merge.
   */
  restoreBookmark(bookmark: Bookmark): void {
    const all = [
      { ...bookmark, at: Date.now() },
      ...this.bookmarksAll().filter((b) => b.id !== bookmark.id),
    ].slice(0, MAX_BOOKMARKS);
    writeJson(BOOKMARKS_KEY, all);
    void this.pushToCloud();
  }

  // ---- Synchronisation cloud ----

  private scheduleCloudSave(): void {
    if (!this.user) return;
    if (this.cloudSaveTimer) clearTimeout(this.cloudSaveTimer);
    this.cloudSaveTimer = setTimeout(() => void this.pushToCloud(), CLOUD_SAVE_DELAY_MS);
  }

  private async pushToCloud(): Promise<void> {
    if (!this.user) return;
    if (this.cloudSaveTimer) {
      clearTimeout(this.cloudSaveTimer);
      this.cloudSaveTimer = null;
    }
    // Compte pas encore lu (serveur injoignable à la connexion) : on retente
    // la fusion, qui écrira elle-même ce qui manque au compte.
    if (this.syncedUserId !== this.user.id) {
      await this.syncWithCloud(this.user.id).catch(() => {});
      return;
    }
    try {
      await userPreferencesService.savePreferences(this.user.id, {
        readingPositions: this.positions(),
        bookmarks: this.bookmarksAll(),
        deletedBookmarks: this.tombstones(),
      });
    } catch {
      // Hors-ligne ou refus : l'état local reste la référence, on réessaiera
      // à la prochaine écriture.
    }
  }

  /** Fusionne local ↔ cloud (position la plus récente par texte, union des marque-pages). */
  private async syncWithCloud(userId: string): Promise<void> {
    // Du serveur, ou rien : getPreferences rendrait des préférences vides sur
    // un échec de lecture, et getPreferencesOrThrow la copie locale d'hier
    // (hors ligne, réseau capricieux). Dans les deux cas la fusion pousserait
    // par-dessus le compte un état qui ignore ce qui a été posé ailleurs
    // depuis. L'échec remonte, rien n'est écrit, la fusion sera retentée.
    const prefs = await userPreferencesService.getPreferencesFromServer(userId);
    // Seulement une fois le compte lu : tant qu'il ne l'est pas, l'appareil
    // garde tout, et ce que ce compte y pose entre-temps est daté d'après le
    // départ du précédent, donc conservé.
    const owner = readOwner();
    if (owner && owner.id !== userId) this.discardLeftBy(owner);
    writeJson(OWNER_KEY, { id: userId, leftAt: null });
    const local = this.positions();
    const cloud = prefs.readingPositions ?? {};
    const merged: Record<string, ReadingPosition> = { ...cloud };
    for (const [textId, position] of Object.entries(local)) {
      if (!merged[textId] || position.at > merged[textId].at) merged[textId] = position;
    }
    const mergedList = Object.values(merged)
      // Le cloud peut encore porter des positions liturgiques : filtrées ici,
      // la comparaison ci-dessous verra la différence et poussera la purge.
      .filter((p) => !LITURGY_PATH.test(p.path))
      .sort((a, b) => b.at - a.at)
      .slice(0, MAX_POSITIONS);
    writeJson(POSITIONS_KEY, Object.fromEntries(mergedList.map((p) => [p.textId, p])));

    // Tombstones : union (la suppression la plus récente par id gagne), pour
    // qu'un marque-page supprimé sur un appareil ne soit pas ressuscité par un
    // autre resté avec l'ancienne liste. Un re-ajout postérieur (b.at plus
    // récent que la tombstone) reprend le dessus.
    const cloudTombstones = prefs.deletedBookmarks ?? {};
    const tombstones: Record<string, number> = { ...cloudTombstones };
    for (const [id, at] of Object.entries(this.tombstones())) {
      if (!tombstones[id] || at > tombstones[id]) tombstones[id] = at;
    }
    const prunedTombstones = pruneTombstones(tombstones);
    writeJson(TOMBSTONES_KEY, prunedTombstones);

    const byId = new Map<string, Bookmark>();
    for (const b of [...(prefs.bookmarks ?? []), ...this.bookmarksAll()]) {
      // Le cloud peut encore porter des marque-pages liturgiques : filtrés
      // ici, la comparaison ci-dessous verra la différence et poussera la purge.
      if (LITURGY_PATH.test(b.path)) continue;
      const deletedAt = prunedTombstones[b.id];
      if (deletedAt !== undefined && deletedAt >= b.at) continue;
      const existing = byId.get(b.id);
      if (!existing || b.at > existing.at) byId.set(b.id, b);
    }
    const mergedBookmarks = [...byId.values()].sort((a, b) => b.at - a.at).slice(0, MAX_BOOKMARKS);
    writeJson(BOOKMARKS_KEY, mergedBookmarks);

    // N'écrit au cloud que si la fusion apporte quelque chose de local
    // (comparaison canonique : l'ordre des clés/éléments ne compte pas).
    const cloudState = stableStringify([cloud, sortedById(prefs.bookmarks ?? []), cloudTombstones]);
    const mergedState = stableStringify([
      this.positions(),
      sortedById(this.bookmarksAll()),
      prunedTombstones,
    ]);
    this.syncedUserId = userId;
    if (cloudState !== mergedState) await this.pushToCloud();
  }
}

export const readingProgressService = new ReadingProgressService();
