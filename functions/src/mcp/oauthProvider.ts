/**
 * The MCP server's own OAuth 2.1 authorization server, behind the SDK's
 * handlers (dynamic client registration, authorize, token, revoke).
 *
 * - Anyone may register a client (claude.ai does it on its own when the
 *   connector is added), but no client gets a token without the owner: the
 *   authorize step shows the consent page (consentPage.ts), and only a
 *   Firebase ID token of the owner's account (owner.ts) turns it into a code.
 * - PKCE (S256) is mandatory; the SDK checks the verifier against the
 *   challenge kept with the code.
 * - Codes live 5 minutes and are used once; access tokens live an hour;
 *   refresh tokens 30 days, rotated at each use, and refused once the owner's
 *   account is disabled or no longer the owner's.
 * - Only Claude's own callback, or a program on the owner's machine, may
 *   receive a code (isAllowedRedirectUri).
 * - The tokens of one approval form a connection: revoking one of them cuts
 *   them all.
 * - Every token is bound to this server (RFC 8707 resource) and to the scopes
 *   the owner approved (scopes.ts).
 */
import { createHash, randomBytes } from "node:crypto";
import type { Response } from "express";
import type {
  AuthorizationParams,
  OAuthServerProvider,
} from "@modelcontextprotocol/sdk/server/auth/provider.js";
import type { OAuthRegisteredClientsStore } from "@modelcontextprotocol/sdk/server/auth/clients.js";
import type { AuthInfo } from "@modelcontextprotocol/sdk/server/auth/types.js";
import {
  AccessDeniedError,
  InvalidClientMetadataError,
  InvalidGrantError,
  InvalidRequestError,
  InvalidTargetError,
  InvalidTokenError,
  TooManyRequestsError,
} from "@modelcontextprotocol/sdk/server/auth/errors.js";
import type {
  OAuthClientInformationFull,
  OAuthTokenRevocationRequest,
  OAuthTokens,
} from "@modelcontextprotocol/sdk/shared/auth.js";
import type { RateLimiter, RateRule } from "../rateLimit";
import { cutConnection } from "./connections";
import { renderConsentPage, renderMessagePage } from "./consentPage";
import { approvedScopes, narrowScopes, offeredScopes, SCOPES, type Scope } from "./scopes";
import type { McpStore } from "./store";

export const CODE_TTL_S = 5 * 60;
export const REQUEST_TTL_S = 10 * 60;
export const ACCESS_TTL_S = 60 * 60;
export const REFRESH_TTL_S = 30 * 24 * 60 * 60;
/** How long a registered client waits for its first approval. */
export const CLIENT_TTL_S = 24 * 60 * 60;

/**
 * Anyone may register a client and open a consent page, and each writes a
 * document: at most this many an hour, everyone together (behind Hosting, one
 * caller cannot be told from another, see rateLimit.ts). Someone using them
 * up keeps the owner from adding a connector for an hour; the connected ones
 * go on, these limits are not on their path.
 */
const HOUR = 60 * 60 * 1000;
export const REGISTER_LIMIT: RateRule = {
  scope: "mcp:register",
  key: "all",
  max: 20,
  windowMs: HOUR,
};
export const AUTHORIZE_LIMIT: RateRule = {
  scope: "mcp:authorize",
  key: "all",
  max: 60,
  windowMs: HOUR,
};

/** A registered client; `expiresAt` until the owner approves it once. */
type ClientRecord = OAuthClientInformationFull & { expiresAt?: number };

interface PendingRequest {
  clientId: string;
  clientName: string;
  redirectUri: string;
  codeChallenge: string;
  state: string | null;
  scopes: Scope[];
  expiresAt: number;
}

interface CodeRecord {
  clientId: string;
  redirectUri: string;
  codeChallenge: string;
  scopes: Scope[];
  uid: string;
  expiresAt: number;
}

export interface TokenRecord {
  kind: "access" | "refresh";
  clientId: string;
  scopes: Scope[];
  uid: string;
  expiresAt: number;
  /** The approval this token comes from. Tokens issued before it have none. */
  connection?: string;
  /** When the owner approved, in milliseconds. */
  approvedAt?: number;
}

/** What a token is issued for; it does not change from refresh to refresh. */
type Grant = Pick<TokenRecord, "clientId" | "scopes" | "uid" | "connection" | "approvedAt">;

