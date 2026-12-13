import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createApp, defineComponent, h } from "vue";
import { createI18n } from "vue-i18n";
import fr from "../locales/fr";
import {
  cycleEntries,
  dailySections,
  markPsalm,
  psalmsRead,
  type DailySection,
} from "../services/parcours/dailyBook";

/**
 * The daily book (services/parcours/dailyBook.ts, useDailyBook): the daily
 * texts and the Tehilim of the day in one book, one's texts first, each cycle
 * in its section, each psalm marked on its own, a psalm given twice read in
 * both sections, each with its mark, the last psalm of a cycle marking its task,
 * and the cycle's card opening the daily book.
 */

vi.mock("../services/authService", () => ({
  authService: { onAuthChanged: () => () => {} },
}));

// Wednesday 14 October 2026 (3 Heshvan 5787), 9 a.m. in Paris: the week's
// psalms are 73 to 89, the month's 18 to 22.
const NOW = new Date("2026-10-14T07:00:00Z");
const TODAY = "2026-10-14";

type Book = ReturnType<typeof import("../composables/useDailyBook").useDailyBook>;
type Views = ReturnType<typeof import("../composables/useParcoursViews").useParcoursViews>;
type Store = ReturnType<typeof import("../composables/useParcours").useParcours>;

const idsOf = (cycle: "tehilim-month" | "tehilim-week"): number[] =>
  cycleEntries(cycle, TODAY).map((entry) => Number(entry.id));

/** The catalog ids a section shows, from top to bottom. */
const listedIn = (section: DailySection): number[] =>
  section.readings.map((reading) => Number(reading.entry.id));

/** Mounts the book with the week's cycle (unless told otherwise), and the texts given (catalog ids). */
async function mountBook(
  options: { week?: boolean; month?: boolean; texts?: number[] } = {},
): Promise<{ book: Book; views: Views; store: Store }> {
  const { writeDeviceState } = await import("../services/parcours/deviceStore");
  const { emptyParcours } = await import("../services/parcours/model");
  const { createCycle, createText } = await import("../services/parcours/create");
  const data = emptyParcours();
  if (options.week !== false) {
    const week = createCycle("tehilim-week", TODAY, 10);
    data.objectives[week.id] = week;
  }
  if (options.month) {
    const month = createCycle("tehilim-month", TODAY, 11);
    data.objectives[month.id] = month;
  }
  (options.texts ?? []).forEach((textId, i) => {
    const text = createText(textId, TODAY, 20 + i);
    data.objectives[text.id] = text;
  });
  writeDeviceState({ data, owner: null, dirty: { objectives: [], days: [] } });

  const { useDailyBook } = await import("../composables/useDailyBook");
  const { useParcoursViews } = await import("../composables/useParcoursViews");
  const { useParcours } = await import("../composables/useParcours");
  let book: Book | null = null;
  let views: Views | null = null;
  let store: Store | null = null;
  const i18n = createI18n({ legacy: false, locale: "fr", messages: { fr } });
  createApp(
    defineComponent({
      setup() {
        book = useDailyBook();
        views = useParcoursViews();
        store = useParcours();
        return () => h("div");
      },
    }),
  )
    .use(i18n)
    .mount(document.createElement("div"));
  return { book: book!, views: views!, store: store! };
}

beforeEach(() => {
  vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
  vi.resetModules();
  localStorage.clear();
});
afterEach(() => vi.useRealTimers());

describe("the psalms of a cycle marked one by one", () => {
  it("marks a psalm, and the last one marks the task", () => {
    expect(markPsalm([], 1, [1, 2], false, true)).toEqual({ read: [1], taskDone: false });
    expect(markPsalm([1], 2, [1, 2], false, true)).toEqual({ read: [1, 2], taskDone: true });
  });

  it("unmarks one psalm of a task done elsewhere, and keeps the others read", () => {
    expect(markPsalm([], 2, [1, 2, 3], true, false)).toEqual({ read: [1, 3], taskDone: false });
  });

  it("forgets psalms that are not the day's", () => {
    expect(markPsalm([40, 1], 2, [1, 2], false, true)).toEqual({ read: [1, 2], taskDone: true });
  });

  it("counts none read when every psalm was ticked but the task unmarked elsewhere", () => {
    expect(psalmsRead([1, 2], [1, 2], false)).toEqual([]);
    expect(psalmsRead([1], [1, 2], false)).toEqual([1]);
    expect(psalmsRead([], [1, 2], true)).toEqual([1, 2]);
  });
});

