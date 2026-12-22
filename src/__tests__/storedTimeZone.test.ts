import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { formatZmanTime } from "../services/zmanimService";

/**
 * A place saved under a zone name the engine does not know: « Europe/Kyiv »,
 * written by published versions and refused by the engines older than
 * August 2022. Every page with a time failed until the city was picked again.
 */

vi.mock("../config/platform", () => ({ isNativeApp: false, appPlatform: "web" }));

const KEY = "pj_zmanim_place";
const kiev = { source: "city", latitude: 50.4547, longitude: 30.5238, city: "Kiev" };
const RealFormat = Intl.DateTimeFormat;

/**
 * An engine without these names, on a device in this zone. A plain function
 * and not a subclass: where `Temporal` is missing (Node 22), its polyfill
 * puts its own `Intl.DateTimeFormat`, whose `new` forgets the subclass.
 */
function engineWithout(unknown: string[], device: string) {
  function OldFormat(locale?: string | string[], options?: Intl.DateTimeFormatOptions) {
    if (options?.timeZone && unknown.includes(options.timeZone)) {
      throw new RangeError(`Invalid time zone specified: ${options.timeZone}`);
    }
    const format = new RealFormat(locale, options);
    const resolved = { ...format.resolvedOptions(), timeZone: options?.timeZone ?? device };
    return Object.defineProperty(format, "resolvedOptions", { value: () => resolved });
  }
  vi.stubGlobal("Intl", Object.create(Intl, { DateTimeFormat: { value: OldFormat } }));
}

async function openApp(stored: object) {
  localStorage.setItem(KEY, JSON.stringify(stored));
  vi.resetModules();
  const { useZmanimLocation } = await import("../composables/useZmanimLocation");
  return useZmanimLocation().place;
}
const saved = () => JSON.parse(localStorage.getItem(KEY)!);

beforeEach(() => localStorage.clear());
afterEach(() => vi.unstubAllGlobals());

describe("a place saved under a zone the engine does not know", () => {
  it("takes the other name of its zone, at once and for good, and keeps its city", async () => {
    engineWithout(["Europe/Kyiv"], "Europe/Paris");
    const place = await openApp({ ...kiev, tzid: "Europe/Kyiv" });
    expect(place.value).toMatchObject({ city: "Kiev", source: "city", tzid: "Europe/Kiev" });
    expect(saved()).toMatchObject({ city: "Kiev", latitude: 50.4547, tzid: "Europe/Kiev" });
    expect(() => formatZmanTime(new Date(), place.value.tzid, "fr")).not.toThrow();
  });

  it("without another name: the city finds its zone again in the catalog", async () => {
    engineWithout(["Europe/Nowhere"], "America/New_York");
    const place = await openApp({ ...kiev, tzid: "Europe/Nowhere" });
    // Until then the device's zone, which can be written, and is not saved.
    expect(place.value).toMatchObject({ city: "Kiev", tzid: "America/New_York" });
    expect(saved().tzid).toBe("Europe/Nowhere");
    await vi.waitFor(() => expect(place.value.tzid).toBe("Europe/Kiev"));
    expect(place.value.city).toBe("Kiev");
    expect(saved()).toMatchObject({ city: "Kiev", tzid: "Europe/Kiev" });
  });

  it("without another name: a position takes the zone of the device", async () => {
    engineWithout(["Europe/Nowhere"], "Europe/Rome");
    const nearby = { city: "Rome", country: "IT", km: 3 };
    const place = await openApp({
      source: "device",
      latitude: 41.9,
      longitude: 12.5,
      city: null,
      nearby,
      tzid: "Europe/Nowhere",
    });
    expect(place.value).toMatchObject({ source: "device", nearby, tzid: "Europe/Rome" });
    expect(saved().tzid).toBe("Europe/Rome");
  });

  it("changes nothing to a zone the engine knows", async () => {
    const place = await openApp({ ...kiev, tzid: "Europe/Kyiv" });
    expect(place.value.tzid).toBe("Europe/Kyiv");
    expect(saved().tzid).toBe("Europe/Kyiv");
  });

  it("never gives a new place a zone it cannot write in", async () => {
    engineWithout(["Etc/Unknown", "Europe/Kyiv"], "Etc/Unknown");
    vi.resetModules();
    const { deviceTimeZone } = await import("../services/zmanim/timeZone");
    const { placeFromCity } = await import("../services/zmanimService");
    expect(deviceTimeZone()).toBe("Europe/Paris");
    const city = { name: "Kiev", country: "UA", lat: 50.45, lon: 30.52, tz: "Europe/Kyiv" };
    expect(placeFromCity(city).tzid).toBe("Europe/Kiev");
  });
});
