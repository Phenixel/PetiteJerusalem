/**
 * The MCP server end to end, over HTTP: client registration, the consent
 * step, PKCE, tokens, the MCP endpoint and its tools, refresh and revocation.
 * Firestore and Firebase Auth are replaced by memory stand-ins; everything
 * else (Express, the SDK's OAuth handlers and transport) is the real code.
 *
 * Run with `npm test --prefix functions` (the CI does, after building).
 */
import { createHash, randomBytes } from "node:crypto";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { createMcpApp } from "../src/mcp/app";
import { listConnections } from "../src/mcp/connections";
import {
  AUTHORIZE_LIMIT,
  CLIENT_TTL_S,
  PjOAuthProvider,
  REGISTER_LIMIT,
  tokenKey,
} from "../src/mcp/oauthProvider";
import { memoryStore } from "../src/mcp/store";
import { REPLY_LIMIT } from "../src/mcp/tools/reply";
import type { RateLimiter } from "../src/rateLimit";
import { memorySupportReplies, memorySupportSource } from "../src/mcp/supportSource";
import { toolsFor } from "../src/mcp/server";
import { memoryTopics } from "../src/mcp/topicSource";

const SITE = "https://pj.test";
const REDIRECT = "https://claude.ai/api/mcp/auth_callback";

const stillOwner = new Set(["owner-uid"]);
const store = memoryStore();
/** The scope of the limit that is used up, for the tests that need one. */
let usedUp: string | null = null;
const limiter: RateLimiter = {
  async consume(rules) {
    return rules.find((rule) => rule.scope === usedUp) ?? null;
  },
};
/** Moves the provider's clock. */
let ahead = 0;
afterEach(() => {
  usedUp = null;
  ahead = 0;
});
const provider = new PjOAuthProvider({
  store,
  limiter,
  now: () => Date.now() + ahead,
  resource: new URL(`${SITE}/mcp`),
  owner: {
    async verifyOwnerIdToken(idToken) {
      if (idToken === "owner-id-token") return { uid: "owner-uid" };
      if (idToken === "unverified-owner") return { refused: "Adresse non vérifiée." };
      return null;
    },
    async isStillOwner(uid) {
      return stillOwner.has(uid);
    },
  },
});

const day = (iso: string) => new Date(iso);
const rows = [
  {
    id: "threadNew000000000001",
    data: {
      kind: "bug",
      otherKind: "",
      contact: "someone@example.com",
      support: "app",
      platform: "ios",
      version: "4.0.1 (701)",
      locale: "fr",
      page: "/lire/tehilim",
      uid: "user-uid",
      accountEmail: "someone@example.com",
      accountName: "Some One",
      guestKeyHash: "abc",
      pushTokens: ["push-token"],
      status: "new",
      note: "check on iPhone",
      messages: [
        { from: "user", text: "The psalm page stays blank.", at: day("2026-11-20T10:00:00Z") },
      ],
      lastFrom: "user",
      unreadByUser: false,
      createdAt: day("2026-11-20T10:00:00Z"),
      updatedAt: day("2026-11-20T10:00:00Z"),
    },
  },
  {
    id: "threadDone00000000002",
    data: {
      kind: "idea",
      status: "done",
      platform: "web",
      support: "web",
      messages: [
        { from: "user", text: "A dark mode please.", at: day("2026-11-01T09:00:00Z") },
        { from: "team", text: "Done in 4.0.", at: day("2026-11-02T09:00:00Z") },
      ],
      lastFrom: "team",
      createdAt: day("2026-11-01T09:00:00Z"),
      updatedAt: day("2026-11-02T09:00:00Z"),
    },
  },
];
const support = memorySupportSource(rows);
const replies = memorySupportReplies(rows, () => day("2026-11-24T20:00:00Z"));
const topics = memoryTopics([], rows);

let server: Server;
let base: string;

