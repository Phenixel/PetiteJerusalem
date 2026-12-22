import { shallowRef } from "vue";
import { collection, doc, getDoc } from "firebase/firestore";
import { db } from "../firebase/firestore";
import { serverDocs } from "../firebase/serverDocs";
import type { Chiour, SerieDoc } from "../models/models";
import { cached } from "./cached";
import { chiourimCatalog } from "./chiourimCatalog";
import type { LightCatalog } from "./chiourimIndex";

export type Serie = SerieDoc & { id: string };

// Même stratégie de cache que chiourService : catalogue modeste, lecture
// publique, on rafraîchit surtout pour voir les nouveautés de l'admin.
const CACHE_TTL = 60 * 60 * 1000; // 1h

/**
 * L'ordre d'une série : par numéro d'épisode, les sans-numéro en fin, par
 * nom. Le même tri sert la page d'une série et le studio des auteurs.
 */
export function byEpisode(
  a: { episode?: number | null; name: string },
  b: { episode?: number | null; name: string },
): number {
  if (a.episode != null && b.episode != null) return a.episode - b.episode;
  if (a.episode != null) return -1;
  if (b.episode != null) return 1;
  return a.name.localeCompare(b.name, "fr");
}

/**
 * Le numéro proposé pour un nouvel épisode : le plus grand déjà pris, plus
 * un. Le nombre d'épisodes plus un doublait un numéro dès qu'un épisode du
 * milieu avait été supprimé (1, 3 : on proposait 3).
 */
export function nextEpisodeNumber(episodes: { episode?: number | null }[]): number {
  return episodes.reduce((max, e) => Math.max(max, e.episode ?? 0), 0) + 1;
}

/**
 * Le numéro d'épisode tel que le champ du formulaire le rend. Vidé, un champ
 * `v-model.number` donne la chaîne vide, que le serveur refusait : l'auteur
 * ne pouvait plus retirer un numéro. Vide veut dire « sans numéro ».
 */
export function episodeFromField(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

/**
 * Les séries déjà lues, réactives : une ligne de cours affichée avant leur
 * arrivée prend le nom de sa série dès qu'il est connu.
 */
const knownSeries = shallowRef<Serie[] | null>(null);

class SerieService {
  private readonly series = cached(CACHE_TTL, async () => {
    this.source = await chiourimCatalog.light();
    const series = this.source?.series ?? (await this.fetchSeries());
    knownSeries.value = series;
    return series;
  });
  private source: LightCatalog | null = null;

  private async fetchSeries(): Promise<Serie[]> {
    try {
      const snap = await serverDocs(collection(db, "series"));
      const series = snap.docs.map((d) => ({ ...(d.data() as SerieDoc), id: d.id }));
      return series.sort((a, b) => a.name.localeCompare(b.name, "fr"));
    } catch (error) {
      this.source = await chiourimCatalog.saved();
      if (this.source) return this.source.series;
      throw error;
    }
  }

  getAllSeries(): Promise<Serie[]> {
    if (chiourimCatalog.isOutdatedCopy(this.source)) this.series.invalidate();
    return this.series.get();
  }

  /** Les séries déjà en cache, sans rien charger (le mini-lecteur, une ligne de cours). */
  peekSeries(): Serie[] | null {
    return knownSeries.value;
  }

  async getSerie(serieId: string): Promise<Serie | null> {
    const series = await this.getAllSeries();
    const known = series.find((s) => s.id === serieId);
    if (known) return known;
    // Created since the list was read: its own document says whether it exists.
    if (!serieId) return null;
    const snap = await getDoc(doc(db, "series", serieId));
    if (!snap.exists()) return null;
    const created = { ...(snap.data() as SerieDoc), id: snap.id };
    knownSeries.value = [...series, created];
    return created;
  }

  /** After a change made from here: read again from Firestore, not from the light catalog. */
  invalidateCache(): void {
    chiourimCatalog.changed();
    this.series.invalidate();
  }

  /** Épisodes d'une série, triés par numéro (les sans-numéro en fin, par nom). */
  episodesOf(serieId: string, all: Chiour[]): Chiour[] {
    return all.filter((c) => c.serieId === serieId).sort(byEpisode);
  }

  /** Épisode suivant du même chiour dans sa série, ou null. */
  getNextEpisode(current: Chiour, all: Chiour[]): Chiour | null {
    if (!current.serieId || current.episode == null) return null;
    const candidates = all.filter(
      (c) =>
        c.serieId === current.serieId &&
        c.slug !== current.slug &&
        c.episode != null &&
        c.episode > (current.episode as number),
    );
    candidates.sort((a, b) => (a.episode as number) - (b.episode as number));
    return candidates[0] ?? null;
  }

  /** Épisode précédent du même chiour dans sa série, ou null. */
  getPreviousEpisode(current: Chiour, all: Chiour[]): Chiour | null {
    if (!current.serieId || current.episode == null) return null;
    const candidates = all.filter(
      (c) =>
        c.serieId === current.serieId &&
        c.slug !== current.slug &&
        c.episode != null &&
        c.episode < (current.episode as number),
    );
    candidates.sort((a, b) => (b.episode as number) - (a.episode as number));
    return candidates[0] ?? null;
  }
}

export const serieService = new SerieService();
