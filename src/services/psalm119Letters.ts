/**
 * Psalm 119 read by the letters of a name.
 *
 * The psalm is an acrostic: twenty-two stanzas of eight verses, one per
 * letter of the alphabet, in order (see acrosticheBlocks in textService). For
 * a deceased person one reads the stanzas of the letters of their name, then
 * those of נשמה (the soul); for a sick person, those of the name, then those
 * of קרע שטן. This module turns a name into the stanzas to read.
 *
 * Nothing leaves the device: the name is typed on the page and stays there.
 */

/** The twenty-two letters, in the order of the stanzas of psalm 119. */
export const ALEPH_BET = [..."אבגדהוזחטיכלמנסעפצקרשת"] as const;

/** A final letter reads as its ordinary form: ם opens no stanza, מ does. */
const FINAL_FORMS: Record<string, string> = { ך: "כ", ם: "מ", ן: "נ", ף: "פ", ץ: "צ" };

/**
 * The letters of a Hebrew text, in order: final forms brought back to their
 * ordinary form, vowels, cantillation, spaces and anything that is not a
 * Hebrew letter left out.
 */
export function hebrewLetters(text: string): string[] {
  return [...text]
    .map((char) => FINAL_FORMS[char] ?? char)
    .filter((char) => (ALEPH_BET as readonly string[]).includes(char));
}

/** One stanza to read: its letter, its rank among the 22 (from 0), and what it spells. */
export interface Psalm119Stanza {
  letter: string;
  index: number;
  /** `name` for a letter of the name, `suffix` for one of נשמה or קרע שטן. */
  part: "name" | "suffix";
}

/**
 * The stanzas to read for a name, then for the suffix, in that order. A
 * letter that comes back is read again: each letter of the name has its
 * stanza.
 */
export function stanzasFor(name: string, suffix: string): Psalm119Stanza[] {
  const stanza = (part: Psalm119Stanza["part"]) => (letter: string) => ({
    letter,
    index: (ALEPH_BET as readonly string[]).indexOf(letter),
    part,
  });
  return [
    ...hebrewLetters(name).map(stanza("name")),
    ...hebrewLetters(suffix).map(stanza("suffix")),
  ];
}
