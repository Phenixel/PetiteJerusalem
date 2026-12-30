# Design guidelines

This document is the reference for how the site and the app look. It says
what we use, and above all what we no longer use. Every new page fits into
it; every exception is discussed and written down here.

The guiding thread fits in one image: Jerusalem stone. Plain, warm surfaces
laid flat; solid colors that catch the eye where action is needed; nothing
hazy.

## 1. The background, the surfaces

| Role                          | Token                    | Light        | Dark          |
| ----------------------------- | ------------------------ | ------------ | ------------- |
| Page background               | `--color-bg-beige`       | `#fff9f3`    | `#111827`     |
| Surface (card, panel, window) | `--color-surface`        | `#ffffff`    | `#1f2937`     |
| Soft surface                  | `--color-surface-soft`   | `#f8f5ef`    | `#273244`     |
| Text                          | `--color-text-primary`   | `#35312a`    | `#f3f4f6`     |
| Secondary text                | `--color-text-secondary` | `#6d6759`    | `#9ca3af`     |
| Rule                          | `--color-line`           | black at 8 % | white at 10 % |

A surface stands out from the background through its shadow, never through a
border. The three shadows (`--shadow-card`, `--shadow-card-hover`,
`--shadow-pop`) are tinted warm to stay in the beige family.

### The card is clickable, and says so without an arrow

A card leads somewhere: it is a link or a button, entirely, margins
included. The little gray chevron at its end only repeated what the card
already made clear; it added a target that is not one (the click works
everywhere) and it stole room from the content. There are none on cards
anymore.

Three arrows remain, because they do not say "clickable":

- **direction** (the next chiour, the previous chapter, the following month);
- **expansion** (an arrow that rotates on a block that opens);
- the **list row** in a panel (the profile pages), which has neither frame
  nor shadow and where the chevron is the only mark of the link.

Corollary: a block that leads nowhere is not a clickable card. It may remain
a surface (a settings panel, a form), but it never takes `card-hover`, whose
deepening shadow promises a click.

### A command placed in a text carries its name

In a text, an icon alone does not read as a command. The reader sees an
ornament of the passage, one more mark in a page that already carries many
(verse numbers, stage directions, cross-references), and does not tap it.
The Kotel compass and the tefilin mirror sat next to their titles without
anyone guessing they could be touched.

