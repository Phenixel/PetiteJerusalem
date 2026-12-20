// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
  audioFormat,
  audioFromMessage,
  converse,
  EMPTY_STATE,
  parseCategories,
  parseEpisode,
  parseFfmpegDuration,
  downloadMax,
  fileDownloadPath,
  HOSTED_API_BASE,
  HOSTED_DOWNLOAD_MAX,
  SELF_HOSTED_DOWNLOAD_MAX,
  TEXTS,
  webhookSecret,
  type AudioRef,
  type AuthorContext,
  type ChatState,
  type Input,
  type Outcome,
  type Reply,
} from "../../functions/src/telegramFlow";
import { telegramLink, telegramWebhookSecret } from "../../scripts/lib/backoffice.mjs";

/**
 * The authors' Telegram bot (functions/src/telegram.ts, docs/telegram.md):
 * the conversation that leads from an audio file to a draft chiour. These
 * tests hold the flow, the queue, corrections, stale buttons, and the French
 * typography of everything the bot writes.
 */

const ctx: AuthorContext = {
  series: [
    { id: "rav-x--michna-berakhot", name: "Michna Berakhot", nextEpisode: 5 },
    { id: "rav-x--emouna", name: "Émouna", nextEpisode: 1 },
  ],
  categories: ["Michna", "Pessah"],
};

function audio(id: string, extra: Partial<AudioRef> = {}): AudioRef {
  return {
    fileId: `file-${id}`,
    fileUniqueId: `uniq-${id}`,
    kind: "voice",
    fileSize: 1_000_000,
    duration: 1500,
    mimeType: "audio/ogg",
    fileName: null,
    ...extra,
  };
}

/** Replays a sequence of inputs; returns the last outcome and every reply. */
function play(inputs: Input[], state: ChatState = EMPTY_STATE, context = ctx) {
  const replies: Reply[] = [];
  let last: Outcome = { state, replies: [] };
  const submitted: Outcome["submit"][] = [];
  for (const input of inputs) {
    last = converse(last.state, input, context);
    replies.push(...last.replies);
    if (last.submit) submitted.push(last.submit);
  }
  return { last, replies, submitted };
}

const text = (t: string): Input => ({ type: "text", text: t });
const button = (data: string): Input => ({ type: "button", data });
const voice = (id: string, extra?: Partial<AudioRef>): Input => ({
  type: "audio",
  audio: audio(id, extra),
});

