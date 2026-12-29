import { HDate } from "@hebcal/core";
import { useI18n } from "vue-i18n";
import type { RouteLocationRaw } from "vue-router";
import type { CardArtSpec } from "../components/CardArt.vue";
import type { VolumeFormat } from "../components/parcours/ProgramVolume.vue";
import { corpusOf, hubPath } from "../content/etudeTexts";
import { bindingOf } from "../config/bindings";
import { texteOf, texteTitle } from "../services/chiourTexte";
import { getWeeklyParasha, parashaTitle, tehilimOfCycle } from "../services/dailyCycles";
import { dafYomiLabel, dafYomiOn, dafYomiRoute } from "../services/dafYomi";
import { localDayFrom } from "../services/dateService";
import { appendHebrewNumeral } from "../services/hebrewNumerals";
import { aliyotLabel, readsByAliya, type AliyotRange } from "../services/parcours/aliyot";
import type {
  CycleObjective,
  DayKey,
  HabitObjective,
  MomentId,
  Objective,
  ProgramObjective,
  Rhythm,
  TehilimCycleId,
  UnitKind,
} from "../services/parcours/model";
import { isTehilimCycle } from "../services/parcours/model";
import { portionMinutes, studySlots } from "../services/parcours/plan";
import {
  TEFILOT_STEPS,
  isSkipped,
  taskProgress,
  type Task,
  type TaskProgress,
} from "../services/parcours/schedule";
import {
  countedIn,
  partRef,
  placeOf,
  portionLabel,
  readingRoute,
  textName,
  unitOf,
  type PartRef,
} from "../services/parcours/texts";
import { habitAnchor } from "../services/parcours/create";
import { tefilaPath } from "../services/sidourService";
import { formatHebrewDate, isIsraelPlace } from "../services/zmanimService";
import { dateTimeFormat } from "../services/intlCache";
import { psalmsLabel } from "./useTehilimDay";
import { useParcours } from "./useParcours";
import { useZmanimLocation } from "./useZmanimLocation";

/** The daily book's page: the daily texts and the Tehilim of the day, read one after the other. */
export const DAILY_PAGE = "/bibliotheque/lecture-du-jour";

/**
 * Ce que Mon parcours dit à l'écran : le nom d'un objectif, ce qu'une tâche
 * demande aujourd'hui, où la toucher mène, l'objet qu'elle porte. Une seule
 * façon de le dire, pour l'accueil, Ma journée, le mur et les pages d'un
 * objectif.
 */

/** Le dessin d'un volume de l'étagère. */
export interface VolumeLook {
  color: string;
  format: VolumeFormat;
  lines: string[];
  sub: string;
}

/** Une tâche telle qu'une carte ou une ligne la montre. */
export interface TaskView {
  /** Unique sur la journée : la tâche et son jour. */
  key: string;
  task: Task;
  objective: Objective;
  day: DayKey;
  /** Ce qu'on fait : « Séder Moed », « Min'ha », « Chema al hamita ». */
  title: string;
  /** Ce qu'il y a à lire, ou le rappel de l'objectif : « Chabbat 7:1 à 7:3 · 3 michnayot ». */
  meta: string;
  /** Le moment : « Ce soir », « Cette semaine ». */
  kicker: string;
  /** Où la toucher mène ; null : elle n'a pas de page, le toucher ouvre sa fiche. */
  route: RouteLocationRaw | null;
  /** L'objet dessiné de sa carte. */
  art: CardArtSpec | null;
  progress: TaskProgress;
  skipped: boolean;
}

/** Le Chema al hamita, dans le Sidour. */
const CHEMA_AL_HAMITA_ID = 348;
/** Birkat Hamazon, dans les brahot. */
const BIRKAT_HAMAZON_ID = 342;

