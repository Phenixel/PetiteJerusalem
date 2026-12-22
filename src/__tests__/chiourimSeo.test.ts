import { describe, expect, it } from "vitest";
import {
  auteurPage,
  chiourimSitemap,
  chiourPage,
  changesCatalog,
  CLASSES_PER_PAGE,
  findAuteurName,
  HUB_DESCRIPTION,
  HUB_TITLE,
  hubPage,
  humanDuration,
  isoDuration,
  isPublishTransition,
  podcastFeed,
  publishedUrls,
  seriePage,
  texteLink,
  type Catalog,
  type CatalogChiour,
  type TexteIndex,
} from "../../functions/src/chiourimSeo";
import { allPages } from "../content/seoPages";
import { buildTexteLinkIndex } from "../services/chiourTexte";

/**
 * The chiourim pages served to search engines by the `socialPreview`
 * function (functions/src/chiourimSeo.ts). Until then no search engine could
 * reach a class: the hub listed none, the rows were buttons, no sitemap
 * named them (0 search visits on a class page in 150 days, PostHog).
 */

const SITE = "https://petite-jerusalem.fr";

const chiour = (over: Partial<CatalogChiour>): CatalogChiour => ({
  slug: "cours",
  name: "Cours",
  description: "",
  auteur: null,
  serieId: null,
  episode: null,
  categories: [],
  mediaUrl: null,
  duration: null,
  fileSize: null,
  texteId: null,
  texteChapitre: null,
  createdAt: null,
  updatedAt: null,
  ...over,
});

const catalog: Catalog = {
  chiourim: [
    chiour({
      slug: "Chapitre-1",
      name: "Chapitre 1",
      description: "La confiance en D.\n\nPremier chapitre de la porte.",
      auteur: "Rav Lévy",
      serieId: "rav-levy--bitahon",
      episode: 1,
      categories: ["Moussar"],
      mediaUrl: "https://storage.example/chap1.mp3",
      duration: 754,
      fileSize: 12_000_000,
      texteId: 404,
      texteChapitre: 1,
      createdAt: new Date("2026-10-01T10:00:00Z"),
      updatedAt: new Date("2026-10-02T10:00:00Z"),
    }),
    chiour({
      slug: "Chapitre-2",
      name: "Chapitre 2",
      auteur: "Rav Lévy",
      serieId: "rav-levy--bitahon",
      episode: 2,
      mediaUrl: "https://storage.example/chap2.m4a",
      duration: 4000,
      createdAt: new Date("2026-11-01T10:00:00Z"),
    }),
    chiour({
      slug: "Pourim",
      name: "Les lois de <Pourim> & Chouchan",
      auteur: "Rav Lévy",
      createdAt: new Date("2026-12-01T10:00:00Z"),
    }),
    chiour({ slug: "Anonyme", name: "Un cours sans auteur" }),
  ],
  series: new Map([
    [
      "rav-levy--bitahon",
      { id: "rav-levy--bitahon", name: "Chaar Habitahon", description: "", updatedAt: null },
    ],
  ]),
  auteurs: new Map([["Rav Lévy", { name: "Rav Lévy", bio: "Rav de la communauté de Lyon." }]]),
};

const texteIndex: TexteIndex = {
  "404": {
    title: "Chaar Habita'hon",
    path: "/bibliotheque/moussar/chaar-habitahon",
    multi: true,
    chapters: true,
    kind: "chapter",
    intro: true,
  },
  "7": {
    title: "Paracha Bereshit",
    path: "/bibliotheque/tanakh/bereshit",
    multi: false,
    chapters: true,
    kind: "aliya",
    intro: false,
  },
};

const hrefs = (html: string) => [...html.matchAll(/href="([^"]+)"/g)].map((m) => m[1]);

