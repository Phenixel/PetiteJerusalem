/**
 * The chunks the home page asks for before it is drawn (src/components/home/
 * homeParts.ts), announced in the head of its prerendered pages.
 *
 * Without it the browser learns of them once the entry script has been
 * downloaded and run, one round trip late: the page waits that much longer
 * for its live content. Only what a visitor sees is announced; an account
 * shares most of it.
 */
export const HOME_CHUNKS = [
  "AnnouncementsBanner",
  "HomeMomentCard",
  "HomeOngoing",
  "ZmanimCard",
  "OccasionsBanner",
  "HomeShowcase",
];

/**
 * The files of these chunks and of all they depend on, read from the entry
 * script: Vite writes there, next to each dynamic import, the list it
 * preloads itself. A chunk that is not found is given back in `missing`.
 */
export function homeChunkFiles(entrySource, names = HOME_CHUNKS) {
  const table = entrySource.match(/m\.f=(\[[^\]]*\])/);
  const files = table ? JSON.parse(table[1]) : [];
  const found = new Set();
  const missing = [];
  for (const name of names) {
    const call = entrySource.match(
      new RegExp(`import\\("\\./(${name}-[\\w-]+\\.js)"\\),__vite__mapDeps\\(\\[([\\d,]*)\\]\\)`),
    );
    if (!call) {
      missing.push(name);
      continue;
    }
    found.add(`assets/${call[1]}`);
    for (const index of call[2].split(",").filter(Boolean)) {
      if (files[Number(index)]) found.add(files[Number(index)]);
    }
  }
  return { files: [...found], missing };
}

/** The page with these files announced, at the end of its head. */
export function withPreloads(html, files) {
  const links = files
    .filter((file) => !html.includes(`/${file}"`))
    .map((file) =>
      file.endsWith(".css")
        ? `<link rel="preload" as="style" crossorigin href="/${file}">`
        : `<link rel="modulepreload" crossorigin href="/${file}">`,
    );
  return links.length ? html.replace("</head>", `  ${links.join("\n    ")}\n  </head>`) : html;
}
