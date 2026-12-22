/**
 * The page-specific head and crawlable body of a dynamic page, written into
 * the empty SPA shell (index.ts, `socialPreview`). Pure module, tested from
 * the app's suite: every value here may come from a visitor.
 */
export type Meta = {
  title: string;
  description: string;
  url: string;
  type?: string;
  /** Overrides the default OG/Twitter image (e.g. a per-session card). */
  image?: string;
  /** Structured data (schema.org), in the <head>: a class is known as an audio. */
  jsonLd?: Record<string, unknown>[];
  /** A full crawlable body (the chiourim pages); the default one otherwise. */
  body?: string;
};

/** Escape a value so it is safe inside a double-quoted HTML attribute. */
function escapeAttr(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function setTitle(html: string, title: string): string {
  // A replacement function, not a string: String.replace would read `$'`, `$&`
  // or `$1` in a session's name (a title holding `$'` pasted all the HTML that
  // follows into the tag).
  return html.replace(/<title>[\s\S]*?<\/title>/, () => `<title>${escapeAttr(title)}</title>`);
}

function setMeta(html: string, attr: "name" | "property", value: string, content: string): string {
  const re = new RegExp(
    `(<meta\\b[^>]*\\b${attr}="${value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}"[^>]*\\bcontent=")[\\s\\S]*?(")`,
  );
  return html.replace(re, (_m, p1, p2) => `${p1}${escapeAttr(content)}${p2}`);
}

function setCanonical(html: string, href: string): string {
  return html.replace(
    /(<link\b[^>]*rel="canonical"[^>]*href=")[^"]*(")/,
    (_m, p1, p2) => `${p1}${escapeAttr(href)}${p2}`,
  );
}

/** Build a small crawlable body so non-JS bots see real content, not an empty SPA shell. */
function bodyFor(meta: Meta): string {
  if (meta.body) return meta.body;
  return (
    `<main class="seo-article">` +
    `<h1>${escapeAttr(meta.title.split(" | ")[0])}</h1>` +
    `<p>${escapeAttr(meta.description)}</p>` +
    `<p><a href="${escapeAttr(meta.url)}">Voir sur Petite Jérusalem</a></p>` +
    `</main>`
  );
}

/** Inject page-specific metadata + crawlable body into the (empty) SPA shell. */
export function injectMeta(shell: string, meta: Meta, defaultImage: string): string {
  let html = shell;
  const image = meta.image ?? defaultImage;
  html = setTitle(html, meta.title);
  html = setMeta(html, "name", "description", meta.description);
  html = setMeta(html, "property", "og:title", meta.title);
  html = setMeta(html, "property", "og:description", meta.description);
  html = setMeta(html, "property", "og:url", meta.url);
  html = setMeta(html, "property", "og:type", meta.type ?? "website");
  html = setMeta(html, "property", "og:image", image);
  html = setMeta(html, "name", "twitter:title", meta.title);
  html = setMeta(html, "name", "twitter:description", meta.description);
  html = setMeta(html, "name", "twitter:image", image);
  // Per-session cards are 1200×630; keep the dimensions in sync with the image.
  if (meta.image) {
    html = setMeta(html, "property", "og:image:width", "1200");
    html = setMeta(html, "property", "og:image:height", "630");
  }
  html = setCanonical(html, meta.url);
  if (meta.jsonLd?.length) {
    const blocks = meta.jsonLd
      // `<` escaped: a `</script>` in a name would close the tag.
      .map(
        (obj) =>
          `<script type="application/ld+json">${JSON.stringify(obj).replace(/</g, "\\u003c")}</script>`,
      )
      .join("\n    ");
    // A function here too: a name holding `$'` or `$&` would otherwise paste
    // the rest of the page into the script.
    html = html.replace("</head>", () => `    ${blocks}\n  </head>`);
  }
  // The shell ships an empty `<div id="app"></div>`; fill it. Vue clears and
  // re-renders #app on mount, so human visitors are unaffected.
  html = html.replace(
    /(<div id="app">)(<\/div>)/,
    (_m, open, close) => `${open}${bodyFor(meta)}${close}`,
  );
  return html;
}
