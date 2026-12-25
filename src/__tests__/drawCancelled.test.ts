import { expect, it, vi } from "vitest";
import { computed, ref } from "vue";

/**
 * Giving up a drawn text brings the reader back to the chain. The answer of
 * the server can come once they have gone elsewhere: it pulled them back.
 */
const { server } = vi.hoisted(() => ({
  server: { answer: null as ((cancelled: boolean) => void) | null },
}));

vi.mock("vue-i18n", () => ({ useI18n: () => ({ t: (key: string) => key }) }));
vi.mock("../composables/useConfirm", () => ({ useConfirm: () => ({ confirm: async () => true }) }));
vi.mock("../services/analyticsService", () => ({
  analyticsService: { capture: vi.fn(), captureException: vi.fn() },
}));
vi.mock("../composables/useRandomDraw", async () => {
  const { ref } = await import("vue");
  const known: Record<string, unknown> = { isClaiming: ref(false) };
  return {
    useRandomDraw: () => new Proxy(known, { get: (o, key) => o[String(key)] ?? vi.fn() }),
  };
});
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
  { stays: true, cancelled: true, exits: 1 },
  { stays: true, cancelled: false, exits: 0 },
  { stays: false, cancelled: true, exits: 0 },
])("a drawn text given up: %o", async ({ stays, cancelled, exits }) => {
  server.answer = null;
  const here = ref(true);
  const exit = vi.fn();
  const chain = useChainReading({
    sessionSlug: ref("s"),
    drawn: ref(true),
    here,
    textId: ref("1"),
    unit: computed(() => 1),
    openText: vi.fn(),
    exit,
  });
  await chain.load();
  const cancelling = chain.cardProps.value!.onCancel();
  await vi.waitFor(() => expect(server.answer).not.toBeNull());
  here.value = stays;
  server.answer!(cancelled);
  await cancelling;
  expect(exit).toHaveBeenCalledTimes(exits);
});