describe("the /chiourim hub", () => {
  const page = hubPage(catalog, SITE);

  it("keeps the head of its entry in seoPages.ts", () => {
    const entry = allPages.find((p) => p.path === "/chiourim");
    expect(entry?.servedByFunction).toBe(true);
    expect(page.title).toBe(entry?.title);
    expect(page.description).toBe(entry?.description);
    expect(HUB_TITLE).toBe(entry?.title);
    expect(HUB_DESCRIPTION).toBe(entry?.description);
  });

  it("links every author and series, and the latest classes", () => {
    const links = hrefs(page.body);
    for (const c of catalog.chiourim)
      expect(links).toContain(`/chiourim/${encodeURIComponent(c.slug)}`);
    expect(links).toContain(`/chiourim/auteur/${encodeURIComponent("Rav-Lévy")}`);
    expect(links).toContain("/chiourim/serie/rav-levy--bitahon");
  });

  it("escapes the titles", () => {
    expect(page.body).toContain("Les lois de &lt;Pourim&gt; &amp; Chouchan");
    expect(page.body).not.toContain("<Pourim>");
  });
});

describe("a class page", () => {
  const [first] = catalog.chiourim;
  const page = chiourPage(first, catalog, texteIndex, SITE);

  it("names its series in the title, like the app's tab", () => {
    expect(page.title).toBe(
      "Chapitre 1 · Chaar Habitahon par Rav Lévy | Chiour | Petite Jérusalem",
    );
  });

  it("links its author, its series, its text and its neighbors", () => {
    const links = hrefs(page.body);
    expect(links).toContain(`/chiourim/auteur/${encodeURIComponent("Rav-Lévy")}`);
    expect(links).toContain("/chiourim/serie/rav-levy--bitahon");
    expect(links).toContain("/bibliotheque/moussar/chaar-habitahon/1");
    expect(links).toContain("/chiourim/Chapitre-2");
    expect(links).toContain("/chiourim/Pourim");
    expect(links).not.toContain("/chiourim/Chapitre-1");
  });

  it("gives the description its paragraphs, and the facts a reader looks for", () => {
    expect(page.body).toContain("<p>La confiance en D.</p><p>Premier chapitre de la porte.</p>");
    expect(page.body).toContain("Durée : 13 min");
    expect(page.body).toContain("En ligne depuis le 1 octobre 2026");
  });

  it("is an AudioObject with its date, duration, series and text", () => {
    const audio = page.jsonLd.find((o) => o["@type"] === "AudioObject")!;
    expect(audio.duration).toBe("PT12M34S");
    expect(audio.uploadDate).toBe("2026-10-01");
    expect(audio.contentUrl).toBe("https://storage.example/chap1.mp3");
    expect((audio.isPartOf as { name: string }).name).toBe("Chaar Habitahon");
    expect((audio.about as { url: string }).url).toBe(
      `${SITE}/bibliotheque/moussar/chaar-habitahon/1`,
    );
  });

  it("falls back to a sentence when there is no description", () => {
    const bare = chiourPage(catalog.chiourim[3], catalog, null, SITE);
    expect(bare.description).toBe(
      "Écoutez ce chiour : cours et leçons de Torah sur Petite Jérusalem.",
    );
    expect(bare.body).toContain('<a href="/chiourim">Tous les chiourim</a>');
  });
});

describe("the link to the studied text", () => {
  it("goes to the chapter's own page for a text in several pages", () => {
    expect(texteLink(texteIndex, 404, 3)).toEqual({
      href: "/bibliotheque/moussar/chaar-habitahon/3",
      label: "Chaar Habita'hon, chapitre 3",
    });
    expect(texteLink(texteIndex, 404, 0)?.label).toBe("Chaar Habita'hon, introduction");
  });

  it("goes to the block of a one-page text, and to the text without a chapter", () => {
    expect(texteLink(texteIndex, 7, 2)).toEqual({
      href: "/bibliotheque/tanakh/bereshit?chapitre=2",
      label: "Paracha Bereshit, montée 2",
    });
    expect(texteLink(texteIndex, 7, null)?.href).toBe("/bibliotheque/tanakh/bereshit");
  });

  it("gives nothing for an unknown text or a missing index", () => {
    expect(texteLink(texteIndex, 9999, 1)).toBeNull();
    expect(texteLink(null, 404, 1)).toBeNull();
  });

  it("agrees with the index the build writes from the library catalog", () => {
    const built = buildTexteLinkIndex();
    // 404: the Chaar Habita'hon (ChiourDoc.texteId), a gate in several pages.
    expect(built["404"]).toMatchObject({ multi: true, chapters: true, intro: true });
    expect(texteLink(built, 404, 0)?.label).toMatch(/, introduction$/);
  });
});