describe("the daily book", () => {
  it("lists the texts one chose first, then each cycle's psalms apart", async () => {
    const week = idsOf("tehilim-week");
    const month = idsOf("tehilim-month");
    // Psalm 23 taken as a text comes before the month's 18 to 22 and the
    // week's 73 to 89, in its own section: the page says which psalms the
    // day gave and which one chose.
    const psalm23 = 125;
    const { book } = await mountBook({ month: true, texts: [psalm23] });
    const sections = dailySections(book.readings.value);
    expect(sections.map((section) => section.id)).toEqual([
      "texts",
      "tehilim-month",
      "tehilim-week",
    ]);
    expect(sections.map(listedIn)).toEqual([[psalm23], month, week]);
    expect(book.objectives.value.map((objective) => objective.kind)).toEqual([
      "text",
      "cycle",
      "cycle",
    ]);
  });

  it("closes one's texts with one's psalms, next to the cycles' psalms", async () => {
    // Psalm 23 (125) comes last among one's texts, after Avot (78), right
    // before the cycle's psalms: the Yehi ratson is said once before every
    // psalm and once after.
    const avot = 78;
    const psalm23 = 125;
    const { book } = await mountBook({ texts: [avot, psalm23] });
    const sections = dailySections(book.readings.value);
    expect(listedIn(sections[0])).toEqual([avot, psalm23]);
    const { encadrementBounds } = await import("../services/encadrementService");
    const bounds = encadrementBounds(
      sections.flatMap((section) => section.readings.map((reading) => reading.entry)),
    );
    const placed = [...bounds.values()];
    expect(placed.filter((place) => place.before)).toHaveLength(1);
    expect(placed.filter((place) => place.after)).toHaveLength(1);
  });

  it("opens one's texts with one's psalms when no cycle follows", async () => {
    const avot = 78;
    const psalm23 = 125;
    const { book } = await mountBook({ week: false, texts: [avot, psalm23] });
    expect(dailySections(book.readings.value).map(listedIn)).toEqual([[psalm23, avot]]);
  });

  it("marks each psalm on its own, the last one marking the cycle's task", async () => {
    const { book } = await mountBook();
    const readings = book.readings.value;
    expect(readings).toHaveLength(17);
    for (const reading of readings.slice(0, -1)) book.setRead(reading, true, "test");
    expect(book.doneCount.value).toBe(16);
    expect(book.taskDone(book.tasks.value[0])).toBe(false);

    book.setRead(readings[readings.length - 1], true, "test");
    expect(book.taskDone(book.tasks.value[0])).toBe(true);
    expect(book.doneCount.value).toBe(17);

    // Unmarking one psalm unmarks the day; the others stay read.
    book.setRead(readings[3], false, "test");
    expect(book.taskDone(book.tasks.value[0])).toBe(false);
    expect(book.doneCount.value).toBe(16);
    expect(book.readings.value[3].done).toBe(false);
  });

  it("reads a psalm given twice in both sections, each marked on its own", async () => {
    const week = idsOf("tehilim-week");
    const { book } = await mountBook({ texts: [week[2]] });
    const copies = () => {
      const held = book.readings.value.filter((one) => Number(one.entry.id) === week[2]);
      return {
        chosen: held.find((one) => one.section === "texts")!,
        given: held.find((one) => one.section === "tehilim-week")!,
      };
    };
    expect(book.readings.value).toHaveLength(18);
    expect(dailySections(book.readings.value).map(listedIn)).toEqual([[week[2]], week]);
    expect(copies().chosen.twin).toBe("tehilim-week");
    expect(copies().given.twin).toBe("texts");
    expect(new Set(book.readings.value.map((one) => one.key)).size).toBe(18);

    // Read among one's texts: the day's says so, and stays to be marked.
    book.setRead(copies().chosen, true, "test");
    expect(copies().chosen).toMatchObject({ done: true, doneElsewhere: false });
    expect(copies().given).toMatchObject({ done: false, doneElsewhere: true });
    expect(book.doneCount.value).toBe(1);

    // The other way round.
    book.setRead(copies().given, true, "test");
    expect(book.doneCount.value).toBe(2);
    book.setRead(copies().chosen, false, "test");
    expect(copies().chosen).toMatchObject({ done: false, doneElsewhere: true });
    expect(copies().given.done).toBe(true);
  });

  it("finishes the day's Tehilim without marking the psalm one chose", async () => {
    const week = idsOf("tehilim-week");
    const { book } = await mountBook({ texts: [week[2]] });
    const given = book.readings.value.filter((one) => one.section === "tehilim-week");
    for (const reading of given) book.setRead(reading, true, "test");
    expect(book.doneCount.value).toBe(17);
    const chosen = book.readings.value.find((one) => one.section === "texts")!;
    expect(book.taskDone(given[0].cycleTasks[0])).toBe(true);
    expect(chosen).toMatchObject({ done: false, doneElsewhere: true });
  });

  it("reads once a psalm the month and the week both give", async () => {
    // Sunday 13 December 2026 (3 Tevet): 18 to 22 for the month, 1 to 29 for the week.
    vi.setSystemTime(new Date("2026-12-13T08:00:00Z"));
    const { book } = await mountBook({ month: true });
    const psalm20 = 122;
    const held = book.readings.value.filter((one) => Number(one.entry.id) === psalm20);
    expect(held).toHaveLength(1);
    expect(held[0]).toMatchObject({ section: "tehilim-month", twin: null });
    expect(held[0].cycleTasks).toHaveLength(2);
  });

  it("shows every psalm read once the cycle is marked from the home stack, and none once unmarked", async () => {
    const { book, store } = await mountBook();
    const task = book.tasks.value[0];
    book.setRead(book.readings.value[0], true, "test");
    store.setDone(task, TODAY, true, "test");
    expect(book.doneCount.value).toBe(17);
    store.setDone(task, TODAY, false, "test");
    expect(book.doneCount.value).toBe(1);
  });

  it("opens the daily book from the card of a Tehilim cycle", async () => {
    const { views, store } = await mountBook();
    const task = store.todayTasks.value[0];
    expect(views.taskView(task, TODAY).route).toBe("/bibliotheque/lecture-du-jour");
  });

  it("is named after what it holds", async () => {
    const { views, book } = await mountBook({ texts: [125] });
    expect(views.dailyName(book.objectives.value).title).toBe("Mes Tehilim journaliers");
    expect(views.dailyName(book.objectives.value.slice(1)).title).toBe("Tehilim de la semaine");
  });
});

