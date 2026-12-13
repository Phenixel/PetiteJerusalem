// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { i18n } from "../i18n";
import { UNDO_DURATION, runToastAction, useToast } from "../composables/useToast";
import {
  placeOnTable,
  removeFromTable,
  resetReadingTableForTests,
  restoreOnTable,
  useReadingTable,
  type TableText,
} from "../composables/useReadingTable";

/**
 * What is removed without a confirmation can be taken back (docs/design.md):
 * the message that says so carries « Annuler » for eight seconds.
 */
describe("the message that carries « Annuler »", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    useToast().toasts.value.splice(0);
  });
  afterEach(() => vi.useRealTimers());

  it("stays eight seconds, then leaves without running anything", () => {
    const toast = useToast();
    const undo = vi.fn();
    toast.undoable("Retiré : Tehilim 23.", undo);
    expect(toast.toasts.value).toHaveLength(1);
    expect(toast.toasts.value[0].action?.label).toBe(i18n.global.t("common.undo"));
    vi.advanceTimersByTime(UNDO_DURATION - 1);
    expect(toast.toasts.value).toHaveLength(1);
    vi.advanceTimersByTime(1);
    expect(toast.toasts.value).toHaveLength(0);
    expect(undo).not.toHaveBeenCalled();
  });

  it("runs its action once, and leaves at once", () => {
    const toast = useToast();
    const undo = vi.fn();
    const id = toast.undoable("Retiré : Tehilim 23.", undo);
    runToastAction(id);
    runToastAction(id);
    expect(undo).toHaveBeenCalledTimes(1);
    expect(toast.toasts.value).toHaveLength(0);
  });

  it("does nothing for a message that has no action", () => {
    const toast = useToast();
    const id = toast.success("Enregistré.");
    runToastAction(id);
    expect(toast.toasts.value).toHaveLength(1);
  });
});

describe("a text taken off the reading table", () => {
  const text = (key: string): TableText => ({ key, title: key }) as TableText;

  beforeEach(() => resetReadingTableForTests());

  it("comes back at the place it had", () => {
    const { texts } = useReadingTable();
    for (const key of ["a", "b", "c"]) placeOnTable(text(key));
    removeFromTable("b");
    expect(texts.value.map((one) => one.key)).toEqual(["a", "c"]);
    restoreOnTable(text("b"), 1);
    expect(texts.value.map((one) => one.key)).toEqual(["a", "b", "c"]);
  });

  it("is not doubled when it has come back since", () => {
    const { texts } = useReadingTable();
    for (const key of ["a", "b"]) placeOnTable(text(key));
    restoreOnTable(text("a"), 0);
    expect(texts.value.map((one) => one.key)).toEqual(["a", "b"]);
  });
});
