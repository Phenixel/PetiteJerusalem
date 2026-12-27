import { createHash } from "node:crypto";
import {
  test,
  expect,
  account,
  admin,
  change,
  creation,
  deletion,
  get,
  readDoc,
  seedDoc,
  together,
  uniqueId,
  ALLOWED,
  DENIED,
  GUEST,
  type Caller,
  type Fields,
} from "../support/rules";

/**
 * One document per booking (docs/chaines-reservations.md): the rules see who
 * holds it. Asked of the emulator over REST, as rules.spec.ts does.
 */

const DAY = 86_400_000;

/** A guest of the app: a secret kept on the device, its hash for all to see. */
function guest() {
  const secret = uniqueId().repeat(8).slice(0, 72).padEnd(72, "x");
  return { secret, id: `guest-${createHash("sha256").update(secret).digest("hex")}` };
}
type Guest = ReturnType<typeof guest>;

const proof = ({ id, secret }: Guest, over: Fields = {}, stamped = true): object => {
  const write = creation(
    `guestProofs/${id}`,
    { secret, ...over },
    stamped ? { serverTime: ["expiresAt"] } : {},
  ) as { currentDocument?: unknown };
  // As the app writes it: made or replaced, whether an earlier one is left.
  delete write.currentDocument;
  return write;
};

const booking = (over: Fields = {}): Fields => ({
  textStudyId: "103",
  section: 1,
  chosenByName: "Rivka",
  isCompleted: false,
  createdAt: "2026-12-22T10:00:00.000Z",
  ...over,
});
const byGuest = (who: Guest, over: Fields = {}) => booking({ chosenByGuestId: who.id, ...over });
const byAccount = (uid: string, over: Fields = {}) => booking({ chosenById: uid, ...over });

async function seedSession(over: Fields = {}) {
  const id = uniqueId();
  const owner = account("owner");
  await seedDoc("sessions", id, {
    name: "Chain",
    description: "",
    type: "Tehilim",
    dateLimit: new Date(Date.now() + 7 * DAY),
    createdAt: new Date(),
    personId: owner,
    reservations: [{ id: "first", ...booking({ chosenByGuestId: "guest-first" }) }],
    ...over,
  });
  return { id, owner, path: `sessions/${id}` };
}

/** The list with these entries, always changed: `n` tells one write from the next. */
let n = 0;
const list = (path: string, ...entries: Fields[]): object =>
  change(path, { reservations: [...entries, { id: `other-${++n}`, ...booking() }] }, [
    "reservations",
  ]);
const upsert = (path: string, fields: Fields): object => {
  const write = creation(path, fields) as { currentDocument?: unknown };
  delete write.currentDocument;
  return write;
};

const idOf = (doc: string) => doc.split("/").at(-1)!;

async function expectAll(expected: number, cases: Record<string, () => Promise<number>>) {
  for (const [what, attempt] of Object.entries(cases)) {
    expect(await attempt(), what).toBe(expected);
  }
}

