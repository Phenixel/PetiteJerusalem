/**
 * Compressed answers for the pages and files a function serves.
 *
 * Firebase Hosting compresses its static files, never what a rewrite brings
 * back: the lessons hub left at 291 kB where 59 kB would do. The body is
 * compressed here, in the encoding the request accepts, and the answer says
 * so (`Vary`), so that a cache never hands Brotli to a client without it.
 */
import { brotliCompress, constants, gzip } from "node:zlib";
import { promisify } from "node:util";

const brotli = promisify(brotliCompress);
const gz = promisify(gzip);

export type Encoding = "br" | "gzip" | "identity";

/** Below this, the header of the encoding costs more than it saves. */
const MIN_BYTES = 1024;

/** The best encoding a request accepts (`br;q=0` refuses Brotli). */
export function pickEncoding(acceptEncoding: string | undefined): Encoding {
  const accepted = new Map<string, number>();
  for (const part of (acceptEncoding ?? "").toLowerCase().split(",")) {
    const [name, ...params] = part.trim().split(";");
    if (!name) continue;
    const q = params.map((p) => /^\s*q=([\d.]+)\s*$/.exec(p)?.[1]).find((v) => v !== undefined);
    accepted.set(name.trim(), q === undefined ? 1 : Number(q));
  }
  const accepts = (name: string) => (accepted.get(name) ?? accepted.get("*") ?? 0) > 0;
  if (accepts("br")) return "br";
  if (accepts("gzip")) return "gzip";
  return "identity";
}

export async function compress(body: string, encoding: Encoding): Promise<Buffer> {
  const raw = Buffer.from(body, "utf8");
  if (encoding === "br") {
    return brotli(raw, {
      params: {
        // 5: close to the best ratio on HTML, a few milliseconds for 400 kB.
        [constants.BROTLI_PARAM_QUALITY]: 5,
        [constants.BROTLI_PARAM_SIZE_HINT]: raw.length,
      },
    });
  }
  return encoding === "gzip" ? gz(raw) : raw;
}

/** The part of Express's request and response this needs. */
type Req = { get(name: string): string | undefined };
type Res = {
  vary?(field: string): unknown;
  set(name: string, value: string): unknown;
  status(code: number): { send(body: Buffer | string): unknown };
};

/** Sends a text, compressed when the client accepts it and it is worth it. */
export async function sendCompressed(req: Req, res: Res, body: string): Promise<void> {
  if (res.vary) res.vary("Accept-Encoding");
  else res.set("Vary", "Accept-Encoding");
  const encoding = body.length < MIN_BYTES ? "identity" : pickEncoding(req.get("accept-encoding"));
  if (encoding !== "identity") res.set("Content-Encoding", encoding);
  res.status(200).send(await compress(body, encoding));
}
