import { describe, expect, it } from "vitest";
import { HDate, months } from "@hebcal/core";
import {
  currentFeast,
  hanoukaNight,
  isSlihotMorning,
  sidourMoment,
  tefilaAdditions,
} from "../services/sidourMoment";
import { DEFAULT_PLACE, placeDayKey, type ZmanimPlace } from "../services/zmanimService";
import { orderTools, SIDOUR_TOOLS } from "../content/sidourTools";
import fr from "../locales/fr";
import en from "../locales/en";
import he from "../locales/he";

/**
 * What the Sidour page puts at the top: one card, only what is said now (the
 * service whose time it is, with what the day adds to it; the 'Hanouka
 * lighting in the evening; the Sli'hot from 'hatsot until sunrise; the moon
 * on the nights it is blessed; the holiday's text between two services; the
 * bedtime Chema once Arvit is said), nothing when nothing is said now; at
 * most one line below, on an occasion's evening (the service, havdala); and
 * the order of the tools, the one of the moment first. Les heures sont celles de Paris
 * (le lieu par défaut), écrites avec leur décalage pour ne pas dépendre du
 * fuseau de la machine de test.
 */
const at = (iso: string) => new Date(iso);

const JERUSALEM: ZmanimPlace = {
  source: "city",
  latitude: 31.769,
  longitude: 35.2163,
  tzid: "Asia/Jerusalem",
  city: "Jérusalem",
};