test.describe("rules: one document per booking", () => {
  test("an account books for itself, a guest with the proof of their identifier", async () => {
    const { path } = await seedSession();
    const uid = account();
    const sarah = guest();
    const write = (caller: Caller, fields: Fields, ...others: object[]) => {
      const entry = { id: uniqueId(), ...fields };
      return together(caller, [
        list(path, entry),
        creation(`${path}/reservations/${entry.id}`, entry),
        ...others,
      ]);
    };

    await expectAll(ALLOWED, {
      "an account": () => write(uid, byAccount(uid)),
      "a guest": () => write(GUEST, byGuest(sarah), proof(sarah)),
      "the same guest again, over the earlier proof": () =>
        write(GUEST, byGuest(sarah), proof(sarah)),
      "a guest's draw": () => write(GUEST, byGuest(sarah, { expiresAt: "x" }), proof(sarah)),
      "a signed-in reader finishing as a guest": () => write(uid, byGuest(sarah), proof(sarah)),
    });
    const other = guest();
    await expectAll(DENIED, {
      "for another account": () => write(uid, byAccount(account("other"))),
      "for an account, signed out": () => write(GUEST, byAccount(uid)),
      "as a guest, on a proof given earlier": () => write(GUEST, byGuest(sarah)),
      "as a guest, on somebody else's proof": () => write(GUEST, byGuest(sarah), proof(other)),
      "under an identifier nothing proves": () =>
        write(GUEST, booking({ chosenByGuestId: `guest-${uniqueId()}` })),
      "for nobody": () => write(uid, booking()),
      "for an account and a guest": () =>
        write(uid, byAccount(uid, { chosenByGuestId: sarah.id }), proof(sarah)),
      "with a field of its own": () => write(uid, byAccount(uid, { note: "x" })),
      "with a name that is a list": () => write(uid, byAccount(uid, { chosenByName: ["x"] })),
      "with an endless name": () => write(uid, byAccount(uid, { chosenByName: "x".repeat(300) })),
      "without the list": () => {
        const entry = { id: uniqueId(), ...byAccount(uid) };
        return together(uid, [creation(`${path}/reservations/${entry.id}`, entry)]);
      },
      "over a booking the list gives to somebody else": () => {
        const entry = { id: "first", ...byAccount(uid) };
        const theirs = { id: "first", ...booking({ chosenByGuestId: "guest-first" }) };
        return together(uid, [list(path, theirs), creation(`${path}/reservations/first`, entry)]);
      },
      "under the identifier of another booking": () => {
        const entry = { id: uniqueId(), ...byAccount(uid) };
        return together(uid, [list(path, entry), creation(`${path}/reservations/first`, entry)]);
      },
    });
  });

  test("only its holder, the owner of the chain and the admin touch a booking", async () => {
    const { path, owner } = await seedSession();
    const uid = account();
    const sarah = guest();
    const seed = async (fields: Fields) => {
      const id = uniqueId();
      await seedDoc(`${path}/reservations`, id, { id, ...fields });
      return `${path}/reservations/${id}`;
    };
    const ofAccount = await seed(byAccount(uid));
    const ofGuest = await seed(byGuest(sarah));
    const read = (caller: Caller, doc: string, fields: Fields, ...others: object[]) => {
      const entry = { id: idOf(doc), ...fields, isCompleted: true };
      return together(caller, [list(path, entry), upsert(doc, entry), ...others]);
    };
    const cancel = (caller: Caller, doc: string, ...others: object[]) =>
      together(caller, [list(path), deletion(doc), ...others]);

    const stranger = account("stranger");
    const other = guest();
    await expectAll(DENIED, {
      "an account's, by a guest": () => read(GUEST, ofAccount, byAccount(uid)),
      "an account's, by another": () => read(stranger, ofAccount, byAccount(uid)),
      "an account's, taken by another": () => read(stranger, ofAccount, byAccount(stranger)),
      "a guest's, without the proof": () => read(GUEST, ofGuest, byGuest(sarah)),
      "a guest's, taken by another guest": () => read(GUEST, ofGuest, byGuest(other), proof(other)),
      "a guest's, taken by an account": () => read(stranger, ofGuest, byAccount(stranger)),
      "cancelling an account's": () => cancel(GUEST, ofAccount),
      "cancelling a guest's": () => cancel(stranger, ofGuest),
    });
    await expectAll(ALLOWED, {
      "anyone reads them": () => get(GUEST, ofGuest),
      "the account": () => read(uid, ofAccount, byAccount(uid)),
      "the guest": () => read(GUEST, ofGuest, byGuest(sarah), proof(sarah)),
      "the owner renames a guest": () =>
        read(owner, ofGuest, byGuest(sarah, { chosenByName: "Sarah" })),
      "the admin": () => read(admin(), ofGuest, byGuest(sarah)),
      "the guest signs in, and their booking follows": () =>
        read(uid, ofGuest, byAccount(uid), proof(sarah)),
      "the account cancels": () => cancel(uid, ofGuest),
      "the owner cancels": () => cancel(owner, ofAccount),
      "cancelling a booking that has no document": () =>
        cancel(GUEST, `${path}/reservations/${uniqueId()}`),
    });
  });

  test("a verified email takes over what a guest booked with it elsewhere", async () => {
    const { path, owner } = await seedSession();
    const sarah = guest();
    const email = `sarah-${uniqueId()}@example.com`;
    const doc = `${path}/reservations/${uniqueId()}`;
    await seedDoc(`${path}/reservations`, idOf(doc), { id: idOf(doc), ...byGuest(sarah) });
    await seedDoc(`${path}/guestContacts`, sarah.id, {
      ownerId: owner,
      guestId: sarah.id,
      email,
      createdAt: new Date(),
    });
    const claim = (as: string, emailVerified: boolean) => {
      const uid = account();
      const entry = { id: idOf(doc), ...byAccount(uid) };
      return together({ uid, email: as, emailVerified }, [list(path, entry), upsert(doc, entry)]);
    };
    expect(await claim(email, false), "not verified").toBe(DENIED);
    expect(await claim("david@example.com", true), "another email").toBe(DENIED);
    expect(await claim(email.toUpperCase(), true)).toBe(ALLOWED);
  });

  test("a contact is left by the guest it names, or by the owner of the chain", async () => {
    const { path, owner } = await seedSession();
    const contact = (who: string) =>
      creation(
        `${path}/guestContacts/${who}`,
        { ownerId: owner, guestId: who, email: `x-${uniqueId()}@example.com` },
        { serverTime: ["createdAt"] },
      );
    const booked = (who: string) =>
      change(path, { reservations: [{ id: uniqueId(), ...booking({ chosenByGuestId: who }) }] }, [
        "reservations",
      ]);
    const [sarah, rivka] = [guest(), guest()];
    const drawnByOwner = `guest-${crypto.randomUUID()}`;
    await expectAll(DENIED, {
      "for somebody else": () => together(account(), [booked(sarah.id), contact(sarah.id)]),
      "with a proof of one's own": () =>
        together(GUEST, [booked(sarah.id), contact(sarah.id), proof(rivka)]),
    });
    await expectAll(ALLOWED, {
      "by the guest": () => together(GUEST, [booked(sarah.id), contact(sarah.id), proof(sarah)]),
      "by the owner": () => together(owner, [booked(drawnByOwner), contact(drawnByOwner)]),
    });
  });

  test("a full batch goes through, and a hidden session takes nothing", async () => {
    const sarah = guest();
    const uid = account();
    const batch = (path: string, fields: Fields, ...others: object[]) => {
      const entries = Array.from({ length: 99 }, () => ({ id: uniqueId(), ...fields }));
      return [
        list(path, ...entries),
        ...entries.map((entry) => creation(`${path}/reservations/${entry.id}`, entry)),
        ...others,
      ];
    };
    const open = await seedSession();
    expect(await together(uid, batch(open.path, byAccount(uid))), "an account").toBe(ALLOWED);
    const second = await seedSession();
    expect(await together(GUEST, batch(second.path, byGuest(sarah), proof(sarah))), "a guest").toBe(
      ALLOWED,
    );
    // The largest write there is: the email the guest leaves comes on top. The
    // rule on contacts reads the end of the list.
    const third = await seedSession();
    const contact = creation(
      `${third.path}/guestContacts/${sarah.id}`,
      { ownerId: third.owner, guestId: sarah.id, email: "rivka@example.org" },
      { serverTime: ["createdAt"] },
    );
    const entries = Array.from({ length: 99 }, () => ({ id: uniqueId(), ...byGuest(sarah) }));
    const withEmail = [
      change(third.path, { reservations: entries }, ["reservations"]),
      ...entries.map((entry) => creation(`${third.path}/reservations/${entry.id}`, entry)),
      proof(sarah),
      contact,
    ];
    expect(await together(GUEST, withEmail), "a guest who leaves an email").toBe(ALLOWED);
    const hidden = await seedSession({ hidden: true });
    expect(await together(uid, batch(hidden.path, byAccount(uid))), "hidden").toBe(DENIED);
  });

  test("a proof is the secret of its identifier, dated by the server, and read by nobody", async () => {
    const sarah = guest();
    await expectAll(DENIED, {
      "another secret": () => together(GUEST, [proof(sarah, { secret: "y".repeat(72) })]),
      "a field of its own": () => together(GUEST, [proof(sarah, { note: "x" })]),
      "a date of its own": () =>
        together(GUEST, [proof(sarah, { expiresAt: new Date(Date.now() + DAY) }, false)]),
    });
    expect(await together(GUEST, [proof(sarah)])).toBe(ALLOWED);
    expect((await readDoc("guestProofs", sarah.id))?.secret).toBe(sarah.secret);
    await expectAll(DENIED, {
      "reading it as a guest": () => get(GUEST, `guestProofs/${sarah.id}`),
      "reading it as an account": () => get(account(), `guestProofs/${sarah.id}`),
      "deleting it": () => together(GUEST, [deletion(`guestProofs/${sarah.id}`)]),
    });
  });
});
