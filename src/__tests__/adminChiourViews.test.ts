import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * The views have one document for every lesson ever opened. The page of an
 * author with three lessons read them all.
 */

type Asked = { name: string; ids?: string[]; field?: string };
const fake = vi.hoisted(() => ({
  asked: [] as { name: string; ids?: string[] }[],
  lessons: [] as string[],
}));

vi.mock("../firebase/firestore", () => ({ db: {} }));
vi.mock("../firebase/storage", () => ({ storage: {} }));
vi.mock("../firebase/functions", () => ({ functions: {} }));
vi.mock("firebase/firestore", async (original) => ({
  ...(await original<typeof import("firebase/firestore")>()),
  collection: (_db: unknown, name: string): Asked => ({ name }),
  documentId: () => "id",
  where: (field: string, _op: string, value: unknown) => ({ field, value }),
  query: (from: Asked, { field, value }: { field: string; value: unknown }): Asked => ({
    ...from,
    ...(field === "id" ? { ids: value as string[] } : {}),
  }),
  getDocs: async ({ name, ids }: Asked) => {
    fake.asked.push({ name, ids });
    const snap = (id: string, data: object) => ({ id, data: () => data });
    if (name === "chiourim")
      return { docs: fake.lessons.map((id) => snap(id, { slug: id, name: id, views: 1 })) };
    if (name === "chiourViews")
      return { docs: (ids ?? fake.lessons).map((id) => snap(id, { views: 2 })) };
    return { docs: [] };
  },
}));

const lessons = (count: number) => Array.from({ length: count }, (_, i) => `cours-${i}`);
const views = () => fake.asked.filter(({ name }) => name === "chiourViews");

describe("the views in the back office", () => {
  beforeEach(() => {
    fake.asked = [];
  });

  it("are read for the lessons of the author shown, by batches Firestore takes", async () => {
    const { adminService } = await import("../services/adminService");
    fake.lessons = lessons(65);
    const list = await adminService.listChiourimOf("rav");
    // Those of the released apps, on the lesson, are added up.
    expect(list.map((c) => c.views)).toEqual(Array(65).fill(3));
    expect(views().map(({ ids }) => ids?.length)).toEqual([30, 30, 5]);
  });

  it("ask nothing for an author without lessons", async () => {
    const { adminService } = await import("../services/adminService");
    fake.lessons = [];
    expect(await adminService.listChiourimOf("rav")).toEqual([]);
    expect(views()).toEqual([]);
  });

  it("are read in one go for a list that holds nearly all of them", async () => {
    const { adminService } = await import("../services/adminService");
    fake.lessons = lessons(2_000);
    expect((await adminService.listAllChiourim())[0].views).toBe(3);
    expect(views()).toEqual([{ name: "chiourViews", ids: undefined }]);
  });
});
