import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * A crawler that finds a group naming it applies only that group and ignores
 * "User-agent: *" (RFC 9309, section 2.2.1). For a long time the named groups
 * of robots.txt (Bingbot, GPTBot, ClaudeBot...) only said "Allow: /", which
 * let those crawlers into /profile, /admin, /studio/ and the /app shell that
 * the "*" group closes. This test reads the file as a crawler does and checks
 * that every group closes the same paths.
 */
const robots = readFileSync(resolve(__dirname, "../../public/robots.txt"), "utf8");

type Group = { agents: string[]; disallow: string[] };

function parseGroups(text: string): Group[] {
  const groups: Group[] = [];
  let current: Group | null = null;
  let lastWasAgent = false;
  for (const raw of text.split("\n")) {
    const line = raw.replace(/#.*/, "").trim();
    if (!line) continue;
    const [field, ...rest] = line.split(":");
    const key = field.trim().toLowerCase();
    const value = rest.join(":").trim();
    if (key === "user-agent") {
      if (!current || !lastWasAgent) {
        current = { agents: [], disallow: [] };
        groups.push(current);
      }
      current.agents.push(value);
      lastWasAgent = true;
      continue;
    }
    lastWasAgent = false;
    if (key === "disallow" && current && value) current.disallow.push(value);
  }
  return groups;
}

describe("robots.txt", () => {
  const groups = parseGroups(robots);
  const star = groups.find((g) => g.agents.includes("*"));

  it("has a default group that closes the private paths", () => {
    expect(star?.disallow).toEqual(
      expect.arrayContaining(["/profile", "/session-management/", "/admin", "/studio/", "/app"]),
    );
  });

  it("closes the same paths in every named group", () => {
    for (const group of groups) {
      expect({ agents: group.agents, disallow: [...group.disallow].sort() }).toEqual({
        agents: group.agents,
        disallow: [...(star?.disallow ?? [])].sort(),
      });
    }
  });

  it("still names Bingbot and the AI crawlers", () => {
    const named = groups.flatMap((g) => g.agents);
    for (const agent of ["Bingbot", "GPTBot", "ClaudeBot", "Meta-ExternalAgent", "CCBot"]) {
      expect(named).toContain(agent);
    }
  });
});
