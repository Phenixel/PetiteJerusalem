/**
 * The arrows of the reader point where the reading goes. In Hebrew the page
 * runs from right to left: « back » and « next » kept their left to right
 * drawing there, each pointing at its own word.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";

const SRC = resolve(__dirname, "..");
const FOLDERS = ["views/TextReading", "views/Library", "views/Zmanim", "components/studyDesk"];
const FILES = ["views/SidourPage.vue", "views/StudyPage.vue", "components/ReadingNav.vue"];

function vueFiles(folder: string): string[] {
  return readdirSync(join(SRC, folder), { recursive: true })
    .map(String)
    .filter((name) => name.endsWith(".vue"))
    .map((name) => join(folder, name));
}

const files = [...FOLDERS.flatMap(vueFiles), ...FILES];

describe("arrows in Hebrew", () => {
  it.each(files)("%s turns its arrows round", (file) => {
    const icons = readFileSync(join(SRC, file), "utf8").match(/<AppIcon\b[^>]*>/g) ?? [];
    const arrows = icons.filter((icon) => /(chevron|arrow)-(left|right)/.test(icon));
    expect(arrows.filter((icon) => !icon.includes("rtl:rotate-180"))).toEqual([]);
  });
});
