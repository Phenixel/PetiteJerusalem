<script setup lang="ts">
import { ref, onMounted, onUnmounted, computed, watch } from "vue";
import { useRouter } from "vue-router";
import { useI18n } from "vue-i18n";
import { sessionService } from "../../services/sessionService";
import { reservationService } from "../../services/reservationService";
import { TextTypeService } from "../../services/textTypeService";
import type { Session, TextStudy } from "../../models/models";
import { EnumTypeTextStudy } from "../../models/typeTextStudy";
import SessionCard from "../../components/SessionCard.vue";
import PerpetualChainCard from "../../components/PerpetualChainCard.vue";
import { findPerpetualSession, isPerpetual } from "../../services/perpetualChain";
import { prayerNameService } from "../../services/prayerNameService";
import type { PrayerName } from "../../models/models";
import SignupPromptModal from "../../components/SignupPromptModal.vue";
import AccountCta from "../../components/AccountCta.vue";
import FeatureTour, { type TourStep } from "../../components/FeatureTour.vue";
import { tipsOffered } from "../../composables/useFeatureTips";
import HowItWorksTimeline from "../../components/HowItWorksTimeline.vue";
import { useWholeListSearch } from "../../composables/useWholeListSearch";
import { useSessionFeed } from "../../composables/useSessionFeed";
import { useToast } from "../../composables/useToast";
import { useShareHowItWorks } from "../../composables/useShareHowItWorks";
import ShareModal from "../../components/ShareModal.vue";
import EditSessionModal from "../../components/EditSessionModal.vue";
import AppIcon from "../../components/icons/AppIcon.vue";
import BusyIcon from "../../components/icons/BusyIcon.vue";
import MyParticipatedSessions from "./MyParticipatedSessions.vue";
import MyCreatedSessions from "./MyCreatedSessions.vue";
import { seoService } from "../../services/seoService";
import { authService, type User } from "../../services/authService";
import { analyticsService } from "../../services/analyticsService";
import { moderationService } from "../../services/moderationService";
import { searchItems } from "../../services/fuzzySearch";
import { isNativeApp } from "../../composables/useNativeApp";
import PageTabs from "../../components/PageTabs.vue";
import { STUDY_TABS } from "../../config/pageTabs";
import CatalogSearchField from "../../components/CatalogSearchField.vue";
import { useSessionEditing, type SessionEditData } from "../../composables/useSessionEditing";
import { SITE_URL } from "../../config/site";
import { APP_SITE_URL } from "../../config/environment";

const router = useRouter();
const toast = useToast();
const { t } = useI18n();

/**
 * L'astuce du partage (voir FeatureTour), en deux pas : créer une chaîne de
 * lecture, puis en rejoindre une, la première de la liste sous le projecteur
 * quand il y en a (sinon la bulle se pose au milieu).
 */
const shareRoot = ref<HTMLElement | null>(null);
const createButton = ref<HTMLElement | null>(null);

const shareTip = computed<TourStep[]>(() => {
  const firstSession = () =>
    shareRoot.value?.querySelector<HTMLElement>("[data-session-list] > *") ?? null;
  return [
    {
      key: "create",
      title: t("tips.share.create.title"),
      text: t("tips.share.create.text"),
      target: () => createButton.value,
      radius: 9999,
    },
    {
      key: "join",
      title: t("tips.share.join.title"),
      text: t("tips.share.join.text"),
      target: firstSession() ? firstSession : undefined,
      radius: 16,
    },
  ];
});
const sessionEditing = useSessionEditing("share_home");

// The list is read page by page (useSessionFeed), not the whole collection.
const feed = useSessionFeed({ listed: (all) => publicSessions(all).length });
const { sessions, isLoading, isLoadingMore, hasMore, readerReady, isLoadingReader } = feed;
const error = computed(() => (feed.error.value ? t("shareReading.loadError") : null));
const currentUser = ref<User | null>(null);
const isAuthenticated = computed(() => currentUser.value !== null);
// Visitors without an account can still click "create a session": instead of a
// disabled button they get a prompt inviting them to sign in / sign up.
const showAuthPrompt = ref(false);
let unsubscribeAuth: (() => void) | null = null;

