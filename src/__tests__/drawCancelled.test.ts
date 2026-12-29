import { expect, it, vi } from "vitest";
import { computed, createApp, ref } from "vue";

/**
 * Giving up a drawn text brings the reader back to the chain. The answer of
 * the server can come once they have gone elsewhere: it pulled them back.
 */
const { server } = vi.hoisted(() => ({
  server: { answer: null as ((cancelled: boolean) => void) | null },
}));

vi.mock("vue-i18n", async (original) => ({
  ...(await original<object>()),
  useI18n: () => ({ t: (key: string) => key }),
}));
vi.mock("vue-router", async (original) => ({
  ...(await original<object>()),
  onBeforeRouteLeave: vi.fn(),
}));
vi.mock("../composables/useConfirm", () => ({ useConfirm: () => ({ confirm: async () => true }) }));
vi.mock("../services/analyticsService", () => ({
  analyticsService: { capture: vi.fn(), captureException: vi.fn() },
}));
vi.mock("../services/sessionService", () => ({
  sessionService: {
    getCurrentUser: async () => null,
    resolveSession: async () => ({ id: "s", reservations: [], type: "Tehilim" }),
    isTextOrSectionReserved: () => ({ isReserved: true }),
  },
}));
vi.mock("../composables/useSessionReservation", async () => {
  const { ref } = await import("vue");
  return {
    useSessionReservation: () => ({
      isReserving: ref(false),
      guestEmailRequired: ref(false),
      reservationAt: () => ({ id: "r1", textStudyId: "1", section: 1 }),
      isMine: () => true,
      cancel: () => new Promise<boolean>((resolve) => (server.answer = resolve)),
      reserve: vi.fn(),
      toggleRead: vi.fn(),
      forget: vi.fn(),
    }),
  };
});

import { useChainReading } from "../views/TextReading/useChainReading";

it.each([
  { then: "stays", cancelled: true, exits: 1 },
  { then: "stays", cancelled: false, exits: 0 },
  { then: "leaves the reader", cancelled: true, exits: 0 },
  { then: "opens the next text", cancelled: true, exits: 0 },
])("a drawn text given up: %o", async ({ then, cancelled, exits }) => {
  server.answer = null;
  const here = ref(true);
  const textId = ref("1");
  const exit = vi.fn();
  let chain!: ReturnType<typeof useChainReading>;
  const app = createApp({
    setup() {
      chain = useChainReading({
        sessionSlug: ref("s"),
        drawn: ref(true),
        here,
        textId,
        unit: computed(() => 1),
        openText: vi.fn(),
        exit,
      });
      return () => null;
    },
  });
  app.mount(document.createElement("div"));
  await chain.load();
  const cancelling = chain.cardProps.value!.onCancel();
  await vi.waitFor(() => expect(server.answer).not.toBeNull());
  here.value = then !== "leaves the reader";
  if (then === "opens the next text") textId.value = "2";
  server.answer!(cancelled);
  await cancelling;
  expect(exit).toHaveBeenCalledTimes(exits);
  app.unmount();
});
