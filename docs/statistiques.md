# Statistics in the back office

`/admin/statistiques` gathers what was spread over the App Store Connect,
Play Console and PostHog: downloads since the launch, people who open the
app, countries, ratings and reviews. Only the admin account reads it.

## Where the figures come from

`scripts/collect-stats.mjs` runs every day at 12:30 UTC
(`.github/workflows/collect-stats.yml`, also by hand from the Actions tab)
and writes the `stats` collection. The page reads those documents and asks
the stores nothing: no store key reaches the browser or the Cloud Functions.

| Document | Source | What it counts |
| --- | --- | --- |
| `stats/ios` | App Store Connect, daily sales reports | First downloads by day and country (product types 1, 1F, 1T, F1). Updates and downloads again on another device are left out. |
| `stats/android` | Play Console, monthly CSV reports in Cloud Storage | "Daily User Installs" by day and country, and "Active Device Installs": the devices turned on in the last 30 days that have the app. |
| `stats/usage` | PostHog endpoint `backoffice-usage` | Distinct people by day and platform over 90 days, and over the last 30 days and the 30 before. Only those who accepted audience measurement, without the team's and testers' accounts. |
| `stats/reviewsIos` | App Store Connect, and the public rating of each storefront | Written reviews, average rating and number of ratings. |
| `stats/reviewsAndroid` | Google Play Developer API, and the rating reports | Written reviews and average rating. |

Good to know:

- **Google is late**: its reports arrive a few days after the fact, so the
  last days of Android are missing, then fill in. The thirty-day figures end
  on the last day each store reported, so that this delay is not a drop.
- **Google only hands out the reviews of the last week**: the older ones
  stay because they were stored at the time. Those written before the first
  run are only in the Play Console.
- **The two stores do not count the same thing**: Apple counts downloads by
  account, Google the people who install the app and did not have it on
  another device. Their sum is an order of magnitude.
- **A source that fails says so** at the bottom of the page, with its error;
  its last figures stay. The workflow ends in error too. The Android reviews
  are saved even when the rating reports, which need another right, are
  refused.

## Setup

A source without its settings is skipped, and the page says « pas encore
relevé ». In the repository's settings (Secrets and variables, Actions):

| Name | Kind | What to put |
| --- | --- | --- |
| `ASC_KEY_ID`, `ASC_ISSUER_ID`, `ASC_PRIVATE_KEY` | secrets | Already there for the iOS releases. The key needs the Admin, Finance or Sales role. |
| `ASC_VENDOR_NUMBER` | secret | The vendor number, in App Store Connect, Payments and Financial Reports. |
| `PLAY_SERVICE_ACCOUNT_JSON` | secret | Already there for the Android releases. In the Play Console, the account also needs "View app information and download bulk reports" for all apps. |
| `POSTHOG_ENDPOINT_KEY` | secret | A PostHog personal API key limited to the project and to the `endpoint:read` scope. |

The bucket of the Play reports is written in the script
(`PLAY_REPORTS_BUCKET`, from the Play Console, Download reports).

The Google account of `FIREBASE_SERVICE_ACCOUNT` writes the documents. The
Firestore rules of `stats` have to be deployed before the page can read them.

The query of the PostHog endpoint (HogQL). The collector pins its version: a
change of the query is a change of `POSTHOG_ENDPOINT_VERSION` too.

```sql
SELECT 'day' AS kind, toString(toDate(timestamp)) AS key,
  coalesce(properties.app_platform, 'web') AS platform, count(DISTINCT person_id) AS people
FROM events
WHERE event = '$pageview' AND timestamp >= toStartOfDay(now()) - INTERVAL 90 DAY
  AND timestamp < toStartOfDay(now())
  AND properties.env = 'production'
  AND coalesce(person.properties.user_type, 'real') NOT IN ('internal', 'google_review', 'tester')
GROUP BY key, platform
UNION ALL
SELECT if(timestamp >= now() - INTERVAL 30 DAY, 'last30', 'previous30') AS kind,
  coalesce(properties.app_platform, 'web') AS key, key AS platform, count(DISTINCT person_id) AS people
FROM events
WHERE event = '$pageview' AND timestamp >= now() - INTERVAL 60 DAY
  AND properties.env = 'production'
  AND coalesce(person.properties.user_type, 'real') NOT IN ('internal', 'google_review', 'tester')
GROUP BY kind, key
UNION ALL
SELECT if(timestamp >= now() - INTERVAL 30 DAY, 'last30', 'previous30') AS kind,
  'all' AS key, 'all' AS platform, count(DISTINCT person_id) AS people
FROM events
WHERE event = '$pageview' AND timestamp >= now() - INTERVAL 60 DAY
  AND properties.env = 'production'
  AND coalesce(person.properties.user_type, 'real') NOT IN ('internal', 'google_review', 'tester')
GROUP BY kind
LIMIT 1000
```

## Trying it

```bash
node scripts/collect-stats.mjs                 # dry run: says what it read
node scripts/collect-stats.mjs --emulateur --confirmer
```

The reading of the reports is in `scripts/lib/store-stats.mjs` (tested by
`src/__tests__/storeStats.test.ts`), the figures of the page in
`src/services/adminStats.ts` (`adminStats.test.ts`).
