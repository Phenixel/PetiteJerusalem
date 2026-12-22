import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { layTextGradually, layTextNow } from "../composables/gradualLayout";

/** A long text laid out a slice at a time, from the top (docs/design.md). */
describe("a long text laid out gradually", () => {
  let frames = new Map<number, FrameRequestCallback>();
  let asked = 0;
  const next = () => {
    const due = [...frames.values()];
    frames.clear();
    due.forEach((frame) => frame(0));
  };
  const resting = (units: HTMLElement[]) =>
    units.filter((unit) => unit.style.getPropertyValue("content-visibility")).length;
  const text = (length: number) => {
    const units = Array.from({ length }, () => document.createElement("div"));
    document.body.replaceChildren(...units);
    return units;
  };

  beforeEach(() => {
    frames = new Map();
    vi.stubGlobal("CSS", { supports: () => true });
    vi.stubGlobal("requestAnimationFrame", (frame: FrameRequestCallback) => {
      frames.set(++asked, frame);
      return asked;
    });
    vi.stubGlobal("cancelAnimationFrame", (id: number) => frames.delete(id));
    vi.stubGlobal("scrollBy", vi.fn());
  });
  afterEach(() => {
    layTextNow();
    next();
    vi.unstubAllGlobals();
  });

  it("starts at rest and ends with nothing left of it", () => {
    const units = text(300);
    layTextGradually(units, () => 100, true);
    expect(resting(units)).toBe(300);
    next();
    expect(resting(units)).toBeLessThan(300);
    expect(units[0].getAttribute("style") ?? "").toBe("");
    for (let i = 0; i < 300 && frames.size; i++) next();
    expect(frames.size).toBe(0);
    expect(units.filter((unit) => unit.getAttribute("style"))).toHaveLength(0);
  });

  it("gives the whole text at once to who needs its places", () => {
    const units = text(300);
    layTextGradually(units, () => 100, true);
    layTextNow();
    expect(resting(units)).toBe(0);
    next();
    expect(frames.size).toBe(0);
  });

  it("keeps the heights of a page put in place in the same frame", () => {
    const units = text(300);
    // The study table gives the page back its place, then the translation that
    // has just come in starts being laid out.
    layTextNow();
    layTextGradually(units, () => 100, true);
    expect(resting(units)).toBe(0);
    next();
    layTextGradually(units, () => 100, true);
    expect(resting(units)).toBe(300);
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
