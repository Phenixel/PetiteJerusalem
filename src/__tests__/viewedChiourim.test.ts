import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * The rules stop `viewedChiourim` at 1,000 lessons, and the catalog has twice
 * as many: past the bound, every new view was refused and lost.
 */
const { sdk } = vi.hoisted(() => ({
  sdk: {
    doc: vi.fn(() => "userPreferences/u"),
    getDoc: vi.fn(),
    setDoc: vi.fn(),
    arrayUnion: (slug: string) => ({ union: slug }),
  },
}));
vi.mock("../firebase/lazy", () => ({ loadFirestore: async () => ({ db: {}, sdk }) }));

import { MAX_VIEWED_CHIOURIM, userPreferencesService } from "../services/userPreferencesService";

const refused = Object.assign(new Error("refused"), { code: "permission-denied" });
const full = Array.from({ length: MAX_VIEWED_CHIOURIM }, (_, i) => `cours-${i}`);
const written = () => sdk.setDoc.mock.calls.map((call) => call[1] as { viewedChiourim: unknown });

beforeEach(() => vi.clearAllMocks());

describe("the lessons already seen", () => {
  it("are added one by one, without reading the list", async () => {
    sdk.setDoc.mockResolvedValue(undefined);
    await userPreferencesService.markChiourViewed("u", "nouveau");
    expect(written()).toEqual([{ viewedChiourim: { union: "nouveau" } }]);
    expect(sdk.getDoc).not.toHaveBeenCalled();
  });

  it("keep the latest 1,000 once the list is full", async () => {
    sdk.setDoc.mockRejectedValueOnce(refused).mockResolvedValueOnce(undefined);
    sdk.getDoc.mockResolvedValue({ data: () => ({ viewedChiourim: full }) });
    await userPreferencesService.markChiourViewed("u", "nouveau");
    const kept = written()[1].viewedChiourim as string[];
    expect(kept).toHaveLength(MAX_VIEWED_CHIOURIM);
    expect(kept[0]).toBe("cours-1");
    expect(kept.at(-1)).toBe("nouveau");
  });

  it("does not hide a refusal that has another cause", async () => {
    sdk.setDoc.mockRejectedValue(refused);
    sdk.getDoc.mockResolvedValue({ data: () => ({ viewedChiourim: ["un"] }) });
    await expect(userPreferencesService.markChiourViewed("u", "deux")).rejects.toBe(refused);
    expect(sdk.setDoc).toHaveBeenCalledTimes(1);
  });
});