// Search & type filter over the session list.
const searchTerm = ref("");
const selectedType = ref<EnumTypeTextStudy | "">("");

const loadSessions = async () => {
  await feed.load();
  if (feed.error.value) {
    console.error("Erreur lors du chargement des sessions:", feed.error.value);
  }
};

/**
 * The public list stands, the reader's own sessions do not: said in their
 * place, with a retry. When the list itself fails, its message says enough.
 */
const mySessionsFailed = computed(
  () => isAuthenticated.value && !!feed.readerError.value && !feed.error.value,
);
watch(feed.readerError, (err) => {
  if (err) console.error("Reader's sessions not loaded:", err);
});

/** More of the list, or all of it for a search. False when it could not be read. */
const loadMore = async (everything = false): Promise<boolean> => {
  try {
    await feed.loadMore(everything);
    return true;
  } catch (err) {
    console.error("Erreur lors du chargement des sessions:", err);
    toast.errorFromException(err, t("shareReading.loadError"));
    return false;
  }
};

const isSessionFinished = (session: Session) => sessionService.isSessionFinished(session);

// --- « Mes sessions » : celles que je suis (participation ou création),
// affichées avant le reste, c'est ce qu'on vient chercher en revenant.
// Les sessions terminées où je participais disparaissent de l'affichage
// (les données restent en base) ; celles que j'ai créées restent
// accessibles derrière un « Afficher les terminées » dans la liste. ---
const participatedSessions = computed(() => {
  const u = currentUser.value;
  if (!u) return [];
  return sessions.value.filter(
    (s) =>
      !isSessionFinished(s) &&
      s.hidden !== true &&
      reservationService.ownActiveReservations(s.reservations, u).length > 0,
  );
});

const createdSessions = computed(() => {
  const u = currentUser.value;
  if (!u) return [];
  return sessions.value.filter((s) => s.personId === u.id);
});

// Le compteur de l'onglet ne compte que les sessions en cours (les terminées
// sont repliées derrière « Afficher les terminées »).
const createdOngoingCount = computed(
  () => createdSessions.value.filter((s) => !isSessionFinished(s)).length,
);

const hasMySessions = computed(
  () => participatedSessions.value.length > 0 || createdSessions.value.length > 0,
);

// « Comment ça marche » se retire quand le principe est connu : « J'ai
// compris », ou une première session créée ou rejointe (useShareHowItWorks).
const howItWorks = useShareHowItWorks();
watch(hasMySessions, (has) => {
  if (has) howItWorks.markKnown();
});
const showHowItWorks = computed(() => !howItWorks.known.value && !hasMySessions.value);

// Sous-onglet de « Mes sessions » : participation d'abord (le cas le plus
// courant), création sinon.
const myTab = ref<"participated" | "created">("participated");
const myTabInitialized = ref(false);

function switchMyTab(tab: "participated" | "created") {
  myTab.value = tab;
  analyticsService.capture("share_home_my_sessions_tab", { tab });
}

// Les noms des textes réservés (affichés par ParticipatedSessions).
const textStudiesMap = ref<Map<string, TextStudy>>(new Map());

const loadTextStudiesForSessions = async (sessionsList: Session[]) => {
  try {
    const types = [...new Set(sessionsList.map((s) => s.type))];
    for (const type of types) {
      const textStudies = await sessionService.getTextStudiesByType(type);
      textStudies.forEach((textStudy) => {
        textStudiesMap.value.set(textStudy.id, textStudy);
      });
    }
  } catch (error) {
    console.error("Erreur lors du chargement des textes d'étude:", error);
  }
};

// --- Actions du créateur (partager, modifier, terminer) : reprises du profil. ---
const showShareModal = ref(false);
const showEditModal = ref(false);
const selectedSession = ref<Session | null>(null);
const shareUrl = ref("");

const openShareModal = (session: Session) => {
  selectedSession.value = session;
  // Le site de l'environnement, pas window.location : elle vaut localhost (ou
  // capacitor://localhost) en dev et dans l'app native → lien inutilisable.
  shareUrl.value = `${APP_SITE_URL}/share-reading/session/${session.slug || session.id}`;
  showShareModal.value = true;
};

