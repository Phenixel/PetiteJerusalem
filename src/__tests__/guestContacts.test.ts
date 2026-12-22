import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ReservationRecord } from "../models/models";

/**
 * A guest's email never reaches the session, which everyone can read: the
 * booking carries a random identifier, and the email goes to a contact only
 * the chain's owner reads (docs/chaines-reservations.md). Signing in still
 * finds the bookings, without reading every chain.
 */

vi.mock("../services/firestoreService");
vi.mock("../services/analyticsService", () => ({ analyticsService: { capture: vi.fn() } }));
vi.mock("../firebase/firestore", () => ({ db: {} }));

type Contact = { guestId: string; email: string };
/** The documents, by path. */
const store = new Map<string, Record<string, unknown>>();
let contactsReadable = true;
/** Rules older than the app: they know no contact. */
let contactsWritable = true;
let ids = 0;

const pathOf = (parts: unknown[]) => parts.filter((p) => typeof p === "string").join("/");
const refOf = (path: string) => {
  const segments = path.split("/");
  return { path, id: segments.at(-1)!, parent: { parent: { id: segments.at(-3) } } };
};

vi.mock("firebase/firestore", () => ({
  serverTimestamp: () => "now",
  collection: (_db: unknown, ...parts: string[]) => ({ path: pathOf(parts) }),
  collectionGroup: (_db: unknown, id: string) => ({ group: id }),
  where: (_field: string, _op: string, value: string) => value,
  query: (source: object, email: string) => ({ ...source, email }),
  doc: (parent: { path?: string }, ...parts: string[]) =>
    parent.path ? refOf(`${parent.path}/${parts[0] ?? `auto-${++ids}`}`) : refOf(pathOf(parts)),
  getDocs: async (source: { group?: string; path?: string; email?: string }) => {
    if (source.group && !contactsReadable) {
      throw Object.assign(new Error("denied"), { code: "permission-denied" });
    }
    const docs = [...store]
      .filter(([path, data]) =>
        source.group ? data.email === source.email : path.startsWith(`${source.path}/`),
      )
      .map(([path, data]) => ({ id: path.split("/").at(-1), ref: refOf(path), data: () => data }));
    return { docs };
  },
  deleteDoc: async (ref: { path: string }) => void store.delete(ref.path),
  runTransaction: vi.fn(async (_db: unknown, fn: (t: unknown) => Promise<unknown>) => {
    const writes: (() => void)[] = [];
    let contactRefused = false;
    const result = await fn({
      get: async (ref: { path: string }) => ({
        exists: () => store.has(ref.path),
        data: () => store.get(ref.path),
      }),
      delete: (ref: { path: string }) => writes.push(() => store.delete(ref.path)),
      update: (ref: { path: string }, data: object) =>
        writes.push(() => store.set(ref.path, { ...store.get(ref.path), ...data })),
      set: (ref: { path: string }, data: Record<string, unknown>) => {
        // As in firestore.rules: a contact is created, never written over.
        const contact = ref.path.includes("/guestContacts/");
        if (contact && (!contactsWritable || store.has(ref.path))) contactRefused = true;
        writes.push(() => store.set(ref.path, data));
      },
    });
    if (contactRefused) throw Object.assign(new Error("denied"), { code: "permission-denied" });
    writes.forEach((write) => write());
    return result;
  }),
}));

// Loaded afresh by each test: guestService also keeps the identity in memory.
let firestoreService: (typeof import("../services/firestoreService"))["firestoreService"];
let guestContactService: (typeof import("../services/guestContactService"))["guestContactService"];
let guestService: (typeof import("../services/guestService"))["guestService"];
let reservationService: (typeof import("../services/reservationService"))["reservationService"];
let sessionService: (typeof import("../services/sessionService"))["sessionService"];

const bookingsOf = (id: string) => store.get(`sessions/${id}`)!.reservations as ReservationRecord[];
const contactsOf = (id: string) =>
  [...store]
    .filter(([path]) => path.startsWith(`sessions/${id}/guestContacts/`))
    .map(([, data]) => data as unknown as Contact);
