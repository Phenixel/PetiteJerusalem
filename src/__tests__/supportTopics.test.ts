import { describe, expect, it } from "vitest";
import { parseAdminThread } from "../services/support";
import {
  isOver,
  parseTopic,
  summarizeTopics,
  sameTitle,
  threadGist,
  unfiledThreads,
} from "../services/supportTopics";

import { topicSummaries } from "../../scripts/lib/backoffice.mjs";

/** The user messages gathered by problem (docs/feedback.md). */

const day = (n: number) => new Date(Date.UTC(2026, 11, n));

const thread = (id: string, fields: Record<string, unknown>) =>
  parseAdminThread(id, {
    kind: "error",
    status: "new",
    messages: [{ from: "user", text: id, at: day(1) }],
    createdAt: day(1),
    updatedAt: day(1),
    ...fields,
  });

const topics = [
  parseTopic("vowels", { title: "Voyelles", createdAt: day(1), closedAt: null }),
  parseTopic("dark", { title: "Mode sombre", createdAt: day(1), closedAt: null }),
  parseTopic("crash", { title: "Plantage", createdAt: day(1), closedAt: day(5) }),
  parseTopic("widget", { title: "Widget", createdAt: day(1), closedAt: day(5) }),
];
const threads = [
  thread("a", { topicId: "dark", uid: "sarah" }),
  thread("b", { topicId: "dark", uid: "sarah" }),
  thread("c", { topicId: "dark", uid: "sarah", status: "answered" }),
  thread("d", { topicId: "vowels", uid: "sarah" }),
  thread("e", { topicId: "vowels", guestKeyHash: "phone" }),
  thread("f", { topicId: "crash", status: "done", createdAt: day(4) }),
  thread("g", { topicId: "widget", createdAt: day(9) }),
  thread("h", { topicId: "deleted-topic" }),
  thread("i", { createdAt: day(3) }),
];

describe("topics", () => {
  const summaries = summarizeTopics(topics, threads);

  it("puts first what touches the most people, not what makes the most messages", () => {
    expect(
      summaries.map((s) => [s.topic.id, s.people, s.threads.length, s.waiting.length]),
    ).toEqual([
      ["vowels", 2, 2, 2],
      ["widget", 1, 1, 1],
      ["dark", 1, 3, 2],
      ["crash", 1, 1, 0],
    ]);
  });

  it("brings back a solved topic reported again since", () => {
    const byId = Object.fromEntries(summaries.map((s) => [s.topic.id, s]));
    expect([byId.widget.cameBack, isOver(byId.widget)]).toEqual([true, false]);
    expect([byId.crash.cameBack, isOver(byId.crash)]).toEqual([false, true]);
  });

  it("knows a topic by its title, whatever its capitals and spaces", () => {
    expect(sameTitle(" Mode  sombre", "mode Sombre")).toBe(true);
    expect(sameTitle("Mode sombre", "Mode clair")).toBe(false);
  });

  it("are listed by the CLI as by the page", () => {
    const listed = topicSummaries(
      topics.map((topic) => ({ ...topic, closedAt: topic.closedAt ?? 0 })),
      threads.map((th) => ({ ...th, topicId: th.topicId ?? "", contact: th.personKey, uid: "" })),
    );
    expect(listed.map((s) => [s.id, s.people, s.threadIds.length, s.closed, s.cameBack])).toEqual(
      summaries.map((s) => [s.topic.id, s.people, s.threads.length, isOver(s), s.cameBack]),
    );
  });

  it("leaves to file what has no topic, or a deleted one", () => {
    expect(unfiledThreads(topics, threads).map((th) => th.id)).toEqual(["i", "h"]);
  });
});

describe("the gist of a message", () => {
  const gist = (text: string) => threadGist({ messages: [{ from: "user", text, at: 0 }] });

  it("sets aside the passage the app wrote, and keeps the complaint", () => {
    expect(
      gist(
        "Passage : Vayeshev · 2e montée · verset 7\nTexte : « וַיִּרְא֥וּ »\nLien : https://petite-jerusalem.fr/bibliotheque/tanakh/vayeshev?verset=17\n\nce n'est pas le bon\noto",
      ),
    ).toEqual({ place: "Vayeshev · 2e montée · verset 7", text: "ce n'est pas le bon oto" });
  });

  it("leaves a message written by hand whole, with its paragraphs and links", () => {
    expect(gist("Bonjour,\n\nvoir https://example.com merci")).toEqual({
      place: "",
      text: "Bonjour, voir https://example.com merci",
    });
  });
});
