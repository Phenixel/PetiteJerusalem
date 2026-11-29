# The authors' Telegram bot

For an author who finds the studio daunting: they send the audio of their
lesson to a Telegram bot, answer a few questions, and the lesson lands in the
back office as a draft, exactly as if they had dropped it off through their
studio link. The team reviews and publishes it like the others (« À
traiter », `chiour:liste --filtre brouillons`).

Telegram rather than WhatsApp: a Telegram bot is free, takes two minutes to
create and receives files directly; a WhatsApp bot goes through the WhatsApp
Business API (dedicated number, account approved by Meta).

## What the author goes through

1. They open the link the team sent them
   (`https://t.me/<bot>?start=<token>`); Telegram opens the chat, they tap
   "Start". The bot greets them by name: they are linked.
2. They send the audio: a voice message recorded in Telegram, an audio file
   (mp3, m4a, wav...), or a forwarded WhatsApp voice note.
3. The bot asks, one question after the other:
   - the **title** (required);
   - a **description** (« Passer » button to skip);
   - the **series**: their series as buttons, « Nouvelle série » or « Pas
     de série » (a typed name picks the series with that name, or creates
     one);
   - the **episode number**, when the lesson is in a series: the next one is
     offered as a button;
   - **categories**: theirs as buttons to tick, or typed, separated by
     commas.
4. They see the summary: « Envoyer », « Corriger » (a single field, then
   back to the summary) or « Annuler ».
5. A few seconds later: « Le cours est bien arrivé. L'équipe le relira, puis
   il paraîtra dans l'app. »

Several audios sent at once wait their turn: the bot takes them one after
the other. `/annuler` drops the current lesson, `/passer` skips an optional
question, `/aide` explains how it works. The level is not asked: the team
sets it when reviewing if needed.

What the bot writes is in French (`TEXTS` and `BUTTONS` in
`functions/src/telegramFlow.ts`): the authors are French speakers, like the
studio's audience.

## Setup (once)

In this order. The secret must exist in **both** Firebase projects
**before** the pull request is merged: `telegramWebhook` and
`onTelegramSubmission` require it, and without it `firebase deploy --only
functions` fails. Every merge into `main` deploys the functions to staging
(`.github/workflows/deploy-staging.yml`), every tag to production.

1. **Create the bot.** In Telegram, message
   [@BotFather](https://t.me/BotFather), `/newbot`, a name (« Petite
   Jérusalem, dépôt des cours ») and a username ending in `bot`. BotFather
   gives a **token** (`123456:ABC...`). Optional: `/setuserpic` for the logo.
2. **Hand it to the functions**, from the workstation:

   ```bash
   firebase functions:secrets:set TELEGRAM_BOT_TOKEN --project petite-jerusalem-dev
   firebase functions:secrets:set TELEGRAM_BOT_TOKEN --project petite-jerusalem-staging
   ```

   Paste the token when asked for production. For staging, a dummy value
   (`0:staging`) is enough: nothing points the bot at staging. A second test
   bot can be created later if staging should receive real messages.
3. **Merge, then deploy to production**: the next tag does it
   (`.github/workflows/deploy.yml`), or by hand
   `firebase deploy --only functions --project petite-jerusalem-dev`.
   `telegramWebhook` and `onTelegramSubmission` arrive.
4. **Tie the bot to its function**, from the workstation:

   ```bash
   TELEGRAM_BOT_TOKEN='123456:ABC...' node scripts/admin.mjs telegram:installer
   TELEGRAM_BOT_TOKEN='123456:ABC...' node scripts/admin.mjs telegram:installer --confirmer
   ```

   The script registers the webhook (with its secret), the bot's commands
   and its French description, and keeps the bot's username in
   `config/telegram` to build the authors' links. The token goes through the
   environment, never as an argument (it would stay in the shell history and
   the process list). Run it again if the token changes (`/revoke` at
   BotFather), after updating the secret and redeploying.

`telegramWebhook` is an HTTP function that Telegram calls without
credentials: like `socialPreview`, it must keep `roles/run.invoker` for
`allUsers` (Firebase grants it on a first successful deploy; see
`docs/staging.md` for a deploy that failed halfway).

## Giving an author their link

```bash
node scripts/admin.mjs auteur:telegram <auteurId>
```

The Telegram link carries **the same secret as the studio link**: the studio
token (64 hex characters) passed to `/start`, which accepts exactly 64.
Consequences:

