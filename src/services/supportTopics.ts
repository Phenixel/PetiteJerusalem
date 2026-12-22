/**
 * The topics of the user messages: one problem, however many people report
 * it. The team files each thread under one (`topicId`), by hand or through
 * the assistant (docs/feedback.md), and reads here which problems touch the
 * most people. Pure, tested in src/__tests__/supportTopics.test.ts.
 */
import { millisOf, type AdminSupportThread } from "./support";

export const TOPIC_TITLE_MAX = 120;

export interface SupportTopic {
  id: string;
  title: string;
  createdAt: number;
  /** When the team marked it solved; null while it is open. */
  closedAt: number | null;
}

export interface TopicSummary {
  topic: SupportTopic;
  /** Its threads, the most recently active first. */
  threads: AdminSupportThread[];
  /** Distinct people: the same person writing five times counts once. */
  people: number;
  /** Those that still wait for the team. */
  waiting: AdminSupportThread[];
  lastAt: number;
  /** Someone reported it again after it was marked solved. */
  cameBack: boolean;
}

export function parseTopic(id: string, doc: Record<string, unknown>): SupportTopic {
  return {
    id,
    title: typeof doc.title === "string" ? doc.title : "",
    createdAt: millisOf(doc.createdAt),
    closedAt: millisOf(doc.closedAt) || null,
  };
}

/** Same title, whatever its capitals and spaces: one problem, one topic. */
export function sameTitle(a: string, b: string): boolean {
  const flat = (title: string) => title.trim().replace(/\s+/g, " ").toLocaleLowerCase("fr");
  return flat(a) === flat(b);
}

/**
 * What a message says, without what the app wrote for the person: an error
 * reported from a text opens with the passage, its quote and its link
 * (ReadingSelectionMenu.vue), which fill the line and hide the complaint.
 */
export function threadGist(thread: Pick<AdminSupportThread, "messages">): {
  place: string;
  text: string;
} {
  const first = thread.messages[0]?.text ?? "";
  const [head, ...rest] = first.split("\n\n");
  const lines = head.split("\n");
  const prefilled = lines.length >= 2 && /https?:\/\/\S+$/.test(lines[lines.length - 1].trim());
  if (!prefilled) return { place: "", text: first.replace(/\s+/g, " ").trim() };
  return {
    place: lines[0].replace(/^[^:]{1,20}:\s*/, "").trim(),
    text: rest.join(" ").replace(/\s+/g, " ").trim(),
  };
}

const isWaiting = (th: AdminSupportThread) => th.status === "new" || th.status === "in_progress";

/** A topic is over once solved, unless someone reported it again since. */
export const isOver = (summary: TopicSummary) => !!summary.topic.closedAt && !summary.cameBack;

/**
 * Every topic with what it gathers: the open ones first, those that touch the
 * most people on top, then the solved ones.
 */
export function summarizeTopics(
  topics: SupportTopic[],
  threads: AdminSupportThread[],
): TopicSummary[] {
  return topics
    .map((topic) => {
      const own = threads
        .filter((th) => th.topicId === topic.id)
        .sort((a, b) => b.updatedAt - a.updatedAt);
      return {
        topic,
        threads: own,
        people: new Set(own.map((th) => th.personKey)).size,
        waiting: own.filter(isWaiting),
        lastAt: Math.max(topic.createdAt, ...own.map((th) => th.createdAt)),
        cameBack: !!topic.closedAt && own.some((th) => th.createdAt > topic.closedAt!),
      };
    })
    .sort(
      (a, b) => Number(isOver(a)) - Number(isOver(b)) || b.people - a.people || b.lastAt - a.lastAt,
    );
}

/** The threads filed nowhere, or under a topic since deleted; latest first. */
export function unfiledThreads(
  topics: SupportTopic[],
  threads: AdminSupportThread[],
): AdminSupportThread[] {
  const known = new Set(topics.map((topic) => topic.id));
  return threads
    .filter((th) => !th.topicId || !known.has(th.topicId))
    .sort((a, b) => b.createdAt - a.createdAt);
}
