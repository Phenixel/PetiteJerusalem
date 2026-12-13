import { computed, ref, watch, type ComputedRef } from "vue";
import { registerPlugin, type PluginListenerHandle } from "@capacitor/core";
import { appPlatform, isNativeApp } from "@/config/platform";
import { i18n } from "@/i18n";
import { screenOrientation, sideBySide } from "./useSideBySide";

/**
 * The side rail: the tabs standing along one side of the screen instead of
 * lying at the bottom. Two reasons for it, in the app only.
 *
 * 1. The system keeps a vertical bar there. On a foldable iPhone, in most
 * poses, iOS stands the camera, the clock and the status icons in a bar along
 * one side of the screen instead of across the top, and native apps move
 * their tab bar into it. The app does the same: the tabs leave the bottom of
 * the screen and stand in that column (BottomTabBar.vue, docs/design.md "The
 * side rail").
 *
 * The width of the column is a safe area inset the page reads by itself
 * (`--safe-left`, `--safe-right`). What the page cannot know is what an inset
 * is for, and a landscape notch or an Android cutout must not turn into a
 * rail: the native side says which side holds a bar, or none
 * (native/ios/App/PjLayoutPlugin.swift).
 *
 * 2. The screen is held in landscape. Height is what it lacks, and a bar
 * stretched across the bottom takes some of it. In portrait the tabs stay at
 * the bottom. On which side they stand depends on the screen:
 *
 * - a large one (an open foldable, a tablet): where a line of the interface
 *   starts, on the left, on the right in Hebrew;
 * - a phone turned on its side, a closed foldable included: away from the
 *   camera, whose end of the screen changes with the way it was turned. On
 *   the right, then, or on the left when it is the camera that is there.
 *
 * The system's bar wins over the second reason.
 */
export type SideRail = "left" | "right";

interface PjLayoutBridge {
  getVerticalBarEdge(): Promise<{ edge: string }>;
  addListener(
    event: "verticalBarEdgeChange",
    listener: (state: { edge: string }) => void,
  ): Promise<PluginListenerHandle> & PluginListenerHandle;
}

/** The short side of the screen from which a device is a large one. */
export const LARGE_SCREEN_SHORT_SIDE = 600;

const systemRail = ref<SideRail | null>(null);
/**
 * May the app stand its own rail? On iOS, not before the system has answered,
 * and never on a device that keeps a bar of its own in some poses: turned,
 * its tabs would show on one side, then jump to the other.
 */
const ownRailAllowed = ref(false);
const largeScreen = ref(false);
/** The phone was turned so that its camera is at the right end of the screen. */
const cameraOnRight = ref(false);
let started = false;

/** The width of the window at the last measure. */
let measuredWidth = 0;

/**
 * Read on the screen first, not on the window: on Android the keyboard
 * shrinks the window, and the tabs would leave the rail while a field is
 * typed in. The window's width is `sideBySide`'s business: half of a shared
 * screen is not a wide one.
 *
 * The window counts too when it is the larger one: an open iPhone Duo goes on
 * giving its outer screen (466 x 678) for a window of 951 x 669. There, a
 * window that only loses height is the keyboard rising: the screen is still
 * the same one.
 */
function measureScreen(): void {
  const short = Math.max(
    Math.min(screen.width, screen.height),
    Math.min(window.innerWidth, window.innerHeight),
  );
  const sameWidth = window.innerWidth === measuredWidth;
  measuredWidth = window.innerWidth;
  largeScreen.value = short >= LARGE_SCREEN_SHORT_SIDE || (sameWidth && largeScreen.value);
  // Both webviews count the same way: "primary" is the top of the phone, and
  // its camera, on the left.
  cameraOnRight.value = screenOrientation()?.type === "landscape-secondary";
}

/**
 * The app on a large screen held in landscape: an open foldable, a tablet.
 * Never true on the site, which measures nothing (`startSideRail`).
 */
export const largeLandscape = computed(() => largeScreen.value && sideBySide.value);

/**
 * The app on a screen held in landscape that is not a large one: a phone
 * turned on its side, some 400 px high. Never true on the site.
 */
export const lowLandscape = computed(() => isNativeApp && sideBySide.value && !largeScreen.value);

/** The side of the screen where a line of the interface starts. */
export const lineStart = computed<SideRail>(() =>
  (i18n.global.locale as unknown as { value: string }).value === "he" ? "right" : "left",
);

const ownRail = computed<SideRail | null>(() => {
  if (!ownRailAllowed.value || !sideBySide.value) return null;
  if (largeScreen.value) return lineStart.value;
  return cameraOnRight.value ? "left" : "right";
});

const sideRail = computed(() => systemRail.value ?? ownRail.value);
const onSystemBar = computed(() => systemRail.value !== null);

/** Keeps a side written on the document, where the style sheet reads it. */
export function publishSide(
  name: "sideRail" | "studyVolet",
  source: ComputedRef<SideRail | null>,
): void {
  watch(
    source,
    (side) => {
      if (typeof document === "undefined") return;
      if (side) document.documentElement.dataset[name] = side;
      else delete document.documentElement.dataset[name];
    },
    { flush: "sync" },
  );
}
// `:root[data-side-rail]` in main.css reserves the column and frees the
// bottom of the screen.
publishSide("sideRail", sideRail);

/** What the native side answered, as the page keeps it. */
export function sideRailFrom(edge: unknown): SideRail | null {
  return edge === "left" || edge === "right" ? edge : null;
}

/** Takes in what the system says of its own bar. */
export function applySideRail(edge: unknown): void {
  systemRail.value = sideRailFrom(edge);
  if (systemRail.value) ownRailAllowed.value = false;
}

/**
 * Starts following the screen (the phone is opened, closed, turned), in the
 * app only. The iOS app also has a bridge to ask about the system's bar; a
 * version of the app older than the bridge has none to fear either.
 */
export function startSideRail(): void {
  if (started || !isNativeApp) return;
  started = true;
  measureScreen();
  window.addEventListener("resize", measureScreen);
  // Turned over, from one landscape to the other, the window keeps its size.
  screenOrientation()?.addEventListener?.("change", measureScreen);
  if (appPlatform !== "ios") {
    ownRailAllowed.value = true;
    return;
  }
  const bridge = registerPlugin<PjLayoutBridge>("PjLayout");
  void bridge.addListener("verticalBarEdgeChange", (state) => applySideRail(state.edge));
  bridge
    .getVerticalBarEdge()
    .then((state) => {
      ownRailAllowed.value = true;
      applySideRail(state.edge);
    })
    .catch(() => {
      // The installed app is older than the bridge: no bar of the system.
      ownRailAllowed.value = true;
    });
}

export function useSideRail(): {
  /** The side where the tabs stand, null when they lie at the bottom. */
  sideRail: ComputedRef<SideRail | null>;
  /** Is that column the system's, its clock and its camera at the top? */
  onSystemBar: ComputedRef<boolean>;
} {
  return { sideRail, onSystemBar };
}
