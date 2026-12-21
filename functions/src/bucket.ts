import { getStorage } from "firebase-admin/storage";

// Named on purpose (the same value as the client's and the migration's): the
// "default" bucket firebase-admin resolves can differ (the old .appspot.com
// suffix), under the emulator above all. The staging one comes from
// functions/.env.petite-jerusalem-staging (docs/staging.md).
const STORAGE_BUCKET = process.env.STORAGE_BUCKET || "petite-jerusalem-dev.firebasestorage.app";

export function bucket() {
  return getStorage().bucket(STORAGE_BUCKET);
}
