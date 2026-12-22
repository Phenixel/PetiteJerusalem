/**
 * The times already computed, by place and day. The setting that changes them,
 * the opinion, empties it: hence a module of its own.
 */
import type { ZmanTime } from "./times";

/** Quelques jours autour d'aujourd'hui, à un ou deux lieux : au-delà, on recalcule. */
export const ZMANIM_CACHE_LIMIT = 8;

export const zmanimCache = new Map<string, ZmanTime[]>();
