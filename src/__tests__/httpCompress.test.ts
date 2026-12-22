// @vitest-environment node
import { describe, expect, it } from "vitest";
import { brotliDecompressSync, gunzipSync } from "node:zlib";
import { pickEncoding, sendCompressed } from "../../functions/src/httpCompress";

const BODY = "<li>Un cours de Torah</li>".repeat(400);

async function answer(body: string, accept?: string) {
  const headers: Record<string, string> = {};
  let sent: Buffer | string = "";
  await sendCompressed(
    { get: (name) => (name.toLowerCase() === "accept-encoding" ? accept : undefined) },
    {
      set: (name, value) => (headers[name] = value),
      status: () => ({ send: (b) => (sent = b) }),
    },
    body,
  );
  return { headers, sent: Buffer.from(sent) };
}

describe("a compressed answer", () => {
  it("picks the best encoding the request accepts", () => {
    expect(pickEncoding("gzip, deflate, br")).toBe("br");
    expect(pickEncoding("gzip, br;q=0")).toBe("gzip");
    expect(pickEncoding("GZIP;q=0.5")).toBe("gzip");
    expect(pickEncoding("*")).toBe("br");
    expect(pickEncoding("identity")).toBe("identity");
    expect(pickEncoding(undefined)).toBe("identity");
  });

  it("gives back the same text, smaller, and always says it varies", async () => {
    const br = await answer(BODY, "gzip, br");
    expect(br.headers).toEqual({ Vary: "Accept-Encoding", "Content-Encoding": "br" });
    expect(brotliDecompressSync(br.sent).toString()).toBe(BODY);
    const gz = await answer(BODY, "gzip");
    expect(gz.headers["Content-Encoding"]).toBe("gzip");
    expect(gunzipSync(gz.sent).toString()).toBe(BODY);
    expect(gz.sent.length).toBeLessThan(BODY.length / 5);
    const raw = await answer(BODY);
    expect(raw.headers).toEqual({ Vary: "Accept-Encoding" });
    expect(raw.sent.toString()).toBe(BODY);
  });

  it("leaves a short text alone", async () => {
    expect((await answer("court", "br")).headers).toEqual({ Vary: "Accept-Encoding" });
  });
});
