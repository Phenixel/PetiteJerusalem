/**
 * Replacements in a file Capacitor generates, for scripts/setup-android.mjs
 * and scripts/setup-ios.mjs.
 *
 * `String.replace` says nothing when it finds nothing: the day a Capacitor
 * update rewords its template, the permission, the plugin or the minification
 * it carried is simply missing from the app that goes to the stores. Here, a
 * replacement that changes nothing stops the build.
 */

/**
 * @param {string} script the name to print in front of the error
 * @param {string} template where the original template is, to compare with
 * @returns {(text: string, pattern: string | RegExp, replacement: any, what: string) => string}
 */
export function replacer(script, template) {
  return (text, pattern, replacement, what) => {
    const next = text.replace(pattern, replacement);
    if (next === text) {
      console.error(
        `${script}: « ${what} » could not be applied, the Capacitor template has changed.\n` +
          `  Compare with ${template} and update this script.`,
      );
      process.exit(1);
    }
    return next;
  };
}
