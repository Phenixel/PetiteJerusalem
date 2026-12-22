import { getDocs, type DocumentData, type Query, type QuerySnapshot } from "firebase/firestore";

/**
 * A list as the server has it, or an error.
 *
 * Without a network, `getDocs` does not fail: it answers with the documents
 * this device happens to hold, none or the only one ever opened. Taken for the
 * whole list, that shows "no lesson" in place of "no connection", a catalog of
 * one lesson, or an author without any whom the back office agrees to delete.
 */
export async function serverDocs<T, D extends DocumentData>(
  query: Query<T, D>,
): Promise<QuerySnapshot<T, D>> {
  const snapshot = await getDocs(query);
  if (snapshot.metadata?.fromCache) throw new Error("offline");
  return snapshot;
}