/** Le nom court d'un séder, dans la langue de l'écran. */
const SEDER_KEYS = {
  zeraim: "parcours.sedarim.zeraim",
  moed: "parcours.sedarim.moed",
  nachim: "parcours.sedarim.nachim",
  nezikin: "parcours.sedarim.nezikin",
  kodachim: "parcours.sedarim.kodachim",
  toharot: "parcours.sedarim.toharot",
} as const;

export function useParcoursViews() {
  const { t, locale } = useI18n();
  const store = useParcours();
  const { place } = useZmanimLocation();

  /** « 3 michnayot », « 1 chapitre ». */
  function unitsLabel(unit: UnitKind, n: number): string {
    return t(`parcours.units.${unit}`, { n }, n);
  }

  function momentLabel(moment: MomentId): string {
    return t(`parcours.moments.${moment}`);
  }

  /** Quand revient un objectif : son moment, ou les trois offices des tefilot. */
  function whenLabel(objective: Objective): string {
    if (objective.kind === "habit" && objective.preset === "tefilot") {
      return TEFILOT_STEPS.map(({ step }) => t(`parcours.tefilot.${step}`)).join(", ");
    }
    return momentLabel(objective.moment);
  }

  function partName(ref: PartRef, corpus: ProgramObjective["corpus"]): string {
    if (ref.kind === "seder") return t(SEDER_KEYS[ref.seder]);
    if (ref.kind === "text") return textName(ref.textId, locale.value);
    return t(`parcours.volume.all.${corpus}`);
  }

  /** Le nom d'un programme : « Séder Moed », « Moed et Nachim », « Avot », « Tout le Chass ». */
  function programTitle(program: ProgramObjective): string {
    const refs = program.parts.map(partRef).filter((ref): ref is PartRef => ref !== null);
    if (refs.length === 0) return t(`parcours.volume.all.${program.corpus}`);
    const names = refs.map((ref) => partName(ref, program.corpus));
    if (refs.length === 1 && refs[0].kind === "seder") {
      return t("parcours.volume.seder", { name: names[0] });
    }
    if (names.length === 1) return names[0];
    if (names.length === 2) return t("parcours.volume.two", { a: names[0], b: names[1] });
    return t("parcours.volume.more", { a: names[0], n: names.length - 1 }, names.length - 1);
  }

  /** Le titre court de la couverture : « Moed », « Avot », « Michna ». */
  /** La clé d'un cycle dans les traductions : le chnei mikra montée par montée a la sienne. */
  function cycleKey(objective: CycleObjective): string {
    return readsByAliya(objective) ? "parasha-aliyot" : objective.cycle;
  }

  function coverLabel(objective: Objective): string {
    if (objective.kind === "program") {
      const first = partRef(objective.parts[0] ?? "all");
      return first && first.kind !== "all"
        ? partName(first, objective.corpus)
        : t(`parcours.corpus.${objective.corpus}`);
    }
    if (objective.kind === "cycle") return t(`parcours.cycles.${cycleKey(objective)}.cover`);
    if (objective.kind === "text") return textName(objective.textId, locale.value);
    return "";
  }

  function habitTitle(habit: HabitObjective): string {
    return habit.name.trim() || t(`parcours.habits.${habit.preset}`);
  }

  function objectiveTitle(objective: Objective): string {
    switch (objective.kind) {
      case "program":
        return programTitle(objective);
      case "habit":
        return habitTitle(objective);
      case "cycle":
        return t(`parcours.cycles.${cycleKey(objective)}.title`);
      case "text": {
        const entry = texteOf(objective.textId);
        return entry ? texteTitle(entry, locale.value) : "";
      }
      default:
        return "";
    }
  }

  /**
   * The name of the daily book (the volume, the card, the page): « Mes Tehilim
   * journaliers » when it holds only psalms (psalms taken one by one, the
   * Tehilim of the day), so that one knows at a glance what is inside;
   * « Lecture du jour » as soon as another text joins them (a michna, a page
   * of moussar). The Tehilim of the day alone keep their own name. `card` is
   * the title of the home card, which must fit beside its volume
   * (« Mes Tehilim »); `cover`, the one of the cover; `count`, « 3 psaumes »
   * or « 3 textes ».
   */
  function dailyName(objectives: readonly Objective[]): {
    title: string;
    card: string;
    cover: string;
    count: (n: number) => string;
  } {
    const psalmsOnly =
      objectives.length > 0 &&
      objectives.every((objective) => {
        if (objective.kind === "cycle") return isTehilimCycle(objective.cycle);
        if (objective.kind !== "text") return false;
        const entry = texteOf(objective.textId);
        return entry !== null && corpusOf(entry) === "tehilim";
      });
    const lone = objectives.length === 1 && objectives[0].kind === "cycle" ? objectives[0] : null;
    if (lone) {
      const title = objectiveTitle(lone);
      return { title, card: title, cover: coverLabel(lone), count: (n) => unitsLabel("psalm", n) };
    }
    return psalmsOnly
      ? {
          title: t("parcours.daily.tehilimTitle"),
          card: t("parcours.daily.tehilimCard"),
          cover: t("parcours.daily.tehilimCover"),
          count: (n) => unitsLabel("psalm", n),
        }
      : {
          title: t("parcours.daily.title"),
          card: t("parcours.daily.title"),
          cover: t("parcours.daily.title"),
          count: (n) => t("parcours.daily.texts", { n }, n),
        };
  }

  /** La reliure d'un objectif qui se lit : celle de son corpus. */
  function objectiveColor(objective: Objective): string {
    if (objective.kind === "program") return bindingOf(objective.corpus);
    if (objective.kind === "cycle") {
      if (objective.cycle === "daf-yomi") return bindingOf("talmud");
      return bindingOf(objective.cycle === "parasha" ? "tanakh" : "tehilim");
    }
    if (objective.kind === "text") {
      const entry = texteOf(objective.textId);
      return bindingOf(entry ? corpusOf(entry) : "michna");
    }
    return bindingOf("michna");
  }

  function objectiveArt(objective: Objective, step?: string): CardArtSpec | null {
    if (objective.kind === "habit") {
      const withSidour =
        objective.preset === "tefilot" ||
        objective.preset === "tefilin" ||
        objective.preset === "chema-al-hamita" ||
        objective.preset === "birkat-hamazon";
      return withSidour || step ? { kind: "siddur" } : null;
    }
    return { kind: "volume", color: objectiveColor(objective), label: coverLabel(objective) };
  }

  /**
   * What a cycle reads on a given day: the psalms of the day of the month, the
   * parasha of the week, the daf of the Daf Yomi.
   */
  function cycleReading(cycle: CycleObjective["cycle"], day: DayKey): string {
    const date = localDayFrom(day) ?? new Date();
    date.setHours(12);
    if (isTehilimCycle(cycle)) return psalmsLabel(tehilimOfCycle(cycle, date).psalms, t);
    if (cycle === "daf-yomi") {
      const daf = dafYomiOn(date);
      return daf ? dafYomiLabel(daf, locale.value) : "";
    }
    return parashaTitle(getWeeklyParasha(date, isIsraelPlace(place.value)));
  }

  /**
   * The day a Tehilim cycle is at: the Hebrew date for the month's cycle
   * (« 3 Heshvan 5787 »), the day of the week for the week's (« Mercredi »,
   * « Chabbat »).
   * The daily book writes it above the psalms the cycle gives.
   */
  function tehilimCycleDay(cycle: TehilimCycleId, day: DayKey): string {
    const date = localDayFrom(day) ?? new Date();
    date.setHours(12);
    if (cycle === "tehilim-month") return formatHebrewDate(new HDate(date), locale.value);
    return t(`parcours.weekdays.${date.getDay()}`);
  }

  /**
   * Les montées d'une carte du chnei mikra : « Berechit, 2e et 3e montées » ;
   * pour une paracha double, chacune avec les siennes (« Vayakhel, 7e
   * montée · Pekoudei, 1re et 2e montées »).
   */
  function aliyotLabelOf(aliyot: AliyotRange, day: DayKey): string {
    const date = localDayFrom(day) ?? new Date();
    date.setHours(12);
    const names = (getWeeklyParasha(date, isIsraelPlace(place.value))?.entries ?? []).map((entry) =>
      appendHebrewNumeral(entry.name),
    );
    return aliyotLabel(aliyot, names, t);
  }

  function route(task: Task, objective: Objective, day: DayKey): RouteLocationRaw | null {
    switch (objective.kind) {
      case "program": {
        const start = task.slot ? placeOf(objective.texts, task.slot.from) : null;
        if (!start) return null;
        const target = readingRoute(start);
        return { ...target, query: { ...target.query, objectif: objective.id } };
      }
      case "habit": {
        if (task.step) return tefilaPath(task.step);
        if (objective.preset === "chema-al-hamita") {
          const entry = texteOf(CHEMA_AL_HAMITA_ID);
          return entry ? hubPath(entry) : null;
        }
        if (objective.preset === "birkat-hamazon") {
          const entry = texteOf(BIRKAT_HAMAZON_ID);
          return entry ? hubPath(entry) : null;
        }
        // Un temps d'étude : la bibliothèque, on y lit ce qu'on veut.
        if (objective.preset === "limoud") return "/bibliotheque";
        return null;
      }
      case "cycle": {
        // Montée par montée : la page du chnei mikra, réduite aux montées de la carte.
        if (readsByAliya(objective)) {
          const query: Record<string, string> = { objectif: objective.id };
          if (task.aliyot) query.montees = `${task.aliyot.from + 1}-${task.aliyot.to}`;
          return { path: "/bibliotheque/chnei-mikra", query };
        }
        if (objective.cycle === "parasha") return "/bibliotheque/chnei-mikra";
        // The Daf Yomi: the day's daf in the reader, the task at the bottom.
        if (objective.cycle === "daf-yomi") {
          const date = localDayFrom(day) ?? new Date();
          date.setHours(12);
          const daf = dafYomiOn(date);
          if (!daf) return null;
          const target = dafYomiRoute(daf);
          return { ...target, query: { ...target.query, objectif: objective.id } };
        }
        // The Tehilim of the month or of the week: the daily book, where the
        // day's psalms are read among the daily texts, each marked on its own.
        return DAILY_PAGE;
      }
      case "text": {
        const entry = texteOf(objective.textId);
        return entry ? { path: hubPath(entry), query: { objectif: objective.id } } : null;
      }
      default:
        return null;
    }
  }

  /**
   * Ce qu'un volume ouvre (l'étagère de l'accueil, « Lire » sur sa page) :
   * la lecture d'aujourd'hui, à l'endroit où l'on en est. Pour un programme,
   * la portion du jour si elle attend, sinon la suite de ce qu'on a lu (de
   * quoi prendre de l'avance). Rien pour un objectif en pause ou fini : son
   * volume ouvre alors sa page.
   */
  function readRoute(objective: Objective, day: DayKey): RouteLocationRaw | null {
    if (objective.pausedFrom !== undefined && objective.pausedFrom <= day) return null;
    if (objective.kind === "habit") return null;
    if (objective.kind !== "program") {
      // Un texte ou un cycle s'ouvre de même, qu'il ait une tâche aujourd'hui ou non.
      const task = store.todayTasks.value.find((one) => one.objectiveId === objective.id) ?? {
        id: objective.id,
        objectiveId: objective.id,
        kind: objective.kind,
        moment: objective.moment,
        weekly: false,
      };
      return route(task, objective, day);
    }
    const task = store.todayTasks.value.find((one) => one.objectiveId === objective.id);
    if (task && taskProgress(store.data.value, task, day) !== "done") {
      const target = route(task, objective, day);
      if (target) return target;
    }
    return aheadRoute(objective, day);
  }

  /** La suite d'un programme : la portion du prochain créneau (`nextPortion`). */
  function nextPortionOf(program: ProgramObjective, day: DayKey) {
    return store.context.value.plans.get(program.id)?.nextPortion(day) ?? null;
  }

  /**
   * Lire la suite, en avance : le lecteur s'ouvre sur la portion d'après,
   * et sa fin (ReaderTaskCard, `?avance=1`) la marque lue aujourd'hui.
   */
  function aheadRoute(program: ProgramObjective, day: DayKey): RouteLocationRaw | null {
    const next = nextPortionOf(program, day);
    const place = next ? placeOf(program.texts, next.from) : null;
    if (!place) return null;
    const target = readingRoute(place);
    return { ...target, query: { ...target.query, objectif: program.id, avance: "1" } };
  }

  /** Une plage d'unités d'un programme : « Chabbat 7:4 à 8:1 ». */
  function rangeText(program: ProgramObjective, from: number, to: number): string {
    return portionLabel(program.texts, from, to, locale.value, (a, b) =>
      t("parcours.portion.range", { from: a, to: b }),
    );
  }

  /** La portion d'un programme, seule : « Chabbat 7:1 à 7:3 ». */
  function portionText(task: Task, objective: ProgramObjective): string {
    const slot = task.slot;
    if (!slot) return "";
    return portionLabel(objective.texts, slot.from, slot.to, locale.value, (a, b) =>
      t("parcours.portion.range", { from: a, to: b }),
    );
  }

  function meta(task: Task, objective: Objective, day: DayKey): string {
    switch (objective.kind) {
      case "program": {
        const slot = task.slot;
        if (!slot) return "";
        const units = Math.max(0, slot.to - slot.from);
        const ends = [slot.from, Math.max(slot.from, slot.to - 1)].flatMap(
          (position) => placeOf(objective.texts, position)?.textId ?? [],
        );
        return t("parcours.portion.meta", {
          portion: portionText(task, objective),
          units: unitsLabel(countedIn(objective.corpus, ends), units),
        });
      }
      case "habit":
        if (objective.preset === "tefilin") return t("parcours.hub.withChaharit");
        if (objective.preset === "birkat-hamazon") return t("parcours.hub.afterMeal");
        if (objective.preset === "chema-al-hamita") return t("parcours.hub.beforeSleep");
        if (objective.preset === "limoud") return t("parcours.hub.studyMeta");
        return momentLabel(task.moment);
      case "cycle":
        return task.aliyot ? aliyotLabelOf(task.aliyot, day) : cycleReading(objective.cycle, day);
      case "text":
        return t("parcours.task.everyDay");
      default:
        return "";
    }
  }

  function title(task: Task, objective: Objective): string {
    if (objective.kind === "habit" && task.step) return t(`parcours.tefilot.${task.step}`);
    return objectiveTitle(objective);
  }

  /** Le moment d'une carte : « Ce soir », « Cette semaine », ou le repère d'une habitude. */
  function kicker(task: Task, objective: Objective): string {
    if (task.weekly) return t("parcours.kicker.weekly");
    const anchor =
      objective.kind === "habit" && !task.step
        ? habitAnchor(objective)
        : objective.kind === "program"
          ? (objective.anchor ?? null)
          : null;
    if (anchor) return t(`parcours.anchorKicker.${anchor}`);
    return t(`parcours.kicker.${task.moment}`);
  }

  /** Une tâche d'un jour, prête à montrer. */
  function taskView(task: Task, day: DayKey): TaskView {
    const data = store.data.value;
    const objective = data.objectives[task.objectiveId];
    return {
      key: `${day}:${task.id}`,
      task,
      objective,
      day,
      title: title(task, objective),
      meta: meta(task, objective, day),
      kicker: kicker(task, objective),
      route: route(task, objective, day),
      art: objectiveArt(objective, task.step),
      progress: taskProgress(data, task, day),
      skipped: isSkipped(data.days[day], task.id),
    };
  }

  /**
   * Le volume d'un objectif (docs/design.md, « One goal, one volume ») : sa
   * taille dit sa longueur (un traité seul, un petit livre ; plusieurs
   * sedarim, un volume épais ; tout le corpus, le plus gros), son titre ce
   * qu'on a pris, sur une ou deux lignes.
   */
  function volumeOf(objective: Objective): VolumeLook {
    const color = objectiveColor(objective);
    if (objective.kind !== "program") {
      return {
        color,
        format: objective.kind === "text" ? "small" : "regular",
        lines: [coverLabel(objective)],
        sub:
          objective.kind === "cycle"
            ? t(`parcours.cycles.${cycleKey(objective)}.sub`)
            : t("parcours.task.everyDay"),
      };
    }
    const refs = objective.parts.map(partRef).filter((ref): ref is PartRef => ref !== null);
    const sub = t(`parcours.corpus.${objective.corpus}`);
    if (refs.some((ref) => ref.kind === "all")) {
      return { color, format: "large", lines: [coverLabel(objective)], sub };
    }
    const names = refs.map((ref) => partName(ref, objective.corpus));
    if (names.length === 1) {
      return { color, format: refs[0].kind === "text" ? "small" : "regular", lines: names, sub };
    }
    const lines =
      names.length === 2
        ? names
        : [names[0], t("parcours.volume.others", { n: names.length - 1 }, names.length - 1)];
    return { color, format: "thick", lines, sub };
  }

  /** Un jour en clair, hébraïque puis civil : « 29 Elul 5787, 1 octobre 2027 ». */
  function dayLabel(day: DayKey): string {
    const date = localDayFrom(day) ?? new Date();
    date.setHours(12);
    const civil = dateTimeFormat(locale.value, {
      day: "numeric",
      month: "long",
      year: "numeric",
    }).format(date);
    return t("parcours.date.both", {
      hebrew: formatHebrewDate(new HDate(date), locale.value),
      civil,
    });
  }

  /**
   * Ce que chaque rythme demanderait pour lire `units` de `start` à `end` :
   * « 3 michnayot par jour, 12 min environ ». L'étape « pour quand » et les
   * réglages d'un programme le montrent sous chaque option.
   */
  function paceLabels(
    { corpus, texts }: Pick<ProgramObjective, "corpus" | "texts">,
    units: number,
    start: DayKey,
    end: DayKey,
  ): Record<Rhythm, string> {
    const unit = unitOf(corpus);
    const counted = countedIn(corpus, texts);
    const label = (rhythm: Rhythm): string => {
      const slots = Math.max(1, studySlots(rhythm, start, end, store.isRest.value).length);
      const per = Math.max(1, Math.ceil(units / slots));
      return t(`parcours.pace.${rhythm}`, {
        units: unitsLabel(counted, per),
        minutes: portionMinutes(unit, per),
      });
    };
    return { daily: label("daily"), weekdays: label("weekdays"), weekly: label("weekly") };
  }

  /** Les minutes d'une portion de programme, pour « 12 min environ ». */
  function portionTime(program: ProgramObjective, units: number): string {
    return t("parcours.portion.minutes", { n: portionMinutes(unitOf(program.corpus), units) });
  }

  return {
    unitsLabel,
    momentLabel,
    whenLabel,
    objectiveTitle,
    dailyName,
    tehilimCycleDay,
    objectiveColor,
    objectiveArt,
    coverLabel,
    taskView,
    readRoute,
    aheadRoute,
    nextPortionOf,
    rangeText,
    portionText,
    portionTime,
    dayLabel,
    volumeOf,
    paceLabels,
    cycleReading,
  };
}