const book = (sessionId: string, textId: string, form: { name: string; email: string }) =>
  sessionService.createReservationForUser(sessionId, textId, 1, null, form);

const sarah = { name: "Sarah", email: " Sarah@mail.fr" };

beforeEach(async () => {
  store.clear();
  localStorage.clear();
  vi.resetModules();
  ({ firestoreService } = await import("../services/firestoreService"));
  ({ guestContactService } = await import("../services/guestContactService"));
  ({ guestService } = await import("../services/guestService"));
  ({ reservationService } = await import("../services/reservationService"));
  ({ sessionService } = await import("../services/sessionService"));
  contactsReadable = true;
  contactsWritable = true;
  vi.clearAllMocks();
  vi.mocked(firestoreService.getSessions).mockResolvedValue([]);
  for (const id of ["s1", "s2"])
    store.set(`sessions/${id}`, { personId: "owner", reservations: [] });
});

describe("a guest's booking with an email", () => {
  it("is noted on the device even when its answer is lost", async () => {
    const { runTransaction } = await import("firebase/firestore");
    vi.mocked(runTransaction).mockRejectedValueOnce(new Error("offline"));
    await expect(book("s1", "103", sarah)).rejects.toThrow("offline");
    expect(guestService.getGuestSessionIds()).toEqual(["s1"]);
  });

  it("keeps the email out of the session, in one contact per guest", async () => {
    await book("s1", "103", sarah);
    await book("s1", "104", sarah);
    await sessionService.createBatchReservationsForUser(
      "s1",
      [{ textStudyId: "105", section: 1 }],
      null,
      { name: "David", email: "david@mail.fr" },
    );

    expect(JSON.stringify(store.get("sessions/s1"))).not.toContain("@");
    const [first, second, david] = bookingsOf("s1").map((r) => r.chosenByGuestId);
    expect(first).toBe(second);
    expect(david).not.toBe(first);
    expect(contactsOf("s1")).toEqual([
      { ownerId: "owner", guestId: first, email: "sarah@mail.fr", createdAt: "now" },
      { ownerId: "owner", guestId: david, email: "david@mail.fr", createdAt: "now" },
    ]);
  });

  it("writes no contact without an email", async () => {
    await book("s1", "103", { name: "Sarah", email: " " });
    expect(contactsOf("s1")).toEqual([]);
  });

  it("refuses an address that cannot be one, and says so", async () => {
    await expect(book("s1", "103", { name: "Sarah", email: "sarah" })).rejects.toMatchObject({
      code: "guestEmailInvalid",
    });
    expect(bookingsOf("s1")).toEqual([]);
  });

  it("books again after cancelling everything, the email being there already", async () => {
    await book("s1", "103", sarah);
    await reservationService.deleteReservation("s1", bookingsOf("s1")[0].id);
    await book("s1", "104", sarah);
    expect(bookingsOf("s1")).toHaveLength(1);
    expect(contactsOf("s1")).toHaveLength(1);

    // Deleted since by the owner: the next booking leaves it again.
    await reservationService.deleteReservation("s1", bookingsOf("s1")[0].id);
    for (const path of [...store.keys()]) if (path.includes("guestContacts")) store.delete(path);
    await book("s1", "105", sarah);
    expect(contactsOf("s1")).toHaveLength(1);
  });

  it("books nothing, and says so, when the email is refused", async () => {
    contactsWritable = false;
    for (const attempt of [
      () => book("s1", "103", sarah),
      () =>
        sessionService.createBatchReservationsForUser(
          "s1",
          [{ textStudyId: "105", section: 1 }],
          null,
          sarah,
        ),
    ]) {
      await expect(attempt()).rejects.toMatchObject({ code: "guestEmailNotKept" });
    }
    expect(bookingsOf("s1")).toEqual([]);
    await book("s1", "103", { name: "Sarah", email: "" });
    expect(bookingsOf("s1")).toHaveLength(1);
    expect(JSON.stringify([...store])).not.toContain("sarah@");
  });

  it("lets a draw go through a half-typed address, which is not kept", async () => {
    const drawn = await sessionService.reserveRandomAvailableText(
      { id: "s1", reservations: [] } as never,
      [{ id: "103", totalSections: 1 } as never],
      null,
      { name: "", email: "sar" },
      "Someone",
    );
    expect(drawn?.reservation.chosenByGuestId).toBe(guestService.getLocalGuestId());
    expect(contactsOf("s1")).toEqual([]);
  });
});

