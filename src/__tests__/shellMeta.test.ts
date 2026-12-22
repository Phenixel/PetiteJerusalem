import { describe, expect, it } from "vitest";
import { injectMeta } from "../../functions/src/shellMeta";

/** The head of a shared page: its values come from what visitors wrote. */
const SHELL = `<!doctype html><html><head><title>Petite Jérusalem</title>
<meta name="description" content="site"><meta property="og:title" content="site">
<link rel="canonical" href="https://x/"></head><body><div id="app"></div><footer>END</footer></body></html>`;

const page = (name: string) =>
  injectMeta(
    SHELL,
    {
      title: name,
      description: name,
      url: "https://x/s",
      jsonLd: [{ "@type": "Thing", name }],
    },
    "https://x/og.png",
  );

describe("the head written into the shell", () => {
  it.each(["$'", "$&", "$`", "$1", "$$", "a $' b $& c"])("keeps the name %s as it is", (name) => {
    const html = page(name);
    // Nothing pasted: one head, one title, one end of page.
    for (const once of ["</head>", "<title>", "<footer>END</footer>", '<div id="app">']) {
      expect(html.split(once)).toHaveLength(2);
    }
    const json = /<script type="application\/ld\+json">(.*?)<\/script>/.exec(html)![1];
    expect(JSON.parse(json).name).toBe(name);
  });

  it("does not let a name close a tag", () => {
    const html = page('</script><img src=x onerror="a">');
    expect(html).not.toContain("<img");
    expect(html.match(/<\/script>/g)).toHaveLength(1);
  });
});
