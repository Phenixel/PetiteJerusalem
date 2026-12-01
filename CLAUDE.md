# Petite Jérusalem

Repository conventions, to follow in everything written here: code, comments,
interface strings, content, documentation, commit messages and pull requests.

## Language

The repository is written in **English**: README, documentation, code
comments, commit messages, pull request titles and descriptions.

- New comments and documentation are in English. Some older comments and
  identifiers are still in French: when you edit a passage, translate the
  French comments you touch; do not rewrite unrelated files just to
  translate them (it pollutes the diff).
- Code identifiers follow the file they live in: English for technical
  names, the transliterated Hebrew or French of the liturgical domain where
  the file already uses it (`chiour`, `paracha`, `parcours`...). Do not
  rename an existing identifier, Firestore field, i18n key, route or CLI
  flag (`--confirmer`, `--emulateur`) only to translate it: published apps
  and scripts still read them.
- The product itself stays trilingual: the interface (`src/locales/`), the
  release notes and team announcements are written in French, English and
  Hebrew.
- Doc file names are kept as they are (`docs/notes-de-version.md`,
  `docs/chaine-perpetuelle.md`...): links, workflows and scripts point to
  them.

## Commits

### Message format: Conventional Commits

Every commit message (and every pull request title) follows
[Conventional Commits](https://www.conventionalcommits.org/), in English:

```
<type>(<scope>): <short summary in the imperative, lower case, no period>

<optional body: what changes and why, wrapped at 72 columns>
```

Examples: `feat(library): add halakha books as cards`,
`fix(sharing): keep the reservation when the session link is reopened`,
`docs(readme): explain the project with screenshots`.

| Type | When |
| --- | --- |
| `feat` | A new feature or visible behavior. |
| `fix` | A bug fix. |
| `docs` | Documentation only. |
| `style` | Formatting, no change in behavior. |
| `refactor` | Code change that neither fixes a bug nor adds a feature. |
| `perf` | A performance improvement. |
| `test` | Adding or fixing tests. |
| `build` | Build system, dependencies, native bundle. |
| `ci` | GitHub Actions workflows and CI scripts. |
| `chore` | Maintenance that fits nowhere else. |
| `revert` | Reverting an earlier commit. |

The **scope** names the part of the project the change touches, in lower
case: a feature area (`library`, `sharing`, `reading`, `zmanim`, `calendar`,
`parcours`, `chiourim`, `perpetual-chain`, `announcements`, `support`,
`profile`, `home`, `auth`, `admin`, `studio`, `widgets`, `watch`, `seo`,
`i18n`, `tracking`) or a technical one (`functions`, `firestore`, `android`,
`ios`, `native`, `texts`, `scripts`, `deps`, `readme`, `design`). Pick the
closest existing scope rather than inventing a new one; when a change spans
several areas, name the main one. A breaking change carries `!` after the
scope (`feat(texts)!: ...`) and a `BREAKING CHANGE:` footer.

### Author

A commit belongs to the repository owner, not to Claude: author and committer
are `Phenixel <yonathancardoso@outlook.fr>`. Before committing, set the
repository identity (`git config user.name "Phenixel"` and
`git config user.email "yonathancardoso@outlook.fr"`) or pass `--author`.

Never add a `Co-Authored-By` trailer, a "Generated with" line, or any other
attribution to a commit, PR, issue or comment, even when other commits in the
repository have one.

## Pull requests

The title follows Conventional Commits (see Commits above). The description
is written for someone who was not there when the PR was made: the owner
reading it days later, or a session sorting a pile of open PRs. It answers,
in this order:

1. **Why it exists.** What prompted it: the owner's request (one sentence,
   close to their words), a bug report, a PostHog error (link the issue,
   give the counts, platform and app version), an audit, the follow-up of
   another PR (link it). A PR opened by a routine or an unattended session
   (the morning error review, an audit...) says so, and names it.
2. **How the problem was found, and the evidence.** Not only that something
   is wrong, but how it is known, so the owner can check it without
   redoing the work:
   - the source: the PostHog query or issue, the log, the user report, the
     page of the reference text (Sefaria, the Vilna edition, a halakhic
     source with its siman), the specification or documentation of the
     library;
   - what was observed, with numbers: counts, dates, versions, the value
     found against the value expected;
   - for data or liturgical content (texts, chapter limits, zmanim, what is
     said on which day), at least one concrete example the owner can look
     up, and a way to check the rest (a test, a script, a query).
   A claim with no evidence is marked as such ("suspected, not
   reproduced"). Without an owner's request and without evidence, the PR
   is not opened: the finding goes into an issue or a report instead.
3. **What changes**, from the user's side first, then in the code: the areas
   and files, the decisions taken and the alternatives set aside.
4. **What it sits next to.** Before opening, look for an open PR on the same
   topic or files (`gh pr list`, `gh pr list --search <file or word>`) and
   for what `main` already does. Do not open a second PR for what an open one
   already proposes: update that one. Name the PRs it overlaps, replaces or
   depends on (`#123`).
5. **How it was checked**: the tests run and added, what was tried in the app
   (web, iOS, Android), and what was NOT checked.
6. **What is left for the owner**: a check on a device, a deploy that a merge
   does not do (rules, functions), a data change, a decision.

### Screenshots for visible changes

A PR that changes what is drawn (layout, colors, fonts, icons, a new screen,
a reworded text) shows it with screenshots in the description: before and
after, at phone width (375 px), and also on desktop when the layout moves, in
a second theme when colors move, in Hebrew when right-to-left is affected.

- Take them from the local dev server or from the PR's preview channel (the
  Preview Deploy workflow comments its URL on the PR), for instance with
  Playwright: `npx playwright screenshot --viewport-size=375,812 <url>
  after.png`.
