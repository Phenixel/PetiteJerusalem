# Tracking plan (PostHog)

What the app and the website send to PostHog, and why. The project is
`Petite Jerusalem` (EU region). The code lives in
`src/services/analyticsService.ts`.

## The rules

- **No existing event is ever renamed or removed.** The analyses and funnels
  already built rely on them; a name that changes silently breaks data
  continuity. We add, we don't replace. When a property is badly named, the
  right one is set **next to** the old one, and both are sent together while
  the analyses switch over.
- **Convention**: `snake_case`, past-tense verb (`session_created`,
  `calendar_viewed`). Properties too.
- **Tracking only runs in production**: the public website
  (`petite-jerusalem.fr`) or the native app. Not `npm run dev`, not
  `npm run preview`, not the Firebase preview channels (see
  `isTrackedSurface`). `localStorage.setItem('ph_debug', '1')` forces loading
  anywhere to check an instrumentation; events are then sent with
  `env: 'preview'` and are excluded from every analysis.
- **Nothing is sent without consent** (ePrivacy/GDPR). Before any answer,
  events wait in a bounded queue and are replayed on load; during a refusal,
  nothing is kept there, and consent given afterwards only sends what follows.
  A new consent, even in a session that follows a refusal, restores capture
  (posthog-js keeps the refusal and would read it again). Enforced by
  `src/__tests__/analyticsConsent.test.ts`.
- **Every new property is documented here**, in its event's section.
- **No email address in a tracked URL.** PostHog records the address of every
  page (`$current_url`, `$referrer`, their `$initial_*`, and the session's
  entry address, `$session_entry_url`, attached to every event) and the replay
  shows it: personal data is never passed as a URL parameter. The invitation
  to create an account passes the invitee's address through the navigation
  state; `before_send` additionally strips any `email` parameter from the
  URLs it sends (`withoutPersonalParams`, enforced by
  `src/__tests__/analyticsPersonalParams.test.ts`).
- **No secret link either.** The address of an author's studio
  (`/studio/<token>`) is a key: `src/services/secretLinks.ts` removes it from
  every property of every event, from the messages to the team, and the page
  takes it out of the address bar. The SDK does not start on `/studio` nor
  `/admin`. Enforced by `src/__tests__/analyticsStudioLink.test.ts`.
- **No one's name in the replay nor in the clicks.** Under an element marked
  `data-ph-mask`, the replay masks every text, and the automatic clicks
  (`$autocapture`, `$dead_click`, `$rageclick`) leave without theirs
  (`withoutMaskedText`, `src/__tests__/analyticsMaskedClicks.test.ts`). Any
  template that shows a participant, a sick or a deceased person, an email or
  a private message carries the mark.

## The proxy

The SDK does not talk to `eu.i.posthog.com` but to
`https://e.petite-jerusalem.fr` (`POSTHOG_HOST`), because many ad blockers
drop every request to PostHog, including for people who accepted the audience
measurement. It changes nothing to consent: without it, the SDK is not even
loaded, and no request goes to this address.

- **What it is**: PostHog's managed reverse proxy, run on Cloudflare (PostHog,
  project settings, "Reverse proxy"). PostHog issues and renews the
  certificate; there is nothing to host.
- **What holds it**: one DNS record, `e.petite-jerusalem.fr CNAME
31fe093e82ab45f01c93.cf-prod-eu-proxy.europehog.com.`, in the
  `petite-jerusalem-zone` zone of Cloud DNS (project `phenixel-infra`).
  Published apps only know this address: deleting the record, or the proxy,
  silences every installed version.
- **The name says nothing on purpose**: `analytics.` or `posthog.` would be
  on the blockers' lists. Those that follow the CNAME (uBlock Origin on
  Firefox, some DNS filters) still see through it.
- **`ui_host`** keeps the links the SDK builds pointing at
  `eu.posthog.com`.
- **To check it**, without sending an event: both hosts must answer 200 with
  the same body.

  ```bash
  curl -s https://e.petite-jerusalem.fr/array/<project key>/config
  curl -s https://eu.i.posthog.com/array/<project key>/config
  ```

Enforced by `src/__tests__/analyticsProxy.test.ts`.

## Properties carried by every event

Set by `register()` and by `before_send`, including on the automatic
`$exception` and `$pageview` events.

| Property        | Values                  | What it is for                                   |
| --------------- | ----------------------- | ------------------------------------------------ |
| `env`           | `production`, `preview` | Filtering out what doesn't come from real prod.  |
| `app_platform`  | `web`, `ios`, `android` | Separating the website from the two apps.        |
| `app_version`   | `v3.10.6`...            | Tying a bug to a release.                        |
| `replay_cohort` | `web`, `on`, `off`      | Measuring the cost of session replay in the app. |
| `is_logged_in`  | boolean                 | Segmenting anonymous / signed in.                |
| `locale`        | `fr`, `en`, `he`        | Segmenting by language.                          |

In the app, the origin of the Capacitor webview is rewritten as
`app://ios` / `app://android`: `$current_url` therefore stays readable and
does carry the route, on `$exception` events as on everything else. The
scheme of that origin depends on the platform (`https://localhost` on
Android, `capacitor://localhost` on iOS): the rewrite takes any scheme, the
`localhost` host being enough to recognize the webview. Events the iOS app
sent before this fix keep their `capacitor://localhost` origin: a per-page
analysis reaching further back has to count both.

An `$exception` caught by the code says where with `flow`: `session_create`,
and in the apps `zman_reminders`, `parcours_reminders` (reminders that could
not be scheduled) and `apple_token_revocation` (account deletion).

## Calendar and holiday pages

### `calendar_viewed` (existing)

Set when `/calendrier` and `/calendrier/<fete>` open.

| Property   | Values                                               | Status         |
| ---------- | ---------------------------------------------------- | -------------- |
| `festival` | the holiday's French slug, or `null` on the hub page | existing, kept |
| `holiday`  | the same value                                       | **new**        |

`holiday` duplicates `festival` without replacing it: it is the name used by
the conversion events below, so the two can be crossed without any special
handling. `festival` stays so as not to break ongoing analyses.

### `calendar_cta_clicked` (new)

A departure from a holiday page. It measures what these pages bring in: they
are the site's leading source of traffic, and of the 231 visitors who came
from a search engine over thirty days, only 3% had opened a second page.

| Property   | Values                                                        |
| ---------- | ------------------------------------------------------------- |
| `holiday`  | the holiday's French slug (`souccot`, `yom-kippour`...)       |
| `cta_type` | `internal_link`, `app_store`, `play_store`                    |
| `target`   | the target path for an internal link, the store key otherwise |

### `app_download_clicked` (existing)

| Property  | Values                                           | Status   |
| --------- | ------------------------------------------------ | -------- |
| `store`   | `apple`, `android`                               | existing |
| `offered` | number of stores offered                         | existing |
| `source`  | `calendar_festival`, `reading_menu`... or `null` | **new**  |

The download button lives in several places; without `source`, the event did
not say which one pays off.

### `date_converter_opened` (new)

Opening the date converter, from the calendar's « Convertir une date »
("Convert a date") button (`DateConverterModal.vue`).

| Property | Values                                              |
| -------- | --------------------------------------------------- |
| `source` | `calendar_button` (the only entry point, as of now) |

### `date_converted` (new)

A converter tool actually used: set on the person's first adjustment, once
per tool and per opening. On every digit changed, the event would no longer
say anything.

| Property | Values                                              |
| -------- | --------------------------------------------------- |
| `tool`   | `hebrew_to_civil`, `civil_to_hebrew`, `bar_mitzvah` |

Neither the date nor the year: a date of birth identifies a person.

### `holiday_recipe_opened` (new)

The doughnut drawn on the left of the home page greeting at 'Hanouka
(`HolidayGreeting.vue`) tapped: it opens the doughnut recipe, a little
surprise (December 2026). It tells whether anyone finds it.

| Property | Values                              |
| -------- | ----------------------------------- |
| `theme`  | `hanouka` (the only one, as of now) |

## First-launch introduction

The native app's introduction (`OnboardingFlow.vue`). It went from six pages
to five, consent included, in September 2026, and « Passer » ("Skip") is now
offered only on the last one, the gestures page: over the previous 90 days,
69 of the 148 endings were a « Passer », 55 of them on the first or second
page after consent. `app_version` separates the two versions to measure the
effect.

### `onboarding_started` (existing)

| Property | Values                                                     |
| -------- | ---------------------------------------------------------- |
| `steps`  | number of pages: 5, or 4 if consent has already been given |

### `onboarding_step_viewed` (existing)

| Property | Values                                                     | Status                           |
| -------- | ---------------------------------------------------------- | -------------------------------- |
| `step`   | `consent`, `settings`, `offline`, `essentials`, `gestures` | `essentials`, `gestures` **new** |
| `index`  | the page's position, starting at 0                         | existing                         |

`daily`, `library` and `zmanim` are no longer sent: these three pages are
merged into `essentials`, and the `library` gestures have their own page,
`gestures`.

### `onboarding_finished` (existing)

| Property              | Values                                 | Status          |
| --------------------- | -------------------------------------- | --------------- |
| `via`                 | `finish`, `skip`, `escape`, `daily`    | `daily` **new** |
| `step`                | the page where the introduction ended  | existing        |
| `wants_daily_reading` | true when it ends on the daily reading | existing        |

`daily`: the « Composer ma lecture du jour » ("Build my daily reading")
button on the `essentials` page, which ends the introduction and leads there.
`skip` and `escape` are now only sent from `gestures`, the only page that can
be skipped. `wants_daily_reading` keeps its meaning (the introduction leads to
the daily reading); it now equals `via = daily`.

### `onboarding_offline_download_started`, `onboarding_offline_download_finished` (existing)

Unchanged: choosing the texts to take along is still a page of the
introduction (51 downloads started over the same period).

## What's new in 4.0 (October 2026)

The video the app plays once after the update (`WhatsNewVideo.vue`, see
`docs/design.md`, "What's new plays once, after the update"). Does it reach
those who update, and do they watch it to the end?