describe("signing in after booking as a guest", () => {
  const signIn = (email = "sarah@mail.fr") =>
    reservationService.migrateGuestReservations(
      email,
      "u1",
      "Sarah",
      guestService.getLocalGuestId(),
    );

  it("reads no chain on a device that never booked as a guest", async () => {
    expect(await signIn()).toBe(0);
    expect(firestoreService.getSessions).not.toHaveBeenCalled();
  });

  it("moves this device's bookings from its own list, without reading every chain", async () => {
    contactsReadable = false;
    await book("s1", "103", { name: "Sarah", email: "" });
    await book("s2", "103", sarah);
    await book("s2", "104", { name: "David", email: "david@mail.fr" });

    expect(await signIn()).toBe(2);
    expect(firestoreService.getSessions).not.toHaveBeenCalled();
    expect(bookingsOf("s1")[0]).toMatchObject({ chosenById: "u1" });
    expect(bookingsOf("s2").map((r) => r.chosenById)).toEqual(["u1", undefined]);
    // David's, from the same phone, still wait for David's account.
    expect(guestService.getGuestSessionIds()).toEqual(["s2"]);
  });

  it("finds bookings made on another device, by a verified email, and drops the contact", async () => {
    await book("s1", "103", sarah);
    const guestId = bookingsOf("s1")[0].chosenByGuestId;
    localStorage.clear();
    guestService.setGuestSessionIds([]);

    expect(await signIn("Sarah@Mail.fr")).toBe(1);
    expect(guestId).toBeTruthy();
    expect(bookingsOf("s1")[0]).toMatchObject({ chosenById: "u1" });
    expect(contactsOf("s1")).toEqual([]);
  });

  it("reads every chain once on a device older than the list, then keeps the list", async () => {
    localStorage.setItem("pj_guest_id", "guest-old");
    store.set("sessions/s1", {
      reservations: [
        { id: "a", textStudyId: "103", isCompleted: false, chosenByGuestId: "guest-old" },
        { id: "b", textStudyId: "104", isCompleted: false, chosenByGuestId: "sarah@mail.fr" },
      ],
    });
    vi.mocked(firestoreService.getSessions).mockResolvedValue([
      { id: "s1", ...store.get("sessions/s1") } as never,
      { id: "s2", reservations: [] } as never,
    ]);

    expect(await signIn()).toBe(2);
    expect(await signIn()).toBe(0);
    expect(firestoreService.getSessions).toHaveBeenCalledTimes(1);
  });
});

describe("the contacts as the owner reads them", () => {
  const at = (ms: number) => ({ toDate: () => new Date(ms) });

  it("drops those whose guest holds nothing any more, except the very recent ones", async () => {
    for (const [id, when] of [
      ["here", 1],
      ["gone", 1],
      ["new", Date.now()],
    ] as const) {
      store.set(`sessions/s1/guestContacts/${id}`, {
        ownerId: "owner",
        guestId: id,
        email: `${id}@x.fr`,
        createdAt: at(when),
      });
    }
    await guestContactService.prune(
      "s1",
      await guestContactService.list("s1", "owner"),
      new Set(["here"]),
    );
    expect(contactsOf("s1").map((c) => c.guestId)).toEqual(["here", "new"]);
  });
});
