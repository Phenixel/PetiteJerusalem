import { describe, expect, it } from "vitest";
import { withoutMaskedText } from "../services/analyticsService";

/**
 * A click on a participant's card, or on the name of a sick person, left with
 * its text although the replay masked it. The chains are written as posthog-js
 * writes them: the target first, its attributes sorted and glued together,
 * quotes escaped.
 */
const TARGET =
  'button.card:attr__aria-label="Voir Rahel bat Sarah"attr__class="card"nth-child="2"nth-of-type="1"text="Rahel \\"bat\\" Sarah"';
const MASKED = 'ul:attr__data-ph-mask=""nth-child="1"nth-of-type="1"';
const OPEN = 'ul:nth-child="1"nth-of-type="1"';

describe("the text of a click", () => {
  it("leaves nothing under a data-ph-mask, but still says what was touched", () => {
    const bag: Record<string, unknown> = {
      $el_text: 'Rahel "bat" Sarah',
      $elements_chain: `${TARGET};${MASKED}`,
    };
    withoutMaskedText(bag);
    expect(JSON.stringify(bag)).not.toMatch(/Rahel|Sarah/);
    expect(bag.$elements_chain).toBe(
      `button.card:attr__aria-label=""attr__class="card"nth-child="2"nth-of-type="1"text="";${MASKED}`,
    );
  });

  it("stays everywhere else", () => {
    const chain = `${TARGET};${OPEN}`;
    const bag: Record<string, unknown> = { $el_text: "Suivant", $elements_chain: chain };
    withoutMaskedText(bag);
    expect(bag).toEqual({ $el_text: "Suivant", $elements_chain: chain });
    const other = { reason: "x" };
    withoutMaskedText(other);
    expect(other).toEqual({ reason: "x" });
  });
});