describe("la carte du moment", () => {
  it("un matin de Roch 'Hodech : Cha'harit, avec Ya'alé véyavo, le Hallel et Moussaf", () => {
    // Lundi 12 octobre 2026, 1er 'Hechvan 5787.
    const { hero } = sidourMoment(DEFAULT_PLACE, at("2026-10-12T09:40:00+02:00"));
    expect(hero?.kind).toBe("tefila");
    expect(hero?.tefila).toBe("chaharit");
    expect(hero?.day).toBe("roshHodech");
    expect(hero?.additions.map((a) => a.key)).toEqual(["yaaleVeyavo", "hallel", "moussaf"]);
    expect(hero?.end && hero.end.getTime()).toBeGreaterThan(
      at("2026-10-12T13:00:00+02:00").getTime(),
    );
  });

  it("between 'hatsot and min'ha guedola: no card, Min'ha is not said yet", () => {
    const { hero, extra } = sidourMoment(DEFAULT_PLACE, at("2026-10-12T13:50:00+02:00"));
    expect(hero).toBeNull();
    expect(extra).toBeNull();
  });

  it("le soir : Arvit seul, le Chema du coucher reste dans la liste", () => {
    const { hero, extra } = sidourMoment(DEFAULT_PLACE, at("2026-10-12T22:30:00+02:00"));
    expect(hero?.tefila).toBe("arvit");
    expect(hero?.day).toBeNull();
    expect(extra).toBeNull();
  });

  it("à la sortie du Chabbat : Arvit avec Ata 'honantanou, et la havdala", () => {
    // Samedi 17 octobre 2026, au soir.
    const { hero, extra } = sidourMoment(DEFAULT_PLACE, at("2026-10-17T20:30:00+02:00"));
    expect(hero?.tefila).toBe("arvit");
    expect(hero?.day).toBe("motsaeChabbat");
    expect(hero?.additions.map((a) => a.key)).toContain("ataHonantanou");
    expect(extra?.key).toBe("havdala");
  });

  it("un soir de 'Hanouka : l'allumage passe devant Arvit, qui suit", () => {
    // Tuesday 8 December 2026: the fifth evening. Between sunset (16:54) and
    // nightfall (17:38:15 at 7.083°, so 17:39), the lighting has not come yet.
    const dusk = sidourMoment(DEFAULT_PLACE, at("2026-12-08T17:30:00+01:00"));
    expect(dusk.hero?.kind).not.toBe("hanouka");
    // From nightfall (tseit hakokhavim), the lighting leads, Arvit after it.
    const night = sidourMoment(DEFAULT_PLACE, at("2026-12-08T17:40:00+01:00"));
    expect(night.hero?.kind).toBe("hanouka");
    expect(night.hero?.night).toBe(5);
    expect(night.feast).toBe("hanouka");
    expect(night.extra).toMatchObject({ key: "tefila", tefila: "arvit" });
  });

  it("le vendredi de 'Hanouka : allumer avant le Chabbat", () => {
    // Vendredi 4 décembre 2026, en fin d'après-midi : le premier soir.
    const { hero } = sidourMoment(DEFAULT_PLACE, at("2026-12-04T16:20:00+01:00"));
    expect(hero?.kind).toBe("hanouka");
    expect(hero?.night).toBe(1);
    expect(hero?.beforeShabbat).toBeInstanceOf(Date);
  });

  it("le soir de Chabbat 'Hanouka n'annonce pas d'allumage", () => {
    const { hero } = sidourMoment(DEFAULT_PLACE, at("2026-12-04T19:00:00+01:00"));
    expect(hero?.kind).not.toBe("hanouka");
  });

  it("une nuit d'Eloul, après 'hatsot : les Sli'hot, without Cha'harit not yet open", () => {
    // Lundi 7 septembre 2026, 25 Eloul 5786, avant l'aube.
    const moment = sidourMoment(DEFAULT_PLACE, at("2026-09-07T05:30:00+02:00"));
    expect(moment.hero?.kind).toBe("slihot");
    expect(moment.hero?.day).toBe("eloul");
    // Arvit se dit encore jusqu'à l'aube : elle est la ligne dessous.
    expect(moment.extra?.tefila).toBe("arvit");
    expect(moment.feast).toBe("tichri");
    const said = sidourMoment(DEFAULT_PLACE, at("2026-09-07T05:30:00+02:00"), {
      office: () => true,
    });
    expect(said.hero?.kind).toBe("slihot");
    expect(said.extra).toBeNull();
  });

  it("le soir, en Eloul : Arvit seul, les Sli'hot sont en tête de la liste", () => {
    const { hero, extra } = sidourMoment(DEFAULT_PLACE, at("2026-09-06T21:30:00+02:00"));
    expect(hero?.tefila).toBe("arvit");
    expect(extra).toBeNull();
  });

  it("on the nights of the moon, Arvit first, the moon on its line below", () => {
    // Tuesday 20 October 2026, 10 'Hechvan: the moon is a little over nine days old.
    const moment = sidourMoment(DEFAULT_PLACE, at("2026-10-20T21:00:00+02:00"));
    expect(moment.hero).toMatchObject({ kind: "tefila", tefila: "arvit" });
    expect(moment.moon).not.toBeNull();
    expect(moment.moon?.until.getDate()).toBe(15);
    expect(moment.moon?.moonAge).toBeGreaterThan(9);
    expect(moment.moon?.moonAge).toBeLessThan(10);
  });

  it("the moon is put forward only once it can be said: not by day", () => {
    // Wednesday 21 October 2026, 10 a.m.: Cha'harit, and no moon yet.
    const moment = sidourMoment(DEFAULT_PLACE, at("2026-10-21T10:00:00+02:00"));
    expect(moment.hero?.tefila).toBe("chaharit");
    expect(moment.moon).toBeNull();
    // At sunset, before nightfall, not yet either; at nightfall, its line.
    expect(sidourMoment(DEFAULT_PLACE, at("2026-10-21T18:45:00+02:00")).moon).toBeNull();
    expect(sidourMoment(DEFAULT_PLACE, at("2026-10-21T20:15:00+02:00")).moon).not.toBeNull();
  });

  it("havdala made: its line gives way", () => {
    const made = sidourMoment(DEFAULT_PLACE, at("2026-10-24T21:00:00+02:00"), {
      havdala: () => true,
    });
    expect(made.extra).toBeNull();
    expect(made.moon).not.toBeNull();
  });

  it("un motsaé Chabbat de la lune : Arvit, la havdala, et la lune dessous", () => {
    // Samedi 24 octobre 2026, 14 'Hechvan.
    const moment = sidourMoment(DEFAULT_PLACE, at("2026-10-24T21:00:00+02:00"));
    expect(moment.hero?.tefila).toBe("arvit");
    expect(moment.extra?.key).toBe("havdala");
    expect(moment.moon).not.toBeNull();
  });

  it("Arvit until dawn, past 'hatsot too; the moon once it is said", () => {
    // 20 October 2026, 1:45 a.m. the next night: past 'hatsot, before dawn.
    const late = at("2026-10-21T01:45:00+02:00");
    const moment = sidourMoment(DEFAULT_PLACE, late);
    expect(moment.hero?.tefila).toBe("arvit");
    expect(moment.moon).not.toBeNull();
    expect(sidourMoment(DEFAULT_PLACE, late, { office: () => true }).hero?.kind).toBe("halevana");
  });

  it("pas de lune avant la nuit : Min'ha, puis Arvit qui vient", () => {
    expect(sidourMoment(DEFAULT_PLACE, at("2026-10-20T15:00:00+02:00")).hero?.kind).toBe("tefila");
  });

  it("à Souccot, l'office seul en tête : le loulav et les Hochanot sont juste dessous", () => {
    // Lundi 28 septembre 2026, 'Hol hamoed.
    const moment = sidourMoment(DEFAULT_PLACE, at("2026-09-28T10:00:00+02:00"));
    expect(moment.hero?.tefila).toBe("chaharit");
    expect(moment.extra).toBeNull();
    expect(moment.feast).toBe("souccot");
  });

  it("between two services, the holiday takes the card if its text is said now", () => {
    // Souccot, entre 'hatsot et min'ha guedola : le loulav, jusqu'à la chkia.
    const souccot = sidourMoment(DEFAULT_PLACE, at("2026-09-28T13:50:00+02:00")).hero;
    expect(souccot).toMatchObject({
      kind: "feast",
      feast: "souccot",
      text: "moadim/netilat-loulav",
    });
    expect(souccot?.end).toBeInstanceOf(Date);
    // 'Hanouka, at the same time of day: tonight's lighting is not said now.
    expect(sidourMoment(DEFAULT_PLACE, at("2026-12-08T12:50:00+01:00")).hero).toBeNull();
  });

  it("jamais plus d'une ligne sous la carte, et seulement sous une occasion", () => {
    for (const iso of [
      "2026-10-12T09:40:00+02:00",
      "2026-10-12T13:50:00+02:00",
      "2026-09-28T13:50:00+02:00",
      "2026-12-08T12:50:00+01:00",
    ]) {
      expect({ iso, extra: sidourMoment(DEFAULT_PLACE, at(iso)).extra }).toEqual({
        iso,
        extra: null,
      });
    }
  });
});

