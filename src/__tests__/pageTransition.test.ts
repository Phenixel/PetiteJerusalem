import { describe, expect, it } from "vitest";
import { createApp, h, nextTick, ref } from "vue";
import PageTransition from "../components/PageTransition.vue";

/**
 * A change of page in the native app: the page being left goes in the same
 * frame as the new one comes. Kept two frames more, it pushed the new page
 * below the screen, which then jumped up (a layout shift of a full screen).
 */
function mountPages(name: string) {
  const page = ref("first");
  const root = document.createElement("div");
  document.body.append(root);
  const app = createApp({
    render: () => h(PageTransition, { name }, () => h("main", { key: page.value }, page.value)),
  });
  app.mount(root);
  return { page, pages: () => [...root.querySelectorAll("main")].map((m) => m.textContent), app };
}

describe("the change of page of the app", () => {
  it("leaves no trace of the old page when there is nothing to play", async () => {
    const { page, pages, app } = mountPages("");
    page.value = "second";
    await nextTick();
    expect(pages()).toEqual(["second"]);
    app.unmount();
  });

  it("keeps it under the times while they open", async () => {
    const { page, pages, app } = mountPages("zmanim-open");
    page.value = "second";
    await nextTick();
    expect(pages().sort()).toEqual(["first", "second"]);
    app.unmount();
  });
});