### `whats_new_video_started` (new)

The video started playing.

| Property  | Values                                                                                                                                                                 |
| --------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `version` | the version whose video plays: `4.0`                                                                                                                                   |
| `source`  | `launch` (the first launch after the update), `help` (its card in the help center), `link` (`?nouveautes`)                                                             |
| `muted`   | true when the system refused the sound without a touch, and the video plays muted                                                                                      |
| `passage` | **new property**: the passage it was played from, on the page of the version (`/aide/nouveautes/4.0`): the chapter's id (`calme`, `fin`, `montage`...), otherwise null |

### `whats_new_video_closed` (new)

The video left the screen.

| Property           | Values                                                                                                                                                                                                                                                                      |
| ------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `version`          | as above                                                                                                                                                                                                                                                                    |
| `source`           | as above                                                                                                                                                                                                                                                                    |
| `via`              | `close` (the button at the top: « Passer » at launch, « Fermer » otherwise), `done` (« C'est parti », at the end), `more` (**new value**: « En savoir plus », at the end, which leads to the page of the version), `back` (Android back, Escape), `error` (it did not load) |
| `watched_seconds`  | the furthest point reached, in seconds                                                                                                                                                                                                                                      |
| `completed`        | true when the video was played to the end                                                                                                                                                                                                                                   |
| `passage`          | **new property**: as above                                                                                                                                                                                                                                                  |
| `error_source`     | **new property**: with `via: error` only, what gave up: `media` (the player's own error) or `timeout` (twenty seconds with nothing playable)                                                                                                                                |
| `error_code`       | **new property**: with `via: error` only, the `MediaError` code of the player (1 aborted, 2 network, 3 decoding, 4 source refused), null on a timeout                                                                                                                       |
| `error_message`    | **new property**: with `via: error` only, what the player said, cut at 200 characters, null when it said nothing                                                                                                                                                            |
| `ready_state`      | **new property**: with `via: error` only, the player's `readyState` when it gave up (0 nothing, 1 metadata, 2 a frame, 3 or 4 more), null without a player                                                                                                                  |
| `network_state`    | **new property**: with `via: error` only, its `networkState` (0 empty, 1 idle, 2 loading, 3 no source), null without a player                                                                                                                                               |
| `buffered_seconds` | **new property**: with `via: error` only, the seconds of video that had arrived: 0 says the request brought nothing, a figure says it was downloading too slowly                                                                                                            |
| `waited_ms`        | **new property**: with `via: error` only, how long the wait lasted, in milliseconds (20,000 for a request that brought nothing, up to 60,000 for a download that kept advancing)                                                                                            |

`watched_seconds` of a video played from a passage counts from the start
of the video, not of the passage: the passage's start is in
`src/content/help/whatsNewChapters.json`.

`via` `error` with `source` `launch` is not seen by anyone: the screen only
shows once the video can play, and the video is offered again at a later
launch.

`source` `profile` (a « Revoir les nouveautés » row of the profile) was
replaced by `help` before 4.0 was released, when the row became the help
center's card: it was never sent.

## Help center (October 2026)

The help center (`/aide`, see `docs/help-center.md`): its guides are pages,
counted by `$pageview` (`/aide/<slug>`); what leaves the app is not, hence
one event.

### `help_video_opened` (new)

A tutorial video was opened on YouTube (`HelpVideoCard.vue`).

| Property | Values                                                                         |
| -------- | ------------------------------------------------------------------------------ |
| `video`  | its YouTube id                                                                 |
| `place`  | `center` (the help center's list), `guide` (the end of the guide it goes with) |
| `guide`  | the guide's slug when `place` is `guide`, otherwise null                       |

## Profile

The website and the app do not have the same profile (see docs/design.md,
"The app profile is a list, not a menu"): a side menu on the
website, a list of rows and sub-pages in the app. Both send the same events,
with the same values; `app_platform` separates them.

### `profile_tab_opened` (existing)

On the website, a menu tab; in the app, arriving on a sub-page
(`/profile/<section>`), including through a back navigation or a direct link.

| Property | Values                                                                                               | Status         |
| -------- | ---------------------------------------------------------------------------------------------------- | -------------- |
| `tab`    | `my-info`, `security`, `appearance`, `preferences`, `notifications`, `about`                         | existing, kept |
| `tab`    | `language` (app only: language has its own sub-page there; on the website, it is under `appearance`) | **new value**  |

`notifications` and `about` only came from the app. `about` is no longer sent
there: what it opened (information pages, support, cookies) now appears as
rows on the profile page itself, with no sub-page to count.

### `profile_shortcut_clicked` (existing)

A profile shortcut to something that used to live there: `shortcut` is
`parcours` (Mon parcours, **new value**, which replaces `daily_reading` since
the daily reading lives there), `my_sessions`, or `support` (« Nous écrire »,
"Write to us", **new value**, website only), on the website as in the app
(the « Mes lectures » group). In the app, the Mon parcours row (which now
shows the day) sends it, with or without an account; on the website, the
« Mon parcours » link in the profile banner, and the menu row, which stays.

### `contrast_changed`, `contrast_change_failed` (new)

The higher contrast switch, in the introduction or in the appearance
settings (see docs/design.md, "Higher contrast"). `contrast_change_failed`
is sent when the account's write is refused (the previous value is back on
screen). Following the device setting sends nothing.

| Property     | Values                                               |
| ------------ | ---------------------------------------------------- |
| `preference` | `more` (switched on), `standard` (switched off)      |
| `scope`      | `device` (no account, kept on the device), `account` |

## Reading the tefila

### `hazara_opened` (new)

The « 'Hazara » button, at the end of an 'Amida that the 'hazan repeats: it
goes back to the start of the 'Amida, with the 'hazan's passages expanded
(see docs/design.md, "The 'hazara starts again from the beginning of the 'Amida"). No
property of its own: `$current_url` gives the service. It tells whether the
button is found, and whether it serves the communal service rather than
praying alone.

## Library

### `moadim_now_opened` (new, no longer sent)

The panel shown at the top of the sidour during a holiday
(`MoadimNowBanner`), which leads to the holiday's texts in Moadim. It tells
whether people look for these texts from the sidour.

No longer sent since the Sidour page (October 2026, see "Sidour and Study"):
the sidour list disappeared along with its panel, and the holiday's texts
rise to the top of the page on their own. The name stays reserved, and its
past data keeps its meaning.

| Property   | Values                                                   | Status  |
| ---------- | -------------------------------------------------------- | ------- |
| `source`   | `library_sidour`                                         | **new** |
| `festival` | the holiday's book, `Souccot`, `Yamim Noraim`, `Hanouka` | **new** |

### `sidour_brahot_opened` (new, no longer sent)

The « Vous cherchez le Birkat Hamazon ou une autre brakha ? » ("Looking for
Birkat Hamazon or another brakha?") link, at the top of the sidour
(`SidourBrahotLink`), which leads to the book of Brahot. It tells how many
readers come looking for Birkat Hamazon or a brakha in the sidour.

No longer sent since the Sidour page (October 2026): the brahot are there in
the same list as the services. The name stays reserved.

| Property     | Values                                         | Status  |
| ------------ | ---------------------------------------------- | ------- |
| `source`     | `library_sidour`                               | **new** |
| `had_search` | boolean: a search had been typed in the sidour | **new** |

### `chnei_mikra_aliya_toggled` (new)

An aliya checked or unchecked on the chnei mikra page
(`/bibliotheque/chnei-mikra`, `useChneiMikraChecks`). It tells whether the
« Marquer comme lue » button at the end of each aliya is used, and how far
into the week the reading goes.

| Property  | Values                                                                                                                                                                                                                                                                                                                                | Status    |
| --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------- |
| `done`    | true if the aliya has just been checked, false if unchecked                                                                                                                                                                                                                                                                           | **new**   |
| `text_id` | the paracha's text (a double paracha has two)                                                                                                                                                                                                                                                                                         | **new**   |
| `aliya`   | the aliya, as the text names it (`1re montée`, `2e montée`...)                                                                                                                                                                                                                                                                        | **new**   |
| `source`  | `text` (in the text: the checkbox, then « Marquer comme lue » at the end of the aliya), `list` (the week's list, above the text; removed, no longer sent), `sheet` (the week's aliyot, opened from the paracha's name; the `aliya` is then named as in the text, `1re montée`, whatever the language); absent before the list: `text` | **added** |

## Sidour and Study (October 2026)

The app's bottom bar becomes Home, Sidour, Times, Study, Profile (see
`docs/design.md`, "The Sidour opens on the moment"). Nothing is renamed or
removed: two events are added for the new page, and a few properties gain one
more value.

### `sidour_viewed` (new)

Arriving on the Sidour page (`/sidour`). It tells what the "right now" card
was offering at that moment: the denominator of `sidour_text_opened`, and a
way to see whether people come to the Sidour at service times.

| Property | Values                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | Status  |
| -------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------- |
| `hero`   | `chaharit`, `minha`, `arvit` (the service whose time it is), `hanouka`, `slihot`, `halevana` (the blessing of the moon, on the nights it is said), `feast` (between two services, the current holiday's text said now; `feast` says which one), `chema` (**new value**: the bedtime Chema, at night once Arvit is said), or `null` (nothing to say now: no card). `next_chaharit`, `next_minha`, `next_arvit` (the upcoming service) are no longer sent: the page only offers what is said now | **new** |
| `feast`  | the holiday whose texts rise to the top: `tichri`, `souccot`, `hanouka`, or `null`                                                                                                                                                                                                                                                                                                                                                                                                             | **new** |

### `sidour_text_opened` (new)

A text opened from the Sidour page. It tells whether the "right now" card is
used, and what people look for in the list.

| Property  | Values                                                                                                                                                                                                                                         | Status  |
| --------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------- |
| `text`    | the text, `corpus/slug` (`sidour/chaharit`, `brahot/birkat-hamazon`...); `page/iloui-nechama` (**new value**) for the page of a deceased person listed among the stages of life, which gathers several texts (see "Tehilim by intention")      | **new** |
| `source`  | `hero` (the "right now" card), `extra` (the row below it, on a special evening: the service or the havdala), `moon` (**new value**: the moon's row, on its nights), `search` (**new value**: a result of the page's search), `list` (the list) | **new** |
| `section` | for `list`, the group: `offices`, `soir`, `brahot`, `occasions`, `vie`, `fetes`, or the holiday at the top (`tichri`, `souccot`, `hanouka`); `null` otherwise                                                                                  | **new** |
| `feast`   | as on `sidour_viewed`                                                                                                                                                                                                                          | **new** |

### The tools: `kotel_compass_opened`, `tefilin_mirror_opened` (existing), `naanouim_compass_opened` (existing, one more property)

The Sidour page carries a row of tools (see `docs/design.md`, « Les outils du
Sidour »): they keep their events, which say where they are opened from. The
denominator of openings from the Sidour is `sidour_viewed`.

| Event                     | Property | Values                                                                              | Status                             |
| ------------------------- | -------- | ----------------------------------------------------------------------------------- | ---------------------------------- |
| `kotel_compass_opened`    | `source` | `title` (the passage title), `menu` (the reading menu), `sidour` (the row of tools) | `sidour` **new**                   |
| `tefilin_mirror_opened`   | `source` | `title`, `menu`, `sidour`                                                           | `sidour` **new**                   |
| `naanouim_compass_opened` | `source` | `title` (the title of the loulav brahot), `rubric` (a Hallel instruction), `sidour` | **new**: the event had no property |

### `kotel_compass_calibration_opened` (new)

Tapping « Calibrer » ("Calibrate") under the Kotel compass (see
`docs/design.md`, « La boussole se demande en l'ouvrant, dit sa précision, et
se tient à plat »). Compared with `kotel_compass_opened`, it tells how many
people doubt the arrow; `accuracy` tells whether the displayed accuracy is
what pushed them to it.

| Property   | Values                                                                                                                                            | Status  |
| ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------- | ------- |
| `accuracy` | the accuracy displayed at the moment of the tap: `high`, `medium`, `low`, or `unknown` when the device doesn't provide it (Chrome on the website) | **new** |

### `kotel_compass_aligned` (new)

Set the first time, per opening of the Kotel compass, that the arrow points
straight ahead of the phone (within 5°; see `docs/design.md`, « The compass
fills when you face the Kotel »). Compared with `kotel_compass_opened`, it
tells how many people find the direction; `seconds`, how long it takes them.
Only devices that give the north can send it.

| Property  | Values                                                       | Status  |
| --------- | ------------------------------------------------------------ | ------- |
| `seconds` | whole seconds between the opening of the window and the lock | **new** |

### `kotel_compass_calibrated` (new)

Set when, on the calibration screen, the accuracy turns good, just before the
window goes back to the dial by itself. Compared with
`kotel_compass_calibration_opened`, it tells how many calibrations take.

| Property  | Values                                                                      | Status  |
| --------- | --------------------------------------------------------------------------- | ------- |
| `seconds` | whole seconds between the tap on « Calibrer » and the accuracy turning good | **new** |

### `moon_finder_opened` (new)

« Trouver la lune » ("Find the moon", `components/MoonFinder.vue`): the back
camera with an arrow on the edge of the screen that leads to the moon, and
the moon drawn over the picture once it is in view. The denominator of the
openings from the Sidour is `sidour_viewed`; from the text, `text_opened`
of Birkat halevana.

| Property | Values                                                                                                           | Status  |
| -------- | ---------------------------------------------------------------------------------------------------------------- | ------- |
| `source` | `title` (the start of Birkat halevana), `menu` (the reading menu, while it is read), `sidour` (the row of tools) | **new** |

### `moon_finder_found` (new)

The moon comes to the middle of the picture (within 8° of where the camera
looks), once per opening. Compared with `moon_finder_opened`, it tells how
many people find it; `seconds`, how long it takes them. Only devices that
give the north can send it.

| Property  | Values                                                                     | Status  |
| --------- | -------------------------------------------------------------------------- | ------- |
| `seconds` | whole seconds between the opening of the window and the moon in the middle | **new** |
| `camera`  | `true` when the back camera's picture was shown, `false` on the drawn sky  | **new** |

### `moon_finder_calibration_opened` and `moon_finder_calibrated` (new)

Tapping « Calibrer » in « Trouver la lune », then the calibration taking.
Compared with each other, they tell how many calibrations take.

| Event                            | Property  | Values                                                                | Status  |
| -------------------------------- | --------- | --------------------------------------------------------------------- | ------- |
| `moon_finder_calibration_opened` | `spread`  | how far off the compass may be, in degrees; `null` when nothing tells | **new** |
| `moon_finder_calibrated`         | `seconds` | whole seconds between the tap and the calibration taking              | **new** |

### Values added to existing properties

| Event                                                                               | Property | Added value     | What it tells                                                                                                                                                                 |
| ----------------------------------------------------------------------------------- | -------- | --------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `library_tab_switched`                                                              | `tab`    | `chiourim`      | the Study tabs are three: `reading` (the library), `chiourim`, `sharing`. The event keeps its original name.                                                                  |
| `text_opened`                                                                       | `entry`  | `sidour`        | the reading opens from the Sidour page (`services/readingEntry.ts`).                                                                                                          |
| `tehilim_day_opened`                                                                | `source` | `library_today` | from « Aujourd'hui » ("Today"), at the bottom of the library.                                                                                                                 |
| `chnei_mikra_opened`                                                                | `source` | `library_today` | same.                                                                                                                                                                         |
| `offline_download_started`, `offline_download_completed`, `offline_download_failed` | `scope`  | `parcours`      | the day's texts, downloaded from Mon parcours (app; Ma journée, where they used to be downloaded from, has been removed); the former daily reading page sent `daily_reading`. |
| `offline_download_completed`                                                        | `scope`  | `feast`         | the holiday's texts, downloaded on their own when they rise to the top of the Sidour (app); `tab` then carries the holiday (`tichri`, `souccot`, `hanouka`).                  |

`library_corpus_opened` now only carries the study corpora (`tehilim`,
`michna`, `talmud`, `tanakh`): the liturgy lists lead to the Sidour.
`library_search_result_opened` can carry a liturgy `corpus` (`Sidour`,
`Brahot`, `Moadim`): these are the results filed under « Dans le Sidour »
("In the Sidour"). `offline_download_started`, `offline_download_completed`
and `offline_download_deleted` sent by the « Hors ligne » ("Offline") row
keep `tab: Tout`, for the whole of Study. Its trash button also frees the
Sidour texts downloaded separately (those of a holiday, old copies of the
brahot): `books_count` counts them with the rest.

`offline_download_delete_failed` (existing, never documented) is sent when
the deletion fails, from the « Hors ligne » row as from a book page. Same
properties as `offline_download_deleted` (`scope`, `tab`, `books_count`),
plus `error_message`, the error message.

Downloading the holiday's texts (`scope: feast`) only happens online, and one
at a time: when offline, it waits for a later visit instead of sending an
empty batch.

## Tehilim by intention

The pages `/tehilim/:slug` (`TehilimIntentionReading.vue`) are readings: the
texts of the intention, step by step, one under the other. For a deceased
person (`/tehilim/iloui-nechama`), the step of psalm 119 reads the stanzas
of the letters of a name typed on the page.

### `tehilim_page_viewed` (existing, documented here)

The hub `/tehilim` or an intention page, opened.

| Property    | Values                                                                         | Status   |
| ----------- | ------------------------------------------------------------------------------ | -------- |
| `intention` | the intention's slug (`refoua-chelema`, `iloui-nechama`...), `null` on the hub | existing |

### `psalm_119_name_entered` (new)

A name typed for psalm 119 on an intention page: the step is used. Sent
once per page, when the field first holds something. The name itself is
never sent (nor kept on the device).

| Property    | Values                                                  | Status  |
| ----------- | ------------------------------------------------------- | ------- |
| `intention` | the intention's slug: `iloui-nechama`, `refoua-chelema` | **new** |

The psalms read on these pages are the library's texts
(`DailyReadingItem`): their bookmarks and their reading position carry the
source `tehilim_intention` (**new value**).

## Perpetual Tehilim chain

The chain that is always open, and the names entrusted to it (see
`docs/chaine-perpetuelle.md`). No name is ever sent in an event: they are
people, sick or deceased; only the actions are measured.

### `perpetual_chain_opened` (new)

Entering the chain through its two doors: the card at the top of the sharing
page, and the row that offers it when creating a Tehilim session. It tells
whether the chain draws people from the home page, and whether the creation
row diverts toward it those who were looking for readers.

| Property | Values                      | Status  |
| -------- | --------------------------- | ------- |
| `source` | `share_home`, `new_session` | **new** |

### `prayer_name_form_opened` (new)

« Proposer un nom » ("Suggest a name"), or one of the reader's names tapped
to edit it. Without an account, the dialog does not open: the invitation to
sign in replaces it (`signup_prompt_shown`, variant `prayer_name`). It is the
denominator of `prayer_name_saved`.

| Property           | Values                        | Status  |
| ------------------ | ----------------------------- | ------- |
| `session_id`       | the chain's identifier        | **new** |
| `mode`             | `add`, `edit`                 | **new** |
| `source`           | `session_page`, `new_session` | **new** |
| `is_authenticated` | boolean                       | **new** |

### `prayer_name_saved` (new)

A name added, corrected or extended. Extensions tell whether people come back
to their names after thirty days.

| Property         | Values                          | Status  |
| ---------------- | ------------------------------- | ------- |
| `session_id`     | the chain's identifier          | **new** |
| `action`         | `added`, `updated`, `renewed`   | **new** |
| `kind`           | `refoua`, `leilouy`             | **new** |
| `has_death_date` | boolean (dated leilouy nichmat) | **new** |

### `prayer_name_removed` (new)

A name removed by its author (a recovery, a mistake).

| Property     | Values                 | Status  |
| ------------ | ---------------------- | ------- |
| `session_id` | the chain's identifier | **new** |
| `kind`       | `refoua`, `leilouy`    | **new** |

### `signup_prompt_shown`, `signup_prompt_clicked` (existing)

One more value for `variant`: `prayer_name`, the invitation to sign in shown
in front of « Proposer un nom ».

## Nichmat 40

Forty readers who each say Nichmat every day for forty days (see
`docs/nichmat-40-jours.md`). As on the perpetual chain, no name is sent: the
chain's title often names someone, and readers are people.

### `session_created` (existing, one more property and value)

`text_type` takes the value `Nichmat`. For a Nichmat 40 chain,
`deadline_days` is `null`: it has no deadline to choose, its forty days end
it.

| Property     | Values                                | Status  |
| ------------ | ------------------------------------- | ------- |
| `start_mode` | `date`, `when_full` (Nichmat 40 only) | **new** |

### `nichmat_place_take_clicked` (new)

« Prendre une place » ("Take a place") pressed, before a guest gives their
name: the denominator of `nichmat_place_taken`.

| Property     | Values                 | Status  |
| ------------ | ---------------------- | ------- |
| `session_id` | the chain's identifier | **new** |
| `is_guest`   | boolean                | **new** |

### `nichmat_place_taken` (new)

A place taken. `places_taken` tells how fast chains fill, and whether the
ones that start once full ever start.

| Property       | Values                     | Status  |
| -------------- | -------------------------- | ------- |
| `session_id`   | the chain's identifier     | **new** |
| `place`        | 1 to 40                    | **new** |
| `places_taken` | places taken, this one too | **new** |
| `is_guest`     | boolean                    | **new** |

### `nichmat_place_take_failed` (new)

| Property        | Values                 | Status  |
| --------------- | ---------------------- | ------- |
| `session_id`    | the chain's identifier | **new** |
| `error_message` | the error's message    | **new** |
| `is_guest`      | boolean                | **new** |

### `nichmat_place_released` (new)

A reader gives up their place before ticking any day.

| Property     | Values                 | Status  |
| ------------ | ---------------------- | ------- |
| `session_id` | the chain's identifier | **new** |
| `is_guest`   | boolean                | **new** |

### `nichmat_day_marked` (new)

A day ticked or unticked. `is_today` separates the daily reading from the
catching up of a forgotten day; across the forty days, it tells where
readers drop out.

| Property     | Values                        | Status  |
| ------------ | ----------------------------- | ------- |
| `session_id` | the chain's identifier        | **new** |
| `day`        | 1 to 40                       | **new** |
| `marked`     | boolean (false: unticked)     | **new** |
| `is_today`   | boolean                       | **new** |
| `is_guest`   | boolean                       | **new** |
| `source`     | `session_page`, `my_sessions` | **new** |

### `nichmat_day_mark_failed` (new)

| Property        | Values                        | Status  |
| --------------- | ----------------------------- | ------- |
| `session_id`    | the chain's identifier        | **new** |
| `day`           | 1 to 40                       | **new** |
| `error_message` | the error's message           | **new** |
| `is_guest`      | boolean                       | **new** |
| `source`        | `session_page`, `my_sessions` | **new** |

### `nichmat_text_opened` (new)

« Lire Nichmat » ("Read Nishmat") from the reader's place: whether readers
say it from the app.

| Property     | Values                 | Status  |
| ------------ | ---------------------- | ------- |
| `session_id` | the chain's identifier | **new** |

## October 2026 additions

The following additions respond to the usage audit
(`docs/audit-usage-posthog-2026-10.md`, section 5): nothing is renamed or
removed there, every new property is set next to the old ones.

### Dead clicks (`$dead_click`, new)

Enabled in the SDK (`capture_dead_clicks`, `analyticsService.ts`): a tap that
changes nothing on screen (no scroll, no selection, no DOM change). They show
what people take for a control that isn't one, or a control that doesn't
respond. The reading text bodies are excluded through the `ph-no-deadclick`
class (`TextReadingPage.vue`): people tap there without asking for anything
(double tap to scroll, reading with a finger).

### Offline library: `offline_download_completed` (existing)

One more property on the batch (`scope: all`, « Tout télécharger »,
"Download all"):

| Property       | Values                                  | Status         |
| -------------- | --------------------------------------- | -------------- |
| `books_count`  | the books actually brought back         | existing, kept |
| `books_failed` | the books lost along the way, usually 0 | **new**        |

`books_failed` has the same name as on
`onboarding_offline_download_finished`, which already set it. It becomes
useful now that a failure no longer stops the batch: `offline_download_failed`
is sent for each missed book, then the batch runs to the end and
`offline_download_completed` says what is missing. Both events therefore
follow each other within a single batch, which did not happen before. The
batch still stops, without `offline_download_completed`, when the following
books would all fail: offline at the first failure, storage permission denied
(Android 10 and below), or three failures in a row (storage full, site
unreachable). See `composables/useBookDownload.ts` and
`src/__tests__/offlineDownloadAll.test.ts`.

### Offline library: new translations of the downloaded books

The app offers what joined the downloaded books since: a translation, a
translated commentary (`composables/useAdditionsPrompt.ts`).

| Event                        | Property      | Values                                                        | Status  |
| ---------------------------- | ------------- | ------------------------------------------------------------- | ------- |
| `offline_additions_shown`    | `books_count` | the books that have something new                             | **new** |
| `offline_additions_shown`    | `size_bytes`  | the estimated weight of what is missing                       | **new** |
| `offline_additions_answered` | `answer`      | `download`, or `later` (the button, the cross, a swipe, back) | **new** |
| `offline_additions_answered` | `books_count` | as above                                                      | **new** |

The download that follows, from the window as from the « Nouvelles
traductions » row, sends the events of the batch (`scope: all`) with
`tab: additions`: that is what tells it from « Tout télécharger ».

### Reading: `text_opened` (existing)

| Property | Values                                                                                                                                                                                         | Status                                                                                             |
| -------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| `source` | `library`, `session`                                                                                                                                                                           | existing, kept                                                                                     |
| `entry`  | `search`, `resume`, `push`, `home`, `library`, `sidour`, `daily_reading`, `parcours`, `chnei_mikra`, `tehilim_day`, `bookmarks`, `reading`, `zmanim`, `calendar`, `session`, `direct`, `other` | **new**; `parcours` (from a Mon parcours page) and `bookmarks` (from the bookmarks page) **added** |

`entry` tells where the reader comes from (`services/readingEntry.ts`): a hint
left just before navigation when the URL cannot tell (a search result,
« Reprendre ma lecture », "Resume my reading", a notification, a text reopened
from the study table, `table`, **new value**), otherwise the previous page.
`reading`: from another text (next psalm, next service); `direct`: without a
previous page (widget, shared link, search engine, reloaded page).

### Library: `bookmarks_opened`, `bookmark_opened` (new)

The bookmarks page (`/bibliotheque/marque-pages`, see `docs/design.md`,
« Your bookmarks, a wheel of books »): `bookmarks_opened` is sent when its
button is used on the library, `bookmark_opened` when a book is opened from the
wheel. The `text_opened` that follows carries `entry: bookmarks`. They tell
whether bookmarks are found again.

| Event              | Property      | Values                                            | Status  |
| ------------------ | ------------- | ------------------------------------------------- | ------- |
| `bookmarks_opened` | `source`      | `library` (the only entry point, as of now)       | **new** |
| `bookmarks_opened` | `books_count` | number of books on the wheel                      | **new** |
| `bookmark_opened`  | `text_id`     | the text's id in the catalog (`textStudies.json`) | **new** |
| `bookmark_opened`  | `corpus`      | `tehilim`, `michna`, `talmud`, `tanakh`...        | **new** |
| `bookmark_opened`  | `rank`        | its place on the wheel, 1 being the latest marked | **new** |
| `bookmark_opened`  | `books_count` | number of books on the wheel                      | **new** |

### Reading: `page_form_toggled` (new)

The reader switches a guemara to the layout of the Vilna page, or a paracha
to that of the Sefer Torah, or back (toolbar or reading menu button,
`TextReadingPage.vue`, see `docs/design.md`, « Un texte se lit aussi dans la
forme de sa page »). It tells whether the layout is found, and for which
corpus it is used. Only sent when the saved choice changes: switching to
phonetics and back does not touch it.

| Property  | Values                                                     | Status  |
| --------- | ---------------------------------------------------------- | ------- |
| `enabled` | `true` (the layout is shown), `false` (back to the Hebrew) | **new** |
| `form`    | `daf` (Vilna page), `scroll` (Sefer Torah)                 | **new** |
| `text_id` | the text's id in the catalog (`textStudies.json`)          | **new** |

### Reading: `commentaries_opened`, `commentaries_closed` (new)

The commentaries on a passage (Rachi, Tossafot, Bartenura, Tossefot Yom Tov,
see `docs/design.md`, « Les commentaires d'un passage s'ouvrent depuis sa
bulle, puis suivent la lecture »): `commentaries_opened` is sent when the
« Commentaires » ("Commentaries") row of the bubble opens the study panel,
`commentaries_closed` when it is closed (close button, Escape, back, change of
text). The second tells whether the panel serves a single passage or the
study of a whole daf. `corpus` says which one: a guemara (`talmud`), a
paracha (`torah`), a michna (`mishna`), a verse of the Neviim, the Ketouvim
or a psalm (`tanakh`), a seif of the Choulhan Aroukh (`halakha`, value added
with the Halakha shelf).

| Event                 | Property          | Values                                                                                | Status  |
| --------------------- | ----------------- | ------------------------------------------------------------------------------------- | ------- |
| `commentaries_opened` | `corpus`          | `talmud`, `torah`, `mishna`, `tanakh` (Neviim, Ketouvim), `halakha` (Choulhan Aroukh) | **new** |
| `commentaries_opened` | `text_id`         | the text's id in the catalog                                                          | **new** |
| `commentaries_opened` | `count`           | the number of commentaries on the passage                                             | **new** |
| `commentaries_closed` | `passages_viewed` | the passages seen in the panel, including the one it was opened on                    | **new** |

`passage_action` (existing) gains one more value for `action`:
`commentaries`, the tap on the bubble's row.

### Reading: `commentaries_resized` (new)

On a wide screen, the commentaries column is adjusted by dragging its left
edge (or with the keyboard, through the arrow keys); a double tap on the edge
restores its original width. The event is sent at the end of the gesture,
once, and tells whether the default width suits people who study.

| Event                  | Property         | Values                                               | Status  |
| ---------------------- | ---------------- | ---------------------------------------------------- | ------- |
| `commentaries_resized` | `width`          | the chosen width, in pixels; `null` when it is reset | **new** |
| `commentaries_resized` | `viewport_width` | the window width, in pixels                          | **new** |

### Reading: `commentaries_jumped` (new)

With several commentators on a passage, the study panel has one tab per
commentator at its top (see `docs/design.md`, « Several commentators, one
tab each »); a tap scrolls to that commentator. The event is sent on each
tap, and tells whether the tabs are found and which commentator people go
to past the first.

| Event                 | Property   | Values                                                                       | Status  |
| --------------------- | ---------- | ---------------------------------------------------------------------------- | ------- |
| `commentaries_jumped` | `source`   | the commentator touched: `rashi`, `tosafot`, `bartenura`, `tosafotYomTov`... | **new** |
| `commentaries_jumped` | `position` | its rank among the passage's commentators, from 0                            | **new** |

### Reading: `reading_scrubbed` (new)

The reader slides a finger along the progress bar at the bottom of a text to
reach a passage (`ReadingProgressBar.vue`, see `docs/design.md`, "The
progress bar takes you through the text"). Sent once, when the finger is
lifted. It tells whether the gesture is found, on which texts (with titles
or not), and how far it carries.

| Property         | Values                                                       | Status  |
| ---------------- | ------------------------------------------------------------ | ------- |
| `sections_count` | the titles shown above the bar (0: a text without landmarks) | **new** |
| `from_progress`  | the share of the text where the gesture began, from 0 to 1   | **new** |
| `to_progress`    | the share where it was let go, from 0 to 1                   | **new** |

### Reading: `reading_size_changed` (existing, one more property)

A− / A+ or a pinch in the app (`composables/useReadingSize.ts`). The form of
the page (the Vilna daf, the Sefer Torah column) now has a size of its own,
apart from the text's (see `docs/design.md`, "The form of the page has its
own size"): `level` and `scale` are then those of the page's steps
(`PAGE_FORM_SCALES`, from ×1 to ×2.1), not the text's (`READING_SCALES`,
from ×0.85 to ×1.6). `form` tells them apart.

| Property    | Values                                                               | Status         |
| ----------- | -------------------------------------------------------------------- | -------------- |
| `direction` | `increase`, `decrease`                                               | existing, kept |
| `level`     | the step reached, from 0                                             | existing, kept |
| `scale`     | the scale of that step                                               | existing, kept |
| `form`      | `text`; `daf` (Vilna page), `scroll` (Sefer Torah) for the page size | **new**        |

### Reading: `reading_pinch_phantom_touch` (new)

In the app, on a text page, a two-finger gesture was set aside because one
of the fingers is a phantom (`composables/useReadingPinch.ts`, see
`docs/design.md`, "A phantom finger never holds the page"): a touch the
webview kept without ever seeing it end. Before, that gesture stopped the
page from scrolling until the app was killed. Sent at most once per page
opened, so it counts the pages where it happened, not the strokes.

| Property | Values                                                                                | Status  |
| -------- | ------------------------------------------------------------------------------------- | ------- |
| `age_s`  | how long the phantom finger had been down, in seconds; null if before the page opened | **new** |

### Reading: automatic scrolling (`auto_scroll_*`, existing)

`auto_scroll_started`, `auto_scroll_stopped` and `auto_scroll_speed_changed`
(`composables/useAutoScroll.ts`) carried the speed under its name (`speed`).
Since the speed is set in twenty notches instead of four speeds (see
`docs/design.md`, "The scroll pill is its own stop"), the notch is sent
**alongside**, and `speed` keeps its meaning: it is the named speed closest to
the notch, the only one previous versions knew. Analyses already built on
`speed` remain correct.

`auto_scroll_speed_changed` is no longer sent at each notch but once, when the
slider stays still for 800 ms: a drag from one end to the other crosses twenty
notches. It is therefore also sent when `speed` does not change (from 7 to 9,
both « moyen », "medium"), and not at all when returning to the starting
notch.

| Event                       | Property                | Values                                                                           | Status         |
| --------------------------- | ----------------------- | -------------------------------------------------------------------------------- | -------------- |
| all three                   | `speed`                 | `slow`, `medium`, `fast`, `veryFast` (the closest to the notch)                  | existing, kept |
| all three                   | `speed_level`           | the notch, from 1 to 20 (`slow` = 1, `medium` = 6, `fast` = 13, `veryFast` = 20) | **new**        |
| `auto_scroll_speed_changed` | `previous_speed`        | the named speed closest to the notch left                                        | existing, kept |
| `auto_scroll_speed_changed` | `previous_speed_level`  | the notch left, from 1 to 20                                                     | **new**        |
| `auto_scroll_speed_changed` | `running`               | boolean: set during a scroll                                                     | existing, kept |
| `auto_scroll_stopped`       | `reason`, `duration_ms` | `user`, `bottom`, `leave`; duration in ms                                        | existing, kept |

### The study table

Texts set aside to switch from one to the other (docs/design.md, « Des
textes mis de côté, sur la table »). All **new**.

#### `text_set_aside`

A text placed on the table.

| Property           | Values                                                                                                                                                                        |
| ------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `text_id`          | the text's identifier in the catalog                                                                                                                                          |
| `corpus`           | its shelf (`tanakh`, `talmud`, `moussar`, `halakha`...); never a Sidour text, which cannot be placed on the table                                                             |
| `texts_count`      | the number of texts on the table once this one is placed                                                                                                                      |
| `from`             | `header` (the button at the top of the text), `desk` (the same one, on the study desk), `menu` (the reading menu), `table` (« Poser aussi », "Set aside too", from the panel) |
| `already_on_table` | the text was already there, it only saved its page (absent for `from: table`)                                                                                                 |

#### `reading_table_opened`

The table panel opened from the bar (the arrow, the book of the text being
read, an upward swipe). `texts_count`: the texts placed.

#### `reading_table_text_opened`

A text reopened from the table: a book in the bar, or a row in the panel.
The `text_opened` that follows carries `entry: table`.

| Property      | Values                                                                                      |
| ------------- | ------------------------------------------------------------------------------------------- |
| `text_id`     | the text's identifier                                                                       |
| `corpus`      | its shelf                                                                                   |
| `texts_count` | the texts placed                                                                            |
| `was_open`    | it was the text already on screen (the panel just closes)                                   |
| `from`        | `bar` (a book in the bar), `table` (a row in the panel), `desk` (the tab of the study desk) |
| `side`        | `from: desk` only: `text` (in place of the text) or `volet` ("Ouvrir ici", next to it)      |

#### `reading_table_text_removed`

A text put away with a close button. `text_id`, and `texts_count`: those
remaining.

#### `reading_table_library_opened`

« Retour à la bibliothèque » ("Back to the library"), tapped at the bottom of
the table. `texts_count`: the texts placed.

#### `reading_table_cleared`

« Tout ranger » ("Put everything away"), confirmed. `texts_count`: the texts
put away.

#### `reading_table_swapped`

On the study desk, the book read in the volet and the one in the text change
sides. `texts_count`: the texts placed.

### Reading: the study desk (new)

On a large screen held in landscape, in the app (see `docs/design.md`, « The
study desk »). They tell which tab earns its place, and whether the volet is
kept open.

| Event                   | Property         | Values                                                                       |
| ----------------------- | ---------------- | ---------------------------------------------------------------------------- |
| `study_desk_tab_opened` | `tab`            | `chapters`, `comments`, `table`: the tab opened by hand                      |
| `study_volet_toggled`   | `open`           | the volet brought back (`true`) or folded away (`false`)                     |
| `study_volet_resized`   | `width`          | the width its edge was pulled to, in pixels; `null` when two taps restore it |
| `study_volet_resized`   | `viewport_width` | the window width, in pixels                                                  |

### Search

`library_search_used` and `chiourim_search_used` (existing) are still sent on
the first keystroke. Alongside them, the **settled** search
(`composables/useSearchTracking.ts`): the term hasn't changed for 1.2 s, a
result opens, or the page is left. Never the same term twice in a row, never
an empty term.

#### `library_search_performed` (new)

| Property        | Values                                                                 |
| --------------- | ---------------------------------------------------------------------- |
| `scope`         | `all` from the bookshelf, otherwise the shelf (`tehilim`, `sidour`...) |
| `query`         | the term, lowercased, whitespace collapsed, 40 characters at most      |
| `query_length`  | its length                                                             |
| `results_count` | the number of texts found                                              |

#### `library_search_result_opened` (new)

| Property  | Values                                                                                       |
| --------- | -------------------------------------------------------------------------------------------- |
| `scope`   | as above                                                                                     |
| `rank`    | the text's rank in the results as they are displayed (by shelf, then by book), starting at 1 |
| `corpus`  | the text's type (`Tehilim`, `Sidour`...)                                                     |
| `text_id` | its identifier in the catalog                                                                |

#### `sidour_search_performed` (new)

The search of the Sidour page, settled as above: `query`, `query_length`,
`results_count` (the texts found). A result opened then sends
`sidour_text_opened` with `source: search`.

#### `chiourim_search_performed` (new)

`category` (the current filter), `query`, `query_length`, `results_count`,
as for the library.

### Times

#### `zmanim_day_changed` (new)

| Property       | Values                                                                                                |
| -------------- | ----------------------------------------------------------------------------------------------------- |
| `via`          | `arrow`, `picker` (the calendar under the date), `today` (« Revenir à aujourd'hui », "Back to today") |
| `offset_days`  | the gap with today after the change                                                                   |
| `arrow_streak` | the arrows tapped in a row, 0 outside the arrows                                                      |

On the third consecutive tap on an arrow, the `zmanim-date` tip is triggered
(see docs/design.md, "A tip plays out on the page, once").

#### `zmanim_location_requested` (existing)

| Property      | Values                                                                        | Status         |
| ------------- | ----------------------------------------------------------------------------- | -------------- |
| `granted`     | boolean                                                                       | existing, kept |
| `source`      | `sidour`, or absent on the times page                                         | existing, kept |
| `outcome`     | `granted`, `denied` (refused by the user), `unavailable` (no signal, timeout) | **new**        |
| `duration_ms` | the wait for the answer                                                       | **new**        |

### Sign-in

#### `login_viewed` (new)

| Property      | Values                                                                                                                                                                               |
| ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `reason`      | what led there (`services/loginReason.ts`): `direct`, `daily_reading`, `parcours` (a Mon parcours page, on the website; **new value**), `share_reading`, `profile`, `admin`, `other` |
| `mode`        | `login` or `signup` on arrival                                                                                                                                                       |
| `last_method` | the device's last sign-in method: `google`, `apple`, `email`, or `null`                                                                                                              |

#### `email_auth_failed` (existing)

| Property      | Values                                                                               | Status                                              |
| ------------- | ------------------------------------------------------------------------------------ | --------------------------------------------------- |
| `mode`        | `login`, `signup`                                                                    | existing                                            |
| `reason`      | the Firebase code (`auth/...`), or `error`                                           | existing                                            |
| `reason`      | `password_mismatch` (the two passwords differ), `moderation` (display name rejected) | **new values**; until now they were sent as `error` |
| `last_method` | as in `login_viewed`                                                                 | **new**                                             |

#### `google_signin_clicked`, `apple_signin_clicked`, `*_signin_failed` (existing)

`attempt` (**new**): the attempt's rank since arriving on the screen. It tells
how many failures give way on the second attempt (Apple error 1000).

#### `login_help_clicked` (new)

The way out offered under an email error (docs/design.md, « L'écran de
connexion dit quoi faire »).

| Property | Values                                                                                             |
| -------- | -------------------------------------------------------------------------------------------------- |
| `help`   | `signup` (create the account), `login` (sign in to it), `provider` (the button of the last method) |
| `reason` | the failure reason that offered it, as in `email_auth_failed.reason`                               |

#### `password_reset_opened` (new)

« Mot de passe oublié ? » ("Forgot password?") tapped under the password
field (docs/design.md, "The sign-in screen says what to do").

| Property      | Values                                                                                                                                 |
| ------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| `after_error` | the reason of the failure displayed at that moment, as in `email_auth_failed.reason` (`auth/invalid-credential` most often), or `null` |
| `last_method` | as in `login_viewed`                                                                                                                   |

#### `password_reset_requested` (new)

Sending the reset email. Neither the address, nor whether it has an account:
Firebase doesn't say, and an address without an account counts as `sent`.

| Property  | Values                                                                                                                                                       |
| --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `outcome` | `sent`, `failed`                                                                                                                                             |
| `reason`  | the Firebase code of a failure (`auth/too-many-requests`, `auth/invalid-email`, `auth/network-request-failed`...), `error` without a code, `null` for `sent` |

#### `account_delete_failed` (existing)

| Property | Values                                                                                 | Status                                                      |
| -------- | -------------------------------------------------------------------------------------- | ----------------------------------------------------------- |
| `reason` | `requires_recent_login`, `reauth_cancelled`, `error`                                   | existing                                                    |
| `reason` | `wrong_password`: the password entered in the confirmation (password account) is wrong | **new value**, along with the confirmation's password field |
| `reason` | `wrong_account`: another Google or Apple account was chosen to confirm                 | **new value**                                               |

After `account_deleted`, tracking is reset as on sign-out (`signed_out`): the
following events are anonymous again.

### Daily reading: `daily_reading_viewed` (new)

On arriving at the daily reading. Since Mon parcours, it was sent from Ma
journée ("My day"); with Ma journée removed, it is sent when the home page
wallet is expanded (the whole day, in plain view), along with
`parcours_wallet_opened`. It counts the whole day: texts, programs, habits
(see "Mon parcours" below). The `/bibliotheque/lecture-du-jour` page, now
back, also sends it on arrival; `source` (**new property**) says from where:
`wallet` (the home page wallet) or `page` (the daily reading).

| Property      | Values                                                                                               |
| ------------- | ---------------------------------------------------------------------------------------------------- |
| `state`       | `empty` (nothing planned), `in_progress`, `all_done`; `error` is no longer sent (nothing is loading) |
| `total_count` | the day's tasks (the week's tasks, such as the chnei mikra, and those set aside are not counted)     |
| `done_count`  | those already done                                                                                   |
| `source`      | `wallet` or `page`                                                                                   |

### Chains

#### `session_deadline_warned` (new)

The confirmation requested when the deadline falls tonight or tomorrow night
(`services/sessionDeadline.ts`).

| Property        | Values                                                                                     |
| --------------- | ------------------------------------------------------------------------------------------ |
| `deadline_days` | 1 (tonight) or 2 (tomorrow night), the same calculation as `session_created.deadline_days` |
| `confirmed`     | true if the chain is created as is, false if the user goes back to the date                |

#### `share_modal_opened`, `share_channel_selected` (existing)

`trigger` (**new**): `button` (the Share button) or `after_create` (the
dialog that opens on its own right after a chain is created). It measures
what the second brings compared with the first.

#### Reading one's Tehilim at once (new)

The page « Mes Téhilim » of a Tehilim chain (see `docs/design.md`, « The
Tehilim of a chain are read one after the other »).

`session_batch_reading_opened`: the page opened from the chain.

| Property       | Values                                                                                                                                                                                                  |
| -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `session_id`   | the chain's identifier                                                                                                                                                                                  |
| `texts_count`  | the reader's psalms in the chain, read or not                                                                                                                                                           |
| `unread_count` | those still to read                                                                                                                                                                                     |
| `trigger`      | `button` (« Tout lire maintenant », beside « Mes réservations »), `prompt` (« Les lire maintenant ? ») or `after_pick` (« Lire maintenant » on the perpetual chain, which opens the page straight away) |
| `is_guest`     | boolean                                                                                                                                                                                                 |

`session_batch_reading_prompted`: the question asked right after a
reservation, once answered; its share of `accepted` tells whether it is
worth asking.

| Property       | Values                       |
| -------------- | ---------------------------- |
| `session_id`   | the chain's identifier       |
| `unread_count` | the psalms still to read     |
| `accepted`     | true for « Lire maintenant » |
| `is_guest`     | boolean                      |

`session_batch_reading_completed`: the last psalm of the page checked.

| Property      | Values                 |
| ------------- | ---------------------- |
| `session_id`  | the chain's identifier |
| `texts_count` | the psalms of the page |
| `is_guest`    | boolean                |

`section_marked_read` and `section_mark_read_failed` (existing): one more
value for `source`, `batch_reading`, a psalm checked on that page.

### My dates

`occasion_opened` (existing, the home page banner) is kept. Alongside it:

| Event                    | Properties                                                                                                                                                                                                                                         |
| ------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `occasions_opened` (new) | `source` (`calendar_button`, `calendar_row`), `occasions_count` (the dates already entered)                                                                                                                                                        |
| `occasion_saved` (new)   | `kind` (`yahrzeit`, `birthday`, `other`), `is_new`, `on_account` (the date follows the account, or stays on the device), `date_entry` (**new**: `hebrew` for a date entered in Hebrew, `civil` for a date entered by its civil date and converted) |
| `occasion_removed` (new) | `kind`                                                                                                                                                                                                                                             |

Neither the name nor the date: they identify a person.

### Page not found: `not_found_viewed` (new)

`path`: the requested path, without the query string (it may carry an email
or a token). `$referrer` tells where the dead link came from.

### Tips: `feature_tip_shown`, `feature_tip_finished` (existing)

`tip` gets a **new value**, `zmanim-date`: the calendar under the date on the
times page; and four for the Mon parcours tutorial, `parcours-home`,
`parcours-page`, `parcours-create`, `parcours-program`, which are also sent
from the website.

### Team announcements: `announcement_poll_answered` (new)

A vote sent to a poll (see `docs/informations.md`), from the announcement
page, in the app or on the website.

| Property        | Values                                                           |
| --------------- | ---------------------------------------------------------------- |
| `id`            | the announcement's identifier                                    |
| `choices_count` | the number of options checked (1, except for multi-choice polls) |
| `changed`       | `true` if the device changes a vote already sent                 |

Not the choice itself: answers are counted in Firestore
(`announcements/{id}/votes`), and the backoffice displays them.

### Write to us: `support_reply_sent` (new)

The person follows up on one of their messages from the « Nous écrire » page
(`/contact`), in the app or on the website (see `docs/feedback.md`). The
first message is still `feedback_sent` (existing, unchanged).

| Property | Values                                                      |
| -------- | ----------------------------------------------------------- |
| `kind`   | the nature of the thread: `idea`, `bug`, `error` or `other` |

Not the text: it is in the thread, which only the backoffice reads.

## Audio classes: listening as a list, and the link to the texts

Classes are now listened to as in a listening app: a list becomes the
player's queue, the next episode plays automatically, a class already started
resumes where it was left off. And a class can name the library text it
studies (see `services/chiourTexte.ts`).

### `chiour_played` (existing, three more properties)

| Property                                          | Values                                                                                                                                                                 | Status         |
| ------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------- |
| `chiour_slug`, `chiour_title`, `duration_seconds` |                                                                                                                                                                        | existing, kept |
| `source`                                          | `chiour` (the class page), `serie`, `auteur`, `catalogue`, `reprise` (the « Reprendre l'écoute », "Resume listening", row), `texte` (the classes under a library text) | **new**        |
| `autoplay`                                        | true when the end of the previous class chained into it                                                                                                                | **new**        |
| `resumed`                                         | true when it resumes where it was left off                                                                                                                             | **new**        |

`source` is that of the action that started the queue: the classes it chains
keep it, and carry `autoplay`.

### `chiour_opened` (existing, one more property)

`texte_id` (**new**): the identifier of the text the class studies, `null` if
it has none.

### `chiour_text_opened` (new)

From a class, a series or the full-screen player to its text (« Lire le
texte », "Read the text").

| Property      | Values                                                |
| ------------- | ----------------------------------------------------- |
| `source`      | `chiour`, `serie`, `lecteur` (the full-screen player) |
| `chiour_slug` | the class, `null` from a series                       |
| `texte_id`    | the text's identifier in the catalog                  |
| `chapitre`    | the targeted chapter, `null` for the whole text       |

### `text_chiourim_shown` (new)

The « Cours sur ce chapitre » ("Classes on this chapter", or « sur ce
texte », "on this text") panel is displayed under a library text: the
denominator of listens started from a text (`chiour_played`, `source`
`texte`). Once per text and per chapter opened.

| Property         | Values                                     |
| ---------------- | ------------------------------------------ |
| `texte_id`       | the text's identifier                      |
| `chapitre`       | the open chapter, `null` on the whole text |
| `chiourim_count` | the text's classes                         |
| `chapter_count`  | those of the open chapter                  |

### `chiourim_filters_opened` (new)

The catalog's « Filtres » ("Filters") button opens its panel (topics,
rabbanim). `results_count`: the classes displayed on opening.
`chiourim_category_filtered` (existing) is still sent when a topic is chosen,
from this panel; `category` is `all` when it is removed.

### `chiourim_rav_filtered` (new)

A rav chosen (or removed) in the catalog filters.

| Property        | Values                                            |
| --------------- | ------------------------------------------------- |
| `auteur`        | the rav's name, `null` when the filter is removed |
| `results_count` | the classes displayed                             |

## Translations (October 2026)

The translation under the Hebrew (`composables/useTranslation.ts`,
`docs/traductions.md`): two new events, to know whether it is found, in which
language it is read, and therefore where to complete the French.

### `translation_toggled` (new)

The « Traduction » ("Translation") command in the toolbar, or the switch in
the reading settings.

| Property  | Values                                                                   |
| --------- | ------------------------------------------------------------------------ |
| `enabled` | `true` when turned on, `false` when turned off                           |
| `lang`    | the language of the open text's translation (`fr`, `en`), `null` if none |

### `translation_language_changed` (new)

Another language chosen in the reading settings, on a text translated into
both (the Tanakh, part of the Michna).

| Property | Values                           |
| -------- | -------------------------------- |
| `lang`   | the chosen language (`fr`, `en`) |

## Mon parcours

Programs, habits, calendar readings and daily texts, the day and the wall
(`/parcours`). The daily reading now lives there. Tracking that repeats from
one screen to another (checking, setting aside, arriving on the day) goes
through `src/services/parcours/tracking.ts`.

### `parcours_viewed` (new)

On arriving at Mon parcours ("My journey").

| Property           | Values                                                                    |
| ------------------ | ------------------------------------------------------------------------- |
| `objectives_count` | the current goals                                                         |
| `streak`           | the current streak, in days                                               |
| `signed_in`        | true with an account (without an account, everything stays on the device) |

### `parcours_wall_viewed` (new)

On arriving at the full wall. `weeks`: the columns shown.

### `parcours_day_opened` (new)

A day of the wall, opened to fill it in after the fact. `source`:
`parcours_wall` (the Mon parcours wall) or `parcours_full_wall` (the full
wall).

### `parcours_task_marked` (new)

A task checked or unchecked.

| Property   | Values                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| ---------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `done`     | true when it is checked                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| `kind`     | `program`, `habit`, `cycle`, `text`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| `source`   | from where: `home_deck_swipe` (the top card of the home page stack, swiped), `home_wallet_swipe` (a wallet card, swiped right or, to uncheck it, left), `home_sheet` (a card's sheet), `journee_row` (Ma journée, removed: no longer sent), `objective_swipe` (the day's or week's portion, swiped on a program page), `reader` (at the bottom of a reading opened from the parcours, the page pushed up past its end; also at the end of a service's text, with the « trois tefilot » habit), `sidour_swipe`, `sidour_line_swipe` and `sidour_undo` (**new values**: the Sidour page card or a row under it swiped right, and « Annuler » under it, with the habit), `parcours_wall`, `parcours_full_wall` (a day of the wall), `daily_page` (**new value**: « Marquer comme lu », "Mark as read", on the daily reading page); the home page « Lecture du jour » ("Daily reading") card, swiped, sends one per text |
| `days_ago` | 0 today, 1 yesterday...: what gets checked after the fact                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |

A task from the former daily reading (a daily text, a calendar reading),
checked on the same day, also sends `daily_reading_marked_read` (existing,
never documented), with its properties from that time: `marked`, `scope`
(`text`, `option` with `option: tehilim-jour`, `parasha_week`), `done_count`,
`total_count`, `all_done`, counted over the day.

### `parcours_task_skipped` (new)

« Pas aujourd'hui » ("Not today"), or its opposite. `skipped`, `kind`,
`source` (`home_sheet`, from a home page card's sheet; `journee` is no longer
sent: Ma journée only has "done" and "later" now).

### `parcours_task_postponed` (new)

« Plus tard » ("Later") on the home page: the card moves under the stack, for
the rest of the day. `kind` (the kind of goal, or `occasion`, `catch_up` for
an extra card), and `source`: `swipe` (the top card swiped left),
`wallet_swipe` (a wallet card swiped left), `sheet` (its sheet);
`journee_swipe` (a Ma journée row swiped left) is no longer sent, Ma journée
has been removed.

### `parcours_wallet_opened` (new)

The home page wallet, the day spread out. `source`: `swipe` (the stack pulled
down) or `day_bar` (the day bar tapped).

### `parcours_occasion_marked` (new)

An occasion card in the stack marked done, or undone: it doesn't count in the
day, the device remembers it.

| Property   | Values                                                                                                                                                                                                                                                                                                                                                 |
| ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `occasion` | `halevana` (the blessing of the moon), `omer` (the evening count), `hanouka` (the lighting), `tefila` (the service whose time it is, without the « trois tefilot » habit), `havdala` (**new value**: its row on the Sidour page, swiped), `chema` (**new value**: the bedtime Chema's card on the Sidour page, without the « Chéma du coucher » habit) |
| `done`     | true when it is done                                                                                                                                                                                                                                                                                                                                   |
| `source`   | `home_deck_swipe`, `home_wallet_swipe`, `home_sheet` (as in `parcours_task_marked`); `sidour_swipe` (the Sidour page card, swiped right), `sidour_line_swipe` (a row under it, swiped right), `sidour_undo` (« Annuler » under it), `reader` (the ring at the end of a service's text)                                                                 |

`birkat_halevana_opened` and `omer_opened` (existing) are still sent with
`source: home` when their card is tapped in the stack, as when they were
banners.

### `home_card_clicked` (existing)

`card` gains one more value, `parcours_task`: a card from the deck or the
wallet tapped, which opens its page (the text, the service). It then carries
`kind` (**new property**), the kind of goal: `program`, `habit`, `cycle`,
`text`; or `occasion` (the moon, the 'Omer, 'Hanouka) and `catch_up`
(« Rattraper », "Catch up") for an extra card. `daily_reading` is no longer
sent: the daily reading card gave way to the deck.

### `home_block_moved`, `home_block_hidden`, `home_block_shown` (new)

The home page to one's liking (edit mode, on the home page itself): a block
moved, hidden, or restored. `block`: `horaires`, `volumes`, `portes`, `reprendre`, `dates`,
`livres` (the pinned books), `ecoute` (« Reprendre l'écoute », the audio courses to resume);
and for a move, `to`, its new position (0 right under the day's deck).
`home_card_clicked` also takes `card: resume`, the « Reprendre » ("Resume")
block, `card: pinned_<corpus>` (`pinned_sidour`, `pinned_talmud`...), a
pinned book opened (the corpus of the section or of the text), and
`card: listening_resume`, a course resumed from « Reprendre l'écoute ». `card: announcements` is no longer sent: the announcements link left
the bottom of the home page (it remains in the website footer and in the
app's profile); an announcement's card, for its part, still sends
`announcement_opened`.

### `home_book_pinned`, `home_book_unpinned` (new)

A book pinned to the home page, or taken off it (edit mode, under the
« Livres épinglés » block).

| Property | Values                                                                                                          |
| -------- | --------------------------------------------------------------------------------------------------------------- |
| `kind`   | `section` (a whole section of the library), `text` (one text of the catalog), `prayers` (« Les trois offices ») |
| `corpus` | `sidour`, `tehilim`, `michna`, `talmud`, `tanakh`, `moussar`, `halakha`, `moadim`, `brahot`                     |

### `parcours_units_marked` (new)

The boxes of a portion, checked one by one on the page of a weekly program
(« Où j'en suis cette semaine », "Where I am this week"). `units`: the units
read today; `source`: `objective_cells`.

### `parcours_read_ahead` (new)

The rest of a program read ahead: the next portion, opened through « Lire la
suite » ("Read on", at the bottom of a completed portion, on the program
page, or the home page volume tapped once the day's portion is done) and
marked as read at the bottom of the reading.

| Property | Values                                  |
| -------- | --------------------------------------- |
| `corpus` | `michna`, `talmud`, `tanakh`, `tehilim` |
| `units`  | the units of the portion read ahead     |

### `parcours_objective_created` (new)

| Property                                         | Values                                                                                                                                                                                                                                                            |
| ------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `kind`                                           | `program`, `habit`, `cycle`, `text`                                                                                                                                                                                                                               |
| `corpus`, `rhythm`, `parts_count`, `texts_count` | a program: `michna`, `talmud`, `tanakh`, `tehilim`; `daily`, `weekdays`, `weekly`; the parts chosen (sedarim, tractates, books); the texts they make up                                                                                                           |
| `preset`, `days_count`                           | a habit: `tefilot`, `chema-al-hamita`, `tsedaka`, `chmirat-halachon`, `limoud` (a study time, **new**), `custom` (« Avec mes mots », "In my own words"); `tefilin` and `birkat-hamazon` are no longer sent (creation no longer offers them); its days in the week |
| `cycle`                                          | a calendar reading: `tehilim-week`, `tehilim-month`, `parasha`; `parasha-aliyot` (**new value**), the chnei mikra one aliya per day                                                                                                                               |
| `text_id`                                        | a daily text; `texts_count` tells how many were picked at once (one event per text)                                                                                                                                                                               |
| `source`                                         | **new property**: `daily_page`, a text added from the daily reading page (« Modifier ma liste », "Edit my list"); when absent, the goal comes from the creation page                                                                                              |

### `parcours_objective_paused`, `parcours_objective_removed` (new)

`kind`, and for the pause, `paused` (true when paused, false when resumed).
On removal, `source` (**new property**) is `daily_page` for a text removed
from the daily reading page; when absent, the goal was put away from its
settings.

### `parcours_program_updated` (new)

A program edited: `field` is `end` or `rhythm` (the pace restarts from
today).

### `parcours_light_unlocked` (new)

A streak light earned (the candle, the lantern... see
`services/parcours/lights.ts`): the record has just crossed a threshold, and
its sheet slides up. Once per threshold and per device; nothing when the
record jumps by several days at once (the count read again on a new device).

| Property | Values                                                                                                               |
| -------- | -------------------------------------------------------------------------------------------------------------------- |
| `light`  | `candle`, `lantern`, `menorah`, `lighthouse`, `moon`, `sun`, `stars`, `galaxy`, `supernova`, `quasar`, `first-light` |
| `days`   | the threshold crossed, in consecutive days: 3, 7, 14, 21, 30, 50, 75, 100, 150, 250, 365                             |
| `streak` | the current streak                                                                                                   |

### `parcours_lights_opened` (new)

« Mes lumières » ("My lights") opened. `source`: `parcours` (the Mon parcours
light, tapped), `profile` (the profile light, tapped: on the circle in the
app, in the banner on the website), `celebration` (« Voir mes lumières »,
"See my lights", from the sheet of an earned light).

### `parcours_caught_up` (new)

A backlog caught up.

| Property   | Values                                                                                                                                                                         |
| ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `option`   | `week`, `remaining`, `oneDay`, `pushEnd`, `done`                                                                                                                               |
| `behind`   | the units behind                                                                                                                                                               |
| `remember` | true if the user chose to do it this way without being asked                                                                                                                   |
| `source`   | `objective` (a program's « Rattraper » sheet), `home_deck_swipe`, `home_wallet_swipe` or `home_sheet` (the home page « Rattraper » card, marked done: `option` is then `done`) |

### `parcours_progress_edited` (new)

A program's units ticked or unticked in « Ce qui est lu » ("What you've
read", the button « Cocher ce qui est lu » of a program's page,
`ProgramUnitsSheet.vue`), or the last change undone. It tells whether
people fix a portion swiped by mistake, or tick what they read in their own
book.

| Property    | Values                                                                   |
| ----------- | ------------------------------------------------------------------------ |
| `corpus`    | `michna`, `talmud`, `tanakh`, `tehilim`                                  |
| `direction` | `read` (forward), `unread` (backward), `undo`                            |
| `units`     | the units moved (0 for `undo`)                                           |
| `scope`     | `unit` (a unit tapped), `text` (a whole text ticked or unticked), `undo` |

### `parcours_reminders_opened` (new)

« Les heures de ma journée » ("The hours of my day") opened, in the app.

| Property       | Values                                                                                                                                                                                             |
| -------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `source`       | `parcours_header` (the alarm clock at the top of Mon parcours), `parcours_line` (the line under the light), `daily_page` (the bottom of the daily reading), `settings` (the notification settings) |
| `active_count` | how many points of the day ring, when it opens (0 to 7)                                                                                                                                            |

### `parcours_reminder_set` (new)

A point of the day turned on or off, or given an hour (« Enregistrer »).

| Property | Values                                                                             |
| -------- | ---------------------------------------------------------------------------------- |
| `slot`   | `wake`, `chaharit`, `noon`, `minha`, `arvit`, `bedtime`, `day` (the day's summary) |
| `on`     | true if it rings                                                                   |
| `kind`   | `fixed` (a fixed hour) or `zman` (tied to a zman)                                  |
| `zman`   | the zman it follows (`sunset`, `tzeit`...), null for a fixed hour                  |
| `offset` | the minutes from the zman, negative before, null for a fixed hour                  |
| `hour`   | the fixed hour (0 to 23), null when tied to a zman                                 |

### `parcours_reminder_opened` (new)

A reminder of the day touched: it opens the home page. `slot`: as in
`parcours_reminder_set`.

### `parcours_reminders_migrated` (new)

The evening reminder of the server carried over to the reminders of the
day, once per device. `daily` (boolean): its fixed hour was on, and became
the day's summary. `sunset` (boolean): its call before the chkia was on,
and became the Min'ha point.

### What becomes of the daily reading events

The `/bibliotheque/lecture-du-jour` page had given way to Ma journée, itself
removed since; it is back, fed by Mon parcours. What it sent continues when
the screen continues:

- `daily_reading_viewed` and `daily_reading_marked_read`: see above;
- `reminder_settings_opened`, `reminder_enabled`, `reminder_enable_failed`,
  `reminder_disabled`, `reminder_disable_failed`: the evening reminder's
  card, at the bottom of Mon parcours. It gave way to the reminders of the
  day (`parcours_reminders_opened` and the events below): no longer sent by
  the app, still sent by versions already installed;
- `daily_reading_configured` (building the list), `daily_reading_tab_switched`
  (« Aujourd'hui » and « Cette semaine », "This week") and
  `daily_reading_offline_prompt` (the dialog for a text added without being
  downloaded) no longer have a screen, and are no longer sent. The list is
  now built through `parcours_objective_created` and
  `parcours_objective_removed` (`kind` `text` or `cycle`), and texts missing
  from the device are offered through the Mon parcours banner
  (`offline_download_started`, `scope` `parcours`).

## Store rating (December 2026)

The store's own rating window, asked at a good moment in the iOS and Android
apps (docs/app-native.md, "Store rating"). Never sent on the website.

### `store_review_requested` (new)

The app asked the store for its rating window. Whether the window appeared,
and whether the person rated, is not known: the stores do not say.

- `trigger`: the moment that led to it. `reading` (a reading of a minute or
  more, back on a calm page) or `task_done` (a « Mon parcours » task checked
  as done for today).
- `usage_days` (number): distinct days of use on the device at that moment.
- `request_count` (number): how many times the app has asked, this one
  included (at most 3).

## Update window at launch (December 2026)

What the app shows at launch for a store update (docs/app-native.md,
"Update windows at launch, by kind of update"): the screen of a required
major update, or the window at the foot of the screen for a minor one. App
only.

### `app_update_prompt_shown` (new)

A window showed, or one of Google's update flows was started.

- `flow`: `play_flexible` (Google's sheet, Android), `sheet` (the app's own
  window, iOS or Android without Google's sheet), `ready` (the app's
  window offering the restart of a downloaded update, Android),
  `play_immediate` (Google's immediate flow for a major update, Android) or
  `required` (the app's screen of a major update).
- `store_version`: the store's identifier (version on iOS, versionCode on
  Android).
- `installed_version`: the version installed.

### `app_update_prompt_answered` (new)

- `flow`: as above.
- `answer`: `update` (« Mettre à jour », accepted in Google's sheet, or
  « Redémarrer ») or `later` (« Plus tard », Google's « Non merci », or the
  window closed).
- `store_version`: as above.

### `app_update_restart` (new)

« Redémarrer » pressed on Android: the downloaded update is being installed.

- `store_version`: as above.

### `app_update_store_opened` (changed)

Gains `source`: `banner` (the banner at the head of the app), `sheet` (the
window at the foot of the screen) or `required` (the screen of a major
update).

## Bookmark from the commentaries (December 2026)

On the study desk, while the commentaries are open, a touch on a verse no
longer brings the bubble of commands: the head of the commentaries carries
the bookmark of the passage studied instead.

### `passage_action` (existing, sent from one more place)

The head's bookmark button sends the same values as the bubble's:
`bookmark_added` or `bookmark_removed` for `action`, no new property. The
bookmark itself is still counted by `bookmark_added` / `bookmark_removed`,
sent by the bookmark store whatever the button.

## Bookmarks page: taking away and looking (December 2026)

The bookmarks page now only shows the library's bookmarks, and lets one take
a bookmark away (the book in front pulled out of the wheel, Delete, or
« Retirer » in the look at its verse) and look at its verse (a long press, a
right click or the context menu key). See `docs/design.md`, « Your
bookmarks, a wheel of books ».

| Event                | Property  | Values                                                  | Status  |
| -------------------- | --------- | ------------------------------------------------------- | ------- |
| `bookmark_removed`   | `source`  | `bookmarks_page`: taken away from the wheel or its look | **new** |
| `bookmark_removed`   | `text_id` | the text's id in the catalog, as from the reader        |         |
| `bookmark_removed`   | `corpus`  | `tehilim`, `michna`, `talmud`, `tanakh`...              |         |
| `removal_undone`     | `what`    | `bookmark`, as in the reader: « Annuler » put it back   |         |
| `bookmark_previewed` | `text_id` | the text's id in the catalog                            | **new** |
| `bookmark_previewed` | `corpus`  | `tehilim`, `michna`, `talmud`, `tanakh`...              | **new** |
