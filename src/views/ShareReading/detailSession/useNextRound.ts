import { onUnmounted, watch, type Ref } from "vue";
import type { Session } from "../../../models/models";
import { waitForNextRound } from "../../../services/perpetualChain";
import { sessionService } from "../../../services/sessionService";

/**
 * Everything is read: the Cloud Function starts the chain again, usually
 * within a second, in a few after a cold start. The page says so, then reads
 * the chain again until it sees the next round, by a few spaced and bounded
 * attempts (waitForNextRound). The wait stops when the page or the chain is
 * left (`stop`), and is ready again for the round after.
 */
export function useNextRound(session: Ref<Session | null>, isRoundDone: Readonly<Ref<boolean>>) {
  let waiting: AbortController | null = null;

  const stop = (): void => {
    waiting?.abort();
    waiting = null;
  };

  watch(isRoundDone, (done) => {
    const current = session.value;
    if (!done || !current || waiting) return;
    const wait = new AbortController();
    waiting = wait;
    void waitForNextRound(current, () => sessionService.getSessionById(current.id), {
      signal: wait.signal,
    }).then((latest) => {
      if (waiting === wait) waiting = null;
      if (!latest || wait.signal.aborted || session.value?.id !== latest.id) return;
      session.value = latest;
    });
  });

  onUnmounted(stop);
  return { stop };
}