describe("the mark at the bottom of the library's Tehilim of the day page", () => {
  async function mountMark(psalms: number[]): Promise<HTMLElement> {
    const { writeDeviceState } = await import("../services/parcours/deviceStore");
    const { emptyParcours } = await import("../services/parcours/model");
    const { createCycle } = await import("../services/parcours/create");
    const data = emptyParcours();
    const month = createCycle("tehilim-month", TODAY, 10);
    data.objectives[month.id] = month;
    writeDeviceState({ data, owner: null, dirty: { objectives: [], days: [] } });
    const { default: TehilimDayMark } = await import("../components/parcours/TehilimDayMark.vue");
    const host = document.createElement("div");
    document.body.appendChild(host);
    const i18n = createI18n({ legacy: false, locale: "fr", messages: { fr } });
    const { createRouter, createMemoryHistory } = await import("vue-router");
    const router = createRouter({
      history: createMemoryHistory(),
      routes: [{ path: "/:any(.*)", component: { render: () => null } }],
    });
    createApp(TehilimDayMark, { psalms }).use(i18n).use(router).mount(host);
    return host;
  }

  it("marks the day's psalms read, and the Tehilim of the day with them", async () => {
    const host = await mountMark(idsOf("tehilim-month"));
    const button = host.querySelector("button")!;
    expect(button.textContent).toContain(fr.parcours.daily.markRead);
    // The clock is frozen, and Vue drops an event that reaches a second
    // listener at the very instant it was attached: the cursor has two (the
    // swipe's, then its own). Time moves on first.
    vi.advanceTimersByTime(1);
    button.click();
    await Promise.resolve();
    const { useParcours } = await import("../composables/useParcours");
    const store = useParcours();
    expect(store.data.value.days[TODAY]?.done).toContain("daily-tehilim");
    expect(host.querySelector("button")!.textContent).toContain(fr.parcours.daily.readToday);
  });

  it("leads to the daily book when the page shows other psalms than Mon parcours (after sunset)", async () => {
    const host = await mountMark([1, 2, 3]);
    expect(host.querySelector("button")).toBeNull();
    expect(host.textContent).toContain("Tehilim 18 à 22");
    expect(host.textContent).toContain(fr.tehilimDay.markInBook);
  });
});