describe("author and series pages", () => {
  it("finds the author from the slug of their name", () => {
    expect(findAuteurName(catalog, "Rav-Lévy")).toBe("Rav Lévy");
    expect(findAuteurName(catalog, "Rav-Inconnu")).toBeNull();
  });

  it("lists the author's classes and uses their bio", () => {
    const page = auteurPage("Rav Lévy", catalog, SITE);
    expect(page.description).toBe("Rav de la communauté de Lyon.");
    expect(hrefs(page.body)).toEqual(
      expect.arrayContaining(["/chiourim/Chapitre-1", "/chiourim/Chapitre-2", "/chiourim/Pourim"]),
    );
  });

  it("lists a series in episode order", () => {
    const page = seriePage(catalog.series.get("rav-levy--bitahon")!, catalog, SITE);
    const episodes = hrefs(page.body).filter((h) => h.startsWith("/chiourim/Chapitre"));
    expect(episodes).toEqual(["/chiourim/Chapitre-1", "/chiourim/Chapitre-2"]);
  });
});

describe("a catalog of 2,500 classes", () => {
  const big: Catalog = {
    chiourim: Array.from({ length: 2500 }, (_, i) =>
      chiour({
        slug: `cours-${i}`,
        name: `Cours ${i}`,
        // A few without an author: only the hub can link them.
        auteur: i % 500 === 7 ? null : `Rav ${i % 3}`,
        serieId: i < 250 ? "longue" : null,
        episode: i < 250 ? i + 1 : null,
        createdAt: new Date(Date.UTC(2026, 0, 1) + i * 3_600_000),
      }),
    ),
    series: new Map([
      ["longue", { id: "longue", name: "Longue", description: "", updatedAt: null }],
    ]),
    auteurs: new Map(),
  };

  /** What `socialPreview` answers for an address of the chiourim pages. */
  const pageAt = (href: string) => {
    const { pathname, searchParams } = new URL(href, SITE);
    const asked = Number(searchParams.get("page") ?? 1);
    const [, , kind, id] = pathname.split("/").map(decodeURIComponent);
    if (kind === undefined) return hubPage(big, SITE);
    if (kind === "auteur") return auteurPage(findAuteurName(big, id)!, big, SITE, asked);
    if (kind === "serie") return seriePage(big.series.get(id)!, big, SITE, asked);
    return null;
  };

  it("keeps the hub light", () => {
    expect(hubPage(big, SITE).body.length).toBeLessThan(20_000);
  });

  it("reaches every class by following the links from the hub", () => {
    const seen = new Set(["/chiourim"]);
    const depth = new Map([["/chiourim", 0]]);
    const queue = ["/chiourim"];
    while (queue.length) {
      const href = queue.shift()!;
      for (const next of hrefs(pageAt(href)?.body ?? "")) {
        if (!next.startsWith("/chiourim") || seen.has(next)) continue;
        seen.add(next);
        depth.set(next, depth.get(href)! + 1);
        queue.push(next);
      }
    }
    const missing = big.chiourim.filter((c) => !seen.has(`/chiourim/${c.slug}`));
    expect(missing).toEqual([]);
    expect(Math.max(...depth.values())).toBeLessThanOrEqual(3);
  });

  it("gives each page of an author its own address, title and list", () => {
    const first = auteurPage("Rav 0", big, SITE);
    const second = auteurPage("Rav 0", big, SITE, 2);
    expect(second.url).toBe(`${SITE}/chiourim/auteur/Rav-0?page=2`);
    expect(second.title).not.toBe(first.title);
    const list = second.jsonLd.find((o) => o["@type"] === "ItemList") as {
      numberOfItems: number;
      itemListElement: { position: number }[];
    };
    expect(list.itemListElement).toHaveLength(CLASSES_PER_PAGE);
    expect(list.itemListElement[0].position).toBe(CLASSES_PER_PAGE + 1);
    expect(list.numberOfItems).toBe(big.chiourim.filter((c) => c.auteur === "Rav 0").length);
  });

  it("answers a page that does not exist with the nearest one", () => {
    const base = `${SITE}/chiourim/serie/longue`;
    const serie = big.series.get("longue")!;
    expect(seriePage(serie, big, SITE, 99).url).toBe(`${base}?page=3`);
    for (const asked of [0, -4, 1.5, NaN]) {
      expect(seriePage(serie, big, SITE, asked).url).toBe(base);
    }
  });

  it("lists every class in the sitemap", () => {
    const xml = chiourimSitemap(big, SITE, new Date("2026-12-22T00:00:00Z"));
    const missing = big.chiourim.filter((c) => !xml.includes(`/chiourim/${c.slug}</loc>`));
    expect(missing).toEqual([]);
  });
});