- Without the GitHub page to drop them on, push them to the `pr-screenshots`
  branch (an orphan branch, never merged), in a folder named after the PR
  branch, and embed them with
  `![after](https://github.com/Phenixel/PetiteJerusalem/blob/pr-screenshots/<branch>/after.png?raw=true)`.
  Never commit PR screenshots to a working branch: they would reach `main`.
- When a screenshot really cannot be taken (a native-only screen, a widget,
  the watch), say so, and describe the change precisely enough to check it on
  the staging app.

### Keep it true

When a PR is reworked, merged with `main` through conflicts, split, or folds
in another one, edit its description (or comment) so it still says what it
carries. A PR that is superseded is closed with a comment naming the one that
replaces it.

The template in `.github/pull_request_template.md` lays these sections out.

## Checks before a change is proposed

Every change, however small, can break an end-to-end test somewhere else:
a new link, banner or card can match a selector written for another page.
It has already happened several times (the Daf Yomi banner on
`/bibliotheque/talmud` made the Talmud test open Arakhin instead of
Berakhot). So before opening a PR, pushing to one, or merging:

1. Run the unit checks: `npm run verify`.
2. Run the end-to-end suite: `npm run test:e2e` (the whole suite; it starts
   the Firebase emulators when the firebase CLI is installed, see
   `docs/tests.md`). Where the emulators cannot run, run at least
   `npm run test:e2e:public`, and say in the PR that the `firebase` project
   was not run locally.
3. After pushing, wait for the `e2e` and `build-and-test` jobs of the PR
   before calling it ready. A red `e2e` job is never "unrelated" until its
   log shows why: read the failing test, find whether the app or the test
   is wrong, and fix the cause (a selector made unique, not a retry or a
   skipped test).
4. Say in the PR's "How it was checked" which of these ran and which did
   not.

When a test breaks because a selector matched something new, make the
selector precise (a role and name, a full `href`, a scoped locator) rather
than taking `.first()` of a broad match.

## Typography

**Never a long dash.** Neither the em dash (U+2014) nor the en dash (U+2013).
Nowhere: not in comments, translated strings, content, documentation or
commit messages. A test enforces it (`src/__tests__/typography.test.ts`); the
check fails if one is left.

What to write instead, depending on what the dash was doing:

| The dash was used to          | Write instead                    |
| ----------------------------- | -------------------------------- |
| introduce an explanation      | a colon (`:`)                    |
| set off an aside              | commas, or parentheses           |
| join two clauses              | a semicolon (`;`)                |
| give a range                  | "from 12 to 14"                  |
| open an enumeration           | a real list                      |

The hyphen (`-`) of course stays in compound words, and imported corpora
(`public/texts/`, Sefaria texts) keep the punctuation of their source: that
is not our writing.

The French of the interface needs its non-breaking spaces: U+202F before `!`,
`?` and `;`, U+00A0 before `:` and inside « » quotes. A test enforces it too
(`src/__tests__/frenchTypography.test.ts`). The same rule applies to every
French text we publish (release notes, announcements).

## Appearance

The look of the site and the app follows `docs/design.md`: colors of the three
themes, radii (sharp surfaces, round controls), fonts (Playfair Display for
headings, Manrope for the rest), and what is not used, starting with
gradients. Every new design decision is added there.

## Release notes

"Write the patch note" ("Rédige la note de patch") is enough: the procedure
(what changed since the last tag, three-language format, 500 characters per
language, new features then fixes, check with
`scripts/check-release-notes.mjs`) is in `docs/notes-de-version.md`, to be
followed to the letter. The notes themselves stay in French, English and
Hebrew.

## Back office without the interface

Publishing an announcement (new feature, incident, question), closing an
incident, publishing or adding a chiour, creating an author and their studio
link (and their link to the Telegram bot, `auteur:telegram`), moderating a
session, reading and answering user messages: everything goes through
`node scripts/admin.mjs`, without the `/admin` pages. Full manual in
`docs/backoffice-cli.md`; the authors' Telegram bot in `docs/telegram.md`.

- Always run first **without** `--confirmer` (dry run), show what will be
  written, then run again with `--confirmer`.
- The default target is **production**; `--emulateur` for the local
  emulators.
- **Never `--notifier` without the owner's explicit agreement**: a
  notification goes to every phone and cannot be taken back.
- An announcement text follows the typography above (no long dash,
  non-breaking spaces in French); English and Hebrew are optional.
- Credentials: locally, the gcloud account admin@phenixel.fr, taken
  without depending on the active account or the ADC (`--compte` picks
  another one). If Google asks to re-authenticate, the script says so; it is
  up to the owner to run `gcloud auth login admin@phenixel.fr`. Without that
  account, the machine's ADC. In a
  cloud session, the environment's `PJ_ADMIN_SERVICE_ACCOUNT` key; if the
  script says firebase-admin is missing, run `npm ci --prefix functions`.
- Release notes become an announcement on their own when the GitHub release
  is published (`.github/workflows/release-info.yml`).
