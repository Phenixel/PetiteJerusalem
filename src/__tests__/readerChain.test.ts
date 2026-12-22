import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  capture,
  installBrowser,
  makeReservation,
  makeSession,
  mountReader,
  signIn,
  squeeze,
  unmountReader,
  type MountedReader,
} from "./mountReader";
import { ReservationGoneError, SlotTakenError } from "../services/appError";
import { guestService } from "../services/guestService";
import { sessionService } from "../services/sessionService";
import { reservationService } from "../services/reservationService";
import { useConfirmHost } from "../composables/useConfirm";
import { useToast } from "../composables/useToast";
import type { Session } from "../models/models";

/**
 * A text read for a chain (`/lire/…?session=`): reserving it, marking it
 * read, giving it back; then the random draw, which reserves by itself and
 * gives back what is not read. The database is not there: what is held is
 * what the page asks of the services, and what it shows of their answers.
 */

const DAVID = { id: "david", name: "David", email: "david@example.com" };
const HOUR = 60 * 60 * 1000;

let chain: Session;
beforeEach(() => {
  installBrowser();
  chain = makeSession();
  vi.spyOn(sessionService, "resolveSession").mockImplementation(async () => chain);
  vi.spyOn(reservationService, "deleteReservation").mockResolvedValue(undefined as never);
  vi.spyOn(sessionService, "markReservationAsCompleted").mockResolvedValue(undefined as never);
});
afterEach(() => {
  unmountReader();
  const { toasts } = useToast();
  toasts.value.splice(0);
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const messages = () => useToast().toasts.value.map((toast) => squeeze(toast.message));
const events = (name: string) =>
  capture.mock.calls.filter(([event]) => event === name).map(([, properties]) => properties);
const path = (reader: MountedReader) => reader.router.currentRoute.value.fullPath;
async function type(reader: MountedReader, value: string) {
  const input = reader.host.querySelector<HTMLInputElement>("#guest-name")!;
  input.value = value;
  input.dispatchEvent(new Event("input"));
  await reader.settle();
}

describe("a guest", () => {
  it("reserves with a name alone, then marks the text read", async () => {
    const create = vi.spyOn(reservationService, "createReservation").mockResolvedValue("r-new");
    const reader = await mountReader("/lire/103?session=ma-chaine");
    expect(reader.text()).toContain("Pour la guérison");
    expect(events("reservation_started")).toEqual([
      {
        session_id: "chain-1",
        text_type: "Tehilim",
        sections_count: 1,
        is_guest: true,
        source: "reading_page",
      },
    ]);

    // Nothing leaves without a name.
    await reader.click(reader.buttons("Réserver ce passage")[0]);
    expect(create).not.toHaveBeenCalled();
    expect(messages()).toContain("Renseignez votre nom pour réserver ce passage.");
    expect(events("reservation_failed")).toEqual([
      expect.objectContaining({ reason: "missing_name" }),
    ]);

    await type(reader, "Sarah");
    expect(events("guest_form_filled")).toHaveLength(1);
    await reader.click(reader.buttons("Réserver ce passage")[0]);
    expect(create).toHaveBeenCalledWith(
      "chain-1",
      "103",
      1,
      undefined,
      guestService.getLocalGuestId(),
      undefined,
      "Sarah",
    );
    expect(reader.text()).toContain("Vous avez réservé ce passage.");
    expect(messages()).toContain("Passage réservé !");

    await reader.click(reader.button("Marquer comme lu"));
    expect(sessionService.markReservationAsCompleted).toHaveBeenCalledWith(
      "chain-1",
      "r-new",
      true,
    );
    expect(reader.text()).toContain("Vous avez lu ce passage.");
    expect(events("section_marked_read")).toEqual([
      { session_id: "chain-1", marked: true, is_guest: true, source: "reading_page" },
    ]);
  });

  it("must give an email where the chain asks for one", async () => {
    chain.guestEmailRequired = true;
    const create = vi.spyOn(reservationService, "createReservation").mockResolvedValue("r-new");
    const reader = await mountReader("/lire/103?session=ma-chaine");
    await type(reader, "Sarah");
    await reader.click(reader.buttons("Réserver ce passage")[0]);
    expect(create).not.toHaveBeenCalled();
    expect(messages()).toContain("Renseignez votre nom et votre email pour réserver ce passage.");
  });
});

describe("a reader with an account", () => {
  beforeEach(() => signIn(DAVID));

  it("reserves at once, and can give the text back", async () => {
    const create = vi.spyOn(reservationService, "createReservation").mockResolvedValue("r-new");
    const reader = await mountReader("/lire/103?session=ma-chaine");
    expect(reader.host.querySelector("#guest-name")).toBeNull();
    await reader.click(reader.buttons("Réserver ce passage")[0]);
    expect(create).toHaveBeenCalledWith(
      "chain-1",
      "103",
      1,
      "david",
      undefined,
      "David",
      undefined,
    );

    const { answer, request } = useConfirmHost();
    await reader.click(reader.buttons("Annuler la réservation")[0]);
    expect(squeeze(request.value?.title)).toBe("Annuler cette réservation ?");
    expect(request.value?.cancelLabel).toBe("La garder");
    expect(request.value?.confirmLabel).toBe("Annuler la réservation");
    answer(true);
    await reader.settle();
    expect(reservationService.deleteReservation).toHaveBeenCalledWith("chain-1", "r-new");
    expect(reader.text()).not.toContain("Vous avez réservé ce passage.");
    // Reserved by hand: one stays on the text.
    expect(path(reader)).toBe("/lire/103?session=ma-chaine");
  });

  it("is told who holds the passage", async () => {
    chain.reservations = [
      makeReservation({ id: "r-other", chosenById: "other", chosenByName: "Rivka" }),
    ];
    const reader = await mountReader("/lire/103?session=ma-chaine");
    expect(reader.text()).toContain("Réservé par Rivka.");
    expect(reader.buttons("Réserver ce passage")).toHaveLength(0);
    expect(events("reservation_started")).toHaveLength(0);
  });

  it("sees who was faster when the place was taken meanwhile", async () => {
    vi.spyOn(reservationService, "createReservation").mockRejectedValue(new SlotTakenError());
    vi.spyOn(sessionService, "refreshReservations").mockImplementation(async (session) => {
      session.reservations = [
        makeReservation({ id: "r-other", chosenById: "other", chosenByName: "Rivka" }),
      ];
    });
    const reader = await mountReader("/lire/103?session=ma-chaine");
    await reader.click(reader.buttons("Réserver ce passage")[0]);
    expect(events("reservation_failed")).toEqual([expect.objectContaining({ reason: "conflict" })]);
    expect(reader.text()).toContain("Réservé par Rivka.");
  });

  it("sees in the list of chapters which are read and which are taken", async () => {
    chain = makeSession({
      type: "Mishna" as never,
      reservations: [
        makeReservation({ id: "a", textStudyId: "41", section: 2, isCompleted: true }),
        makeReservation({ id: "b", textStudyId: "41", section: 3 }),
      ],
    });
    const reader = await mountReader("/lire/41?session=ma-chaine");
    const rows = [...reader.host.querySelectorAll("button.section-row")];
    expect(rows.map((row) => row.querySelectorAll("svg, .app-icon").length)).toEqual([
      1, 2, 2, 1, 1, 1, 1, 1, 1,
    ]);
  });

  it("goes back to the chain", async () => {
    const reader = await mountReader("/lire/103?session=ma-chaine");
    await reader.click(reader.button("Retour à la session"));
    expect(path(reader)).toBe("/share-reading/session/ma-chaine");
  });

  it("keeps the text when the chain cannot be read", async () => {
    vi.mocked(sessionService.resolveSession).mockRejectedValue(new Error("offline"));
    vi.spyOn(console, "error").mockImplementation(() => {});
    const reader = await mountReader("/lire/103?session=ma-chaine");
    expect(reader.host.querySelectorAll("[data-line]").length).toBeGreaterThan(0);
    expect(reader.text()).not.toContain("Pour la guérison");
  });
});

describe("a random draw", () => {
  beforeEach(() => signIn(DAVID));
  const DRAW = "/lire/103?session=ma-chaine&tirage=1";
  let count = 0;
  const draws = () =>
    vi
      .spyOn(reservationService, "createReservation")
      .mockImplementation(async () => `draw-${++count}`);
  beforeEach(() => {
    count = 0;
  });

  it("reserves the text on arrival, for an hour", async () => {
    const create = draws();
    const reader = await mountReader(DRAW);
    expect(create).toHaveBeenCalledTimes(1);
    const [, textId, , userId, , , , options] = create.mock.calls[0];
    expect([textId, userId]).toEqual(["103", "david"]);
    const left = Date.parse((options as { expiresAt: string }).expiresAt) - Date.now();
    expect(left).toBeGreaterThan(HOUR - 60_000);
    expect(left).toBeLessThanOrEqual(HOUR);
    expect(reader.text()).toContain("Vous avez réservé ce passage.");
    expect(events("reservation_completed")).toEqual([
      expect.objectContaining({ source: "random_button" }),
    ]);
  });

  it("reserves nothing twice when it is already the reader's", async () => {
    const create = draws();
    chain.reservations = [
      makeReservation({
        chosenById: "david",
        expiresAt: new Date(Date.now() + HOUR).toISOString(),
      }),
    ];
    await mountReader(DRAW);
    expect(create).not.toHaveBeenCalled();
  });

  it("moves to another text when this one was taken on the way", async () => {
    vi.spyOn(Math, "random").mockReturnValue(0);
    chain.reservations = [makeReservation({ chosenById: "other", chosenByName: "Rivka" })];
    const create = draws();
    const reader = await mountReader(DRAW);
    expect(create.mock.calls[0][1]).toBe("104");
    expect(path(reader)).toBe("/lire/104?session=ma-chaine&tirage=1");
  });

  it("draws another: the new one first, then the first is given back", async () => {
    const create = draws();
    const reader = await mountReader(DRAW);
    vi.spyOn(Math, "random").mockReturnValue(0);
    await reader.click(reader.buttons("Un autre Téhilim")[0]);
    expect(create).toHaveBeenCalledTimes(2);
    expect(reservationService.deleteReservation).toHaveBeenCalledTimes(1);
    expect(reservationService.deleteReservation).toHaveBeenCalledWith("chain-1", "draw-1");
    expect(path(reader)).toBe(`/lire/${create.mock.calls[1][1]}?session=ma-chaine&tirage=1`);
    expect(events("reservation_cancelled")).toEqual([
      expect.objectContaining({ source: "random_redraw" }),
    ]);
  });

  it("gives back what was not read when one leaves", async () => {
    draws();
    const reader = await mountReader(DRAW);
    await reader.go("/bibliotheque");
    expect(reservationService.deleteReservation).toHaveBeenCalledWith("chain-1", "draw-1");
    expect(events("reservation_cancelled")).toEqual([
      expect.objectContaining({ source: "random_leave" }),
    ]);
  });

  it("keeps what was read", async () => {
    draws();
    const reader = await mountReader(DRAW);
    await reader.click(reader.button("Marquer comme lu"));
    await reader.go("/bibliotheque");
    expect(reservationService.deleteReservation).not.toHaveBeenCalled();
  });

  it("keeps a place chosen by hand", async () => {
    draws();
    chain.reservations = [makeReservation({ chosenById: "david" })];
    const reader = await mountReader(DRAW);
    await reader.go("/bibliotheque");
    expect(reservationService.deleteReservation).not.toHaveBeenCalled();
  });

  it("goes back to the chain when the draw is cancelled", async () => {
    draws();
    const reader = await mountReader(DRAW);
    await reader.click(reader.buttons("Annuler la réservation")[0]);
    useConfirmHost().answer(true);
    await reader.settle();
    expect(path(reader)).toBe("/share-reading/session/ma-chaine");
    expect(reservationService.deleteReservation).toHaveBeenCalledTimes(1);
  });

  it("puts the hour off while one is reading", async () => {
    vi.useFakeTimers({ toFake: ["Date", "setInterval", "clearInterval"] });
    draws();
    const renew = vi
      .spyOn(sessionService, "renewRandomReservation")
      .mockImplementation(async () => new Date(Date.now() + HOUR).toISOString());
    await mountReader(DRAW);
    vi.advanceTimersByTime(25 * 60_000);
    window.dispatchEvent(new Event("pointerdown"));
    vi.advanceTimersByTime(10 * 60_000);
    expect(renew).not.toHaveBeenCalled();
    vi.advanceTimersByTime(10 * 60_000);
    expect(renew).toHaveBeenCalledWith("chain-1", "draw-1");
  });

  it("lets the hour run out on a page left open", async () => {
    vi.useFakeTimers({ toFake: ["Date", "setInterval", "clearInterval"] });
    draws();
    const renew = vi.spyOn(sessionService, "renewRandomReservation");
    await mountReader(DRAW);
    vi.advanceTimersByTime(3 * HOUR);
    expect(renew).not.toHaveBeenCalled();
  });

  it("says that the text went to someone else when it is marked too late", async () => {
    draws();
    vi.mocked(sessionService.markReservationAsCompleted).mockRejectedValue(
      new ReservationGoneError(),
    );
    const reader = await mountReader(DRAW);
    await reader.click(reader.button("Marquer comme lu"));
    expect(messages().join(" ")).toContain("Ce Téhilim a été repris");
    expect(reader.buttons("Réserver ce passage").length).toBeGreaterThan(0);
  });
});