describe("a service already said gives way", () => {
  const said = (...tefilot: string[]) => ({
    office: (window: { tefila: string }) => tefilot.includes(window.tefila),
  });

  it("Cha'harit said: no card, Min'ha is not said yet", () => {
    // Monday 12 October 2026, Rosh 'Hodech, 9:40 a.m.
    const { hero } = sidourMoment(DEFAULT_PLACE, at("2026-10-12T09:40:00+02:00"), said("chaharit"));
    expect(hero).toBeNull();
  });

  it("Arvit said on an ordinary evening: the bedtime Chema, not tomorrow's Cha'harit", () => {
    const { hero, extra } = sidourMoment(
      DEFAULT_PLACE,
      at("2026-10-12T22:30:00+02:00"),
      said("arvit"),
    );
    expect(hero).toMatchObject({ kind: "chema", text: "sidour/chema-al-hamita" });
    expect(hero?.evening && placeDayKey(DEFAULT_PLACE, hero.evening)).toBe("2026-10-12");
    expect(extra).toBeNull();
  });

  it("Arvit said on a night of the moon: the moon takes the card, without the Arvit line", () => {
    const moment = sidourMoment(DEFAULT_PLACE, at("2026-10-20T21:00:00+02:00"), said("arvit"));
    expect(moment.hero?.kind).toBe("halevana");
    expect(moment.extra).toBeNull();
    // Still given: the home deck reads it (the Sidour page shows no line then).
    expect(moment.moon).not.toBeNull();
  });

  it("Arvit said at the end of Chabbat: havdala keeps its line", () => {
    // Saturday 17 October 2026, in the evening: no moon yet that week.
    const moment = sidourMoment(DEFAULT_PLACE, at("2026-10-17T20:30:00+02:00"), said("arvit"));
    expect(moment.hero?.kind).toBe("chema");
    expect(moment.extra?.key).toBe("havdala");
  });

  it("the moon already blessed: neither card nor line, the rest of the month", () => {
    const blessed = { office: () => true, moon: () => true };
    const night = sidourMoment(DEFAULT_PLACE, at("2026-10-20T21:00:00+02:00"), blessed);
    expect(night.hero?.kind).not.toBe("halevana");
    expect(night.moon).toBeNull();
    const day = sidourMoment(DEFAULT_PLACE, at("2026-10-21T10:00:00+02:00"), { moon: () => true });
    expect(day.moon).toBeNull();
  });
});