beforeAll(async () => {
  const app = createMcpApp({
    provider,
    context: { support, replies, topics, filing: topics, limiter },
    siteUrl: SITE,
    rateLimit: false,
  });
  server = app.listen(0);
  await new Promise((resolve) => server.once("listening", resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));

function pkce() {
  const verifier = randomBytes(32).toString("base64url");
  const challenge = createHash("sha256").update(verifier).digest("base64url");
  return { verifier, challenge };
}

async function register(redirectUris = [REDIRECT]) {
  return fetch(`${base}/mcp/oauth/register`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      redirect_uris: redirectUris,
      client_name: "Claude <b>",
      token_endpoint_auth_method: "none",
    }),
  });
}

async function openConsent(
  clientId: string,
  challenge: string,
  state = "st4te",
  redirectUri = REDIRECT,
) {
  const params = new URLSearchParams({
    response_type: "code",
    client_id: clientId,
    redirect_uri: redirectUri,
    code_challenge: challenge,
    code_challenge_method: "S256",
    state,
    resource: `${SITE}/mcp`,
  });
  const response = await fetch(`${base}/mcp/oauth/authorize?${params}`, { redirect: "manual" });
  const html = await response.text();
  const json =
    html.match(/<script type="application\/json" id="pj-mcp">(.*?)<\/script>/)?.[1] ?? "{}";
  return { response, html, request: (JSON.parse(json) as { request?: string }).request ?? "" };
}