/** How the provider learns who the owner is (Firebase Auth in production). */
export interface OwnerCheck {
  /**
   * The account behind a Firebase ID token if it is the owner's, or why it
   * is refused, in words for the consent page (null: refused, no reason).
   */
  verifyOwnerIdToken(idToken: string): Promise<{ uid: string } | { refused: string } | null>;
  /** Whether the account is still the owner's (not deleted, not disabled). */
  isStillOwner(uid: string): Promise<boolean>;
}

export interface ProviderOptions {
  store: McpStore;
  owner: OwnerCheck;
  /** This MCP server's URL, the resource every token is bound to. */
  resource: URL;
  limiter: RateLimiter;
  now?: () => number;
}

const ID_PATTERN = /^[A-Za-z0-9_-]{20,100}$/;

function randomToken(): string {
  return randomBytes(32).toString("base64url");
}

export function tokenKey(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

function sameResource(a: URL, b: URL): boolean {
  const strip = (url: URL) => url.href.replace(/#.*$/, "").replace(/\/$/, "");
  return strip(a) === strip(b);
}

/**
 * Where Claude receives the code: claude.ai, the desktop and mobile apps all
 * go through this page (claude.com/docs/connectors/building/authentication).
 * claude.com is the address the docs announce it may move to.
 */
const CLAUDE_CALLBACKS = [
  "https://claude.ai/api/mcp/auth_callback",
  "https://claude.com/api/mcp/auth_callback",
];
const LOOPBACK_HOSTS = ["localhost", "127.0.0.1", "[::1]"];

/** Whether the address is a program on the machine the browser runs on. */
export function isLoopback(url: URL): boolean {
  return url.protocol === "http:" && LOOPBACK_HOSTS.includes(url.hostname);
}

/**
 * Where a client may send the owner back. Anyone can register a client under
 * any name, so the name on the consent page proves nothing: what decides who
 * receives the access is this address. Hence a list, not a warning: Claude's
 * callback, or the owner's own machine (Claude Code, the MCP inspector).
 */
export function isAllowedRedirectUri(value: string): boolean {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return false;
  }
  if (url.username || url.password || url.hash) return false;
  return isLoopback(url) || CLAUDE_CALLBACKS.includes(url.href);
}

export class PjOAuthProvider implements OAuthServerProvider {
  private readonly store: McpStore;
  private readonly owner: OwnerCheck;
  readonly resource: URL;
  private readonly limiter: RateLimiter;
  private readonly now: () => number;

  constructor(options: ProviderOptions) {
    this.store = options.store;
    this.owner = options.owner;
    this.resource = options.resource;
    this.limiter = options.limiter;
    this.now = options.now ?? Date.now;
  }

  get clientsStore(): OAuthRegisteredClientsStore {
    const { store, now } = this;
    const limit = (rule: RateRule) => this.limit(rule);
    return {
      async getClient(clientId: string) {
        // A document id: a slash would name another path.
        if (!clientId || clientId.length > 200 || clientId.includes("/")) return undefined;
        const record = await store.get<ClientRecord>("mcpClients", clientId);
        if (!record) return undefined;
        const { expiresAt, ...client } = record;
        return expiresAt !== undefined && expiresAt < now() ? undefined : client;
      },
      async registerClient(client) {
        if (!client.redirect_uris.length || !client.redirect_uris.every(isAllowedRedirectUri)) {
          throw new InvalidClientMetadataError(
            "redirect_uris must be Claude's callback, or an http address on this machine.",
          );
        }
        await limit(REGISTER_LIMIT);
        const full = client as OAuthClientInformationFull;
        if (!full.client_id) throw new InvalidClientMetadataError("client_id missing.");
        const record: ClientRecord = { ...full, expiresAt: now() + CLIENT_TTL_S * 1000 };
        await store.set("mcpClients", full.client_id, record);
        return full;
      },
    };
  }

  private async limit(rule: RateRule) {
    if (await this.limiter.consume([rule])) {
      throw new TooManyRequestsError("Too many requests, try again in an hour.");
    }
  }

  private checkResource(resource: URL | undefined) {
    if (resource && !sameResource(resource, this.resource)) {
      throw new InvalidTargetError("This server only grants access to its own MCP endpoint.");
    }
  }

  async authorize(client: OAuthClientInformationFull, params: AuthorizationParams, res: Response) {
    this.checkResource(params.resource);
    const redirect = new URL(params.redirectUri);
    if (!isAllowedRedirectUri(params.redirectUri)) {
      // Not thrown: the SDK would send the browser to that very address with
      // the error (a client registered before the list, for instance).
      res
        .status(400)
        .type("html")
        .send(
          renderMessagePage(
            "Connexion refusée",
            "Cet assistant demande à recevoir l'accès à une adresse qui n'est pas autorisée.",
          ),
        );
      return;
    }
    await this.limit(AUTHORIZE_LIMIT);
    const requestId = randomToken();
    const scopes = offeredScopes(params.scopes);
    const pending: PendingRequest = {
      clientId: client.client_id,
      clientName: client.client_name ?? "",
      redirectUri: params.redirectUri,
      codeChallenge: params.codeChallenge,
      state: params.state ?? null,
      scopes,
      expiresAt: this.now() + REQUEST_TTL_S * 1000,
    };
    await this.store.set("mcpAuthRequests", requestId, pending);
    res
      .status(200)
      .set("Cache-Control", "no-store")
      // The page grants an access: never inside someone else's.
      .set("X-Frame-Options", "DENY")
      .set("Content-Security-Policy", "frame-ancestors 'none'")
      .type("html")
      .send(
        renderConsentPage({
          requestId,
          clientName: pending.clientName,
          redirectHost: redirect.host,
          local: isLoopback(redirect),
          scopes: scopes.map((scope) => ({
            scope,
            label: SCOPES[scope].label,
            checked: SCOPES[scope].preselected,
          })),
        }),
      );
  }

  private async takeRequest(requestId: unknown): Promise<PendingRequest> {
    const request =
      typeof requestId === "string" && ID_PATTERN.test(requestId)
        ? await this.store.take<PendingRequest>("mcpAuthRequests", requestId)
        : undefined;
    if (!request || request.expiresAt < this.now()) {
      throw new InvalidRequestError(
        "Cette demande a expiré ou a déjà servi : relancez la connexion depuis l'assistant.",
      );
    }
    return request;
  }

  /**
   * The owner approved on the consent page, ticking what he grants among the
   * offered scopes: returns where to send the browser.
   */
  async approve(requestId: unknown, idToken: unknown, chosen?: unknown): Promise<string> {
    // The account is checked before the request is used, so that signing in
    // with the wrong account first leaves the request open for the right one.
    const verdict =
      typeof idToken === "string" && idToken ? await this.owner.verifyOwnerIdToken(idToken) : null;
    if (!verdict || "refused" in verdict) {
      throw new AccessDeniedError(
        verdict?.refused ?? "Seul le compte propriétaire peut autoriser cet accès.",
      );
    }
    const owner = verdict;
    if (Array.isArray(chosen) && chosen.length === 0) {
      throw new InvalidRequestError("Cochez au moins un accès à accorder.");
    }
    const request = await this.takeRequest(requestId);
    const scopes = approvedScopes(request.scopes, chosen);
    if (!scopes.length) throw new InvalidRequestError("Aucun des accès cochés n'était demandé.");
    await this.keepClient(request.clientId);
    const code = randomToken();
    const record: CodeRecord = {
      clientId: request.clientId,
      redirectUri: request.redirectUri,
      codeChallenge: request.codeChallenge,
      scopes,
      uid: owner.uid,
      expiresAt: this.now() + CODE_TTL_S * 1000,
    };
    await this.store.set("mcpCodes", tokenKey(code), record);
    const url = new URL(request.redirectUri);
    url.searchParams.set("code", code);
    if (request.state) url.searchParams.set("state", request.state);
    return url.href;
  }

  /** An approved client no longer expires: its connector comes back with it. */
  private async keepClient(clientId: string) {
    const client = await this.store.get<ClientRecord>("mcpClients", clientId);
    if (!client) {
      throw new InvalidRequestError("Cette demande a expiré : relancez la connexion.");
    }
    if (client.expiresAt === undefined) return;
    delete client.expiresAt;
    await this.store.set("mcpClients", clientId, client);
  }

  /** The owner refused: the client hears `access_denied`. */
  async deny(requestId: unknown): Promise<string> {
    const request = await this.takeRequest(requestId);
    const url = new URL(request.redirectUri);
    url.searchParams.set("error", "access_denied");
    if (request.state) url.searchParams.set("state", request.state);
    return url.href;
  }

  private async liveCode(client: OAuthClientInformationFull, code: string): Promise<CodeRecord> {
    const record = await this.store.get<CodeRecord>("mcpCodes", tokenKey(code));
    if (!record || record.clientId !== client.client_id || record.expiresAt < this.now()) {
      throw new InvalidGrantError("Invalid or expired authorization code.");
    }
    return record;
  }

  async challengeForAuthorizationCode(client: OAuthClientInformationFull, code: string) {
    return (await this.liveCode(client, code)).codeChallenge;
  }

  async exchangeAuthorizationCode(
    client: OAuthClientInformationFull,
    code: string,
    _codeVerifier?: string,
    redirectUri?: string,
    resource?: URL,
  ): Promise<OAuthTokens> {
    this.checkResource(resource);
    const record = await this.store.take<CodeRecord>("mcpCodes", tokenKey(code));
    if (!record || record.clientId !== client.client_id || record.expiresAt < this.now()) {
      throw new InvalidGrantError("Invalid or expired authorization code.");
    }
    if (redirectUri !== undefined && redirectUri !== record.redirectUri) {
      throw new InvalidGrantError("redirect_uri does not match the authorization request.");
    }
    return this.issueTokens({
      clientId: client.client_id,
      scopes: record.scopes,
      uid: record.uid,
      connection: randomBytes(9).toString("base64url"),
      approvedAt: this.now(),
    });
  }

  async exchangeRefreshToken(
    client: OAuthClientInformationFull,
    refreshToken: string,
    scopes?: string[],
    resource?: URL,
  ): Promise<OAuthTokens> {
    this.checkResource(resource);
    const record = await this.store.take<TokenRecord>("mcpTokens", tokenKey(refreshToken));
    if (
      !record ||
      record.kind !== "refresh" ||
      record.clientId !== client.client_id ||
      record.expiresAt < this.now()
    ) {
      throw new InvalidGrantError("Invalid or expired refresh token.");
    }
    if (!(await this.owner.isStillOwner(record.uid))) {
      throw new InvalidGrantError("The account that approved this access can no longer grant it.");
    }
    const kept = narrowScopes(record.scopes, scopes);
    if (!kept.length) throw new InvalidGrantError("No scope left to grant.");
    return this.issueTokens({
      clientId: client.client_id,
      scopes: kept,
      uid: record.uid,
      // A connection made before connections had an id gets one here.
      connection: record.connection ?? randomBytes(9).toString("base64url"),
      ...(record.approvedAt === undefined ? {} : { approvedAt: record.approvedAt }),
    });
  }

  private async issueTokens(grant: Grant): Promise<OAuthTokens> {
    const accessToken = randomToken();
    const refreshToken = randomToken();
    const now = this.now();
    const access: TokenRecord = {
      ...grant,
      kind: "access",
      expiresAt: now + ACCESS_TTL_S * 1000,
    };
    const refresh: TokenRecord = {
      ...grant,
      kind: "refresh",
      expiresAt: now + REFRESH_TTL_S * 1000,
    };
    await Promise.all([
      this.store.set("mcpTokens", tokenKey(accessToken), access),
      this.store.set("mcpTokens", tokenKey(refreshToken), refresh),
    ]);
    return {
      access_token: accessToken,
      token_type: "Bearer",
      expires_in: ACCESS_TTL_S,
      refresh_token: refreshToken,
      scope: grant.scopes.join(" "),
    };
  }

  async verifyAccessToken(token: string): Promise<AuthInfo> {
    const record = token
      ? await this.store.get<TokenRecord>("mcpTokens", tokenKey(token))
      : undefined;
    if (!record || record.kind !== "access" || record.expiresAt < this.now()) {
      throw new InvalidTokenError("Invalid or expired access token.");
    }
    return {
      token,
      clientId: record.clientId,
      scopes: record.scopes,
      expiresAt: Math.floor(record.expiresAt / 1000),
      resource: this.resource,
    };
  }

  /**
   * Revoking either token of a connection revokes both: an access token cut
   * alone would come back at the next refresh.
   */
  async revokeToken(client: OAuthClientInformationFull, request: OAuthTokenRevocationRequest) {
    const key = tokenKey(request.token);
    const record = await this.store.get<TokenRecord>("mcpTokens", key);
    if (!record || record.clientId !== client.client_id) return;
    await cutConnection(this.store, record);
    await this.store.delete("mcpTokens", key);
  }
}
