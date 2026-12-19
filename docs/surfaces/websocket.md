# WebSockets

Every operation can also be called over one WebSocket. A connection carries up to 16 calls at
once, each with its own id, and a stream's events come in order as they happen. GraphQL has its own
socket, which speaks [graphql-transport-ws](https://github.com/enisdenjo/graphql-ws/blob/master/PROTOCOL.md),
the protocol GraphiQL and most GraphQL clients use for subscriptions. Server-sent events stay
as they are: a WebSocket is another door to the same engine, with the same scope, limits and
refusals ([jobs.md](jobs.md)).

| Path | Subprotocol | Carries | Recorded as |
|---|---|---|---|
| `/api/v1/ws` | `masscan.v1` | every operation of the contract | `http` |
| `/web/v1/ws` | `masscan.v1` | the same, for the web page | `web` |
| `/graphql` (GET) | `graphql-transport-ws` | queries, mutations and subscriptions | `graphql` |

Each socket is served only with its subprotocol named: the server answers with it, and with no
other. A message is one JSON object sent as text; anything else closes the connection with code
4400 and the reason.

## `masscan.v1`

The client sends:

| Message | Does |
|---|---|
| `{"type":"call","id":"1","operation":"jobs.stream","input":{"job":"…","after":4}}` | calls an operation; `input` is what its HTTP body or query would carry |
| `{"type":"stop","id":"1"}` | stops that call; for a stream that started its scan (`scan.stream`, `script.stream`), the scan is cancelled |
| `{"type":"ping"}` | the server answers `{"type":"pong"}` |

The server answers each call with its id:

| Message | Means |
|---|---|
| `{"type":"event","id":"1","event":{"seq":5,"time":…,"type":"progress","data":{…}}}` | one event of a stream, numbered as in [jobs.md](jobs.md) |
| `{"type":"done","id":"1","result":{…}}` | the call's answer; nothing more comes for that id |
| `{"type":"error","id":"1","error":{"code":"…","message":"…","retry":…,"details":[…]}}` | the refusal, with the code an HTTP answer carries in its body |
| `{"type":"stopped","id":"1"}` | the stop was carried out |

Each call ends once: with `done`, `error` or `stopped`, and nothing of it comes after. A stop that
meets a call already ending gets no reply; the call's own end is its answer. What a stopped call
had queued is dropped, not written.

An id in use is refused with `conflict`, a seventeenth call with `prerequisite_missing`, and a
stream past the server's bound of open streams the same way as over HTTP. Closing the connection
stops every call it carries, as closing a request does: a scan started over it is cancelled, a job
only followed over it runs on.

**After a lost connection**, call `jobs.stream` again with `after` set to the last `seq` you saw:
the events after it come, none twice. The web page does this by itself, up to three times, half
a second, one and two seconds apart, and says so only when the connection keeps going.

## The token

A server started with a token refuses the upgrade with 401 unless it carries it. A program sends
`Authorization: Bearer <token>`. A browser cannot set that header on a WebSocket, so the page offers
the token as one more subprotocol, `bearer.` followed by the token in base64url without padding;
the server reads it, never names it back, and the token appears in no address. A Host or
Origin the server does not allow is refused before the upgrade, as for any request.

## GraphQL

`connection_init` first; the server answers `connection_ack`. Then `subscribe` with an id and a
`payload` of `query`, `variables` and `operationName`: a subscription answers `next` for each event
and `complete` at its end, a query or a mutation one `next` and `complete`. `complete` from the
client stops a subscription, and the scan it started. `ping` gets `pong`.

As the protocol says, a `subscribe` before the init closes with 4401, a second init with 4429, an
id in use with 4409 and a message the protocol does not know with 4400. A subscription past the
server's bound of open streams gets an `error` with its id; the connection goes on.

GraphiQL (`/graphiql`) sends queries and mutations as a POST and subscribes over this socket. A
socket refused before it opened (a missing token, say) is asked again over HTTP, which says why.

## Not in OpenAPI

OpenAPI describes requests and answers, and a WebSocket is neither: the three paths above are
the description, and [`ws.rs`](../../rust/masscand/src/ws.rs) the implementation. Its tests,
[`tests/ws.rs`](../../rust/masscand/tests/ws.rs), run every line of it with a real client; the
page's own use of it is tested in a real browser by `tests/web/page.test.mjs`.