describe("only what is said now", () => {
  const eveningDay = (hero: { evening?: Date } | null) =>
    hero?.evening ? placeDayKey(DEFAULT_PLACE, hero.evening) : null;
  const all = { office: () => true, moon: () => true, havdala: () => true, chema: () => true };

  it("Arvit and the bedtime Chema said: nothing to say now, no card", () => {
    const moment = sidourMoment(DEFAULT_PLACE, at("2026-10-12T22:30:00+02:00"), all);
    expect(moment.hero).toBeNull();
    expect(moment.extra).toBeNull();
  });

  it("on a night of the moon: Arvit, the moon, then the bedtime Chema", () => {
    const night = at("2026-10-20T21:00:00+02:00");
    expect(sidourMoment(DEFAULT_PLACE, night, { office: () => true }).hero?.kind).toBe("halevana");
    const blessed = { office: () => true, moon: () => true };
    expect(sidourMoment(DEFAULT_PLACE, night, blessed).hero?.kind).toBe("chema");
  });

  it("the bedtime Chema until dawn, for the evening before past midnight", () => {
    // Monday 12 October 2026, Arvit said; 'hatsot of the night at 1:38.
    const arvit = { office: () => true };
    const evening = sidourMoment(DEFAULT_PLACE, at("2026-10-12T23:30:00+02:00"), arvit).hero;
    expect(evening?.kind).toBe("chema");
    expect(eveningDay(evening)).toBe("2026-10-12");
    // Past midnight, Tuesday on the calendar: still Monday evening's.
    const late = sidourMoment(DEFAULT_PLACE, at("2026-10-13T01:00:00+02:00"), arvit).hero;
    expect(late?.kind).toBe("chema");
    expect(eveningDay(late)).toBe("2026-10-12");
    // Said at 23:30: not offered again at 0:30.
    const said = sidourMoment(DEFAULT_PLACE, at("2026-10-13T00:30:00+02:00"), {
      ...arvit,
      chema: (day) => placeDayKey(DEFAULT_PLACE, day) === "2026-10-12",
    });
    expect(said.hero).toBeNull();
    // Past 'hatsot, before dawn (about 6:37): still Monday evening's.
    const small = sidourMoment(DEFAULT_PLACE, at("2026-10-13T03:00:00+02:00"), arvit).hero;
    expect(small?.kind).toBe("chema");
    expect(eveningDay(small)).toBe("2026-10-12");
    // Past dawn: gone, until Tuesday's nightfall.
    expect(sidourMoment(DEFAULT_PLACE, at("2026-10-13T06:45:00+02:00"), arvit).hero).toBeNull();
    const tuesday = sidourMoment(DEFAULT_PLACE, at("2026-10-13T23:00:00+02:00"), arvit).hero;
    expect(eveningDay(tuesday)).toBe("2026-10-13");
  });

  it("between dawn and misheyakir: no card, Cha'harit is not said yet", () => {
    expect(sidourMoment(DEFAULT_PLACE, at("2026-10-13T06:45:00+02:00")).hero).toBeNull();
  });

  it("between sunset and nightfall: no card, Arvit is not said yet", () => {
    expect(sidourMoment(DEFAULT_PLACE, at("2026-10-13T19:30:00+02:00")).hero).toBeNull();
  });
});

