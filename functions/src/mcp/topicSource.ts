/**
 * The MCP tools' doors into the topics of the user messages,
 * `supportTopics/{id}` (docs/feedback.md): reading them, and filing threads
 * under one. Filing writes a thread's `topicId` and nothing else: neither its
 * status nor its messages, and nobody is notified.
 */
import { FieldValue, type Firestore } from "firebase-admin/firestore";
import { millisOf } from "../support";
import type { SupportRow } from "./feedbackView";

export const TOPIC_TITLE_MAX = 120;

export interface TopicView {
  id: string;
  title: string;
  /** When the team marked it solved, or null while it is open. */
  closedAt: string | null;
  /** Someone reported it again after it was marked solved. */
  reportedAgain: boolean;
  threadCount: number;
  /** Distinct people, as far as the team can tell. */
  people: number;
}

export interface TopicSource {
  list(): Promise<TopicView[]>;
}

export type FilingTarget = { topicId: string } | { title: string } | null;

export interface TopicFiling {
  /**
   * Files threads under an existing topic, under the one of that title
   * (created when there is none), or takes them out (null). Throws
   * FilingRefused, and files nothing, when a thread or the topic is missing.
   */
  file(
    threadIds: string[],
    target: FilingTarget,
  ): Promise<{ topicId: string | null; created: boolean }>;
}

export class FilingRefused extends Error {}

const TOPICS = "supportTopics";
const THREADS = "support";

const str = (value: unknown) => (typeof value === "string" ? value : "");

/** Who wrote a thread, only to count people: never handed to the assistant. */
const personKey = ({ id, data }: SupportRow) =>
  str(data.uid) || str(data.guestKeyHash) || str(data.contact) || id;

/** Same title, whatever its capitals and spaces. */
const sameTitle = (a: string, b: string) => {
  const flat = (title: string) => title.trim().replace(/\s+/g, " ").toLocaleLowerCase("fr");
  return flat(a) === flat(b);
};

/** Solved, and not reported again since. */
const isOver = (topic: TopicView) => !!topic.closedAt && !topic.reportedAgain;

export function topicViews(topics: SupportRow[], threads: SupportRow[]): TopicView[] {
  return topics
    .map(({ id, data }) => {
      const own = threads.filter((thread) => thread.data.topicId === id);
      const closed = millisOf(data.closedAt);
      return {
        id,
        title: str(data.title),
        closedAt: closed > 0 ? new Date(closed).toISOString() : null,
        reportedAgain: closed > 0 && own.some((th) => millisOf(th.data.createdAt) > closed),
        threadCount: own.length,
        people: new Set(own.map(personKey)).size,
      };
    })
    .sort((a, b) => Number(isOver(a)) - Number(isOver(b)) || b.people - a.people);
}

export function firestoreTopicSource(db: Firestore): TopicSource {
  return {
    async list() {
      const [topics, threads] = await Promise.all([
        db.collection(TOPICS).get(),
        db
          .collection(THREADS)
          .select("topicId", "uid", "guestKeyHash", "contact", "createdAt")
          .get(),
      ]);
      const rows = (docs: typeof topics.docs) => docs.map((d) => ({ id: d.id, data: d.data() }));
      return topicViews(rows(topics.docs), rows(threads.docs));
    },
  };
}

export function firestoreTopicFiling(db: Firestore): TopicFiling {
  return {
    file: (threadIds, target) =>
      db.runTransaction(async (tx) => {
        const refs = threadIds.map((id) => db.collection(THREADS).doc(id));
        const threads = await tx.getAll(...refs);
        const missing = threads.filter((snap) => !snap.exists).map((snap) => snap.id);
        if (missing.length) throw new FilingRefused(`No thread with id ${missing.join(", ")}.`);

        let topicId: string | null = null;
        let created = false;
        if (target && "topicId" in target) {
          const topic = await tx.get(db.collection(TOPICS).doc(target.topicId));
          if (!topic.exists) throw new FilingRefused(`No topic with id ${target.topicId}.`);
          topicId = topic.id;
        } else if (target) {
          const topics = await tx.get(db.collection(TOPICS));
          const known = topics.docs.find((d) => sameTitle(str(d.data().title), target.title));
          const ref = known?.ref ?? db.collection(TOPICS).doc();
          topicId = ref.id;
          created = !known;
          if (created) {
            // The same fields as createSupportTopic (src/services/adminService.ts).
            tx.set(ref, {
              title: target.title.trim(),
              createdAt: FieldValue.serverTimestamp(),
              closedAt: null,
            });
          }
        }
        for (const ref of refs) tx.update(ref, { topicId });
        return { topicId, created };
      }),
  };
}

/** The same doors over fixed lists, changed in place: the tests'. */
export function memoryTopics(
  topics: SupportRow[],
  threads: SupportRow[],
): TopicSource & TopicFiling {
  return {
    list: async () => topicViews(topics, threads),
    async file(threadIds, target) {
      const own = threadIds.map((id) => {
        const thread = threads.find((row) => row.id === id);
        if (!thread) throw new FilingRefused(`No thread with id ${id}.`);
        return thread;
      });
      let topicId: string | null = null;
      let created = false;
      if (target && "topicId" in target) {
        if (!topics.some((topic) => topic.id === target.topicId)) {
          throw new FilingRefused(`No topic with id ${target.topicId}.`);
        }
        topicId = target.topicId;
      } else if (target) {
        const known = topics.find((topic) => sameTitle(str(topic.data.title), target.title));
        topicId = known?.id ?? `topic${topics.length + 1}`;
        created = !known;
        if (created)
          topics.push({ id: topicId, data: { title: target.title.trim(), closedAt: null } });
      }
      for (const thread of own) thread.data = { ...thread.data, topicId };
      return { topicId, created };
    },
  };
}
