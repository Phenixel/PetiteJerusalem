/**
 * Time zones as this engine knows them.
 *
 * A place carries the name of its zone, kept on the device for years, and
 * `Intl` throws on a name it does not know: every page that writes a time
 * then fails, with nothing the reader can do about it. A name can be unknown
 * because it is newer than the engine (an old web view, a place saved by a
 * version of the app that wrote « Europe/Kyiv », a backup brought back on an
 * older phone).
 */

/** The names of one same zone, the recent one and the one every engine keeps. */
const RENAMED: Record<string, string> = {
  "Europe/Kyiv": "Europe/Kiev",
  "America/Nuuk": "America/Godthab",
  "Pacific/Kanton": "Pacific/Enderbury",
};

const LAST_RESORT = "Europe/Paris";

function isKnown(tzid: string): boolean {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tzid });
    return true;
  } catch {
    return false;
  }
}

/** This zone under a name the engine knows, or null when it has none. */
export function knownTimeZone(tzid: string): string | null {
  if (isKnown(tzid)) return tzid;
  const former = RENAMED[tzid];
  return former && isKnown(former) ? former : null;
}

/** The zone of the device: the one its user reads the time in. */
export function deviceTimeZone(): string {
  // An engine that does not recognize the zone of the system can answer with
  // a name it then refuses ("Etc/Unknown").
  const tzid = Intl.DateTimeFormat().resolvedOptions().timeZone;
  return (tzid && knownTimeZone(tzid)) || LAST_RESORT;
}

/** Whether the device's clock shows the hour of this zone at that moment. */
export function isDeviceClock(tzid: string, at: Date): boolean {
  const clock = (timeZone: string) =>
    at.toLocaleString("en-US", { timeZone, dateStyle: "short", timeStyle: "short" });
  return clock(deviceTimeZone()) === clock(usableTimeZone(tzid));
}

/** A zone that can always be written in: its own, or else the device's. */
export function usableTimeZone(tzid: string): string {
  return knownTimeZone(tzid) ?? deviceTimeZone();
}