describe("les bords de la nuit et des fêtes", () => {
  it("la lune s'efface à l'instant où le délai se ferme, même au milieu de la nuit", () => {
    // Nuit du 25 au 26 octobre 2026, la dernière : le délai se ferme vers 2 h 44.
    const arvit = { office: () => true };
    expect(sidourMoment(DEFAULT_PLACE, at("2026-10-26T02:30:00+01:00"), arvit).hero?.kind).toBe(
      "halevana",
    );
    const after = sidourMoment(DEFAULT_PLACE, at("2026-10-26T03:04:00+01:00"), arvit);
    expect(after.hero?.kind).not.toBe("halevana");
    expect(after.moon).toBeNull();
  });

  it("'Hanouka n'annonce pas un allumage déjà passé, ni un allumage pendant le Chabbat", () => {
    // Vendredi 4 décembre 2026, après la chkia : le Chabbat est entré.
    const friday = sidourMoment(DEFAULT_PLACE, at("2026-12-04T17:10:00+01:00")).hero;
    expect(friday?.kind).not.toBe("feast");
    // Jérusalem, 8 décembre 2026, passé 'hatsot : la cinquième bougie a été allumée.
    const late = sidourMoment(JERUSALEM, at("2026-12-08T23:45:00+02:00")).hero;
    expect(late?.kind).not.toBe("feast");
  });

  it("l'allumage et la havdala tiennent jusqu'à 'hatsot, passé minuit", () => {
    // Nuit du 8 au 9 décembre 2026 : 'hatsot vers 0 h 43.
    expect(sidourMoment(DEFAULT_PLACE, at("2026-12-09T00:10:00+01:00")).hero?.kind).toBe("hanouka");
    // Motsaé Chabbat du 18 juillet 2026 : 'hatsot vers 1 h 58.
    expect(sidourMoment(DEFAULT_PLACE, at("2026-07-19T00:30:00+02:00")).extra?.key).toBe("havdala");
  });

  it("quand le 9 Av reporté entre à la sortie du Chabbat, la havdala attend la fin du jeûne", () => {
    // Samedi 21 juillet 2029, 9 Av : le jeûne est reporté au dimanche.
    expect(sidourMoment(DEFAULT_PLACE, at("2029-07-21T22:45:00+02:00")).extra?.key).not.toBe(
      "havdala",
    );
    expect(sidourMoment(DEFAULT_PLACE, at("2029-07-22T23:00:00+02:00")).extra?.key).toBe("havdala");
  });

  it("le loulav prend la carte les jours de Yom Tov de Souccot aussi", () => {
    // Dimanche 27 septembre 2026, 16 Tichri, Yom Tov en diaspora.
    expect(sidourMoment(DEFAULT_PLACE, at("2026-09-27T13:55:00+02:00")).hero).toMatchObject({
      kind: "feast",
      feast: "souccot",
      text: "moadim/netilat-loulav",
    });
  });

  it("le vendredi 24 Kislev, l'allumage fait déjà remonter les textes de 'Hanouka", () => {
    const moment = sidourMoment(DEFAULT_PLACE, at("2026-12-04T16:20:00+01:00"));
    expect(moment.hero?.kind).toBe("hanouka");
    expect(moment.feast).toBe("hanouka");
  });
});

