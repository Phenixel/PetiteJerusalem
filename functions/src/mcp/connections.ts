/**
 * The assistants connected to the MCP server, and how to cut one. A
 * connection is what one approval on the consent page gave: an access token
 * and a refresh token, replaced together every hour, under one `connection`
 * id. See docs/mcp.md, "Seeing and cutting connections".
 *
 * Tokens issued before connections had an id carry none: they are told apart
 * by their client, which registers anew each time it connects.
 */
import type { McpStore } from "./store";
import type { TokenRecord } from "./oauthProvider";

type Token = Pick<TokenRecord, "clientId" | "connection">;

async function deleteTokens(
  store: McpStore,
  field: "connection" | "clientId" | "uid",
  value: string,
  only: (token: TokenRecord) => boolean = () => true,
): Promise<number> {
  const tokens = await store.find<TokenRecord>("mcpTokens", field, value);
  const doomed = tokens.filter((token) => only(token.data));
  await Promise.all(doomed.map((token) => store.delete("mcpTokens", token.id)));
  return doomed.length;
}

/** Deletes every token of the connection this token belongs to. */
export function cutConnection(store: McpStore, token: Token): Promise<number> {
  return token.connection
    ? deleteTokens(store, "connection", token.connection)
    : deleteTokens(store, "clientId", token.clientId, (other) => !other.connection);
}

/** Every connection an account approved: used when the account is deleted. */
export function cutConnectionsOf(store: McpStore, uid: string): Promise<number> {
  return deleteTokens(store, "uid", uid);
}

export interface Connection {
  id: string;
  /** The name the client gave itself: anything, it proves nothing. */
  client: string;
  scopes: string[];
  approvedAt: number | null;
  /** When it can no longer renew itself, unless it does before. */
  expiresAt: number;
}

/** The live connections of an account, the most recently renewed first. */
export async function listConnections(
  store: McpStore,
  uid: string,
  now: number,
): Promise<Connection[]> {
  const tokens = await store.find<TokenRecord>("mcpTokens", "uid", uid);
  const connections = new Map<string, Connection>();
  for (const { data } of tokens) {
    if (data.expiresAt < now) continue;
    const id = data.connection ?? data.clientId;
    const known = connections.get(id);
    if (known) {
      known.expiresAt = Math.max(known.expiresAt, data.expiresAt);
      continue;
    }
    const client = await store.get<{ client_name?: string }>("mcpClients", data.clientId);
    connections.set(id, {
      id,
      client: client?.client_name ?? "",
      scopes: data.scopes,
      approvedAt: data.approvedAt ?? null,
      expiresAt: data.expiresAt,
    });
  }
  return [...connections.values()].sort((a, b) => b.expiresAt - a.expiresAt);
}