A command placed in a text is therefore a pill in the theme color, carrying
its drawing AND its name spelled out: « Direction du Kotel » ("Direction of
the Kotel"), « Miroir » ("Mirror"), the scroll of a paragraph. The
background, even a light one, sets it apart from the text; the name says
what it does before it is touched.

At a passage's title, it sits opposite the title, at the end of its line,
and not stuck to the last word: stuck there, it passes for the rest of the
title. Its size does not follow that of the text being read, unlike the pill
of a scroll, which lives in the flow of reading: a title command is an
interface object, and two of them look exactly alike, on any page and at
any reading size.

### The frame must be earned

Not everything has to be in a card. A card says "here is an answer to a
question you are asking yourself": my reading for today, the upcoming time,
a session in progress. It holds a piece of data, a state, something that
changes.

A mere place to go is not one: the site's three doors, on the home page, sit
directly on the beige, nothing between them but a gap, with the title taking
on color on hover while the drawing comes alive. No rule either: a line
between them redrew the boxes they had just been taken out of. Framed, they
competed for attention with
the dashboard cards and the page became a stack of boxes; without a frame,
the only white surfaces are the ones that answer, and the page reads in two
steps.

Nothing else signals the click: no chevron at the end, no arrow appearing on
hover. The color that comes onto the title is enough, and on a touch screen
none of these marks show anyway.

In the app, these three doors fit on a single line, a drawing and a title,
without the introductory sentence: the screen is narrow, the bottom bar
waits just below, and you know what the library is once you have installed
the app. The sentence serves the site visitor, not the regular.

On the times page, two appointments likewise take a frame amid the lines of
the day: rest (Chabbat, a holiday, with its start and end) and the fast (its
start and end). These are not moments of the day but appointments of the
week, and both announce themselves the day before, at the bottom of the
page, then move ahead of the times on the day they begin: on Friday, the
candle-lighting time is what you come to check; on the eve of a fast, you
look up until what time you can eat.

### The instructions do not hold the page

An explanation is read once. « Instructions », laid out in full between the
progress of a chain and the list of its texts, pushed the texts down by four
lines on every visit, including for the regular who has long known how to
reserve. It joins the row of pills describing the chain (the type, the
deadline, the creator) and opens in a window when touched.

And it shows rather than explains: each gesture (search, reserve, return,
mark as read, read) plays out in miniature, in a **drawn** screenshot
(`src/components/mock`), which follows the theme and the language, weighs
almost nothing and does not age from one redesign to the next as a video
would. A sentence alone ("check the boxes to reserve") does not say much
until you have seen the box get checked.

Hence the rule of this row: a pill **states**, except the one that carries
an **icon**, which **opens**. Nothing else distinguishes it, neither chevron
nor arrow; on hover its tint darkens, and on a touch screen the icon is
enough.

A **number that counts people opens onto their names** in the same way: the
progress bar says how many take part, touching it says who, and where each
one stands in their readings.

Corollary: what no longer offers anything disappears instead of being
grayed out. The random draw card disappears when all the Tehilim are taken,
rather than offering a grayed-out button. In « Je participe » ("I'm taking
part"), the chain expanded by default is the first one where I still have
something to read, not the first in the list: one I have fully read no
longer expects anything from me. And the library's « Reprendre ma lecture »
("Resume my reading") row offers only the last one: closing it makes it
disappear, it does not walk back through the history text by text (each
text, for its part, always reopens where it was left).

Same rule for « Comment ça marche » ("How it works"), the timeline on the
reading-sharing page: it now only shows to those discovering it. It
withdraws for good as soon as the principle is known, through « J'ai
compris » ("Got it") under the timeline, or on its own at the first session
created or joined; the device remembers it (`useShareHowItWorks`,
`shareHowItWorks.test.ts`).

### A tip plays out on the page, once

The introduction says what the app contains; it cannot say how each screen
is handled. A times row you pull to set a reminder, the round button on a
reading page that opens the table of contents and the settings: nobody
guesses a gesture, and a command nobody knows about serves nobody. These two
had been explained nowhere, and so were never used.

The tip therefore plays out **where the command is**, the first time you
arrive on the page (`FeatureTour.vue`, `useFeatureTips`): a veil darkens the
page, a spotlight cuts out the command, a border in the theme color breathes
around it, and a bubble with its arrow says in two sentences what it does.
Four rules hold it:

- **the command stays live under the spotlight.** The veil is not painted
  there: touching it does what it usually does, and the tip moves to the
  next step or goes away; you have understood. It also **shows** when it
  can: on the times page, a drawn finger (`MockTouch`) lands on the first row, pulls it to the
  left up to its bell and lets go, for the length of the step, then the
  city name, which is the button that changes it, takes the spotlight; on a
  reading, the tip opens the panel to light up the text download, then the
  settings circle;
- **it can be skipped with one gesture**: « Passer » ("Skip"), the veil,
  Escape or the Android back button. The veil only listens once the tip has
  settled (`VEIL_GRACE_MS`): a tap in the instant it appears is the previous
  gesture continuing (the times arrow tapped one more time), and it used to
  close the tip for good before it had been read. « Suivant » ("Next") or
  « Compris » ("Got it") take it to the end. Never more than two or three
  steps. A step with no command to light up (pinching the text, the double
  tap) places the bubble in the middle and **shows** the gesture in a drawn
  screenshot (`src/components/mock`);
- **once per device, and only one per app opening.** Once closed, it is
  recorded as seen (in both storages, see docs/app-native.md), even if you
  leave the page midway: a tip that comes back is no longer help. And four
  bubbles in a row while changing pages would be a tutorial nobody asked
  for: the next one waits for the next opening (an app relaunch, or a
  return to the foreground after half an hour elsewhere). On the same page,
  one tip can wait for another: the reading gestures come one opening after
  the menu. « Revoir les astuces » ("See tips again", in the help
  center) puts them back in play, page by page;
- **« Plus tard »** ("Later"): you do not always have time to read. The
  bubble withdraws without counting the tip as seen, and it comes back, on
  the same page, at the next opening;
- **never on top of something else**: not the introduction, not an open
  window, not another tip, not a command off screen; and it waits for the
  page to settle. Under the introduction, it waits for it to close: that is
  the case of the home page tip, at the first opening.

**The Mon parcours tutorial** (`useParcoursTours`) is an exception to two
rules. Its gestures cannot be guessed (swiping a card, pulling the stack,
long-pressing a volume, pinching the wall): one tour per screen, of three
or four steps, on the first visit to each; the home page (the stack, the
day bar, the light, the shelf), Mon parcours (the light, the wall, the
shelf, « Nouvel objectif » ("New goal")), Nouvel objectif (finishing a text,
a cycle, a habit), a program (the portion, « Rattraper » ("Catch up"),
« Lire la suite » ("Read on"), « Modifier » ("Edit")). A step whose command
is not on screen (no backlog, nothing further to read) is skipped. And it
also shows **on the site** (`web`): nobody arrives there from a search
engine with an account, and the gestures are the same. On the home page, it
comes before the settings tip, which waits for the next opening. The
commands are found by their `data-tour` marker.

The home page carries the first one: where the app is adjusted to your
taste (the tab at the bottom right, theme, font, dark mode), then the
account, what it brings (sharing readings, the daily reading, your settings
on another device) and, above all, that it is not mandatory. It lights up
the « Créer un compte » ("Create an account") button as long as the home
page shows it, and is not offered to those who already have an account.

The others, each on its own page: the times (the reminder by gesture, the
location), the calendar (your own dates, which come back on the home page
and send reminders), the reading (the menu, reading offline, the settings;
then the gestures, one opening later), reading sharing (creating a chain,
joining one, the first in the list under the spotlight) and the daily
reading (composing your list, the reminder bell). A tip only presents what
the page offers: no reminder on the site, no download when the text has
none.

A tip can also be **called up by a gesture** rather than by arriving on the
page: the one for the times calendar (`zmanim-date`) only shows on the
third tap in a row on a day arrow. People were seen tapping the arrow up to
37 times to reach a Chabbat or a holiday, the calendar remaining ignored
under the date title (`docs/audit-usage-posthog-2026-10.md`, 2.3). The
spotlight lands on the date, which is the calendar button; whoever has
opened it on their own will never see it. The others' rules apply to it:
once per device, only one per app opening.

Native app only, like the introduction: a site visitor arrives through a
specific page, and a bubble across what they came to read would be a
nuisance. `?tips` in the address forces them wherever the command exists (or
`?tips=reading-gestures` for a single one), to show and try them on the
preview channels.

### The introduction sets things up first; gestures come last

The first-opening introduction (`OnboardingFlow.vue`) sets a few settings,
says what the app contains, then shows the gestures to those who want to see
them. It used to have six pages, consent included, with animated
screenshots from the third one: nearly half of people skipped it, almost all
from the first page after consent. It now has five, each one short:

- **consent**, in three lines, because it requires a choice;
- **settings**: the language, light or dark, the theme and higher
  contrast, nothing more (`AppearanceSettings essentials`). Higher contrast
  is there from the first launch because whoever needs it cannot read the
  rest comfortably until it is on. Fonts and holiday themes wait in the
  profile;
- **texts to take along**, the only setting that does something;
- **the essentials**: the library, the times, the daily reading, one line
  each, and the button that composes the daily reading;
- **gestures**: the reading menu, pinching, double tap, as screenshots, with
  the texts of the reader's tips.

The pages are short so that people read them. Every page can still be
skipped: a discreet « Passer » ("Skip") at the top right, and Escape. Skipped
from the consent page, the choice is left open and the bottom banner asks it
once the introduction is closed; skipped later, everything it sets is found
again in the screens concerned, and the gestures come back as tips on the
reading page. A new page must earn its place against the others, and what is
learned by doing goes with the gestures, not before.

« Continuer » is pinned to the bottom of the screen, on a bar of the page's
own background with a hairline on top, so it is always in view. On a page
taller than the screen (the settings on a small phone), it first scrolls down
by about a screenful to show the rest, and only moves on once the end of the
page is in view. Before that, it sat at the end of the page: on iPhone (4.1.0
and 4.1.1), people tapped all over the settings titles without ever finding
it. The titles stay plain text, not buttons.

### What's new plays once, after the update

When an update moves things around, those who knew the app before must be
told where things went: 4.0 moved the library and the classes under
« Étude » and gave the Sidour its own tab, and a reader looking for
« Bibliothèque » in the bar would not find it. The first launch after the
update plays a video of about a hundred seconds on what changed
(`WhatsNewVideo.vue`, `useWhatsNew.ts`), in the reader's language: where the
tabs went first, then what is new.

- **Once, and only to those who are updating.** A fresh install sees the
  introduction, never this video: it shows a change to someone who never
  knew the app before it. The device notes the version it played, and its
  card at the top of the help center plays it again (see "The help center
  shows how, part by part"); its last screen says where to find it.
- **Nothing shows while it loads, and the app stays usable.** The video is
  served by the site (`public/videos/`), not bundled: a few megabytes per
  language, for over a minute and a half of viewing. At launch, the screen
  only appears once the video can play; offline, nothing shows and nothing is
  noted, and it plays at a later launch. While it loads, the page behind
  keeps its scroll and its back gesture: the overlay only holds the app once
  it is on screen (`whatsNew.test.ts`, "while nothing shows"). The wait is
  twenty seconds, then as long again as bytes keep arriving, up to a minute:
  a download too slow for one turn is worth another, a request that brings
  nothing is not.
- **It is written to be read.** Every change is said in a sentence on the
  screen; the music only goes with it. Where the system refuses sound
  without a touch, it plays muted and offers « Activer le son » ("Turn the
  sound on").
- **One can always leave.** The button at the top, the Android back
  gesture, Escape. Come on its own at launch, the video is skipped:
  « Passer » ("Skip"); asked for from the help center, it is closed:
  « Fermer » ("Close"). At the end, « C'est parti » ("Let's go") closes it,
  « Revoir la vidéo » ("Watch again") replays it and « En savoir plus »
  ("Learn more") leads to the page of the version, its passages and their
  questions (see "The help center shows how, part by part"); opened from
  that page, it does not offer the way back to it. The page behind does
  not move.
- **It wears the page background** (`bg-bg-beige`), the same as the video's,
  so the bars above and below the picture on a tall phone do not show.

The video is made with the promotional videos (section 11, `promo/`, the
`nouveautes-*` compositions) from the app's own screens. A next one changes
`WHATS_NEW_VERSION` and is published under its name, in the three languages
(`whatsNew.test.ts` checks that the files the code asks for exist).

**The site must serve it cacheable.** iOS plays a video only from a server
that answers a byte range with a 206, and Firebase Hosting answers ranges
only for a file its CDN may cache: under the `no-cache` of the catch-all,
every launch of the iOS app failed to load the 4.0 video from 4.0 on (376
launches, 53 readers, none of whom saw it, while the Android app, which
streams the file whole, played it). Media files therefore carry their own
headers in `firebase.json` (`public, max-age=604800`, plus the cross-origin
header the webview needs for what it reads from the site, as the texts and
the fonts do), and `whatsNew.test.ts` holds the rule. The iOS app has played
the video since those headers went live (first starts on 18 November, none in
the 30 days before), but not at every launch: some launches still wait out
their minute with nothing playable. When it does not load, the way out
therefore says what failed and how far the load got (`error_source`,
`error_code`, `ready_state`, `network_state`, `buffered_seconds`, `waited_ms`:
see `docs/tracking-plan.md`), so the next failure is readable without a
device: a request that answered nothing is not a download too slow to
finish.

**And the webview must be asked to play it.** That reading named the rest:
every launch that ran out on `v4.0.2`, the first release to carry those
properties, reported `ready_state: 1` (the metadata of the file had arrived),
`network_state: 1` (nothing was in flight) and `buffered_seconds: 0` (not one
second of media had come), seventeen launches by seven readers over fourteen
days. WebKit does not honour `preload="auto"`: it reads the metadata, goes
idle, and waits to be played before it fetches any media; Chromium, and so
the Android app, loads ahead and plays. Waiting for `loadeddata` or `canplay`
before calling `play()` therefore waited for data nothing would go and get,
and the same reader would fail one launch and play the next, depending only on
whether the file was still in the webview's cache. The video is asked for as
soon as its metadata is there (`loadedmetadata`), and the screen still only
appears once it really plays, so a video that does not come still shows
nothing (`whatsNew.test.ts`, "a webview that waits to be asked").

### The help center shows how, part by part

The app has grown rich enough that much of it stays obscure until someone
explains it: a card swiped to say a prayer is done, a reading bar that
slides, home page blocks that move under a long press. A tip shows a
gesture once, where it happens; the help center (`/aide`,
`HelpCenterPage.vue`) is where one comes back to it, at any time, on the
site as in the app. How to add to it: `docs/help-center.md`.

- **Reached from the profile.** Its row opens the profile's Help group,
  then « Les nouveautés de la 4.0 », the page of the version, one touch
  away, then « Nous écrire »; on the site, the footer links to it. The profile
  tab stays lit on its pages, as on the profile's sub-pages. Its guides are
  in the bundle: it opens offline and without an account.
- **What's new first.** At the top, the "what's new" video as a card
  (`WhatsNewCard.vue`): its own poster in its 9:16 format, the play button
  on it, « Regarder » ("Watch") spelled out, the whole card playing it.
  Whoever skipped it at launch finds it here.
- **Each version, passage by passage.** Under the card, « Les versions »:
  a row per version (« La 4.0, passage par passage »), opening its page
  (`/aide/nouveautes/4.0`, `HelpVersionPage.vue`). What the version
  changes in two sentences, the video's card, then its passages in the
  video's order, as questions people ask: a card per passage, closed, its
  title and where it starts in the video (« 0:20 », the theme color, in
  figures that keep their width) on the side where one reads from, the
  chevron at the other end. Opened, « Revoir ce passage » (the play
  triangle and its name, solid: the one command of the card) plays the
  video from that point; then the questions, in the text color and bold,
  each answer under it in the secondary color, a fine rule between two;
  then the guide that explains it further (the book and its title) and the
  way into the app (its name and the arrow). A FAQ that reads like the
  video: whoever wants one answer goes to the passage that shows it,
  without watching a hundred seconds again. All closed, the sixteen
  passages fit in two screens; an address ending in a passage
  (`#calme`) opens on that one, for a link from a guide or a message. A
  passage the language's video does not show (the translations, in the
  Hebrew one) keeps its questions, without the command. An older version's
  page keeps its questions without the video: only the current one is
  served.
- **Frequent questions, answered short.** After the versions,
  « Questions fréquentes » ("Frequently asked questions", a heading in
  Playfair, like « Guides » below it): a panel per topic (the app, reading
  and praying, the times, reading together, your settings), like the
  guides, each row a question in the reader's words with the chevron that
  turns as it opens. Opened in place, its answer in two sentences at most,
  then the guide that explains more (the book and its title) and the way
  into the app. Closed, the questions read as a list one scans; no answer
  is a page of its own, nobody leaves the list for two sentences. An
  address ending in a question (`/aide#compte`) opens on it: the team
  answers a message with a link (`HelpFaq.vue`, `content/help/faq.ts`).
- **Guides by part of the app.** Grouped by topic (finding your way, the
  home page, the prayer, reading, Mon parcours, the times, reading
  together) like the
  profile's groups: a panel per topic, a row per guide with its title and
  one line of what it is about, the chevron of a row that opens a page. A
  guide is a page of its own (`/aide/<slug>`): its topic in the theme color
  above the centered title, its summary, then its points.
- **It shows rather than explains.** A point is a title, two sentences and,
  when it is a gesture, its drawn screenshot playing above them
  (`src/components/mock`): the drawings of the introduction and of a
  chain's instructions, which follow the theme, dark mode and the language,
  weigh almost nothing and do not age from one redesign to the next. 4.0
  added six: the tab bar and Étude's tabs, the card swiped « C'est fait »,
  a home block carried under a long press, the reading bar slid, a times row
  pulled to its bell, the end of a service pushed up until it is said. Like the introduction's, they loop on their own: they
  are the explanation. When less motion is asked for, each stands still on
  its key moment (the card at its threshold, the block lifted).
- **The app's own words.** A guide that explains a gesture a tip already
  explains borrows the tip's sentences (an i18n key rather than a new text):
  the two must say it the same way, in the three languages.
- **A way in.** A guide ends on a command into the part it explains
  (« Modifier l'accueil », « Voir les horaires »), its name spelled out,
  then on other guides, its topic first.
- **The videos are YouTube's, listed by the site.** The team's tutorials
  are YouTube videos, listed in a file the site serves
  (`public/help/videos.json`), not in code: a new one reaches the installed
  apps when the site is deployed, the app falling back on the list of its
  build when offline. A video is a card: its picture, its title and its
  length, opening YouTube (its app, on a phone); no player in the app and
  no cookie, only the picture loads. One that goes with a guide also shows
  at its end. No video, no section: nothing announces videos to come.
- **What shows once comes back from here.** In the app, « Revoir
  l'introduction » and « Revoir les astuces » moved from the profile to the
  help center, with the video. At the bottom, « Nous écrire », for a
  question no guide answered.

Held by `src/__tests__/helpCenter.test.ts` (the guides in three languages
and typeset, their screenshots and links, the list of videos) and
`helpCenterPages.test.ts` (the card plays the video, the videos only when
there are some, an unknown guide leads back to the help center, the
questions closed and opening on their answer, `#compte`); the page
of a version by `helpCenter.test.ts` (« the pages of the versions »: a
passage for every chapter of the video and the other way round, its texts
in three languages) and `helpCenterPages.test.ts` (« the page of a
version »: closed passages, a passage playing from its start, `#fin`).

### Neighboring pages, a set of tabs

The app's bottom bar holds four tabs, not one more: Accueil (Home), Sidour,
Étude (Study) and Profil (Profile), with the times circle in the middle (see
"The navigation banner"). Pages that belong together therefore do not all
have a place there, and they ended up impossible to find: reading sharing
was only reachable from the home page, the holiday calendar through a small
link lost under the times title. They are grouped together, where you
already are (`PageTabs.vue`, native app only):

- **Bibliothèque** (Library), **Chiourim** and **Partage** (Sharing), at the
  top of Study: reading a text, listening to a class, sharing a reading
  among several people;
- **Horaires** (Times) and **Calendrier** (Calendar): today's times, or the
  year's holidays.

On the site, these tabs are not used: the banner leads there in one click
(the holiday calendar has had its own entry there since).

Three tabs did not fit with the two-tab padding: « Bibliothèque »,
« Chiourim » and « Partage » needed about 356 px for 327 on a 375 px phone.
Each tab therefore has 16 px of padding on each side (`px-4`), and all three
fit in all three languages.

Changing tabs makes **the white pill slide** from the tab left to the one
touched, stretching to its width: the new tab's bar (another page, hence
another instance) picks up the position recorded on touch. Arriving any
other way (bottom bar, link), the pill is simply in place, without movement
(see "Motion answers a gesture").

Two rules hold there:

- these are two **real pages**, not two panels. Each keeps its address, and
  hence its shareable link, its Android back behavior and its scroll
  restoration; the tab only links them.
- the tabs **stand in for the title** on these pages. « Lecture »
  ("Reading") above « Bibliothèque » said the same thing twice and cost two
  lines at the top of a phone screen; the `h1` remains, as `sr-only`, for
  screen readers.

### A page title is centered

On the site as in the app, a page's title is centered, and what serves it
(the location the times are computed for, an explanatory sentence) stays
centered beneath it. A page that aligned its title left while the others
centered it gave the impression of having been forgotten.

The commands that accompany it are real buttons (`btn`), centered in turn:
as small colored links, on a phone, nobody saw that they could be touched,
and thumbs missed them.

Under the times title, the location fits on **one line**: the city name,
which is the button that changes it, and « Ma position » ("My location"),
which picks it up. Both are small buttons (`btn-sm`), and the second says
only that: « Utiliser ma position » ("Use my location") and « Actualiser ma
position » ("Update my location") wrapped the button onto the next line as
soon as the city had a slightly long name, and the distinction only matters
for the label read by a screen reader. If the city name still does not fit,
it is the one that gives way, clipped, rather than the line wrapping: it is
one of the physically fixed boxes where truncation remains allowed (see
"Nothing gets cut off").

The sentence saying what these times are and what happens to the location
does not hold the page either: a small "i", next to the coordinates, opens
it in a window (see "The instructions do not hold the page"). A location
refusal, on the other hand, stays in plain view: it is urgent, and it
changes what is displayed.

In the bottom bar, the Study tab stays lit on the library, its corpora, the
chiourim and all of sharing; the Sidour tab, on its page and on each
liturgy text, even though these texts live under /bibliotheque
(`config/navSections.ts`: the address decides, since RouterLink's
`active-class` compares declared routes and not addresses). Held by
`src/__tests__/bottomTabBar.test.ts`.

### The app's home page greets; it does not pitch

In the app, the home page for a signed-out visitor opens on a greeting
(« Bonjour », « Bonsoir »: "Good morning", "Good evening"), aligned left like
that of a signed-in visitor, and on the account buttons at regular size. The
site's hook (big title and introductory paragraph) does not appear: whoever
has installed the app no longer needs convincing, and those lines pushed the
times and the three doors below the fold. The site, for its part, keeps its
centered hook.

### The site's home page shows the app with its own objects

A visitor without an account may be discovering the site: the home page
presents it, for them and for the search engines. A visitor with an account
sees their dashboard, as in the app, and none of this.

- **The top.** On a computer, the hook (the big title, the paragraph, the
  account buttons) on the left, and the information of the moment on the
  right. On a phone, that information comes first, as in the app, and the
  hook under it; the hook stays first in the page's order for the search
  engines. The information of the moment opens on **the card of the moment**,
  the one card in solid color (`HomeMomentCard.vue`), the sidour coming out
  through its top: the service whose time it is, with the time until which
  it is said; between two services, the Sidour itself. The times card and the
  light cards of the night (the moon, the 'Omer) follow it.
- **The presentation** (`HomeShowcase.vue`), one section per part of the
  site, each with a kicker, a title in Playfair, one sentence and a link,
  drawn with the app's own art and **never on a white frame**: the objects
  stand on the page, on a plank when they are things one sets down.
  - the Sidour: its objects in a row on their shelf (the sidour, the moon,
    the 'hanoukkia, the chofar, the loulav, the havdala, the candles, the
    sheaf of the 'Omer), each named under it;
  - the library: the six bound volumes on their two shelves (`LibraryShelf`);
  - Mon parcours: a piece of the stone wall (`StoneWall`, an example, the
    same for everyone); of the lights of the series, the old lamp alone is
    drawn, the next ones blurred « À découvrir » (`StreakLight` `locked`), so
    that what there is to earn stays a surprise;
  - sharing: the six orders of the Michna, bound, on a plank;
  - the times: the sky of Cha'harit, Min'ha and Arvit in their round window
    (`ArtSky`);
  - the chiourim: three covers of series fanned like a playlist
    (`ChiourCover`);
  - the app, with its download buttons, before the memorial.

  A drawing opens its section's page, like its link (it is hidden from
  screen readers, the link says it). From a medium screen up, the drawing and
  the text sit side by side,
  alternating sides; on a phone, the drawing comes above its text. The
  sections are separated by a rule. The planks are flat (no gradient), in the
  wood of the library's shelf. The three doors (`HomeDoors`) remain a block
  of the dashboard.

### The site offers the app, once

On the website opened on a phone or a tablet, a window offers the app a few
seconds after arriving (`AppDownloadPrompt.vue`): the sidour drawn,
« Petite Jérusalem dans votre poche », one sentence, the store button of the
device (the App Store on an iPhone or an iPad, Google Play on Android) and
« Plus tard ».

- It waits for the consent banner to be answered, and never shows in the app
  nor on a computer (the footer keeps the store buttons there).
- Once: « Plus tard » or the veil sends it away for sixty days; a store
  opened, for good.
- Never to a crawler: the page reads the same for the search engines.

### A list row can become a command

In the app, a times row is no longer just text: touching it sets a
reminder, pulling it to the left reveals, on the time side, a background in
the theme color carrying a bell (see `ZmanRow.vue`). On the site, the same row stays
text: there is nothing to schedule in a browser, and a command that leads
nowhere would be worse than no command at all.

Four rules follow, valid for any list animated this way.

The gesture has three outcomes, and the finger chooses which. Held back, it
lets the row return. Stopped midway, it opens the row onto its bell, which
you then touch to open the settings: you have time to read what you are
triggering. Pushed decisively, past half the row or with a quick flick, it
acts on its own and the row closes on its result, announced by a toast. The
shortcut rewards confidence without trapping hesitation, and it asks no
question: the reminder it sets reuses the last delay chosen (15 minutes
before until another one is chosen), because whoever sets reminders half an
hour ahead wants them all that way.

The revealed background is solid, in the theme color, and it occupies
exactly the room the row frees as it moves away: there is no frame and no
intermediate surface, and its icon sits in the middle of what was revealed,
never straddling what remains. The corner marker, for its part, fades out
during the gesture: placed against a drawer of the same color, it would no
longer have been a marker but a smudge.

The first decisive movement arbitrates between scrolling and swiping.
Without this arbitration, a thumb running down the page opened rows along
the way. And only one row stays open at a time, otherwise the list gets
covered in half-open drawers.

What a gesture has produced is seen without being read. A reminder that has
been set marks its row with a small solid triangle in the corner, on the
time side: a bell placed in the text would have eaten the room for the name
on a phone, and every other row marked would have made a column of icons.
The corner takes nobody's place and can be spotted at a glance when scanning
the list. The triangle follows the reading direction (logical borders), so
it switches sides in Hebrew.

### Two columns on a phone, only if the second one is capped

A calendar card carries two things: the holiday's name with its dates, and
its times. Side by side on a phone, they do not fit. The longest label in
the times column (« Allumage après la sortie du Chabbat », "Lighting after
Chabbat ends") alone decided its width, which took the whole card: the name
was left the width of one word, « Chabbat Roch Hachanah » came down like a
staircase, and the two columns ended up overlapping.

Hence the rule, valid for any two-column card. As long as the screen is
narrow, the second goes under the first, separated by a rule, each time
ending its line as on the times page. As soon as there is room (`sm`), it
comes back alongside, but capped in width: a column that sizes itself to
its longest label eats the card, and what you read first, the name, comes
last.

A date range, finally, writes only once what its two ends repeat: « du 1 au
2 Tichri 5787 », and not « du 1 Tichri 5787 au 2 Tichri 5787 ». Three lines
fewer on a phone, and nothing lost (`formatHebrewRangeStart`).

### A page is drawn once

What a page shows is there in its first frame; nothing arrives afterwards to
push down what one has begun to read or is about to touch. Measured in
December 2026, the home page moved by 0.27 to 0.66 of a screen as its blocks
came in one by one (Google calls 0.1 good), and by a whole screen each time
one came back to it in the app.

- A block that is a chunk of its own (it pulls the times engine, Firestore or
  the texts) is a **part** of its page (`pageParts.ts`), and the route waits
  for the parts this reader will see: `homeParts.ts` for the home page,
  `studyParts.ts` for the library. The page before, or the prerendered one,
  stays on screen meanwhile, three seconds at most; half a second for the
  home page opened from another page, where nothing shows that the tap was
  heard. Its parts are brought in ahead of that tap (`warmHomePage`), so that
  the shorter wait does not bring the jumps back. A new block on these pages
  goes there, not in a `defineAsyncComponent` of the view.
- What the device knows is read before the first render, not on mount: the
  last account, the last reading, the last announcements.
- What only the network knows, and that is not worth making the page wait
  for, waits its turn: an announcement that arrives once the home page is
  drawn shows the next time it is (`useAnnouncements`). Only an ongoing
  incident comes in at once, because it may explain what does not work.
- What is on screen and stops being true is corrected where it stands. The
  card of an incident now resolved, of a poll now closed, of an announcement
  withdrawn keeps its size and says so (« Incident résolu, merci de votre
  patience. »), then leaves with the page. The old text stays underneath,
  invisible, to hold the room.
- No empty frame is kept for a block that may have nothing to say.
- A change of page in the app plays an animation or none: with none, the old
  page goes in the same frame (`PageTransition.vue`).

### Three states, three inks

What is lost or failed is `danger`, what is done or kept is `success`, what
asks for attention is `warning`: `text-success`, `bg-warning/10`,
`var(--color-danger)`. They are the same in the three themes, and flip on
their own in dark mode: no `dark:` beside them. Each reads at 4.5 to 1 on the
page, on a surface and on its own 10 % tint, which is the pair for a badge or
an inset message (`bg-success/10 text-success`).

Tailwind's raw palette (`text-green-600 dark:text-green-400`) is not used for
a state: every file chose its own green, and most of them were too pale to
read on their tint. The files that still do are moved when they are touched.
Held by `src/__tests__/stateColors.test.ts`.

### No page scrolls sideways

A page is never wider than the screen, on the site as in the app: a
horizontal scroll bar at the bottom of the page reads as a fault, even
when nothing can actually be reached by sliding. Only what scrolls on
purpose scrolls sideways, inside its own frame (the shelf of volumes, the
rails of chiourim, the enlarged page of a text), and that frame clips its
content.

`body { overflow-x: clip }` (`main.css`) is the last safety net, not the
rule: it hides the excess in a browser, and a WebView can still show the
bar. So what is drawn stays inside the screen by itself:

- a row of drawings that does not wrap (the six volumes of the Michna, the
  three covers of the chiourim on the site's home page) shrinks its items
  together (`flex: 0 1 <width>; min-width: 0`) rather than hold their full
  size on a 320 px phone or in the half column of a tablet;
- a grid column that holds such a row is `minmax(0, 1fr)`: an `auto`
  column grows to its widest content and takes the page with it;
- a fan of drawings is mirrored in Hebrew (`[dir="rtl"]`): each side
  drawing leans in toward the middle, never out past the screen;
- a row of links wraps (`flex-wrap`), as the site's footer does between
  its signature and the languages;
- a decoration hung past the edge (a holiday's ornament at `-1rem`, turned)
  stands in a layer that covers the screen and clips it
  (`HolidayBackdrop`).

Enforced by `e2e/public/horizontalOverflow.spec.ts`: on the main pages of
the site (320 and 768 px, Hebrew at 320) and of the app (320 px, the times
opened and closed from home, a holiday's ornaments), nothing is drawn past
the side a page can scroll to, unless an ancestor inside the screen clips
it.

### What you come looking for takes the color, solid

Highlighting a card without putting color on it does not work. A tinted
frame is one more border in a page made only of borders; a background at a
few percent of the theme color does not stand out from the beige; and ink
alone, which is enough to mark the day's next time in a list of rows
(`ZmanRow`), gets lost in a list of cards, where each one already carries
three levels of text.

The calendar's next holiday therefore takes the theme tint at full strength,
over its whole card, and its text switches to the color that is written on
it (`on-brand`: white, or dark text in higher contrast). It is the
only colored card on the page, and you find it without having to read.

This text steps down in three tones there, as on the profile banner: the
holiday's name and its times at full strength, the dates and time labels
below, the Hebrew date lower still. Otherwise everything would weigh the
same and the card would no longer read.

Past dates keep their fading: fading and standing out are two opposite
means; they do not get in each other's way.

### A highlighted card can carry its object

The card of the moment already says, through its color, that it is what you
come looking for. It additionally carries the object of what it announces,
drawn in the colors of the real thing (`CardArt.vue`, the drawings in
`components/art`):

- the **sidour**, bound in midnight-blue leather, gilt title, red ribbon,
  for a service, the current one or the upcoming one;
- the **moon**, at its evening phase, on the nights of the blessing: the
  visible face, in the grays of the real one. The outlines of the seas are
  traced from a photo of the full moon (blurred, thresholded at the darkest
  third, edges simplified), not drawn from memory: they join in one piece,
  from the Ocean of Storms to Fecundity, with the bright bays of Copernicus
  and Kepler, their darker floors, Crises alone on the eastern edge, Tycho
  and its fine rays in the southern highlands;
- the **'hanoukkia** on the evenings of 'Hanouka;
- the **chofar** of Sli'hot, the bell open at the top, facing forward, and
  the mouthpiece at the bottom;
- the **loulav and etrog**, when the Souccot holiday takes the card;
- the **sheaf** of barley of the 'Omer;
- the **havdala**: the braided candle, blue and white strands, several
  wicks under a single flame, and beside it the silver cup of red wine;
- the shelf **volume**, with the binding and title of its section, on the
  inserts that open a section of the library: chnei mikra (Tanakh) and the
  day's Tehilim (Tehilim). It replaces the book icon they carried on the
  left.

These colors contrast with everything else in the app, which is made only of
theme tones: that is the point, an object recognized at a glance before the
name has been read.

- **The card does not grow for it.** The object has its own size, and it is
  the one that slips under the bottom edge when the card is short. A first
  version reserved an end margin for the drawing: the title wrapped, the
  card took sixty pixels for nothing, and looked big for the sake of being
  big. Nor does it take more than 42 % of the card's width: on a small
  phone, it shrinks rather than eating the title.
- **Behind the text.** The title passes in front of the object when it is
  long; on a dark object (the book, the loulav, the candles), the card's
  text reads as is. On a light object (the moon, the chofar), it takes a
  halo in the card's color, and only the time line leaves it its place. A
  service's pills (Hallel, Moussaf...) pass in front of the book.
- **In the line-end corner** (the right in French, the left in Hebrew), and
  **outside the card, only through the top**: the top of the book, the
  candles and their flames, the tip of the chofar, the loulav's palm cross
  the card's line. The moon, larger, is additionally cut by the card's edge,
  but only below the top of the card: what sticks out at the top is a whole
  cap, never a straight cut extended above the card. Held by
  `src/__tests__/cardArt.test.ts`.
- **The shape follows the day.** The moon is at its evening phase (its age
  since the molad, `moonAge`): gibbous on the 10th of the month, nearly full
  on the 14th, lit from the right as it is seen waxing from France; its dark
  part is a veil barely lighter than the background, the earthshine. The
  'hanoukkia carries as many candles as the evening counts, placed from
  right to left, plus the chamach: box candles, in every color, and tall;
  they are what must be seen. Lit once evening has come, unlit when the card
  announces tonight's lighting.
- **It rises once.** On its first appearance of the session, the object
  rises diagonally from the bottom corner of the card, the bottom edge
  serving as the horizon; the 'hanoukkia then lights up in the order in
  which it is lit: the chamach, the evening's candle (the leftmost), then
  the others toward the right. Coming back to the page finds it in place,
  without movement (see "Motion answers a gesture": it is the only arrival
  that moves, because it is the occasion itself that is arriving). Each card
  has its own rise. Never in reduced motion, nor in degraded rendering
  (`perf-lite`).
- **In flat colors.** Two or three tones per material (the face and the
  shadow of silver, the wax and its side, the flame and its core), never a
  gradient.
- **With its shadow**, like the cards: a light drop shadow sets what sticks
  out apart from the page background. Without it, the light moon melted into
  the beige above the card, and looked cut at the top edge.

On the home page, the cards of the moment carry the same object, small, on
their light surface: the sidour on « Faire Cha'harit » ("Pray Cha'harit"),
the moon on the blessing of the moon, the sheaf on the counting of the
'Omer. So do the lines under the Sidour's card: the sidour for a service,
the havdala, the moon all through its nights; they used to carry an icon on
the left, which said less and broke this rule. The moon takes slightly deeper tones there to stand out from the
white.

One more object is drawn in `components/art`, with these rules, and takes
its place in `CARD_ART_GEOMETRY` (size, proportions, what sticks out at the
top, inset from the edge).

### The frames of the times page carry their object

The three appointments of the times page lost their icon and took their
object instead, in the corner of the card, next to the title only (the
object is small, half the size of the Sidour's, so the rows keep the whole
width):

- **Chabbat** (and a holiday, `RestTimes.vue`): what comes next. The two
  lit candles in their silver candlesticks (`ArtCandles.vue`) until the
  entrance; the havdala once the rest has begun.
- **The 'hamets** (`ChametzTimes.vue`): the candle, the feather and the
  wooden spoon of the search (`ArtBedika.vue`).
- **A fast** (`FastTimes.vue`) has no object: it is drawn in its day
  (`FastDayBand.vue`). A band runs from two hours before to two hours after,
  the night in deep blue with a few stars, the day in sand, and the fast as
  a bar in the theme color from its start to its end; the hours of the
  place that fall on a multiple of six are marked under it, and the length
  of the fast (« 10 h 45 ») sits at the end of the title. A dawn fast shows
  its hours of night before the sun; Tich'a beAv crosses a whole night. The
  sky keeps its colors in every theme.

### The time of a moment of prayer is a pill

The times set before what is read (the start of Cha'harit, the end of the
Chema before the Chema, the end of the 'Amida, Min'ha, Arvit, and the
Sli'hot at the head of the Sli'hot) were a card each, with an icon and an
« i » that unfolded the rule. Each one is now a pill in the theme color
(`TefilaZman.vue`), like the other commands placed in a text: in a small
disc, the sky of the moment, then what matters now.

- **What the pill says follows the hour** (`services/tefilaZman.ts`):
  « Min'ha à partir de 14:02 · dans 1 h 10 » before the window,
  « Min'ha jusqu'à 18:51 · encore 2 h 21 » during it, « Min'ha : heure
  passée (18:51) » after. Arvit says « de préférence avant » 'hatsot of the
  night, then « jusqu'à » dawn. After midnight, until dawn, Arvit and the
  Sli'hot are still those of the night that began the evening before (the
  rule of the night, `services/nightBounds.ts`, shared by every screen).
- **The sky of the moment** (`ArtSky.vue`): the walls of Jerusalem under
  the sky of each prayer. The sun rising behind them for Cha'harit,
  climbing for the Chema and the 'Amida, going down for Min'ha; the three
  stars of Arvit; the deep night and the crescent of the Sli'hot. Flat
  colors, the same in every theme. The skyline is the rampart and a tower
  of the walls, nothing else: no dome behind them, which would stand for a
  building that has no place in the sidour.
- **Touched, it opens a sheet** (the bottom sheet of Mon parcours), closed
  by its cross, by the veil or by pulling it down, without a « Fermer »
  button at the end: the title and the sky, then the cycle of the day (`ZmanArc.vue`).
  The sun's course runs over the horizon, from sunrise on the left to
  sunset on the right, and the night under it, back from sunset to
  sunrise, so that every hour has its place and now always shows: the sun
  by day, the moon by night. On it, the moment's window in the theme color
  (what has passed of it a shade deeper), each landmark as a dot with its
  short name, and the rest of the cycle as a dashed bar in the danger
  color, « Hors de son temps ». Seen at 21:30 on Min'ha, the moon sits on
  the dashed part, past the chkia: this is no longer its time. A small
  legend under the drawing names the three (« Le bon moment », « Hors de
  son temps », « Maintenant »). Then the landmarks in a list, each with its
  time and how long until it comes, « Maintenant » in its place among
  them, the next one in the theme color; then the rule in full.

Held by `src/__tests__/tefilaZman.test.ts` (the windows, the phases, the
night Arvit belongs to after midnight, the arc's ends).

### The prayer of the moment on the times page is the same pill, and opens the whole day

The times page names the prayer of the moment with the reader's pill
(`ZmanPill.vue`, shared, its words from `useZmanPillText`): the service
whose time it is, or the next one, « Cha'harit jusqu'à 12:53 · encore
3 h 52 ». Today only, under the date; no card, no frame. Touched, it opens
a sheet (`Zmanim/TefilaDay.vue`) with the dial of the whole day
(`ZmanDayRing.vue`):

- **The round of ZmanArc, closed into a circle**: sunrise on the left,
  'hatsot at the top, the chkia on the right, 'hatsot of the night at the
  bottom, the day faintly in sand above the horizon and the night in deep
  blue under it (`tefilaZman.dayPosition`). The four landmarks carry their
  time outside the circle.
- **One ring per part, from the outside in**: the three services (the
  'Amida of Cha'harit, Min'ha, Arvit, which never overlap), the Chema and its
  blessings, Pessouké dezimra, Birkot haCha'har. One color each
  (`zmanDayRing.ts`), the part's ideal time in full, the time it is still
  allowed paler.
- **The sun or the moon goes round a point** on its hand: what the hand
  crosses is what can be said now.
- Under the dial, each part with its color dot and where it stands, in the
  three inks: « Maintenant, jusqu'à » in success, « Encore possible,
  jusqu'à » in warning with why, « À partir de » and « Heure passée » in the
  secondary text. The rules are in `services/tefilaNow.ts`.

Held by `src/__tests__/tefilaNow.test.ts`.

### An icon before a title must say something

An icon to the left of a card title is placed only if nothing else says
what the card is. When the card already carries its object (the sidour, the
moon, the sheaf) or its large number on the right (the time on the times
card, the percentage of the daily reading), the icon says it again, less
well: a rising sun before « Faire Cha'harit » next to the book, a clock
before « Netz haHama » next to 08:08, an hourglass before the counting of
the 'Omer next to the sheaf. These cards therefore have none, and their
title aligns with the edge of the card. Held, for the cards that carry their
object, by `src/__tests__/cardArt.test.ts`.

The icon stays where it alone distinguishes: the cake of a birthday and the
candle of a leilouy nichmat among the dates you have added, the
« Aujourd'hui » ("Today") and « Hors ligne » ("Offline") rows of the
library, the section titles of the times. Everywhere else, the icon on the
left of a frame is gone (see "No icon on the left of a frame").

### The play triangle is centered on its weight

A triangle centered on its box looks shifted toward its base: its weight is
at a third of its width. The play icon (`play-solid`) is therefore drawn
with its center of gravity in the middle, and its tip overflows
accordingly. The round button carrying it centers it like any other icon,
with no extra margin: a margin pushed it 1 to 2 px toward the tip, and the
triangle looked shifted to the right. Held by
`src/__tests__/playIcon.test.ts`.

### The Sidour opens on the moment

What is said (the tefilot, the brahot, the holiday texts) lived in three
books of the library, mixed with what is studied. It has its own page, the
Sidour, the second tab of the bottom bar, in the place and under the drawing
of the former library: it was through this open book that you went to find
the service; the gesture does not change, it just leads there faster.

The page has three tiers (`SidourPage.vue`):

- **the moment**, as a full-color card, the only one on the page (see "What
  you come looking for takes the color, solid"): **one single thing**, the
  most important at this hour. The service whose time it is, with the time
  until which it is said and, as pills, what the day adds to it (Ya'alé
  véyavo, Hallel, Moussaf, 'Al hanissim, Ata 'honantanou, the counting of
  the 'Omer...), the same occasions as those that color the text (see "What
  the day adds in a tefila"). A rare occasion goes ahead of the everyday
  service: the lighting on an evening of 'Hanouka, the Sli'hot from 'hatsot
  until sunrise. The blessing of the moon, on the nights it is said, comes
  after Arvit, as in the home stack: it takes the card once Arvit is said
  (or its time is over, at dawn), and the bedtime Chema after it, until
  dawn (past midnight, it still counts for the evening before: said at
  23:30, it is not offered again at 2:00): the last text of the night.
  Arvit itself is offered until dawn, past 'hatsot too: it can still be
  said then, and whoever said it marks it done. Between two services, the current holiday takes
  the card if its text is said now (the loulav until chkia);
- **only what is said now**: unlike the home deck, which announces what
  comes next (with its « Pas encore » look), the Sidour page never puts
  forward what cannot be said yet: not tomorrow's Cha'harit in the middle
  of the night, not Min'ha before min'ha guedola, not tonight's lighting at
  noon. When nothing is to be said now (between two services, or once
  Arvit, the moon and the bedtime Chema are said), there is no card at all,
  and the page opens on its list. Held by
  `src/__tests__/sidourMoment.test.ts`, « only what is said now »;
- **a service already said gives way**: checked off in Mon parcours (the
  « trois tefilot » habit) or swiped on the home page, it no longer holds
  the card, which goes to what is said now after it (the holiday by day;
  the moon, then the bedtime Chema, at night), or leaves. Under an
  occasion, it is no longer the line either (`useOfficesDone`, held by `src/__tests__/sidourMoment.test.ts`,
  « a service already said gives way »);
- **said with a swipe**: the card of the service whose time it is, of the
  moon or of the bedtime Chema, is swiped right to say it is done, as in the home stack (the
  « C'est fait » pill coming out from under its left edge, darkening past
  110 px). It flies off to the right and the next one rises in its place;
  the message at the bottom of the screen says « Arvit : c'est fait », with
  « Annuler » for eight seconds (see "What a gesture did without asking can
  be taken back"). A holiday
  text is not swiped. With the « trois tefilot » habit (the « Chéma du
  coucher » habit for the bedtime Chema, counted on its evening's day even
  after midnight), the swipe checks the habit's task; without it, the
  device remembers it, as for the deck's extra card. The same is said
  at the end of the service's text: the page pushed up past its end, as
  for the day's portion (`PullToMark`, see "An open volume, its settings,
  the reader"),
  « Fin de l'office » (`OfficeDoneCard.vue`), which leads back to the
  Sidour. It stays a pull, not a tap: the same gesture as the day's
  portion. The lines under the card are swiped the same way, when what they
  announce can be said now (havdala, the moon, the service under an
  occasion): a line said leaves the page (`SidourLine.vue`);
- **the moon, from nightfall**: on the nights it is said, the moon has its
  line under the card (« Cette nuit, jusqu'au 15 'Hechvan »), as long as it
  does not hold the card and is not marked done (by its card in the stack
  or on this page): it comes back about ten nights a month and gets missed
  for lack of a reminder. It is a line of its own, alongside the one below.
  It is put forward only once it can be said: not by day, where « Ce soir »
  announced it from the morning;
- **one line below, at most** (besides the moon's), and only on an evening
  of an occasion: the service under way under the lighting, the Sli'hot or
  the moon, which preceded it in the card (not the one coming up); havdala on the evening a Chabbat or a holiday ends. On other
  days, nothing. The card first announced up to three lines (the bedtime
  Chema, tikoun 'hatsot, the loulav, the Hochanot): three highlights meant
  highlighting none, and at Souccot the loulav and the Hochanot were
  repeated above the holiday's list, which moves up just below. The service
  alone holds the card; the rest is one gesture further down. On a motsaé
  Chabbat of the moon, havdala and the moon are both there, one under the
  other, until each is swiped;
- **a search field**, under the highlighted cards and above the tools: it
  filters the page's own texts with the library's search (Hebrew and Latin
  names, the other names everyone types, one typo away: `searchSidour`, held
  by `src/__tests__/sidourGroups.test.ts`). While it holds a term, its
  results replace the tools and the list;
- **all the texts**, in one list, without the books that separated them,
  but not without landmarks: light subheadings by use (the services, the
  evening, the brahot, the occasions, life stages), then the holidays at
  the bottom. During a holiday season (from Eloul to Kippour, from Kippour
  to Sim'hat Torah, 'Hanouka), its texts move up to the top, marked « en ce
  moment » ("right now"). In the app, they then download on their own: they
  must open without a network, at the synagogue as anywhere else.

Between the moment and the list, a row of **tools**: the small instruments
used while praying (see "The Sidour tools" below).

The texts keep their address under /bibliotheque: it is published (the
Sidour widget, shared links, indexed pages, synced reading positions) and an
installed version of the app still reads it. The old lists
/bibliotheque/sidour, /moadim and /brahot lead to /sidour (routes.ts, and
firebase.json on the server side). The Birkat Hamazon and the brahot now
travel with the app, like the rest of the Sidour
(`src/datas/bundledTexts.json`).

### The Sidour tools

The direction of the Kotel, the tefilin mirror, during Souccot the six
directions of the na'anou'a, and « Trouver la lune » could only be opened
from the text where they
are used: the title of the 'Amida, that of putting on tefilin, the brahot of
the loulav. Whoever looked for them without going through a service (the
traveler who wants to know which way to face, the person putting on tefilin
before opening their sidour) could not find them. The Sidour page brings
them together, in the app as on the site.

- **The same pill as in the text.** A tool is recognizable everywhere: the
  pill in the theme color, its drawing and its name spelled out (see "A
  command placed in a text carries its name"), a little larger since it
  alone carries its name. On the page, no passage title specifies what it
  opens: it takes the full name (« Miroir des téfilines », "Tefilin mirror",
  not « Miroir »).
- **A scrolling row**, under the « Outils » ("Tools") subheading, and not
  pills that wrap: two full names do not fit side by side on a phone, and
  stacked, they took the height of three cards. The pill cut off at the
  screen edge says there are others; the row keeps its height when there
  are five tools.
- **The one for the moment in front**, like the text of the moment: the
  mirror in the morning of a day when tefilin are worn (Cha'harit in
  progress, or opening within the hour; not Chabbat, Yom Tov, 'Hol hamoed,
  or the 9th of Av, when they are put on at Min'ha), the six directions on
  the day the loulav is taken. The compass leads the rest of the time: it
  serves at every 'Amida.
- **A tool of a few nights waits at the end**: « Trouver la lune » serves
  only on the nights of Birkat halevana. It stays last, comes second (never
  ahead of the compass) on those nights while the moon is still owed, and
  goes back to the end once it is marked said.
- **A seasonal tool only shows in season**: the six directions, from the
  start of Souccot to the end of Hochana Rabba. Out of season, they remain
  with the text that carries them, just as the holiday texts remain at the
  bottom of the list.
- **On hover, the drawing comes alive** (the compass needle seeks its
  heading, the mirror pivots on its handle), like that of the home page
  doors. On touch, the window opens immediately: no other movement to see.

The windows are mounted with the page, closed: the mirror must request the
camera within the very gesture that opens it (Safari refuses without asking
anything one loop turn later); a window loaded after the fact would arrive
too late.

Adding a tool: an entry in `src/content/sidourTools.ts`, its window and its
opener in `SidourPage.vue` (`TOOL_OPENERS`), and, if it has a moment or a
season, its rule in `momentTools` (`services/sidourMoment.ts`). The order is
held by `src/__tests__/sidourMoment.test.ts` (« les outils du moment », « la
rangée d'outils »).

The library search also covers the liturgy: whoever types « Birkat
Hamazon » in Study does not leave empty-handed; the result is filed
separately, « Dans le Sidour » ("In the Sidour").

Held by `src/__tests__/sidourMoment.test.ts` (what the card offers, at the
current time) and `src/__tests__/sidourGroups.test.ts` (each text filed once
and only once, the holidays that move up).

### A Torah reading has one title, its aliyot are rubrics

Every Torah reading of the Sidour is drawn the same way, whatever the day:
one heading, « Lecture de la Torah » ("Torah reading"), which is the one
entry the reading menu keeps; under it, in the small line of the halakhot,
what is read that day (« Un jour de jeûne public, on lit « Vaye'hal
Moché »… »); then the verses, each aliyah opening on a bare rubric
(« Cohen : », « Lévi : », « Israël : », « Quatrième montée : »), spelled
once for the whole recipe (`aliyah` in build-sidour.mjs). Only the weekday
reading names its parasha in the Cohen's rubric (« Parachat Vayechi.
Cohen : »), the one thing the line above cannot know.
The aliyot are never headings: on Monday and Thursday they used to be one
each, and showed in the menu, while a fast day's did not (the owner's
report, December 2026). Every reading is cut into its aliyot, including
the days of Hanukkah after the first (the source siddur's own instruction)
and the morning of Tisha b'Av.

Where communities read it differently, the reading is a choice: from the
second day of Hanukkah, Yisrael reads the day's nasi again (Shulchan Aruch,
Orach Chayim 684, 1) or the next day's (the custom the Rema brings there).
A choice of two short names is drawn as two tabs side by side at the head
of the reading, the segmented control of "One drawing for short choices"
(`TextChoice.tabs`), named « Choul'han Aroukh » and « Rema », the first
taken by default (the custom of France); the haftara of a fast's Min'ha,
whose options are long titles with their references, keeps its list. The
options carry no heading either, and the answer, kept on the device, holds
for every day (owner's request, December 20, 2026).

Held by `src/__tests__/sidourContent.test.ts` (« donne à chaque lecture de
la Torah un seul titre », « marque les trois montées de chaque jour de
'Hanouka », « laisse choisir ce que lit Israël à 'Hanouka », « ne fait pas
des montées de la semaine des titres du menu ») and
`src/__tests__/liturgyChoice.test.ts` (« un choix en onglets »).

### Finding the moon: an arrow on the edge, then the moon itself

Birkat halevana is said outside, under the moon, and the moon is not always
where one looks: behind a building, low over the street, behind clouds.
« Trouver la lune » ("Find the moon", `MoonFinder.vue`) shows the back
camera over the whole screen and places the moon on it.

- **Off the screen, an arrow on the edge**, the way the phone must turn, as
  a game points to its next quest: not a compass to read, a direction to
  follow. It stands where the line from the center toward the moon leaves
  the screen, in the brand color with a white edge, seen on a pale evening
  sky as on asphalt. Below the horizon it points down: the moon is there,
  and the line under the picture says when it rises.
- **On the screen, the moon itself**, and not a discreet cursor: the drawing
  of the moon used across the app (`ArtMoon`), at tonight's phase, its lit
  side turned toward the sun as the real one is, in a ring of the brand
  color. It is drawn far larger than the real one (half a degree, a few
  pixels): it must be seen at once. Behind a building or a cloud the
  drawing still shows where it is. Nothing looks at the picture to find
  what hides the moon: the line under it only says, when the moon is in
  the frame, « Vous ne la voyez pas ? Un immeuble ou des nuages la cachent
  peut-être : décalez-vous. »
- **The drawing can be seen through.** Once the real moon is found, the
  drawing covers it: a button under the picture, « Voir à travers le
  dessin » (eye and name, pressed in the brand color), fades the drawing to
  a ghost of the phase while the ring stays and keeps the place. The choice
  holds from one opening to the next while the app is open.
- **The horizon and the four cardinal points** are drawn over the picture,
  dashed: where the sky starts, and which way is which.
- **One line says what to do** (« Suivez la flèche », « La lune est là »),
  the next where the moon is in words (side, height above the horizon, or
  when it rises), then the place of the computation, which can be changed:
  the moon is close enough for the place to move it by a degree.
- **What cannot be done is said, and the rest still done.** Without the
  camera (refused, a computer), the moon is placed on a plain night sky;
  without the phone's orientation, the words say where to look.
- **The camera and the orientation are asked in the gesture that opens the
  window**, like the tefillin mirror and the Kotel compass. The cross is
  the base's (`AppModal` with `cross`), light on a dark disc over the
  picture.

Where it opens: at the start of Birkat halevana (a title line holding the
command alone, the text having no title of its own there), from the reading
menu while that text is read, and from the Sidour tools. There it serves a
few nights a month: it stays at the end of the row, comes second (behind the
Kotel compass, which keeps the lead it has at every 'Amida) on the nights
Birkat halevana can be said while the moon is still owed, and goes back to
the end once it is marked said. Held by `src/__tests__/sidourMoment.test.ts`
(« Trouver la lune », second on the nights of Birkat halevana).

**How sure the direction is, is always said.** The height comes from gravity
and is good to a degree; the side comes from the compass, which a foldable's
hinge, a case or a balcony can pull off by tens of degrees while it looks
steady. Under the picture, a line gives the compass's worth (« Boussole :
moyenne, ±20° ») beside « Calibrer », which shows the figure 8 of the Kotel
compass (`CompassEight.vue`) and comes back by itself once done. Past 8°, an
arc in the brand color runs through the moon at its height, as wide as the
compass may be off: the moon is somewhere on it. Past 30°, the words stop
saying « La lune est là » and ask for a calibration.

**The moon is never sought on the picture.** The finder is there for the
moon one cannot see; it must be right without seeing it (owner's decision,
22 December 2026).

**The Android app calibrates the compass itself** (`services/compassFit.ts`)
and does not take the system's word: on the owner's foldable, Android said
"calibrated" and the moon was drawn 33° to the left. Turning while following
the arrow is enough. The north found is then kept on the gyroscope
(`services/northMemory.ts`): taken a few steps away from the metal, it holds
back at the window.

The sky is computed on the device (`services/moonSky.ts`, Meeus) and the
picture placed with the camera's field of view taken as 70° along its long
side (no web API gives it; 73° measured on a Galaxy foldable's main lens).
The camera is asked for 1080p, on the main lens, focused far away: without a
size, browsers give 640 × 480. The panel under the picture is not blurred: a
blur over a moving picture is drawn again at every frame. On iOS, the north
is learned while the phone is held as one reads and kept while it is raised
to the sky (`services/moonFinder.ts`, `alphaOffset`). Held by
`src/__tests__/moonSky.test.ts` (positions against PyEphem),
`src/__tests__/moonFinder.test.ts` (the geometry, the arrow, the window),
`src/__tests__/compassFit.test.ts` and `src/__tests__/northMemory.test.ts`.

### A Hebrew title is not letter-spaced

The titles of the drawn books (the library shelf, the volumes of Mon
parcours) are SVG text. As soon as an SVG text carries letter spacing
(`letter-spacing`) or a `textLength`, WebKit (Safari, the iPhone app) places
its letters one by one, from left to right: in Hebrew, the words read
backward. A Hebrew title therefore never carries any; Hebrew is not
letter-spaced anyway. Letter spacing stays for titles in Latin script, and a
Hebrew word too long for its frame shrinks instead of tightening. Held by
`src/__tests__/hebrewSvgTitles.test.ts`.

### A book says whether it is on the phone

In the app, each book on the shelf carries in the top corner of its cover a
small white pill: a check mark when the whole book is on the phone (the same
sign as on each text in its list), a ring that fills when it is only partly
there, nothing at all otherwise. The shelf stays bare as long as nothing has
been downloaded; the Tehilim, bundled, carry their check mark from the
start. The share is counted in books of the corpus, like the list you find
when opening it. The link announces it to screen readers (« Talmud, en
partie sur ce téléphone », "Talmud, partly on this phone").

The « Tout télécharger » ("Download all") button no longer holds the top of
the library, between the search and the shelf, for an action done once: it
becomes a row at the bottom of the page, « Hors ligne » ("Offline"), in the
same design as the « Aujourd'hui » ("Today") rows (`LibraryOfflineRow.vue`).
The whole row starts the download; the trash can is at its end.

It says what matters at each moment:

- **before**, the size of what remains, and what is already there. It is an
  estimate (the weight of the corpus spread across its books): a book only
  has a size on the device once downloaded, and an order of magnitude is
  enough to decide;
- **during**, the percentage in large type at the end of the row (see "The
  number up front always lands in the same place"), the time remaining,
  deduced from the speed held since the start and rounded to five seconds
  or to the minute so as not to jump around, and a thin bar at the foot of
  the card;
- **after**, what everything takes up, and the trash can.

A second tap during the batch restarts nothing (`useBookDownload`). Held by
`src/__tests__/libraryOffline.test.ts` and
`src/__tests__/offlineDownloadAll.test.ts`.

### What joins a downloaded book is offered, not hidden

A book is downloaded once. A translation or a commentary that arrives later
was only seen by those who read online, and nothing told the others. It is now
put forward in two places:

- **a window at the foot of the screen**, « De nouvelles traductions sont
  prêtes » ("New translations are ready", `AdditionsSheet.vue`), the same
  sheet as the update one: how many books, what it weighs, « Télécharger »
  and « Plus tard ». It opens on a calm page, after the update window, never
  without a connection nor on a day the app has already asked for something
  else. Whatever closes it counts as « Plus tard », which holds for these
  files: it comes back for others only (`useAdditionsPrompt.ts`);
- **a row above « Tout télécharger »**, « Nouvelles traductions », which stays
  as long as something is missing. When nothing else is left to download,
  there is only this row, and it carries that title.

Nothing downloads on its own: the weight can be tens of megabytes, on
somebody's mobile plan. The book keeps opening offline meanwhile, without
its translation, and does not wait for it: a few seconds at most
(`fetchCompanionResponse`). The size counts only what is missing. Held by
`src/__tests__/additionsPrompt.test.ts`, `libraryOffline.test.ts` and
`offlineCompanions.test.ts`.

### Motion answers a gesture

The app is allowed to move, on one condition: that it is in response to
something you have just done. Motion then says that the gesture was
received, and what it produced; it extends the finger. What moves by
itself, at every arrival on a page, ends up tiresome, and comes across as
showy.

What moves, then:

- the icon of a bottom-bar tab you touch, piece by piece (the Sidour opens,
  the scroll of Study unrolls, see "The tab icons are drawn in pieces");
- the pill of a page's tabs, which slides to the one touched;
- a card or a row you press, which sinks barely under the finger
  (`.press-feedback`, `main.css`);
- a button you press, which sinks a little more than a card, being smaller
  (`.btn` to 97 %, `.icon-btn` to 94 %): it goes down fast and comes back
  more slowly, the press is the finger's and the release is ours;
- a light of the streak you have just earned, which grows in its leaf and
  whose halo opens (the completed task lit it);
- « Tout télécharger »: the arrow dives into its tray on touch, the books'
  rings fill as it goes, a book that has fully arrived traces its check mark
  and lifts for a moment from the shelf, and the row's check mark is traced
  at the end of the batch; the pill fades when you delete;
- the class player bar, which expands to full screen when touched (or swiped
  up on a phone), and the full screen that shrinks back into the bar when
  closed (or pulled down, and it follows the finger). See
  `components/chiourim/sheetMotion.ts`.
- a bottom sheet, which rises from below the screen when it opens and goes
  back down when it closes, from where the finger let it go if it was
  pulled (see "A bottom sheet moves like the system's").

What does not move: arriving on a page (beyond the simple fade already in
place), a state already there at load time (a book downloaded yesterday
does not animate its check mark), and anything that would change without
you having done anything. The books that land one by one on the shelf
remain the exception already allowed, now and then (see `useShelfIntro`),
with a second one: the object of a highlighted card (the book or the moon
rising, the 'hanoukkia lighting up), once per session and per card, because
it is the occasion itself that is arriving (see "A highlighted card can
carry its object"). The streak lights also live on their own, gently (see
"The streak lights").

Everything is cut when the system asks for fewer animations, and on a small
machine (`perf-lite`): the final state is displayed right away, nothing is
missing, only the path disappears (`composables/useMotion.ts`). One
exception: the transition from the player bar to full screen is cut only at
the system's request, and so is a bottom sheet's motion, for the same
reason (it says where the sheet comes from and where it goes). Lite mode turns on for a good share of Android phones
(4 GB of declared memory is enough), and this movement, brief and tied to
the gesture, says where the full screen comes from and where it goes back
to: without it, the gesture of pulling it down would no longer make sense.
The home page stack is the second exception (the check mark, the next card
rising, the ring): these cues say that a card is done and that another has
arrived in front. The arrival of a goal you have just created is the third
(the volume falling onto its shelf, the habit slipping into its list): it
says where it has been filed (`prefersReducedMotion`,
`composables/useMotion.ts`). The Kotel compass filling as you face it is the
fourth: the jump of the color is what says "there" (see "The compass fills
when you face the Kotel").

### A gesture is shown, rarely

The one motion that answers nothing: the swipe, shown. Whoever stays on the
home page or the Sidour without a gesture may not know that the card is
swiped. So the card that can be swiped (the stack's top card, the Sidour's
card of the moment) leaves to the right on its own, as far as the gesture's
threshold (120 px, a slight tilt), the « C'est fait » pill appearing whole at
its edge as under a finger, then springs back past its place and settles:
1.6 s, as if a finger had started the gesture and let go (`useSwipeHint`).

It must stay rare to stay useful, and not become a fidget:

- only to whoever has not swiped (done, later, a wallet card, a line of the
  Sidour) on this device for three days, or ever: whoever swipes knows;
- at most once a day, wherever it played, and once per visit of the page;
- after eight seconds without a touch, a key or a scroll, the page in view;
  never under a tip or the introduction, never on a card that cannot be
  swiped (a service whose time has not come), nor in the home page's edit
  mode, nor while the Sidour's search holds a term;
- never when less motion is asked for, nor on a small machine (`perf-lite`).

Held by `src/__tests__/swipeHint.test.ts`.

### Touch answers

The phone answers the finger when something happens (`services/haptics.ts`),
with four kinds of feedback, always the same:

- **done** (two beats, the system's "success"): a task done, via the stack,
  the wallet, the sheet, a program's portion, the player's ring or a day's
  leaf; a section of a reading chain marked read; a goal added; a streak
  light earned; facing the Kotel on the compass; a compass calibration that
  takes;
- **undone** (one light beat): a task unchecked or postponed, a section set
  back to unread;
- **threshold** (barely): during a gesture, the moment when, released, it
  would act (the card or row swiped far enough, the stack pulled down far
  enough, the ring full), the day thread's dot moving from one marker to
  the next, the volume you have just created touching its shelf, a home
  page block changing place, a unit box touched, the wall opening as you
  pinch, the Kotel compass's arrow crossing a ten-degree notch as it comes
  close; at most one beat every 60 ms;
- **long press** (one firm beat): a card's sheet, the home page setting,
  the quick settings of a reading page (then a tick on each setting the
  finger passes over, and the "done" beat on the one it is let go on).

**Sparingly.** A phone that buzzes all the time is put on silent: touch
answers a mark, its undoing, a threshold and a long press, and nothing
else. A switch that flips and a short choice that changes give one light
beat (`threshold`), sent by the shared component itself (`ToggleSwitch`,
`SegmentedControl`, `ReadSlider`, `SwipeRow`, `CheckRing`): a page never
adds its own, and one gesture never beats twice. The handler that writes a
mark does not beat, even once the write has succeeded: the hand was already
answered at the touch (held by `harmonizedControls.test.ts`). Nothing beats on a page change, a tab of
the bottom bar, a scroll, a window that opens or closes, a hover or a
focus.

**A keyboard of our own beats on each key.** Where the page draws its own
keys instead of the phone's keyboard (the twenty-two letters under the
name field of psalm 119, `Psalm119NameField`), each key, the erase key
included, gives one light beat (`threshold`), as the phone's keyboard does
for its own keys. The field typed with the phone's keyboard adds none: the
system already answers. Held by `src/__tests__/psalm119NameField.test.ts`.

In the app, it is the phone's motor (`@capacitor/haptics`), which follows
the system setting; on the site, the browser's vibration where it exists
(Android), nothing on iPhone, which does not offer it to the web. Feedback
that fails stays silent without hindering the gesture. Held by
`src/__tests__/haptics.test.ts`.

### Three speeds, and a shorter way out

How long a motion lasts depends on the size of what moves, and three speeds
are enough:

| Token           | In     | Out (`--motion-exit-*`) | For                                             |
| --------------- | ------ | ----------------------- | ----------------------------------------------- |
| `--motion-fast` | 120 ms | 80 ms                   | what stays under the finger: a press, a tooltip |
| `--motion-mid`  | 200 ms | 140 ms                  | a menu, a select panel, a small window          |
| `--motion-slow` | 360 ms | 240 ms                  | a bottom sheet, a full window                   |

The bigger the thing, the slower it goes: a sheet at the speed of a tooltip
would jump, a tooltip at the speed of a sheet would drag. And what leaves
goes faster than what arrives: you asked for it to go, there is nothing left
to read on its way out.

Three curves go with them. `--ease-enter` arrives fast and settles gently:
it is for what comes in or follows a release. `--ease-exit` starts gently
and leaves without a tail. `--ease-sheet` is the bottom sheets' own curve,
the same value as `SHEET_EASING` in `sheetMotion.ts`. A color, a shadow or
an opacity that changes in place keeps a plain `ease`: there is no path to
shape.

Two more curves go past their target, each for one kind of thing.
`--ease-bounce` is for a small thing that lands (the pill of a segmented
control, a check). `--ease-spring`, over `--motion-spring` (560 ms), is for
what travels far, the cards of the home stack: a real damped spring, about
8 % past its place, a faint return, then rest. It is written with
`linear()`; a browser that does not know it (iOS before 17.2) keeps a
`cubic-bezier` that goes past its place once. Neither is for a way out:
what leaves does not bounce.

The tokens live in the `@theme` of `main.css`. New motion takes them; a
duration or a curve written by hand stays where a component has tuned its
own (the flourish of the tab icons, the streak lights, the shelf), and moves
to the tokens when the component is next touched. The shared pieces already
use them: the buttons, the press of a card, the modal window, the language
menu, the select panel. Held by `src/__tests__/motionFoundations.test.ts`.

### The stack moves like cards

The cards of the home page are the one place where things travel far under
the finger: a pile that opens into a wallet, a card thrown to one side.
They move as cards do, on a spring, and each move says what was done
(`TaskDeck.vue`).

- **A card is placed by `transform` alone**, in the pile and in the wallet:
  one property to animate, on the compositor, and one curve for every move
  (`--ease-spring`). `top` is not animated.
- **Opening is a cascade.** The cards leave the pile one after the other,
  from the top of the day down (32 ms apart, the sixth and the next ones
  together), each going a little past its place before it settles. The foot
  of the wallet follows the last card on the same spring, and the heading
  (« Aujourd'hui, 2 sur 6 », « Replier ») makes its room instead of pushing
  the cards down at once.
- **Closing is a way out**: from the bottom up, in shorter steps (16 ms),
  over `--motion-exit-slow`, without the bounce. A card that went past its
  place there would stick out above the pile it goes back under.
- **A card let go before the threshold springs back**, with its tilt: the
  gesture was heard and nothing was marked.
- **Done**: the check lands on the card (a bounce), the card flies off to
  the right, faster and faster, and the next one rises a little past its
  place, with its halo. Unchanged, except that the cards under it now move
  up on the spring.
- **For later**: the card is tossed to the left and slows down in sight,
  then comes back under the pile, behind the others. It stays visible until
  it is there, even when the pile shows no card at that depth: "later" is
  not "gone".
- **In the wallet, a card marked stays where it is** and answers with a
  squeeze (it shrinks by 4 %, comes back a little past its size, rests),
  while it springs back from where the finger left it. Done, undone or set
  for later: the same answer.

A small machine (`perf-lite`) keeps the moves, plain: no spring, no cascade.
With reduced motion, everything is in place at once. Held by
`src/__tests__/taskDeck.test.ts`.

### The text changes size in one move

A− / A+, the pinch in the app and the quick settings change the size of the
reading text by steps (`READING_SCALES`). The step is not shown as a jump:
the text goes from one size to the next in one continuous move, and the
line being read does not leave its place.

- **The size is a number the browser animates.** `--reading-scale` is
  declared with `@property` in `main.css`, and the elements that set it
  carry `.reading-scaled`, which gives it a transition (`--motion-slow`, a
  plain `ease`: the text grows in place, and `--ease-enter` would do most
  of the change in its first frames, which reads as a jump): every
  `font-size` computed from it follows, frame after frame. A second press
  during the move starts from where the text is.
- **The line being read stays where it is.** A larger text pushes down
  everything under it. The line a third of the way down the screen is held
  there for the time of the change: the page is scrolled by what that line
  moved, frame after frame (`readingPlace.ts`). What is held is a box whose
  top is on the screen, or else a word: the top of a box that starts far
  above does not say where the line went. Not at the very top of a
  text, which grows downward from its title, and not once a finger or the
  wheel takes the page.
- **The text far from the screen rests.** An animated size lays the text
  out again at every frame, and a long text (a parasha with its Targum)
  takes several frames' worth of time to lay out once: animated as it is,
  it stuttered where it used to jump. For the time of the change, the
  blocks more than half a screen away keep the height they have and
  are left out of the layout (`content-visibility: hidden`); a box much
  taller than the screen is opened so that its far parts rest one by one.
  They are laid out once, at the end, at the new size, and the line is put
  back in the same breath. Where the browser cannot rest them (iOS before
  18), a text longer than twelve screens changes size at once
  (`reading-size-instant`), a shorter one is animated whole.
- **The move never drags.** What is on screen may be one long paragraph (an
  aliya of the parasha), which cannot rest. A device that takes more than
  50 ms per frame to follow, twice, gets the new size at once: a jump, as
  in lite mode, rather than a stutter.
- **The forms of the page keep their step**: the lines of the daf and of
  the Sefer Torah are measured for one size, an in-between size would break
  them.
- A browser without `@property`, lite mode and reduced motion change the
  size at once; the line is held all the same.

Held by `src/__tests__/readingSizeMotion.test.ts`.

### The place being read survives a change of width

Opening or closing a foldable, turning a phone or resizing a window wraps
the reading text again: wider lines make the text above the place being
read shorter, narrower ones make it longer, and a page that kept its scroll
offset in pixels landed screens further or screens back. The browsers that
anchor the scroll by themselves hold a box, not a word, and a paragraph of a
prayer can run over several screens; the iOS web view anchors nothing.

- **A word, not a box.** While the page is at rest (and every 150 ms while it
  moves, the auto-scroll included), the character under the reading line (a
  third of the way down the screen, in the sized text) is noted with its
  height on the screen, as a share of that height (`readingPlace.ts`).
- **Put back in the same frame.** When the width changes, the page is
  scrolled until that character is back at the same share of the new
  screen, before anything is drawn, and held there for 800 ms while the
  layout settles (the side rail, the column of commentaries); a finger, the
  wheel or a key gives the page back at once.
- **Not for a change of height alone** (the address bar, the keyboard): the
  lines are not wrapped again, nothing moves. Not at the very top of a text,
  which stays at its top, and not on a page without sized reading text
  (`.reading-scaled`).

Held by `src/__tests__/readingPlaceAcrossWidths.test.ts` and
`e2e/public/readingPlace.spec.ts`.

### A long text is laid out from the top

A page of guemara with its translation is up to 18,000 elements: laying them
out in one go froze a phone for more than half a second at each change of
display. Beyond the first screens, the units of the text (`data-unit`) are
given an estimated height and `content-visibility`, then released a slice at
a time, from the top, until none is left (`gradualLayout.ts`). It is over in
about a second, so what comes later (find in page, printing, selection) meets
an ordinary page.

- Whatever measures a place in the text or goes to one (an anchor, a resume,
  the study table, a pinch) calls `layTextNow()` first: an estimated height
  is never read as a place.
- The code that lays the text out reads neither `window.scrollY` nor
  `innerHeight`: they force the whole layout it is there to avoid
  (`useScrollFrame` keeps both).

### The line stays when the translation comes in

A translation adds a paragraph under each line. When it arrives, or is turned
off, the line under the header stays there (`useHeldLine.ts`); and a link to
a line (`?daf=54a`, `?verset=12`) goes to it again once the translation that
was on is in, unless the reader has moved meanwhile.

### The footer waits below the screen

While a text loads, its page is at least one screen high: the website's
footer stood under the skeleton, and was thrown off the screen by the text
(0.42 of layout shift, where 0.1 is good). A new page whose content comes
from a file follows the same rule (`min-h-screen` on its `main`; the app has
no footer).

### A hover is the mouse's

On a touch screen, a hover style stays lit after the tap, until the next
touch elsewhere: the row looks selected when it is not. So a hover is kept
for pointers that hover, and the finger gets the same style for as long as
it presses, which goes out when it lifts.

No component has to remember it. A `:hover` rule is written as usual, and
the build rewrites it (`scripts/lib/hoverForMouse.mjs`, a PostCSS plugin
wired in `vite.config.ts`): the rule goes under `@media (hover: hover)`, and
its twin on `:active` under `@media (hover: none)`. Two cases are left as
written: a rule already placed under a hover media query (the bound volumes
of the shelf, the daf's links), and a hover that styles another element
(`.card:hover .title`), which gets no press twin, because pressing a card is
not a reason to play what was meant for a pointer resting on it. Tailwind's
`hover:` utilities were already kept for the mouse by Tailwind itself.

Wrapping the 139 hover rules of 62 files by hand was set aside: the next
component would have forgotten. Held by
`src/__tests__/motionFoundations.test.ts`.

### One focus ring for the keyboard

On the site, Tab shows where one is with the same ring everywhere: 2 px of
the theme's ink, 2 px away from what it circles. It is drawn once, in the
base layer of `main.css`, for every link, button, checkbox, tab and range,
at zero specificity (`:where()`): it used to be restated in twenty-one
components, in two colors and as a shadow in two places, and left to the
browser everywhere else. A control that needs the ring inside its box (a
row of a list, a tab pressed against an edge) only restates
`outline-offset`. Text fields say they have the focus with their border.

### Only what moves is animated

No `transition: all`, no `transition-all`: the properties that really
change are named (`transition-[width,background-color]` for the dots of a
tour, `transition-[transform,opacity]` for the bars of the menu button).
`all` makes the browser watch every property of the element at each style
change, which a modest Android pays for, and it animates by accident what
was not meant to move (a color that changes with the theme). Both rules are
held by `src/__tests__/motionFoundations.test.ts`.

### A small control says what just happened

A handful of controls met on every screen move a little when they are
touched, and only then: opened already in its state, none of them moves
(see "Motion answers a gesture"). Each is one shared piece, so the gesture
is the same wherever the control is met. All of them stop with reduced
motion and on a small machine (`perf-lite`): the state changes, the path is
skipped.

- **The switch stretches** (`ToggleSwitch.vue`). The edge of the thumb
  facing where it goes leaves first, the other follows, and the thumb is
  round again on arrival; under the finger it widens before the release
  decides. Two insets move, not a transform: the thumb is 16 px, and a
  shape cannot stretch and travel on one property.
- **A row that is ticked draws its check** (`CheckMark.vue`): the gray ring
  takes the theme color with a small bounce and the check draws itself,
  the drawing of the `circle-check` icon. The words of a line that is done
  are struck by a line that runs across them from where the reading starts
  (`.strike-drawn` and `.is-struck`, `main.css`), on a row of one line.
- **An icon that changes is cross-faded** (`icons/SwapIcon.vue`): play and
  pause, the bell and the crossed bell, « + » and the check. The one that
  leaves shrinks and fades while the next grows in the same cell, so the
  button never changes size. A chevron that turns is not a swap, it
  rotates.
- **A number that changes rolls** (`RollingNumber.vue`): the percent of the
  day once a reading is ticked, the days of a streak. Only the digits that
  change move, up when the number grows, down when it shrinks. A number
  that ticks on its own (a countdown, a download) keeps plain text: it
  would never rest.
- **A button that works shows it without a jump** (`icons/BusyIcon.vue`):
  the spinner takes the place of the button's icon in a cross-fade, or,
  where the button has none, slides in by pushing the label aside and
  slides back out.
- **Messages pile up, and are swiped away** (`ToastContainer.vue`,
  `ToastItem.vue`). A message rises from the bottom; when another comes,
  it steps back behind it, 10 px higher and 6 % smaller, and past the
  third it hides until those in front leave. A swipe to either side sends
  the front one away (70 px, or a flick), as a card of the home stack is
  swiped; its cross stays, the swipe is never the only way. A column of
  messages used to grow upward over the page and its bottom bar.
- **A loading placeholder waits before it shows** (`.skeleton`,
  `main.css`, in place of `animate-pulse`). For 160 ms it shows nothing,
  then fades in over 250 ms and breathes: a page that loads fast never
  flashes gray shapes, which read as a glitch more than as a wait.

Held by `src/__tests__/smallGestures.test.ts`.

### The times come as a window over the page

In the app, the round button of the tab bar opens the times from anywhere.
From home, they are a page: the circle grows out of the button and covers
the screen, as before. From **any other page**, they are a **window laid
over that page** (`PageSheet.vue`): whoever looks up the end of Chabbat in
the middle of a chapter has not left the chapter.

- **It stops short of the screen's edges.** The page stays in view around
  it, under a veil, and the tab bar stays above, usable. The window has the
  page's background, a handle at the top and the large radius of the bottom
  sheets.
- **It comes out of the button and goes back into it.** It grows in a
  circle from the round button (420 ms), and folds back into it when closed
  (240 ms): the way out is shorter than the way in. The button shows a
  cross while the times are open, as a window or as a page: touched again,
  it closes them. Without the button on screen, it slides up like a sheet.
- **Five ways to close it, one result**: the round button, the veil, the
  back gesture, Escape, or a pull down like our sheets (it follows the
  finger and keeps going down from where it is let go). All of them go back
  to the page underneath, even after a visit to the calendar tab inside the
  window.
- **The page underneath is not left.** It is not reloaded, it keeps its
  scroll, what was open in it and what it had reserved (a text drawn in a
  chain stays drawn). The address still changes, so the back gesture closes
  the window and stepping forward opens it again over the same page.
- Opening another page from the window (a tab of the tab bar, a link) closes
  it and goes there.

The site is not concerned: it has no round button, and the times are a page
there. The rules are in `src/router/pageSheet.ts`, the page kept alive by
`RouteScope` in `App.vue`; held by `src/__tests__/pageSheet.test.ts`.

### Quick settings under the finger

On a reading page, a **long press on the round button** of the reading menu
(bottom corner) fans out the few settings one changes in the middle of a
reading. Without lifting the finger, slide to one and let go: it applies.
Let go anywhere else and nothing changes. A short press opens the menu as
before (`ReadingQuickSettings.vue`).

- **Four at most**, in a quarter circle around the button, on the side
  where there is room: the background (light or dark), the automatic
  scrolling (start, or stop when it runs), a larger text, and what the text
  itself offers: its translation, else its phonetic, else a smaller text.
  More than four and the finger hides them or has to search.
- **Each one says what letting go will do**: the icon is the target (a moon
  when the background is light), and its name comes out from behind the
  icon the moment the finger is on it ("Fond sombre", "Arrêter le
  défilement"). The name is held by the icon and leans away from the button
  (from 14° for the setting level with the button to 58° for the one above
  it): it is read where the eye already is, and the finger, which comes
  from the button, never covers it.
- **They bounce.** The settings leave the button one after the other and
  land with a bounce; the one under the finger grows and takes the brand's
  fill; let go on, it bursts while the others fold back, faster and without
  a bounce. Lite mode and reduced motion show them without the travel.
- **It is a shortcut, never the only way.** Every setting of the fan is
  also in the menu's settings, where the keyboard and screen readers find
  it; the fan itself is hidden from them.
- A setting that has nothing to do (the largest size reached) is dimmed and
  cannot be chosen.

Held by `src/__tests__/readingQuickSettings.test.ts`.

### Read is marked one way: the cursor, where the reading ends

The app used to mark a reading with seven different controls: a cursor
(chnei mikra), a pill button (the daily book, a chain's psalms), a text
button in a frame (a reserved passage, shown above the text and again under
it), a small link above each chapter, switches in two sizes, checkboxes. One
gesture now does it, according to where it is made:

- **At the end of a text, the cursor** (`ReadSlider.vue`, the chnei mikra
  check: a pill track with its disc, pushed to the right, touched for a
  mouse or a keyboard). It sits **once, where the reading ends**: under each
  text of the daily book and of « Mes Téhilim », under each chapter of a
  text read chapter by chapter, at the bottom of the Tehilim of the day,
  and under a reserved passage (`SessionReservationCard`, `markHere`; see
  "A shared reading's frame"). The frame above the text only says where the
  reservation stands. A reading is never marked before it has been read.
- **In a list, the row itself is swiped** (`SwipeRow.vue`): to the right it
  is done, back to the left it is not, with the pill of the home stack
  coming out from under the edge the row leaves (« C'est fait », then
  « Annuler »; `SwipeCue.vue`, the one drawing of that pill, shared with
  the Sidour). The swipe goes to the right in every language, so the pill
  keeps its physical side: mirrored in Hebrew, it was drawn off the screen.
  The ring at the end of the row (`CheckRing.vue`, the one round button of
  "read", also used alone where a row is not swiped) says where it stands
  and does the same when touched; a row that does nothing else is
  ticked by a touch anywhere (`tapToToggle`). The week's aliyot, « Je
  participe », the chapters of a chain's text are such rows. A cursor per
  row would be too heavy for a list.
- **A switch is a setting, never a mark.** The hand-made switches that
  ticked a reservation as read are rings now (the chain's page, the
  organizer's page).

Both are a `checkbox` for a screen reader, named after what they mark, and
both answer under the finger (`tick` once the gesture would act, `done`,
`undo`). A chapter marked read folds and keeps a small « Lu » beside its
title, touched to open it again.

Held by `src/__tests__/swipeRow.test.ts` and `aliyaCheck.test.ts`.

### A shared reading's frame

A passage reserved in a chain is framed twice, above the text and under it
(`SessionReservationCard`). Both frames used to be the same card: the
session's name as a heading, a status chip, then « Un autre Téhilim » as a
soft button beside a bare cross, and under the text the cursor as well. On
a phone it read as three loose rows, the cross said nothing, and the
cursor's white track vanished on the white card, leaving a gray disc and
floating words.

- **Above the text, a card that says where things stand.** A status disc
  (amber while reserved, green once read; the user icon for someone else's
  passage) and one line (« Vous avez réservé ce passage. »), the session
  under it, small and secondary with a chevron: a place to go, not a
  heading. Under a hairline, the quiet actions.
- **Under the text, no card.** A hairline closes the reading, as at the end
  of a day's portion (`PullToMark`); the session, small and centered; the
  cursor on the page, exactly as under every other text; then the same
  quiet actions. The status is not said again: the cursor says it.
- **The quiet actions are words, not buttons**, each with a 44 px touch
  area: « Un autre Téhilim » with its shuffle icon in the theme color (the
  way on, only for a reading that came from a draw), then « Annuler » in
  the secondary color, red under the pointer, named « Annuler la
  réservation » for a screen reader and confirmed before it acts. Above,
  they stand at the two ends of the row; under the text, centered.

Held by `src/__tests__/sessionReservationCard.test.ts`.

### What a gesture did without asking can be taken back

Going back used to depend on the place: a second tap here, an inline line
for eight seconds on the Sidour, nothing at all on a program's portion or
on an occasion of the home page, which left the screen once marked. And
five crosses removed something at a touch with no way back.

- **A mark that stays in place is undone where it was made**: the cursor
  and the row are swiped back to the left, or touched again.
- **What leaves the screen, or is removed at a touch, leaves a message
  with « Annuler »** for eight seconds (`useToast().undoable`,
  `UNDO_DURATION`): « Tehilim du jour : c'est fait », « Retiré : Tehilim 23. ». It is the message stack of the bottom of the screen, with one
  word in the theme color; the message is swiped away like any other. It
  serves the Sidour's swiped offices, a program's daily and weekly portion,
  « Fait » on an occasion of the home page, and the removals that ask
  nothing: a text of the daily book, a book of the home shelf, a text of
  the reading table, a reminder of the times, a bookmark from the list.
- **What cannot be taken back is still confirmed** (`ConfirmDialog`): a
  reservation cancelled, an account deleted. The message with « Annuler »
  is for what costs nothing to restore.

Held by `src/__tests__/undoToast.test.ts`.

### A book opens from its cover

A volume of the shelf (`LibraryShelf`, in the library and on the home page)
used to swap the page at a touch. The page now **grows out of the cover
that was touched**, which grows with it and dissolves (440 ms, `--ease-sheet`);
going back to the shelf **folds the page into the same volume** (300 ms: the
way out is shorter). The gesture says where the page comes from and where
it returns, as the circle of the times does from its round button.

- It rests on the browser's view transitions (`router/bookOpening.ts`), with
  no library: the page left and the page that comes are two pictures the
  browser holds for the time of the move, so neither page stays mounted for
  the other. Only two properties move, a clip and a transform.
- It answers a touch on a book, and the return to that book's shelf from
  the page it opened. A page reached any other way (a link, a search, the
  shelf reached from elsewhere) simply shows.
- Nothing to fold into, no fold: the volume scrolled out of the screen, or
  the books still landing on the shelf (their monthly arrival), leave the
  browser's plain cross-fade.
- Reduced motion, lite mode and a WebView without view transitions change
  the page at once, as before.

Held by `src/__tests__/bookOpening.test.ts`.

### A window closes the same way everywhere

Every window stands on `AppModal`, and none makes its own veil. The base
gives what must not differ from one window to the next: the teleport into
`<body>`, the fade, the page held still behind, the keyboard kept inside,
and four ways out: the cross, the veil, Escape, Android's back button.
Escape reaches the window on top even when the keyboard is no longer inside
it (the button that had it left the page).

The cross is drawn once, by the base: the round-cornered `icon-btn` with the
18 px `x`, at the end of the heading's line (`title`), or alone in the top
corner of a window that has its own centered heading (`cross`). It mirrors
in Hebrew. A window does not redraw it. A question that waits for an answer
(`alertdialog`) has no cross: its buttons are the way out.

A bottom sheet of Mon parcours keeps its handle and gets the same cross, in
its top corner, level with the handle: pulling down is a gesture one has to
know, the cross is seen.

A « Fermer » at the foot of a window or a sheet is a quiet button
(`btn-soft`): the colored button is for the action, and closing is never
the action.

A window that is saving does not close: its cross sleeps, and the veil,
Escape and the back button do nothing until the answer is back. A window
with a step inside (the form of a date, reached from the list) goes back
one step on Escape and on the back button; the cross and the veil close it.

Held by `src/__tests__/windowsCloseTheSameWay.test.ts`: no element carries
`modal-overlay` or `sheet-overlay` outside the base, every `*Modal.vue`
stands on `AppModal` and leaves the cross to it, the cross has one size, and
each window closes by the four ways once mounted. Three surfaces keep a
cross of their own, and are listed there (the list only shrinks): the
commentary panel, which stands on the reading sheet, and the klaf photo and
the tefillin mirror, whose image goes from edge to edge with the cross laid
over it.

### The keyboard stays in the window that covers the page

A window that says `aria-modal` keeps the keyboard: it comes in when the
window opens, Tab goes round inside, Escape closes the window on top alone,
and what had the keyboard before gets it back. `useFocusTrap` does it for
`AppModal` and for the screens that are not one: the introduction, the video
of what changed, the required update (where Escape does nothing, there is no
way out) and the study table. It lands on the first control, or on the window
itself when that first control is the way out: a touch of Enter must not skip
the introduction. A new full screen uses it too, or says it is not modal.

### 44 px under the finger

A control may be small to the eye (« Passer », « Modifier l'accueil », the
pills that hide a block): the area that answers is at least 44 px each way.
`tap-area` grows it around the control without moving anything; two controls
closer than that are given the room instead. With a mouse, the links of the
footer close up.

### One drawing for short choices

Two to four words to choose from are a segmented control, and there is one:
`SegmentedControl.vue`. It has two tones. `brand` fills the pill with the
theme's color (`--color-brand`, label in `--color-on-brand`): it is for the
tabs at the head of a main page (`PageTabs`), which say where one is in the
app. `quiet`, the default, is a white pill with the label in the theme's
ink: it is for a choice inside a page, a panel or a window, which must not
speak louder than the content. The pill slides from the choice left to the
one taken and lands with a small bounce (`--ease-bounce` over
`--motion-slow`, the bounce kept for small things; the cards have their own
spring, see "The stack moves like cards"); it is
clipped at the shell's edge, and placed at once under reduced motion and in
lite mode. It only moves when a choice was touched. Left and right arrows
go from one choice to its neighbor, in the reading direction. A choice that
is more than a word (the form of the page, with its icon) draws itself in
the `option` slot. The commentators' tabs of the study panel are not a
short choice (a scrolling row that jumps to a section, where touching the
tab already taken goes back to its top) and keep their own drawing. Held
by `src/__tests__/harmonizedControls.test.ts`.

### What unfolds turns its chevron

A row that opens and closes carries one chevron, `FoldChevron.vue`: it
points down when closed and turns half a turn when open, on `--motion-mid`
and `--ease-enter`; it does not turn under reduced motion or in lite mode.
No swap between an up and a down drawing, no quarter turn. What it commands
unfolds with `CollapseTransition`, never from one frame to the next. Held by
`src/__tests__/harmonizedControls.test.ts`.

### A yes or a no is a switch

A setting that is on or off is the shared `ToggleSwitch`, never a hand-made
track nor a bare checkbox. The checkbox stays where several items of a list
may be taken (the books of a session, the texts to reserve) and where a
consent is given. Inside a window too: requiring the guests' email, blocking
the creator of a reported session, asking for an answer by email or phone.
A choice of one among several stays a group of radios. A switch is a
setting, never a mark: what is read is ticked with a ring or the cursor (see
"Read is marked one way"). Held by `harmonizedControls.test.ts`, and
`windowsCloseTheSameWay.test.ts` refuses a bare checkbox in a `*Modal.vue`.

### Waiting is shown one way

A page that waits for its content shows gray shapes where the content will
be (`.skeleton`, which waits 160 ms so a quick answer shows nothing), with
the sentence kept for screen readers (`role="status"`, `sr-only`); no ring
turning over a sentence. A reload over content already there pales it with a
`.skeleton` veil instead of covering it. A button that works shows it with
`BusyIcon` (or `SwapIcon` on an icon-only button), which turn the spinner
themselves. Held by `src/__tests__/harmonizedControls.test.ts` and
`src/__tests__/smallGestures.test.ts`.

### One search field

Every search is `CatalogSearchField.vue`: the magnifier where the text
starts and a cross that clears at the other end, both on logical insets so
Hebrew mirrors them; the keyboard's search key; a name for screen readers
(the placeholder unless `label` is given). Alone on its line it is centered
and sticky in the app; `bare` gives only the field to a page that places it,
`raised` gives it a shadow over a scrolling list, `autofocus` gives it the
focus in a window. Held by `src/__tests__/harmonizedControls.test.ts`.

### What is yours is filed with the rest

The dates you add to the calendar (a birthday, a leilouy nichmat) do not
form a separate list, under the holidays or behind a tab. They are filed in
the year's calendar, on their date, between Chemini Atzéret and 'Hanouka if
need be: the question asked is the same, "what is coming this year", and
two lists forced you to ask it twice.

What distinguishes them is the drawing that opens them, not a frame or a
background color: a candle for a leilouy nichmat, a cake for a birthday. A
card then reads like a holiday, and its icon says at a glance that it is
ours. It is moreover the only one that can be touched: you land back on its
setting, where you put it.

But the calendar is not somewhere you go every day, and a date you took the
trouble to enter deserves to come forward: it appears on the home page in
the week it arrives, in the column of the moment, with the service's sidour
and the blessing of the moon, then fades for the rest of the year. Three at
most: beyond that, it is no longer a reminder but a list, and the list
belongs in the calendar.

Such a date outlives a phone: it follows the account, and can therefore be
added from the site just as well. What remains specific to the app is the
reminder, which only a phone can ring: its setting does not appear where it
could not keep its word.

Nor is it deleted by a sliding finger: the trash can asks the question, with
the date's name, before acting (`useConfirm`). This is the rule for
everything that goes away with no way back, and only for that: what can be
redone with a gesture, a checked box, a reminder set, is not asked for
confirmation, otherwise the question would no longer mean anything.

### A date is entered the way you know it

A personal date recurs on its Hebrew date, and that is what is asked for
first: the day and the month, without the year. But many people only know
the civil date of a birth or a death. A button under the two lists,
« Saisir la date civile » ("Enter the civil date"), opens the house
calendar, year included (the list of years goes back to 1900; a birth date
goes further back than a deadline); the Hebrew date is computed and shown
under the field, and it alone is saved. The form does not change its
nature; it gains a path, and you come back from it with one gesture through
the same button.

A civil date does not give its Hebrew date with certainty: the Hebrew day
begins at sunset. Any entry in this direction therefore carries a switch
« Après le coucher du soleil » ("After sunset"), off by default, rather than
letting a leilouy nichmat be engraved one day off.

The civil date also knows what the Hebrew date alone does not tell: the
year. A date that fell in Adar I of a thirteen-month year is saved as such
(`firstAdar`), and comes back in Adar I in those years, not in Adar II, a
month after its day. The month picker still offers only one Adar, the one of
the date being set; « Adar I » is added only for the date that comes from
it, and the list names it likewise (`hebrewDateConverter.test.ts`,
`occasionCivilEntry.test.ts`).

For a leilouy nichmat, a line under the date's label says which one to
enter: the date of death, from which the years are counted. Only the first
one is an exception: when the death has just occurred, the first year is
counted from the day of the burial. The line appears only for this choice;
it says nothing to someone entering a birthday
(`occasionCivilEntry.test.ts`).

The same computation serves the calendar's converter, next to « Mes dates »
("My dates"): a window, three tabs named after what you already know (a
Hebrew date, a civil date, a child's birth for their bar-mitsvah). The answer
reads in a soft-surface block, under the form, with no button to press: it
changes with each setting. It is not one more page; it is a question you ask
yourself in front of the calendar, and it is asked there.

### A choice is not forgotten from one year to the next

The converter keeps the **chosen** day and month separate from what it shows
for the current year. A year that lacks that month or that day shows the
nearest one (Adar II becomes Adar in a regular year, 30 'Hechvan becomes the
29th when the month only has 29 days), and the following year finds the
choice again: 14 Adar II comes back in Adar II, the 30th on the 30th.
Bringing the choice back in place erased it; three arrows later, Pourim had
become Pourim Katan.

Adar chosen in a regular year reads as Adar II in thirteen-month years: that
is the rule for personal dates and hebcal's rule for birthdays, and Pourim
falls there. Adar I chosen in a thirteen-month year stays Adar I. Held by
`src/__tests__/dateConverterChoice.test.ts`.

### A search finds what you meant

The same name is spelled ten ways: « Chabbat », « Shabbat », « Shabat »;
« Berakhot », « Brakhot », « Brahot »; « Pessa'him », « Pesachim ». The
catalog itself mixes Sefaria's English and French. A search bar that only
returns the exact spelling therefore only finds those who guessed ours, and
answers "no results" to everyone else.

All the site's search bars (library, daily reading, reading chains and
their texts, chiourim, cities for the times, guests, administration) go
through the same search, `services/fuzzySearch`, which answers in three
tiers:

1. the text as is, ignoring case, accents, apostrophes and Hebrew vowels;
2. its phonetic key, where the spellings of a single sound merge (ch, sh,
   kh and h; tz and ts; b and v; k, c and q; the e of the chva whether
   written or not; doubled letters);
3. the same key within one or two typos, depending on its length.

The third tier only speaks for lack of anything better: as soon as a result
matches the first two, the near matches stay silent. Otherwise « bava »
would bring back « Shabbat », one letter off, and the list would lose its
straightforwardness.

Several words are each searched on their own, in any order, and all must
match; a number is searched as a number (« 23 » finds Tehilim 23, never 123
or 24). Two letters only count at the start of a word, and a description is
only explored by word beginnings, with no typos: across a whole sentence,
everything would match everything. The phonetic key, too, is only searched
from the start of a word (« babametsia », typed in one go, finds Bava
Metzia): in the middle of a word, « chabbat » landed in the « Ahavat » of
Chaar Ahavat Hachem (held by `fuzzySearch.test.ts`).

What phonetics cannot guess is written down: « Genèse » for Berechit,
« Maariv » for Arvit, « Psaume 23 », the Hebrew names of the parachiot
(`datas/catalogAliases`), « London » or « ירושלים » for cities
(`datas/cityAliases`). These other names are never displayed; they only
serve for finding. When someone cannot find a text they were looking for,
that is where the word they typed gets added.

The library keeps the catalog order, its results grouped by corpus and by
book; the other lists sort from most to least relevant, the name that starts
with the query first (« lon »: Londres before Toulon).

### Three settings tabs, three questions

The settings do not form a single list. **Appearance** answers "what it
looks like" (theme, fonts, text size), **Notifications** "what rings",
**Preferences** "how the application behaves": the opinion followed for the
times, auto-scroll, and whatever will come to be filed there. A single
screen mixing all three forced you to read the whole page to find the line
you were looking for.

What lands in Preferences arrives as a **section**, with its title, and the
section is made of ROWS separated by a rule, like the list of times. No
card: a card answers a question you came to ask (see "The frame must be
earned"); a setting is a row you touch. Put in cards, three sections stacked
on a beige background gave three white boxes in a row, and the tab will only
get longer. The sections are separated by the same rule as their rows.

### The app profile is a list, not a menu

On the site, the profile is a menu on the left and a panel on the right:
there is room, and a click switches panels. Placed as is on a phone, that
menu went to the top of the page, the panel below, and each tab scrolled
down to its content: you never knew which tab you were on, nor what was set
without opening it. The app therefore has its own profile
(`NativeProfileHome.vue`), organized like a phone's settings; the site keeps
its own, which suits it.

- **Mon parcours, on the circle and in a row.** Signed in, the streak pill
  (the light and the count of consecutive days, together, on a light
  background) straddles the bottom of the initial circle, on the end side,
  set off by a border in the page color (`ProfileStreakPill.vue`); touching
  it opens « Mes lumières » ("My lights"). The « Mon parcours » row, at the
  top of Mes lectures ("My readings") and there for everyone, leads to the
  page and tells the day: « 1 sur 4 » ("1 of 4") at the end, and its bar
  under the name (`ProfileParcoursRow.vue`, the `progress` option of
  `SettingsRow`).
- **The site's profile banner** (`ProfileHeader.vue`): flat, in the theme
  tint. At the top, the initial circle (as soon as there is room; on a
  phone, the name takes the line), the name and, next to it, the same streak
  pill, the address below. On the light pill, the light reads whatever its
  color (a golden menorah got lost in the orange), and so does the count.
  Below, without a rule, across the full width: the day (« Aujourd'hui, 1
  sur 4 », "Today, 1 of 4", the light and the record), « Mon parcours », and
  the bar (`ProfileParcours.vue`). All in the banner's ink, in three tones.
- **A page of rows, grouped.** Mes lectures (the shortcuts), Réglages
  (Settings: appearance, language, notifications, preferences), Mon compte
  (My account: security, sign-out), Aide (Help: the help center and « Nous
  écrire »), L'application (The app: announcements, legal pages). A group
  never repeats the page's title or one of its own rows: without an account
  the page is called « Réglages », and that group « Sur cet appareil » ("On
  this device"). Each group is
  a panel (`SettingsGroup`), a surface without `card-hover`, and its rows
  (`SettingsRow`) run edge to edge, separated by a rule. The group's title is
  written in lowercase, above.
- **A row says where it leads and what is set there.** At the end, before
  the chevron: « Océan · Système », « Français », « 2 rappels » ("2
  reminders"), « Rav Posen ». You read the state without opening the page.
  What is wrong says so in place of the number: notifications blocked by the
  phone announce themselves as « Bloquées » ("Blocked"), in amber.
- **Three forms, one look.** An app page (chevron), an in-place action (no
  chevron: nothing opens behind it, « Gérer les cookies », "Manage
  cookies"), sign-out (in red). Each row is at least 52 px tall
  and responds to touch with a background, in the absence of hover.
- **Sign-out asks the question, in the app only.** On the site, it is a
  separate button; here, a row among others, which a thumb touches by
  accident when aiming at its neighbor, and signing back in requires a
  password and a network. So it is not irreversible, but undoing it costs
  too much for the rule "what can be redone with a gesture is not
  confirmed".
- **The sub-pages are real pages** (`NativeProfileSection.vue`,
  `/profile/appearance`, `/profile/language`, `/profile/notifications`,
  `/profile/preferences`, and for an account `/profile/account`,
  `/profile/security`): their own address, their Android back behavior,
  their iOS swipe. A discreet link at the top (« Profil », or « Réglages »
  without an account) goes back in the history rather than stacking it, and
  the title is centered. They reuse the site's settings as they are: only
  the way of getting there changes. The bottom bar tab stays lit on them
  (`activeOn`).
- **Language has its own row.** On the site, it opens the Appearance tab; in
  the app, it is rarely changed, and three languages read better as a
  checked list than as tiles (`AppearanceSettings`, `with-language` set to
  false).
- **Identity at the top, without a banner.** Signed in: an initial circle,
  in the theme color (the only solid touch on the page), the streak light
  straddling it, the name, the address and « Modifier mon profil » ("Edit my
  profile"). Without an account: the title « Réglages » and a card offering
  an account, two buttons, without insisting.
- **The site footer ends the page,** in small type: who makes the app, its
  social networks and the installed version, which we ask for from anyone
  writing about a bug.

The test `nativeProfile.test.ts` holds the page: what appears with and
without an account, the sub-pages each row leads to, the state shown at the
end.

### A message thread reads like a conversation

« Nous écrire » ("Write to us", `/contact`) and a message's sheet in the
backoffice show the same thread, through the same component
(`SupportConversation.vue`), like a messaging app: each message in a flat
bubble (surface radius, `rounded-control`), those of the viewer on the end
side, on the theme tint at 15 %, those of the other party on the start side,
on `surface-soft`. The time reads in small type in the bubble, the day as a
separator when it changes, and the other side's name only on the first
message of a run. The person's line breaks are kept.

- **A thread has its own page.** The person's page lists their messages as
  cards: the kind (in gray), the state and, when applicable, « Nouvelle
  réponse » ("New reply") on the solid tint (the only pill that demands
  attention), the first line of the message, then the beginning of our last
  reply. The whole card opens the thread's page (`/contact/:id`), without an
  arrow. Expanding cards in place put several conversations and several
  reply fields on the same page.
- **A thread's page is a messaging app.** In the app, it takes the whole
  screen, bottom bar included: a fixed header (back, subject on one line,
  kind and state below, « Détails » ("Details")), the thread scrolling on
  its own and opening on the last message (a short thread sits at the
  bottom, against the compose bar), and the compose bar fixed at the bottom
  (a
  rounded field that grows with the text up to six lines, the round send
  button beside it), which stays above the keyboard. On the site, the same
  messaging app fits in a card on the page. There is no state frame above
  the thread: the state is told like a line of the messaging app, as a gray
  pill centered under the last message (« Bien reçu. Nous le lirons et vous
  répondrons ici. », "Received. We will read it and reply to you here."). What
  the person sent and how the reply will reach them open through « Détails »,
  in a window.
- **The state speaks to whoever reads it.** The person sees « Envoyé »
  ("Sent"), « En cours » ("In progress"), « Répondu » ("Replied"),
  « Terminé » ("Closed"); the team sees « À traiter » ("To handle") in place
  of « Envoyé », in amber, like everything awaiting a decision in the
  backoffice (`AdminSupportStatus.vue`, the tones of `AdminStatus`). In the
  backoffice, the kind (idea, bug, error) stays gray: on the default theme,
  the theme tint and amber blended together, and only the status should draw
  the eye.
- **An unread reply is counted on the profile tab.** In the app, the bottom
  bar carries on the profile icon (or the settings icon, without an account)
  a pill with its number, on the theme tint, set off by a border in the bar's
  color; the profile's « Nous écrire » row says « 1 nouvelle réponse » ("1
  new reply"). Opening the thread turns both off.
- **Before sending, you know where the reply will arrive.** Under the
  backoffice reply field, a line says so (in the app with a notification,
  without one, by email only, nowhere), and the buttons that would have no
  effect do not appear.

### What cannot be edited does not look like a field

A field frame (`.field`) promises that you can type in it. In the profile,
the email address and the account ID carried one without being editable,
and they were tapped repeatedly (PostHog audit of October 2026, 2.7). They
now read as text, under their label; only the display name keeps its field,
since it can be edited. The ID is selected with one tap, for whoever needs
to copy it when writing to the team.

### Deleting your account is confirmed with what opened it

Firebase only accepts deleting an account after a sign-in less than five
minutes old. Google and Apple confirm through their own window; a password
account, however, had no way to do so from the screen, and had to sign out
and sign back in. The deletion confirmation therefore asks for its password
(« Mot de passe actuel », "Current password"), and the button stays disabled
as long as it is empty. Held by `src/__tests__/accountDeletion.test.ts`.

### A gesture that surprises must be able to be turned off

The double tap that starts auto-scroll happens by itself: two taps close
together on a phone happen, and the text starts moving down without anyone
knowing why. A switch in Preferences then removes it completely, gesture
included, rather than leaving people to figure out how to stop it every
time.

This is not the same as turning a feature off by default: it remains
offered to everyone, and only whoever complains turns it off. That setting
is kept on the device, and twice rather than once (see docs/app-native.md):
a setting made in order NOT to be surprised anymore must not come back by
itself at the next launch.

### A double tap is two taps on a still page

The switch is for whoever still gets surprised; most of the surprises came
from the gesture itself. It used to be enough for two fingers to be lifted
close together, in time and space, and that is also what two quick swipes
in a row look like: people scrolling a little fast started the auto-scroll
without wanting to. A double tap (`useAutoScroll`) is now:

- two real taps: each finger barely moved (12 px at most) and was lifted
  quickly (300 ms at most), so a swipe, however short, never counts;
- on a still page: the page did not scroll in the 300 ms before the first
  tap, nor between the two. The touch that catches a coasting page is a
  brake, not a tap.

While the auto-scroll runs, only the reader's own scrolling counts, not the
page moving by itself: a double tap still stops it. The `dblclick` that
browsers send after a double tap only counts if the touch listeners saw two
real taps. Held by `src/__tests__/autoScroll.test.ts` ("the double tap,
told apart from a fast scroll").

### A permission is requested after a gesture, never in the background

The system permission dialog only appears after a gesture that requires it:
touching « Télécharger » ("Download"), enabling a reminder. A background task
that would need it waits until it is granted, without asking for it. On
Android 10, the silent update of the Sidour thus made the storage permission
pop up when opening a service, without anyone having asked for anything
(`docs/app-native.md`). And a refusal is stated for what it is, with where to
go to change it, rather than sending people off to check their connection.

### The compass is requested on opening, states its accuracy, and is held flat

The Kotel compass (`KotelCompass.vue`) sometimes sent people praying in the
wrong direction without anything saying so. Three rules came out of it.

- **The permission goes out with the gesture that opens the window.** iOS
  only gives the orientation after a gesture; the window requested it one
  loop turn too late, Safari refused without asking anything, and you had to
  touch « Activer la boussole » ("Enable the compass") right after touching
  « Direction du Kotel ». The window now starts the compass within the
  gesture itself (a synchronous `watch`, like the tefilin mirror for the
  camera). When the button remains necessary (a gesture that did not take),
  it sits **on the dimmed dial** (grayed, blurred, the arrow removed), and
  not under it: a dial that looks like it works makes nobody look for a
  button, and its arrow, frozen with north at the top, would point the wrong
  way.
- **Accuracy is visible, and can be restored.** Under the dial, three bars
  like network bars and a word (good, medium, low), given in degrees when
  the device provides it (Safari). On the dial, a halo in the arrow's color
  covers the sector where the Kotel lies: narrow, you follow the arrow; wide,
  you need to calibrate. « Calibrer » ("Calibrate") opens, in place of the
  dial, a phone tracing a figure 8 and the three gestures to perform;
  accuracy is followed live there until « Boussole calibrée » ("Compass
  calibrated"), and the dial comes back by itself (see "The compass fills
  when you face the Kotel"). The command is solid when accuracy is low,
  discreet otherwise, and remains offered when the device says nothing about
  its accuracy (Chrome on the site): « La flèche vous semble fausse ? »
  ("Does the arrow seem wrong?"). The low level is written in amber, the
  warning tint already used by the information notices. Where accuracy comes from:
  `webkitCompassAccuracy` on iOS, the magnetometer calibration status in the
  Android app (PjCompass plugin, `docs/app-native.md`).
- **The dial tilts opposite to the phone.** It stays horizontal, like the
  card of a marine compass on its gimbal: with the top of the phone raised,
  the top of the dial sinks into the screen; laid flat, it faces you. You
  want to straighten it, and you lay the phone down. The tilt follows the
  hand (the hand is what produces it, see "Motion answers a gesture"),
  capped at 55° so the arrow stays readable; the status line under the
  dial says « Tenez le téléphone à plat » ("Hold the phone flat") until it
  is. A bubble level in the center was
  ruled out: less visible, and one more dot on a dial that has only one
  thing to show.

Held by `src/__tests__/kotelCompass.test.ts` (the permission requested in
the opening gesture, the button placed on the dimmed dial, accuracy and
calibration, the tilt) and `src/__tests__/nativeCompassAccuracy.test.ts`
(the bridge to PjCompass).

### The compass fills when you face the Kotel

The compass window was a title, an introduction, the dial, then five lines
of text and the accuracy: whoever opened it read a block before turning
around. It now opens straight on the dial, and you find the way by feel as
much as by eye.

- **No icon, no title.** The button that opened it already said « Direction
  du Kotel »; the window keeps that name for screen readers, and the close
  cross alone sits in the corner (see "No icon on the left of a bar or a
  dialog").
- **Two lines under the dial, no more.** One status line says what to do
  now, in a few words: « Tournez-vous vers la flèche », « Tenez le téléphone
  à plat », « Calibrez avant de suivre la flèche » (low accuracy comes
  first: the arrow cannot be trusted then), « Vous êtes face au Kotel ».
  Then one line of figures: « Kotel : Est, 112° · 3 333 km ». The accuracy
  and « Calibrer » stay on their own row; the place, under the rule. The
  sentences that explained (the 'Amida said facing Jerusalem, "the arrow
  follows your device", "the phone is flat") are gone: the dial shows them.
- **A mark for "straight ahead".** A small triangle above the dial, fixed to
  the phone, is where the arrow is to point. It takes the theme color when
  you are there.
- **The dial fills from the bottom up.** As the arrow comes within 45°, the
  theme's solid fill rises in the dial, to a little under half; at 5° it
  fills it at once. The slow rise says "warmer", the jump says "there". Its
  surface is a slow wave on a spring (it overshoots a little and settles,
  more stirred the faster it moves), with a lighter swell of the same color
  behind it: two flat layers, not a gradient. What the color covers (the
  arrow, the letters, the graduations) is drawn again in `on-brand` on top,
  so the arrow turns white as the color reaches it instead of sinking into
  it. On the lock, the ring takes the color, the arrow swells for a beat and
  two rings leave the dial. You come out at 10°, not 5°: a trembling hand
  does not lock and unlock at every reading.
- **The phone clicks as you come close.** One `tick` every ten degrees within
  45°, like the notches of a dial, then one `done` on the lock: the way can
  be found without looking (see "Touch answers"). A notch only changes once
  the arrow is two degrees past its edge, so a reading that hesitates on an
  edge does not buzz.
- **A calibration that takes brings you back.** Whoever is tracing the 8 is
  not reading the screen, and kept tracing it after the text had said it was
  done. When accuracy turns good, the phone beats (`done`), the 8 and its
  check take the color, and 1.1 s later the dial comes back, its status
  saying « Boussole calibrée » for three seconds. Only a change counts:
  opened with the accuracy already good, the screen waits for its button.
  The three steps are shortened to a line each, numbered in small rounds of
  the theme color, without the title above them.

Without a compass (a browser that gives no north, a refused permission),
nothing fills and nothing clicks: the arrow is then drawn for north up, and
nothing says which way the phone points. The fill and its wave are cut only
when the system asks for less motion, not on a small machine (see "Motion
answers a gesture"). Held by `src/__tests__/kotelCompass.test.ts` (« face au
Kotel »: no title, the notches and the single lock, the threshold that
holds; the return after calibration, and none when accuracy was already
good).

### A setting goes where it can be reached

The opinion followed for the times (Rav Posen, Rav Ovadia Yossef) governs
all the times in the application: it therefore belongs with the other
settings, in the profile's Preferences tab. Except that on the site, the
settings page is reserved for accounts, and the opinion you follow must not
be: a button then carries it on the times page itself, next to the city
name, and it announces the current opinion rather than a vague word like
« Réglages ».

It is the same rule as for the location used for the computation: the city
name IS the button that changes it. What you read and what you set are in
the same place, and the button states the current state before offering the
change.

In the app, the button is not repeated: the page there is already topped by
two tabs and a bottom bar, and the settings are one gesture away.

### Back to top, only on long lists

The back-to-top button (`ScrollToTop.vue`) is the exception, not the rule.
A page goes without it unless it asks for it with
`meta: { scrollToTop: true }` (`SCROLL_TO_TOP` in `src/router/routes.ts`),
and only long lists one goes down to pick an item ask for it:

- the texts to take in a reading session (`detail-session`);
- the texts of a library section (`study-corpus`);
- the chapters, or the texts, inside a book (`etude-reading`,
  `text-reading` and their section routes; once a chapter is open, the
  reading menu takes the button's place, see below);
- the audio classes: the list, an author, a series, a class
  (`chiourim`, `auteur-chiourim`, `serie-chiourim`, `detail-chiour`).
- the team's announcements (`announcements`), a list that grows with time;
- the library home page, **only while searching**: its results can run
  long, its shelf does not (`requestScrollToTop` in `StudyPage.vue`).

Left out on purpose: the Sidour (touching its tab again already goes back
to the top), the Tehilim hub, the reading sessions home page, the admin
lists, and every page not named here.

Even there, it only shows once the top is **more than three screens away**:
closer than that, a few flicks of the thumb bring it back, and the button
would only cover the content. It shows while scrolling, then fades out.
Adding a page to the list is a decision: it is written here first. Held by
`src/__tests__/scrollToTop.test.ts`.

### The reading menu opens above its button

On a library text, a round button at the bottom right (`ReadingMenu.vue`)
stands in for the back-to-top button: it opens the text's table of
contents, the font size and the Hebrew / phonetic toggle. The panel pops up
**above** the button, and the button stays: it becomes the cross that
closes. What you touched to open is what you touch to close, in the same
place, without looking for a cross in the panel; the panel never replaces
what opened it.

To the right of this cross appears a second circle, the reading settings
one, which switches the panel from the table of contents to the settings.
The two circles then swap roles: the left one takes back the table of
contents icon and returns to it, the right one becomes the cross. The cross
is always on the circle touched last: you leave from where you came in.

A text whose table of contents would carry nothing but the text size and
« Haut de page » (no landmark, no Hebrew / phonetic toggle, nothing to
download or set aside, no compass or mirror: the daily Tehilim, the chnei
mikra, a reading session) keeps **a single circle**, the settings one. A
menu button that only led back to the top, next to the settings, was one
button too many. The settings then open directly and take in the text size
(at the top) and « Haut de page » (first of the commands under the
switches); the circle becomes the cross that closes. Held by
`src/__tests__/readingMenu.test.ts` (« garde un seul bouton rond, les
réglages, quand le sommaire n'a rien d'autre que le haut de page »).

A chapter of Mishna and a siman of halakha have no heading inside them, yet
one looks for a precise mishna or se'if in them: without landmarks they fell
under the rule above, and whoever wanted the fourth mishna of a chapter had
to scroll for it. Each mishna, each se'if is therefore a landmark of its
own (`lineLandmarks`, `useReadingNav.ts`): « Michna 4 » or « Séif 4 », then
its opening words in Hebrew, cut by an ellipsis, since a mishna is
remembered by how it opens more than by its number. The two circles come
back. A Tanakh chapter, the daily Tehilim or the chnei mikra keep a single
circle: they are read through, not searched verse by verse. Held by
`src/__tests__/readingMenu.test.ts` (« fait de chaque michna un repère, sous
son numéro et ses premiers mots »).

These settings are the ones you change **while** reading, not before:
auto-scroll (the same switch as in Preferences, see "A gesture that
surprises must be able to be turned off") and, on a service, « sans
tahanoun » ("without tahanoun"). The latter tells the application what the
calendar cannot know: a brit mila, a groom or a bar-mitsva in the
congregation, a house of mourning. The text is then rebuilt as on a day when
tahanoun is not said, with what drops out and what comes in its place. It is
valid only for **the day** it is set and turns off the next day: a simhá is
a one-day affair, and a forgotten switch would remove tahanoun for weeks
without anything showing it, the page never saying what it leaves out.

« Masquer les halakhot » ("Hide the halakhot") joins them, where the text
being read carries some: the legal instructions accompanying a passage (what
to repeat in case of omission) then leave the flow. They are there for
whoever is in doubt and clutter whoever knows, and a service is said every
day. Unlike « sans tahanoun », it is a reading preference, not a one-day
affair: it holds until changed, and it is off at the start, since nobody
should discover that a halakha existed on the day they would have needed
it. The setting only shows on a text that carries some: offering to hide
what the page does not display would suggest something was missed.

On the chnei mikra page, its two options join them too: « Chaque verset deux
fois » ("Each verse twice", on at the start: it is the practice itself) and
« Commentaire de Rachi » ("Rashi's commentary"), each with its hint. They
used to be two switches above the text, under the paracha's name: the only
reading options of the library left outside the menu, and one more block
between the title and the text. They stay shared with the daily reading
(`useChneiMikraOptions`). Held by `src/__tests__/readingMenu.test.ts` (« ne
propose les options du chnei mikra que sur sa page ») and
`src/__tests__/chneiMikraPage.test.ts` (« propose les options de lecture
dans le menu de lecture, et les retient »).

Under the switches, a rule, then what is done with a gesture instead of
being set: sharing the text being read, writing to the team, and, on the
site, getting the app. These three were only in the footer or in the About
tab, that is, where you finish; yet it is while reading that you want to
send a text to someone, and while reading that you see the typo to report.
They are rows, like the table of contents entries, and not solid buttons:
the panel stays a reading panel, not a toolbar. Sharing carries the text's
**public** address, the site's, never that of the in-session page nor the
local address of the app's webview, which nobody else could open.

Corollary: no bookmark on a tefila (Sidour, Sli'hot, Brahot). A service or a
blessing is read from the beginning; you do not come back to a paragraph as
to a verse of Tehilim; the menu's table of contents already leads to each
passage.

### The progress bar takes you through the text

The thin progress line at the bottom of a reading (`ReadingProgressBar.vue`)
is also a slider. A finger (or the mouse) laid on it takes the page to the
same share of the text, and the page follows while it slides: whoever looks
for the Amida in a whole Shaharit, or the end of a long daf, gets there in
one gesture instead of three screens of scrolling. The strip that catches
the finger is taller than the line, which no finger would hit: on the site,
3 rem, so that the slide can start well above the very bottom of the screen,
where the browser's own gesture leaves the page; in the app, 1.5 rem. In
Hebrew the bar fills from the right, and slides the same way.

In the app, the line runs along the top edge of the bottom bar, over it, and
the bar's white rises in a bump over its round times button instead of the
button sticking out of it: the line rides over the bump
(`composables/tabBarHump.ts`, one shape for both, a 12 px bell that clears
the button with a margin). A notch in the strip leaves the button its
touches. While the mini player lies there, the line stays flat, under it.

The finger pulls the line. Under it, the bar rises in a bump (64 px, a bell
rather than a peak: the line is stretched, it does not break), like a string
held between two fingers, with a round thumb on top; the paper under the
line hides the text it rises over. The titles of the text (the landmarks of
the reading menu) sit on the line, **with no frame**: the one being read
rides on top of the bump, large and straight, in Playfair Display and in the
primary color; the others lie along the bar on each side, small, leaning
with the line, each kept to its share of it so that two neighbors never
overlap. A halo of the page's color keeps them legible over the text. The
share reached (« 42 % ») stays on top of the bump, just above the finger:
the titles say which passage, the share how far into the text. A text
without titles shows it alone, larger.

It moves like something held: the bump follows the finger with a little
give, the titles glide from one to the next (the next one climbs the slope
and grows until it is on top, straightening up, while the one it replaces
slides down and shrinks), and, let go, the line springs back flat with a
small rebound. These are springs (`stepSpring`,
`composables/readingScrub.ts`), run frame by frame and only while the line
moves. When the system asks for less motion, the line goes straight where it
is going, without give or rebound. Crossing from one title to the next is
felt as a threshold (`tick`, see "Touch answers"). The round buttons of the
menu step aside during the gesture.

On the site, the mini player lies over the bottom of the screen: the bar is
then a line again, and the player keeps its touches. Two touches in a row on
the bar are two slides: the double tap that starts the automatic scrolling
does not apply there (`data-own-gestures`, held by
`src/__tests__/autoScroll.test.ts`).

On a text with landmarks, the round menu button names the one being read as
soon as one scrolls: it grows to the left around the title, then shrinks
back to a circle 1.8 s after the page stands still. Whoever sees the name of
the passage appear there understands that the button leads to the passages,
and that another one is a touch away. Not while the page scrolls by itself
(the title would never leave the text), nor with the panel open, which lists
them all. The button keeps its name for screen readers; the title is a hint
for the eye.

Held by `src/__tests__/readingScrub.test.ts` (the bump clearing the round
button: « clears the round button, with a margin, and the line riding over
it too »).

### One bookmark per book, and it shows

A book has only one ribbon: placing a bookmark removes the one the text
already carried (in the library, and separately in the daily reading).
Those that a previous version left in multiples remain until the next one
is placed (`readingProgressBookmarks.test.ts`).

The bookmark is a ribbon, like that of a real book (`BookmarkRibbon.vue`),
in the design of the ribbons that come out of the app's volumes
(`ArtVolume.vue`, `ArtSiddur.vue`): a red silk ribbon lying on the page just
before the marked verse. It comes out of the binding, on the right (the
spine of a Hebrew book), sticks out a little into the margin, runs a few
centimeters above the start of the verse (8 rem, not the full width) and
ends in a swallowtail, the split end that says "bookmark". The fold, darker,
is where it comes out of the page; a light line suggests the silk; a short
shadow sets it on the page. It is visible while scrolling, without coloring
any of the text. Its red has its own token, `--color-ribbon`, that of the
ribbon of the sidour drawn on the home page (`ArtSiddur.vue`), and not
`--color-danger`: it is not an error. In the gemara and the daily reading,
where passages follow one another within the same paragraph, the ribbon
opens a line before the marked passage. Only the tikoun does not get one:
its lines are those of the scroll, nothing is slipped in; there the passage
takes a light background and a solid stroke in the ribbon's red
(`.reading-bookmarked`).

### The reader toolbar fits on one line

Above the text, the bookmarks, the size, the tikoun vowels, the translation
and the Hebrew / form / phonetic toggle fit on a single line, even on a
phone. The toggle is always at the end of the line (on the right; on the
left in Hebrew, since the line reads from right to left): the commands that
come and go depending on the text line up in front of it, without ever
moving it, and the hand finds it in the same place from one text to the
next. Below the `sm` width, the text size leaves the bar (the reading menu
still carries it), and the toggle keeps the name of the chosen mode; the
other two take the abbreviated names they have in the menu (א, the drawing
of the form, Aa), their full name remaining in the tooltip and for screen
readers. Abbreviating everything made you lose sight of the mode you were
reading in. The translation is not offered in the page form (Vilna daf,
tikoun): neither one shows it.

### The row of previous and next holds at every width

« Précédent », « Tous les passages » and « Suivant » share one row from 20 rem
of width; under that (a small phone, large text) the link in the middle goes
under the two buttons. A long name (« Tehilim 148 (קמ״ח) ») goes on a second
line inside its button. Neither is cut, nor pushes the page sideways.

In Hebrew the arrows turn round (`rtl:rotate-180`): « back » points to the
right, « next » to the left. Held by `src/__tests__/readerArrows.test.ts`.

### Without a network, the reader says so

« Vous êtes hors connexion, et ce texte n'est pas sur cet appareil. », rather
than « could not be loaded »: the first one tells what to do. The text opens
by itself when the network is back.

### Chnei mikra is checked off aliyah by aliyah

On the chnei mikra page, each aliyah carries its check where it ends
(`AliyaCheck.vue`), and its plain title above its text. Chnei mikra is read
over the course of the week, an aliyah or two at a time: one checks it off
where one stops reading. Whoever read it elsewhere (at the synagogue, on
another device) ticks it in the list of the week's aliyot, opened from the
paracha's name (`ChneiMikraAliyotSheet.vue`), without scrolling down.

The check used to sit twice, in place of the title above the text as well.
It was taken away from there: everywhere else a reading is marked at its
end, and a control met twice per aliyah, fourteen times in a paracha, was
one too many.

The check is a pill track up to 18 rem wide and 44 px high, with a 36 px
disc on the left carrying a chevron and the aliyah's name in the middle, on
one line, with **no border and no shadow**. Unread, it holds **no orange at
all**: the track is white (the surface of a card), the disc a soft gray (the
text color at 7 %) with its chevron in the secondary text color. A first
version, a 60 px track with a border, a white disc ringed in the theme
color with a shadow, and « Glissez à droite une fois lue » ("Swipe right
once read") under the name, was too large and too wordy for a control met
at every aliyah of a paracha, and its borders were not the site's.

The orange comes with the gesture, in motion. It is **swiped right**, as a
card of the home stack or of the Sidour says it is done: as soon as the
disc moves it turns solid brand color, and a band of the same flat color
(no gradient) follows it, rounded at its end, the name fading as it covers
it; past 110 px the disc takes its check (one "threshold" beat). Let go
there, or tap, the aliyah is read: the band **sweeps across the whole
track** (0.6 s, a quick start and a long soft landing), the disc slides to
the right and turns white, then lands with a small bounce while its check
draws itself in the theme color, and the line says « 1re montée · Lue » in
the color written on the brand (`on-brand`). The bounce and the drawn check
play only on the check one has just touched, not on one that opens already
read. Swiped back to the
left, or tapped, the band withdraws under the disc and fades: unread again.
With reduced motion, the states change without moving. The swipe goes right
in every language, as everywhere in the app. A tap does the same (a mouse,
a screen reader, Enter or Space): the gesture is the invitation, never the
only way. It replaces a small « Marquer comme lue » link at the end of each
aliyah, borrowed from « Mes Téhilim », which was easy to miss and sat only
at the bottom.

**No check for a single aliyah that ends with the pull.** Opened from Mon
parcours for one aliyah (`?montees=3&objectif=`), the reading ends with the
pull of the day's portion (`PullToMark`), which checks that aliyah: a check
of its own just above it asked the same thing twice. The aliyah then shows
its plain title and nothing at its end but the pull. With several aliyot
(the sixth and seventh on Friday, or « Toute la paracha »), each keeps its
check, to be ticked one by one, and the pull still does them all at once.
Held by `src/__tests__/aliyaCheck.test.ts`.

At the top of the page, right under the paracha's name, seven dots say
where the week stands: one per aliyah, solid in the theme color once read,
a ring until then (fourteen for a double paracha, a wider gap between its
two halves). They replace the bar « Montées lues : 3 sur 7 » that sat lower
down with its percentage: the dots say the same thing in the place one
looks first, and they also say **which** aliyot are read, not only how
many. The sentence stays for screen readers. They show the same way when
the page is opened from Mon parcours (« une montée par jour ») or on its
own.

The paracha's name is the button that opens the week's aliyot, in a bottom
sheet (`ChneiMikraAliyotSheet.vue`): a row per aliyah, the ring of
« Marquer comme lue » filling with its check. It is there for whoever reads
chnei mikra in a printed book, or has read an aliyah elsewhere, and does not
want to scroll to the end of an aliyah to check it off. These are the same
checks as the buttons in the text. An earlier version had put the list
in a card « Les montées de la semaine » above the text, always open, with a
pill beside each title in the text: two ways of doing one thing in plain
sight, and a frame more at the top of a long page. The list now waits
behind the name, closed until asked for. Held by
`src/__tests__/chneiMikraPage.test.ts` (« dit sous le nom de la paracha les
montées lues, et les coche depuis ce nom »).

The checks are stored by week (the Chabbat of the paracha): the following
week starts from zero, and browsing back to a past paracha finds its own.
They are kept in Mon parcours, carried along by the account and tied to the
« une montée par jour » ("one aliyah a day") chnei mikra (see
`docs/parcours.md`). The daily reading, which also shows chnei mikra, does
not carry them: it already has « Marquer lu » per section.

### The verse number opens the verse, and the text is justified

In a text that numbers its verses (a chapter of Tanakh, of Mishna, a siman
of halakha), the number is written at the start of the verse, inside its
first line, small, in the theme color and in Manrope (`.verse-num`), as in
a printed book. It used to hold a column of its own in the margin, and all
the height of the verse under it was lost width; in Hebrew, where the text
starts on the right, the column took even more. It stays out of a selection
and out of what the table of study sets aside.

Every reading text is **justified**: the Hebrew, the phonetics, the
translation, the Targum and Rashi of the chnei mikra, the gemara and the
commentaries of the study panel, like the tefilot already were. Aligned on
both edges, a verse fills the width of a small phone instead of leaving a
ragged margin. The last line of a paragraph stays aligned to its start, and
the Latin text is hyphenated (`hyphens: auto`) so that justified lines do
not open wide gaps.

### The translation reads under the verse

The translation (`docs/traductions.md`) is not another page or another
column: it sits under each verse, in the Latin reading font
(`--font-reading`), one step below the Hebrew and in the secondary text
color. The Hebrew remains the text being read; the translation accompanies
it, and two columns would not fit on a phone. In the Talmud, the daf stops
being a single block: each sentence of the gemara is followed by its own,
otherwise you would no longer know what translates what. Steinsaltz's bold
stays there (the literal translation), in the text color, and his
explanation in roman: the difference is part of the text.

The command sits in the toolbar, after the Hebrew / phonetic toggle, with
its drawing and its name (« Traduction », "Translation"); when on, it takes
the theme color. It only appears on a translated text, and not on a tefila.
The same setting lives in the menu's reading settings, with the choice of
language when the text has two, the interface language first. When the
reader's language is missing (the Talmud, which we only have in English), a
sentence says so above the text before showing the other: nobody discovers
an English translation without knowing why.

Who translated it reads at the end of the text, where what closes a page is
read, in one line: « Traduction : » and the translator's name, nothing else.
The name leads to the translation on Sefaria, which carries the edition and
the license (`docs/traductions.md`, "Crediting a translation").

### A text also reads in the form of its page

The gemara and the Torah have a form the reader knows by heart: the Vilna
page, identical from one edition to the next (one cites "the top of 2b"), and
the column of the Sefer Torah. The reader offers them as a third way of
showing the text, between Hebrew verse by verse and phonetics: a single
group of three buttons in the toolbar (« Hébreu » ("Hebrew"), the form,
« Phonétique » ("Phonetic")) and, abbreviated, in the reading menu (א, the
form's icon, Aa). The form button carries its drawing and its name: an open book and
« Page » for the gemara, a scroll and « Tikoun » for the Torah (the name of
the book in which the reading is prepared, whose right-hand column is that
of the Sefer Torah; « Sefer Torah » read like an object, not like a way of
reading). It
only appears on texts that have a form (a gemara, a paracha); the Prophets
have petou'hot but no Sefer Torah column to reproduce. The choice is kept on
the device (`usePageForm`, a single preference for both); phonetics takes
precedence while it is being read and gives back the form when returning to
Hebrew.

**The daf page** (`TalmudDafPages.vue`, `TalmudPage.vue`): one amoud per
page, under its « Daf 2a » marker (the reading menu's anchor). The gemara is
in the center, without vowels, with full stops and colons but no other
modern punctuation, in square letters
(`--font-hebrew`); Rachi is on the binding side (on the right on amoud a,
the left-hand page of the open book, on the left on amoud b), Tossafot on
the edge side, in Rachi script. The commentaries share the first four lines,
run alongside the gemara, and the one that outlasts it passes beneath it in
its half; the one that ends earlier lets it widen. The layout is measured on
screen (floating blanks over three stacked layers, in the manner of
daf-renderer) and redone when the width, the reading size or the fonts
change. The sizes follow the page's width, to keep its proportions, without
going below 13 px for the gemara, then the reading size. The page has no
frame or background of its own: the text draws the form. Rachi and Tossafot
only load when the page is opened; if they are missing, a line says so and
the gemara remains alone in the center.

**The daf page is the book's, line for line.** Each line of the gemara, of
Rachi and of Tossafot is placed where Vilna prints it, with the words it
puts there (`TalmudPrintedPage.vue`, `dafLayout.ts`,
`public/texts/talmud-layout`): same lines, same page shape, on every screen.
Our fonts do not have the widths of the book's: the size of each script is
the one that makes its median line fit without distorting it. **Each line
fills its box from edge to edge**: shorter, it is justified (its spaces open
up, its letters widen only slightly); longer, it tightens. Both edges of a
column are therefore straight, as in the book. The true width of each line
is read on screen once written, not estimated. **The opening word** of a
tractate or a chapter is written very large, in bold, in the blank the
commentaries leave above the gemara, without a frame; « מתני׳ », « גמ׳ » and
the first word of a chapter beginning mid-page are in bold within their
line; **the word that opens each Tossafot** is 1.4 times the size of the
dibbour, as in the book, whose second line steps in to make room for it;
« הדרן עלך … » is centered, in bold, at the end of the chapter. **The words
are the book's**, abbreviations included (« המע"ה »); the full stops and
colons that part the sentences of the gemara are ours, for the book has
almost none and is hard to read without them. **A misprint of the book stays
on the page**: a small mark in the primary color stands before the word,
and one line under the page says the right one, in the size of the
interface's text. The text form has the right word, without a note. **A page
without gemara** (Nazir 33b, two columns of Tossafot) has its place among the
others; the text form keeps its marker and says in one line what the book
prints there.
Only the pages near the screen are written: a thirty-page chapter opens as
fast as a single page. The
dibbour hamat'hil is
in bold square letters, including when the file does not mark it (it then
ends at the first period). **Where our text has nothing and the book has lines** (a word, a
paragraph Sefaria does not provide), the page writes the book's text, in
its column's script: it has no hole. What the book prints and we do not
have is not invented: not the catchwords, not the marginal notes, even
where they run on under the page, not a commentary we do not have (its place
stays blank). A block the book sets wider than its page (the Tossafot at the
foot of six pages of Nedarim) is brought to the page's width, in smaller
letters. A page whose lines have
not been recorded is laid out our way, in the same form
(`TalmudPage.vue`).

**The reading size is a magnifier there.** A− / A+, and pinching in the
app, do not enlarge the text of the daf page: its lines would move, and a
Vilna page is recognized by its lines. They enlarge the whole page
(`TalmudDafPages.vue`): it takes from 100 to 210 % of the available width,
its characters follow its width, its proportions remain those of the book.
The enlarged page first overflows the reading column, equally on the left
and the right, into the room the screen leaves around it (`pageZoom.ts`): on
a computer it can be read whole, without sliding anything, which a mouse
without a touchpad cannot do. It keeps 16 px from the edge of the screen,
and from the commentary pane when it is open. What still overflows, on a
phone from the first step, is reached by sliding the page sideways. A page
opened already enlarged presents itself by its middle, the gemara; when the
magnifier changes, the middle of what you were looking at stays in place.

**The form of the page has its own size.** The daf page and the Sefer Torah
column do not share the size of the text (`usePageFormSize`, key
`pj-page-form-size` on the device, next to `useReadingSize`): the size that
suits a prayer is not the one that keeps the lines of a page, and going from
one to the other used to undo the size set for the page. While a form of the
page is on screen, A− / A+ and the pinch drive its size
(`useReadingSizeControl`); everywhere else, the text's. Each one stays where
it was left. Its steps run from the page at its ordinary width (×1) to ×2.1,
never smaller: **the daf page is never narrower than 400 px**
(`MIN_DAF_PAGE`, `pageZoom.ts`). Rachi and Tossafot are written at about 2 %
of the page's width, and a browser may refuse to draw text below a minimum
(the Android WebView writes nothing smaller than 8 px): smaller, the
commentaries came out larger than the lines measured for them, and ran into
one another.
On a phone, the page is therefore a little wider than the screen from the
first step, and slides sideways. Enforced by
`src/__tests__/pageFormSize.test.ts`.

**The beginning of each part is in bold**, on the daf page as in the gemara
read in one piece (`talmudOpenings`, `MarkedText.vue`): the « מתני׳ » that
opens a Michna and the « גמ׳ » that opens the Guemara, with the word that
follows them, the first word of the tractate (its Michna has no « מתני׳ »),
and the formula « הדרן עלך … » that closes a chapter. That is what the
printed page does, and it is how you find at a glance where you are. On the
daf page, Rachi and Tossafot likewise have their dibbour hamat'hil in bold
square letters.

**A passage and its commentaries answer each other.** On the daf page, you
touch a passage of the gemara that Rachi or Tossafot explains: it is
highlighted, and all its commentaries with it, each in its column; the words
they quote are underlined in the passage. You touch a commentary: it is
highlighted alone, with its passage, where its own words are underlined. The
color is that of the selected passage everywhere in reading
(`--color-selection`), for the passage as for the commentary: it is what says
they go together. Only one selection at a time in the chapter; touching it
again releases it, and so does touching a passage without commentary. Under
a mouse, what can be touched takes a light tint. Nothing changes width; the
page is not re-laid out (`dafLinks.ts`, `TalmudPage.vue`).

**The Sefer Torah** (`TorahScroll.vue`): the letters alone, in the sofer's
script, **line for line and column for column like the scroll**. The scroll
is the one with 245 columns of 42 lines, where each column begins with a
vav: its lines are recorded for the whole Torah
(`public/texts/torah-layout`, `scrollLayout.ts`, `scripts/layout/scroll.py`).
The petou'ha ends the line, the setouma leaves a blank within the line, Az
yachir is written in bricks and Haazinou in two halves, where the scroll
puts them; a paracha that begins in the middle of a line begins in the
middle there. The large and small letters are large and small. Each verse
remains a passage for the reader: you touch it to open its commentaries,
and it is highlighted across all the lines it spans.

**A line fills the column the way the sofer fills it.** He does not spread
his words apart: he widens or narrows his letters. Each line is therefore
stretched in width, letters and spaces together, from 0.86 to 1.16
(`fitLine`); beyond that, the spaces take the rest, which only happens on
one line in two hundred. The column is 16.75 em wide, the width of the
scroll's median line in the sofer's script: half the lines stretch, the
other half tighten, almost all by less than a tenth. The pieces of a line
with blanks keep their script, and it is the blanks that take up the room. A
column wider than the others in the scroll (that of Az yachir, by a third)
is written smaller, to fit in the same page.

**Three blank lines separate two columns.** Nothing is written there, no
number and no rule: the blank is what says column. The scroll's blank lines
(before and after a chira) are, for their part, blank lines.

**The aliyah marker is in the margin**, as in a tikoun: a small label in the
theme color, in the interface font, written top to bottom to the right of
the line where the aliyah begins. It takes no room in the line. A thin
stroke above the first word of the aliyah says where it begins in the line.

**The column keeps its lines on every screen.** It is 18 em wide everywhere,
margin included: on a phone it is its characters that shrink (18 px instead
of 24 on a 375 px screen); it does not wrap. The reading size enlarges it as
a whole, like the daf page (`pageZoom.ts`, `useReadingColumn.ts`): it
overflows the reading column as long as there is room, then can be slid
sideways. Enlarged beyond the screen, it presents itself by its right edge,
where the lines begin.

**Without the scroll's lines, the column is written our way.** The line file
may be missing (no network) or no longer match the text: the column is then
justified over 21 em, with the marks and chirot recognized in the text
(`pageForm.ts`), a blank every forty-two lines (`scrollPages.ts`). While the
file is awaited, nothing is written: the column is not written twice.

**Vowels and teamim sit on it without moving anything.** A « Voyelles »
("Vowels") button, at the top of the page next to the forms, and a switch in
the reading menu display them on the column (`useScrollPointing.ts`). The
read word sits over the written word, in the same place
(`scrollPointing.ts`): the lines, the blanks and the chirot do not move. It
is in the reading font, which the reader chooses, since the sofer's script
does not carry these signs; the qri is read in place of the ktiv. A second
switch in the menu, « Appui long pour basculer » ("Long press to toggle"),
shows the other form as long as you keep pressing on the text, and returns
when you let go. It is off at the start: a long press usually serves to
select a passage, and this setting disables text selection and the system
menu on the column.

### The scroll pill is its own stop

During automatic scrolling, a pill at the bottom of the screen
(`AutoScrollPill.vue`) says that the page is moving on its own, and it is
the only sign of it. One tap opens it onto the speed, the next one stops.

It is the rule of the reading menu, just above: what you touched to open is
what you touch to finish, in the same place. Stopping used to be one more
row in the panel, under the speeds, that is, where you do not think to go
back when you simply want it to stop. A tap beside it closes the setting
without stopping anything: closing and stopping are not the same gesture,
and it is the broadest gesture that should do nothing.

The speed is set with a notched slider, from slowest on the left to fastest
on the right, and not in a list of labels. A list requires reading each row
to understand that they form a scale; a slider shows it, and is pushed with
the thumb without aiming at a row.

The slider has twenty notches, from 1 to 20; it used to have only four, one
per named speed (slow, medium, fast, very fast), and a reader asked for finer
steps. The chosen notch is shown as a number at the end of the « Vitesse »
("Speed") label, in tabular figures so that it does not jump around under the
thumb: a number is remembered from one reading to the next, "a little more
than medium" is not. The four named speeds remain as landmarks, a dot under
the track directly beneath their notch; twenty dots would make a ruler, not a
setting. Both ends carry the names of the extreme speeds, because that is
what they are. In Hebrew, the track flips with the page, and the slowest moves
to the right; the landmarks are therefore placed from the start of the line
(`inset-inline-start`), not from the left.

### The auto-scroll lets go of the page until it is at rest

On iPhone, the page is scrolled by the system (the web view's
UIScrollView), in another process than the script. WebKit's sources show
what a script's scroll does there: `scrollTo` sends an absolute position,
computed from a `scrollY` that lags behind the screen, and the web view
applies it without stopping the finger's drag nor the momentum that follows
(`_scrollToContentScrollPosition`, `interruptAnimation` off). Each frame,
the page was brought back to where the script believed it was, then pushed
on by iOS: the frantic back-and-forth that was reported. Three rules
follow (`useAutoScroll`, "the reader's hand"):

- **Nothing is set while the page is the reader's**: a finger on it, a
  burst of wheel or keyboard, and the momentum that follows a swipe.
- **The end of the momentum is read from the `scroll` events**, not from
  two frames reading the same `scrollY`: the auto-scroll takes over once
  none has come for a quarter of a second, however long the momentum lasts.
  On iOS, `scrollY` is an integer, and a fast swipe coasts for close to
  three seconds, the last of them at less than a pixel per frame: two
  frames read the same value while the page still slides. The old code took
  that for a page at rest (or gave up waiting after two seconds), which is
  why slow scrolling was calm and fast scrolling still fought.
- **The page is moved by steps, never to a position** (`scrollBy`, whole
  pixels, the fraction kept for the next frame). WebKit sends a step as a
  delta added in the web view to where the page really is: it never pulls
  the page back, and a jump made elsewhere (an anchor, the reader's own
  scrolling) is simply where the next step starts.

Held by `src/__tests__/autoScroll.test.ts` ("waits for the end of a long
momentum, however long it lasts", "moves the page by steps, and never
pulls it back").

### What closes a page is read at the end

The day's hiloulot close the times page, under the last time and before the
footnote, just as the printed calendar puts them at the bottom of its
column. No card: a card answers a question you came to ask, and this one is
not asked when opening the page (see "The frame must be earned"). A group
title, the same as those for the moments of the day, and names.

Some days carry nineteen. Four are shown, the rest expands: the page ends on
a line, not on a directory.

### A page of what to read is the reading

A page that says what to read for an occasion gives the texts, one under the
other, rather than their numbers to open one by one: the Tehilim of the
day, and the Tehilim by intention (`/tehilim/:slug`). One came to read the
psalms for a sick person; seven round trips to the library stood between
the page and the reading. For a deceased person, the page goes through the
whole order, a numbered step after the other (the blessing of the cemetery,
the Tehilim, psalm 119 by the letters of the name, the Kaddish, the Mishna,
the hachkava), with the contents at the top to go to a step: a step says in
one or two lines when it is said, then gives its text.

The website opens with the paragraph search engines read; the app opens
with one sentence saying what the page holds (`intentionAppIntro`). The
page for a deceased person is also a row of the Sidour, among the stages of
life: that is where one looks for it in the app.

### In the app, a reading ends with its text

On the website, the end of a page links to the pages around it (other
intentions, sharing Tehilim, the library, "Go further" under a festival):
search engines follow them, and a visitor who came from one finds the rest
of the site. In the app, one came to read: the page ends with the last
text, with no links to other pages under it. The library reader, the
festival pages of the calendar and the Tehilim pages drop these blocks in
the app (`isNativeApp`, or the `seo-web-only` class for prerendered markup).

### Writing to the team is offered where you finish, not where you start

The support form (an idea, a bug, an error in a text) is a window, not a
page: you open it from where you are and come back by closing it, without
losing the reading in progress. It opens from three places, all at the end
of a path: the site footer, the app profile (Help group), and
the bottom of the home page.

A fourth door opens in the middle of reading, in the menu settings (see "The
reading menu opens above its button"): that is where you see the error in a
text, and scrolling up to the footer to report it means losing your line. It
does not contradict the rule: it is still the person who goes looking for
it, behind two gestures, and not the application interrupting them.

On the home page, it fits in one line under the dedication, small and gray,
with the only underlined link: « Une idée, un problème ? Écrivez-nous »
("An idea, a problem? Write to us"). No card or solid button: the home page
did not come to ask this question, and a colored button at the very bottom
would compete for attention with the site's doors. Discreet then, but
visible: the line exists in the app as on the site, where you arrive after
having seen everything.

The window says what it attaches without asking (the medium, the platform,
the version) under the form, in small type: nothing goes out without the
person knowing, and nobody has to copy down a version number.

The site also asks the question on its own, once: « Tout se passe bien ? »
("Is everything going well?"), a small card at the bottom of the home page,
for those who have opened the app on three different days. On the home page
only, never on a reading page or while listening to a chiour, and never on
top of something else (introduction, open window, consent banner still
unanswered): a question asked of someone busy is an interruption, not a
kindness. It waits a few seconds after arrival, withdraws as soon as it is
answered (« Tout va bien », "All good", or the form) and does not insist: at
most three times, a week apart, then never again.

### The team speaks up when it has something to say

The team's information notices (a new feature, an incident, a question, see
`docs/informations.md`) have no reserved spot on the home page. A card only
appears there when there is something new, and it goes at the top of the
shortcuts of the moment, next to the greeting: an incident may explain what
is not working further down, so it is read first.

It has two forms. Not yet read, the announcement shows as a preview: its kind
as a pill, « Nouveau » ("New") as a solid pill, the title in bold and two
lines of the text, enough to know what it is about without opening it, then
« Lire la suite » ("Read more"). Once read, it shrinks for a week to the form
of the other shortcuts (a drawing, a line, a detail in small type): you know
the team has spoken, and it no longer takes the place of something new. Its
drawing is a bell, or, for an incident, the amber warning triangle.

The rest of the time, the list is not on the home page: it is found in the
site footer and in the app profile (the home page keeps, at the very bottom,
only « Écrivez-nous »). On the page itself, each
announcement is a card (it answers "what has changed?"), with its kind as a
pill and « Nouveau » as a solid pill, computed from the previous visit.

### The perpetual chain is entrusted with a name; it is not created

The perpetual Tehilim chain (`docs/chaine-perpetuelle.md`) is the only chain
you can always join. On the sharing home page, it sits under the create
button (`PerpetualChainCard`), in a card like those of the other chains: a
white frame, clickable as a whole, whose title takes on color on hover. It
does not take the theme color as a flat fill: on a page of chains, a solid
card read like an ad among the others. Color only marks what sets it apart,
« Toujours ouverte » ("Always open"), the number up front and the progress
bar. That number, at the end of the line, is the number of times it has
been completed; on the first round, there is nothing to count, and it does
not appear.

The card names nobody: « On y lit pour 5 personnes » ("We read for 5 people
here"). The names are those of the sick and the departed; they are read on
the chain's page, where people come for them, and not in passing on the home
page.

On its page, the header says « Lecture continue » ("Continuous reading") and
the current round where an ordinary chain gives its deadline and its
creator. Next come the counter (a single large number, three below that
support it), then « Pour qui l'on lit » ("Who we read for"), before the
draw: the names are said before reading. A line follows them, in small type:
a reserved Tehilim is read within 24 hours, then becomes free again. Nobody
owns the chain to free a forgotten spot; might as well tell whoever
reserves.

The names run on one after another, separated by a middle dot, like a
dedication, and not in rows: twenty rows would have pushed the reading three
screens down. Eight per group, the rest expands. Two groups, distinguished
by their name, written above each one (« Refoua chelema », « Leilouy
nichmat »), without a drawing (see "No icon on the left of a frame"). A
name does not break across lines (`whitespace-nowrap`).

The reader's own names are pills in the theme color, with a pencil, at the
top of their group: they are the only ones that open, and that is the pill
rule ("a pill states, except the one that carries an icon, which opens").
Those not being read at the moment (expired, or a departed person outside
the week of their anniversary) stay within reach of their author, as gray
pills under the list.

The « Proposer un nom » ("Suggest a name") window composes the name the way
it is said: the two first names side by side, and between them « ben » or
« bat », which follows the man or woman choice in view. A preview shows the
line as it will appear. For a leilouy nichmat, the date of death is chosen
like a calendar date (day, Hebrew month), and the sentence under the fields
says, even before it is chosen, what the date changes: without it, the name
is read for thirty days; with it, it comes back every year, in the week
before the anniversary.

« Signaler » ("Report"), on the chain, targets a name: the button does not
turn off after a first report, and the window asks for the name in question
instead of promising hiding at the third report. The « Bloquer ce créateur »
("Block this creator") checkbox does not appear: the creator is the team,
and blocking it erased the chain from the device.

Without a network, a name's window does not freeze: it says what is
happening and keeps what was entered. Offline, nothing goes out. If the
device believes it is online but the server is silent, it gives control
back after ten seconds: the request will go out on its own when the
connection returns, there is no need to redo it, and the name joins the list
when it arrives.

In the reader, « Vous lisez pour » ("You are reading for") keeps the two
groups of the chain page, each under its name: a refoua chelema and a
leilouy nichmat are not said the same way (`PrayerNamesLine`). Removing a
name asks the question, with the name (`useConfirm`); extending it does not:
it can be redone with a gesture.

A finished round is announced (« Tour terminé ! », "Round complete!") and
freezes nothing: the page, like « Un autre Téhilim » ("Another Tehilim") in
the reader, waits for the next round on its own, a few attempts over about
forty seconds, then shows the draw card. Beyond that, it does not insist: a
chain that does not restart is a failure, which reloading the page will
reveal, not an endless wait.

When creating a Tehilim session, the perpetual chain is offered in a
discreet line under the type, in small type: it does not divert from
creation, and does not promise a reader count that is not known.

### Nichmat 40 is ticked day by day

A Nichmat 40 chain (`docs/nichmat-40-jours.md`) has no texts to share out:
forty places and forty days. Its page therefore replaces the list of texts
with three cards, in the order a reader needs them: where the forty days
stand (a sentence, then a bar), their own place, then who reads.

The reader's place leads with today: « J'ai dit Nichmat aujourd'hui » ("I
said Nishmat today") is the solid theme button, full width, the only one on
the page; once ticked, it turns soft and says it is done. « Lire Nichmat »
("Read Nishmat") sits at the end of the place's title, a soft pill with its
book and its name. Below, the forty days are forty round buttons (round
controls), eight to a line on a phone, ten on a wider screen: a ticked day
takes the theme tint at full strength, a day that can still be ticked stays
grey, a day to come is faded and does not respond. Earlier days can be
ticked: a forgotten tick is caught up, not lost.

The readers are rows, not pills: forty names are read by place, with each
one's days on the right, green once they are up to date. The free places are
counted in one line below, not listed.

The header and the card give the forty days, « Du 16 octobre au 24
novembre », where another chain gives its deadline; a chain that waits for
its readers says « Commence quand les 40 places sont prises » ("Starts when
the 40 places are taken"). The « Instructions » pill does not appear: there
is nothing to reserve section by section, and the page says what to do.

### The backoffice is a tool, and it reads like a dashboard

The backoffice (`/admin`) is only for the team, most often on a computer
screen. It keeps the design guidelines (the beige, the borderless surfaces,
the round controls, Playfair for section titles) but not the layout of the
public pages: its titles are left-aligned, its lists are dense, and it goes
straight to what awaits a decision.

- **It opens on an overview**: four numbers (chiourim online, listens,
  sessions, authors), then « À traiter » ("To handle"), a list of rows that
  each lead to the already filtered list (`?filtre=draft`). When there is
  nothing to handle, the page says so in one sentence, with a green check
  mark.
- **Tabs count what is waiting**: a pill in the theme color for pending work
  (chiourim to review), red for a problem (reported sessions, ongoing
  incident).
- **A list is a single panel** of rows separated by a rule, and not a stack
  of cards: you scan it at a glance. Its filters are pills carrying their
  count; the active filter takes the solid color.
- **States have five tones, always the same** (`AdminStatus`): green for
  what is online, amber for what is waiting (draft, to review), red for what
  is withdrawn or reported, the theme color for a kind, gray for a detail. A
  state pill states; it is not touched.
- **The common action is a button, not the pill**: « Publier » ("Publish")
  next to a draft. Unpublishing, rarer and heavier, stays on the detail
  sheet or in bulk processing, behind a confirmation.
- **A selection brings up its bar at the bottom of the screen**, which stays
  within reach while you check items, and disappears when you clear it.
- **A detail sheet puts first what you came to check**: for a chiour, the
  audio player, then the content on the left and the filing on the right.
  What deletes is at the bottom, in red, never next to « Enregistrer »
  ("Save").
- **A platform keeps its color on every chart** (`AdminStatsPage.vue`):
  iPhone `#328cdc`, Android `#d46d01`, site `#7c5cc4` (`#8f72d8` on the
  dark surface), told apart by a color-blind reader too. Charts
  (`AdminChart.vue`) have one axis, hairline rules, a legend, a readout
  under the pointer or the arrow keys, and the same figures as a table. A
  figure not read yet is a « ? », never a zero.

### A short chain is confirmed

A deadline that falls tonight or tomorrow night (`services/sessionDeadline.ts`)
is not forbidden: a vigil, an urgent refoua chelema fit in one day. But in
September 2026, three chains out of nine had as their deadline the very day
they were created, and two stayed empty. The « Créer » ("Create") button
therefore first asks the question (`useConfirm`): « Attention, votre date
semble proche d'aujourd'hui » ("Careful, your date seems close to today"),
the end stated plainly (tonight, tomorrow night). « Oui, créer la session »
("Yes, create the session") creates; « Changer la date » ("Change the date")
returns to the field. Beyond tomorrow, nothing intervenes. Held by
`src/__tests__/newSessionDeadline.test.ts` and `sessionDeadline.test.ts`.

### What was entered for a chain survives signing in

Creating a chain requires an account, but the form opens without one: the
visitor fills everything in, clicks « Créer », and the prompt sends them to
sign in. On return, the form was empty. The input (title, description, type,
selected books, date, guests' emails) is therefore saved at that moment, for
the tab only (`sessionStorage`, nothing goes to the server), restored on
return and erased on creation. Held by
`src/__tests__/newSessionDraft.test.ts`.

### No icon on the left of a bar or a dialog

Icons set on the left of a text are being removed, little by little: they
repeat what the words say and take the width a phone needs. Where a picture
helps, it is a small illustration, drawn like the others, not an icon in a
tinted circle.

- **The selection bar** (`BatchSelectionBar.vue`, on a chain's page and on
  its management page) says how many texts are selected and what the
  button will do, with the button on the right. The two checks in a tinted
  square on its left are gone.
- **The confirmation dialog** (`ConfirmDialog.vue`): the title and the
  message, then the buttons. The question mark (or the warning triangle)
  in a circle is gone; an action that cannot be undone is still told by
  its red button.
- **The titles of the dialogs**: no icon before the title (« Rappels de
  lecture », « Instructions », « Convertir une date », « Mes dates », « Me
  rappeler cet horaire », « Avis suivi pour les horaires »). A back arrow,
  when the dialog has a second screen, stays: it is a command, not a
  decoration.

### No icon on the left of a frame

The rule above, carried to the end of the frames: a card, a notice or a
section that opened on an icon in its top-left corner, meant to stand for
what the frame holds, repeated what its title said, often with a drawing
shared by two different things (the same clock for the end of the Chema and
the end of the 'Amida). Those icons are gone, on the site, in the app and
in the back office:

- **Cards and notices**: the hiloulot, a chain's
  reservation in the reader, the resume banner, « Le texte étudié » of a
  class, the paused notice, the offline notice, « Mise à jour
  disponible », the series of the Studio, the figures and the to-do list of
  the back office. The title aligns with the edge of the card.
- **Section and window titles** (« Mes sessions », « Toutes les sessions »,
  « Cours sur ce chapitre », « Dans le Sidour », « À propos des horaires »)
  and the bubbles of the tips (`FeatureTour.vue`: the bubble opens on its
  title, without the solid round badge).
- **Lines of state**: the date of a chain, « Tout lu », a finished chain,
  a success or an error under a form, the toasts. The color and the
  sentence say it.
- **The groups of names**: « Refoua chelema » and « Leilouy nichmat » are
  told by their names, in the reader, on the chain and in the preview of a
  name.

The times at the head of a tefila and of the Sli'hot became a pill (see
"The time of a moment of prayer is a pill"); Chabbat, the fasts and the
'hamets took their object (see "The frames of the times page carry their
object").

Where a card led nowhere new, it lost its frame with its icon:
« Enchaîner avec Arvit », at the end of Min'ha, is now a link set on the
page, its name in the theme color and its reason under it.

**A list keeps its drawings.** In a list, the drawing at the start of each
row is how the eye runs down it and finds its line without reading every
name: the rows of the profile and the settings (`SettingsRow`), the
shortcuts of the web profile, the reading menu, the reminder slots, the
accounts of the security page, the steps of « Comment ça marche » and of
« C'est prêt », the benefits of an account. These stay.

So do what is a state or a command: the checkboxes and the radio marks of a
choice, the download state of « Hors ligne », the check of a class already
listened to, the waiting clock of a task of the day, the chips that state
(« Complet », « Lu »), the back arrows, and the icon inside a pill that
carries its name (see "A command placed in a text carries its name").

### One piece of information is said once

In one block (a bar, a card, a dialog, a header), a fact is said once. Two
ways of saying it (a count and a percentage, a status chip and a sentence,
a title and a card that repeats it) make the reader check that they agree.
Keep the more precise one; where the big figure at the end of a line is
the design (a download), keep it and drop the line that repeats it.
One exception, for the look: a progress card keeps its percentage beside
the count (« Lus : 1 sur 3 » and « 33 % » on « Mes Téhilim », the daily
reading, Ma journée in the library), and a chain's card keeps « 100%
réservé » beside « Complet ».

| Where                             | Kept                                       | Removed                                                                                             |
| --------------------------------- | ------------------------------------------ | --------------------------------------------------------------------------------------------------- |
| Selection bar, chain page         | « 2 textes sélectionnés », the button      | « Confirmer la réservation », « 2 Téhilim choisis » (a guest keeps « Finaliser en tant qu'invité ») |
| Selection bar, management page    | « Attribuer à un invité » for « Réserver » | « Supprimer les réservations sélectionnées », the mixed label, « (3) » on a lone button             |
| Library, download in progress     | the time left, the big « 50 % »            | « 12 Mo sur 40 Mo »                                                                                 |
| A text objective's page           | the title                                  | the same title in the « Aujourd'hui » card                                                          |
| Perpetual chain counter           | the big count                              | « Le tour 3 » in the sentence, the average after one round                                          |
| A program's portion or week, done | « Ce soir, c'est fait » and what was read  | « Portion faite », « Semaine faite »                                                                |
| New program, at one's own pace    | the stepper                                | the same pace repeated in the card                                                                  |
| Mes dates                         | « 12 Adar », then the civil date           | the Hebrew date again in brackets                                                                   |
| Audio queue                       | « 8 cours »                                | « (8) » on « Voir toute la file »                                                                   |
| Chain management card             | each row's name                            | « Par : David » above, « 1 réservation » under « Réservé »                                          |
| Write to us                       | « Nouvelle réponse »                       | « Répondu » beside it                                                                               |
| Home day bar                      | « Journée pleine »                         | « 5 sur 5 »                                                                                         |
| Paracha page                      | « Berechit », then « Lire »                | « Lire Berechit » (a double paracha still names each half)                                          |
| A closed poll                     | the « Sondage clos » chip                  | « Ce sondage est clos. »                                                                            |

Held for the download line by `src/__tests__/libraryOffline.test.ts`.

### A chain is shared as soon as it is created

A chain nobody sees stays empty: those that filled up had had from 6 to 24
visitors, the empty ones never more than two. On creation, the chain's page
therefore opens on the existing share window (`ShareModal.vue`), titled
« Votre session est prête » ("Your session is ready") and preceded by a
sentence: remember to share it around you, so that others take part. The
signal goes through the address (`?partager=1`), removed immediately: a
reload does not reopen the window.

### The Tehilim of a chain are read one after the other

Someone who takes several psalms in a Tehilim chain used to open them one
by one from the list, come back, mark each read, open the next. From two
psalms taken (`BATCH_READING_MIN`), the chain offers to read them at once,
on a page of their own (« Mes Téhilim », "My Tehilim",
`/share-reading/session/:slug/lecture`, `SessionReadingPage.vue`), laid out
like the daily reading of Mon parcours:

- **The reader's psalms of this chain**, read or not, in the order of the
  book; an abandoned draw (expired) is no longer theirs. A guest is
  recognized by the device, as everywhere else. The Yehi ratson once
  before, the three verses once after.
- **Each psalm is checked where it is read** (« Marquer comme lu »), and
  the list beside the text (at the top on a phone) checks it in one tap,
  with where one stands (« Lus : 2 sur 5 », and its bar). The mark under
  each psalm is the cursor every reading is marked with (`ReadSlider`).
  What is checked is the reservation itself, the ring of the chain's list:
  the chain counts it at once.
- **Nothing goes to Mon parcours**: it is the reading of one chain, for
  now, not an objective on the shelf.
- **Two doors**: « Tout lire maintenant » ("Read them all now"), a button
  beside the « Mes réservations » heading of the chain's page (no extra
  frame: the page is long enough), as long as there are several psalms
  taken and one is still to read; and, right after a reservation that
  leaves such a list, the question « Les lire maintenant ? » ("Read them
  now?"). A guest who declines sees the signup dialog as before.
- **On the perpetual chain, nothing is reserved, everything is read**: the
  boxes say « Choisir » ("Pick") and the bar has a single button, « Lire
  maintenant » ("Read now"): it opens the page straight away, without the
  question asked on the other chains. No name is asked (a guest reads anonymously, as with the draw). The reader's
  group is « Mes Téhilim à lire », a psalm being read says « En lecture par
  … », and « Tout lire maintenant » shows from one psalm. A psalm picked and
  not read goes back to the chain after an hour, pushed back while the page
  stays open (see `docs/chaine-perpetuelle.md`, « Read right away »).
- **Tehilim chains only**: a psalm is read whole, in one slot. A chapter
  taken in a Talmud or Michna chain would need the reader to show that
  chapter alone.

Held by `src/__tests__/sessionBatchReading.test.ts` (« reading the Tehilim
of a chain at once »).

### Remaining days are counted on the calendar

The « Je participe » pill counts calendar days until the deadline, not
rounded hours: « J-1 » the day before, and on the day itself **« Jour J »**
(« Last day », « היום האחרון ») rather than a « J-0 » that reads poorly. Each
language has its three forms, with Hebrew agreeing in the singular (« עוד
יום אחד »). Held by `src/__tests__/myParticipatedSessions.test.ts` (« Je
participe : jours restants »).

### A public name is never an email address

An account created by email without a « Nom affiché » ("Display name") (the
field is optional) took its address as its name, and that name goes out as
is into data readable by everyone: « Créée par jean.dupont@exemple.fr »
("Created by jean.dupont@exemple.fr") on a chain's card, the name on a
reservation. Without a display name, the account name is now what precedes
"@" (« jean.dupont »). Chains and reservations already saved keep what they
carry. Held by `src/__tests__/publicNameWithoutEmail.test.ts`.

### « Complet » means there is no spot left

A chain's percentage (`getSessionReservationStats`) is rounded to the unit,
except that it never says 100 % as long as a spot remains free: it then caps
at 99. On the Talmud (327 spots), 326 reserved displayed « 100 % » and
« Complet » ("Full") in red, and the last spot no longer found anyone. The
card decides « Complet » based on the spots themselves, no longer on the
percentage. Held by `src/__tests__/reservationHelpers.test.ts` (« ne dit pas
100 % tant qu'il reste une place »).

### A guest stays themselves from one visit to the next

A guest who reserves with their email makes it the identifier of their
reservation (`chosenByGuestId`). The form emptied on reload: the device no
longer knew who they were, and the guest could neither cancel nor mark as
read their own reading. The device therefore remembers the emails used to
reserve on it (`guestService.rememberGuestEmail`, key `pj_guest_emails`, the
five most recent), just as it already remembers the local identity of
guests without email, and they count in the guest's identity
(`getGuestIdentifiers`). Same scope as the local identity: this browser, not
another device. Held by `src/__tests__/guestEmailIdentity.test.ts`.

### A chain's deadline is the same in every time zone

The creator chooses a day; the chain ends at the end of that day, wherever
the person looking at it is. It used to be saved as an instant (end of day
in the creator's time zone), read back in the reader's time zone: created in
Paris for October 5, a chain read « 6 octobre » ("October 6") in Jerusalem,
and the edit modal saved it again as the 6th for someone who only corrected
the title, from Montreal to Paris. Chains therefore also carry the chosen
day (`dateLimitDay`, « YYYY-MM-DD »), which published versions ignore; the
display, the end of the chain, the remaining days and the modal read it
through `deadlineDayOf` (`services/dateService.ts`). It is authoritative only
if it matches the instant: an older version that moves the date rewrites the
instant without knowing about it, and then the instant is what counts.
Chains created before keep their previous reading. Held by
`src/__tests__/deadlineAcrossTimezones.test.ts`.

### The sign-in screen says what to do

A failure never shows Firebase's raw error (« Firebase: Error
(auth/invalid-credential). », in English in an app in French): each known
code has its sentence (`describeEmailAuthError`, `services/authErrors.ts`),
and the raw message only goes to PostHog, where it is useful. Under the
sentence, **the way out that goes with it**, a command with its drawing and
its name:

- the address or password rejected: « Créer un compte avec cette adresse »
  ("Create an account with this address"), keeping what was entered.
  Firebase does not say whether the address exists; the sentence therefore
  also covers an account created with Google or Apple;
- the address already registered: « Me connecter avec cette adresse » ("Sign
  in with this address");
- the device's last sign-in was with Google or Apple: the sentence recalls
  it, and the way out is that button.

A lost password has its own way out, always there under the password field:
**« Mot de passe oublié ? »** ("Forgot password?"), a padlock and its name.
Without it, the help went in circles: the rejected password offered to create
the account, the already registered address offered to sign in to it. It
keeps the entered address, clears the password, and has only one field; the
email goes out through Firebase Auth (`sendPasswordResetEmail`, in the
screen's language), and « Retour à la connexion » ("Back to sign-in")
returns to the form. The answer is **the same whether or not the address has
an account** (« Si un compte existe avec l'adresse… », "If an account exists
with the address…"): the screen is not a way to check who is registered.
Held by `src/__tests__/loginPasswordReset.test.ts` and
`e2e/firebase/auth.spec.ts`.

The last method used on the device (`services/lastAuthMethod.ts`) also
carries a pill, **« Dernière utilisation »** ("Last used"), placed on the top
edge of its button, outside the button whose label remains that of the
command; for email, next to the field's label. It survives sign-out: that is
precisely when it is needed. The trap it avoids was the most common on the
screen: an account created with one tap with Google, then, weeks later, an
address and password that never existed. Held by
`src/__tests__/loginEmailErrors.test.ts` and `emailAuthErrors.test.ts`.

### What an account leaves on the device does not join the next one

On sign-out, bookmarks, reading positions and personal dates stay on the
device: they belong there as much as before signing in. But when another
account signed in (a family phone, the synagogue computer), the merge poured
them into that account, another family's hazkarot and birthdays included.

The device therefore remembers the last account it followed, and enough to
recognize what belongs to it: for reading, the moment it left
(`pj-reading-owner`), everything dated before being its own; for dates,
which carry no timestamp, the list of those the account carried
(`pj_hebrew_occasions_owner`). Another account that signs in finds its own
instead.

What was entered without an account always joins the account that signs in,
whether before any sign-in or after an account left: it exists nowhere else,
and setting it aside would lose it. The same account coming back finds
everything, along with what was entered in its absence.

Two accounts of the same person (Google, then address) are two accounts: the
device cannot link them, and when in doubt it does not pour one's data into
the other. Each keeps its own; nothing is lost.

A device from before this rule cannot tell whose dates it holds: it applies
the old rule one last time (everything joins an account never adopted)
rather than setting things aside blindly. Held by
`src/__tests__/accountSwitchLocalData.test.ts`.

### Classes are listened to like a playlist

Audio classes have taken the form everyone knows from listening apps: a
series is a playlist, a rav an artist, a class a track. You no longer read a
grid of cards that all look alike; you browse, play, resume.

- **The catalog in rows.** « Reprendre l'écoute » ("Resume listening", the
  classes started on this device), the series, the rabbanim, then new
  releases and all classes as rows. A row scrolls sideways and overflows to
  the screen edge to say so; on a computer, two arrows scroll it. A search
  or a topic narrows everything into a single list.
- **Filters are asked for.** At the top, the search and, next to it, a
  « Filtres » ("Filters") button (its drawing and its name; the number of
  filters set as a pill). It opens a panel, the topics then the rabbanim,
  which closes on « Voir les N cours » ("See the N classes"). Closed, each
  filter set stays under the search as a solid pill, removed with one
  gesture. An always-open row of topics turned the header into a keyword
  cloud before the first class even appeared.
- **A row plays.** The whole row of a class starts it, and the displayed
  list becomes the player's queue: the end of a class chains into the next.
  Touching the playing class pauses it. It takes the theme color and its
  three bars, which freeze when paused and do not move in reduced motion. A
  started class carries a thin bar of what has been listened to, and what
  remains in place of its duration; a finished class, a check mark.
- **A series, a class, a rav: a playlist page.** The cover, the title, the
  rav (their circle and name), the duration; then a row of actions, « Lire le
  texte » ("Read the text") or share on one side, the big round listen button
  at the end (it resumes the started episode, and says which one to screen
  readers); then the list. A class page has no player of its own: it is the
  page you share, with the text studied, the description, the series.
- **The player is at the bottom.** A bar floating above the app's bar that
  follows from one page to another: the cover, the title and the rav,
  play, the next class while listening (close, when paused), the progress
  along the bottom edge. On a wide screen, it takes the full width with the
  controls and the progress bar in the middle, the speed and close on the
  right.
- **The full-screen player.** A tap anywhere on the bar opens it (its
  buttons keep their role), as does an upward swipe on a phone: the bar
  grows until it covers the screen. The arrow at the top, back, Escape, or
  on a phone the full screen pulled down (it follows the finger) close it:
  it shrinks until it becomes the bar again. You used to have to aim at the
  cover or the arrow, and nothing said where this page came from (held by
  `playerBarOpen.test.ts`). Where the listening comes from (« Lecture depuis
  Chaar Habitahon », "Playing from Chaar Habitahon"), the large cover, the
  title and the rav, the progress bar, then back 15 s, previous, play as a
  large circle, next, forward 30 s. The speed, to the right of the title (on
  a wide screen, in the bar, on the right): a pill that states it, and opens
  the list of speeds, from 0.75× to 2×, the current one checked; you touch
  the one you want (held by `playerSpeed.test.ts`). Cycling through it tap by
  tap forced you through all of them to go back. Further down, the text
  studied, what follows in the
  queue, and « À propos du cours » ("About the class"), which leads to its
  page. On a wide screen, two columns: the class on the left, what follows on
  the right.
- **The progress bar never goes back.** Released by the finger, it stays
  where it was let go while the audio there downloads; back 15 s and forward
  30 s, the system's controls and the start of the class move it at once.
  It used to fall back to the old position until the seek landed, then jump
  to the new one. A class resumed shows where it resumes before its audio
  has loaded, and the time shown changes with the second the audio is at
  (held by `playerSeek.test.ts`).
- **The queue reads at a glance.** « En cours » ("Now playing") first, set
  apart: the cover, the full title, the chapter and what remains, the
  dancing bars. Then « À suivre » ("Up next"), ten rows and the rest one
  gesture away: one row per class, separated by a rule, the number, the
  title on two lines at most and, below, the chapter studied and the
  duration. A compact list of one line per class did not show where you
  were. Above « En cours », collapsed, the earlier classes: a « Précédents »
  ("Previous") row and their count, which one tap expands in the same
  design, in series order. A class started in the middle of a series showed
  only what followed, and the start of the queue was lost (held by
  `nowPlayingQueue.test.ts`).
- **A title does not repeat its series.** In a list where the series is
  already stated (a series page, the player's queue), « Shaar Habitahon
  Shiour 10 Chapitre 2 » becomes « Shiour 10 Chapitre 2 » (`shortTitle`).
- **The player's color.** The bar and the full screen take on the series'
  binding, darkened, as a flat fill (`playerTone`), and write on it in
  cream; the play button is a cream circle carrying the binding. It is the
  only place where an app surface leaves the theme: like the holiday card,
  you recognize at a glance what is playing. No gradient, unlike Spotify.
- **The cover.** Classes have no image: each series receives a binding, like
  the shelf volumes, in a warm matte tint derived from its identifier (the
  same on every visit). In an embossed frame, its title in Playfair, in the
  center, as large as the cover allows: its size follows the cover's width
  (container units) and the title's length, without any word overflowing, on
  balanced lines. At the bottom, under a fleuron (two strokes, a diamond),
  the rav in small caps. A title written small in a corner got lost in the
  tint. At small sizes, the series' initials. A rav has the same binding,
  round. Outside the theme, identical in dark mode, in flat colors, the title
  cream at 4.5:1 at least on each tint (`components/chiourim/cover.ts`, held
  by `chiourCover.test.ts`).
- **Outside the app, like music.** The playing class shows in the Android
  notification and on the iOS lock screen, with its cover: the same binding,
  drawn as an image (`components/chiourim/coverArtwork.ts`), its title, the
  rav and the series. The controls there are the player's (back 15 seconds,
  forward 30, previous and next class). See `docs/app-native.md`, « Écoute
  des cours en arrière-plan ».
- **Titles keep their language.** A title, a series or rav name, a
  description are written by the authors: in Hebrew in the French interface,
  in French in the Hebrew interface. They carry `dir="auto"`: when cut, they
  lose their end and not their beginning, and their punctuation stays in
  place; they still align like the page around them, and an endless word
  wraps instead of overflowing (the `[dir="auto"]` rule in
  `assets/main.css`). A long title is limited to two lines in tiles, in the
  rows of a list and in the player's queue, three under the full-screen
  cover; `line-clamp` sets its own `display`, so it is never paired with
  `block`, which cancels it. When a line holds a number and a name, the
  number comes first: the end is what gets cut.
- **What is missing is said where it is looked for.** A class without a
  recording says so in the place of the play button; a class taken offline
  says it is not there. The loading page has the size of the loaded one
  (same covers, the series line kept, a page at least as tall as the
  screen): nothing moves when the data arrives. An empty list and a list
  that could not be read are never the same screen (`firebase/serverDocs.ts`):
  without a network, Firestore answers with an empty list and no error.
- **The text studied.** A class attached to a library book
  (`services/chiourTexte.ts`) says so on its page and in the full-screen
  player, through a card that leads to the book down to the chapter (« Chaar
  Habita'hon · Chapitre 4 »); a series, through « Lire le texte ». In the
  other direction, under the chapter you have just read (or at the top of a
  book), « Cours sur ce chapitre » ("Classes on this chapter"): those of the
  chapter first, three to five rows, the rest one gesture away. Nothing under
  a tefila: people come there to pray.

No image, no gradient: the progress bar is a track in two flat colors under
the native slider.

### Mon parcours: the wall is built in stones, and only it

Mon parcours (`/parcours`) tracks what you have set yourself to keep up: a
text to finish by a date, a habit, the month's Tehilim, the week's paracha, a
text reread every day. What has been done shows as a wall being built, one
stone per day (`components/parcours/StoneWall.vue`): one column per week,
from Sunday at the top to Chabbat at the bottom, the highest row like a
foundation course.

- **Stones are for history, and only for it.** The wall of the last five
  weeks, the whole wall, its legend. A stone laid, everything done; half
  laid, part of it; white, Chabbat, a holiday or nothing planned; a hollow,
  nothing checked; the dotted spot, yet to come. What is planned or chosen
  stays **flat**: a program's week is a bar chart (`WeekBars.vue`), a habit's
  week flat boxes, like the choice of days. In the middle of a page,
  stones said "built" for what was only a plan. One exception, asked for by
  the owner: the house of the home tab is built in stones for a second when
  it is touched (see "The tab icons are drawn in pieces"). They say nothing,
  they are the wall of the app, and they are gone a second later.
- **Stones are outside the theme**, like bindings: the tint of Jerusalem
  stone, in flat colors with a mineral grain (a texture, not a gradient),
  shared by the global class `.pj-stone`. Only the mortar darkens in dark
  mode.
- **The wall opens on today**, at the end of the reading direction (on the
  right in French, on the left in Hebrew), and fills the screen's width; you
  go back in time by swiping. A touched stone opens and can be completed,
  months later if need be.

### Nothing counts against you

The streak (consecutive days on which you did something) carries a
terracotta lamp, drawn as in the mockup (`ParcoursLamp.vue`): its flame
rises when the day is full, and lowers on a missed day without ever going
out. Chabbat and holidays do not break it: nothing is asked then. « Pas
aujourd'hui » ("Not today") removes a task from the day without counting it
missed. Today breaks nothing as long as it is not over. A past day can be
checked afterward, from the wall (that day's sheet). A backlog is stated
(« 6 michnayot de retard », "6 michnayot behind") with « Rien ne presse »
("No rush"), and is caught up as you choose (the week, by the end, all at
once, by pushing back the end, or « Déjà fait », "Already done"); the day's
portion never grows on its own.

### The streak lights

The higher the streak, the bigger what gives light
(`services/parcours/lights.ts`, `StreakLight.vue`): the old lamp at the
start, the candle at 3 days, the lantern at 7, the menorah at 14, the
lighthouse at 21, the moon at 30, the sun at 50 (from Pessa'h to Chavouot),
the stars at 75, the galaxy at 100, the supernova at 150, the quasar at 250,
and the light of the first day after a year. Held by
`parcoursLights.test.ts`.

- **Objects, not icons**, in the colors of the real thing and in flat
  colors, at the lamp's size (80 by 62): they take its place on the home
  page, in Mon parcours and the profile without moving anything. What burns
  keeps its flame, which rises and lowers like the lamp's; what radiates has
  a halo, a more or less vivid flat fill.
- **They live gently**, wherever they are (home page, Mon parcours,
  profile, « Mes lumières », the sheet of an earned light): the flame
  flickers, the halo breathes, the stars twinkle, the rays of the sun and of
  dawn turn slowly, the lighthouse sweeps from one beam to the other, the
  galaxy's arms turn in their disk seen at an angle (tips trailing), the
  supernova's shell moves away and its glow pulses, the quasar's jets turn
  around its core while pulsing. This is a deliberate exception to "Motion
  answers a gesture": a light that does not flicker looks out. The
  movement stays slow and small, a light still to be earned stays still, and
  everything freezes in reduced motion and lite rendering (`perf-lite`), on
  the settled state (`StreakLight.vue`, `ParcoursLamp.vue`).
- **You see the light of the current streak; you keep those of the
  record.** A streak that falls back lowers the light shown, never those you
  have earned: « Mes lumières » keeps them all.
- **« Mes lumières » is a list** (a sheet, `LightsSheet.vue`): the text at
  the start of the row (the name, the threshold, the sentence), the light at
  the end, placed without a background; the one for the current streak
  circled, « Votre lumière » ("Your light"). Taller than the screen, the
  sheet opens at half height, on its title, and unfolds when swiped up
  (`BottomSheet`, `tall`); it is the veil that scrolls, with no gesture to
  program.
- **What is coming stays in the shadow.** A light to be earned is only a
  blurred shadow, « À découvrir » ("To discover"), with its threshold (the
  next one says in how many days): you can make out a shape, nothing more.
  Slightly enlarged and pushed toward the edge, it overflows its card, which
  cuts it. You know there is something, not what.
- **An earned light is celebrated, once** (`LightCelebration.vue`): a
  moment after the gesture that lit it, a sheet rises, the light grows in it
  and its halo opens twice, with its name, its sentence and « Voir mes
  lumières » ("See my lights"). The last celebrated record is kept on the
  device; the first time, and when the record jumps all at once (the account
  read back on a new device), nothing is celebrated: we only celebrate what
  you have just done. Held by `e2e/firebase/parcours.spec.ts` (« la série
  qui franchit un palier allume une lumière, une fois »).
- **The light opens with a touch**, with no button beside it: on Mon
  parcours and in the profile (its pill, on the circle in the app, next to
  the name on the site), touching the light opens « Mes lumières ». It is the
  object itself, like
  the home page lamp that leads to Mon parcours; on Mon parcours, its name
  is written just below (« La ménorah · prochaine lumière dans 1 jour », "The
  menorah · next light in 1 day"), and its accessible name says so
  everywhere (« Mes lumières, La ménorah »).

### One goal, one volume

What is read (a program, a calendar reading, the day's texts) is a bound
volume on the shelf of Mon parcours and of the home page
(`ProgramVolume.vue`, `VolumeShelf.vue`), in the binding of its section
(`config/bindings.ts`, the same as the library shelf). A red ribbon sticks
out when the day's portion is waiting; the gilt border goes around the
cover as you advance, and a line under the volume says where you stand.
Habits are not books: they have their list, and their week in flat boxes.

- **All the same size, not the same thickness.** Volumes of different heights
  make a wobbly shelf: the cover is the same for all, and it is the page edge
  that tells the length (thin for a tractate or few texts of the day,
  ordinary for a seder or a calendar reading, thick for several sedarim, the
  thickest for the whole corpus).
- **Bound like the sidour** (`ArtSiddur`): the spine one tone lighter, its
  gilt bands and its hinge; a double gilt rule around the title (the border
  that fills up, and a fine rule inside); the title in gilt letters, a
  fleuron, the subtitle smaller below.
- **The title fits in its frame**, never beyond the border: it shrinks a
  little on its line (« Tehilim 1 » is not split for so little), then goes
  onto several lines, word by word (« Kodachim / Toharot »), three at most;
  a word too long even at the smallest size tightens rather than
  overflowing.
- **What is read every day makes a single volume**, « Lecture du jour »
  ("Daily reading"): two psalms, ten, a page you love, the Tehilim of the
  day of the month or of the week do not make ten books on the shelf. When
  they are only psalms, it is called « Mes Tehilim journaliers »
  ("My daily Tehilim") (« Tehilim » on the cover, « Chaque jour », "Every
  day", below), so that you know at a glance what it holds; the page takes
  the same name, the home page card its short form, « Mes Tehilim », which
  fits next to the volume it carries (`dailyName`). A text from another
  corpus brings everything back to « Lecture du jour ». The Tehilim of the
  day alone keep their own name (« Tehilim du jour » on the volume,
  « Tehilim 69 à 71 » on the card). Its thickness says how many texts it
  holds today, its border fills with the texts read today, and it opens
  their page (see "The daily book"), where the list is composed.

- **A volume touched on the home page opens the text**, at the place where
  you are (`readRoute`): a program's day portion if it is waiting, otherwise
  the continuation of what you have read; the daily reading; the day's
  Tehilim; the paracha. A long press, or a right-click, opens its page and
  its settings; a paused or finished goal opens its page. It used to open
  its page, which for a daily text or a cycle was made only of settings. In
  Mon parcours, the volume always opens its page; that of a text or a cycle
  begins with what there is to read today and « Lire » ("Read")
  (`ObjectiveTodayCard.vue`).
- **With a mouse, several shelves.** With a finger, the shelf scrolls
  sideways; with a mouse, it does not scroll (not everyone has a touchpad):
  the volumes move onto one more shelf, each row with its own shelf across,
  as in a bookcase.

Choosing what you read happens on the same shelf: the sedarim standing up,
one touch takes one, another puts it back, you take as many as you like. A
single tractate is found by its name (the search) and comes out of its seder
like a thin book, placed in front of it.

### A program is read by the day or by the week

Three rhythms: every day, every day except Chabbat and holidays, or by the
week (the week's portion, to be spread as you like). No monthly rhythm: a
monthly portion gets put off until the next day until the end of the month,
and a program split that way gets abandoned. The pace is
shown before starting (« 3 michnayot par jour, 12 min environ », "3
michnayot per day, about 12 min"); changing the date or the rhythm restarts
from today, at the position reached.

What is read can always be corrected: under the program, « Cocher ce qui
est lu » ("Check off what you've read") opens a sheet with every unit, text
by text, in the flat cells of the week's portion (gold once read), the text
where one is unfolded and the others folded with their count and a round
check for the whole text. Tapping the last unit read ticks those before it;
tapping a ticked one goes back to just before it. « Annuler » ("Undo")
stays at the foot of the sheet after a change: a swipe can be wrong, and a
tick should never be one-way (owner's request, December 2026).

### The home page deck

On the home page (in the app, with or without an account; on the site, for
an account), Mon parcours follows the P2-Accueil mockup to the letter
(`components/parcours/home/`): the greeting and the Hebrew date, the lamp
beside them, the deck, its bar, the times card (the location, the upcoming
time, the time in large type), the untitled shelf.

- **The stack.** The top card, in solid color at the dimensions of the
  Sidour's card of the moment (124 px, the title in Playfair, the object
  that only sticks out through the top), says what there is to do now; two
  cards can be made out underneath, offset and reduced, paler and paler. An
  extra card (catch up) shows in light, the title in ink.
- **Touching opens the page**, directly (the text, the service), without a
  second touch. A card with no page (tefilin, guarding your tongue) opens its
  sheet.
- **The stack's gestures**: swipe right, it is done; left, later (the card
  goes under the stack). Below 110 px, the card comes back. What the gesture
  will do attaches to the edge of the card being swiped: a light pill (the
  check mark and « C'est fait » ("Done"), coming out from under its left
  edge; the clock and « Plus tard » ("Later"), from under its right edge),
  at mid-height, which follows the card and darkens to the theme color once
  the threshold is passed. Placed under the stack, the word used to stick to
  the edge of the card below. The open wallet does the same for each card
  (« Pas fait » ("Not done"), « Remettre aujourd'hui » ("Put back today")
  depending on its state). Pulled down, the stack spreads out, the cards
  underneath faster than the top one, and opens beyond 50 px. A
  long press (550 ms) opens the sheet; so do a right-click and the context
  menu key. A swipe never opens the page.
- **You see the next one arriving.** Once done, the card receives a check
  mark (a light circle, on the left side still visible, 260 ms), then flies
  off to the right, accelerating; at the same time, the card underneath
  rises to take its place, with a decisive step that carries it a little
  beyond before settling, and takes on its color; then an ink ring escapes
  from it once. Put off until later, the card flies off to the left, the
  next one rises the same way, and it goes back under the stack. It never
  comes back from the side it left: you do not confuse it with the next
  one. A screen reader hears « C'est fait. Ensuite : Arvit » ("Done. Next:
  Arvit"). These cues say what has just happened: a small machine
  (`perf-lite`) keeps them, and only the system setting asking for fewer
  animations makes everything happen at once.
- **The stack and scrolling.** With a finger, the page scrolls, even when
  resting on a card: the stack keeps a vertical gesture only to unfold,
  pulled down when the page is at the top. The open wallet scrolls like the
  rest of the page too; you fold it with « Replier » ("Fold") (with a mouse,
  by pushing it up). Sideways gestures remain for the cards. Held by
  `e2e/firebase/parcours.spec.ts` (« l'accueil au doigt »).
- **The wallet**: all the day's cards, from morning to bedtime, overlapping
  every 80 px, the object small in the corner. The top card keeps its solid
  color, those to do wait on a light background, those that are done go dim
  (soft background, gray text, faded drawing). Swipe right: done, even after
  the fact; left: later, or not done if it was. At the top, « Aujourd'hui, 3
  sur 8 » ("Today, 3 of 8") and « Replier ». No checkbox: the gesture is
  enough, and the sheet says it again as buttons. Each card keeps its
  element from one state to another: unfolding makes them slide from the
  stack to their place, those already done coming out from under the stack.
- **The sheet** is a panel rising from the bottom (`BottomSheet.vue`, the
  handle at the top): the moment, the name in large type, what there is to
  do, then two buttons per row (done, open, later, not today) and « Voir le
  programme » ("See the program"). Each gesture has its button there, for
  those who do not swipe, and on the site.
- **The order**: the service whose time it is (the card says
  « Maintenant » ("Now") and until when), then the present moment, those coming up, those already past,
  « Rattraper », and finally what was put off until later. A service says
  until when, or from when if it is upcoming.
- **Not time yet.** A service whose time has not come (Min'ha in the
  morning) goes after everything that is done now, even what was put off
  until later: the stack never offers in solid color what cannot be done
  yet. When it is the only one left, it waits at the top, set back: the card
  light and flat (a rule, no shadow), a clock and « Pas encore l'heure »
  ("Not time yet"), from when, the sidour faded. It cannot be swiped (pulled
  sideways, it comes back without marking anything); a touch opens its
  sheet, from which you can check it anyway. At its time, it takes back its
  color and its place. A habit likewise waits for its marker (chosen on the
  bar for study, the template's otherwise): « à midi » ("at midday") from
  'hatsot, « avec Min'ha » ("with Min'ha")
  from Min'ha guedola, « avec Arvit » ("with Arvit") and « au coucher » ("at
  bedtime") from nightfall (the bedtime Chema is not offered in the
  morning); « au réveil » ("on waking"), « avec Cha'harit » ("with
  Cha'harit") and « toute la journée » ("all day") do not wait. A habit from
  before markers, set at bedtime, also waits for night. Programs and cycles,
  for their part, never wait: their moment orders them, and study is done
  when you can. Held by
  `src/__tests__/parcoursDeck.test.ts`.
- **What is going on now is not in the stack.** The blessing of the moon,
  the 'Hanouka lighting and the counting of the 'Omer have their own block,
  « En ce moment » ("Right now"), above the times of the day
  (`HomeOngoing.vue`, `services/ongoingOccasions.ts`), parcours or not, in
  the app and on the site. In the stack, the moon waited under the service
  of the hour and did not show by day, and its few nights went by unseen.
  Each occasion is offered for as long as it lasts: by day for the night to
  come (« Ce soir », "Tonight", « À dire dès la nuit »), at night until
  dawn (« Cette nuit »); 'Hanouka its eight days, the candle of the night
  (before Shabbat on a Friday); the 'Omer its forty-nine days, the count of
  the day. One card each, in the shape of the old banners (the object in
  its corner, on the plain surface), the whole card opening the text, and a
  round « Fait » ("Done") button to mark it done (a word: the object
  already says what the card is, no icon beside it): the device remembers it
  (`services/parcours/occasions.ts`, shared with the Sidour page) and it
  leaves the home page until its next time. Nothing the rest of the time.
  Held by `src/__tests__/ongoingOccasions.test.ts` and
  `src/__tests__/homeOngoing.test.ts`.
- **The services are in the stack for everyone.** Without the « trois
  tefilot » habit (or on a day it leaves out), the service whose time it is
  still comes into the stack, as an extra card: « Maintenant », until when,
  the sidour, in solid color like the habit's (what you come looking for
  takes the color, counted or not). It opens the text, is swiped done like an occasion,
  and does not count in the day, on the wall or in the streak: only the
  habit, chosen, counts the services. It replaces the Sidour shortcut of
  the home page, which stays silent once the parcours has started. What is
  swiped here is also what the
  Sidour page knows is said, and what is said there (swiped, or at the end
  of the text) leaves the stack (see "The Sidour opens on the moment").
  Held by `src/__tests__/parcoursDeck.test.ts`.
- **« Rattraper »** ("Catch up"), an extra card for a program that is behind
  (« si vous avez un moment », "if you have a moment"), leads to the catch-up
  sheet; swiped right, the backlog is marked as read.
- **The day bar**, under the folded stack, is a button: one round box per
  task, ordered by moment; in ink, done; half tinted, the top card; gray,
  what is coming. The count at the end (« 3 sur 8 »). Touching it opens the
  wallet.
- **Under the home page volumes**, what is waiting and where (« ce soir
  7:1 », "tonight 7:1"), what is done (« fait ce soir », "done tonight"), or
  the position (« 72 sur 150 », "72 of 150"); in Mon parcours, the progress
  and the backlog (« 6 % · 9 en retard », "6 % · 9 behind").

### Ma journée, removed

Ma journée ("My day", `/parcours/journee`, the P2-Journee mockup) has been
removed, to simplify: the home page's stack and wallet already show the
day, in the order in which it is done. What it alone offered has found
another place:

- a past day is completed from the Mon parcours wall, in that day's sheet;
- the notice about texts to download for offline use is at the top of Mon
  parcours; the evening reminder has become the reminders of the day (see
  « Reminders of the day », below);
- its address (`/parcours/journee`) leads to the home page; that of the
  daily reading (`/bibliotheque/lecture-du-jour`, which the widgets, the
  watch and the evening reminder keep) has got its page back (see below);
- « Ma journée », in the study tab, also leads to the home page.

Two decisions remain from it: the back link at the top of Mon parcours pages
is a chevron and a name, in ink (`ParcoursBack.vue`); the page background
has its own token, `--color-page`, which darkens in dark mode.

### An open volume, its settings, the reader

A paused goal is visible without opening its settings: on the shelf, its
volume fades and carries an « En pause » ("Paused") pill (the drawing and the
word); at the top of its page, a strip says since when, that nothing is
lost, and « Reprendre » ("Resume") with one touch (`PausedNotice.vue`). The
pause used to be readable only in a switch, at the bottom of the settings. A
paused program shows no backlog; on resuming, its end moves back by as many
days as the pause lasted, and the pace restarts from where you were
(`resumeProgram`, held by `parcoursPlan.test.ts`). Otherwise you resumed
with weeks "behind" that you had chosen not to read.

- **A daily program** (P2-Programme): the volume in large size, its gilt
  border showing progress and its ribbon when a portion is waiting; « Vous
  en êtes à » ("You are at") and the position; the year's track; the day's
  portion, the only colored surface, which you open with « Lire » and swipe
  right when it is done (it then shows the next one); the backlog, without
  alarm (« Environ 4 jours. Rien ne presse. », "About 4 days. No rush."); the
  week as a bar chart; the planned end, the eve of the holiday when it is
  one.
- **A weekly program** (P2-Semaine): « Semaine 3 sur 52 » ("Week 3 of 52"),
  the week's card (the one on the home page), the portion's boxes to touch
  (« Où j'en suis cette semaine », "Where I am this week"), and the weeks,
  one stone each, named after their paracha.
- **Getting ahead.** Once a portion is done (daily or weekly), its page
  offers « Lire la suite », the next portion, and the volume touched on the
  home page leads there too; at the bottom of the reading, the ring marks it
  read today (« Lu en avance », "Read ahead"), and still offers what comes
  next. The lead is stated under the portion (« 4 michnayot d'avance », "4
  michnayot ahead"), without fanfare: the portions keep their size, the end
  comes sooner. Lightening the upcoming portions would change what you
  promised yourself without your having asked.
- **Chnei mikra, one aliyah a day** (`aliyot.ts`): one card each day, the
  sixth and seventh aliyot on Friday; a forgotten aliyah does not disappear,
  the next day's card shows two (« Noah, 3e et 4e montées », "Noah, 3rd and
  4th aliyot"). It opens the chnei mikra page reduced to these aliyot, with
  « Toute la paracha » ("The whole paracha") for the rest, and at the bottom
  the ring that checks it. The paracha setting switches from one to the
  other (« Une montée par jour », "One aliyah a day").
- **Rattraper** rises from the bottom like the sheet: the five ways as
  pills, the week redrawn with each choice, what was planned in the stone
  tint and what the catch-up adds in color.
- **Modifier** ("Edit", P2-Reglages): grouped rows, like the phone's
  settings (the rhythm, the moment, then pause and « Ranger le volume » ("Put
  the volume away"), in red, `--color-danger`); a touched row opens its
  sheet.
- **The whole wall** states above it the months being viewed (« De Av 5786
  à Tichri 5787 », "From Av 5786 to Tichri 5787"); the Mon parcours wall also
  opens there by spreading two fingers on it.
- **A day of the wall** opens as a sheet: the day as title, one node per
  task, « Fermer » ("Close").
- **At the bottom of a reading** coming from Mon parcours, the end of the
  portion: a small line, a ring and « Tirez vers le haut » ("Pull up"),
  that takes no room from the text. Once the page can scroll no further, a
  finger laid anywhere on the page and pushing it up again fills the ring;
  released full, the portion is done, and the full card says so (« Le
  signet a avancé », "The ribbon has moved forward"), with « Annuler »
  ("Undo"). The line grows into that card as it is pulled, one shape and
  never two that swap: the ring swells (from 20 to 76 px) and slides to the
  middle, the line fades out beside it, the heading and the two lines come
  in; full, it is the card itself, which then takes its place without a
  jump. While it grows, it rises over the end of the text with the page's
  color, its bottom fixed: the page keeps its height and stays at its end
  under the finger. Let go short, it shrinks back into the line
  (`endPullLayout`). The ring used to be pulled on a large zone of its own, which
  held the touches back: whoever laid a finger on it could no longer
  scroll. Now the page scrolls as usual, the line included. The pull is a
  gesture of its own (`endPull.ts`): the finger that scrolls the page to its
  end never marks it, even if it keeps going (a brisk scroll to the end of
  the text would otherwise mark it); neither does a sideways swipe, a pinch
  or a sheet's gesture. With a mouse, the line is dragged upward; for those
  who do not pull, it is a button. Held by `src/__tests__/endPull.test.ts`.
- The stones are in `components/parcours/stones.css`, which every component
  that lays them imports.

### New goal, on a single page

Creation follows P2-Creer1 to 3 and P2-Habitude, but on a single page: at
the top, the back link to Mon parcours, then the question in large type,
aligned to the start. What you choose at the top stays marked (the volume
pulled out of its shelf, the others set back; the pill in color), and the
next step unfolds below, under a rule, the page sliding down to it: the
part, then « d'ici quand ? » ("by when?") after « Suivant »; or the habit to
set; or the text to search for. Changing your mind happens at the top,
without going back. The choice no longer goes into the address: each address
change brings the page back to the top, and the page has to slide to the
section.

Once created, the goal does not open: you return to Mon parcours, which
slides to it and makes it arrive before your eyes (`useParcoursArrival`). A
volume falls onto its shelf, bounces twice and raises a golden dust (the
bindings' border), then its line appears; a habit slips into its list, in
the theme tint which fades, and the boxes of its week settle one by one.
Only once: nothing replays on reload. Held by
`e2e/firebase/parcours.spec.ts` (« un volume se choisit sur une seule
page »).

- **Que voulez-vous accomplir ?** ("What do you want to accomplish?") Four
  ways of choosing a book, each said once. First « Lire chaque jour » ("Read
  every day"): a single row, its small volume at its start, « Ma lecture du
  jour » (« Ajouter à ma lecture du jour » once it holds something), for
  everything read again daily; the Tehilim of the day are offered there and
  only there, ticked like a text (« Les psaumes déjà répartis »), so that
  one never wonders which of three places to take them from. Then the
  volumes standing on their shelf to finish a text by a date (Michna,
  Talmud, Tanakh, Tehilim); the Tehilim volume, chosen, says that the
  psalms of each day go in the daily reading, with a link to it. Then the
  cycles of the calendar as pills (Chnei mikra, the Daf Yomi); the habits as
  pills, and « Avec mes mots » ("In my own words") outlined, in ink. The habits offered are done every day without too
  precise a moment to keep: the three tefilot, the bedtime Chéma, tsédaka,
  guarding your tongue, a study period (the card opens the library). Tefilin
  and Birkat Hamazon are no longer there (the tefilot and the meal carry
  them); a habit already taken still reads.
- **A template is confirmed.** Touching a ready-made habit or a cycle adds
  nothing: a sheet rises (`PresetSheet.vue`), which says what it asks, its
  days and its moment as labels, then « Ajouter à mon parcours » ("Add to my
  parcours") in large type, « Régler les jours » ("Set the days") for a habit,
  and « Annuler » ("Cancel"). The button only accepts touch after 400 ms (the
  time for the sheet to rise): a double tap on the list does not reach it.
  « Ajouter à mon parcours », under a habit being set, waits likewise.
- **Only once.** A template already taken (a habit, a cycle, the Tehilim
  program) is no longer offered; removed from the parcours, it comes back.
  The sedarim, tractates and books that a current program studies stay
  dimmed on the shelf, « Déjà sur votre étagère » ("Already on your shelf").
  Adding anyway (a saved address, two touches) leads to the one you already
  have. Held by `e2e/firebase/parcours.spec.ts` (« un modèle se confirme »).
- **By when?** Four answers as a list: the eve of Roch Hachana, of Pessa'h
  (with the number of days), another date, or « à mon rythme » ("at my own
  pace": so much per day or per week, from which the end date is deduced).
  The rhythm in three segments; the answer in solid color, with its volume:
  what each study day requires, in units and in minutes, and the end. « Plus
  soutenu. » ("More intensive.") beyond half an hour a day. For weekly, the
  days on which the card comes to the home page, written out in full
  (Sunday, Wednesday and Friday by default). Then the moment, on the day
  thread of a habit (after Arvit by default), with what it does: the
  portion's card goes to the top of the home page at that moment, without
  waiting set back for all that; you open it whenever you like. It is saved
  (`anchor`) and changed in the program's settings, on the same thread.
- **A habit**: its name, its days as flat boxes (Chabbat paused for tefilin
  and tsédaka), and its moment. Only a study period and an « avec mes mots »
  habit choose it, by sliding the dot along the day thread: on waking, with
  Cha'harit, at midday, with Min'ha, with Arvit, at bedtime; that is where the
  question makes sense. The
  others have their own, by default, stated without a bar: the tefilot each
  service at its time, the Chéma at bedtime, tsédaka and guarding your
  tongue all day. The marker is saved (`anchor`), stated on the card (« Ce
  soir, après Arvit », "Tonight, after Arvit") along with when it opens: a
  line says so (« La carte vient à la nuit tombée ; avant, elle attend en
  retrait », "The card comes at nightfall; before that, it waits set back").
  The settings of a habit already taken reuse the same screen.
- **« Toute la journée » is a switch**, above the thread (`AnchorTrack`), for
  a program as for a habit: on, the thread goes dim and can no longer be
  touched; off, the dot returns to the last marker chosen. A link « ou toute
  la journée » ("or all day") written after the moment's name (« Toute la
  journée ») said the same thing twice, and did not show that you were
  leaving the thread.
- **A date is given in Hebrew and civil form**, wherever Mon parcours sets
  one (a program's end at its creation, on its page, in its settings, the
  catch-up that pushes back the end): « 29 Elul 5787 (1 octobre 2027) ». The
  Hebrew date alone cannot be placed at a glance in the year you are living.

### The daily book

The daily reading page from before Mon parcours is back
(`/bibliotheque/lecture-du-jour`, `LectureDuJourPage.vue`), fed by it,
without losing anything it knew how to do: you often have several texts on
the same day (several psalms), and you read them one after the other. It is
the page of the « Lecture du jour » volume and of the card of the same name,
and it holds everything read every day: the daily texts and the Tehilim of
the day of the month or of the week (`services/parcours/dailyBook.ts`).

- **In sections: one's own texts, then the day's psalms.** « Mes textes »
  (« Mes psaumes » when one chose only psalms, with their count) holds the
  texts taken one by one, in catalog order; then each Tehilim cycle followed
  has its section, under its name and its day (« Tehilim du jour »,
  « 3 Heshvan 5787 · Tehilim 18 à 22 »; « Tehilim de la semaine »,
  « Mercredi · Tehilim 73 à 89 »). What one chose comes first (the owner's
  choice, December 2026; it used to close the page). Readers asked for
  sections: in a single list in the order of the book (Tehilim 18 to 22, then
  23 taken alone, then 73 to 89), nothing said which psalms the day gave and
  which they had chosen. The headings show only when there are two sections
  to tell apart. A psalm both taken and given by a cycle that day shows in
  both sections, and a line above its name says so in each (« Affiché dans
  « Mes textes » et « Tehilim du jour » »). Each has its own mark and counts in
  the day: some read it twice. Once one is read, the other stays open and
  unmarked, and says under its name, with a check, « Déjà lu dans « Mes
  textes » »; the reader marks it, or reads it again (marking both at once
  was tried, and set aside by the owner). Every psalm stays together (one's
  own close « Mes textes » when a cycle follows), so what is said before and
  after (the Yehi ratson of the Tehilim) is placed once, before the first
  psalm and after the last.
  The paracha and the Daf Yomi are not there: they are studied, not read
  again every day, and keep their volume and page.
- **The list is composed on the page**: « Modifier ma liste » ("Edit my
  list") shows what the book holds, each removed with one touch (the cross
  and its name, « Retirer Tehilim 23 », "Remove Tehilim 23"); the Tehilim of
  the day and the search add several in a row. It opens by default when the
  list is empty. Held by `e2e/firebase/parcours.spec.ts` (« plusieurs
  textes d'affilée, lus à la suite dans la lecture du jour »).
- **Each text is checked off** (« Marquer comme lu », "Mark as read", the
  cursor at its end, `ReadSlider`) and folds; a touched title folds or
  reopens it. A text's chapters are checked off one by one, each at its own
  end (« 3/8 »), and the last one checks the text; the last psalm
  of a Tehilim cycle checks the cycle. The day is stated at the top (« 1 sur
  4 lus aujourd'hui », "1 of 4 read today", and its bar), counted in texts,
  each psalm of a cycle one of them.
- The reading menu, the text size (next to « Modifier ma liste »),
  auto-scroll, the screen that stays on, the notice about texts to download
  as before; at the bottom, in the app, the line of the reminders of the day
  (see below), in place of the evening reminder's card.
- **On the home page, a single card**: what is read today, one text or
  several, makes the « Lecture du jour » card (« 18 psaumes · Tehilim 23,
  Tehilim de la semaine »), which opens the page; swiped, it checks them
  all. The profile and the lamp count the day the same way. The Tehilim of
  the day alone keep their own card (« Tehilim 73 à 89 »), which opens the
  same page.
- **Several in a row**: at creation as on the page, a touch checks a text
  or the Tehilim of the day, the search can be redone as many times as you
  like, what you have checked waits above, and « Ajouter à ma lecture du
  jour (3) », stuck to the bottom of the screen, takes them all.
- The library keeps its own « Tehilim du jour » page, the reading of the
  day of the month, reached from the study page or the home banner. For
  someone who follows the Tehilim of the day, it ends with « Marquer comme
  lu » (`TehilimDayMark.vue`), which marks the day's psalms in the daily
  book: a reader who reached the psalms by another door must not find
  nothing to mark at the bottom. After sunset the library already reads the
  next Hebrew day while Mon parcours waits for dawn; the bottom then says
  so (« elle en est encore à Tehilim 69 à 71 ») and leads to the daily
  book, rather than marking psalms that were not read.

### Reminders of the day

The framed card « Le rappel du soir » ("The evening reminder"), at the
bottom of Mon parcours, is gone: a place to go earns no frame, and the
bottom of the page was the last place one looks. The reminders went up,
in two places, both in the app only (the site has nothing to schedule):

- **an alarm clock at the top right**, across from the back link, in
  `icon-btn` and in ink. A dot of the theme color says that at least one
  reminder rings. It is an alarm clock (`alarm-clock`), not the clock: the
  clock is the round button of the tab bar (the times of the day), and the
  two would be taken for each other;
- **a line under the light**, without frame, touched whole: « Rappels :
  Min'ha 18:33, Arvit 19:51 +2 » ("Reminders: ..."), the reminders still to
  come today, two by name and the rest counted. With none left today, the
  first of tomorrow (« Demain : Cha'harit 08:19 »); with none set, an offer
  in the theme color, « Me rappeler mes objectifs » ("Remind me of my
  goals"). The command carries its drawing and its name, as the alarm
  clock alone does not.

Both open **« Les heures de ma journée »** ("The hours of my day"), a bottom
sheet (`ReminderSlotsSheet.vue`): a row per point of the day thread (Réveil,
Cha'harit, Midi, Min'ha, Arvit, Coucher) and one for the day's summary
(« Dans la journée »). A row says its name, what its hour follows (« Heure
fixe », « 20 min avant Chkia »), how many of today's goals it gathers, its
hour today, and its switch. Rows separated by a hairline, no frames, as in
the settings. Touching a row opens its second screen, in the same sheet,
with a back chevron: two segments, « Heure fixe » ("Fixed time") and
« Selon le calendrier » ("By the calendar"). Fixed, the dial of the old
evening reminder (`pickers/TimeDial.vue`); by the calendar, the zmanim of
that moment as pills, each with its time today, then the offset: « Avant »
or « Après » in two segments, and the minutes as pills. Below, the hour it
gives today, large, in the display font, and what tomorrow's will be: the
person sees that it follows the sun. « Enregistrer » turns the reminder on:
choosing an hour is wanting it. Turning a reminder on asks for the
permission of the system then, after the gesture, never before.

The same sheet opens from the bottom of the daily reading, and from the
notification settings, where its row says how many reminders are on.

What rings is in `docs/parcours.md`, « Reminders ». The hours only ring:
they do not move the order of the home page deck, nor the opening of a
service, which keep their own rules (« The home page deck »).

### The home page to your taste

The home page can be customized (P2-AccueilModifier), in place, on the
home page itself: no separate page, no list of titles. The day's deck stays
at the top, always (faded while the others move, it is not arranged); below,
the blocks themselves (the times, my volumes, the three doors, my dates, and
« Reprendre », to be restored) wobble a little, for the duration of the
setting: you can pick them up. Each carries a « Masquer » ("Hide") pill;
hidden blocks stay in view at the end, faded (40 % opacity) and still, with
an « Afficher » ("Show") pill in the brand color. A block that has nothing
to show right now keeps its place as a dashed outline under its name. You
get there by a long press on a block (with a finger), which also picks that
block up at once, or through « Modifier l'accueil » ("Edit the home page")
at the bottom of the page; « Terminé » ("Done"), or Escape, leaves it.
« Terminé » stays pinned at the bottom of the screen, centered above the tab
bar, for as long as the mode lasts: placed at the foot of the list of blocks,
it was missed, one had to scroll the whole page to find it. The page keeps
room under the last block so that the button never hides it. The old address `/accueil/modifier` opens the
home page in this mode.

In edit mode a finger holds a block a moment before it lifts (a quick swipe
still scrolls the page), a mouse picks it up at once, and the up and down
arrows move the focused block. The held block follows the pointer, lifted
(the pop shadow); the others slide aside as soon as it passes the middle of
one of them (`pickSlot`, held by `src/__tests__/homeLayout.test.ts`), and
the page scrolls on its own near the top or bottom edge. Released, it slides
into place (`useHomeArrange`). It is a device setting (`useHomeLayout`), and
outside edit mode a block with nothing to say disappears on its own.

One block holds the **pinned books** (« Livres épinglés », `useHomePinned`):
up to three volumes on one shelf, drawn like the library's (`LibraryShelf`),
each a whole section (the Sidour, the Tehilim, the Talmud...) or one text of
the catalog (Chaharit, Min'ha, Berakhot, a psalm), and each opening its page.
A long title goes over two or three lines on the cover, smaller when a word
alone is too long. In edit mode the block carries, under it
(`HomePinnedEditor`, still while one types and never picked up): the pinned
books as chips with their cross, « Les trois offices » ("The three
services", the book drawn and its name), which puts Chaharit, Min'ha and
Arvit in place of the others, and a search field over the whole catalog,
the Sidour's texts included, whose answers carry « Épingler » ("Pin"); with
three books on the shelf, a line says to remove one first. Pinning a book
shows the block if it was hidden. The block is hidden by default, the
Sidour and the Tehilim ready on its shelf; it is a device setting too
(`pj_home_pinned`), and a book this version does not know stays off the
shelf (held by `src/__tests__/homePinned.test.ts`). A pinned Sidour text
takes the Sidour's binding.

Another block, hidden by default, is **« Reprendre l'écoute »** ("Resume
listening", `HomeListeningResume`): the audio courses begun and not finished
on this device, in the same row of tiles as at the top of the Chiourim
catalog (`ResumeTile`), a touch resuming the course where it was left. It
spans both columns on a wide screen, and with nothing to resume it
disappears.

### Texts set aside, on the table

On a large screen held in landscape, the bar and the sheet described here
give way to a tab of the volet: see "The study desk", in section 7.

You rarely study a single book: you read a passage, go look at a
commentary, a michna, a psalm, then come back. The study table reproduces
that gesture: several books open on the table, each at its page.

- **Setting aside.** At the top of each library text, to the right of
  « Retour » ("Back"), a « Mettre de côté » ("Set aside") button (the three
  books laid down and its name); the same in the reading menu, under « Haut
  de page » ("Top of page"), because it is in the middle of a chapter that
  you need it. The text joins the table and the head of its page (the book
  in the theme ink, the name in Playfair) shrinks down to its book in the
  bottom bar; you are back in the library. Not in a reading chain: there you
  read your share, you do not take it away. Nor on a Sidour text (a tefila,
  a brakha, a holiday text): people come there to pray from start to finish,
  not to study by moving from one book to another, and the Sidour has its
  own page.
- **The table bar, books standing up.** It sits at the bottom of the screen
  like the audio player, above it and the app bar, and follows from one page
  to another. Each text set down is a small standing book there, drawn like
  the volumes on the library shelf: the cover in its section's binding, the
  page edge at the end, a double cream rule, the title in serif
  (`config/bindings.ts`). Set on the bar
  as on a shelf, a book never sticks out at the bottom, and its head sticks
  out by a quarter at the top; the text being read is pulled out of the
  row, taller than its neighbors. The last one set down goes at the end;
  when they no longer fit, the row scrolls sideways, the book being read
  staying in view. A title is never cut in the middle of a word: it shrinks
  instead, based on its longest word. Nothing in front of the books: a stack
  and its count used to precede them, but you can see them, you can count
  them. Two versions before this one: small
  labels with a colored border, a design found nowhere else on the site,
  then a set of tabs stuck to one another, where nothing separated one text
  from the next. The floating buttons at the bottom (reading menu, back to
  top, toasts) rise by as much, book heads included
  (`TABLE_BAR_REM`, `useBottomChromeHeight`).
- **One book, one gesture.** Touching a book opens that text, at the place
  where you left it: switching from one to another takes only one tap. The
  arrow at the end of the bar, a tap elsewhere on it, an upward swipe, or
  the book being read open the table. The text you were reading, if it was
  not yet on the table, is set down there in passing: going to look at a
  book set aside means leaving the other one open beside it. Only from a
  text being read, not from a book's chapter list
  (`readingTable.test.ts`, « passer d'un texte à l'autre »).
- **The open table shows the pages.** A panel rises from the bottom, at the
  height of what it holds and never more than three quarters of the screen:
  the page stays visible behind a light veil; the table sits on top of it,
  it does not replace it. Each text shows its open page there, in the design
  of the head of a reading page: its section and its book in small type, in
  the theme ink (« Tanakh · Berechit »), its name, then the first line of
  the page where it was left, in its language and its reading font, and the
  location (« 1re montée · verset 22 », "1st aliyah · verse 22", « Daf 2b »
  for a Guemara). One row per text, separated by a rule like the player's
  queue, in the bar's order; « Ouvert » ("Open") marks the one being read, a
  cross puts a text away, « Tout ranger » ("Put everything away") clears the
  table after confirmation, and « Retour à la bibliothèque » ("Back to the
  library") leads there to look for another text (except from the library
  itself). Opened from
  a text that is not on it yet, it offers to set it down too, with a command
  in the theme color carrying its name. Escape, the Android back button, a
  tap around it or the panel pulled down close it.
- **Each text reopens at its page.** The table remembers the verse at the
  top of the screen and its height in the window; reopened, the text comes
  back exactly there, to the pixel, whatever text size was chosen in the
  meantime. A text without identified verses (a Guemara) gets its scroll
  position back, counted from the top of the text. The text you leave, if it
  is on the table, first records its page, and keeps following it during
  reading: a closed app does not lose it. The buttons that bring the page
  back to the top before navigating (« Retour », next chapter, neighboring
  text) make it record before that jump, and the chapter list never erases
  the chapter where you were reading. In the app, the page you leave stays
  above the text for a moment during its transition: the text settles back
  at its starting point. Held by `readingTable.test.ts`.
- **On the device.** The table is that of a study session: it survives a
  reload or a closed app (localStorage), but does not follow the account
  from one device to another. The site open in two tabs shares the same
  table: what is set down in one appears in the other. Twenty-four texts at
  most, the oldest one set down leaving first.

## 2. Theme colors

Two colors, the orange and the blue of the logo's palette. The background
and the wall also come from the logo.

| Color           | Logo      | Solid fill | Ink       | Light     |
| --------------- | --------- | ---------- | --------- | --------- |
| Orange          | `#FEA547` | `#EB9F4F`  | `#D46D01` | `#FFD09E` |
| Blue            | `#539EE2` | `#328CDC`  | `#328CDC` | `#A9CCEB` |
| Page background | `#FFF9F3` |            |           |           |
| Bricks (wall)   | `#D6C4B8` |            |           |           |

The solid orange is a **pastel of the logo's family** (`#EB9F4F`), with
**white on top**. It cannot be written on the background, so orange text
takes **the same family, deepened just enough** to be readable: that is the
ink. The logo's blue, light too, is taken deepened once and for all
(`#328CDC`): it carries white and reads as ink.

White on the pastel orange is a **deliberate exception** to the readability
rule. It reaches 2.2:1 by WCAG 2, below even the 3:1 that WCAG asks of large
text; APCA, which weighs size and weight, gives it Lc 47, enough for large
bold headlines (Lc 45) and not for small labels (Lc 75). We accept it for
the look the owner chose, and the **higher contrast mode** (below) gives
whoever needs it a version at the WCAG AA level everywhere.

Rejected attempts for the orange, in order: the original vermilion
(`#DE4F17`), which leaned red; the logo's orange deepened to carry white
(`#D96507`), yellower than the vermilion but which leaned brown and made the
app dull; brighter oranges between the two (`#E65D00`), which did not
convince either; the logo's orange itself (`#FEA547`) with brown on top,
readable but dull, and white was wanted back. A vivid orange of the same
lightness (`#FB8900`, white at 2.4:1) was close behind the pastel. The
price of a light orange: two oranges on the same screen, the hue in solid
fills and the ink in text (the home page time, the active tab).

Three themes to choose from, in this order. The first is the original.

| Theme            | Ink       | Solid fill | Text on it | Secondary |
| ---------------- | --------- | ---------- | ---------- | --------- |
| sunset (default) | `#D46D01` | `#EB9F4F`  | white      | blue      |
| ocean            | `#328CDC` | `#328CDC`  | white      | orange    |
| emerald          | `#059C66` | `#059C66`  | white      | orange    |

Orange and blue are each other's secondary; green takes orange as
secondary. The readability rule is held by
`src/__tests__/themeColors.test.ts`:

- the ink at 3.1:1 at least on the background, 3.5:1 on a white card, 3.3:1
  on the dark background;
- what is written on the solid fill at 3.5:1 at least, except the
  documented exception of sunset (`ON_BRAND_EXCEPTIONS`), held instead to
  APCA Lc 45, the minimum for large headlines;
- in higher contrast, every theme, light and dark, at the WCAG AA level:
  4.5:1 for the text on the fill and for the inks;
- on hover, the solid button darkens, and its text still reads at this
  threshold (white better than at rest; dark text, in higher contrast,
  slightly less but still at 4.5:1);
- on the solid fill, you write `on-brand`, never `text-white` or the ink:
  the test rereads the classes and CSS rules in `src`.

Solid fills (the card of the moment, buttons, selected pills and segments,
the bar's central button, the profile banner, the next holiday's card, the
circles on the sharing timeline) take `--color-brand`, and what is written on
them `--color-on-brand`. Colored text, links, icons, the active tab, rules,
progress bars, switches and light tints (`bg-primary/10`) take
`--color-primary`, the ink: the pastel orange would show too little there. A
holiday theme provides only its two colors, deep enough to serve both ways
under white, and the rest is derived from them (`resolveThemeColors`).

They live in `src/composables/useTheme.ts`, which rewrites the variables on
the root. The accent of the native widgets and the watch follows the theme:
it is its ink, written as text and as a bar on the widget's background. Its
fallback value (`DEFAULT_ACCENT` in `widgetPayloads.ts`, the
`FALLBACK_ACCENT` constants on the native side) is that of the default
theme, `#D46D01`: all three change together. The background (`#FFF9F3`) is
reused in the browser color (`index.html`), the status bar
(`useNativeStatusBar`, `scripts/setup-android.mjs`) and the widgets'
background. The share thumbnail (`functions/src/ogCard.ts`) takes orange as
the solid fill, with brown on top (6.6:1): it is read small, in other apps,
by people who cannot switch to higher contrast.

### Higher contrast

An accessibility mode, offered in the introduction and in the appearance
settings, as a switch under the themes (`useContrast`). It brings every
theme to the WCAG AA level (4.5:1 for regular text), light and dark
(`strengthenThemeColors` in `useTheme.ts`):

- on the solid fill, the more readable of white and the dark text
  (`#3B2412`); if neither reaches 4.5:1, the fill deepens under white. The
  pastel orange thus keeps its color and takes the dark text (6.6:1); blue
  and green deepen a little under white;
- the inks deepen on the light background and lighten on the dark one until
  they reach 4.5:1 on both the background and a card;
- the neutrals follow (`:root.contrast-more` in `main.css`): darker
  secondary text, more visible rules.

Until someone chooses, it follows the device (`prefers-contrast: more`,
"Increase contrast" on iOS and macOS). A choice made in the switch then
holds, on the device or in the account like the theme. Held by
`src/__tests__/themeColors.test.ts`.

The secondary color holds the elements that are neither the main action nor
text: the Sidour tools, the line under the card of the moment, the library's
« Aujourd'hui » icons, the books' "on the phone" pill, the accent strokes of
illustrations, the bullets of a second category. It is not used to make a
gradient with the primary.

The background stone wall takes the brick tint: it is the light passing
through its joints (`--sw-glow-rgb`, `StoneWallBackground.vue`).

**No gradients.** Anywhere: not on a background, not on text
(`bg-clip-text`), not on a share thumbnail. A solid color stands out better
than a blend, and two blended colors produce a third that exists nowhere
else in the app. When the two colors of a pair must be shown (the theme
preview in settings), they are placed side by side, flat.

Two colors escape the theme, because they express a state and not a taste:
danger (red, `.btn-danger`) and an approaching deadline (amber). They do not
move when the theme changes.

The objects drawn on a highlighted card (the sidour, the moon, the
'hanoukkia, see "A highlighted card can carry its object") also escape the
theme: they have the colors of the real thing, the leather, the silver, the
wax, the flame, the moon. These colors live in their drawings
(`components/art`), and remain flat: no gradient to round out a moon.

### Selection takes the theme color

Selecting text used to put the browser's blue behind it, the only color in
the app that nobody had chosen, and it crossed all three themes unchanged.
`::selection` therefore takes `primary` with transparency (token
`--color-selection`, in `main.css`): the text keeps its ink, only the
background changes. The transparency is stronger in dark mode, where the
same tint, laid on night gray instead of beige, could barely be seen.

This holds everywhere, site and app, and the selected passage in a text
reuses exactly the same tint (`.reading-selected`): both ways of pointing at
text look the same.

### Readability

The ink (`primary`) and the solid fill (`brand`) are two tokens. For blue
and green, it is the same color, taken deep enough to work both ways; for
orange, the pastel stays light as a solid fill and the ink is its deepened
version. The three inks hold at the same level: 3.4:1 on the beige,
3.5:1 on white, 5:1 on the dark background. An ink brighter than these
would no longer work as text: a lighter color goes in a solid fill, with dark
text on it, not as ink.

This is a **deliberate exception** to the AA level: 4.5 is the threshold
for regular-size text, and none of the three inks reaches it on the beige.
We accept it because the ink only carries short labels, in semibold,
titles, and the day's additions in a tefila (see below). White on the
pastel orange is the second exception (see "Theme colors"); the higher
contrast mode lifts both.

### Holiday themes

During a holiday, the app changes its dress, then returns to the chosen
theme. A holiday theme is not chosen: the calendar puts it on and takes it
off (`src/services/holidayThemes.ts`, `useHolidayTheme.ts`), and a single
switch, in the appearance settings under the themes, allows it or not for
all holidays at once. It is on by default: it is a kind touch, not an option
to discover; whoever does not want it turns it off once. The settings do
not list the holidays that have a theme, nor show them in preview: the
theme arrives with the holiday; it is a surprise, not a catalog.

| Holiday     | Period                                                    | `primary`                | `secondary`          | Times button           | Ornaments                    |
| ----------- | --------------------------------------------------------- | ------------------------ | -------------------- | ---------------------- | ---------------------------- |
| Tichri      | from 16 Eloul (two weeks before Roch Hachana) to Kippour  | `#D8322F` apple red      | `#D9A21B` honey      | an apple               | a chofar, a honey pot        |
| Souccot     | from the day after Kippour to the day after Sim'hat Torah | `#4E8A2E` loulav green   | `#D9B324` etrog      | a soucca               | a loulav, an etrog           |
| 'Hanouka    | the eight days                                            | `#9F7A00` mustard yellow | `#FFD23F` flame      | a dreidel              | a doughnut, a 'hanoukkia     |
| Tou Bichvat | the day itself                                            | `#9A4FC0` fig purple     | `#79B043` leaf       | a fig                  | a bunch of grapes, a fig     |
| Pourim      | from the day before to the day after                      | `#CC2E70` raspberry      | `#F2B705` gold       | a meguila              | a gragger, a mask            |
| Pessah      | from a week before to the day after the holiday           | `#2A86A3` sea blue       | `#D8B570` matsa      | a matsa                | a glass of wine, a matsa     |
| Chavouot    | from a week before to the day after the holiday           | `#3F72B8` cornflower     | `#D4A017` wheat gold | the tablets of the law | an ear of wheat, the tablets |

Three things change, not one more:

- **the colors**: the holiday's pair takes the place of `primary` and
  `secondary`, wherever they are used, widgets and watch included. The same
  readability limits as the chosen themes apply (see "Readability"); the
  Souccot green is taken bolder and yellower than the emerald, so they are
  not confused;
- **the ornaments**: two drawings per holiday, in the style of the doors'
  illustrations (`src/components/holiday`). At the top of the home page, on
  either side of a greeting; next to the site name in the banner and at the
  top of the footer; in white on the profile banner; and, on all other
  pages, as a watermark in the top corners (`HolidayBackdrop`), where the
  stone wall shows, never on a reading page. Always directly on the
  background, never in a card: it is an adornment, not an answer. An
  ornament that settles on arrival is written in `OrnamentPose`, which
  carries the stroke, the second color (`.accent`) and the animation: it
  only puts its drawing there;
- **the round times button** of the native app, whose circle takes the
  shape of a holiday object (an apple, a soucca, `HolidayFabShape`), the
  clock staying in the middle: it is still the times button; it has only
  changed its dress. It is the button everyone touches every day, and that
  is where the holiday shows first.

What takes precedence over what: hovering a theme in settings, then the
current holiday, then the chosen theme. The choice remains the choice
during the holiday; you find it again afterward. A window is counted in
civil days, not at chkia: a theme that changes during the night fools
nobody; a theme that changed at 7:42 p.m. would do so before your eyes. The
day after Kippour belongs to Souccot, the day you start building the soucca.

At 'Hanouka, the home page 'hanoukkia is live (`HanoukkiaLive`): it carries
as many lights as the evening counts, chkia being authoritative as for the
counting of the 'Omer, and touching it opens the lighting text. The
'Hanouka yellow is taken as mustard: a bright yellow does not hold as ink on
white, so the flame, bright, is in the second color, where yellow shows.

Holidays are counted as in the diaspora when the theme must choose (the end
of Souccot, of Pessah, of Chavouot): the theme does not know where you are,
and one more day bothers nobody. Pourim is that of Adar II in leap years.

### What the day adds in a tefila

In the liturgy reader (`LiturgyText.vue`), `primary` serves as the ink for
what the day adds or changes within the flow of the text, like the red of a
printed siddour: Hamélekh hakadoch during the ten days of techouva,
Zokhrénou in the middle of Avot, Ya'alé véyavo on Roch Hodech, 'Al hanissim
at 'Hanouka, tonight's counting of the 'Omer. The passage reads in its
place, in the paragraph it completes, and it is only there on the day it is
said: the rest of the year, the ordinary text holds the place, in the text
color.

What is not colored: an entire conditional passage (the Hallel, Avinou
Malkénou, the psalm of the day, tahanoun), whose title is enough to state
the occasion and which a whole column of `primary` would make unreadable;
and the seasonal text (morid hatal, Barekh 'alénou), which is the ordinary
text for six months, except during the first three weeks after a switch,
which is when people make mistakes (`recentSeasonalChanges`). What the
application cannot decide (in the Land of Israel, with ten diners) stays in
gray: a possibility pointed out, not a reading imposed.

The background layer says something other than the color of the day. A
passage that is not said everywhere (the supplication « Chema' koli » before
Min'ha on a fast day, the léchem yihoud of Arvit, the second list of the
vidouy on the eve of Kippour, which Tunis did not say) reads in
`text-secondary`, under the note that explains it: the gray shows how far
the passage the note refers to extends, where the note alone would leave
you searching. The flow you read from start to finish keeps its full ink.
No rule therefore sets a color on `.reading-he`: it comes from the block or
the paragraph, and a color set there would override both.

This is the exception to "`primary` never carries reading text": a short
fragment, in a paragraph read in one go. The halakha for omission ("if one
concluded haEl hakadoch, one starts over") accompanies the passage, as a
stage direction, on the days it applies.

The day follows the location of the times. In Jerusalem, a city surrounded
by a wall since Joshua, Pourim is celebrated on 15 Adar (Chouchan Pourim):
'Al hanissim, the reading of Vayavo Amalek, Migdol and the Pourim psalm come
on the 15th there, and not the 14th. Jerusalem means the catalog city, or a
position less than 7 km from its center (its neighborhoods, not Maalé
Adoumim or Mevasseret; `isWalledCityPlace`). Held by
`src/__tests__/purimJerusalem.test.ts`.

### Birkat Hamazon asks when the meal began

What the day adds to Birkat Hamazon (Retsé, Ya'alé véyavo, 'Al hanissim)
follows the **start of the meal** (Choul'han 'Aroukh, Ora'h 'Haïm 188, 10),
while the reader turns to the next day at sunset. Opened after sunset at the
end of Chabbat, Roch 'Hodech, a festival, 'Hanouka or Pourim, the page showed
an ordinary text to someone who had eaten by day.

- **The app asks, with the hour.** « Avez-vous commencé à manger avant
  17:02 ? » ("Did you start eating before 17:02?"), in the app's
  confirmation window (`useConfirm`), with « Oui, avant » and « Non, après »
  ("Yes, before", "No, after"). The hour is the sunset of the place of the
  times: the one at which the text turns. "Before" gives the text of the day
  that has just ended; "after", or closing the window, leaves the evening's.
- **It asks only where the answer changes the text**, from sunset to dawn,
  when the day that ends carried an addition the evening no longer has. Not at
  the entry of Chabbat or of a festival: the Kiddouch interrupts the meal,
  which then mentions the new day (271, 4 and 6). Not at the entry of a
  Roch 'Hodech, 'Hanouka or Pourim that follows an ordinary day: whoever also
  ate bread at night mentions the new day (Michna Beroura 188, 33), and the
  evening's text stays. Not at the end of Kippour.
- **The page says which meal it follows.** Under the commands, « Repas
  commencé avant 17:02 » and « Modifier » ("Change"), which asks again: a
  wrong touch must not leave the wrong text without a word. Closed without an
  answer that time, the window leaves the one already given.
- **The answer is worth one opening.** Another meal may follow in the same
  evening; nothing is stored. Whoever is reading while the sun sets is not
  interrupted: they began before, and the text stays the one they are reading.

Held by `src/__tests__/mealStart.test.ts` (the evenings, the passages) and
`src/__tests__/mealStartReader.test.ts` (the question in the reader).

### The parchment opens from the text

Two passages of the sidour have their own form on a parchment: the pitoum
haketoret, which many read from a klaf written by a sofer, and psalm 67
(Lamnatséa'h binguinot), which it is good to say while looking at the
menora in which it is written. The app does not redraw them in the flow: it
places, at the paragraph where they are said, a small round command
(`.reading-klaf`, in `LiturgyText.vue`), a pill in the theme color, at the
size of the stage directions, which opens a window (`KlafViewer.vue`). It is
the only door: unlike the compass and the mirror, the reading menu does not
offer the parchments; they are opened where they are read.

The window is the photo, and nothing else (`public/klaf/`, as the sofer
wrote it): no title, no tabs, no caption, no white around it. It takes the
photo's shape, as large as the screen allows, on a darker veil than the
other windows. Nothing sits on the image, which would hide the writing:
the round cross is above it, at its end corner, on the veil, and the rest
of that row closes like the veil. The transcription that used to come in a second tab is gone:
the vocalized text is already in the flow of the service, and two ways of
seeing one parchment asked for a choice before showing anything.

It reads up close the way a photo does, with a real zoom
(`usePinchZoom.ts`): two fingers pinch it open around the spot they hold,
one finger then moves through it, a double tap enlarges where it lands or
brings it back, and on a computer the wheel zooms under the cursor. The
photo never leaves its frame: zoomed out it fills it exactly, zoomed in its
edges stop at the frame's. The old "a tap doubles the width, then scroll"
is gone. The pitoum haketoret has two pages: a swipe turns them, or the
arrows of the small pill under the photo, which says « 1 / 2 ». The
sizes of the photos are written next to them (`content/klaf.ts`), so the
window has its shape before the photo arrives. Held by
`src/__tests__/klafViewer.test.ts` (the photo alone, the pages, the sizes
matching the files) and `src/__tests__/pinchZoom.test.ts` (the pinched
spot stays under the fingers, the edges hold).

While the window is open, the gestures of the reader behind it are silent:
the pinch that sets the size of the text (`useReadingPinch`) and the double
tap that starts the auto-scroll (`useAutoScroll`) do nothing as long as a
window is open over the text (`hasOpenOverlay`). Pinching the photo used to
enlarge the text behind it. Held by `src/__tests__/readingPinch.test.ts`
and `src/__tests__/autoScroll.test.ts`.

### A prayer that goes through another book leads there with one gesture

The Hochanot are said in the middle of Cha'harit, after the Hallel, but
their text lives in the Moadim book: it weighs too much for the everyday
service. Where the prayer changes books, the block carries a cross-reference,
a pill in the theme color carrying its drawing and its name (« Lire les
Hochanot du jour », "Read today's Hochanot"), placed under the text it
continues (`.reading-link`, in `LiturgyText.vue`). It is an interface
command: its size is that of title commands; it does not follow that of the
text being read. The end of the Hochanot carries the reverse
cross-reference, which leads back to Cha'harit at the following passage (the
Kaddich Titkabal) and not to the top of the service. When you come from
Cha'harit, the cross-reference goes back there instead of stacking it a
second time: the "previous" button does not shuttle between the two texts.

### The 'hazara starts again from the beginning of the 'Amida

The passages the 'hazan says during the repetition (Kedoucha, Modim
dérabanan, Birkat kohanim, 'Anénou) stay collapsed in the 'Amida: it is first
prayed silently, and they would break the flow. When the 'hazan resumes, the
reader is at the bottom of the 'Amida and has to scroll back up to expand
them one by one. The end of each repeated 'Amida (Cha'harit, Min'ha,
Moussaf; not Arvit) therefore carries a « 'Hazara » pill, the same as a
cross-reference's (`.reading-link`, in `LiturgyText.vue`), placed under
« 'Ossé chalom »: it goes back up to the title of the 'Amida and expands
along the way the 'hazan's passages, and only those (the Kaddich that
follows stays collapsed). The marker comes from the recipe (`hazara`, in
`scripts/build-sidour.mjs`); one test holds its place
(`sidourContent.test.ts`), another what the button does
(`liturgyHazara.test.ts`).

### A text that changes with the day opens on the day

A book that carries one sequence per day (the Hochanot: six days, Hochana
Rabba, Chabbat) shows only one, that of the calendar day. Above the text, a
row of pills names the days (`TefilaDays.vue`): the one for the day being
read is solid, in the theme color; the one for the calendar day carries a
dot, so you can find it again after reading another day. Outside the
holiday, the book opens on the first. The choice is not remembered:
reopening the book means finding the day it is. An address can name the day
(`?jour=hoshana-rabba`): the link on the Hochaana Rabba page, the old
per-day pages, a shared passage.

### The library shelf: bound volumes, outside the theme

The library's home page sets out its large study sections like books on a
shelf (`LibraryShelf.vue`): Tehilim, Michna, Talmud, Tanakh, Moussar,
Halakha: two shelves of three. The liturgy is not there: it has its own
page, the Sidour.

Three volumes per shelf, then a new shelf: five side by side made each
cover too small on a phone. All volumes are the same size, a third of the
shelf, even alone or two on the last one, which centers them; from a
medium screen up they cap at 8 rem.

The bindings do not follow the chosen theme: they are objects, in warm,
matte tints of the same family (terracotta, bronze, brown), identical in
dark mode. A new volume takes a tint from this family that does not blend
with its neighbors:

| Section | Binding   |
| ------- | --------- |
| Tehilim | `#96604a` |
| Michna  | `#7d6a4c` |
| Talmud  | `#6d5743` |
| Tanakh  | `#84483f` |
| Moussar | `#86622f` |
| Halakha | `#5e4535` |
| Sidour  | `#a06a3c` |

Moussar ('Hovot Halévavot, Pélé Yoets) is a study section: it has its list
page and its volume on the shelf, its bookmarks and its reading resume. It
is not offered for reading sharing, like the liturgy (`isShareable` in
`content/etudeTexts.ts`). Its section numbers are those a class cites, and
therefore those of its addresses: a gate of 'Hovot Halévavot opens on its
introduction, section 0, and its chapters keep their number; a topic of the
Pélé Yoets keeps its number throughout the book (the letter Beth runs from
22 to 41). Held by `moussar.test.ts`.

Halakha (Choulhan Aroukh, Kitsour Choulhan Aroukh) follows Moussar: a study
section, without reading sharing. One entry per group of laws, the
"hilkhot" of the Choulhan Aroukh as Sefaria divides them (Hilkhot Tsitsit:
simanim 8 to 24), and groups of the same nature for the Kitsour (Chabbat:
simanim 72 to 96), whose addresses take the prefix `kitsour-` so as not to
compete with those of the hilkhot. Each section carries the number of its
siman in the book, the one a class cites
(`/bibliotheque/halakha/hilkhot-chabbat/242`), and each line is a séif. The
commentaries of the Choulhan Aroukh open séif by séif, in the commentary
pane: the Michna Broura, the Magen Avraham, the Taz, the Chaarei Techouva and
the Ba'er Hétev on Ora'h Hayim; the Chakh, the Taz, the Pit'hei Techouva and
the Ba'er Hétev on Yoré Déa; the Helkat Mehokek, the Beit Chmouel, the Taz,
the Pit'hei Techouva and the Ba'er Hétev on Even Haezer; the Sma, the Chakh,
the Ketsot Hahochen, the Pit'hei Techouva and the Ba'er Hétev on Hochen
Michpat. The Kitsour has none. Held by `halakha.test.ts`.

Its entries are too numerous for a single list (more than a hundred and
fifty laws): the section page first shows its books, in the same small
cards as a section's list of texts (the Hebrew and Latin name, the number of
simanim), and a book's list opens separately,
`/bibliotheque/halakha?livre=kitsour`, organized by parts like the others
(Ora'h Hayim, Yoré Déa...). A search covers the whole section, or the open
book. One more book gets its card (`HALAKHA_WORKS` in
`content/etudeTexts.ts`).

### Your bookmarks, a wheel of books

A bookmark showed only on the page of the text that held it: one had to
remember where it was to find it again. The library leads to all of them: a
small soft button, « Voir mes marque-pages », right under the reading resume.
Without a bookmark there is no button: it would open on nothing.

The page (`BookmarksPage.vue`, `/bibliotheque/marque-pages`) takes the whole
screen, over the site's header and the app's bar (`meta.fullPage`), on a warm
near-black (`#16120e`), in both modes: the books are what is lit. They are seen
by the spine, set like the spokes of a wheel whose circle is guessed and never
drawn. One is in front, level and large; turning the wheel brings another.
Under it, the place of its bookmark, and the day it was placed. The latest
bookmark is in front on arrival.

- **All the books are the same size**; only the one in front is larger. Each
  has the binding of its section on the shelf, outside the theme like the
  volumes, in solid tints, and lets its red ribbon hang.
- **The wheel has no end**: from three books on, the last one comes right above
  the first, so that there are books on both sides wherever it stops.
- **No book covers another, and none is cut**: the angle between two spokes is
  the one their sizes ask for, and a book goes out before it reaches the title
  or the foot of the page (`services/bookWheel.ts`, held by
  `bookWheel.test.ts`).
- **The scrolling is the browser's**, with its inertia and its snapping; the
  books only follow it. No animation library, and no transition on a spine: it
  would trail behind the finger.
- **Touching a book opens it at its verse**, from its spine (see « A book
  opens from its cover »), the ones on the sides too; coming back finds the
  same book in front. In the form of the Vilna page, whose lines are not
  marked, it opens on the page of the daf that holds the passage.
- **Only the library's bookmarks are there.** Those of the daily reading
  stay on the daily page: shown here, they opened in the library reader,
  which neither shows nor removes them, and the daily page had often moved
  on to other texts, so no one could take them away any more. Held by
  `bookmarkShelf.test.ts`.
- **The book in front is taken away by pulling it out of the wheel**, to one
  side or the other, as a row of a list is swiped (`useSwipe`, the same
  threshold): it follows the finger and fades, « Retirer » appears in the
  place it leaves and turns red once letting go will act, with a tick. Let
  go, it slides out and the next book takes its place. No question asked:
  the message that says so carries « Annuler », which puts it back in
  front. The books on the sides lean: touched, they only open. On a
  keyboard, Delete takes the focused book away.
- **Held, the book opens a little on its verse** (`BookmarkPreview.vue`): a
  page of paper with the binding of the book along its edge, in both themes,
  which unfolds from its spine like a cover lifted. It gives the shelf, the
  title, the place, the verse in Hebrew and in the reader's language when the
  text is translated, the day it was placed, then « Ouvrir ici » and
  « Retirer ». The right button of a mouse and the context menu key open it
  too.
- **Each book that comes to the front ticks** under the finger (`tick`, see
  « Touch answers »), as a notch would; not the first one, placed by the page.
- In Hebrew, the hub is on the right. With reduced motion, the wheel does not
  roll: it goes from one book to the next.

### The Tehilim by book, by day of the month or by day of the week

The Tehilim page of the library lists the psalms under their five books, or
by the days that read them: a segmented control above the list (« Classer
les psaumes par » : « Livre », « Jour du mois », « Jour de la semaine »;
the reading menu's segments, a tinted track and the chosen one on a surface
pill in the theme color) cuts it into the thirty days of the Hebrew month
(« Jour 12 », « Tehilim 66 à 68 »; in Hebrew « י״ב בחודש », never « יום
י״ב », which reads as a day of the week) or the seven days of the week
(« Jeudi », « Tehilim 90 à 106 »). Readers asked for it: the app knew what
each day reads, the library only showed the books. The day it is (the
Hebrew day, turning at the chkia like the Tehilim of the day) carries an
« Aujourd'hui » chip beside its title. Psalm 119 is under the 25th and the
26th, each with its verses (1 to 96, 97 to 176), and the 30th says it is
read on the 29th in a month of 29 days. Each day's title folds its list,
like a book's, and everything starts unfolded. The choice stays on the
device (`pj_tehilim_division`); a search lists what it finds by book.
Written in `TehilimDivisionList.vue`, loaded on demand (it pulls hebcal).

### No icon label above a card title

A card opens on its title. The small line of icon and colored word placed
above it (« Toujours ouverte » on the perpetual chain) said what the card
already says: the description and the round counter are enough. It goes.
What remains are the lines of text carrying information of their own (the
moment of a parcours card, the kind of an information notice), and a card
announcing a book carries the object in its corner rather than an icon (see
"A highlighted card can carry its object").

### The chapter list is a list

A text's chapters (the chapters of a tractate, the simanim of a law, the
topics of the Pélé Yoets) are presented as a bare list, laid on the page
background, without a card around it: one row each, a rule between them, a
chevron at the end; on hover, the name takes the theme color. It is no
longer a stack of cards, each with its number in a pill: the section's name
already states its number (« Chapitre 3 (ג) », « Siman 8 : ... »), and the
pill repeated it. Cards are avoided as much as possible; a section's books
keep theirs, small.

## 3. Radii

Two families, and they go in opposite directions. **Surfaces** are cut
sharp, like stone, barely softened at the corners; **controls** are clearly
round, to invite touch. It is the contrast between the two that makes a
button read as a button.

| Token                                  | Value                    | For                                                          |
| -------------------------------------- | ------------------------ | ------------------------------------------------------------ |
| `--radius-card` (`rounded-card`)       | 6 px                     | cards, panels, lists, tiles, skeletons                       |
| `--radius-control` (`rounded-control`) | 10 px                    | small controls: icon button, field; a button in a 4 px shell |
| `--radius-btn` (`rounded-btn`)         | 14 px                    | buttons, segmented group shells, menu rows                   |
| `--radius-segment` (`rounded-segment`) | 12 px                    | a segment: the button or pill hugging a shell padded by 2 px |
| `--radius-pill` (`rounded-pill`)       | 999 px                   | chips, pills, sliders                                        |
| `--radius-xs` … `--radius-3xl`         | 2, 3, 4, 6, 8, 10, 14 px | the Tailwind scale, tuned to the surface family              |

The numeric scale is only for surfaces: `rounded-lg` is 6 px, like `.card`
(it is a surface's default value), `rounded-xl` 8 px for windows and
floating panels, `rounded-xs` 2 px for a preview placed a few pixels from a
card's edge. Controls do not follow this scale: they take their aliases.

### Two nested roundings are never equal

An element placed inside another takes the parent's radius minus its
padding, exactly, not rounded to the nearest token: a 14 px shell with 2 px
of inner padding holds 12 px buttons (`rounded-segment`, written
`calc(var(--radius-btn) - 2px)` so it follows the shell), one with 4 px of
padding holds 10 px buttons (`rounded-control`), one with 3 px holds
`calc(var(--radius-btn) - 3px)`; a 6 px card with 4 px of padding holds a
2 px preview. Two concentric curves of the same radius are not parallel:
the inner one looks rounder, and the eye sees it without knowing why; a
rounding off by 2 px is already enough to see the gap widen at the
corners. The
rule applies to what **hugs** the parent's corners: the shell of a
segmented group and its buttons, a card's header and its hover background,
the rows of a list placed in a card, a preview in a card.

It does not apply to what does not share the corners: a button (14 px)
placed in the middle of a card (6 px) keeps its control radius; it is the
contrast of the two families that makes it read as a button; a pill or a
circle (999 px) is round everywhere, and two nested circles are always
concentric.

`src/__tests__/nestedRadius.test.ts` holds the rule for the thin shells
(`p-0.5`, `p-1` and a radius token): every rounded child it lays out must
carry the shell's radius minus the padding, pills aside.

## 4. Fonts

Two families carry the whole interface, and they are not adjustable: they
are the site's identity.

| Token                             | Family                 | For                                                                     |
| --------------------------------- | ---------------------- | ----------------------------------------------------------------------- |
| `--font-display` (`font-display`) | Playfair Display       | the page title (`h1`, by default) and the little that is truly featured |
| `--font-sans` (`font-sans`)       | Manrope                | everything else: text, buttons, labels, numbers                         |
| `--font-hebrew`                   | user's choice          | the Hebrew text of a reading                                            |
| `--font-reading`                  | user's choice          | the Latin text of a reading (translation, phonetics, stage directions)  |
| `--font-serif`                    | Lora, Georgia fallback | the spines of the library books and the dedication                      |

Two other families are allowed, each where the script is what you come
looking for, and nowhere else (no title, no label):

- **Stam Sefarad CLM** (Culmus project, GPL with embedding exception,
  `public/fonts/stam-sefarad-clm.LICENSE.txt`), the sofer's script, ktav
  Sefaradi with taguim. It writes the paracha in the form of the Sefer
  Torah (`TorahScroll.vue`, see "A text also reads in the form of its
  page"). The parchments of the sidour no longer have a transcription: their
  photo is enough (see "The parchment opens from the text").
- **Noto Rashi Hebrew** (OFL, `public/fonts/noto-rashi-hebrew.LICENSE.txt`),
  the Rachi script. It writes only Rachi and Tossafot on the daf page
  (`TalmudPage.vue`), where they are printed in this script; the dibbour
  hamat'hil stays in bold square letters, in `--font-hebrew`.
  The study panel, for its part, keeps `--font-hebrew`: a commentary is read
  there in large type, not a page.

Playfair is a ceremonial font: placed everywhere, it no longer highlights
anything. It is automatic on `h1` and is applied by hand (class
`font-display`) elsewhere: the site name, the title of a page that is not an
`h1`, a hook, a large number. At large sizes, it is paired with
`tracking-tight`.

### Served by the site

No font comes from a third party. Until December 2026 the Latin letters came
from Google Fonts: a style sheet on another origin held back the first render
of every page (in the app too, where a phone without a network waited for
it), and sent the visitor's address to Google before any consent.

`scripts/latin-fonts.py` fetches the Latin and Latin Extended files of the
seven families, checks them and writes them unmodified in `public/fonts`
(about 460 kB in all, licenses in `latin-fonts.LICENSE.txt`), with their
style sheet, `src/assets/latin-fonts.css`. A browser downloads only the ones
a page uses: Manrope, Playfair Display and the Hebrew of Frank Ruhl Libre are
preloaded in `index.html`, the fonts one can choose come when they are
chosen, or shown in the settings.

Manrope and Playfair Display each have a **fallback of the same size**: a
font of the system (Arial and Georgia, Roboto and Noto Serif on Android)
brought to their widths and line heights with `size-adjust` and the
overrides. On a slow network the text is read at once in the fallback, and
does not move when the real font takes its place. They come right after the
font in `--font-sans` and `--font-display`: a stack written elsewhere uses
these variables, not the names of the fonts. They are declared for the Latin
letters only: Arial and Georgia have Hebrew letters too, smaller than those of
the system font that draws the Hebrew of the interface.

### Hebrew reading fonts

The Hebrew of the three reading fonts (Frank Ruhl Libre, David Libre,
Heebo) is served from `public/fonts`, in versions of our own; their Latin
letters are the published ones (see "Served by the site"). The files are
built by `scripts/hebrew-fonts.py`, and
the license is `public/fonts/hebrew-reading-fonts.LICENSE.txt`. Two
reasons:

- **The vowels read "o" show.** The qamats read "o" (U+05C7, כׇּל, חׇכְמָה) is
  drawn by every published font within a few hundredths of an em of the
  qamats: on a phone, nothing tells them apart. Its stem is made 0.1 em
  longer, the way printed siddurim mark it, and it is drawn in the theme
  ink (`--color-primary`). The hataf qamats (U+05B3, קֳדָם, צָהֳרַיִם) is
  always read "o", so it is drawn in the same ink: once readers learn that
  the color means "o", every "o" carries it. No other glyph changes. Wrapping the sign in an
  element to color it is not an option: Safari, hence the iOS app, then
  detaches it from its letter. Both glyphs are therefore color glyphs of the
  font itself (COLR), painted with the first entry of its palette;
  `useTheme.ts` sets that entry to the theme ink with
  `@font-palette-values --pj-qatan`, written with the color itself since a
  descriptor cannot read a CSS variable, and `main.css` puts the palette
  on the root. Before that rule exists (prerendered page) or where palettes
  are not supported, the font paints it in the ink of the default theme.
  The list of families in the palette is held by `qatanColor.test.ts`, and
  `oVowelColor.test.ts` checks that each built font paints both vowels.
- **A te'am does not run into the vowel.** None of the three fonts draws
  the teamim, so a cantillated word falls back to another font. Noto Serif
  Hebrew, the fallback until now, set a vowel and a te'am under the same
  letter against each other (רַ֣, מָֽ). The fallback is now Taamey Frank (Culmus
  project, the Biblical Hebrew layout of SBL Hebrew), which leaves room
  between them; it is renamed "Taamey Frank PJ", since it is modified too
  and its name is reserved. Only its Medium is used: its Bold has empty
  teamim, and the browser thickens the Medium for bold text. One family per
  main font ("Teamim Frank", "Teamim David", "Teamim Heebo") brings it to the
  letter height of that font by `size-adjust`.

The texts that write a plain qamats where the qatan is read (the Mishna,
the Halakha, the Moussar, part of the sidour) get it for the one case that
has no exception: the word כל, whatever its prefixes (וְכׇל, בְּכׇל, מִכׇּל),
is written כׇּל on loading (`services/qamatsQatan.ts`, held by
`qamatsQatan.test.ts`), which also makes the phonetics say "kol". The other
cases depend on grammar, and are left as the source writes them, with one
exception the other way: the texts that do mark the qatan (Sefaria) also mark
the qamats of a letter followed by a hataf qamats (בְּאׇהֳלֶךָ, צׇהֳרַיִם,
נׇעֳמִי). The reading the app follows says "a" there and "o" on the hataf
qamats only (בְּאָהֳלֶךָ, "be-a-o-le-kha"), so that qatan is written back as a
plain qamats on loading, by the same file, and the color falls on the hataf
qamats. Left in the qatan color, the "o" showed on the wrong letter.

### Selectable fonts apply only to reading

Changing the font in settings means adjusting your reading comfort, just as
you adjust the text size. It no longer repaints the application: the Latin
choice applies to `--font-reading`, used by the classes of a reading's text
(`.reading-tl`, `.daily-tl`, `.daf-tl`, the stage directions, the `.tl` of
prerendered pages), and the Hebrew choice to `--font-hebrew`. Neither one
touches `--font-sans` or `--font-display`.

The Latin options are Manrope (the house font, the default), Lora and
Nunito. Only the identity fonts are preloaded (`index.html`); the browser
fetches the others, from the site too, once a text is set in them.

## 5. Text sizes

A page is first read from a distance: what matters must jump out before
anything has been read. The rule is therefore one of hierarchy, not
comfort: the size of a text states its rank, and two neighboring ranks can
be told apart at a glance.

| Rank            | Classes                  | Size       | For                                                                                     |
| --------------- | ------------------------ | ---------- | --------------------------------------------------------------------------------------- |
| Hook            | `text-4xl md:text-6xl`   | 36 / 60 px | the title of an entry page (home), Playfair                                             |
| Page title      | `text-3xl md:text-4xl`   | 30 / 36 px | the `h1` of an ordinary page, Playfair                                                  |
| Door            | `text-2xl md:text-3xl`   | 24 / 30 px | the home page's three destinations, Playfair, centered as soon as they are side by side |
| Number up front | `text-4xl md:text-5xl`   | 36 / 48 px | a time, a percentage, a counter; `tabular-nums`                                         |
| Section title   | `text-xl md:text-2xl`    | 20 / 24 px | an `h2` that divides a page                                                             |
| Card title      | `text-base` to `text-lg` | 16 / 18 px | the label of a dashboard card                                                           |
| Body            | `text-base`              | 16 px      | running text                                                                            |
| Secondary body  | `text-sm`                | 14 px      | an explanation, a line of context                                                       |
| Meta            | `text-xs`                | 12 px      | a date, a unit, a mention                                                               |

Three rules go with it:

- **A card carries only one thing in large type**: the one you come there
  for. The time on the times card, the percentage on the daily reading
  card. Everything else on the card serves it and therefore goes below.
- **The number up front always lands in the same place** (at the end of
  the line) from one card to another: the eye finds it without looking for
  it. It is centered on the text block that accompanies it, and that text is
  tight on the left, line under line: a large gap between the two would make
  them read as two cards instead of one.
- **Nothing gets cut off.** Text that carries meaning (the name of a text, a
  time, a section) wraps; it is never clipped with an ellipsis, which makes
  one thing pass for another (« Fin du Chéma… ») or hides precisely the
  number you were looking for. When a line does not fit, you shorten what is
  written or remove an icon; you do not cut. Truncation remains only where
  the box is physically fixed (the audio player's title in its one-line bar,
  the city name on the times location line).

## 6. System windows

No system window opens on top of the app: not the gray wheel of a
`<select>`, not the blue calendar of an `<input type="date">`, not
`alert()` or `confirm()`. Those windows have neither our colors, nor our
radii, nor our font, and they arrive in the middle of a form that does.

Instead:

| What the system did   | What we use                                                              |
| --------------------- | ------------------------------------------------------------------------ |
| `<select>`            | `AppSelect.vue`: the field, then a `shadow-pop` panel                    |
| `<input type="date">` | `AppDateField.vue`: the field, then the house calendar (`DayPicker.vue`) |
| `confirm()`           | `useConfirm` and `ConfirmDialog.vue`                                     |
| `alert()`             | a toast (`useToast`)                                                     |
| a selection's menu    | `ReadingSelectionMenu.vue` on a text (see below)                         |

They remain real controls: ARIA roles, keyboard (arrows, Enter, Escape),
closing on outside click and Android back (`useOverlayStack`).

`AppSelect`'s panel opens below the field when it fits there (the bars
fixed at the bottom of the screen counted), and above it otherwise, when
there is more room above: the last row of a settings screen, just above the
tab bar, showed its first choice only. Only the list scrolls to the line the
keyboard reaches, never the page. Held by `src/__tests__/appSelect.test.ts`.

The calendar follows the approach of Android's (Material 3), because it is
proven and people already know it: the selected date is written out in full
at the top, the displayed month is a button that opens the list of years
(to go far without wearing out the arrow), and nothing is chosen until
confirmed, so you can browse without breaking anything. The look, however,
is ours.

Two system windows remain, because they are not a matter of look but a
power only the system has: **file selection** (`<input type="file">`) and
the device's **share sheet**.

### On a text, the selection menu is ours

The menu that pops up from a selection (copy, search, translate, share) is a
system window like the others, except that it cannot be styled: on a phone,
it opens on top of anything you would put next to it. And in front of a
text, what it offers is not what we want to offer: machine translation of a
verse and a web search for a Hebrew word.

A text's passages therefore disable system selection (`.reading-pick`) and
are chosen with a tap; on a phone, a sheet rises at the bottom of the
screen (see "On a phone, what accompanies a text rises in a bottom sheet");
on a wide screen, a bubble comes to rest against the passage, as the menu it
replaces would. Both carry the gestures that make sense where you are:
**sharing** this passage (the link leads back to it, and not to the top of
the chapter), reading its **phonetics** without switching the
whole page, **reporting an error** (the support form opens with the
location, the first words and the link already filled in), and the
**bookmark** where the text takes one.

A long press opens the sheet, like a short tap. Disabling system selection
also disables the gesture that opened it: without this, long-pressing a
verse would no longer do anything at all, and the gesture everyone knows for
acting on text would be dead. The bubble sits above the passage, never
under the system area or under the site banner (it then goes below). The
row of commands follows the reading size, at half rate like the reading
menu, capped so that four columns fit across the width of a phone.

The choice is made per passage, never per word: it is the only unit these
commands can name. A link leads to a verse, not to three words, and a report
that says « Tehilim 23 · verset 4 » can be fixed, whereas three copied words
have to be searched for. Everywhere else (the rest of the site, a text
accompanied without having an address of its own), the ordinary selection
remains, in the theme color.

### A passage's commentaries open from its sheet, then follow the reading

A gemara has Rachi and Tossafot; a michna, the Bartenura and the Tossefot
Yom Tov (the two printed in a standard Michna); a verse of the Tanakh,
paracha, Neviim, Ketouvim or a psalm read alone, has Rachi. Each is attached
to a specific passage of the text (the gemara is divided into passages on
the order of a sentence, Sefaria's, invisible while reading: the text still
reads in one piece; only the chosen passage takes a background). The sheet
of a passage that has commentaries carries a **second row**, across its
full width, under the commands: « Commentaires » ("Commentaries"), with what
there is to read (« Rachi 2 · Tossafot 1 »). A fifth column would not fit on
a phone, and it is not a command like the others: it opens a study mode. The
row does not appear on a passage without commentary; it is grayed out, with
"…", while the commentaries arrive (they only load on the first passage
touched).

It opens the **study panel** (`CommentaryPanel.vue`). On a phone, a bottom
sheet at half height (55 %), which you pull by its handle up to 92 % of the
screen for a long Tossafot. As soon as the screen has room for two columns
(640 px wide: tablet, unfolded foldable, phone in landscape, computer, see
`useSideBySide`), a **column on the right**, under the banner and at full
height: the text on the left, the explanations on the right. The column
takes the room the text leaves free (`--study-width`: the screen minus 48
rem of text and 4 rem of margins, between 17 and 32 rem). In the app it stands
against the tabs when they are on a side, on the left with them if need be (see
"The side rail"). The text, for its
part, **moves only if it must**: it keeps its ordinary width (48 rem) as long
as it fits to the left of the panel, and only shrinks below that; it stays
centered on the screen as long as it does not touch the panel there (a large
screen does not move), and otherwise slides to the left just enough to keep
2 rem of space from it. It slides into place, without jumping, on opening as
on closing. Unfolding a foldable moves the sheet to the right without
closing anything. On opening, the passage being studied is brought back into
view if it was going under the sheet or sliding below the bottom of the
screen as it narrowed. At the top, the location (« Chapitre 1 · Daf 2a ·
passage 3 ») and the cross; below, Rachi (the Rachbam in Bava Batra, where
it takes its place) then Tossafot, at reading size: it is a text being
studied. Its Hebrew stands one step below the verse of the reader (1.25 rem
against 1.5, both following the text size), and its translation, when the
setting is on, sits under each comment like the translation under a verse.
**The panel is divided like a page of commentaries**: each commentator
opens with its name at the size of a card title, with a full-width rule
(`--color-line-strong`) above it from the second one on; within a
commentator, a fine rule (`--color-line`) separates one dibbour hamat'hil
from the next, so that a long Rachi no longer reads as a single block. The
dibbour hamat'hil, the words of the text being commented, is in bold and in
the theme color, like the verse numbers: it is what the eye looks for first.
A commentary that numbers its comments (the Mishna Berura, the Magen
Avraham, the Shakh... on the Choulhan Aroukh, by seif katan) opens each one
with its number, in the small figure of a verse number in the reader.

The head of the panel is the place alone, without a « Commentaires » label
above it: the sheet says what it is by what it holds (its accessible name
keeps the word). How many comments a commentator has is said once, in its
tab; its name in the body carries no count, which only repeated the tab.

**Several commentators, one tab each.** When the passage has more than one
commentator (Bartenura and Tossefot Yom Tov, Rashi and Tossafot), a row of
tabs sits at the top of the panel, under the place and above the header's
rule, so that it stays in view while the commentaries scroll: each tab
carries the commentator's name and its count (« Bartenura 10 »), in the
segmented control of the reading menu (a tinted track, the active tab on a
surface pill in the theme color). A tap scrolls the panel to that
commentator, its rule just under the top; scrolling by hand moves the active
tab to the commentator being read (the last one whose name has gone past the
top, the last one at the very bottom). The row scrolls sideways if the names
do not fit, without dragging the sheet. With a single commentator there is
nothing to move between, and no tabs. Before, the second commentator was
only reached by scrolling past all of the first, ten comments of Bartenura
before the first Tossefot Yom Tov. Held by
`src/__tests__/commentaryNav.test.ts`.

**A passage without commentary shows only its commands.** On a service of
the Sidour, the sheet holds Partager, Phonétique, Signaler and nothing
below: the phonetic view, written as the `v-else` of the commentaries row,
showed empty under the commands of a passage without commentary (the text's
name and a cross, which said nothing). Held by
`src/__tests__/readingSelection.test.ts` (« shows only its commands on a
text without commentary »).

The panel **follows the reading**: as long
as it is open, touching another passage shows that passage's commentaries
there, without reopening the commands; you study a daf with one gesture per
passage. In the text, the words quoted by the dibbourim of the studied
passage are underlined in the theme color (`MarkedText.vue`), without a
background, low enough to pass under the vowels. The reading menu button
fades out while the panel is open (it occupies its place); the cross, Escape,
the back button or the sheet pushed down close it, and give the passages
back their commands.

**The column is resized by dragging its edge on the text's side**
(`PanelResizer.vue`, `useStudyWidth`): a
14 px strip straddling the edge, the resize arrow on hover, a vertical
stroke in the middle of its height (a sheet's handle, laid on its side), and
the whole edge in the theme color while dragging. The text follows without
delay: it narrows when the column widens, and takes back its ordinary width,
48 rem at most, when the column tightens (beyond that, the lines would become
too long to read). The column does not go below 17 rem and always leaves 20
rem for the text. With the keyboard, the edge is reached by Tab and adjusted
with the arrows; a double tap restores its original width. The chosen width
is kept on the device, like the text size.

### On a phone, what accompanies a text rises in a bottom sheet

On a phone, in the app as on the site, what accompanies a text without
leaving it rises from the bottom of the screen, in a **bottom sheet**
(`BottomSheet.vue`): a passage's commands (spread across the full width,
with the « Commentaires » row) and the study panel. That is the form a
phone gives to these things: the thumb reaches
them, they never hide the passage you just touched, and they close the way
they close everywhere else, by pushing them down.

The sheet has a handle (a 2.25 rem stroke, in the text color with
transparency); the handle and its header carry the gesture, the body
scrolls. It has detents (the study panel: half height and nearly full
screen) or takes the height of its content (the commands); a decisive
downward gesture closes it at once from its first detent (higher up, it
brings it down one detent: a Tossafot read in full screen can be lowered
without getting lost), a slow drag settles on the nearest detent. The
commands sheet, at the height of its content, can be dragged from anywhere,
buttons included (the gesture only starts beyond a few pixels; a tap stays a
tap); **pulled upward, it opens the passage's commentaries**, like tapping
their row, without having to aim at it. It grows under the finger during the
gesture: you can see it is about to open. It does not
veil the page: you read and touch the text above. In the app, it sits **on
the tab bar**, which stays visible: it is the app's menu, and you do not
lose it while reading a commentary (the sheet goes under the round times
button, which overflows the bar, and keeps 1.25 rem of margin from it). It
goes over the
tab bar and under modal windows (sharing a passage opens on top), top
corners rounded like a surface (`--radius-xl`), with the surface background
and the shadow of surfaces that settle on top (`--shadow-pop`). The reading
menu button fades out while a sheet is open. Beyond 640 px wide, room is no
longer lacking: the commands become a bubble against the passage again, and
the study panel a column on the right (`docked`: no handle, no gesture; in
the app, it stops above the tab bar).

What floats at the bottom of the screen (the auto-scroll pill, toasts, a
selection's bar) goes **above the open sheet**: the sheet announces its
height (`bottomSheetSlot`, `useBottomChrome.ts`) and these elements sit on
it, as they sit on the tab bar. Without this, the pill that stops the
scrolling would be hidden under the commentaries being read while
scrolling. A wide screen's column announces nothing: it does not cover the
bottom of the screen.

The sheet keeps its place until it has left the screen, not until it starts
leaving: Vue tells a component it is going away when its leave transition
begins, and announcing nothing then dropped the pill at once, while the
sheet was still sliding down. A finger that closed the sheet by touching
the pill then landed on the verse under it, which chose it again: the sheet
came back, and the pill went back up. And touching what floats above the
sheet with its own commands (the auto-scroll pill and the veil of its speed
panel, `data-keep-passage`) does not release the passage: it is not a tap
beside it. Held by `src/__tests__/bottomSheet.test.ts` ("la place annoncée
du volet"), `readingSelection.test.ts` and `autoScrollPill.test.ts`.

### A bottom sheet moves like the system's

Both sheets, the reading one (`BottomSheet.vue`) and the modal one of Mon
parcours (`parcours/BottomSheet.vue`, with a veil), are drawn by the web
view, not by iOS or Android: a native sheet can only hold native views, not
the Vue page, and the website needs the same sheet. Flutter does the same:
its sheets are its own drawing, not the platform's. So ours copy the
system's behavior instead:

- **It slides.** It rises from below the screen when it opens and goes back
  down when it closes, whatever closes it (the cross, the veil, Escape,
  Android back, the gesture). The modal sheet's veil darkens and clears with
  it. The reading sheet is wrapped by its caller in
  `<Transition name="bottom-sheet">`; the modal one goes through AppModal's
  `sheet-modal` transition.
- **It follows the finger.** Pulled down, it moves with the finger, with no
  easing; the veil clears as it goes. Released past a third of its height
  (the modal sheet; the reading sheet keeps its own rules, above), or
  flicked down, it closes and keeps going down from where it was let go;
  otherwise it comes back up. The modal sheet can be pulled from anywhere
  on it, unless what is under the finger is scrolled (it scrolls back
  first), is a field or a slider, or is marked `data-sheet-nodrag`; an
  upward or sideways gesture stays the page's.
- **Only what the compositor moves.** The motion is a translation and the
  veil's color, never a height or a margin: below its lowest height, the
  reading sheet slides instead of shrinking.
- **One curve**, the one of the player's full screen
  (`cubic-bezier(0.32, 0.72, 0, 1)`, `SHEET_EASING` in `sheetMotion.ts`):
  a quick start, a soft landing, in 0.36 s (reading) and 0.4 s (modal).
- Opening, the modal sheet gives the keyboard to its content without
  scrolling to it: brought into view, it would scroll the veil instead of
  rising.

Held by `src/__tests__/bottomSheet.test.ts` (« la feuille de Mon parcours »
and "pushed below its height, slides down instead of shrinking").

### A tefila opens on the phone's quiet modes

A phone that rings in the middle of the 'Amida is the first thing to avoid,
and the gesture that prevents it is in the system settings, not in the
Sidour. So in the Android app, when a service opens (Cha'harit, Min'ha,
Arvit), a panel comes down from the top of the screen and pushes the whole
app down, as when the screen is split in two (`PrayerQuietPanel.vue`,
`usePrayerQuiet`).

- **Under a fifth of the screen.** Three tiles side by side, like the
  system's quick settings: « Ne pas déranger » ("Do not disturb"),
  « Silencieux » ("Silent") and « Vibreur » ("Vibrate"), each with its
  drawing, its name and the phone's **current** state (« Activé » /
  « Désactivé », and solid in the theme color when on), read from the
  system and followed while the panel is open. A mode already on shows on,
  and a touch turns it off as well as on. The title is for screen readers
  only: the tiles say what they are.
- **It comes down, then grows.** The panel arrives from above the screen,
  its lower edge glued to the app's upper edge: one offset moves both (the
  panel's translation, the room the app leaves it at its top), in the
  reading sheet's curve and duration (0.36 s). The text shows first,
  then the panel comes (400 ms later): the motion answers the tap that
  opened the tefila. Two seconds later, or at the first touch of a tile, it
  grows by a row of two choices, and the app goes down a little further:
  « À chaque tefila » ("Every tefila") and « Fermer » ("Close"). The modes
  are read before the choices come.
- **« Fermer » says where to find it again.** The whole content gives way,
  in the same room, to one sentence: these settings are found again in
  Profil, Préférences, « Avant une tefila » ("Profile, Preferences, Before a
  tefila"); and two buttons, « Fermer » ("Close", solid, the default) and
  « Ne plus afficher la prochaine fois » ("Don't show it next time"). Each
  retracts the panel at once; « Fermer » keeps it for the next tefila.
  Whoever wants to close it now without giving it up says so in one touch,
  as clearly as whoever gives it up. The way out of the panel is offered
  when it is being closed, not alongside the modes, where it competed with
  them.
- **The app below stays in use, as on a split screen.** The panel is not a
  modal window: the tefila below scrolls, its text and buttons answer, its
  bars stay in their place. The app starts lower by the panel's height (a
  top padding, not a translation, so that the page keeps its own scrolling
  and its fixed bars), and scrolls on under the panel, which stays put and
  draws the app's rounded upper corners at its lower edge, with its shadow
  on the page. Anchors land below it (`scroll-padding-top`). It sits under
  the sheets, the tab bar and the status bar veil.
- **It stays until « Fermer ».** Nothing closes it on its own, nor a touch
  of the app below, nor Escape: a panel that went away at the first touch
  of the page, or after a few seconds, was gone before it was read, and
  did not come back. Android back leaves the tefila, the panel with it. As
  long as « Fermer » has not been touched in this prayer, the panel comes
  back with the tefila: reopened, back from another app (the home screen, a
  call), the app relaunched on it.
- **It retracts upward.** A choice made: the app comes back up into the
  room the panel leaves, and the panel goes up with its edge.
- **What is changed is changed for the prayer.** Once the tefila is left,
  the phone goes back to how it was: Do Not Disturb turned on is turned off,
  the ringer goes back to normal. Only what the app changed is undone: what
  was already on before stays on, and a setting the user changed again from
  the quick settings is theirs. The way back waits three seconds, so that
  Min'ha then Arvit is one prayer (no second panel once « Fermer » was
  touched).
- **Leaving the app is leaving the tefila.** The home screen, another app,
  the recent apps (and the app swiped away from them), a call: the phone
  goes back to how it was at once, without the three seconds, since the
  app may never run again; coming back to the tefila puts the same modes
  on again. Users whose phone stayed in Do Not Disturb for hours after
  leaving the app in the middle of a tefila reported it. The screen turned
  off with the power button is not leaving: the text keeps the screen on,
  so it was turned off on purpose, in the middle of the prayer (the 'amida
  said with the phone in a pocket); but a phone then unlocked onto another
  app is. Neither is the trip to the Do Not Disturb access list. An app
  ended by the system while the screen was off sets the phone back at its
  next launch.
- **The choices.** « Fermer » keeps the modes for this prayer.
  « À chaque tefila » keeps the modes that are on and turns them on by
  themselves at every tefila, and still sets the phone back at the end.
  The panel keeps coming then, as a reminder of what is on for this
  prayer, with the same tiles to change it, and « À chaque tefila » checked
  (a check mark, `aria-pressed`) while what is on is what is kept: a choice
  made once that worked out of sight was forgotten, and nobody knew what
  the phone was doing. With nothing on, it has nothing to keep and is
  grayed out. « Ne plus afficher la prochaine fois » stops the panel: with
  the modes offered, nothing comes any more; with the modes turned on by
  themselves, they still are, announced by a toast only. All of it is
  undone in Preferences, under « Avant une tefila » ("Before a tefila"),
  the reading settings, as two settings independent like the panel's
  choices: which modes (« Les choisir à chaque tefila », "Choose them at
  each tefila", or « Les mêmes à chaque tefila », "The same at every
  tefila", once some were kept), and « Afficher le panneau » ("Show the
  panel"). « À chaque tefila » says which modes, never whether the panel
  comes back: that is said by « Fermer » or « Ne plus afficher la
  prochaine fois ». Modes chosen each time without the panel is nothing at
  all.
- **Silent and vibrate are one ringer**: turning one on replaces the other,
  turning it off goes back to the normal ringer. Do Not Disturb is turned on
  in "priority only", so the user's own exceptions (alarms, favorite
  contacts) still come through.
- **The access is asked for by the tap**: Do Not Disturb, and silent which
  Android counts as one, need the "Do Not Disturb access" granted in the
  settings. The first tap opens that list, a line says what to do there,
  and the change is made on its own on return, once the access is granted.
- **Android only.** iOS gives an app neither the ring/silent switch nor
  Focus, read or written, and the web even less: rather than tiles that
  would not know the phone's state, the panel is not offered there.

Held by `src/__tests__/prayerQuiet.test.ts`.

### A modal window fits within what is visible, keyboard included

The veil of a modal window (`.modal-overlay`) does not cover the page: it
covers what is **visible**. The difference only shows the day a software
keyboard opens, and that day it decides everything. A keyboard does not
shrink the window; it sits on top of it: a frame centered on the whole page
then places its input field under the keyboard, and you type without seeing
what you type. The veil therefore takes the height of the visual viewport
and sits at its top (`useModalKeyboard.ts` measures, the style follows),
the field that takes the keyboard is brought back inside it, and a window
with a list is capped at that height rather than at a fraction of the
screen.

The frame, for its part, is centered by automatic margins and the veil
scrolls. A frame centered by `align-items` that overflows in height gets cut
off **at the top**, out of reach: the « Envoyer » ("Send") button of a
slightly long form became impossible to find on a small phone. With margins,
it is centered as long as it fits and scrolls as soon as it overflows; this
holds for the support form, editing a chain and everything to come.

### A confirmation goes in front of the window that requests it

The `useConfirm` question (« Retirer ce nom de la liste ? », "Remove this
name from the list?") is often asked from a window that is already open. Its
box (`ConfirmDialog`) is mounted once and for all in `App.vue`, therefore
before all the others: at the same level (60), the window opened afterward
covered it, and the question remained invisible under it. It is therefore
placed one step above (65), under the first-launch welcome (90) and the
toasts (100). The end-to-end test of the perpetual chain
(`e2e/firebase/perpetualChain.spec.ts`, removing a name) holds it.

### One lock for the page's scrolling

The page scrolls on `<html>`. What covers it (a window, a bottom sheet that
veils the page, the audio player in full screen, a tip, the first-launch
welcome, the what's new video) keeps it still behind with
`overflow: hidden`, and all of them take the same lock,
`composables/usePageScrollLock.ts`: the page is held while at least one lock
is taken, and free as soon as the last one is released, in whatever order.

Nothing writes that style any more on its own, and nothing saves the value it
found to put it back. That is what froze the app: the tip on the date of the
prayer times opens the calendar through its spotlight; the calendar saved the
tip's `hidden`, the tip ended and freed the page, and closing the calendar
put `hidden` back. No window was open, the taps still worked, and no page
scrolled until the app was killed. `src/__tests__/pageScrollLock.test.ts`
holds the order.

### A phantom finger never holds the page

On a text, in the app, two fingers set the reading size and the page does
not scroll under them (`composables/useReadingPinch.ts`). The webview
sometimes keeps a touch it never saw end (a native screen passing over the
page in the middle of a gesture): it then counts two fingers while one moves.
Taken for a pinch, each stroke of that finger stopped the scrolling and, at
wide strokes, changed the size of the text, until the app was killed.

A pinch is therefore two fingers that both came down on the page, less than
five seconds apart. A touch that began before the page was mounted, or long
before the other, is not a pinch: the page scrolls, the size does not move,
and `reading_pinch_phantom_touch` says it happened (`docs/tracking-plan.md`).

## 7. The navigation banner

On the **web**, the banner is transparent while you are at the top of the
page: it lets the beige show through and weighs nothing. From the first
scroll gesture, it takes a translucent, blurred background; otherwise the
content would show through the links. The blur is for fine pointers (a
mouse) only: on a touch screen, a full-width `backdrop-filter` is redrawn on
every scroll frame over moving text, so the banner takes a nearly opaque
background (95 % instead of 85 %) without blur. On **mobile**, it is compact: the
title goes to body size, the tagline disappears, the vertical margins are
halved. The banner publishes its real height in `--navbar-height`, on which
the pages' sticky bars depend.

The site banner has had seven entries since the Sidour arrived (Accueil,
Sidour, Partage de lectures, Bibliothèque, Chiourim, Horaires, Calendrier):
they only fit on one line, with the site name and sign-in, from 1280 px.
Below that, the menu (the three-line button) takes over; at 1024 px,
« Partage de lectures » ("Reading sharing") already wrapped onto three lines
and the site name got cut off.

The menu is a window like the others: it comes from the side where the line
starts (the right, in Hebrew), has its own cross, keeps the keyboard and
closes on Escape. The three-line button used to turn into the cross, which
stood under the veil, and on the site's name in Hebrew. The sign-in, or the
account, stays at the bottom of the menu while the links scroll: on a small
phone it was below the screen. Held by `src/__tests__/siteMenuAndFooter.test.ts`.

The footer's links stand in rows, on a phone too. The app's two stores are
there, except under the visitor's home page, which ends on them already.

The native app has no banner: navigation goes through the bottom bar
(`BottomTabBar`): Accueil, Sidour, the times circle, Étude, Profil. The
Sidour gathers what is said, Study what is learned (the library, the
chiourim, sharing, linked by their pages' tabs). As on iOS and Android, touching the tab of the page
you are on scrolls it back to the top (smoothly, unless the system asks for
fewer animations); from a sub-page, it returns to the tab's page. Held by
`src/__tests__/bottomTabBar.test.ts`.

### Only the open tab shows its name

The bar shows four icons and one name, that of the page you are on: the icon
rises to make room for it. The owner found four names under four icons
unnecessary; the open one stays, so that a touch tells what it opened. Two
conditions come with it:

- **no two icons look alike.** Sidour and Étude were two open books; Sidour
  is now a book with its ribbon, Étude a scroll;
- **the names stay for screen readers**, and the help center describes the
  icons (« le rouleau à l'Étude »), since a closed tab is not named on screen.

A tab lights as soon as it is touched, before its page has loaded.

### The tab icons are drawn in pieces

An icon of the bar is not a block that tilts or swells: each of its pieces
moves on its own (`icons/tab/TabIcon.vue`).

| Tab                   | Touched                                                                                                                                                    | Open                                 |
| --------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------ |
| Accueil               | the roof lifts, nine stones land one by one, the roof falls back on them, and the wall is a house again                                                    | the house, filled                    |
| Sidour                | the cover turns to the right, two leaves follow it, the ribbon swings, the lines are written from the right                                                | the book, open and bent at the spine |
| Étude                 | nearly rolled up at first, the scroll opens wider than it rests while it rises and bends, then comes down flat; once it is straight, two lines are written | the scroll, unrolled                 |
| Profil                | the figure gives way to two gears in mesh, which turn for about two seconds, then the figure comes back and nods                                           | the figure, filled                   |
| Réglages (no account) | the two knobs change sides                                                                                                                                 | the knobs, changed over              |

- **The open state stays, the flourish passes.** The first is a set of
  transitions, which a second touch turns around halfway; the second plays at
  each touch, the open tab included, and lasts 1.3 s at most, except the
  gears of the profile (2.6 s, at the owner's request). The page never
  waits for it.
- **Transforms and opacities**, with the spring of the home stack; the lines
  of text are the one stroke that gets drawn.
- **The Sidour opens to the right**, as a siddur does (the owner's choice,
  December 2026, replacing the earlier book bound on the left): closed, its
  spine is on the right; its cover and its leaves turn from the left to the
  right. Open, its pages rise from the spine and lie flatter toward the
  edges, so that the book looks bent open rather than pressed flat. The
  lines are written from the right, the right page first.
- **The scroll of Étude rises as it opens** (the owner's request, December
  2026: the old flourish was much shorter than the others). Touched, it
  starts nearly rolled up, a narrow strip of parchment between the rollers
  (closed with no gap, it no longer read as a scroll), which is also how
  the closed tab shows it (the owner's wish: the flourish
  starts from the icon seen before the touch); it
  opens wider than its open pose while it lifts by 2.5 px, its rollers
  leaning out and its parchment arched, then it comes down flat to the open
  pose. Its lines are written only then: straight lines on a bent parchment
  look wrong. The arch is a second,
  curved parchment that takes the place of the flat one for a moment, since
  a transform cannot bend a path.
- **The gears of the profile are solid**, unlike the outlined figure: at the
  size of the bar, outlined teeth close up into a blob. The two keep in mesh
  (8 and 6 teeth, turned in that ratio with the same easing) and end where
  they started.
- **Not mirrored in Hebrew**: the same book opens the same way in every
  language.
- With less motion asked for, or on a small machine (`perf-lite`), the open
  state shows at once.

### The round button is the sky of the hour

The clock of the round button tells the time, and its dial is the sky
(`icons/tab/SkyClockIcon.vue`): rays all around by day, a horizon under it
from dawn until 45 minutes after sunrise, the water from 45 minutes before
sunset until the stars come out, a crescent and a star at night
(`services/skyPhase.ts`, held by `src/__tests__/skyPhase.test.ts`).

- **The hands are the phone's time, the sky is the chosen place's**: the hands
  must agree with the clock at the top of the screen, the sun with the times
  the button opens.
- **The sky changes without calling the eye**: a cross-fade, never a movement.
- Touched, the dial turns and gives way to the cross that closes the times.
- During a holiday it sits in the holiday's shape, a little smaller.

### The top of the app has no edge

In the app, the page goes all the way up to the top of the screen, under the
time and the battery: nothing stops at the system area, and that is
intentional. A solid banner there would make a title bar; the app would have
a ceiling.

What was missing was readability: as soon as you scroll, a title or a line
of text passes behind the system icons, and you can read neither. Hence the
veil (`StatusBarScrim.vue`): a blur going from none at the bottom to strong
at the top, over the height of the system area plus a finger's width. You
can make out what passes beneath, the time stays readable, and the top still
has no edge.

The backdrop blur does not fade by itself: four layers of increasing
strength, each masked at the bottom, add up. On a small machine
(`perf-lite`), they are cut and only a veil in the background color remains,
which is enough.

### The side rail

In the app, the tabs stand **along one side of the screen** instead of lying
at the bottom when the screen is held in landscape, and where the system keeps
a column of its own, on a foldable iPhone. Height is what a screen in landscape
lacks, and a bar stretched over its whole width takes some of it away. **In
portrait the bar stays at the bottom** (the owner's choice: the rail is for
landscape only), and so it does on half of a shared screen: the window must be
at least 640 px wide. The column is 4.5 rem wide, the tabs gathered in the
middle of its height.

**A large screen in landscape** (an open foldable, a tablet: the short side of
the screen at least 600 px). The tabs stand on the left, on the right in
Hebrew, where a line starts. The keyboard does not move them: the screen is
measured, not the window it shrinks. One exception: an open foldable iPhone
goes on giving the size of its outer screen, and its window, which is larger,
is then the one that counts.

**A phone turned on its side**, closed foldable included. The side depends on
the way it was turned (the owner's choice): **away from the camera**, on the
right when the camera is at the left end, on the left when it is at the right
one. The page keeps clear of the camera at the other end. Where Android stands
its own three buttons on the rail's side, the tabs stand next to them. Some
400 px of height are left, so the screens that can save some do:

- **The head of a text holds on one line**: back, the name of the book, the
  chapter, the arrows as icons, "Mettre de côté". It goes by with the text.
  Under 40 rem of width, the Hebrew name of the book goes, the chapter stays
  whole.
  The first line stands at 116 px from the top instead of 380.
- **The commentaries' column stands against the tabs**, on either side, as the
  volet of the study desk does. The text then keeps half the width: its head is
  down to back, the book and the icon of "Mettre de côté"; the column says the
  place, the arrows are at the end of the chapter.

**The column of the system.** On a foldable iPhone (iPhone Duo), in most
poses, the system no longer keeps a status bar across the top: the camera, the
clock and the status icons stand in a column along one side of the screen, and
that column is taken from the app over its whole height. The app does what native apps do there:
**its tabs leave the bottom of the screen and stand in that column**, under
the system's items. The page keeps a phone's width when the phone is
closed, and gains the height the bottom bar took.

| Pose                     | Screen (points) | What the system keeps                  | The tabs                       |
| ------------------------ | --------------- | -------------------------------------- | ------------------------------ |
| Closed                   | 466 × 678       | a column on the right, 84              | in the column                  |
| Closed, held on its side | 678 × 466       | a column, 84, on the left or the right | in the column, icons only      |
| Open                     | 951 × 669       | a column on the right, 84              | in the column                  |
| Open, turned             | 669 × 951       | a bar across the top, 82               | at the bottom, as on any phone |

In every case:

- **Same tabs, same order**, read from top to bottom, the round button of
  the times in their middle as it is at the bottom. The bar's bump has no
  place there: the round button stands in the row.
- **Gathered under the system's items** where there are some, centered in
  what is left of the column. On a low screen (under 520 px high) the names go, the icons keep a
  44 px target and gather in the middle of the column: the camera sits at
  its top or at its bottom depending on which way the phone was turned, and
  the middle is clear of both.
- **Nothing sits on a bottom bar that is not there**: sheets, the mini
  player, the progress line, the toasts rest on the gesture area. One
  measure says it, `--tab-bar-height` (the bar's height in the app, zero on
  the site and with the rail): what sits on the bar adds it, never a number.
- **Nothing pinned to a side goes under the column**: bars and sheets stop
  at `--edge-left` and `--edge-right` (the utility `edge-x`), veils and full
  screen pages go on to the glass and keep their content clear of the rail
  (`edge-pad`, from `--rail-left` and `--rail-right`). With a rail, the other
  side keeps the system's inset, where the camera of a turned phone is. All
  these measures are zero without a rail.

The width of the column is the system's inset, read as it is. What an inset
is for, the page cannot know (a landscape notch and an Android cutout give
one too): the native side says which side holds a bar (`useSideRail.ts`,
`native/ios/App/PjLayoutPlugin.swift`), and the system's column wins over the
rail of the app. On a turned phone, `screen.orientation` says where the camera
is (`landscape-primary`: at the left end). The half open phone reads as the open
one: the page is not told where the hinge is, so nothing is laid out around it.

### The study desk

In the app, on a large screen held in landscape (the same one as the rail's),
a text to study is read on one side of the screen, and everything a phone lays
over it comes in **one volet** on the other. The two meet in the middle, where
a foldable folds, until the edge is pulled. A text of the Sidour, which is
prayed from end to end, and the share of a reading chain keep the whole page;
so do portrait, phones and the site.

- **The volet stands against the tabs**, always: what is touched on one side,
  the text alone on the other. On the left, then, on the right in Hebrew, and
  **on the right of an open foldable iPhone**, whose tabs are in the column of
  the system. A first version kept the volet on the left there, with the tabs
  on the right: the owner got lost between the two.
- **One volet, three tabs**: the chapters, the commentaries, the table. One at
  a time, never two columns next to the text, never a sheet over it.
- **Each command exists once.** "Back" is at the head of the volet, and names
  the shelf it goes to; "Mettre de côté" is at the head of the text. The bar
  of the table, the list of chapters on its own page, the arrows at the top of
  the chapter, the second "Mettre de côté" of the reading menu are not shown:
  the volet replaces them. The owner turned down a first version in which each
  half had its own.
- **What is touched in the volet changes the text, and the volet stays.** A
  chapter, a psalm, an aliya, and a **book of the table** alike: all open on
  the text's side. "Ouvrir ici", on a book, is the one way to read it in the
  volet, next to the text (the owner's choice).
- **The first tab takes the name of what it lists**: chapters, psalms, or the
  contents of a text that holds on one page. The first words of each chapter
  stand across from its name. A book opens on a chapter, the one where the
  reader had stopped: there is no page of chapters to go through.
- **The commentaries follow.** While their tab is in view, a touch on a
  passage shows its commentaries, without the bubble; on another tab, the
  bubble opens as usual, and its "Commentaires" brings the tab. A text without
  commentaries has two tabs, and so has the page of Vilna, which carries them
  around the text.
- **The bookmark follows them.** The bubble that carries it does not open
  while the commentaries follow the reading, so their head carries
  "Marque-page" (its icon and its name), for the passage studied, next to
  its place; tinted once it is put down. The phone's sheet has it too. The
  owner did not want the reading menu's bar back for it: the volet already
  holds the rest.
- **Two books side by side.** The one in the volet is there to be read: its
  chapters, the translation when it is on. Commentaries and bookmarks belong
  to the one on the text's side; one button makes them change sides, each at
  its page.
- **The head of the text stays at the top**: the name in Playfair, the place
  under it, "Mettre de côté", which then says "Sur la table".
- **Its edge is pulled** like the one of the commentaries' column, with the
  same handle (`PanelResizer.vue`): from 22 rem, its three tabs on one line, to
  what leaves 20 rem to the text. Two taps bring it back to the middle. The
  device keeps the width, and the verse at the top of the screen holds still
  while the lines wrap anew.
- **The volet folds away** (the button at its head) and leaves the width to
  the text, held to a readable column; the device remembers it. The verse at
  the top of the screen does not move, when folding nor when opening.
- **Turning the device loses nothing**: the commentaries open in the volet go
  on in the sheet, and back.

The page still scrolls as a whole, as everywhere: the volet is laid over one
half, and the measures of the rail do the rest. `data-study-volet` on the
document adds the volet (`--desk-width`) to `--edge-left` or `--edge-right`, so
what is pinned to the text (bubble, reading menu, progress line, sheets)
stands next to it without knowing about the desk. A window that covers the page (the times, a
confirmation, the full screen player) covers the volet too: it only keeps clear
of the rail (`--rail-left`, `--rail-right`). The state is in `useStudyDesk.ts`, the
pieces in `components/studyDesk/`.

Set aside by the owner: two facing pages of the same text, and a layout for a
phone half folded on a table.

## 8. The logo and the share banners

The logo and the banners are the designer's, delivered as PNG; we place them,
we do not redraw them. They speak the illustrations' language rather than the
interface's: the warm cream background (`#FFF9F3`, also the site's
`theme-color`), a soft orange (`#FEA547`) and a sky blue (`#539EE2`), flat.

- **The logo**: the wall, the tower, the dome and the cypresses in orange, an
  open book in blue, a blue star above. It is the app icon on every system
  (the variants that follow the device theme are derived from it, see
  `docs/app-native.md`), the Apple touch icon (the home screen has room for
  it) and the logo of the structured data (`public/logo.png`).
- **The star alone** is the brand mark where the whole logo would be a
  smudge: the site's favicon (the blue star, the one above the logo; at 16
  and 32 px the wide logo is a few pixels high) and the Android notification
  small icon (in white, tinted by the system).
- **The share banners** (`public/og/`, 1200×630): the image a shared link
  shows on WhatsApp, Facebook or X. One per section and per language: the
  general one, the reading sharing, the library, the Shabbat times, the
  holiday calendar. Every page of a section takes its section's banner, in
  its language; a section not drawn in a language takes the general banner of
  that language (`src/content/ogBanners.ts`). A new banner goes in
  `public/og/<section>-<language>.png` and is declared there, with its text as
  alt text.
- **The session cards** (`functions/src/ogCardSvg.ts`): the card of a shared
  chain is a banner with its subtitle and tagline taken out (built from the
  designer's PSD: `functions/assets/session-card.png`), and, in their place,
  ours in the same style: the kind of session in Playfair small capitals,
  the session name in black, the call to join in blue, in Manrope.

## 9. What we do not use

- Decorative gradients, in all their forms. A gradient used to
  **disappear** is not one: the system bar veil fades out toward the bottom;
  it colors nothing.
- Borders to set a card apart from the background: that is the shadow's
  job.
- Block capitals and widened letter spacing on labels: a group label is
  written in lowercase, at the size of secondary text (« Mon compte », not
  « MON COMPTE »).
- Playfair on anything other than a title or a highlight.
- A hard-coded color where a token exists.
- The browser's double-tap zoom, on the site as in the app: pinching does
  that job and remains intact. Double tap, for its part, is a gesture of
  ours (it starts auto-scroll on a text); where the browser zoomed at the
  same time, the two fought over the page.

## 10. What remains to be done

These guidelines are being written as decisions are made.

- An ink token distinct from `--color-primary`, if we want brighter colors
  without losing links and verse numbers.
- The store listing screenshots are regenerated at the next CI run, with
  the new icon.

## 11. The promotional videos

The short videos for the networks, and the app's "what's new" video
(`promo/`, how-to in `promo/README.md`), are the same house as the app, seen
from further away. They take its tokens and what is not used in it, starting
with gradients: the wipes that sweep the screen from one scene to the next,
the backgrounds, the confetti of the siyoum are flat colors.

- **What you see is the app.** Each screen is a screenshot of the native app
  on demo data, each gesture was really played. Nothing is redrawn, except
  what must grow to be read on a phone held in the hand (a chain's progress
  card, the daily reading tracker), which then takes the app's layout at the
  video's scale.
- **The stone wall** is the background of every scene: courses in flat
  colors barely lighter or darker than the background, sliding slowly. On a
  theme color (the opening), the stones hardly show.
- **The fonts**: Playfair Display for whatever reads as a title (the
  opening, the captions, « Mais aussi… », the app's name), with one word in
  italics and in the theme color for the punch line; Manrope for the pills,
  which are round like the app's controls.
- **One video, one look**: each video keeps the theme and the mode (light or
  dark) of its screenshots, and the closing montage mixes the others, to show
  in passing that the app can be set to one's taste.
- **The safe zone**: the networks place their buttons at the bottom and on
  the right. Captions stay at the top (below 210 px), nothing important goes
  below 1,500 px; the phone, for its part, may leave through the bottom.
- **The rhythm**: picture and music share a grid of 120 beats per minute. A
  cut, a line that strikes, a tap fall on a beat, and the music plays the
  gesture's sound at the same instant.

### Series 2 moves more, and reads as much

The stories (`promo/src/Story.tsx`) push the movement: phones that rush in,
followed by two paler echoes as motion blur, fans of three phones, a mosaic
of stones that lands then leaves between two chapters, a split-flap clock,
counters, scrolling bands. Three rules keep it readable:

- **one sentence per shot, held for the whole shot**: the subtitle
  (`Subtitle`) arrives word by word then stays, on a surface plate that
  sets it apart from what moves behind; its punch line fills with a flat
  of the theme (or holiday) color;
- **the closing montage goes to two beats per shot**: one second to read
  « Le calendrier des fêtes », the camera diving on the detail on the
  second beat;
- **lining figures**: Playfair's, old-style by default, turn zero into an
  « o », and « 0 € » read « o € ».

The Hebrew of the videos is written in Frank Ruhl Libre and Heebo, as in
the app, from right to left.

### Version 4.0: one presentation, in the first series' language

The 4.0 video (`promo/src/v4/`) is a presentation rather than an ad: one
video of about a hundred seconds, which the app plays after the update in the
reader's language and which goes to the networks in French, only its ending
changing (the stores instead of where to watch it again). A first cut in
series 2's manner was set aside: what the owner liked is series 1, slowed
down.

- **Series 1's language.** The phone held calmly, turning a little from one
  moment to the next; two-line captions whose words rise one by one, the
  second line in italics and in the orange ink; real gestures; what must be
  read larger comes out of the screen (`PopOut`: the card of the moment, the
  streak and its light, the Vilna page, a passage's commentaries, the
  team's answer, the quiet modes, the time of the moment) rather than the
  phone zooming under the caption; color wipes for the two big cuts.
- **It opens and ends like the banners.** The opening and the end card
  speak the language of the designer's logo and share banners (section 8):
  the cream, the stars in orange and blue scattered around what is said,
  « בס״ד · פטיט ירושלים » in orange above, the name in capitals, the
  « 4.0 » of the opening in the banners' blue. For the networks, the
  general banner's promise follows, its three verbs in blue. The app's
  screens keep the app's colors.
- **The logo moves, it is not redrawn.** His PNG is cut into its pieces
  when the video renders, by color and by place (the star, the flame, the
  dome, the cypresses, the tower, the wall, the book:
  `promo/src/v4/LogoMotion.tsx`), and each one moves on its own: the book
  opens from its spine, the wall rises out of it, the tower and the dome
  come up from behind the wall and the cypresses grow, the flame lights,
  the star falls turning and lands with a few sparks; then the star
  twinkles and the flame flickers. It builds in the middle of the opening
  on the music's first hit, then rises above the words, and builds again on
  the end card, before the name.
- **It follows the app.** When the app changes before the release, the
  video is filmed again on it: the cut is data and the shots replay
  themselves (`npm run captures`, then `npm run render`).
- **What it does not use.** Scrolling bands, phones with echo trails, the
  stone mosaic, captions on plates, a shaking camera beyond the opening's
  strikes, a music that stutters: series 2's vocabulary, which did not
  convince.
- **Slower.** Five to eight seconds per change (series 1 gave twelve to a
  single feature, one beat to each of the others), and two beats per shot
  in the closing montage. The phone never climbs under a caption.
- **What moved is shown before what is new.** The video opens on the 3.10
  tab bar above today's, filmed on both apps, with an arrow from each former
  tab to the one that holds it now and a « Nouveau » tag on the new one; then
  the 3.10 home page beside today's. The bars come from each language's
  screenshots, so the arrows follow the mirrored bar in Hebrew, where
  « before » also stands on the right.
- **White on the pastel orange, as in the app.** The montage's orange
  shots and the « 4.0 » pill write white on `#EB9F4F`, in large bold
  type only (the app's documented exception, section 2); a small label on
  the orange stays dark. A caption's accent takes the orange ink
  (`#D46D01`). The former vermilion stays with series 1 and 2, filmed on
  3.10.
- **One grid.** The cut is data (`promo/src/v4/plan.ts`): the gestures and
  the music's sounds fall on the same marked beats, and a section always
  holds whole bars, or the music would run into the next one.
- **The reader's language.** French, English and Hebrew, each filmed in its
  own interface; the Hebrew one has no translation chapter (the translations
  go into French and English).