const openEditModal = (session: Session) => {
  selectedSession.value = session;
  analyticsService.capture("session_edit_started", {
    session_id: session.id,
    text_type: session.type,
    source: "share_home",
  });
  showEditModal.value = true;
};

const replaceSession = feed.replace;

const saveSessionChanges = async (sessionData: SessionEditData): Promise<boolean> => {
  const edited = selectedSession.value;
  if (!edited) return false;

  const saved = await sessionEditing.saveSession(edited, sessionData);
  if (saved) replaceSession(sessionEditing.edited(edited, sessionData));
  return saved;
};

const endSession = async (session: Session) => {
  if (await sessionEditing.endSession(session)) replaceSession(sessionEditing.ended(session));
};

/**
 * The public list: neither hidden, nor from a creator this visitor blocked,
 * nor over, nor the perpetual chain, which has its own card above.
 */
const publicSessions = (all: Session[]): Session[] => {
  const blockedCreators = new Set(moderationService.getBlockedCreatorIds());
  return all.filter(
    (s) =>
      s.hidden !== true &&
      !blockedCreators.has(s.personId) &&
      !isPerpetual(s) &&
      !isSessionFinished(s),
  );
};

// The types offered as chips are those of the list: one that led to « aucun
// résultat » ("no result") has no use. While part of the list is still to be
// read, every type is offered, and choosing one reads the rest.
const availableTypes = computed(() =>
  hasMore.value
    ? Object.values(EnumTypeTextStudy)
    : sessionService.listedTypes(sessions.value, moderationService.getBlockedCreatorIds()),
);

const ongoingSessions = computed(() => {
  const visible = publicSessions(sessions.value).filter(
    (s) => !selectedType.value || s.type === selectedType.value,
  );
  // Par nom, créateur ou description, graphies et fautes comprises.
  return searchItems(visible, searchTerm.value, (s) => [
    s.name,
    s.creatorName,
    { text: s.description, long: true },
  ]);
});

const hasActiveFilter = computed(() => searchTerm.value.trim() !== "" || selectedType.value !== "");
useWholeListSearch({
  search: [searchTerm, selectedType],
  active: hasActiveFilter,
  hasMore,
  readRest: () => loadMore(true),
});

// --- La chaîne perpétuelle : sa carte en tête, hors de la liste publique. ---

const perpetualSession = computed(() => {
  const found = findPerpetualSession(sessions.value);
  // Son créateur est l'équipe : un blocage ne la cache pas (isBlockedForViewer).
  if (!found || moderationService.isBlockedForViewer(found)) return null;
  return found;
});
const perpetualNames = ref<PrayerName[]>([]);

watch([perpetualSession, currentUser], async ([chain, user]) => {
  if (!chain) return;
  try {
    const board = await prayerNameService.board(chain.id, user?.id ?? null);
    perpetualNames.value = board.listed;
  } catch (err) {
    // La carte se passe des noms : elle dit alors seulement la chaîne.
    console.error("Erreur lors du chargement des noms de la chaîne:", err);
  }
});

const clearFilters = () => {
  searchTerm.value = "";
  selectedType.value = "";
};

// Arrivée sur le tableau de bord du partage. L'événement est attendu par le
// dashboard « Funnel chaîne partagée » depuis le 11 août mais n'a jamais été
// posé : la tuile « découverte vs tableau de bord » est vide depuis. Il part
// à la première résolution de l'auth, pas au montage : `variant` n'a de sens
// qu'une fois qu'on sait si le visiteur a un compte, et Firebase répond après
// le premier rendu.
let hasTrackedHomeView = false;

onMounted(() => {
  void loadSessions();
  unsubscribeAuth = authService.onAuthChanged((user) => {
    currentUser.value = user;
    feed.setReader(user?.id ?? null);
    if (hasTrackedHomeView) return;
    hasTrackedHomeView = true;
    analyticsService.capture("share_home_viewed", {
      // Les deux visages de la page depuis la refonte du 4 août : la liste
      // publique pour un visiteur, « Mes sessions » en tête pour un compte.
      variant: user ? "dashboard" : "discovery",
    });
  });
  const url = SITE_URL + "/share-reading";
  seoService.setMeta({
    title: t("seo.shareReadingTitle"),
    description: t("seo.shareReadingDescription"),
    canonical: url,
    og: { url },
  });
});

