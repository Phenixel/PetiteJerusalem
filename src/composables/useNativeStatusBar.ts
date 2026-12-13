import { watchEffect, type Ref } from "vue";
import { StatusBar, Style } from "@capacitor/status-bar";
import { isNativeApp } from "./useNativeApp";
import { useDarkMode } from "./useColorScheme";

// Doit rester synchronisé avec les fonds de src/assets/main.css :
// --color-bg-beige (body clair) et le gray-900 du body sombre.
const LIGHT_BG = "#fff9f3";
const DARK_BG = "#111827";
// The page of the bookmarks, dark in both modes (BookmarksPage.vue).
const FULL_PAGE_BG = "#16120e";

/**
 * Native app: the Android system bar takes the app's background (time and
 * icons stay visible), instead of the default white strip that gives the
 * webview away. Follows the dark mode live, and a page that takes the whole
 * screen (`fullPage`, meta.fullPage), whose background is always dark.
 */
export function useNativeStatusBar(fullPage: Ref<boolean>) {
  if (!isNativeApp) return;
  const { isDark } = useDarkMode();
  watchEffect(() => {
    const dark = isDark.value || fullPage.value;
    const color = fullPage.value ? FULL_PAGE_BG : dark ? DARK_BG : LIGHT_BG;
    // Style.Light = dark icons on a light background, Style.Dark = the reverse.
    StatusBar.setStyle({ style: dark ? Style.Dark : Style.Light }).catch(() => {});
    StatusBar.setBackgroundColor({ color }).catch(() => {});
  });
}
