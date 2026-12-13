import { readonly, ref, type Ref } from "vue";
import { registerPlugin, type PluginListenerHandle } from "@capacitor/core";
import { appPlatform, isNativeApp } from "@/config/platform";

/**
 * The side rail: where the tabs stand when the system keeps a vertical bar.
 *
 * On a foldable iPhone, in most poses, iOS stands the camera, the clock and
 * the status icons in a bar along one side of the screen instead of across
 * the top, and native apps move their tab bar into it. The app does the
 * same: the tabs leave the bottom of the screen and stand in that column
 * (BottomTabBar.vue, docs/design.md "The side rail").
 *
 * The width of the column is a safe area inset the page reads by itself
 * (`--safe-left`, `--safe-right`). What the page cannot know is what an inset
 * is for, and a landscape notch or an Android cutout must not turn into a
 * rail: the native side says which side holds a bar, or none
 * (native/ios/App/PjLayoutPlugin.swift). Nowhere else is there a rail.
 */
export type SideRail = "left" | "right";

interface PjLayoutBridge {
  getVerticalBarEdge(): Promise<{ edge: string }>;
  addListener(
    event: "verticalBarEdgeChange",
    listener: (state: { edge: string }) => void,
  ): Promise<PluginListenerHandle> & PluginListenerHandle;
}

const sideRail = ref<SideRail | null>(null);
let started = false;

/** What the native side answered, as the page keeps it. */
export function sideRailFrom(edge: unknown): SideRail | null {
  return edge === "left" || edge === "right" ? edge : null;
}

/**
 * Publishes the side on the document, where the style sheet reads it
 * (`:root[data-side-rail]` in main.css reserves the column and frees the
 * bottom of the screen).
 */
export function applySideRail(edge: unknown): void {
  const side = sideRailFrom(edge);
  sideRail.value = side;
  if (typeof document === "undefined") return;
  if (side) document.documentElement.dataset.sideRail = side;
  else delete document.documentElement.dataset.sideRail;
}

/**
 * Asks once, then follows the changes (the phone is opened, closed, turned).
 * Only the iOS app has a bridge to ask; a version of the app older than the
 * bridge, or an iPhone that never stands a bar, answers nothing and the tabs
 * stay at the bottom.
 */
export function startSideRail(): void {
  if (started || !isNativeApp || appPlatform !== "ios") return;
  started = true;
  const bridge = registerPlugin<PjLayoutBridge>("PjLayout");
  void bridge.addListener("verticalBarEdgeChange", (state) => applySideRail(state.edge));
  bridge
    .getVerticalBarEdge()
    .then((state) => applySideRail(state.edge))
    .catch(() => {
      // The installed app is older than the bridge: no rail.
    });
}

export function useSideRail(): { sideRail: Readonly<Ref<SideRail | null>> } {
  return { sideRail: readonly(sideRail) };
}
