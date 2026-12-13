// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { createApp, h, type App } from "vue";
import { createI18n } from "vue-i18n";
import fr from "../locales/fr";
import SessionReservationCard from "../views/TextReading/SessionReservationCard.vue";

/**
 * The frame of a shared reading shows one state at a time: mine, someone
 * else's, or free. The cursor that marks the reading belongs to "mine" and
 * only shows in the frame under the text (`markHere`): placed as a sibling
 * of the three states, it once took the two others' `v-else` away, and the
 * frame above the text showed "reserve" under one's own reservation.
 */

let app: App | null = null;
afterEach(() => {
  app?.unmount();
  app = null;
  document.body.innerHTML = "";
});

function mountCard(props: Record<string, unknown>): HTMLElement {
  const host = document.createElement("div");
  document.body.appendChild(host);
  app = createApp({
    render: () =>
      h(SessionReservationCard, {
        sessionSlug: "tehilim-pour-tous",
        sessionName: "Tehilim pour tous",
        isMine: false,
        isCompleted: false,
        isReserved: false,
        isReserving: false,
        isGuest: false,
        guestIntroText: "",
        guestEmailRequired: false,
        reservationForm: { name: "", email: "" },
        ...props,
      }),
  });
  app.use(createI18n({ legacy: false, locale: "fr", messages: { fr } }));
  app.component("RouterLink", { render: () => h("a") });
  app.mount(host);
  return host;
}

const cursor = (host: HTMLElement) => host.querySelector('[role="checkbox"]');
const reserve = (host: HTMLElement) => host.querySelector("button.btn-primary");

describe("the frame of a shared reading", () => {
  it("above the text, only says that the passage is mine", () => {
    const host = mountCard({ isMine: true });
    expect(host.textContent).toContain(fr.textReading.reservedByYou);
    expect(cursor(host)).toBeNull();
    expect(reserve(host)).toBeNull();
    expect(host.querySelectorAll(".chip")).toHaveLength(1);
  });

  it("under the text, carries the cursor that marks my reading", () => {
    const host = mountCard({ isMine: true, markHere: true });
    expect(cursor(host)).not.toBeNull();
    expect(reserve(host)).toBeNull();
    expect(host.querySelectorAll(".chip")).toHaveLength(1);
  });

  it("shows whose passage it is, without a cursor or a reservation", () => {
    const host = mountCard({ isReserved: true, reservedBy: "Myriam", markHere: true });
    expect(host.textContent).toContain("Myriam");
    expect(cursor(host)).toBeNull();
    expect(reserve(host)).toBeNull();
  });

  it("offers a free passage to reserve, and nothing to mark yet", () => {
    const host = mountCard({ markHere: true });
    expect(reserve(host)).not.toBeNull();
    expect(cursor(host)).toBeNull();
  });
});