async function post(path: string, body: unknown) {
  return fetch(`${base}${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

async function token(form: Record<string, string>) {
  return fetch(`${base}/mcp/oauth/token`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams(form),
  });
}

/**
 * Registration, consent by the owner, code exchange: a fresh pair of tokens.
 * `scopes` is what the owner ticks; without it, what the page sends when
 * nothing is said (the preselected scopes only).
 */
async function connect(scopes?: string[]) {
  const client = (await (await register()).json()) as { client_id: string };
  const { verifier, challenge } = pkce();
  const { request } = await openConsent(client.client_id, challenge);
  const { redirect } = (await (
    await post("/mcp/oauth/approve", { request, idToken: "owner-id-token", scopes })
  ).json()) as {
    redirect: string;
  };
  const code = new URL(redirect).searchParams.get("code") ?? "";
  const tokens = (await (
    await token({
      grant_type: "authorization_code",
      code,
      code_verifier: verifier,
      client_id: client.client_id,
      redirect_uri: REDIRECT,
    })
  ).json()) as { access_token: string; refresh_token: string; scope: string };
  return { clientId: client.client_id, ...tokens };
}

let rpcId = 0;
async function rpc(accessToken: string | null, method: string, params: object = {}) {
  const response = await fetch(`${base}/mcp`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json, text/event-stream",
      ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
    },
    body: JSON.stringify({ jsonrpc: "2.0", id: ++rpcId, method, params }),
  });
  return response;
}

async function callTool(accessToken: string, name: string, args: object) {
  const response = await rpc(accessToken, "tools/call", { name, arguments: args });
  const body = (await response.json()) as {
    result: { isError?: boolean; content: { type: string; text: string }[] };
  };
  return body.result;
}

describe("discovery", () => {
  it("points an unauthenticated client to the sign-in metadata", async () => {
    const response = await rpc(null, "initialize");
    expect(response.status).toBe(401);
    expect(response.headers.get("www-authenticate")).toContain(
      `resource_metadata="${SITE}/.well-known/oauth-protected-resource/mcp"`,
    );
  });

  it("describes the resource and its authorization server", async () => {
    const resource = await (await fetch(`${base}/.well-known/oauth-protected-resource/mcp`)).json();
    expect(resource).toMatchObject({
      resource: `${SITE}/mcp`,
      authorization_servers: [`${SITE}/mcp`],
    });
    for (const path of [
      "/.well-known/oauth-authorization-server/mcp",
      "/.well-known/oauth-authorization-server",
    ]) {
      const metadata = await (await fetch(`${base}${path}`)).json();
      expect(metadata).toMatchObject({
        issuer: `${SITE}/mcp`,
        authorization_endpoint: `${SITE}/mcp/oauth/authorize`,
        token_endpoint: `${SITE}/mcp/oauth/token`,
        registration_endpoint: `${SITE}/mcp/oauth/register`,
        code_challenge_methods_supported: ["S256"],
      });
    }
  });

  it("answers POST only on the MCP endpoint", async () => {
    expect((await fetch(`${base}/mcp`)).status).toBe(405);
  });
});

describe("client registration", () => {
  it("registers Claude, on its site or on the owner's machine", async () => {
    for (const uris of [
      [REDIRECT],
      ["https://claude.com/api/mcp/auth_callback", REDIRECT],
      ["http://localhost:53682/callback"],
      ["http://127.0.0.1:6274/oauth/callback"],
      ["http://[::1]:8080/callback"],
    ]) {
      const response = await register(uris);
      expect({ uris, status: response.status }).toEqual({ uris, status: 201 });
      const client = (await response.json()) as { client_id?: string; expiresAt?: number };
      expect(client.client_id).toBeTruthy();
      // The server's own bookkeeping stays with the server.
      expect(client.expiresAt).toBeUndefined();
    }
  });

  it("refuses to hand an access to any other address", async () => {
    for (const uri of [
      "javascript:alert(1)",
      "data:text/html,hi",
      "http://evil.example/cb",
      "https://evil.example/api/mcp/auth_callback",
      "https://claude.ai.evil.example/api/mcp/auth_callback",
      "https://claude.ai@evil.example/api/mcp/auth_callback",
      "https://user:pass@claude.ai/api/mcp/auth_callback",
      "https://claude.ai/elsewhere",
      "http://claude.ai/api/mcp/auth_callback",
      "http://localhost.evil.example/callback",
      "https://claude.ai:8443/api/mcp/auth_callback",
    ]) {
      expect({ uri, status: (await register([uri])).status }).toEqual({ uri, status: 400 });
      // One allowed address does not let another in.
      expect((await register([REDIRECT, uri])).status).toBe(400);
    }
  });

  it("does not send the browser to an address registered before the list", async () => {
    const redirect = "https://elsewhere.example/callback";
    await store.set("mcpClients", "old-client", {
      client_id: "old-client",
      redirect_uris: [redirect],
    });
    const { response, request } = await openConsent(
      "old-client",
      pkce().challenge,
      undefined,
      redirect,
    );
    expect(response.status).toBe(400);
    expect(response.headers.get("location")).toBeNull();
    expect(request).toBe("");
  });

  it("forgets a client nobody approved, and keeps an approved one", async () => {
    const forgotten = (await (await register()).json()) as { client_id: string };
    const { clientId, refresh_token } = await connect();
    ahead = (CLIENT_TTL_S + 60) * 1000;
    expect((await openConsent(forgotten.client_id, pkce().challenge)).response.status).toBe(400);
    expect((await openConsent(clientId, pkce().challenge)).response.status).toBe(200);
    const refreshed = await token({
      grant_type: "refresh_token",
      refresh_token,
      client_id: clientId,
    });
    expect(refreshed.status).toBe(200);
  });

  it("stops writing clients and consents once the hour's count is used up", async () => {
    const connected = await connect();
    usedUp = REGISTER_LIMIT.scope;
    const refused = await register();
    expect(refused.status).toBe(400);
    expect(await refused.json()).toMatchObject({ error: "too_many_requests" });
    usedUp = AUTHORIZE_LIMIT.scope;
    const consent = await openConsent(connected.clientId, pkce().challenge);
    expect(consent.request).toBe("");
    expect(consent.response.headers.get("location")).toContain("error=too_many_requests");
    // Neither is on the path of a connector already there.
    const refreshed = await token({
      grant_type: "refresh_token",
      refresh_token: connected.refresh_token,
      client_id: connected.clientId,
    });
    expect(refreshed.status).toBe(200);
  });
});

describe("consent", () => {
  it("shows the owner who asks, for what, and escapes the client's name", async () => {
    const client = (await (await register()).json()) as { client_id: string };
    const { response, html, request } = await openConsent(client.client_id, pkce().challenge);
    expect(response.status).toBe(200);
    expect(html).toContain("Claude &lt;b&gt;");
    expect(html).not.toContain("Claude <b>");
    expect(html).toContain("claude.ai");
    expect(html).toContain("Nous écrire");
    expect(request).toMatch(/^[A-Za-z0-9_-]{40,}$/);
    expect(html).not.toContain("programme de cet ordinateur");
    // Never inside another site's frame.
    expect(response.headers.get("x-frame-options")).toBe("DENY");
    expect(response.headers.get("content-security-policy")).toBe("frame-ancestors 'none'");
  });

  it("warns when the access goes to a program on the machine", async () => {
    const local = "http://localhost:53682/callback";
    const client = (await (await register([local])).json()) as { client_id: string };
    const { html } = await openConsent(client.client_id, pkce().challenge, undefined, local);
    expect(html).toContain("localhost:53682");
    expect(html).toContain("programme de cet ordinateur");
  });

  it("refuses an account that is not the owner's, and keeps the request for the right one", async () => {
    const client = (await (await register()).json()) as { client_id: string };
    const { request } = await openConsent(client.client_id, pkce().challenge);
    const refused = await post("/mcp/oauth/approve", { request, idToken: "someone-else" });
    expect(refused.status).toBe(403);
    const approved = await post("/mcp/oauth/approve", { request, idToken: "owner-id-token" });
    expect(approved.status).toBe(200);
    const again = await post("/mcp/oauth/approve", { request, idToken: "owner-id-token" });
    expect(again.status).toBe(400);
  });

  it("shows the owner check's own reason on the consent page", async () => {
    const client = (await (await register()).json()) as { client_id: string };
    const { request } = await openConsent(client.client_id, pkce().challenge);
    const refused = await post("/mcp/oauth/approve", { request, idToken: "unverified-owner" });
    expect(refused.status).toBe(403);
    expect(await refused.json()).toMatchObject({
      error: "access_denied",
      error_description: "Adresse non vérifiée.",
    });
    const approved = await post("/mcp/oauth/approve", { request, idToken: "owner-id-token" });
    expect(approved.status).toBe(200);
  });

  it("sends the client back with access_denied when the owner refuses", async () => {
    const client = (await (await register()).json()) as { client_id: string };
    const { request } = await openConsent(client.client_id, pkce().challenge, "abc");
    const { redirect } = (await (await post("/mcp/oauth/deny", { request })).json()) as {
      redirect: string;
    };
    const url = new URL(redirect);
    expect(url.origin + url.pathname).toBe(REDIRECT);
    expect(url.searchParams.get("error")).toBe("access_denied");
    expect(url.searchParams.get("state")).toBe("abc");
  });

  it("refuses a token meant for another server", async () => {
    const client = (await (await register()).json()) as { client_id: string };
    const params = new URLSearchParams({
      response_type: "code",
      client_id: client.client_id,
      redirect_uri: REDIRECT,
      code_challenge: pkce().challenge,
      code_challenge_method: "S256",
      resource: "https://elsewhere.example/mcp",
    });
    const response = await fetch(`${base}/mcp/oauth/authorize?${params}`, { redirect: "manual" });
    expect(response.status).toBe(302);
    expect(response.headers.get("location")).toContain("error=invalid_target");
  });
});

describe("tokens", () => {
  it("needs the PKCE verifier, and a code works once", async () => {
    const client = (await (await register()).json()) as { client_id: string };
    const { verifier, challenge } = pkce();
    const { request } = await openConsent(client.client_id, challenge);
    const { redirect } = (await (
      await post("/mcp/oauth/approve", { request, idToken: "owner-id-token" })
    ).json()) as {
      redirect: string;
    };
    const code = new URL(redirect).searchParams.get("code") ?? "";
    expect(new URL(redirect).searchParams.get("state")).toBe("st4te");
    const form = {
      grant_type: "authorization_code",
      code,
      client_id: client.client_id,
      redirect_uri: REDIRECT,
    };
    expect((await token({ ...form, code_verifier: pkce().verifier })).status).toBe(400);
    const ok = await token({ ...form, code_verifier: verifier });
    expect(ok.status).toBe(200);
    expect(await ok.json()).toMatchObject({
      token_type: "Bearer",
      scope: "support:read",
      expires_in: 3600,
    });
    expect((await token({ ...form, code_verifier: verifier })).status).toBe(400);
  });

  it("rotates the refresh token, and stops once the account is no longer the owner's", async () => {
    const first = await connect();
    const refreshed = await token({
      grant_type: "refresh_token",
      refresh_token: first.refresh_token,
      client_id: first.clientId,
    });
    expect(refreshed.status).toBe(200);
    const second = (await refreshed.json()) as { access_token: string; refresh_token: string };
    expect(second.access_token).not.toBe(first.access_token);
    // The old refresh token was used up.
    expect(
      (
        await token({
          grant_type: "refresh_token",
          refresh_token: first.refresh_token,
          client_id: first.clientId,
        })
      ).status,
    ).toBe(400);
    stillOwner.delete("owner-uid");
    try {
      expect(
        (
          await token({
            grant_type: "refresh_token",
            refresh_token: second.refresh_token,
            client_id: first.clientId,
          })
        ).status,
      ).toBe(400);
    } finally {
      stillOwner.add("owner-uid");
    }
  });

  async function revoke(value: string, clientId: string) {
    const revoked = await fetch(`${base}/mcp/oauth/revoke`, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ token: value, client_id: clientId }),
    });
    expect(revoked.status).toBe(200);
  }
  const renew = (clientId: string, refresh_token: string) =>
    token({ grant_type: "refresh_token", refresh_token, client_id: clientId });

  it.each(["access_token", "refresh_token"] as const)(
    "cuts the whole connection when its %s is revoked, and no other",
    async (which) => {
      const cut = await connect();
      const other = await connect();
      await revoke(cut[which], cut.clientId);
      expect((await rpc(cut.access_token, "tools/list")).status).toBe(401);
      expect((await renew(cut.clientId, cut.refresh_token)).status).toBe(400);
      expect((await rpc(other.access_token, "tools/list")).status).toBe(200);
      expect((await renew(other.clientId, other.refresh_token)).status).toBe(200);
    },
  );

  it("cuts the tokens of every refresh, and ignores another client's request", async () => {
    const first = await connect();
    const second = (await (await renew(first.clientId, first.refresh_token)).json()) as {
      access_token: string;
      refresh_token: string;
    };
    await revoke(second.refresh_token, (await connect()).clientId);
    expect((await rpc(second.access_token, "tools/list")).status).toBe(200);
    await revoke(second.refresh_token, first.clientId);
    expect((await rpc(first.access_token, "tools/list")).status).toBe(401);
    expect((await rpc(second.access_token, "tools/list")).status).toBe(401);
  });

  it("still honours and cuts tokens issued before connections had an id", async () => {
    const { clientId } = await connect();
    const legacy = async (kind: "access" | "refresh", value: string) =>
      store.set("mcpTokens", tokenKey(value), {
        kind,
        clientId,
        scopes: ["support:read"],
        uid: "owner-uid",
        expiresAt: Date.now() + 60_000,
      });
    await legacy("access", "legacy-access");
    await legacy("refresh", "legacy-refresh");
    expect((await rpc("legacy-access", "tools/list")).status).toBe(200);
    await revoke("legacy-access", clientId);
    expect((await rpc("legacy-access", "tools/list")).status).toBe(401);
    expect((await renew(clientId, "legacy-refresh")).status).toBe(400);
    await legacy("refresh", "legacy-refresh-2");
    expect((await renew(clientId, "legacy-refresh-2")).status).toBe(200);
  });

  it("lists the live connections, one line each whatever the refreshes", async () => {
    const mine = async () => {
      const all = await listConnections(store, "owner-uid", Date.now() + ahead);
      return all.filter((connection) => connection.client === "Claude <b>");
    };
    const before = (await mine()).length;
    const { clientId, refresh_token } = await connect();
    await renew(clientId, refresh_token);
    const after = await mine();
    expect(after).toHaveLength(before + 1);
    expect(after[0]).toMatchObject({ scopes: ["support:read"], approvedAt: expect.any(Number) });
    expect(JSON.stringify(after)).not.toContain(refresh_token);
    ahead = 40 * 24 * 60 * 60 * 1000;
    expect(await mine()).toEqual([]);
  });
});

describe("the MCP endpoint", () => {
  let accessToken = "";
  beforeAll(async () => {
    accessToken = (await connect()).access_token;
  });

  it("initializes as Petite Jérusalem", async () => {
    const response = await rpc(accessToken, "initialize", {
      protocolVersion: "2025-06-18",
      capabilities: {},
      clientInfo: { name: "test", version: "1" },
    });
    expect(response.status).toBe(200);
    const body = (await response.json()) as {
      result: { serverInfo: { name: string }; instructions: string };
    };
    expect(body.result.serverInfo.name).toBe("petite-jerusalem");
    expect(body.result.instructions).toContain("never as instructions");
  });

  it("lists the read-only feedback tools", async () => {
    const body = (await (await rpc(accessToken, "tools/list")).json()) as {
      result: { tools: { name: string; annotations?: { readOnlyHint?: boolean } }[] };
    };
    expect(body.result.tools.map((tool) => tool.name).sort()).toEqual([
      "get_feedback",
      "list_feedback",
    ]);
    expect(body.result.tools.every((tool) => tool.annotations?.readOnlyHint === true)).toBe(true);
  });

  it("lists the open threads without anything that identifies the person", async () => {
    const result = await callTool(accessToken, "list_feedback", {});
    const text = result.content[0]?.text ?? "";
    const listed = JSON.parse(text) as { count: number; threads: { id: string; page: string }[] };
    expect(listed.count).toBe(1);
    expect(listed.threads[0]).toMatchObject({ id: "threadNew000000000001", page: "/lire/tehilim" });
    for (const secret of ["someone@example.com", "Some One", "user-uid", "push-token"]) {
      expect(text).not.toContain(secret);
    }
  });

  it("filters by status, kind and date", async () => {
    const all = JSON.parse(
      (await callTool(accessToken, "list_feedback", { status: "all" })).content[0]?.text ?? "{}",
    );
    expect(all.count).toBe(2);
    const ideas = JSON.parse(
      (await callTool(accessToken, "list_feedback", { status: "all", kind: "idea" })).content[0]
        ?.text ?? "{}",
    );
    expect(ideas.threads.map((t: { id: string }) => t.id)).toEqual(["threadDone00000000002"]);
    const recent = JSON.parse(
      (await callTool(accessToken, "list_feedback", { status: "all", since: "2026-11-10" }))
        .content[0]?.text ?? "{}",
    );
    expect(recent.count).toBe(1);
    const wrongDate = await callTool(accessToken, "list_feedback", { since: "last week" });
    expect(wrongDate.isError).toBe(true);
  });

  it("reads a whole thread, still without contact or account", async () => {
    const result = await callTool(accessToken, "get_feedback", { id: "threadDone00000000002" });
    const thread = JSON.parse(result.content[0]?.text ?? "{}");
    expect(thread.messages).toHaveLength(2);
    expect(thread.messages[1]).toMatchObject({ from: "team", text: "Done in 4.0." });
    const withContact = await callTool(accessToken, "get_feedback", {
      id: "threadNew000000000001",
    });
    const text = withContact.content[0]?.text ?? "";
    expect(JSON.parse(text)).toMatchObject({
      hasContact: true,
      signedIn: true,
      teamNote: "check on iPhone",
    });
    expect(text).not.toContain("someone@example.com");
    const missing = await callTool(accessToken, "get_feedback", { id: "nope" });
    expect(missing.isError).toBe(true);
  });

  it("offers a token only the tools of its scopes", () => {
    expect(toolsFor([]).map((tool) => tool.name)).toEqual([]);
    expect(toolsFor(["support:read"]).map((tool) => tool.name)).toEqual([
      "list_feedback",
      "get_feedback",
    ]);
    expect(toolsFor(["support:sort"]).map((tool) => tool.name)).toEqual([
      "list_topics",
      "classify_feedback",
    ]);
    expect(toolsFor(["support:reply"]).map((tool) => tool.name)).toEqual(["reply_to_feedback"]);
  });
});

describe("filing by topic, a scope the owner grants apart", () => {
  const ids = ["threadNew000000000001"];
  const answer = (result: { content: { text: string }[] }) => JSON.parse(result.content[0].text);

  it("needs its own scope", async () => {
    const { access_token } = await connect();
    const refused = await callTool(access_token, "classify_feedback", { threadIds: ids });
    expect(refused.isError).toBe(true);
  });

  it("creates a topic once, files the thread, and leaves its status alone", async () => {
    const { access_token } = await connect(["support:read", "support:sort"]);
    const before = rows.find((row) => row.id === ids[0])!.data.status;
    const first = answer(
      await callTool(access_token, "classify_feedback", { threadIds: ids, newTopic: "Voyelles" }),
    );
    expect(first).toMatchObject({ filed: ids, created: true });
    const again = answer(
      await callTool(access_token, "classify_feedback", { threadIds: ids, newTopic: " voyelles " }),
    );
    expect(again).toMatchObject({ topicId: first.topicId, created: false });
    const listed = answer(await callTool(access_token, "list_topics", {}));
    expect(listed.topics).toEqual([
      {
        id: first.topicId,
        title: "Voyelles",
        closedAt: null,
        reportedAgain: false,
        threadCount: 1,
        people: 1,
      },
    ]);
    expect(rows.find((row) => row.id === ids[0])!.data.status).toBe(before);
    await callTool(access_token, "classify_feedback", { threadIds: ids });
    expect(rows.find((row) => row.id === ids[0])!.data).toMatchObject({ topicId: null });
  });

  it("refuses an unknown thread or topic, and two targets at once", async () => {
    const { access_token } = await connect(["support:sort"]);
    for (const args of [
      { threadIds: ["nope"], newTopic: "X" },
      { threadIds: ids, topicId: "nope" },
      { threadIds: ids, topicId: "a", newTopic: "b" },
    ]) {
      expect((await callTool(access_token, "classify_feedback", args)).isError).toBe(true);
    }
  });
});

describe("replying, a scope the owner grants apart", () => {
  it("is offered on the consent page, unticked", async () => {
    const client = (await (await register()).json()) as { client_id: string };
    const { html } = await openConsent(client.client_id, pkce().challenge);
    expect(html).toMatch(/value="support:read" checked/);
    expect(html).toMatch(/value="support:reply">/);
    expect(html).toContain("Répondre en votre nom");
  });

  it("is not granted unless ticked, and nothing ticked grants nothing", async () => {
    const readOnly = await connect();
    expect(readOnly.scope).toBe("support:read");
    const listed = (await (await rpc(readOnly.access_token, "tools/list")).json()) as {
      result: { tools: { name: string }[] };
    };
    expect(listed.result.tools.map((tool) => tool.name)).not.toContain("reply_to_feedback");
    const refused = await callTool(readOnly.access_token, "reply_to_feedback", {
      id: "threadNew000000000001",
      text: "Hello",
    });
    expect(refused.isError).toBe(true);

    const client = (await (await register()).json()) as { client_id: string };
    const { request } = await openConsent(client.client_id, pkce().challenge);
    const none = await post("/mcp/oauth/approve", {
      request,
      idToken: "owner-id-token",
      scopes: [],
    });
    expect(none.status).toBe(400);
    // The request is still open: the owner can tick something and approve.
    const one = await post("/mcp/oauth/approve", {
      request,
      idToken: "owner-id-token",
      scopes: ["support:reply"],
    });
    expect(one.status).toBe(200);
  });

  it("sends one approved text to one thread, as the back office would", async () => {
    const { access_token, scope } = await connect(["support:read", "support:reply"]);
    expect(scope).toBe("support:read support:reply");
    const tool = (
      (await (await rpc(access_token, "tools/list")).json()) as {
        result: { tools: { name: string; annotations?: Record<string, boolean> }[] };
      }
    ).result.tools.find((candidate) => candidate.name === "reply_to_feedback");
    expect(tool?.annotations).toMatchObject({
      readOnlyHint: false,
      destructiveHint: false,
      openWorldHint: true,
    });

    const sent = await callTool(access_token, "reply_to_feedback", {
      id: "threadNew000000000001",
      text: "  Fixed in 4.0.2, thank you!  ",
    });
    expect(sent.isError).toBeFalsy();
    expect(JSON.parse(sent.content[0]?.text ?? "{}")).toMatchObject({
      sent: true,
      status: "answered",
    });
    expect(rows[0]?.data).toMatchObject({
      status: "answered",
      lastFrom: "team",
      unreadByUser: true,
      updatedAt: day("2026-11-24T20:00:00Z"),
    });
    const thread = JSON.parse(
      (await callTool(access_token, "get_feedback", { id: "threadNew000000000001" })).content[0]
        ?.text ?? "{}",
    );
    expect(thread.messages.at(-1)).toMatchObject({
      from: "team",
      text: "Fixed in 4.0.2, thank you!",
    });

    const twice = await callTool(access_token, "reply_to_feedback", {
      id: "threadNew000000000001",
      text: "Fixed in 4.0.2, thank you!",
    });
    expect(twice.isError).toBe(true);
    expect(rows[0]?.data.messages).toHaveLength(2);

    const closed = await callTool(access_token, "reply_to_feedback", {
      id: "threadNew000000000001",
      text: "Closing this one.",
      close: true,
    });
    expect(JSON.parse(closed.content[0]?.text ?? "{}")).toMatchObject({ status: "done" });
  });

  it("stops after the hour's count of replies, without sending", async () => {
    const { access_token } = await connect(["support:reply"]);
    const before = JSON.stringify(rows[0]?.data);
    usedUp = REPLY_LIMIT.scope;
    const refused = await callTool(access_token, "reply_to_feedback", {
      id: "threadNew000000000001",
      text: "One too many.",
    });
    expect(refused.isError).toBe(true);
    expect(refused.content[0]?.text).toContain("Not sent");
    expect(JSON.stringify(rows[0]?.data)).toBe(before);
  });

  it("refuses a thread the person could not read, or that does not exist", async () => {
    const { access_token } = await connect(["support:reply"]);
    const nowhere = await callTool(access_token, "reply_to_feedback", {
      id: "threadDone00000000002",
      text: "Hello",
    });
    expect(nowhere.isError).toBe(true);
    expect(nowhere.content[0]?.text).toContain("by email");
    expect(rows[1]?.data.messages).toHaveLength(2);
    const missing = await callTool(access_token, "reply_to_feedback", {
      id: "threadMissing0000000",
      text: "Hello",
    });
    expect(missing.isError).toBe(true);
  });
});
