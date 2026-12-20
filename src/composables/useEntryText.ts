import { ref, shallowRef, watch } from "vue";
import type { TextStudyJsonEntry } from "../models/models";
import { loadText, MissingTextFileError, type TextContent } from "../services/textService";
import { isEntryAvailableOffline } from "../services/offlineLibraryService";
import { ensureManifestLoaded } from "../services/offlineTextStore";
import { useOnline } from "./useOnline";

/**
 * A library text read inside another page (a psalm of the day, a step of an
 * intention page), with the states its reader shows: loading, not on the
 * device, missing, failed.
 *
 * Offline, a text that is not on the device will not come from the network:
 * it says so at once rather than wait for the failure, and loads by itself
 * when the connection comes back, without leaving the page.
 *
 * `load` is the caller's to start (DailyReadingItem waits until its text
 * comes near the screen). `onLoaded` gets each text as it arrives.
 */
export function useEntryText(
  entry: () => TextStudyJsonEntry | null | undefined,
  onLoaded?: (content: TextContent) => void,
) {
  const online = useOnline();
  const loading = ref(true);
  const error = ref(false);
  const missing = ref(false);
  const notDownloaded = ref(false);
  // shallowRef: a whole parsed text, always replaced as a whole (see TextReadingPage).
  const content = shallowRef<TextContent | null>(null);

  async function load() {
    const target = entry();
    loading.value = true;
    error.value = false;
    missing.value = false;
    notDownloaded.value = false;
    content.value = null;
    try {
      if (!target) throw new MissingTextFileError();
      await ensureManifestLoaded();
      if (!online.value && !isEntryAvailableOffline(target)) {
        notDownloaded.value = true;
        return;
      }
      content.value = await loadText(target);
      onLoaded?.(content.value);
    } catch (e) {
      if (!online.value) notDownloaded.value = true;
      else if (e instanceof MissingTextFileError) missing.value = true;
      else error.value = true;
    } finally {
      loading.value = false;
    }
  }

  watch(online, (isOnline) => {
    if (isOnline && (notDownloaded.value || error.value)) void load();
  });

  return { loading, error, missing, notDownloaded, content, load };
}