describe("Telegram bot: the flow of a lesson", () => {
  it("leads from the audio to the draft to drop off, with an existing series and categories", () => {
    const { last, submitted, replies } = play([
      voice("a"),
      text("  Berakhot, chapitre 5  "),
      text("La prière et sa concentration."),
      button("serie:0"), // sorted by name: « Émouna » before « Michna Berakhot »
      button("episode:1"),
      button("cat:0"),
      text("Tefila"),
      button("cat:ok"),
      button("confirm:send"),
    ]);
    expect(submitted).toHaveLength(1);
    expect(submitted[0]).toMatchObject({
      name: "Berakhot, chapitre 5",
      description: "La prière et sa concentration.",
      serieId: "rav-x--emouna",
      newSerieName: null,
      episode: 1,
      categories: ["Michna", "Tefila"],
      audio: { fileId: "file-a" },
    });
    expect(last.state).toEqual({ draft: null, queue: [] });
    expect(replies.at(-1)?.text).toBe(TEXTS.sending);
  });

  it("suggests the next number in the chosen series", () => {
    const { last } = play([
      voice("a"),
      text("Titre"),
      button("description:skip"),
      button("serie:1"),
    ]);
    expect(last.state.draft?.step).toBe("episode");
    expect(last.replies[0].buttons?.[0][0]).toEqual({ text: "Épisode 5", data: "episode:5" });
  });

  it("creates a series from a typed name, and recognizes an existing one", () => {
    const created = play([voice("a"), text("Titre"), text("/passer"), text("Hilkhot Chabbat")]);
    expect(created.last.state.draft).toMatchObject({
      serieId: null,
      newSerieName: "Hilkhot Chabbat",
      step: "episode",
    });
    const known = play([voice("a"), text("Titre"), text("/passer"), text("michna berakhot")]);
    expect(known.last.state.draft).toMatchObject({
      serieId: "rav-x--michna-berakhot",
      newSerieName: null,
    });
  });

  it("skips the episode when the lesson has no series", () => {
    const { last, submitted } = play([
      voice("a"),
      text("Titre"),
      text("/passer"),
      button("serie:none"),
      button("cat:ok"),
      button("confirm:send"),
    ]);
    expect(submitted[0]).toMatchObject({ serieId: null, episode: null, categories: [] });
    expect(last.state.draft).toBeNull();
  });

  it("asks again for a title that is too long or an episode that is not a number", () => {
    const long = play([voice("a"), text("x".repeat(201))]);
    expect(long.last.state.draft?.step).toBe("title");
    const episode = play([
      voice("a"),
      text("Titre"),
      text("/passer"),
      button("serie:0"),
      text("cinq"),
    ]);
    expect(episode.last.state.draft?.step).toBe("episode");
    expect(episode.last.replies[0].text).toContain(TEXTS.badEpisode);
  });

  it("queues audios received along the way, and moves to the next after sending", () => {
    const { last, replies } = play([
      voice("a"),
      voice("b"),
      voice("b"), // the same file sent again: only once
      voice("c"),
      text("Premier"),
      text("/passer"),
      button("serie:none"),
      button("cat:ok"),
      button("confirm:send"),
    ]);
    expect(replies[1].text).toBe(TEXTS.queued(1));
    expect(replies[3].text).toBe(TEXTS.queued(2));
    expect(last.state.draft).toMatchObject({ step: "title", audio: { fileId: "file-b" } });
    expect(last.state.queue.map((a) => a.fileId)).toEqual(["file-c"]);
  });

  it("drops the current lesson with /annuler, and resumes the queue", () => {
    const { last } = play([voice("a"), voice("b"), text("Titre"), text("/annuler")]);
    expect(last.replies[0].text).toBe(TEXTS.cancelled("Titre"));
    expect(last.state.draft?.audio.fileId).toBe("file-b");
    expect(last.state.queue).toEqual([]);
  });

  it("corrects a single field from the summary, then goes back to it", () => {
    const upToConfirm: Input[] = [
      voice("a"),
      text("Tite"),
      text("/passer"),
      button("serie:none"),
      button("cat:ok"),
    ];
    const { last } = play([
      ...upToConfirm,
      button("confirm:edit"),
      button("edit:title"),
      text("Titre"),
    ]);
    expect(last.state.draft).toMatchObject({ step: "confirm", name: "Titre", editing: false });
    expect(last.replies[0].text).toContain("Titre : Titre");

    // A series picked while correcting asks for its number before the summary.
    const serie = play([
      ...upToConfirm,
      button("confirm:edit"),
      button("edit:serie"),
      button("serie:1"),
    ]);
    expect(serie.last.state.draft?.step).toBe("episode");
    const back = converse(serie.last.state, button("episode:5"), ctx);
    expect(back.state.draft).toMatchObject({ step: "confirm", episode: 5 });
  });

  it("ignores a button from a question already answered", () => {
    const { last } = play([
      voice("a"),
      text("Titre"),
      text("Une description"),
      button("description:skip"),
    ]);
    expect(last.stale).toBe(true);
    expect(last.state.draft?.step).toBe("serie");
    expect(last.state.draft?.description).toBe("Une description");
  });

  it("ticks and unticks a category in place", () => {
    const { last } = play([
      voice("a"),
      text("Titre"),
      text("/passer"),
      button("serie:none"),
      button("cat:1"),
    ]);
    expect(last.edit).toBe(true);
    expect(last.state.draft?.categories).toEqual(["Pessah"]);
    expect(last.replies[0].buttons?.[0][1].text).toBe("✓ Pessah");
    const again = converse(last.state, button("cat:1"), ctx);
    expect(again.state.draft?.categories).toEqual([]);
  });

  it("asks for an audio while no lesson is under way", () => {
    expect(converse(EMPTY_STATE, text("Bonjour"), ctx).replies[0].text).toBe(TEXTS.idle);
    expect(converse(EMPTY_STATE, text("/aide"), ctx).replies[0].text).toBe(TEXTS.help);
    expect(converse(EMPTY_STATE, button("confirm:send"), ctx).stale).toBe(true);
  });
});