- an author without an active studio link has no Telegram link:
  `auteur:lien` first;
- `auteur:creer` and `auteur:lien` also print the Telegram link once the bot
  is installed;
- replacing the studio link (`auteur:lien`, or « Nouveau lien » in the
  interface) cuts the bot off too: on the next message, the bot tells the
  author and forgets the conversation;
- several people can link to the same author (the rav and the person who
  helps them): each has their own conversation.

## What lands in the back office

A draft chiour (`published: false`), the same document as the studio
(`studioSubmitChiour`), plus `updatedVia: "telegram"`. A new series is
created as the studio does (`<auteurId>--<slug>`).

The audio is stored under `chiourim/{slug}/audio.{ext}`, in the project's
bucket (`STORAGE_BUCKET` on staging, like the studio):

- mp3, m4a and aac are kept as they are;
- the rest is converted to **mono mp3 at 64 kb/s** (enough for a voice,
  light over 4G). That covers every voice message: Telegram records them as
  Opus in an Ogg container, which Safari only learned to play late. The
  conversion goes through `ffmpeg-static` in the function; if it failed, an
  Ogg file would be kept as is rather than losing the lesson.

The duration comes from Telegram (voice message, audio) or from ffmpeg
(document).

## Limits

- **20 MB per file.** Telegram's hosted Bot API does not let a bot download
  more. A Telegram voice message weighs 10 to 15 MB per hour: it fits. A
  one-hour mp3 (50 to 60 MB) does not; the bot says so at once and suggests
  a voice message, splitting the file, or the studio link. Lifting the limit
  takes a self-hosted Bot API server (`telegram-bot-api`, up to 2 GB per
  file, on a VPS for instance) or an MTProto client in the function: worth
  it only if the limit gets in the way.
- Private chats only: in a group, the bot does not answer.
- A conversion fits within the nine minutes of `onTelegramSubmission`
  (2 GiB of memory): several hours of audio.

## Security

- The webhook only accepts calls carrying the secret registered by
  `telegram:installer` (header `X-Telegram-Bot-Api-Secret-Token`). That
  secret is derived from the bot token (HMAC): a single secret to keep.
- The studio token is checked again on every message and at drop-off.
- `telegramChats`, `telegramSubmissions` and `config` have no Firestore
  rule: closed to clients, written by the admin SDK only.
- The author can neither publish nor touch someone else's lessons: they only
  drop off drafts under their own name.

## Monitoring and troubleshooting

```bash
node scripts/admin.mjs telegram:etat
TELEGRAM_BOT_TOKEN='...' node scripts/admin.mjs telegram:etat   # with the webhook state
```

Linked chats (and each one's lesson in progress), latest submissions with
their status (`pending`, `processing`, `done` with its slug, `failed` with
the error), and, with the token, what Telegram says about the webhook:
pending updates, last error. The details are in the functions' logs
(`telegramWebhook`, `onTelegramSubmission`).

A failed submission has told the author (« Renvoyez-moi l'audio pour
réessayer »); there is nothing to clean up.

## Data

| Collection                 | What it holds                                                                                                                          |
| -------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| `telegramChats/{chatId}`   | The linked author (studio token, `auteurId`), who writes (`telegramUser`), the conversation (`state`: lesson in progress, queue), the last update read. |
| `telegramSubmissions/{id}` | A sent lesson: the draft, the status, the slug of the created chiour or the error.                                                     |
| `config/telegram`          | The bot's username and the webhook address (`telegram:installer`).                                                                     |

## The code, and trying it locally

- `functions/src/telegramFlow.ts`: the conversation, pure (no Firebase),
  and every text of the bot; held by `src/__tests__/telegramFlow.test.ts`,
  which also checks their typography (non-breaking spaces, no long dash:
  these texts do not go through `src/locales`, so the French locale test
  does not see them) and that the script and the function derive the same
  webhook secret (otherwise every call would be refused with a 401).
- `functions/src/telegram.ts`: the webhook, the Bot API, the drop-off.
- `scripts/admin.mjs`: `telegram:installer`, `telegram:etat`,
  `auteur:telegram`.

For an end-to-end trial without Telegram: Firestore and Storage emulators,
`TELEGRAM_API_BASE=http://127.0.0.1:<port>` pointing at a fake server that
answers like the Bot API, `FFMPEG_BIN=/usr/bin/ffmpeg`, then call
`telegramWebhook(req, res)` and `onTelegramSubmission.run(event)` from
`functions/lib`.
