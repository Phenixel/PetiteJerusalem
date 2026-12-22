import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { TextStudyReservation } from "../models/models";

vi.mock("../services/firestoreService");
vi.mock("../firebase/firestore", () => ({ db: {} }));

/**
 * A guest who books with their email. The form empties on reload, and the
 * device must still know the booking is theirs: by the random identifier it
 * drew, and by the email itself for the bookings of older versions, which
 * wrote it as the identifier.
 */

const memory = new Map<string, string>();
beforeAll(() => {
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => memory.get(key) ?? null,
    setItem: (key: string, value: string) => void memory.set(key, String(value)),
    removeItem: (key: string) => void memory.delete(key),
    clear: () => memory.clear(),
    key: (index: number) => Array.from(memory.keys())[index] ?? null,
    get length() {
      return memory.size;
    },
  });
});

beforeEach(() => memory.clear());

async function services() {
  vi.resetModules();
  const { reservationService } = await import("../services/reservationService");
  const { guestService } = await import("../services/guestService");
  return { reservationService, guestService };
}

const reservation = (chosenByGuestId: string): TextStudyReservation => ({
  id: "r1",
  textStudyId: "103",
  chosenByGuestId,
  isCompleted: false,
  createdAt: new Date(),
});

describe("l'email d'un invité, après rechargement", () => {
  it("lui laisse annuler sa réservation, formulaire vide", async () => {
    const avant = await services();
    const guestId = avant.reservationService.resolveGuestId({
      name: "Sarah",
      email: " sarah@mail.fr ",
    });
    expect(guestId).not.toContain("@");

    // Rechargement : nouveaux modules, formulaire vide, même stockage.
    const apres = await services();
    expect(apres.reservationService.canUserDeleteReservation(reservation(guestId), null, "")).toBe(
      true,
    );
  });

  it("still recognises a booking made by an older version, under the email", async () => {
    const { reservationService, guestService } = await services();
    guestService.rememberGuestEmail("sarah@mail.fr");
    expect(
      reservationService.canUserDeleteReservation(reservation("sarah@mail.fr"), null, ""),
    ).toBe(true);
  });

  it("ne donne rien sur la réservation d'un autre email", async () => {
    const { reservationService } = await services();
    reservationService.resolveGuestId({ name: "Sarah", email: "sarah@mail.fr" });

    expect(
      reservationService.canUserDeleteReservation(reservation("autre@mail.fr"), null, ""),
    ).toBe(false);
  });

  it("garde les plus récents, sans doublon", async () => {
    const { guestService } = await services();
    for (let i = 1; i <= 7; i++) guestService.rememberGuestEmail(`e${i}@mail.fr`);
    guestService.rememberGuestEmail("e5@mail.fr");

    expect(guestService.getGuestEmails()).toEqual([
      "e5@mail.fr",
      "e7@mail.fr",
      "e6@mail.fr",
      "e4@mail.fr",
      "e3@mail.fr",
    ]);
  });

  it("réserver sans email ne retient rien", async () => {
    const { reservationService, guestService } = await services();
    reservationService.resolveGuestId({ name: "Sarah", email: "  " });

    expect(guestService.getGuestEmails()).toEqual([]);
  });
});
