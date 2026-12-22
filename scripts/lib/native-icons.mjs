import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";

/** The cream of the logo, under the icon in both appearances. */
const BACKGROUND = "#fff9f3";

/** The line to run by hand, printed when it failed. */
const commandOf = (platform) =>
  `npx capacitor-assets generate --${platform} --assetPath assets --iconBackgroundColor '${BACKGROUND}' --iconBackgroundColorDark '${BACKGROUND}'`;

/**
 * Launcher icons and splash screens, derived from assets/logo.png by
 * @capacitor/assets. The tool is a dev dependency with an exact version: `npx`
 * used to download whatever had been published that day, in the very run that
 * signs the app.
 *
 * Without them, the app goes out under Capacitor's default icon. In the CI
 * that stops the build; on a computer it is a warning, one can still work.
 *
 * @param {"android" | "ios"} platform
 * @param {string} root the root of the repository
 * @returns {boolean} true when the icons are there
 */
export function generateIcons(platform, root) {
  const bin = join(root, "node_modules/.bin/capacitor-assets");
  const args = commandOf(platform).split(" ").slice(2).map((arg) => arg.replaceAll("'", ""));
  const done = existsSync(bin) && spawnSync(bin, args, { cwd: root, stdio: "inherit" }).status === 0;
  if (done) {
    console.log(`setup-${platform}: icons and splash screens derived from assets/logo.png`);
    return true;
  }
  const message = `setup-${platform}: icons not generated, the app would carry Capacitor's own.\n  ${commandOf(platform)}`;
  if (process.env.CI) {
    console.error(message);
    process.exit(1);
  }
  console.warn(message);
  return false;
}
