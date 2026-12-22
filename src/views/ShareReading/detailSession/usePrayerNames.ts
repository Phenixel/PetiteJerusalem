import { ref, watch, type Ref } from "vue";
import type { PrayerName, Session } from "../../../models/models";
import type { User } from "../../../services/authService";
import { analyticsService } from "../../../services/analyticsService";
import { isPerpetual } from "../../../services/perpetualChain";
import { prayerNameService } from "../../../services/prayerNameService";

/**
 * The names read for on the perpetual chain's page: the list, the reader's
 * own ones, and the window that adds or changes one (docs/chaine-perpetuelle.md).
 */
export function usePrayerNames(session: Ref<Session | null>, currentUser: Ref<User | null>) {
  /** All the names of the chain, as Firestore gives them. */
  const all = ref<PrayerName[]>([]);
  /** Those read today, and all those of the reader. */
  const listed = ref<PrayerName[]>([]);
  const mine = ref<PrayerName[]>([]);
  const loadError = ref(false);

  const formOpen = ref(false);
  const formMounted = ref(false);
  const edited = ref<PrayerName | null>(null);
  const signupOpen = ref(false);

  /** Puts the names in order: the reader's first, the departed in their week. */
  async function arrange(): Promise<void> {
    const board = await prayerNameService.arrange(all.value, currentUser.value?.id ?? null);
    listed.value = board.listed;
    mine.value = board.mine;
  }

  async function load(): Promise<void> {
    const current = session.value;
    if (!current || !isPerpetual(current)) return;
    try {
      loadError.value = false;
      all.value = await prayerNameService.list(current.id);
      await arrange();
    } catch (err) {
      console.error("Erreur lors du chargement des noms:", err);
      loadError.value = true;
    }
  }

  /** Another chain takes the place of this one. */
  function clear(): void {
    all.value = [];
    listed.value = [];
    mine.value = [];
  }

  /**
   * Offering a name takes an account: that is how one comes back to extend
   * it, correct it or remove it. Without one, the invitation to sign in,
   * which brings back here.
   */
  function openForm(source: "session_page" | "new_session", name: PrayerName | null): void {
    analyticsService.capture("prayer_name_form_opened", {
      session_id: session.value?.id,
      mode: name ? "edit" : "add",
      source,
      is_authenticated: currentUser.value != null,
    });
    if (!currentUser.value) {
      signupOpen.value = true;
      return;
    }
    edited.value = name;
    formMounted.value = true;
    formOpen.value = true;
  }

  function onSaved(saved: PrayerName): void {
    all.value = [...all.value.filter((name) => name.id !== saved.id), saved];
    // The window stays open after an extension: it shows the name up to date.
    if (edited.value?.id === saved.id) edited.value = saved;
    void arrange();
  }

  function onRemoved(id: string): void {
    all.value = all.value.filter((name) => name.id !== id);
    void arrange();
  }

  // Signed in or out: the reader's names go first, in their color.
  watch(currentUser, () => {
    if (all.value.length) void arrange();
  });

  return {
    listed,
    mine,
    loadError,
    formOpen,
    formMounted,
    edited,
    signupOpen,
    load,
    clear,
    openForm,
    onSaved,
    onRemoved,
  };
}