describe("ce que le jour ajoute à un office", () => {
  const hd = new HDate(1, months.CHESHVAN, 5787);
  const keys = (tefila: "chaharit" | "minha" | "arvit", occasions: string[]) =>
    tefilaAdditions(tefila, new Set(occasions), hd).map((a) => a.key);

  it("Ya'alé véyavo aux jours de moed, jamais un Yom Tov", () => {
    expect(keys("minha", ["moed", "rosh-chodesh"])).toEqual(["yaaleVeyavo"]);
    expect(keys("minha", ["moed", "yom-tov"])).toEqual([]);
  });

  it("le Hallel et Moussaf ne vont qu'à Cha'harit", () => {
    expect(keys("chaharit", ["hallel", "moussaf"])).toEqual(["hallel", "moussaf"]);
    expect(keys("minha", ["hallel", "moussaf"])).toEqual([]);
  });

  it("'Anénou un jour de jeûne, à Cha'harit et à Min'ha", () => {
    expect(keys("chaharit", ["taanit"])).toEqual(["anenou"]);
    expect(keys("minha", ["taanit"])).toEqual(["anenou"]);
    expect(keys("arvit", ["taanit"])).toEqual([]);
  });

  it("le compte du 'Omer à Arvit", () => {
    const omer = new HDate(20, months.NISAN, 5787);
    expect(tefilaAdditions("arvit", new Set(), omer)).toEqual([{ key: "omer", n: 5 }]);
  });
});

describe("le calendrier du Sidour", () => {
  it("les textes d'une fête remontent le temps de la fête", () => {
    expect(currentFeast(new HDate(1, months.ELUL, 5786))).toBe("tichri");
    expect(currentFeast(new HDate(10, months.TISHREI, 5787))).toBe("tichri");
    expect(currentFeast(new HDate(15, months.TISHREI, 5787))).toBe("souccot");
    expect(currentFeast(new HDate(23, months.TISHREI, 5787))).toBe("souccot");
    // En Terre d'Israël, Sim'hat Torah tombe le 22 : le 23, la fête est finie.
    expect(currentFeast(new HDate(22, months.TISHREI, 5787), true)).toBe("souccot");
    expect(currentFeast(new HDate(23, months.TISHREI, 5787), true)).toBeNull();
    expect(currentFeast(new HDate(25, months.KISLEV, 5787))).toBe("hanouka");
    expect(currentFeast(new HDate(2, months.TEVET, 5787))).toBe("hanouka");
    expect(currentFeast(new HDate(1, months.CHESHVAN, 5787))).toBeNull();
  });

  it("compte les soirs de 'Hanouka", () => {
    expect(hanoukaNight(new HDate(25, months.KISLEV, 5787))).toBe(1);
    expect(hanoukaNight(new HDate(24, months.KISLEV, 5787))).toBeNull();
  });

  it("les matins des Sli'hot : Eloul et les jours de techouva, ni Roch Hachana ni Chabbat", () => {
    expect(isSlihotMorning(new HDate(3, months.ELUL, 5786))).toBe(true); // un dimanche
    expect(isSlihotMorning(new HDate(1, months.TISHREI, 5787))).toBe(false);
    expect(isSlihotMorning(new HDate(9, months.TISHREI, 5787))).toBe(true);
    expect(isSlihotMorning(new HDate(10, months.TISHREI, 5787))).toBe(false);
    const shabbat = new HDate(new Date(2026, 8, 5, 12)); // samedi 5 septembre 2026
    expect(shabbat.getDay()).toBe(6);
    expect(isSlihotMorning(shabbat)).toBe(false);
  });
});

