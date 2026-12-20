<script setup lang="ts">
/**
 * The parashah of the week a date falls in, on one line: "Parashah of
 * Shabbat 19 December: Vayigash".
 *
 * Asked for by a user (Michel Cohen): when one converts a date or looks at a
 * personal date (a birthday, a yahrzeit), the next question is often which
 * parashah is read that week, for an aliyah or a bar-mitzvah to prepare.
 *
 * The Shabbat is the one that closes the date's week (the date itself when it
 * is a Shabbat). A week whose Shabbat is a festival has no ordinary parashah:
 * `getWeeklyParasha` then gives the next ordinary one, like the chnei mikra,
 * and the line names that Shabbat, so the date it shows stays true.
 *
 * `il` follows the Israel cycle, the diaspora one otherwise: the calendar
 * passes the place of the zmanim, as for the festivals.
 */
import { computed } from "vue";
import { useI18n } from "vue-i18n";
import type { HDate } from "@hebcal/core";
import { getWeeklyParasha, shabbatOfWeek } from "../../services/dailyCycles";
import { dateTimeFormat } from "../../services/intlCache";
import { hubPath } from "../../content/etudeTexts";
import { formatMarkerDay } from "../../services/zmanimService";

const props = withDefaults(
  defineProps<{
    /** The Hebrew day; its civil day decides the week. */
    date: HDate;
    il: boolean;
    /**
     * Link each name to its text. Off inside a button (a row that opens a
     * setting), where a link cannot sit.
     */
    links?: boolean;
    /** The element of the line: a `span` inside a button, a `p` elsewhere. */
    tag?: "p" | "span";
    /**
     * The words before the names, with the Shabbat as `{date}`. The
     * bar-mitzvah says "First parashah, Saturday 3 July:" there.
     */
    labelKey?: string;
    /** Name the day of the week with the date ("Saturday 3 July"). */
    weekday?: boolean;
  }>(),
  { links: true, tag: "p", labelKey: "calendar.weekParasha", weekday: false },
);

const { t, locale } = useI18n();

const week = computed(() => {
  const parasha = getWeeklyParasha(props.date.greg(), props.il);
  return parasha ? { parasha, shabbat: shabbatOfWeek(parasha.weekKey) } : null;
});

/** "19 December", or "Saturday 19 December": the year is the one of the line above. */
const shabbatLabel = computed(() => {
  if (!week.value) return "";
  if (props.weekday) return formatMarkerDay(week.value.shabbat, locale.value);
  return dateTimeFormat(locale.value, { day: "numeric", month: "long" }).format(week.value.shabbat);
});
</script>

<template>
  <component :is="tag" v-if="week" data-testid="week-parasha">
    {{ t(labelKey, { date: shabbatLabel })
    }}<template v-for="(entry, index) in week.parasha.entries" :key="entry.id"
      ><span v-if="index > 0"> ·</span>{{ " "
      }}<RouterLink
        v-if="links"
        :to="hubPath(entry)"
        class="font-medium text-primary hover:underline"
        >{{ entry.name }}</RouterLink
      ><span v-else class="font-medium">{{ entry.name }}</span></template
    >
  </component>
</template>
