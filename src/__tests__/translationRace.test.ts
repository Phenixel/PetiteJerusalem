import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createApp, h, nextTick, ref, type App, type Ref } from "vue";
import { createI18n } from "vue-i18n";
import { createMemoryHistory, createRouter } from "vue-router";
import type * as TextService from "../services/textService";

/**
 * A translation takes time to come, and the reader does not wait for it to
 * change their mind. What was asked before the last choice must not land on
 * it: neither its text, under the name of another language, nor its failure.
 */

vi.mock("../services/analyticsService", () => ({ analyticsService: { capture: vi.fn() } }));
vi.mock("../config/platform", () => ({ isNativeApp: false, appPlatform: "web" }));

interface Asked {
  id: string;
  lang: string;
  answer: () => Promise<void>;
  fail: () => Promise<void>;
}
const asked: Asked[] = [];
const settle = async () => {
  for (let i = 0; i < 10; i++) await nextTick();
};

vi.mock("../services/textService", async (original) => ({
  ...(await original<typeof TextService>()),
  loadText: async () => ({
    type: "Mishna",
    sections: [{ index: 1, he: ["אחת"] }],
  }),
  translationLangs: async () => ["en", "fr"],
  loadTranslation: (entry: { id: number | string }, lang: string) =>
    new Promise((resolve, reject) => {
      asked.push({
        id: String(entry.id),
        lang,
        answer: async () => {
          resolve({ lang, sources: [], sections: new Map([[1, [`${entry.id} in ${lang}`]]]) });
          await settle();
        },
        fail: async () => {
          reject(new TypeError("Failed to fetch"));
          await settle();
        },
      });
    }),
}));

import fr from "../locales/fr";
import StudyBeside from "../components/studyDesk/StudyBeside.vue";
import { catalogEntry } from "../services/catalog";
import { useTextTranslation } from "../views/TextReading/useTextTranslation";
import type { OpenText } from "../views/TextReading/openText";
import { setTranslationLang, setTranslationShown } from "../composables/useTranslation";

let app: App | null = null;
beforeEach(() => {
  asked.length = 0;
  setTranslationShown(true);
  setTranslationLang("en");
});
afterEach(() => {
  app?.unmount();
  app = null;
  document.body.innerHTML = "";
});

/** What was asked last in this language. */
const last = (lang: string) => asked.filter((one) => one.lang === lang).at(-1)!;

function mount(setup: () => () => unknown): HTMLElement {
  const host = document.createElement("div");
  document.body.appendChild(host);
  app = createApp({ setup });
  app.use(createI18n({ legacy: false, locale: "fr", messages: { fr } }));
  app.use(
    createRouter({
      history: createMemoryHistory(),
      routes: [{ path: "/:path(.*)*", component: { render: () => null } }],
    }),
  );
  app.mount(host);
  return host;
}

describe("the translation of the reader", () => {
  let reader: ReturnType<typeof useTextTranslation>;
  let textId: Ref<string>;

  beforeEach(async () => {
    textId = ref("a");
    const entry = ref({ id: "a" });
    const text = {
      textId,
      entry: {
        get value() {
          return { ...entry.value, id: textId.value };
        },
      },
      section: ref({ index: 1, he: ["אחת"] }),
      isLiturgy: ref(false),
    } as unknown as OpenText;
    mount(() => {
      reader = useTextTranslation(text, ref(false));
      return () => null;
    });
    await settle();
  });

  const choose = async (lang: string) => {
    setTranslationLang(lang);
    await settle();
  };
  const show = async (value: boolean) => {
    setTranslationShown(value);
    await settle();
  };

  it("keeps English, picked again before French has come", async () => {
    await last("en").answer();
    await choose("fr");
    await choose("en");
    await last("fr").answer();
    expect(reader.translationLang.value).toBe("en");
    expect(reader.trLines.value).toEqual(["a in en"]);
  });

  it("says nothing of a French that fails once English is picked again", async () => {
    await last("en").answer();
    await choose("fr");
    await choose("en");
    await last("fr").fail();
    expect(reader.translationFailed.value).toBe(false);
    expect(reader.trLines.value).toEqual(["a in en"]);
  });

  it("takes back the message of a failure once a language that is there is picked", async () => {
    await last("en").answer();
    await choose("fr");
    await last("fr").fail();
    expect(reader.translationFailed.value).toBe(true);
    // Not the English lines, under a menu that says French.
    expect(reader.trLines.value).toEqual([]);
    await choose("en");
    await last("en").answer();
    expect(reader.translationFailed.value).toBe(false);
    expect(reader.trLines.value).toEqual(["a in en"]);
  });

  it("turned off then on, in another language, during the load", async () => {
    await last("en").answer();
    await choose("fr");
    await show(false);
    await choose("en");
    await show(true);
    await last("fr").answer();
    expect(reader.trLines.value).toEqual(["a in en"]);
  });

  it("turned off then on during the load, still comes", async () => {
    await show(false);
    await show(true);
    await last("en").answer();
    expect(reader.trLines.value).toEqual(["a in en"]);
  });

  it("a failure that arrives once turned off is not said when turned on again", async () => {
    await show(false);
    await last("en").fail();
    expect(reader.translationFailed.value).toBe(false);
    await show(true);
    await last("en").answer();
    expect(reader.trLines.value).toEqual(["a in en"]);
  });

  it("another text opened during the load gets its own, whatever comes last", async () => {
    const first = last("en");
    textId.value = "b";
    await settle();
    const second = last("en");
    expect(second.id).toBe("b");
    await second.answer();
    await first.answer();
    expect(reader.trLines.value).toEqual(["b in en"]);
  });

  it("back on the first text before the second has come", async () => {
    await last("en").answer();
    textId.value = "b";
    await settle();
    const second = last("en");
    textId.value = "a";
    await settle();
    await second.answer();
    expect(reader.trLines.value).toEqual(["a in en"]);
  });
});

describe("the translation of the book read beside", () => {
  it("is the one of the last language picked, whichever comes last", async () => {
    const key = "41";
    expect(catalogEntry(key)).toBeDefined();
    const text = { key, path: "/bibliotheque/michna/berakhot/1", title: "Berakhot", place: "" };
    const host = mount(
      () => () =>
        h(StudyBeside, {
          text: { ...text, book: "", excerpt: "", corpus: "mishna", line: 0, offset: 0 } as never,
        }),
    );
    await settle();
    const english = last("en");
    setTranslationLang("fr");
    await settle();
    await last("fr").answer();
    await english.answer();
    expect(host.textContent).toContain("41 in fr");
    expect(host.textContent).not.toContain("41 in en");
  });
});
