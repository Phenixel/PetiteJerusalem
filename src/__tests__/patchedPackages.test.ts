// @vitest-environment node
import { readdirSync, readFileSync } from "node:fs";
import { expect, it } from "vitest";

/**
 * A package we patch (patches/) is pinned to the version its patch was made
 * for: on another one, `npm ci` fails, or the patch applies in part. So
 * Dependabot must leave it alone; it is updated by hand, with its patch.
 */
const patched = readdirSync("patches").map((file) => {
  const [, name, version] = file.match(/^(.+)\+(\d[^+]*)\.patch$/)!;
  return { name: name.replace(/\+/g, "/"), version };
});

it.each(patched)("$name stays at $version, and Dependabot leaves it alone", ({ name, version }) => {
  const { dependencies, devDependencies } = JSON.parse(readFileSync("package.json", "utf8"));
  expect({ ...dependencies, ...devDependencies }[name]).toBe(version);
  // The first `ignore` is the one of the packages of the app (directory: /).
  const app = readFileSync(".github/dependabot.yml", "utf8").split("  - package-ecosystem:")[1];
  expect(app).toContain("directory: /\n");
  expect(app.split("ignore:")[1]).toContain(`- dependency-name: "${name}"\n`);
});
