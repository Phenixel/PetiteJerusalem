/**
 * A hover is the mouse's (docs/design.md, "A hover is the mouse's").
 *
 * On a touch screen a `:hover` style stays lit after the tap, until the next
 * touch elsewhere: the row looks selected when it is not. This PostCSS plugin
 * rewrites every `:hover` rule of our own styles at build time, so that no
 * component has to remember it:
 *
 *   .row:hover { background: tint }
 *
 * becomes
 *
 *   @media (hover: hover) { .row:hover  { background: tint } }
 *   @media (hover: none)  { .row:active { background: tint } }
 *
 * The mouse keeps its hover; the finger gets the same style for as long as it
 * presses, and it goes out when the finger lifts.
 *
 * Left alone:
 * - a rule already inside a `(hover: ...)` media query, or holding one (the
 *   form Tailwind gives its `hover:` utilities): someone has decided;
 * - `:not(:hover)`, which says the opposite of a hover;
 * - for the touch twin only, a hover that styles another element
 *   (`.card:hover .title`): pressing the card is not a reason to play what
 *   was meant for a pointer resting on it.
 */

const HOVER_MEDIA = /\(\s*(any-)?hover\s*:/;

/** True when `:hover` sits on the element the selector styles. */
export function hoverIsOnTarget(selector) {
  const after = selector.slice(selector.lastIndexOf(":hover") + ":hover".length);
  let depth = 0;
  for (const char of after) {
    if (char === "(" || char === "[") depth += 1;
    else if (char === ")" || char === "]") depth -= 1;
    else if (depth === 0 && /[\s>+~]/.test(char)) return false;
  }
  return true;
}

function isHoverMedia(node) {
  return node.type === "atrule" && node.name === "media" && HOVER_MEDIA.test(node.params);
}

function decided(rule) {
  for (let parent = rule.parent; parent; parent = parent.parent) {
    if (isHoverMedia(parent)) return true;
  }
  return rule.nodes.some(isHoverMedia);
}

export function hoverForMouse() {
  return {
    postcssPlugin: "pj-hover-for-mouse",
    Rule(rule, { AtRule }) {
      if (!rule.selector.includes(":hover") || decided(rule)) return;

      const hover = [];
      const rest = [];
      for (const selector of rule.selectors) {
        const isHover = selector.includes(":hover") && !selector.includes(":not(:hover");
        (isHover ? hover : rest).push(selector);
      }
      if (hover.length === 0) return;

      const forMouse = new AtRule({ name: "media", params: "(hover: hover)" });
      forMouse.append(rule.clone({ selectors: hover }));
      const added = [forMouse];

      const pressed = hover.filter(hoverIsOnTarget).map((s) => s.replaceAll(":hover", ":active"));
      if (pressed.length > 0) {
        const forFinger = new AtRule({ name: "media", params: "(hover: none)" });
        forFinger.append(rule.clone({ selectors: pressed }));
        added.push(forFinger);
      }

      rule.after(added);
      if (rest.length > 0) rule.selectors = rest;
      else rule.remove();
    },
  };
}
hoverForMouse.postcss = true;
