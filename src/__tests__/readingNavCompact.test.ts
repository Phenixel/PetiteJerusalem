/**
 * The arrows of the reader (ReadingNav): words over and under the text, three
 * icons in the one-line head of a phone turned on its side (docs/design.md,
 * "The side rail"), where a name must still say what each one does.
 */
import { afterEach, describe, expect, it } from "vitest";
import { createApp, h, type App } from "vue";
import ReadingNav from "../components/ReadingNav.vue";

let app: App | null = null;
afterEach(() => {
  app?.unmount();
  app = null;
  document.body.innerHTML = "";
});

function mount(props: Record<string, unknown>): HTMLButtonElement[] {
  const host = document.body.appendChild(document.createElement("div"));
  app = createApp({ render: () => h(ReadingNav, props) });
  app.mount(host);
  return [...host.querySelectorAll("button")];
}
const labels = { prevLabel: "Précédent", middleLabel: "Tous les passages", nextLabel: "Suivant" };

describe("the reader's arrows", () => {
  it("are words by default, icons with the same names in the one-line head", () => {
    const names = Object.values(labels);
    expect(mount(labels).map((one) => one.textContent?.trim())).toEqual(names);
    app?.unmount();
    const icons = mount({ ...labels, compact: true });
    expect(icons.map((one) => one.textContent?.trim())).toEqual(["", "", ""]);
    expect(icons.map((one) => one.getAttribute("aria-label"))).toEqual(names);
  });

  it("leave out the one that leads nowhere", () => {
    const icons = mount({ ...labels, prevLabel: null, compact: true });
    expect(icons.map((one) => one.getAttribute("aria-label"))).toEqual([
      "Tous les passages",
      "Suivant",
    ]);
  });
});
