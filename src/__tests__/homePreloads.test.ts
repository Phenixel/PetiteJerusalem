// @vitest-environment node
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { HOME_CHUNKS, homeChunkFiles, withPreloads } from "../../scripts/lib/home-preloads.mjs";

const entry =
  'const __vite__mapDeps=(i,m=__vite__mapDeps,d=(m.f||(m.f=["assets/a-1.js","assets/b-2.css","assets/c-3.js"])))=>i.map(i=>d[i]);' +
  'const x=()=>p(()=>import("./ZmanimCard-Ab_9-x.js"),__vite__mapDeps([0,1]));' +
  'const y=()=>p(()=>import("./HomeOngoing-zz.js"),__vite__mapDeps([2,0]));';

describe("the home page's chunks, announced in its prerendered pages", () => {
  it("are read from the entry script, with all they depend on", () => {
    expect(homeChunkFiles(entry, ["ZmanimCard", "HomeOngoing"])).toEqual({
      files: [
        "assets/ZmanimCard-Ab_9-x.js",
        "assets/a-1.js",
        "assets/b-2.css",
        "assets/HomeOngoing-zz.js",
        "assets/c-3.js",
      ],
      missing: [],
    });
  });

  it("are named when they are not found, without failing the build", () => {
    expect(homeChunkFiles(entry, ["Gone"])).toEqual({ files: [], missing: ["Gone"] });
    expect(homeChunkFiles("", ["Gone"]).missing).toEqual(["Gone"]);
  });

  it("go at the end of the head, those already there left out", () => {
    const html = '<head><link rel="modulepreload" href="/assets/a-1.js"></head><body></body>';
    const out = withPreloads(html, ["assets/a-1.js", "assets/b-2.css", "assets/c-3.js"]);
    expect(out.match(/a-1\.js/g)).toHaveLength(1);
    expect(out).toContain('<link rel="preload" as="style" crossorigin href="/assets/b-2.css">');
    expect(out).toContain('<link rel="modulepreload" crossorigin href="/assets/c-3.js">');
    expect(out.indexOf("c-3.js")).toBeLessThan(out.indexOf("</head>"));
  });

  it("are chunks homeParts.ts really loads", () => {
    const source = readFileSync(resolve(__dirname, "../components/home/homeParts.ts"), "utf8");
    for (const name of HOME_CHUNKS) expect(source).toContain(`/${name}.vue")`);
  });
});
