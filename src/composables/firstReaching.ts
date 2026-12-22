/** How many pieces of one line are looked at before the one found. */
const SAME_LINE = 4;

/**
 * The first of these elements, in the order of the page, whose bottom is at
 * `top` or under it. Asked while the page scrolls, on up to two thousand
 * passages: each is measured by halves rather than from the first one.
 *
 * It takes elements that go down the page one after the other, which every
 * form of a text does, to a few pixels: two pieces of one line of the Sefer
 * Torah, a word in larger letters. So the elements just before the one found
 * are asked too. An element that is not drawn (a folded part) has no place to
 * compare: the list is then read from its start.
 */
export function firstReaching(elements: ArrayLike<HTMLElement>, top: number): HTMLElement | null {
  let low = 0;
  let high = elements.length;
  while (low < high) {
    const middle = (low + high) >> 1;
    const box = elements[middle].getBoundingClientRect();
    if (!box.width && !box.height && !box.top) return fromTheStart(elements, top);
    if (box.bottom >= top) high = middle;
    else low = middle + 1;
  }
  for (let back = 1; back <= SAME_LINE && low - back >= 0; back++) {
    if (elements[low - back].getBoundingClientRect().bottom >= top) {
      low -= back;
      back = 0;
    }
  }
  return elements[low] ?? null;
}

function fromTheStart(elements: ArrayLike<HTMLElement>, top: number): HTMLElement | null {
  for (let i = 0; i < elements.length; i++) {
    if (elements[i].getBoundingClientRect().bottom >= top) return elements[i];
  }
  return null;
}
