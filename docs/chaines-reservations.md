# Bookings of a sharing session

How a booking is stored, who can read what, and what is still open. The
perpetual chain has its own page, `docs/chaine-perpetuelle.md`; reports and
hiding, `docs/moderation.md`.

## What a session holds

A session (`sessions/{id}`) is public: anyone reads it, and anyone lists
them. Its bookings are the `reservations` array, one entry per place:

| Field | What it is |
| --- | --- |
| `id` | Random, drawn by the app |
| `textStudyId`, `section` | The text, and the chapter; no `section` means the whole text |
| `chosenByName` | The name shown |
| `chosenById` | The account, when there is one |
| `chosenByGuestId` | The guest, a random identifier (`guest-` and a uuid) |
| `isCompleted` | Read |
| `createdAt`, `expiresAt` | ISO dates; the second for a place held for a while |

Everything in this table is therefore public. An email never goes there.

## A guest's email

A guest who books may leave an email, and a session may require one
(`guestEmailRequired`). It goes to `sessions/{id}/guestContacts/{guestId}`
(`ownerId`, `guestId`, `email`, `createdAt`), written in the same transaction
as the booking (`src/services/guestContactService.ts`). The rules hold it:

- created only with a booking by that guest, in the same commit, so that
  nobody fills a session with contacts; one per guest, never written over,
  not even with the same email: accepting that one and refusing the others
  would confirm a guess. The device remembers where it left an email
  (`pj_guest_left_emails`): a guest who cancelled everything and books again
  books without writing it a second time;
- read and deleted by the owner of the session, named in the contact itself,
  and by the admin, never by anyone else. A session deleted, then created
  again under the same identifier, does not open the contacts of the first;
- read and deleted by an account whose **verified** email is the one it
  carries: that is how an account created later finds its bookings.

When the rules refuse the email for any other reason (rules older than the
app), nothing is booked and the guest is told (`GuestEmailNotKeptError`): the
email is neither lost unseen nor written in the session. The rules therefore
go out before the site and the app that need them.

The management page shows the email under the guest's name, to the owner. It
also drops the contacts whose guest has no booking left. Contacts go when the
session is deleted (`onSessionDeleted`, `functions/src/sessionCleanup.ts`),
and when a round of the perpetual chain ends.

On the device, a guest is recognised by the identifiers it drew: one per
email typed, or one for the device without an email (`guestService`). The
sessions where it booked are remembered too (`pj_guest_sessions`), so signing
in reads those, and not every session, to move the bookings to the account.

### Cleaning what older versions wrote

Until v4.2.0, the email typed was the identifier of the booking. The command
below replaces each by a random identifier, and moves the email to a contact:

```bash
node scripts/admin.mjs session:emails-invites              # counts, writes nothing
node scripts/admin.mjs session:emails-invites --confirmer  # cleans
```

It prints session identifiers and counts, never an email. The rules and the
functions have to be deployed first. Older versions keep writing emails: run
it again until it finds none.

What an older version loses on a cleaned session: it recognised a guest by
the email, so a guest who typed one no longer sees their bookings as theirs
there, can no longer cancel them, and an account created from that version
does not collect them. The bookings themselves stay, with their name, and
the owner of the session can still move or remove them. Updating the app
brings them back to whoever signs in with that email, once verified: Google
and Apple accounts are, an account made with a password is only after its
address has been confirmed. A guest who typed no email loses nothing.

A booking that still carries an email is no longer looked for from another
device: finding it took a read of every session at each sign-in. The command
gives it a contact, and the next sign-in finds it.

## Reading the sessions

- `/share-reading` reads the sessions whose deadline is ahead, the latest
  first, fifty at a time (`firestoreService.getOngoingSessions`,
  `useSessionFeed`). « Afficher plus » ("Show more") reads the next page; a
  search or a type reads them all, so that it never answers "none" for a
  session on the next page.
- A signed-in reader gets all the ongoing sessions, because their bookings
  are inside them and cannot be asked for, and those they created, over or
  not.
- The perpetual chain is asked for by its flag.
- The query needs the index `createdAt`, `dateLimit` of
  `firestore.indexes.json`. While it is being built, the page reads the whole
  collection, as it used to.
- The back office still reads everything.

A document is read field by field (`src/services/sessionDocument.ts`), and
the rules type and bound each field that is written (`validSessionFields`), so
that a document with a wrong field is shown without that field. Held by
`src/__tests__/hostileSessions.test.ts` and `e2e/firebase/rules.spec.ts`.
