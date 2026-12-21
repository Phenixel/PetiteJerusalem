/**
 * Who is counted, and how (functions/src/rateLimit.ts). The Firestore counter
 * itself is tested against the emulator, in firestore.emulator.test.ts.
 */
import { describe, expect, it } from "vitest";
import { appCheckMode, appCheckVerdict } from "../src/appCheck";
import { callerAddress, callerSite, memoryRateLimiter } from "../src/rateLimit";

describe("the caller's address", () => {
  it("is the last entry, the one the front end appended", () => {
    expect(callerAddress("203.0.113.7")).toBe("203.0.113.7");
    expect(callerAddress("1.1.1.1, 203.0.113.7")).toBe("203.0.113.7");
    expect(callerAddress("2.2.2.2,1.1.1.1 , 203.0.113.7")).toBe("203.0.113.7");
    expect(callerAddress(["9.9.9.9", "203.0.113.7"])).toBe("203.0.113.7");
  });

  it("skips the hops of an internal network", () => {
    expect(callerAddress("1.1.1.1, 203.0.113.7, 169.254.1.1, 10.0.0.3")).toBe("203.0.113.7");
    expect(callerAddress("::ffff:203.0.113.7")).toBe("203.0.113.7");
  });

  it("counts an IPv6 network as one caller", () => {
    const network = callerAddress("2001:db8:1:2:aaaa:bbbb:cccc:dddd");
    expect(callerAddress("2001:0DB8:1:2::1")).toBe(network);
    expect(callerAddress("2001:db8:1:3::1")).not.toBe(network);
    expect(callerAddress("2001:db8::1")).toBe("2001:db8:0:0::/64");
  });

  it("is unknown when the last entry is unreadable", () => {
    expect(callerAddress("203.0.113.7, unknown")).toBeNull();
    expect(callerAddress(undefined)).toBeNull();
    expect(callerAddress("")).toBeNull();
  });
});

describe("the place an address belongs to", () => {
  it("is the address itself, or the wider network of an IPv6 one", () => {
    expect(callerSite("203.0.113.9")).toBe("203.0.113.9");
    const sites = ["2001:db8:1:1::5", "2001:db8:1:2::5", "2001:db8::5"].map((address) =>
      callerSite(callerAddress(address)!),
    );
    expect(sites).toEqual(["2001:db8:1::/48", "2001:db8:1::/48", "2001:db8:0::/48"]);
  });
});

describe("counting", () => {
  const rule = { scope: "test", key: "a", max: 2, windowMs: 1000 };

  it("refuses past the limit, then opens again with the next window", async () => {
    let now = 10_000;
    const limiter = memoryRateLimiter(() => now);
    expect(await limiter.consume([rule])).toBeNull();
    expect(await limiter.consume([rule])).toBeNull();
    expect(await limiter.consume([rule])).toBe(rule);
    expect(await limiter.consume([{ ...rule, key: "b" }])).toBeNull();
    now += 1000;
    expect(await limiter.consume([rule])).toBeNull();
  });

  it("counts on every rule or on none", async () => {
    const limiter = memoryRateLimiter(() => 0);
    const wide = { scope: "wide", key: "all", max: 3, windowMs: 1000 };
    for (let i = 0; i < 10; i++) await limiter.consume([rule, wide]);
    // Two went through; the eight refused left the shared count alone.
    expect(await limiter.consume([{ ...rule, key: "b" }, wide])).toBeNull();
    expect(await limiter.consume([{ ...rule, key: "c" }, wide])).toBe(wide);
  });
});

describe("App Check", () => {
  it("is off unless asked for, and never refuses", () => {
    expect(appCheckMode(undefined)).toBe("off");
    expect(appCheckMode("enforce")).toBe("off");
    expect(appCheckMode("monitor")).toBe("monitor");
  });

  it("tells a call without a token from one with a bad token", () => {
    const headers = { "x-firebase-appcheck": "token" };
    expect(appCheckVerdict({ rawRequest: { headers: {} } })).toBe("missing");
    expect(appCheckVerdict({ rawRequest: { headers } })).toBe("invalid");
    expect(appCheckVerdict({ app: { appId: "1" }, rawRequest: { headers } })).toBe("valid");
  });
});
