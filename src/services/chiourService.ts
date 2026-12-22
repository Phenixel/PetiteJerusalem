import { doc, increment, setDoc, updateDoc } from "firebase/firestore";
import { db } from "../firebase/firestore";
import type { Chiour } from "../models/models";
import { chiourFirestoreRepository } from "../repositories/chiourFirestoreRepository";
import { cached } from "./cached";
import { chiourimCatalog } from "./chiourimCatalog";
import type { LightCatalog } from "./chiourimIndex";
import { prepareTexts, searchItems } from "./fuzzySearch";
import { byEpisode, serieService, type Serie } from "./serieService";

function generateChiourSlug(name: string): string {
  return name
    .trim()
    .replace(/\s+/g, "-")
    .replace(/[/'"""''`?#]/g, "");
}

/**
 * Les catégories d'un ensemble de chiourim, sans doublon, dans l'ordre du
 * français : « Émouna » avant « Halakha ». Un `sort()` nu rangeait par code
 * Unicode, et les initiales accentuées partaient en fin de liste.
 */
export function sortedCategories(chiourim: Chiour[]): string[] {
  const set = new Set<string>();
  chiourim.forEach((c) => c.categories.forEach((cat) => set.add(cat)));
  return [...set].sort((a, b) => a.localeCompare(b, "fr"));
}

const CACHE_TTL = 60 * 60 * 1000; // 1h

class ChiourService {
  /**
   * The whole catalog: the light file of the site, else Firestore, else the
   * copy kept on the device (chiourimCatalog.ts).
   */
  private readonly chiourim = cached(CACHE_TTL, async () => {
    this.source = await chiourimCatalog.light();
    if (this.source) return this.source.chiourim;
    try {
      return await chiourFirestoreRepository.fetchAll();
    } catch (error) {
      this.source = await chiourimCatalog.saved();
      if (this.source) return this.source.chiourim;
      throw error;
    }
  });
  private source: LightCatalog | null = null;

  // Derived from the lessons: no source of their own.
  private readonly categories = cached(CACHE_TTL, async () =>
    sortedCategories(await this.getAllChiourim()),
  );

  getAllChiourim(): Promise<Chiour[]> {
    // Opened offline from the device's copy, and the network is back.
    if (chiourimCatalog.isOutdatedCopy(this.source)) this.forgetLists();
    return this.chiourim.get();
  }

  getCachedChiourim(): Chiour[] | null {
    return this.chiourim.peek();
  }

  private fresh(): Chiour[] | null {
    return this.isCacheStale() ? null : this.chiourim.peek();
  }

  /**
   * The catalog when it costs no more than a light file: null when only the
   * whole collection could give it, and a page then reads what it shows.
   */
  private async cheapCatalog(): Promise<Chiour[] | null> {
    const fresh = this.fresh();
    if (fresh) return fresh;
    return (await chiourimCatalog.light()) ? this.getAllChiourim() : null;
  }

  /**
   * One lesson with its description, for one document read at most: the first
   * render of a shared link does not wait for the catalog.
   */
  async getChiourBySlug(slug: string): Promise<Chiour | null> {
    const known = this.fresh()?.find((c) => c.slug === slug);
    if (known && known.description !== null) return known;
    try {
      const single = await chiourFirestoreRepository.fetchBySlug(slug);
      if (known) {
        // Taken offline since the catalog was made.
        if (!single) return null;
        known.description = single.description;
        return known;
      }
      // Published since: it takes its place in the list already read, which is
      // not read again for one lesson.
      const list = this.fresh();
      if (single && !list?.some((c) => c.slug === slug)) list?.push(single);
      return single;
    } catch (error) {
      if (known) return known;
      throw error;
    }
  }

  /** The episodes of a series, in order. */
  async getChiourimOfSerie(serieId: string): Promise<Chiour[]> {
    const all = await this.cheapCatalog();
    if (all) return serieService.episodesOf(serieId, all);
    return this.orSaved(
      async () => (await chiourFirestoreRepository.fetchBySerie(serieId)).sort(byEpisode),
      (saved) => serieService.episodesOf(serieId, saved),
    );
  }

  /** The lessons of the author behind an address, null when there is none. */
  async getChiourimOfAuteur(slug: string): Promise<{ auteur: string; chiourim: Chiour[] } | null> {
    const among = (all: Chiour[]) => {
      const auteur = this.findAuteurBySlug(all, slug);
      return auteur ? { auteur, chiourim: this.filterByAuteur(all, auteur) } : null;
    };
    const all = await this.cheapCatalog();
    if (all) return among(all);
    return this.orSaved(async () => {
      // An author's id is the slug of the name they were created with. Renamed
      // since, or never registered: only the whole catalog can tell.
      const own = among(await chiourFirestoreRepository.fetchByAuteur(slug));
      return own ?? among(await this.getAllChiourim());
    }, among);
  }

  /** The lessons begun on this device, with their series: the player goes on in it. */
  async getChiourimToResume(slugs: string[]): Promise<Chiour[]> {
    const all = await this.cheapCatalog();
    if (all) return all;
    return this.orSaved(
      async () => {
        const begun = await chiourFirestoreRepository.fetchBySlugs(slugs);
        const series = new Set(begun.flatMap((c) => c.serieId ?? []));
        const episodes = await Promise.all(
          [...series].map((id) => chiourFirestoreRepository.fetchBySerie(id)),
        );
        return [...begun.filter((c) => !c.serieId), ...episodes.flat()];
      },
      (saved) => saved,
    );
  }

  private async orSaved<T>(read: () => Promise<T>, from: (saved: Chiour[]) => T): Promise<T> {
    try {
      return await read();
    } catch (error) {
      const saved = await chiourimCatalog.saved();
      if (saved) return from(saved.chiourim);
      throw error;
    }
  }

  // The lessons of a text, by text: a book's page asks at every chapter, one
  // query per book and per hour is enough.
  private readonly byTexte = new Map<number, ReturnType<typeof cached<Chiour[]>>>();

  /** The lessons on one text of the library: from the catalog at hand, else a query on it. */
  getChiourimOfTexte(texteId: number): Promise<Chiour[]> {
    const fresh = this.fresh();
    if (fresh) return Promise.resolve(fresh.filter((c) => c.texteId === texteId));
    let entry = this.byTexte.get(texteId);
    if (!entry) {
      entry = cached(CACHE_TTL, () =>
        this.orSaved(
          () => chiourFirestoreRepository.fetchByTexte(texteId),
          (saved) => saved.filter((c) => c.texteId === texteId),
        ),
      );
      this.byTexte.set(texteId, entry);
    }
    return entry.get();
  }

  /**
   * Fills in the descriptions the light catalog leaves out, for a search. True
   * when there was something to add.
   */
  async completeDescriptions(chiourim: Chiour[]): Promise<boolean> {
    const missing = chiourim.filter((c) => c.description === null && !this.withoutText.has(c));
    if (!missing.length) return false;
    const texts = await chiourimCatalog.descriptions();
    if (!texts) return false;
    await prepareTexts(texts.values());
    for (const chiour of missing) {
      const text = texts.get(chiour.slug);
      // Left unknown: that file can be older than the catalog, and the page of
      // a lesson published since still has to read it.
      if (text === undefined) this.withoutText.add(chiour);
      else chiour.description = text;
    }
    return true;
  }

  /** The lessons the file of descriptions did not know. */
  private readonly withoutText = new WeakSet<Chiour>();

  private forgetLists(): void {
    this.chiourim.invalidate();
    this.categories.invalidate();
    this.byTexte.clear();
  }

  /** After any change made from here: the next lists come straight from Firestore. */
  invalidateCache(): void {
    chiourimCatalog.changed();
    this.forgetLists();
  }

  /**
   * Counts a view (the lesson's page opened), once per browsing session. Best
   * effort, never in the visitor's way.
   *
   * On a document of its own: written on the lesson, every listen woke the
   * function that follows its publication. Until the rules know that document,
   * the count goes where the released apps put it, and both are added up.
   */
  registerView(slug: string): void {
    const key = `chiour-viewed:${slug}`;
    try {
      if (sessionStorage.getItem(key)) return;
      sessionStorage.setItem(key, "1");
    } catch {
      // No sessionStorage (strict private browsing): counted all the same, a
      // reload counts one more at worst.
    }
    setDoc(doc(db, "chiourViews", slug), { views: increment(1) }, { merge: true })
      .catch((error) => {
        if (error?.code !== "permission-denied") throw error;
        return updateDoc(doc(db, "chiourim", slug), { views: increment(1) });
      })
      .catch((error) => {
        // A draft, or a lesson deleted: the view is simply lost.
        console.warn("View not counted:", error?.code ?? error);
      });
  }

  isCacheStale(): boolean {
    return this.chiourim.isStale() || chiourimCatalog.isOutdatedCopy(this.source);
  }

  getCategories(): Promise<string[]> {
    return this.categories.get();
  }

  getRecommendations(current: Chiour, allChiourim: Chiour[], max = 2): Chiour[] {
    const others = allChiourim.filter((c) => c.slug !== current.slug);

    const scored = others.map((c) => {
      let score = 0;
      for (const cat of c.categories) {
        if (current.categories.includes(cat)) score += 2;
      }
      if (c.auteur && c.auteur === current.auteur) score += 1;
      return { chiour: c, score };
    });

    scored.sort((a, b) => b.score - a.score);
    return scored.slice(0, max).map((s) => s.chiour);
  }

  /**
   * By title, rav, series, category or description, spelling variants and
   * typos included (see fuzzySearch), from most to least relevant. The
   * series counts: a title no longer repeats it (« Chapitre 3 (2/7) »), and
   * « Pélé Yoets » must find all its episodes. The series already read are
   * enough; before they arrive, the search runs without them.
   */
  filterBySearch(
    chiourim: Chiour[],
    searchTerm: string,
    series: Serie[] | null = serieService.peekSeries(),
  ): Chiour[] {
    const serieNames = new Map((series ?? []).map((s) => [s.id, s.name]));
    return searchItems(chiourim, searchTerm, (c) => [
      c.name,
      c.auteur,
      c.serieId ? serieNames.get(c.serieId) : null,
      ...c.categories,
      { text: c.description, long: true },
    ]);
  }

  filterByCategory(chiourim: Chiour[], category: string): Chiour[] {
    if (category === "all") return chiourim;
    return chiourim.filter((c) => c.categories.includes(category));
  }

  filterByAuteur(chiourim: Chiour[], auteur: string): Chiour[] {
    return chiourim.filter((c) => c.auteur === auteur);
  }

  generateAuteurSlug(auteur: string): string {
    return generateChiourSlug(auteur);
  }

  findAuteurBySlug(chiourim: Chiour[], slug: string): string | null {
    for (const c of chiourim) {
      if (c.auteur && generateChiourSlug(c.auteur) === slug) return c.auteur;
    }
    return null;
  }
}

export const chiourService = new ChiourService();
