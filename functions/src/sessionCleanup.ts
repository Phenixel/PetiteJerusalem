/**
 * What a deleted session leaves behind: Firestore keeps the subcollections of
 * a deleted document, and `guestContacts` holds the emails its guests left
 * (docs/chaines-reservations.md). The app removes them itself when it deletes
 * a chain; this trigger covers the back office, older versions of the app,
 * and an app closed halfway.
 */
import { onDocumentDeleted } from "firebase-functions/v2/firestore";
import { getFirestore } from "firebase-admin/firestore";

export const onSessionDeleted = onDocumentDeleted("sessions/{sessionId}", async (event) => {
  const db = getFirestore();
  await db.recursiveDelete(db.collection("sessions").doc(event.params.sessionId));
});
