/**
 * What a deleted session leaves behind: Firestore keeps the subcollections of
 * a deleted document, and `guestContacts` holds the emails its guests left
 * (docs/chaines-reservations.md). Whoever deletes the session, the back office
 * or its owner, they go with it.
 */
import { onDocumentDeleted } from "firebase-functions/v2/firestore";
import { getFirestore } from "firebase-admin/firestore";

export const onSessionDeleted = onDocumentDeleted("sessions/{sessionId}", async (event) => {
  const db = getFirestore();
  await db.recursiveDelete(db.collection("sessions").doc(event.params.sessionId));
});
