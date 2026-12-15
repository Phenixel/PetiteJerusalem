/** The home page in each of its languages: « home », « home-en », « home-he ». */
export function isHomeRouteName(name: unknown): boolean {
  return /^home(-|$)/.test(String(name ?? ""));
}
