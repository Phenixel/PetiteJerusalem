import { auth } from "../../firebase/core";
import { activeHolidayTheme } from "../../composables/useHolidayTheme";
import { useAnnouncements } from "../../composables/useAnnouncements";
import { useHomeLayout, type HomeBlock } from "../../composables/useHomeLayout";
import { isNativeApp } from "../../composables/useNativeApp";
import { withMessages } from "../../i18n";
import { authService } from "../../services/authService";
import { loadParts, pagePart, type PagePart } from "../pageParts";

/**
 * The parts of the home page, each in its own chunk: they pull the times
 * engine (@hebcal/core), Firestore or the catalog of texts, which weigh more
 * than the whole first load and have nothing to do on the other pages.
 *
 * Loaded one by one after the page was drawn, each pushed down what was under
 * it as it arrived (a layout shift of 0.28 on a phone, up to 0.46 with an
 * account, measured in December 2026). The home route now waits for the parts
 * the reader is about to see (loadHomePage), then draws the page once, whole.
 *
 * Those of the dashboard also say more than the messages of the first load,
 * which come with them (withMessages).
 */
const zmanim = pagePart("ZmanimCard", () => import("../ZmanimCard.vue"));
const ongoing = pagePart("HomeOngoing", () => import("../HomeOngoing.vue"));
const occasions = pagePart("OccasionsBanner", () => import("../OccasionsBanner.vue"));
const sidourNow = pagePart("SidourNowCard", () => import("../SidourNowCard.vue"));
const moment = pagePart("HomeMomentCard", () => import("./HomeMomentCard.vue"));
const showcase = pagePart("HomeShowcase", () => import("./HomeShowcase.vue"));
const announcements = pagePart(
  "AnnouncementsBanner",
  () => import("../announcements/AnnouncementsBanner.vue"),
);
const parcours = pagePart(
  "ParcoursHub",
  withMessages(() => import("../parcours/home/ParcoursHub.vue")),
);
const lamp = pagePart(
  "HomeLamp",
  withMessages(() => import("../parcours/home/HomeLamp.vue")),
);
const shelf = pagePart(
  "HomeShelf",
  withMessages(() => import("../parcours/home/HomeShelf.vue")),
);
const hebrewDate = pagePart(
  "HomeHebrewDate",
  withMessages(() => import("../parcours/home/HomeHebrewDate.vue")),
);
const pinnedBooks = pagePart(
  "HomePinnedBooks",
  withMessages(() => import("../HomePinnedBooks.vue")),
);
const listening = pagePart(
  "HomeListeningResume",
  withMessages(() => import("../chiourim/HomeListeningResume.vue")),
);
const hanoukkia = pagePart("HanoukkiaLive", () => import("../holiday/HanoukkiaLive.vue"));

/** What is going on now: the moon, the 'Hanouka lighting, the 'Omer. */
export const HomeOngoing = ongoing.component;
export const ZmanimCard = zmanim.component;
/** The dates one has written in the calendar, the week they come. */
export const OccasionsBanner = occasions.component;
/** The way to the service whose time it is. */
export const SidourNowCard = sidourNow.component;
/** The site's showcase, for a visitor without an account. */
export const HomeMomentCard = moment.component;
export const HomeShowcase = showcase.component;
/** A word from the team: an ongoing incident, news not seen yet. */
export const AnnouncementsBanner = announcements.component;
/** Mon parcours: the day's deck, the lamp and the shelf. */
export const ParcoursHub = parcours.component;
export const HomeLamp = lamp.component;
export const HomeShelf = shelf.component;
export const HomeHebrewDate = hebrewDate.component;
export const HomePinnedBooks = pinnedBooks.component;
/** The audio courses to resume. */
export const HomeListeningResume = listening.component;
export const HanoukkiaLive = hanoukkia.component;

/** What each block of the dashboard needs; the others are in the first load. */
const BLOCK_PARTS: Partial<Record<HomeBlock, PagePart[]>> = {
  horaires: [ongoing, zmanim, sidourNow],
  volumes: [shelf],
  dates: [occasions],
  livres: [pinnedBooks],
  ecoute: [listening],
};

/** The key authService keeps the last known account under. */
const LAST_USER_KEY = "pj-last-user";

/**
 * Will the home page open on an account? Firebase's verdict once it is in,
 * the account the device remembers until then (see authService.onAuthChanged,
 * which serves the same one).
 */
export function accountExpected(): boolean {
  if (authService.isAuthResolved()) return auth.currentUser !== null;
  try {
    return localStorage.getItem(LAST_USER_KEY) !== null;
  } catch {
    return false;
  }
}

/** The parts the home page is about to draw, for this reader and this day. */
export function neededParts(dashboard: boolean): PagePart[] {
  const holiday = activeHolidayTheme.value?.id === "hanouka" ? [hanoukkia] : [];
  if (!dashboard) return [...holiday, announcements, moment, ongoing, zmanim, occasions, showcase];
  const blocks = useHomeLayout().layout.value.order.flatMap((block) => BLOCK_PARTS[block] ?? []);
  return [...holiday, announcements, parcours, lamp, hebrewDate, ...blocks];
}

/** Before the account is read: whether one is expected tells which page comes. */
const partsForThisReader = () => neededParts(isNativeApp || accountExpected());

/**
 * The wait of a reader who taps « Accueil » from another page. Nothing moves
 * on the screen meanwhile, and past half a second the tap seems lost: on a
 * slow network the page opens with what is there, and the rest comes in. Its
 * parts are usually there already (warmHomePage).
 */
const FROM_A_PAGE_WAIT_MS = 500;

/**
 * Everything the home page shows, loaded before it is drawn: the guard of its
 * routes. `fromAPage`: the reader is already in the app; otherwise the page is
 * the first one, over its prerendered copy, which can be read meanwhile.
 */
export function loadHomePage(fromAPage = false): Promise<void> {
  return loadParts(
    partsForThisReader(),
    [useAnnouncements().prepareHome()],
    fromAPage ? FROM_A_PAGE_WAIT_MS : undefined,
  );
}

/**
 * The parts of the home page, brought in while the reader is on another page:
 * about 50 kB in some thirty small files, which a slow network would make them
 * wait for at the tap. Not for those who asked their browser to save data.
 */
export function warmHomePage(): void {
  const { connection } = navigator as Navigator & { connection?: { saveData?: boolean } };
  if (connection?.saveData) return;
  for (const part of partsForThisReader()) part.warm().catch(() => {});
}