describe("Telegram bot: received files", () => {
  it("takes a voice message, an audio file, or an audio document", () => {
    const file = { file_id: "f", file_unique_id: "u", file_size: 1000 };
    expect(
      audioFromMessage(
        { voice: { ...file, duration: 30, mime_type: "audio/ogg" } },
        HOSTED_DOWNLOAD_MAX,
      ),
    ).toEqual({
      audio: expect.objectContaining({ kind: "voice", duration: 30 }),
    });
    expect(
      audioFromMessage({ audio: { ...file, file_name: "cours.mp3" } }, HOSTED_DOWNLOAD_MAX),
    ).toEqual({
      audio: expect.objectContaining({ kind: "audio", fileName: "cours.mp3" }),
    });
    // A forwarded WhatsApp voice note: an .opus document with no audio type declared.
    expect(
      audioFromMessage(
        {
          document: { ...file, file_name: "PTT-2026.opus", mime_type: "application/octet-stream" },
        },
        HOSTED_DOWNLOAD_MAX,
      ),
    ).toEqual({ audio: expect.objectContaining({ kind: "document" }) });
  });

  it("refuses what is not audio, videos, and what Telegram will not let a bot download", () => {
    const file = { file_id: "f", file_unique_id: "u" };
    expect(
      audioFromMessage(
        {
          document: { ...file, file_name: "notes.pdf", mime_type: "application/pdf" },
        },
        HOSTED_DOWNLOAD_MAX,
      ),
    ).toEqual({
      error: "notAudio",
    });
    expect(audioFromMessage({ video: {} }, HOSTED_DOWNLOAD_MAX)).toEqual({ error: "video" });
    const hour = { audio: { ...file, file_size: 60 * 1024 * 1024 } }; // a one-hour mp3
    expect(audioFromMessage(hour, HOSTED_DOWNLOAD_MAX)).toEqual({
      error: "tooBig",
      sizeMb: "60",
      maxMb: "20",
    });
    expect(audioFromMessage(hour, SELF_HOSTED_DOWNLOAD_MAX)).toEqual({
      audio: expect.objectContaining({ fileSize: 60 * 1024 * 1024 }),
    });
    expect(
      audioFromMessage(
        { audio: { ...file, file_size: SELF_HOSTED_DOWNLOAD_MAX + 1 } },
        SELF_HOSTED_DOWNLOAD_MAX,
      ),
    ).toEqual({ error: "tooBig", sizeMb: "200", maxMb: "200" });
    expect(audioFromMessage({ text: "Bonjour" }, HOSTED_DOWNLOAD_MAX)).toBeNull();
  });

  it("receives up to 20 MB through Telegram's servers, up to the studio's 200 MB through ours", () => {
    expect(downloadMax(HOSTED_API_BASE)).toBe(HOSTED_DOWNLOAD_MAX);
    expect(downloadMax("https://bot-api.example.fr")).toBe(SELF_HOSTED_DOWNLOAD_MAX);
  });

  it("finds a file under the bot's directory, whichever server described it", () => {
    const token = "123:ABC";
    // Telegram's servers: relative to the bot.
    expect(fileDownloadPath("voice/file_1.oga", token)).toBe("voice/file_1.oga");
    // Our server (--local): the absolute path on its disk.
    expect(fileDownloadPath(`/var/lib/telegram-bot-api/${token}/documents/file_2.mp3`, token)).toBe(
      "documents/file_2.mp3",
    );
    expect(() => fileDownloadPath("/etc/passwd", token)).toThrow();
  });

  it("converts to mp3 what the app cannot play everywhere, keeps mp3, m4a and aac", () => {
    expect(audioFormat({ mimeType: "audio/ogg", fileName: null }, "voice/file_1.oga")).toEqual({
      source: "oga",
      target: "mp3",
      transcode: true,
    });
    expect(audioFormat({ mimeType: "audio/mpeg", fileName: "a.mp3" }, "music/file_2.mp3")).toEqual({
      source: "mp3",
      target: "mp3",
      transcode: false,
    });
    expect(
      audioFormat({ mimeType: "audio/x-m4a", fileName: null }, "documents/file_3"),
    ).toMatchObject({
      target: "m4a",
      transcode: false,
    });
    expect(
      audioFormat({ mimeType: null, fileName: "cours.wav" }, "documents/file_4.wav"),
    ).toMatchObject({
      target: "mp3",
      transcode: true,
    });
  });

  it("reads the duration ffmpeg reports", () => {
    expect(parseFfmpegDuration("  Duration: 01:02:03.50, start: 0.000000, bitrate: 32 kb/s")).toBe(
      3724,
    );
    expect(parseFfmpegDuration("rien")).toBeNull();
  });

  it("reads typed categories and episodes", () => {
    expect(parseCategories("Michna, Pessah ;  Hilkhot  Chabbat,,")).toEqual([
      "Michna",
      "Pessah",
      "Hilkhot Chabbat",
    ]);
    expect(parseEpisode("12")).toBe(12);
    expect(parseEpisode("épisode 3")).toBe(3);
    expect(parseEpisode("0")).toBeNull();
    expect(parseEpisode("trois")).toBeNull();
  });
});

