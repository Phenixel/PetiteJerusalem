/**
 * The topics that gather the user messages reporting the same problem
 * (docs/feedback.md): reading them, and filing threads under one. Both are of
 * scope support:sort, which the owner ticks apart on the consent page.
 */
import { z } from "zod";
import { isThreadId } from "../feedbackView";
import { FilingRefused, TOPIC_TITLE_MAX, type FilingTarget } from "../topicSource";
import { defineTool, ToolInputError } from "./types";

/** At most this many threads are filed per call: a slip stays small. */
const FILE_MAX = 50;

export const listTopics = defineTool({
  name: "list_topics",
  title: "List the topics of the user messages",
  description:
    "Lists the topics the team files the user messages under, one per problem or request, open ones " +
    "first and those that touch the most people on top: id, title, when it was solved (closedAt), " +
    "whether someone reported it again since (reportedAgain), how " +
    "many threads and how many distinct people. list_feedback gives each thread's topicId.",
  scope: "support:sort",
  readOnly: true,
  input: {},
  async run(_args, { topics }) {
    return { topics: await topics.list() };
  },
});

export const classifyFeedback = defineTool({
  name: "classify_feedback",
  title: "File user messages under a topic",
  description:
    "Files one or several threads under a topic of the back office, so that the team sees how many " +
    "people report the same problem. Give topicId for an existing topic (list_topics), or newTopic to " +
    "name one: a topic of that title is reused if there is one. With neither, the threads leave their " +
    "topic. Nothing is sent to anyone, and the status of the threads does not change.",
  scope: "support:sort",
  readOnly: false,
  input: {
    threadIds: z
      .array(z.string())
      .min(1)
      .max(FILE_MAX)
      .describe(`The thread ids, as list_feedback returns them (${FILE_MAX} at most).`),
    topicId: z.string().optional().describe("An existing topic, as list_topics returns it."),
    newTopic: z
      .string()
      .min(1)
      .max(TOPIC_TITLE_MAX)
      .optional()
      .describe("The problem in a few words, in French, as the back office shows it."),
  },
  async run({ threadIds, topicId, newTopic }, { filing }) {
    const ids = [...new Set(threadIds)];
    const wrong = [...ids, ...(topicId ? [topicId] : [])].filter((id) => !isThreadId(id));
    if (wrong.length) throw new ToolInputError(`Not an id: ${wrong.join(", ")}`);
    if (topicId && newTopic) throw new ToolInputError("Give topicId or newTopic, not both.");
    if (newTopic !== undefined && !newTopic.trim()) throw new ToolInputError("newTopic is empty.");
    const target: FilingTarget = topicId ? { topicId } : newTopic ? { title: newTopic } : null;
    try {
      return { filed: ids, ...(await filing.file(ids, target)) };
    } catch (error) {
      if (error instanceof FilingRefused) throw new ToolInputError(error.message);
      throw error;
    }
  },
});
