import bundledTexts from "../datas/bundledTexts.json";

/**
 * The text files the native binary carries (src/datas/bundledTexts.json, both
 * families): readable offline from the installation, nothing to download
 * (the Tehilim, the Sidour and the brakhot, the Talmud chapter split).
 * scripts/prune-native-bundle.mjs keeps the same list in the bundle.
 */
export const BUNDLED_TEXT_PATHS: ReadonlySet<string> = new Set([
  ...bundledTexts.authoritative,
  ...bundledTexts.revalidated,
]);
