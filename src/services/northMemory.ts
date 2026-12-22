/**
 * The north, kept from where the compass was right.
 *
 * Metal bends the compass: at a window, on a balcony of reinforced concrete,
 * it can be steady and thirty degrees off. The gyroscope is not bent, but
 * knows no north. So each reading of the north counts by how far off it may
 * be: a good one, taken a few steps away, is kept while the phone is carried
 * back to the window, and the worse ones there no longer pull it.
 *
 * What is kept ages: the gyroscope drifts by a degree or two a minute, and
 * the compass is heard again little by little.
 */
import { easeAngle } from "./moonFinder";

/** How far a reading as good as what is kept moves it: the needle trembles. */
const WEIGHT = 0.05;
/** Degrees per second: the drift of the gyroscope. */
const DRIFT = 2 / 60;
/** No compass is better than this, whatever it says. */
const BEST = 3;

export function northMemory() {
  let gap: number | null = null;
  let error = 180;
  let heardAt = 0;

  return {
    /** What to add to the followed alpha, null while no north has come. */
    gap: (): number | null => gap,
    /** How far off what is kept may be, in degrees on either side. */
    error: (): number => error,
    add(sample: number, sampleError: number, at: number): void {
      const heard = Math.max(BEST, sampleError);
      if (gap === null) {
        gap = sample;
        error = heard;
      } else {
        const held = Math.min(180, error + (Math.max(0, at - heardAt) / 1000) * DRIFT);
        gap = easeAngle(gap, sample, WEIGHT * Math.min(1, (held / heard) ** 4));
        error = heard < held ? held + (heard - held) * WEIGHT : held;
      }
      heardAt = at;
    },
  };
}
