import { beforeEach, describe, expect, it, vi } from "vitest";
import { FirebaseError } from "firebase/app";
import { createHash } from "node:crypto";
import type { ReservationRecord } from "../models/models";

/**
 * The document the app writes with each booking (docs/chaines-reservations.md):
 * only for whom this device answers, with the proof the rules ask of a guest,
 * and never in the way of the list, which every screen still reads.
 */

vi.mock("../services/firestoreService");
vi.mock("../services/analyticsService", () => ({ analyticsService: { capture: vi.fn() } }));
vi.mock("../firebase/firestore", () => ({ db: {} }));
const auth = vi.hoisted(() => ({
  currentUser: null as { uid: string } | null,
  onAuthStateChanged: () => () => {},
}));
vi.mock("../firebase/core", () => ({ auth }));

const store = new Map<string, Record<string, unknown>>();
let rulesRefuse: (path: string) => boolean = () => false;

vi.mock("firebase/firestore", () => ({
  serverTimestamp: () => "now",
  collection: (_db: unknown, ...parts: string[]) => ({ path: parts.join("/") }),
  collectionGroup: () => ({}),
  where: () => ({}),
  query: () => ({}),
  getDocs: async () => ({ docs: [] }),
  doc: (parent: { path?: string }, ...parts: string[]) => ({
    path: [parent.path, ...parts].filter(Boolean).join("/"),
  }),
  runTransaction: async (_db: unknown, fn: (t: unknown) => Promise<unknown>) => {
    const writes: [string, Record<string, unknown> | null][] = [];
    const result = await fn({
      get: async ({ path }: { path: string }) => ({
        exists: () => store.has(path),
        data: () => store.get(path),
      }),
      update: ({ path }: { path: string }, data: object) =>
        writes.push([path, { ...store.get(path), ...data }]),
      set: ({ path }: { path: string }, data: Record<string, unknown>) => writes.push([path, data]),
      delete: ({ path }: { path: string }) => writes.push([path, null]),
    });
    if (writes.some(([path]) => rulesRefuse(path))) {
      throw new FirebaseError("permission-denied", "refused");
    }
    for (const [path, data] of writes) {
      if (data) store.set(path, data);
      else store.delete(path);
    }
    return result;
  },
}));

let guestService: (typeof import("../services/guestService"))["guestService"];
let sessionService: (typeof import("../services/sessionService"))["sessionService"];

const listOf = () => store.get("sessions/s")!.reservations as ReservationRecord[];
const documents = () =>
  [...store].filter(([path]) => path.startsWith("sessions/s/reservations/")).map(([, d]) => d);
const proofs = () => [...store].filter(([path]) => path.startsWith("guestProofs/"));
const book = (user: { id: string } | null, form = { name: "Sarah", email: "" }) =>
  sessionService.createReservationForUser("s", "103", 1, user as never, form);
const entry = (over: Partial<ReservationRecord>): ReservationRecord => ({
  id: "theirs",
  textStudyId: "103",
  section: 1,
  isCompleted: false,
  createdAt: "2026-12-01T00:00:00.000Z",
  ...over,
});

beforeEach(async () => {
  store.clear();
  store.set("sessions/s", { personId: "owner", reservations: [] });
  rulesRefuse = () => false;
  auth.currentUser = null;
  localStorage.clear();
  vi.resetModules();
  ({ guestService } = await import("../services/guestService"));
  ({ sessionService } = await import("../services/sessionService"));
});