describe("les outils du moment", () => {
  const tools = (iso: string) => sidourMoment(DEFAULT_PLACE, at(iso)).tools;

  it("un matin de semaine, le miroir des téfilines passe devant la boussole", () => {
    // Mardi 13 octobre 2026 : Cha'harit s'ouvre à 7 h 03 (misheyakir).
    expect(tools("2026-10-13T08:00:00+02:00")).toEqual(["tefilin", "kotel", "moon"]);
    // Dans l'heure qui précède : on pose les téfilines avant l'office.
    expect(tools("2026-10-13T06:30:00+02:00")).toEqual(["tefilin", "kotel", "moon"]);
  });

  it("le reste du temps, la boussole du Kotel tient la tête", () => {
    expect(tools("2026-10-13T03:00:00+02:00")).toEqual(["kotel", "tefilin", "moon"]);
    expect(tools("2026-10-13T13:50:00+02:00")).toEqual(["kotel", "tefilin", "moon"]);
  });

  it("pas de miroir devant les matins sans téfilines : Chabbat, 'Hol hamoed, 9 Av", () => {
    expect(tools("2026-10-17T09:00:00+02:00")).toEqual(["kotel", "tefilin", "moon"]); // Chabbat
    expect(tools("2026-09-28T10:00:00+02:00")).toEqual(["naanouim", "kotel", "tefilin", "moon"]); // 'Hol hamoed
    expect(tools("2027-08-12T08:00:00+02:00")).toEqual(["kotel", "tefilin", "moon"]); // 9 Av 5787
  });

  it("les six côtés du na'anou'a, le temps de Souccot, devant le jour où l'on prend le loulav", () => {
    // Lundi 28 septembre 2026, 'Hol hamoed ; vendredi 2 octobre, Hochana Rabba.
    expect(tools("2026-09-28T10:00:00+02:00")).toEqual(["naanouim", "kotel", "tefilin", "moon"]);
    expect(tools("2026-10-02T11:00:00+02:00")).toEqual(["naanouim", "kotel", "tefilin", "moon"]);
    // Le soir où la fête entre, et le Chabbat où on ne prend pas le loulav :
    // de saison, mais pas devant.
    // (That evening, 15 Tichri, is also a night of the moon: the finder
    // comes second, see « Trouver la lune » below.)
    expect(tools("2026-09-25T20:30:00+02:00")).toEqual(["kotel", "moon", "tefilin", "naanouim"]);
    expect(tools("2026-09-26T11:00:00+02:00")).toEqual(["kotel", "tefilin", "naanouim", "moon"]);
    // Chemini Atseret, dès son entrée le soir de Hochana Rabba, et le reste
    // de l'année : plus de na'anou'a.
    expect(tools("2026-10-02T21:00:00+02:00")).not.toContain("naanouim");
    expect(tools("2026-10-03T11:00:00+02:00")).not.toContain("naanouim");
    expect(tools("2026-10-13T08:00:00+02:00")).not.toContain("naanouim");
  });

  it("« Trouver la lune », second on the nights of Birkat halevana, last otherwise", () => {
    // Tuesday 20 October 2026, 10 'Hechvan, at night: the moon is owed, it
    // comes right behind the compass.
    expect(tools("2026-10-20T21:00:00+02:00")).toEqual(["kotel", "moon", "tefilin"]);
    // Blessed already: back at the end.
    const blessed = sidourMoment(DEFAULT_PLACE, at("2026-10-20T21:00:00+02:00"), {
      moon: () => true,
    }).tools;
    expect(blessed).toEqual(["kotel", "tefilin", "moon"]);
    // By day, and on nights outside the period: at the end, behind the rest.
    expect(tools("2026-10-21T10:00:00+02:00")).toEqual(["tefilin", "kotel", "moon"]);
    expect(tools("2026-10-13T03:00:00+02:00")).toEqual(["kotel", "tefilin", "moon"]);
  });
});

describe("la rangée d'outils", () => {
  it("met les outils du moment devant, sans doublon, et laisse un outil hors saison dehors", () => {
    expect(orderTools([], new Set())).toEqual(["kotel", "tefilin", "moon"]);
    expect(orderTools(["tefilin", "tefilin"], new Set())).toEqual(["tefilin", "kotel", "moon"]);
    expect(orderTools(["naanouim"], new Set())).toEqual(["kotel", "tefilin", "moon"]);
    expect(orderTools(["naanouim"], new Set(["naanouim"]))).toEqual([
      "naanouim",
      "kotel",
      "tefilin",
      "moon",
    ]);
  });

  it("chaque outil a son nom dans les trois langues", () => {
    for (const tool of SIDOUR_TOOLS) {
      for (const messages of [fr, en, he]) {
        const value = tool.labelKey
          .split(".")
          .reduce<unknown>((node, key) => (node as Record<string, unknown>)?.[key], messages);
        expect(typeof value, `${tool.labelKey}`).toBe("string");
      }
    }
  });
});