onUnmounted(() => {
  if (unsubscribeAuth) unsubscribeAuth();
});

// Une fois sessions + utilisateur connus (deux chargements asynchrones) :
// ouvrir « Mes sessions » sur le bon sous-onglet (participation si j'en ai,
// sinon mes créations) et charger les noms de textes des réservations.
watch(
  readerReady,
  () => {
    if (myTabInitialized.value || !readerReady.value) return;
    myTabInitialized.value = true;
    if (participatedSessions.value.length === 0 && createdSessions.value.length > 0) {
      myTab.value = "created";
    }
    void loadTextStudiesForSessions(participatedSessions.value);
  },
  { immediate: true },
);

const handleSessionClick = (session: Session) => {
  void router.push(`/share-reading/session/${session.slug || session.id}`);
};

// Logged-in users go straight to the form; visitors get the sign-in prompt.
const handleCreateClick = () => {
  analyticsService.capture("create_chain_cta_clicked", {
    source: "share_home",
    is_authenticated: isAuthenticated.value,
  });
  if (isAuthenticated.value) {
    void router.push("/share-reading/new-session");
  } else {
    showAuthPrompt.value = true;
  }
};
</script>

<template>
  <main ref="shareRoot" class="mx-auto px-6 py-12">
    <div class="animate-[fadeIn_0.5s_ease] text-center" :class="isNativeApp ? 'mb-8' : 'mb-16'">
      <!-- App native : le partage est le troisième onglet de l'Étude, et
           les onglets tiennent lieu de titre (voir PageTabs). -->
      <PageTabs
        v-if="isNativeApp"
        :tabs="STUDY_TABS"
        event="library_tab_switched"
        :label="t('common.study')"
      />
      <!-- Le seul h1 de la page. -->
      <h1
        class="text-4xl md:text-5xl font-bold text-text-primary mb-4 tracking-tight"
        :class="isNativeApp ? 'sr-only' : ''"
      >
        {{ t("shareReading.title") }}
      </h1>
      <!-- Le sous-titre explicatif ne sert que le site : SEO + découverte. -->
      <p v-if="!isNativeApp" class="text-xl text-text-secondary max-w-2xl mx-auto leading-relaxed">
        {{ t("shareReading.subtitle") }}
      </p>

      <button
        ref="createButton"
        @click="handleCreateClick"
        class="btn btn-primary !px-8 !py-3"
        :class="isNativeApp ? 'mt-2' : 'mt-8'"
        :title="t('shareReading.createSession')"
      >
        <AppIcon name="plus" :size="16" />
        {{ t("shareReading.createSession") }}
      </button>
    </div>

    <!-- La chaîne perpétuelle, toujours ouverte : la seule carte colorée de
         la page, juste sous le bouton de création (voir PerpetualChainCard). -->
    <PerpetualChainCard
      v-if="perpetualSession"
      :session="perpetualSession"
      :names="perpetualNames"
      class="max-w-3xl mx-auto mb-12 md:mb-16 animate-[fadeIn_0.5s_ease]"
    />

    <!-- Invitation à se connecter pour les visiteurs sans compte -->
    <SignupPromptModal v-model:show="showAuthPrompt" variant="auth" />

    <!-- Visiteur : comment ça marche, avant la liste (découverte). Les
         connectés retrouvent la timeline en bas de page. -->
    <HowItWorksTimeline
      v-if="!isAuthenticated && showHowItWorks"
      class="mb-16"
      @understood="howItWorks.markKnown()"
    />

    <!-- ===== Mes sessions : ce que je suis venu retrouver ===== -->
    <section
      v-if="isAuthenticated && myTabInitialized && hasMySessions"
      class="max-w-7xl mx-auto mb-16 animate-[fadeIn_0.5s_ease]"
    >
      <div class="flex flex-wrap items-center justify-between gap-4 mb-6">
        <h3 class="text-2xl font-bold text-text-primary flex items-center gap-2.5">
          {{ t("shareReading.mySessions") }}
        </h3>
        <div class="flex flex-wrap gap-2">
          <button
            class="chip !px-4 !py-2 transition-colors"
            :class="
              myTab === 'participated'
                ? 'bg-brand text-on-brand'
                : 'bg-black/5 text-text-secondary hover:text-text-primary dark:bg-white/10'
            "
            @click="switchMyTab('participated')"
          >
            {{ t("shareReading.myParticipated") }}
            <span class="opacity-75">{{ participatedSessions.length }}</span>
          </button>
          <button
            class="chip !px-4 !py-2 transition-colors"
            :class="
              myTab === 'created'
                ? 'bg-brand text-on-brand'
                : 'bg-black/5 text-text-secondary hover:text-text-primary dark:bg-white/10'
            "
            @click="switchMyTab('created')"
          >
            {{ t("shareReading.myCreated") }}
            <span class="opacity-75">{{ createdOngoingCount }}</span>
          </button>
        </div>
      </div>

      <div class="card px-5 py-2 md:px-6 md:py-3">
        <MyParticipatedSessions
          v-if="myTab === 'participated'"
          :sessions="participatedSessions"
          :current-user="currentUser"
          :text-studies-map="textStudiesMap"
        />
        <MyCreatedSessions
          v-else
          :sessions="createdSessions"
          :current-user="currentUser"
          @share="openShareModal"
          @edit="openEditModal"
          @end="endSession"
        />
      </div>
    </section>

    <section
      v-else-if="mySessionsFailed"
      class="max-w-7xl mx-auto mb-16 animate-[fadeIn_0.5s_ease]"
      data-my-sessions-error
    >
      <h3 class="text-2xl font-bold text-text-primary mb-6">
        {{ t("shareReading.mySessions") }}
      </h3>
      <div class="card p-5 md:p-6 flex flex-col sm:flex-row sm:items-center gap-4">
        <p class="flex-1 flex items-start gap-3 text-text-primary" role="alert">
          <AppIcon name="alert-triangle" :size="20" class="mt-0.5 shrink-0 text-red-500" />
          {{ t("shareReading.mySessionsLoadError") }}
        </p>
        <button
          type="button"
          class="btn btn-soft self-start sm:self-auto shrink-0"
          :disabled="isLoadingReader"
          @click="feed.loadReader()"
        >
          <BusyIcon :busy="isLoadingReader" idle="rotate" :idle-size="16" />
          {{ t("common.retry") }}
        </button>
      </div>
    </section>

    <!-- Connecté : la timeline explicative vit entre « Mes sessions » et la
         liste publique. -->
    <HowItWorksTimeline
      v-if="isAuthenticated && myTabInitialized && showHowItWorks"
      class="mb-16"
      @understood="howItWorks.markKnown()"
    />

    <div class="relative max-w-7xl mx-auto">
      <!-- Titre de la liste publique : la distingue de « Mes sessions ». -->
      <h3
        v-if="isAuthenticated && hasMySessions && sessions.length > 0"
        class="text-2xl font-bold text-text-primary mb-6 flex items-center gap-2.5"
      >
        {{ t("shareReading.allSessions") }}
      </h3>

      <!-- Recherche et filtres -->
      <div v-if="sessions.length > 0" class="flex flex-col md:flex-row gap-3 mb-10 md:items-center">
        <CatalogSearchField
          v-model:term="searchTerm"
          bare
          class="flex-1 max-w-md"
          :placeholder="t('shareReading.searchPlaceholder')"
        />
        <div class="flex flex-wrap gap-2">
          <button
            class="chip transition-colors"
            :class="
              selectedType === ''
                ? 'bg-brand text-on-brand'
                : 'bg-black/5 text-text-secondary hover:text-text-primary dark:bg-white/10'
            "
            @click="selectedType = ''"
          >
            {{ t("shareReading.allTypes") }}
          </button>
          <button
            v-for="type in availableTypes"
            :key="type"
            class="chip transition-colors"
            :class="
              selectedType === type
                ? 'bg-brand text-on-brand'
                : 'bg-black/5 text-text-secondary hover:text-text-primary dark:bg-white/10'
            "
            @click="selectedType = selectedType === type ? '' : type"
          >
            {{ TextTypeService.formatType(type) }}
          </button>
        </div>
      </div>

      <!-- First load: gray shapes stand where the session cards will be.
           The ring and its text used to sit over the "no session yet"
           message, which showed under them for the time of the load. A
           reload (the retry button) keeps the list it has. -->
      <div v-if="isLoading && sessions.length === 0" aria-busy="true">
        <p class="sr-only" role="status">{{ t("shareReading.loadingSessions") }}</p>
        <div class="skeleton" aria-hidden="true">
          <div class="mb-6 h-8 w-56 max-w-full rounded-lg bg-black/10 dark:bg-white/10"></div>
          <div class="grid grid-cols-1 gap-5 md:grid-cols-2 lg:grid-cols-3">
            <div
              v-for="n in 3"
              :key="n"
              class="h-44 rounded-card bg-black/10 dark:bg-white/10"
            ></div>
          </div>
        </div>
      </div>

      <!-- Error state -->
      <div v-else-if="error" class="flex flex-col items-center justify-center py-16 text-center">
        <AppIcon name="alert-triangle" :size="32" class="text-red-500 mb-4" />
        <p class="text-text-primary font-medium mb-6">{{ error }}</p>
        <button @click="loadSessions" class="btn btn-soft">
          {{ t("common.retry") }}
        </button>
      </div>

      <!-- Liste des sessions -->
      <div v-else-if="sessions.length > 0">
        <!-- Sessions en cours -->
        <div class="mb-16 animate-[fadeIn_0.5s_ease]">
          <h3 class="text-2xl font-bold text-text-primary mb-6 flex items-baseline gap-3">
            {{ t("shareReading.ongoingSessions") }}
            <span v-if="!hasMore" class="text-sm font-normal text-text-secondary">{{
              ongoingSessions.length
            }}</span>
          </h3>

          <div
            v-if="ongoingSessions.length > 0"
            class="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5"
            data-session-list
          >
            <SessionCard
              v-for="session in ongoingSessions"
              :key="session.id"
              :session="session"
              @click="handleSessionClick"
              class="h-full"
            />
          </div>
          <div v-if="hasMore" class="mt-8 text-center">
            <button class="btn btn-soft" :disabled="isLoadingMore" @click="loadMore()">
              {{ isLoadingMore ? t("shareReading.loadingSessions") : t("shareReading.showMore") }}
            </button>
          </div>
          <div v-else-if="ongoingSessions.length === 0" class="py-12 text-center">
            <p class="text-text-secondary text-lg">
              {{
                hasActiveFilter
                  ? t("shareReading.noSearchResults")
                  : t("shareReading.noOngoingSessions")
              }}
            </p>
            <button v-if="hasActiveFilter" @click="clearFilters" class="btn btn-soft mt-4">
              {{ t("shareReading.clearFilters") }}
            </button>
          </div>
        </div>
      </div>

      <!-- Aucune session -->
      <div v-else class="flex flex-col items-center justify-center py-20 text-center">
        <AppIcon name="book-open" :size="40" class="text-primary/50 mb-6" :stroke-width="1.75" />
        <h4 class="text-2xl font-bold text-text-primary mb-2">
          {{ t("shareReading.noSessions") }}
        </h4>
        <p class="text-text-secondary">
          {{ t("shareReading.createFirstSession") }}
        </p>
      </div>

      <AccountCta class="max-w-3xl mx-auto mt-12" />
    </div>

    <ShareModal
      v-model:show="showShareModal"
      :session-name="selectedSession?.name || ''"
      :share-url="shareUrl"
      :session-type="selectedSession?.type"
      content-type="session"
      :content-id="selectedSession?.id ?? null"
    />

    <EditSessionModal
      v-model:show="showEditModal"
      :session="selectedSession"
      :save="saveSessionChanges"
    />

    <!-- L'astuce du partage, une fois (shareTip). -->
    <FeatureTour v-if="tipsOffered" tip="share-reading" :steps="shareTip" />
  </main>
</template>