describe("the document of a booking", () => {
  it("is written with a guest's booking, and the secret of their identifier", async () => {
    await book(null);
    const [booking] = listOf();
    expect(documents()).toEqual([booking]);
    const [[path, proof]] = proofs();
    expect(path).toBe(`guestProofs/${booking.chosenByGuestId}`);
    const hash = createHash("sha256").update(String(proof.secret)).digest("hex");
    expect(booking.chosenByGuestId).toBe(`guest-${hash}`);
    expect(proof.expiresAt).toBe("now");
    // The session everyone reads never carries it.
    expect(JSON.stringify(store.get("sessions/s"))).not.toContain(proof.secret);
  });

  it("proves the guest who leaves an email too", async () => {
    await book(null, { name: "Sarah", email: "sarah@mail.fr" });
    const guestId = listOf()[0].chosenByGuestId!;
    expect(guestId).toBe(guestService.knownGuestIdForEmail("sarah@mail.fr"));
    expect(store.has(`sessions/s/guestContacts/${guestId}`)).toBe(true);
    expect(proofs().map(([path]) => path)).toEqual([`guestProofs/${guestId}`]);
  });

  it("is written for an account, without a proof", async () => {
    auth.currentUser = { uid: "lea" };
    await book({ id: "lea" });
    expect(documents()).toEqual(listOf());
    expect(documents()[0].chosenById).toBe("lea");
    expect(proofs()).toEqual([]);
  });

  it("goes when the booking is cancelled", async () => {
    await book(null);
    await sessionService.deleteReservation("s", listOf()[0].id);
    expect(listOf()).toEqual([]);
    expect(documents()).toEqual([]);
  });

  it("is not written for somebody else's booking, unless this is their chain", async () => {
    const theirs = entry({ chosenByGuestId: "guest-old", chosenByName: "Rivka" });
    store.set("sessions/s", { personId: "owner", reservations: [theirs] });
    await sessionService.deleteReservation("s", "theirs");
    expect(listOf()).toEqual([]);

    store.set("sessions/s", { personId: "owner", reservations: [theirs] });
    store.set("sessions/s/reservations/theirs", { ...theirs });
    await sessionService.deleteReservation("s", "theirs");
    expect(documents()).toHaveLength(1);

    auth.currentUser = { uid: "owner" };
    store.set("sessions/s", { personId: "owner", reservations: [theirs] });
    await sessionService.deleteReservation("s", "theirs");
    expect(documents()).toEqual([]);
  });

  it("never costs a guest their email when it is refused", async () => {
    const sarah = { name: "Sarah", email: "sarah@mail.fr" };
    vi.spyOn(console, "warn").mockImplementation(() => {});
    // Rules that know the contacts, not yet the documents nor the proofs.
    rulesRefuse = (path) => !/^sessions\/[^/]+(\/guestContacts\/[^/]+)?$/.test(path);
    await book(null, sarah);
    const guestId = listOf()[0].chosenByGuestId;
    expect(store.get(`sessions/s/guestContacts/${guestId}`)).toMatchObject({ email: sarah.email });
    expect([...documents(), ...proofs()]).toEqual([]);

    // Rules that know none of them: nothing is booked, and the guest is told.
    store.clear();
    store.set("sessions/s", { personId: "owner", reservations: [] });
    rulesRefuse = (path) => path !== "sessions/s";
    await expect(book(null, { name: "David", email: "david@mail.fr" })).rejects.toMatchObject({
      code: "guestEmailNotKept",
    });
    expect(listOf()).toEqual([]);
  });

  it("never stands in the way: refused, the booking is written without it", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    rulesRefuse = (path) => path.includes("/reservations/");
    await book(null);
    expect(listOf()).toHaveLength(1);
    expect(documents()).toEqual([]);
  });

  it("does not hide a refusal of the list itself", async () => {
    rulesRefuse = (path) => path === "sessions/s";
    await expect(book(null)).rejects.toThrow("refused");
  });
});

describe("an identifier drawn before they had a secret", () => {
  it("is replaced for the next booking, and still recognised", async () => {
    localStorage.setItem("pj_guest_id", "guest-old");
    expect(guestService.getAllGuestIds()).toEqual(["guest-old"]);
    await book(null);
    const guestId = listOf()[0].chosenByGuestId!;
    expect(guestId).not.toBe("guest-old");
    expect(guestService.getAllGuestIds()).toEqual([guestId, "guest-old"]);
    expect(guestService.getOrCreateLocalGuestId()).toBe(guestId);
    expect(guestService.secretOf("guest-old")).toBe(null);
  });
});
