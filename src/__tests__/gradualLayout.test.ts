import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { layTextGradually, layTextNow } from "../composables/gradualLayout";

/** A long text laid out a slice at a time, from the top (docs/design.md). */
describe("a long text laid out gradually", () => {
  let frames: FrameRequestCallback[] = [];
  const next = () => frames.splice(0).forEach((frame) => frame(0));
  const resting = (units: HTMLElement[]) =>
    units.filter((unit) => unit.style.getPropertyValue("content-visibility")).length;
  const text = (length: number) => {
    const units = Array.from({ length }, () => document.createElement("div"));
    document.body.replaceChildren(...units);
    return units;
  };

  beforeEach(() => {
    frames = [];
    vi.stubGlobal("CSS", { supports: () => true });
    vi.stubGlobal("requestAnimationFrame", (f: FrameRequestCallback) => frames.push(f));
    vi.stubGlobal("cancelAnimationFrame", () => (frames = []));
    vi.stubGlobal("scrollBy", vi.fn());
  });
  afterEach(() => {
    layTextNow();
    vi.unstubAllGlobals();
  });

  it("starts at rest and ends with nothing left of it", () => {
    const units = text(300);
    layTextGradually(units, () => 100, true);
    expect(resting(units)).toBe(300);
    next();
    expect(resting(units)).toBeLessThan(300);
    expect(units[0].getAttribute("style") ?? "").toBe("");
    for (let i = 0; i < 300 && frames.length; i++) next();
    expect(frames).toHaveLength(0);
    expect(units.filter((unit) => unit.getAttribute("style"))).toHaveLength(0);
  });

  it("gives the whole text at once to who needs its places", () => {
    const units = text(300);
    layTextGradually(units, () => 100, true);
    layTextNow();
    expect(resting(units)).toBe(0);
    expect(frames).toHaveLength(0);
  });

  it("leaves alone a short text, one read from its middle, and an old browser", () => {
    const short = text(20);
    layTextGradually(short, () => 100, true);
    expect(resting(short)).toBe(0);
    const units = text(300);
    layTextGradually(units, () => 100, false);
    expect(resting(units)).toBe(0);
    vi.stubGlobal("CSS", { supports: () => false });
    layTextGradually(units, () => 100, true);
    expect(resting(units)).toBe(0);
  });
});
