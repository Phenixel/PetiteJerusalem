/**
 * Native app: the page being left stays mounted while the view transition
 * runs (App.vue), and on a busy phone that can last a few frames longer than
 * the eye expects. The route has already changed by then, so a tap that lands
 * on the old page runs its handlers against the new route: a chapter tapped
 * in a text's list just after "back" asked the router for a reading page
 * with no text id ("Missing required param textId", PostHog, Android 4.2.0).
 *
 * The leaving page is only there to be seen: it takes no tap, no click and
 * no focus. `inert` covers focus and assistive technologies; pointer-events
 * covers the WebViews that predate `inert`.
 */
export function freezeLeavingPage(el: Element): void {
  // A view with several roots hands the Transition a text or comment node.
  if (!(el instanceof HTMLElement)) return;
  el.inert = true;
  el.style.pointerEvents = "none";
}