describe("what rebuilds the catalog", () => {
  it("is a change the public sees, not a listen", () => {
    const seen = chiour({ name: "A", createdAt: new Date(5) });
    expect(changesCatalog(seen, { ...seen, createdAt: new Date(5) })).toBe(false);
    expect(changesCatalog(seen, { ...seen, name: "B" })).toBe(true);
    expect(changesCatalog(null, seen)).toBe(true);
    expect(changesCatalog(null, null)).toBe(false);
  });
});

describe("the chiourim sitemap", () => {
  const xml = chiourimSitemap(catalog, SITE, new Date("2026-12-13T00:00:00Z"));

  it("names every class, author and series, URL-encoded", () => {
    expect(xml).toContain(`<loc>${SITE}/chiourim/Chapitre-1</loc>`);
    expect(xml).toContain(`<loc>${SITE}/chiourim/auteur/Rav-L%C3%A9vy</loc>`);
    expect(xml).toContain(`<loc>${SITE}/chiourim/serie/rav-levy--bitahon</loc>`);
    expect(xml.match(/<url>/g)).toHaveLength(6);
  });

  it("dates each URL by its last change, the build date without one", () => {
    expect(xml).toMatch(/Chapitre-1<\/loc>\s*<lastmod>2026-10-02</);
    expect(xml).toMatch(/Anonyme<\/loc>\s*<lastmod>2026-12-13</);
  });
});

describe("the podcast feed", () => {
  const xml = podcastFeed(catalog, SITE, new Date("2026-12-13T00:00:00Z"));

  it("has one episode per class with an audio, newest first", () => {
    const titles = [...xml.matchAll(/<item>\s*<title>([^<]+)</g)].map((m) => m[1]);
    expect(titles).toEqual(["Chapitre 2 · Chaar Habitahon", "Chapitre 1 · Chaar Habitahon"]);
  });

  it("carries what Apple Podcasts requires", () => {
    expect(xml).toContain(
      '<itunes:image href="https://petite-jerusalem.fr/podcast/chiourim.jpg"/>',
    );
    expect(xml).toContain("<itunes:email>contact@phenixel.fr</itunes:email>");
    expect(xml).toContain('<itunes:category text="Religion &amp; Spirituality">');
    expect(xml).toContain(
      '<enclosure url="https://storage.example/chap1.mp3" length="12000000" type="audio/mpeg"/>',
    );
    expect(xml).toContain('type="audio/x-m4a"');
    expect(xml).toContain("<itunes:duration>01:06:40</itunes:duration>");
  });
});

describe("IndexNow on publish", () => {
  it("fires when a class becomes visible, and only then", () => {
    expect(isPublishTransition(undefined, { name: "A", published: true })).toBe(true);
    expect(
      isPublishTransition({ name: "A", published: false }, { name: "A", published: true }),
    ).toBe(true);
    expect(
      isPublishTransition({ name: "A", published: true }, { name: "B", published: true }),
    ).toBe(false);
    expect(isPublishTransition(undefined, { name: "A", published: false })).toBe(false);
  });

  it("submits the class, its author, its series and the hub", () => {
    expect(publishedUrls(catalog.chiourim[0], SITE)).toEqual([
      `${SITE}/chiourim/Chapitre-1`,
      `${SITE}/chiourim/auteur/Rav-L%C3%A9vy`,
      `${SITE}/chiourim/serie/rav-levy--bitahon`,
      `${SITE}/chiourim`,
    ]);
  });
});

describe("durations", () => {
  it("writes them for schema.org and for a reader", () => {
    expect(isoDuration(754)).toBe("PT12M34S");
    expect(humanDuration(754)).toBe("13 min");
    expect(humanDuration(4000)).toBe("1 h 07");
  });
});