describe("Telegram bot: the link and the webhook", () => {
  it("derives the webhook secret the same way in the script and the function", () => {
    expect(telegramWebhookSecret("123:ABC")).toBe(webhookSecret("123:ABC"));
    // Telegram only accepts A-Z, a-z, 0-9, _ and -, 256 characters at most.
    expect(webhookSecret("123:ABC")).toMatch(/^[A-Za-z0-9_-]{1,256}$/);
  });

  it("fits the studio token in Telegram's /start parameter", () => {
    const token = "a".repeat(64); // generateStudioToken: 32 bytes in hex
    const link = telegramLink("PetiteJerusalemBot", token);
    expect(link).toBe(`https://t.me/PetiteJerusalemBot?start=${token}`);
    expect(new URL(link).searchParams.get("start")).toMatch(/^[A-Za-z0-9_-]{1,64}$/);
  });
});

describe("Telegram bot: typography of what it writes", () => {
  /** Everything the bot can write, along a path that goes everywhere. */
  function everything(): string[] {
    const fixed = Object.values(TEXTS).flatMap((t) =>
      typeof t === "string"
        ? [t]
        : [
            (t as (...a: unknown[]) => string)("Rav X", audio("z")),
            (t as (...a: unknown[]) => string)(2),
          ].filter((v): v is string => typeof v === "string"),
    );
    const { replies } = play([
      voice("a"),
      voice("b"),
      text("Titre"),
      text("Description"),
      text("Nouvelle"),
      text("3"),
      text("Michna"),
      button("cat:ok"),
      button("confirm:edit"),
      button("edit:back"),
      button("confirm:send"),
    ]);
    const empty = play([voice("a"), text("Titre"), text("/passer")], EMPTY_STATE, {
      series: [],
      categories: [],
    });
    return [
      ...fixed,
      ...[...replies, ...empty.replies].flatMap((r) => [
        r.text,
        ...(r.buttons ?? []).flat().map((b) => b.text),
      ]),
    ];
  }

  it("has no breaking space before double punctuation, nor inside quotes", () => {
    const offenders = everything().filter((t) => / [!?;:»]/.test(t) || t.includes("« "));
    expect(offenders).toEqual([]);
  });

  it("carries no long dash", () => {
    // Written as escapes, as in typography.test.ts: in clear, they would make it fail.
    const longDash = new RegExp("[\\u2013\\u2014]");
    expect(everything().filter((t) => longDash.test(t))).toEqual([]);
  });
});
