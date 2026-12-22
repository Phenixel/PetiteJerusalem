import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

/**
 * The names of people on the home page and in the site's banner stay out of
 * the session replays (`data-ph-mask`, REPLAY_MASK_SELECTOR): the reader's
 * own, and those of the dates they keep, often a relative who has died. A tap
 * sends the text of what was touched: `ph-sensitive` keeps it back.
 */
describe("the names of people are masked in the session replays", () => {
  it.each([
    ["src/components/OccasionsBanner.vue", "entry.occasion.name"],
    ["src/components/NavbarComponents.vue", "username"],
    ["src/views/HomeView.vue", "firstName"],
  ])("%s, {{ %s }}", (file, value) => {
    const source = readFileSync(file, "utf8");
    const shown = [...source.matchAll(new RegExp(`<([^<>]*)>\\s*\\{\\{ ${value} \\}\\}`, "g"))];
    expect(shown.length).toBeGreaterThan(0);
    for (const { 1: tag, index } of shown) {
      expect(tag).toContain("data-ph-mask");
      const before = source.slice(0, index);
      const link = before.slice(before.lastIndexOf("<RouterLink"));
      if (link.startsWith("<RouterLink") && !link.includes("</RouterLink>"))
        expect(link).toContain("ph-sensitive");
    }
  });
});
