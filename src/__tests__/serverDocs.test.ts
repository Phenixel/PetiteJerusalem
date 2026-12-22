import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Without a network Firestore answers a list from its own cache, and does not
 * fail: the one lesson opened yesterday passed for the whole catalog, and an
 * author whose lessons could not be read for an author without any.
 */
const fake = vi.hoisted(() => ({ getDocs: vi.fn() }));
vi.mock("../firebase/firestore", () => ({ db: {} }));
vi.mock("firebase/firestore", async (original) => ({
  ...(await original<typeof import("firebase/firestore")>()),
  collection: (_db: unknown, name: string) => name,
  query: (base: unknown) => base,
  where: () => null,
  getDocs: fake.getDocs,
}));

const one = { id: "un", data: () => ({ slug: "un", name: "Un", published: true }) };
const answer = (docs: unknown[], fromCache: boolean) => ({ docs, metadata: { fromCache } });

beforeEach(() => fake.getDocs.mockReset());

describe("a list read from Firestore", () => {
  it("is refused when it comes from the cache, even with something in it", async () => {
    const { chiourFirestoreRepository } = await import("../repositories/chiourFirestoreRepository");
    fake.getDocs.mockResolvedValue(answer([one], true));
    await expect(chiourFirestoreRepository.fetchAll()).rejects.toThrow("offline");
    fake.getDocs.mockResolvedValue(answer([one], false));
    expect(await chiourFirestoreRepository.fetchAll()).toHaveLength(1);
    fake.getDocs.mockResolvedValue(answer([], false));
    expect(await chiourFirestoreRepository.fetchAll()).toEqual([]);
  });

  it("does not let the back office take an author's lessons for none", async () => {
    const { adminService } = await import("../services/adminService");
    fake.getDocs.mockResolvedValue(answer([], true));
    await expect(adminService.listAllChiourim()).rejects.toThrow("offline");
    await expect(adminService.deleteAuteur("rav")).rejects.toThrow("offline");
  });
});
