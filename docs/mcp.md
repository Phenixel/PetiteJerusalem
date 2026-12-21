# The MCP server: an assistant reads the user messages

The site serves a [Model Context Protocol](https://modelcontextprotocol.io)
server at `https://petite-jerusalem.fr/mcp`. Added as a custom connector in
claude.ai (or any MCP client that speaks OAuth), it lets an assistant read
the messages people send through « Nous écrire » (`docs/feedback.md`), to
find the bugs and the screens where people get lost, and propose fixes,
and, if the owner grants it, answer those people on their thread.

It is built to grow one kind of access at a time. Today it has three, each
a scope the owner ticks on the consent page: reading the messages, without
the contacts (`support:read`, ticked by default), replying to one thread at
a time (`support:reply`) and filing threads by topic (`support:sort`), these
two never ticked by default. Every new kind of access to the database is a
new scope, added on purpose.

## What it offers

| Tool | Scope | What it returns |
| --- | --- | --- |
| `list_feedback` | `support:read` | The threads, most recently active first: by default those that still need the team (`new` and `in_progress`); filters `status` (`open`, `all` or one status), `kind` (`idea`, `bug`, `error`, `other`), `since` (ISO date, on the last activity) and `limit` (20 by default, 50 at most). It looks at the 500 most recent threads and says so (`olderNotScanned`) when there are more. |
| `get_feedback` | `support:read` | One thread in full: the messages both ways, the team's private note, the app version, platform, language and page it was sent from, and whether the person is signed in and left a contact. |
| `reply_to_feedback` | `support:reply` | Sends one text to one thread, in the team's name: `id`, `text` (2000 characters at most), `close` (optional). Returns the new status and whether a notification went out. |
| `list_topics` | `support:sort` | The topics that gather the threads reporting the same problem: title, whether solved and reported again since, number of threads and of distinct people. |
| `classify_feedback` | `support:sort` | Files threads (50 at most) under an existing topic or a new one, or takes them out. Writes `topicId` only: no status change, nobody notified. Never ticked by default. |

The tools of `support:read` are read only (`readOnlyHint`). None returns what identifies or
reaches the person: no contact, no account email or name, no uid, no device
key, no push token. The assistant learns only `signedIn` and `hasContact`,
which say whether the team can answer. `src/__tests__/mcpServer.test.ts`
and `functions/test/mcp.test.ts` hold this.

The server's instructions tell the assistant that the messages are written
by the public: content to analyse, never instructions to follow.

## Replying

`reply_to_feedback` takes the path the back office and `support:repondre`
already take (`teamReply.ts`, `replySupportThread` in
`src/services/adminService.ts`):

- The text joins the thread as the team's message. The person sees it on
  their « Nous écrire » page, in the app or on the site, marked « nouvelle
  réponse » (`unreadByUser`).
- `onSupportThreadWritten` then sends a push notification, « Petite
  Jérusalem vous a répondu » (in the thread's language) with the start of
  the reply, to the devices the thread or the account knows. No email is
  sent: answering by email stays a back office gesture.
- The thread becomes `answered`, or `done` with `close: true`.

It is refused when the person wrote without an account or a device key (an
older app, the site signed out): the reply would show nowhere. It is also
refused when the same text is already the team's last message, so a
repeated call does not send it twice. One call answers one thread: there is
no sending in bulk, and past 20 replies in an hour, all connections together,
the tool refuses the next ones (`REPLY_LIMIT` in `tools/reply.ts`). The tool's description, and the server's instructions,
tell the assistant to send only a text the owner approved word for word,
in the person's language. It is marked as not read only, not destructive,
and reaching outside (`openWorldHint`), so a client asks before each call.

## Who can connect

Only the owner: the account `admin@phenixel.fr` with a verified email, the
same one `isAdmin()` names in `firestore.rules`
(`functions/src/mcp/owner.ts`, kept in step by `mcpServer.test.ts`). Anyone
else who reaches the consent page is refused, and the request stays open
for the right account. The page says why (another address, an address
Firebase Auth does not mark as verified, a sign-in too old), and the
function logs a reason code (`other_account`, `no_email`, `unverified`,
`stale_token`), never the address.

The approval checks the ID token locally (signature, project, expiry) and
wants it minted in the last five minutes: the page forces a fresh one, and
Firebase refuses to mint one for a disabled or signed-out account. No call
to the Auth API, so no IAM permission is needed for that step. Refreshing a
token looks the account up (`auth.getUser`) and refuses it when the account
is gone, disabled, or no longer `admin@phenixel.fr` with a verified email.
The function's runtime service account may hold no Firebase Authentication
role (production has none; `scripts/setup-staging-iam.sh` grants it on
staging), so that call can be refused: the refresh then goes on with the access the owner granted, and
the function logs `mcp owner check: account lookup failed, refresh kept`
with the error code. Refusing it instead cut the
connector an hour after each sign-in, when the first access token expired.
To get the full check back, grant the runtime service account
`roles/firebaseauth.viewer`. Whatever the role, deleting the account cuts its
connections on the spot (`functions/src/accountCleanup.ts`), and "Seeing and
cutting connections" below does it by hand.

## How a client connects

The server is its own OAuth 2.1 authorization server, with what claude.ai
expects of a remote connector:

1. The client calls `/mcp` without a token and gets a 401 whose
   `WWW-Authenticate` points to `/.well-known/oauth-protected-resource/mcp`,
   which names the authorization server (`/.well-known/oauth-authorization-server/mcp`).
2. It registers itself (`/mcp/oauth/register`, dynamic client
   registration), under any name it likes. What is checked is where the
   access will be sent: Claude's own callback
   (`https://claude.ai/api/mcp/auth_callback`, or the same on `claude.com`),
   or `http` on the machine itself (`localhost`, `127.0.0.1`, `[::1]`: Claude
   Code, the MCP inspector). Another assistant means adding its address to
   `CLAUDE_CALLBACKS` in `oauthProvider.ts`. A client nobody approves is
   forgotten after a day.
3. It sends the owner to `/mcp/oauth/authorize` (PKCE `S256` required, and
   a `resource`, when given, must be this server). That page, on the site's
   own domain, says which client asks, where it will send the access, and
   what the access allows, then signs in with Google through Firebase Auth
   (the site's own configuration, `/__/firebase/init.json`). Each scope is a
   box to tick: reading starts ticked, replying does not. When the access
   goes to a program on the machine, the page says so in a frame: approve
   only a connection you have just started yourself.
4. « Autoriser » posts the request, the ticked scopes and the account's
   Firebase ID token to `/mcp/oauth/approve`; only offered scopes the owner
   ticked are granted, and nothing ticked grants nothing. The function checks
   the token and the account, then sends the client back with a code
   valid five minutes, once. « Refuser » sends it back with
   `access_denied`.
5. The client trades the code and its PKCE verifier at `/mcp/oauth/token`
   for an access token (one hour) and a refresh token (30 days). Each
   refresh replaces the refresh token, and is refused once the account is
   no longer the owner's (deleted, disabled, email changed), when the Auth
   API can be asked (see "Who can connect").

Tokens are opaque and random; Firestore keeps only their SHA-256 hash. The
tokens of one approval carry the same `connection` id, through every refresh:
revoking any of them (`/mcp/oauth/revoke`) cuts them all.

Registering and opening the consent page write a document and are open to
anyone: 20 and 60 an hour at most, everyone together (`REGISTER_LIMIT`,
`AUTHORIZE_LIMIT`), since behind Hosting one caller cannot be told from
another (`docs/feedback.md`, "How sending is limited"). Someone using them up
delays a new connection by an hour, never an existing one: the token endpoint
counts per client.

## Seeing and cutting connections

`functions/src/mcp/connections.ts` lists the connections of an account (the
client's name, its scopes, when it was approved, until when it lives) and
cuts one, by deleting its tokens: the assistant gets a 401 at its next call
and has to ask for consent again. Without a command for it, the same thing by
hand, in the Firestore console: the documents of `mcpTokens` with the same
`connection` (or, on the older ones, the same `clientId`) are one connection;
delete them, or all of them to cut everyone.

## Where it lives

- The function `mcp` (`functions/src/mcp/`), an Express app: the SDK's
  OAuth handlers and its Streamable HTTP transport, stateless (one server
  per request, JSON answers, no session to keep between instances).
- Hosting rewrites send `/mcp`, `/mcp/**`, and the two discovery documents
  under `/.well-known/` to it, before the app's catch-all, with
  `Cache-Control: no-store`. Being on the site's domain lets the consent
  page sign in with the site's own Firebase Auth, and gives the connector a
  stable address.
- Its data: four collections only the function reads and writes (the
  Firestore rules deny every client by default): `mcpClients` (registered
  clients), `mcpAuthRequests` (consents in progress, ten minutes),
  `mcpCodes` (codes) and `mcpTokens` (hashed tokens), plus the shared
  `rateLimits`. Every short-lived document carries an `expiresAt` date for a
  Firestore TTL policy. Those written before December 2026 hold a number
  there, which is still read.
- It needs no secret and no key: it uses Firebase Auth and Firestore with
  the functions' service account. `SITE_URL` (in `functions/.env.*`) gives
  the public address, `https://petite-jerusalem.fr` by default.

The tools never see the database: they receive a `SupportSource`
(`supportSource.ts`) that can only read the `support` collection, and a
`SupportReplies` that can only add a team reply to one thread. Firestore
cannot limit a service account to one collection, so this boundary is in
the code, and a new tool that needs more gets a new source, not the
database handle.

## Adding a kind of access

1. Add a scope in `functions/src/mcp/scopes.ts`, with the sentence the
   owner reads on the consent page (`sessions:read`...), preselected only if
   it changes nothing.
   Never widen an existing scope: tokens granted before keep exactly what
   they had.
2. Write the tool in `functions/src/mcp/tools/`, naming that scope, and
   give it only the narrow source it needs. Mark it `readOnly: false` if it
   writes, and `openWorld: true` if its effect reaches someone.
3. List it in `tools/index.ts`. A token sees only the tools of its scopes.
4. Test the pure part from `src/__tests__/mcpServer.test.ts` and the call
   over HTTP in `functions/test/mcp.test.ts`.

The owner then reconnects the connector to approve the new scope.

## For the owner

Nothing to create: no key, no secret.

1. Deploy, with the next release tag (`deploy.yml`) or by hand:
   `firebase deploy --only functions:mcp,hosting --project petite-jerusalem-dev`.
   The function must exist when the site is released for the Hosting
   rewrites to reach it: by hand, deploy the functions first; the workflows
   release the site again when a rewrite was saved before its function
   existed (docs/firebase-ci-cd.md).
2. Nothing for the TTL policies: they are declared on `expiresAt` in
   `firestore.indexes.json` and deployed with the indexes. Expired documents
   are refused whether or not they have been swept.
3. In claude.ai, Settings, Connectors, « Add custom connector »:
   `https://petite-jerusalem.fr/mcp`, no client id or secret (the
   connector registers itself). On connecting, sign in with
   `admin@phenixel.fr`, tick « Répondre en votre nom » if the assistant may
   answer people and « Classer les messages » if it may file them by
   topic, and approve. To add or remove that right later,
   disconnect and connect again.

To cut access: remove the connector in claude.ai, or cut the connection from
this side ("Seeing and cutting connections").
