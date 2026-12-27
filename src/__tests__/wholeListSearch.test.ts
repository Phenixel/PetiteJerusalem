import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { computed, effectScope, nextTick, ref, type EffectScope } from "vue";
import { RETRY_AFTER_MS, useWholeListSearch } from "../composables/useWholeListSearch";

const term = ref("");
const hasMore = ref(true);
/** Whether the network answers. */
let online = true;
const readRest = vi.fn(async () => {
  await new Promise((resolve) => setTimeout(resolve, 50));
  if (online) hasMore.value = false;
  return online;
});
let scope: EffectScope;

async function type(value: string, thenWait: number): Promise<void> {
  term.value = value;
  await nextTick();
  await vi.advanceTimersByTimeAsync(thenWait);
}

beforeEach(() => {
  vi.useFakeTimers();
  term.value = "";
  hasMore.value = true;
  online = true;
  readRest.mockClear();
  scope = effectScope();
  scope.run(() =>
    useWholeListSearch({
      search: [term],
      active: computed(() => term.value !== ""),
      hasMore,
      readRest,
    }),
  );
});
afterEach(() => {
  scope.stop();
  vi.useRealTimers();
});

it("reads the rest of the list once, as soon as a search starts", async () => {
  await type("t", 10);
  expect(readRest).toHaveBeenCalledTimes(1);
  await type("te", 100);
  await type("teh", 1_000);
  expect(readRest).toHaveBeenCalledTimes(1);
});

it("reads it too for a search started before the first page was in", async () => {
  hasMore.value = false;
  await type("t", 100);
  expect(readRest).not.toHaveBeenCalled();
  hasMore.value = true;
  await vi.advanceTimersByTimeAsync(100);
  expect(readRest).toHaveBeenCalledTimes(1);
});

it("tries again a read that failed, at the next pause and not at each key", async () => {
  online = false;
  await type("t", 100);
  for (const word of ["te", "teh", "tehi"]) await type(word, 100);
  expect(readRest).toHaveBeenCalledTimes(1);
  online = true;
  await type("tehil", RETRY_AFTER_MS + 100);
  expect(readRest).toHaveBeenCalledTimes(2);
  expect(hasMore.value).toBe(false);
});

it("tries again for a word finished while the read that failed was under way", async () => {
  online = false;
  await type("t", 10);
  await type("tehilim", 10);
  await vi.advanceTimersByTimeAsync(100);
  online = true;
  await vi.advanceTimersByTimeAsync(RETRY_AFTER_MS);
  expect(readRest).toHaveBeenCalledTimes(2);
});

it("reads at once for a new search, whatever happened to the one before", async () => {
  online = false;
  await type("t", 100);
  await type("", 10);
  await type("m", 10);
  expect(readRest).toHaveBeenCalledTimes(2);
});

it("asks for nothing once the search is cleared, or the page left", async () => {
  online = false;
  await type("t", 100);
  await type("", 1_000);
  expect(readRest).toHaveBeenCalledTimes(1);
  // The page is left while a read is under way, with a word typed meanwhile.
  await type("te", 10);
  await type("teh", 10);
  scope.stop();
  await vi.advanceTimersByTimeAsync(1_000);
  expect(readRest).toHaveBeenCalledTimes(2);
});
