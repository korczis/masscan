//! The HTTP projection, on one address: the API with a route per operation, OpenAPI and GraphQL;
//! MCP over HTTP; and the web page with its own way to the same operations. Each of the three is
//! there only when the operator chose it.

use crate::contract::{API, Contract, Effect, Mode, Operation, scalar};
use crate::engine::{Engine, Serving, Told, told};
use crate::fault::{Code, Fault};
use crate::service::Surfaces;
use crate::{graphql, mcp, ws};
use async_graphql::dynamic::Schema;
use axum::Router;
use axum::body::{Body, Bytes, to_bytes};
use axum::extract::ws::WebSocketUpgrade;
use axum::extract::{Query, RawPathParams, Request, State};
use axum::http::{HeaderMap, HeaderValue, StatusCode, header};
use axum::middleware::{Next, from_fn_with_state};
use axum::response::Response;
use axum::routing::{MethodFilter, MethodRouter, get, on, post};
use base64::Engine as _;
use base64::engine::general_purpose::URL_SAFE_NO_PAD as BASE64URL;
use futures_util::stream::{Stream, StreamExt, iter, once, unfold};
use serde_json::{Map, Value, json};
use std::collections::BTreeMap;
use std::convert::Infallible;
use std::future::{Future, ready};
use std::sync::Arc;
use std::time::Duration;
use tokio::sync::OwnedSemaphorePermit;
use tokio::sync::mpsc::{Receiver, channel};

const MAX_BODY: usize = 32 << 20;
const KEEP_ALIVE: Duration = Duration::from_secs(15);

/// Where the web page reaches the operations, so that it works without the API.
const PAGE: &str = "/web/v1/";
const HTML: &str = "text/html; charset=utf-8";
const JS: &str = "text/javascript";
const CSS: &str = "text/css";

/// What each surface needs of the files built into this program; a file may serve two.
const API_FILES: [File; 8] = [
    ("/swagger", HTML, include_bytes!("../../../web/dist/swagger.html")),
    ("/swagger.js", JS, include_bytes!("../../../web/src/swagger.js")),
    ("/swagger-ui.js", JS, include_bytes!("../../../web/dist/swagger-ui.js")),
    ("/swagger-ui.css", CSS, include_bytes!("../../../web/dist/swagger-ui.css")),
    ("/graphiql", HTML, include_bytes!("../../../web/dist/graphiql.html")),
    ("/graphiql.js", JS, include_bytes!("../../../web/src/graphiql.js")),
    ("/graphiql-ui.js", JS, include_bytes!("../../../web/dist/graphiql-ui.js")),
    ("/graphiql-ui.css", CSS, include_bytes!("../../../web/dist/graphiql-ui.css")),
];
const PAGE_FILES: [File; 10] = [
    ("/", HTML, include_bytes!("../../../web/src/index.html")),
    ("/app.js", JS, include_bytes!("../../../web/src/app.js")),
    ("/ide.js", JS, include_bytes!("../../../web/src/ide.js")),
    ("/capture.js", JS, include_bytes!("../../../web/src/capture.js")),
    ("/editor.js", JS, include_bytes!("../../../web/dist/editor.js")),
    ("/flow.js", JS, include_bytes!("../../../web/dist/flow.js")),
    ("/elk-worker.js", JS, include_bytes!("../../../web/dist/elk-worker.js")),
    ("/highlight.js", JS, include_bytes!("../../../web/dist/highlight.js")),
    ("/echarts.js", JS, include_bytes!("../../../web/dist/echarts.js")),
    ("/flowbite.js", JS, include_bytes!("../../../web/dist/flowbite.js")),
];
// webmcp.js also holds the tab's token and the reading of events, which the two editors use.
const SHARED_FILES: [File; 4] = [
    ("/webmcp.js", JS, include_bytes!("../../../web/src/webmcp.js")),
    ("/app.css", CSS, include_bytes!("../../../web/dist/app.css")),
    ("/theme.js", JS, include_bytes!("../../../web/src/theme.js")),
    ("/icon.svg", "image/svg+xml", include_bytes!("../../../web/src/icon.svg")),
];
/// Open to a supervisor and to whoever is about to send a token.
const OPEN: [&str; 2] = ["/healthz", "/readyz"];

type File = (&'static str, &'static str, &'static [u8]);

pub struct Site {
    pub engine: Arc<Engine>,
    /// Names this server answers to; anything else in `Host` is a rebinding attempt.
    pub hosts: Vec<String>,
    pub surfaces: Surfaces,
    /// Where it answers, for those who ask what is served.
    pub address: String,
}

type Shared = Arc<Site>;

/// Which surface a path belongs to, whether or not that surface is on.
fn surface_of(path: &str) -> Option<&'static str> {
    let of = |files: &[File]| files.iter().any(|(p, ..)| *p == path);
    let described = ["/openapi.json", "/schema.graphql", "/graphql"].contains(&path);
    if described || path.starts_with(API) || of(&API_FILES) {
        Some("api")
    } else if path == "/mcp" {
        Some("mcp")
    } else if path == "/webmcp.json" || path.starts_with(PAGE) || of(&PAGE_FILES) {
        Some("webmcp")
    } else {
        None
    }
}

/// The operations as routes under `prefix`. Every prefix leads to the same engine.
fn operations(contract: &'static Contract, prefix: &'static str) -> Router<Shared> {
    let mut routes: BTreeMap<String, MethodRouter<Shared>> = BTreeMap::new();
    for op in &contract.operations {
        let filter = match op.method.as_str() {
            "GET" => MethodFilter::GET,
            "DELETE" => MethodFilter::DELETE,
            _ => MethodFilter::POST,
        };
        let handler = move |State(site): State<Shared>,
                            path: RawPathParams,
                            query: Query<Vec<(String, String)>>,
                            request: Request| async move {
            let done = operate(&site, op, prefix, &path, query.0, request).await;
            done.unwrap_or_else(|f| fault(&f))
        };
        let path = at(&op.path, prefix);
        let route = routes.remove(&path).unwrap_or_default();
        routes.insert(path, route.merge(on(filter, handler)));
    }
    routes.into_iter().fold(Router::new(), |router, (path, route)| router.route(&path, route))
}

/// The path of an operation under another prefix than the API's.
fn at(path: &str, prefix: &str) -> String {
    path.replacen(API, prefix, 1)
}

/// A route that always answers the same.
fn fixed(kind: &'static str, body: impl Into<Bytes>) -> MethodRouter<Shared> {
    let body = body.into();
    get(move || async move { respond(200, kind, body) })
}

fn files(files: &[File]) -> Router<Shared> {
    files.iter().fold(Router::new(), |r, (path, kind, bytes)| r.route(path, fixed(kind, *bytes)))
}

pub fn router(site: Shared) -> Router {
    let (contract, on) = (site.engine.contract, site.surfaces);
    let serving = Serving { surfaces: on.names(), address: Some(site.address.clone()) };
    site.engine.serving.get_or_init(|| serving);
    let mut router = Router::new();
    if on.api {
        let graph = graphql::schema(contract);
        router = router
            .merge(operations(contract, API))
            .merge(files(&API_FILES))
            .route("/openapi.json", fixed(JSON, openapi(contract).to_string()))
            .route("/schema.graphql", fixed("text/plain", graph.sdl()))
            .route(
                "/graphql",
                post({
                    let graph = graph.clone();
                    move |site, request| graphql_post(graph, site, request)
                })
                .get(
                    move |State(site): State<Shared>, socket: WebSocketUpgrade| async move {
                        let engine = site.engine.clone();
                        socket
                            .protocols([ws::GRAPHQL])
                            .max_message_size(MAX_BODY)
                            .on_upgrade(move |s| ws::graphql(s, engine, graph))
                    },
                ),
            )
            .route(&format!("{API}ws"), get(|site, socket| socket_of(site, socket, "http")));
    }
    if on.mcp {
        router = router.route("/mcp", post(mcp_post));
    }
    if on.webmcp {
        let mut page = webmcp(contract);
        page["surfaces"] = json!(on.names());
        router = router
            .merge(operations(contract, PAGE))
            .route(&format!("{PAGE}ws"), get(|site, socket| socket_of(site, socket, "web")))
            .merge(files(&PAGE_FILES))
            .route("/webmcp.json", fixed(JSON, page.to_string()));
    }
    if on.api || on.webmcp {
        router = router.merge(files(&SHARED_FILES));
    }
    if on.api && !on.webmcp {
        // Without the page, its place shows what there is to read.
        router = router.route("/", get(|| async { moved("/swagger") }));
    }
    router
        .route("/healthz", fixed("text/plain", &b"ok\n"[..]))
        .route("/readyz", get(readyz))
        .fallback(move |request: Request| async move { fault(&missing(request.uri().path(), on)) })
        .layer(from_fn_with_state(site.clone(), guard))
        .with_state(site)
}

/// The operations' socket ([`ws`]); the page's records the page as the caller.
async fn socket_of(
    State(site): State<Shared>,
    socket: WebSocketUpgrade,
    caller: &'static str,
) -> Response {
    let engine = site.engine.clone();
    socket
        .protocols([ws::OPERATIONS])
        .max_message_size(MAX_BODY)
        .on_upgrade(move |s| ws::operations(s, engine, caller))
}

fn missing(path: &str, on: Surfaces) -> Fault {
    let why = match surface_of(path) {
        Some(surface) if !on.names().contains(&surface) => {
            format!("{path} belongs to a surface that is off; --{surface} serves it")
        }
        _ => "no such route; /openapi.json lists those of --api, /readyz the surfaces".into(),
    };
    Fault::new(Code::NotFound, why)
}

fn moved(to: &'static str) -> Response {
    let mut response = respond(307, "text/plain", Body::empty());
    response.headers_mut().insert(header::LOCATION, HeaderValue::from_static(to));
    response
}

/// Whether a supervisor may send work here. It names no path, address or range, because anyone
/// who reaches the port may ask.
async fn readyz(State(site): State<Shared>) -> Response {
    let (ready, body) = site.engine.readiness();
    respond(if ready { 200 } else { 503 }, JSON, body.to_string())
}

const JSON: &str = "application/json";

fn respond(status: u16, kind: &str, body: impl Into<Body>) -> Response {
    let mut response = Response::new(body.into());
    *response.status_mut() =
        StatusCode::from_u16(status).unwrap_or(StatusCode::INTERNAL_SERVER_ERROR);
    response.headers_mut().insert(
        header::CONTENT_TYPE,
        HeaderValue::from_str(kind).expect("a content type is ASCII"),
    );
    response
}

fn fault(f: &Fault) -> Response {
    respond(f.code.status(), JSON, f.json().to_string())
}

/// Why a request may not come in: who is addressed, from which page, and with which token.
fn turned_away(site: &Site, request: &Request) -> Option<Fault> {
    let path = request.uri().path();
    // A supervisor asks by whatever address it has, and these two say nothing about the machine.
    if OPEN.contains(&path) {
        return None;
    }
    let text = |name: header::HeaderName| request.headers().get(name).and_then(|v| v.to_str().ok());
    let host = text(header::HOST).unwrap_or_default();
    let name = host
        .rsplit_once(':')
        .filter(|(_, p)| p.bytes().all(|b| b.is_ascii_digit()))
        .map_or(host, |(h, _)| h);
    if !site.hosts.iter().any(|h| h.eq_ignore_ascii_case(name)) {
        return Some(Fault::new(
            Code::ScopeDenied,
            "this server does not answer to that Host; see --public-host",
        ));
    }
    if text(header::ORIGIN).is_some_and(|o| o.split_once("://").is_none_or(|(_, h)| h != host)) {
        return Some(Fault::new(Code::ScopeDenied, "requests from another origin are refused"));
    }
    let files = API_FILES.iter().chain(&PAGE_FILES).chain(&SHARED_FILES);
    let open = files.into_iter().any(|(p, ..)| *p == path);
    // A browser cannot set Authorization on a WebSocket; it offers the token as a subprotocol.
    let offered = text(header::SEC_WEBSOCKET_PROTOCOL).and_then(|v| {
        let named = v.split(',').find_map(|p| p.trim().strip_prefix(ws::BEARER))?;
        String::from_utf8(BASE64URL.decode(named).ok()?).ok()
    });
    let token =
        text(header::AUTHORIZATION).and_then(|v| v.strip_prefix("Bearer ")).or(offered.as_deref());
    let refused = !open && !site.engine.policy.token_matches(token);
    refused.then(|| {
        Fault::new(Code::Unauthorized, "send the operator's token as Authorization: Bearer")
    })
}

async fn guard(State(site): State<Shared>, request: Request, next: Next) -> Response {
    let mut response = match turned_away(&site, &request) {
        Some(f) => fault(&f),
        None => next.run(request).await,
    };
    let csp = "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; frame-ancestors 'none'; base-uri 'none'";
    for (name, value) in [
        ("content-security-policy", csp),
        ("x-content-type-options", "nosniff"),
        ("referrer-policy", "no-referrer"),
        ("cache-control", "no-store"),
    ] {
        response.headers_mut().insert(name, HeaderValue::from_static(value));
    }
    response
}

/// The body as JSON. It must say so, which also keeps foreign pages from posting plain forms.
async fn body(request: Request) -> Result<Value, Fault> {
    let json = request
        .headers()
        .get(header::CONTENT_TYPE)
        .and_then(|v| v.to_str().ok())
        .is_some_and(|v| v.starts_with(JSON));
    let bytes = to_bytes(request.into_body(), MAX_BODY).await;
    let bytes =
        bytes.map_err(|_| Fault::invalid(format!("the body is larger than {MAX_BODY} bytes")))?;
    if bytes.is_empty() {
        return Ok(json!({}));
    }
    if !json {
        return Err(Fault::invalid("send the body as application/json"));
    }
    serde_json::from_slice(&bytes).map_err(|e| Fault::invalid(format!("the body is not JSON: {e}")))
}

/// Which surface asked, for the job's record. It names, it never authorises.
fn caller(headers: &HeaderMap) -> &'static str {
    match headers.get("x-masscan-surface").map(HeaderValue::as_bytes) {
        Some(b"webmcp") => "webmcp",
        Some(b"web") => "web",
        Some(b"cli") => "cli",
        _ => "http",
    }
}

async fn operate(
    site: &Site,
    op: &'static Operation,
    prefix: &str,
    path: &RawPathParams,
    query: Vec<(String, String)>,
    request: Request,
) -> Result<Response, Fault> {
    let caller = caller(request.headers());
    let resumed = resumed(op, request.headers());
    // This way in is made for the page: another site's page cannot set that header. It is not a
    // wall against a program, which can say what it likes; whoever may come in at all was decided
    // by the address, the token and the policy, and they are the same here.
    if prefix == PAGE && !["web", "webmcp"].contains(&caller) {
        return Err(Fault::new(
            Code::ScopeDenied,
            "this way in is made for the web page; --api serves programs",
        ));
    }
    let mut input = match op.method.as_str() {
        "POST" => body(request).await?,
        _ => {
            let typed = |(k, v): (String, String)| {
                let schema = op.input.get(&k).cloned().unwrap_or_default();
                let value = scalar(&site.engine.contract.expand(&schema, None), &v);
                (k, value)
            };
            Value::Object(query.into_iter().map(typed).collect::<Map<_, _>>())
        }
    };
    if let Some(input) = input.as_object_mut() {
        input.extend(path.iter().map(|(k, v)| (k.to_owned(), json!(v))));
        // A cursor the request names itself wins over the one its client kept.
        if let Some((name, at)) = resumed {
            input.entry(name).or_insert(json!(at));
        }
    }
    let engine = site.engine.clone();
    if op.mode == Mode::Stream {
        let permit = engine.open_stream()?;
        let (sink, events) = channel(64);
        let call = async move { engine.call(&op.id, input, caller, Some(sink)).await };
        let end = |answer: Result<Value, Fault>| match answer {
            Ok(v) => Ok(frame("done", None, &v)),
            Err(f) => Err(f),
        };
        // A job's event is named by its type, which the server writes. A capture's event has a
        // kind instead, which a handler may have written: it stays in the data, where JSON
        // escapes it, and the frame is called `event`, so that no handler names a frame.
        let each = |event: Value| {
            frame(event["type"].as_str().unwrap_or("event"), event["seq"].as_u64(), &event)
        };
        return stream(call, events, each, end, permit).await;
    }
    let answer = engine.call(&op.id, input, caller, None).await?;
    let mut response =
        respond(if op.mode == Mode::Job { 202 } else { 200 }, JSON, answer.to_string());
    if op.mode == Mode::Job {
        let location = format!("{prefix}jobs/{}", answer["id"].as_str().unwrap_or_default());
        response
            .headers_mut()
            .insert(header::LOCATION, HeaderValue::from_str(&location).expect("a job id is ASCII"));
    }
    Ok(response)
}

/// Where a client that lost a stream was, from the `Last-Event-ID` it sends again (EventSource does
/// so on its own when it reconnects), as the input the operation reads it from: the last id seen is
/// a job's `after`, and the one after it a session's `cursor`. A stream nothing resumes, or an id
/// that is no number, names nothing, and the stream starts where its input says.
fn resumed(op: &Operation, headers: &HeaderMap) -> Option<(String, u64)> {
    if op.mode != Mode::Stream {
        return None;
    }
    let seen: u64 = headers.get("last-event-id")?.to_str().ok()?.trim().parse().ok()?;
    if op.input.contains_key("after") {
        Some(("after".to_owned(), seen))
    } else if op.input.contains_key("cursor") {
        Some(("cursor".to_owned(), seen + 1))
    } else {
        None
    }
}

/// One server-sent event.
fn frame(event: &str, id: Option<u64>, data: &Value) -> String {
    let id = id.map_or(String::new(), |id| format!("id: {id}\n"));
    format!("{id}event: {event}\ndata: {data}\n\n")
}

/// Frames as server-sent events, with a comment now and then so that nobody between gives up on a
/// quiet scan. Dropping the body drops the frames.
/// The stream's turn (`permit`) is held as long as the body is, and given back with it.
fn sse(
    frames: impl Stream<Item = String> + Send + 'static,
    permit: OwnedSemaphorePermit,
) -> Response {
    let frames = unfold((Box::pin(frames), permit), |(mut frames, permit)| async move {
        let frame = match tokio::time::timeout(KEEP_ALIVE, frames.next()).await {
            Ok(frame) => frame?,
            Err(_) => ": still here\n\n".to_owned(),
        };
        Some((Ok::<_, Infallible>(frame), (frames, permit)))
    });
    let mut response = respond(200, "text/event-stream", Body::from_stream(frames));
    response.headers_mut().insert("x-accel-buffering", HeaderValue::from_static("no"));
    response
}

/// Streams a call's events and then its end. A call that fails before its first event is an
/// ordinary error response.
async fn stream<T: Send + 'static>(
    call: impl Future<Output = T> + Send + 'static,
    events: Receiver<Value>,
    each: fn(Value) -> String,
    end: fn(T) -> Result<String, Fault>,
    permit: OwnedSemaphorePermit,
) -> Result<Response, Fault> {
    let write = move |said: Told<T>| match said {
        Told::Event(event) => Ok(each(event)),
        Told::End(answer) => end(answer),
    };
    let mut said = Box::pin(told(call, events).map(write));
    let first = said.next().await.expect("a call ends")?;
    let rest = said.map(|s| s.unwrap_or_else(|f| frame("error", None, &f.json())));
    Ok(sse(once(ready(first)).chain(rest), permit))
}

fn wants_events(headers: &HeaderMap) -> bool {
    let accept = headers.get(header::ACCEPT).and_then(|v| v.to_str().ok());
    accept.is_some_and(|a| a.contains("text/event-stream"))
}

/// GraphQL over HTTP: JSON, or server-sent events when asked for them, which a subscription needs.
/// The frames are those of the GraphQL over SSE protocol: `next` each time, then `complete`.
async fn graphql_post(graph: Schema, State(site): State<Shared>, request: Request) -> Response {
    let events = wants_events(request.headers());
    let asked = body(request).await.and_then(|v| {
        let asked = serde_json::from_value::<async_graphql::Request>(v);
        asked.map_err(|e| Fault::invalid(format!("not a GraphQL request: {e}")))
    });
    let asked = match asked {
        Ok(asked) => asked.data(site.engine.clone()),
        Err(f) => return fault(&f),
    };
    if !events {
        return respond(200, JSON, json!(graph.execute(asked).await).to_string());
    }
    let permit = match site.engine.open_stream() {
        Ok(permit) => permit,
        Err(f) => return fault(&f),
    };
    let next = graph.execute_stream(asked).map(|answer| frame("next", None, &json!(answer)));
    sse(next.chain(iter(["event: complete\ndata: \n\n".to_owned()])), permit)
}

async fn mcp_post(State(site): State<Shared>, headers: HeaderMap, request: Request) -> Response {
    let message = match body(request).await {
        Ok(message) => message,
        Err(f) => return respond(
            400,
            JSON,
            json!({"jsonrpc": "2.0", "id": null, "error": {"code": -32700, "message": f.message}})
                .to_string(),
        ),
    };
    let text = |name: &str| headers.get(name).and_then(|v| v.to_str().ok()).map(str::to_owned);
    let repeated = mcp::Headers {
        version: text("mcp-protocol-version"),
        method: text("mcp-method"),
        name: text("mcp-name"),
    };
    let request = match mcp::Request::read(&message, Some(&repeated)) {
        Ok(Some(request)) => request,
        Ok(None) => return respond(202, JSON, Body::empty()),
        Err(refusal) => return respond(refusal.status, JSON, refusal.body.to_string()),
    };
    let engine = site.engine.clone();
    if wants_events(&headers) && request.streams(engine.contract) {
        let permit = match engine.open_stream() {
            Ok(permit) => permit,
            Err(f) => return fault(&f),
        };
        let (out, events) = channel(64);
        let call = async move {
            mcp::answer(&engine, request, "mcp", Some(out)).await.unwrap_or_else(|r| r.body)
        };
        let message = |v: Value| format!("event: message\ndata: {v}\n\n");
        let end = |v: Value| Ok(format!("event: message\ndata: {v}\n\n"));
        return stream(call, events, message, end, permit).await.unwrap_or_else(|f| fault(&f));
    }
    match mcp::answer(&engine, request, "mcp", None).await {
        Ok(v) => respond(200, JSON, v.to_string()),
        Err(refusal) => respond(refusal.status, JSON, refusal.body.to_string()),
    }
}

/// What the web page registers as WebMCP tools: the MCP tools, plus the route each one calls,
/// `path` in the API and `page` from the page itself.
pub fn webmcp(contract: &'static Contract) -> Value {
    let mut tools = mcp::tools(contract);
    let graph = graphql::schema(contract);
    for (tool, op) in tools.iter_mut().zip(&contract.operations) {
        tool["annotations"] = json!({
            "readOnlyHint": matches!(op.effect, Effect::Read | Effect::Process),
            "untrustedContentHint": true,
            "consequentialHint": op.destructive || op.effect == Effect::Network,
        });
        tool["route"] = json!({"id": op.id, "method": op.method, "path": op.path, "page": at(&op.path, PAGE), "mode": op.mode, "cli": format!("masscand {}", op.command()), "graphql": graphql::query(&graph, op)});
        if op.mode == Mode::Stream {
            streamed(tool);
        }
    }
    json!({"fingerprint": contract.fingerprint, "tools": tools})
}

/// Events a WebMCP answer of a stream carries at most; `STREAMED` in web/src/webmcp.js.
pub const STREAMED: usize = 256;

/// A stream's WebMCP answer: the events seen on the way as well as the end, so that an agent
/// is not told it observed a run whose steps were dropped.
fn streamed(tool: &mut Value) {
    let result = tool["outputSchema"].take();
    let event =
        json!({"type": "object", "description": "One event of the stream, as the server sent it."});
    tool["outputSchema"] = json!({
        "type": "object", "additionalProperties": false, "required": ["events", "missed", "result"],
        "description": format!("The events of the stream, the newest {STREAMED} of them, and what it ended with."),
        "properties": {
            "events": {"type": "array", "maxItems": STREAMED, "items": event, "description": "Oldest first."},
            "missed": {"type": "integer", "minimum": 0, "description": "Events of the stream before the first one here."},
            "result": result,
        },
    });
    let said = tool["description"].as_str().unwrap_or_default().to_owned();
    tool["description"] = json!(format!(
        "{said} The answer carries the events seen on the way, the newest {STREAMED}, and how many came before them."
    ));
}

/// OpenAPI 3.1 of every route, from the same contract the router is built from.
pub fn openapi(contract: &Contract) -> Value {
    const AT: &str = "#/components/schemas/";
    let mut paths = Map::new();
    for op in &contract.operations {
        let mut spec = json!({
            "operationId": op.id, "summary": op.title, "description": op.summary,
            "tags": [op.id.split('.').next()],
            "x-masscan": {"effect": op.effect, "mode": op.mode, "mcp": op.tool(), "graphql": op.graphql(), "cli": format!("masscand {}", op.command())},
        });
        let in_path = |name: &str| op.path.contains(&format!("{{{name}}}"));
        let parameters: Vec<Value> = op.input.iter().filter(|(k, _)| op.method != "POST" || in_path(k)).map(|(k, schema)| {
            let place = if in_path(k) { "path" } else { "query" };
            let schema = contract.expand(schema, Some(AT));
            let mut parameter = json!({"name": k, "in": place, "required": op.required.contains(k), "schema": schema});
            if let Some(example) = op.example.get(k) {
                parameter["example"] = example.clone();
            }
            parameter
        }).collect();
        spec["parameters"] = json!(parameters);
        let mut schema = contract.input_schema(op, Some(AT));
        for name in op.input.keys().filter(|k| in_path(k)) {
            schema["properties"].as_object_mut().expect("an object schema").remove(name);
            schema.as_object_mut().expect("an object schema").remove("required");
        }
        if op.method == "POST" && schema["properties"] != json!({}) {
            spec["requestBody"] = json!({"required": !op.required.is_empty(), "content": {JSON: {"schema": schema, "example": op.example}}});
        }
        let (status, kind) = match op.mode {
            Mode::Sync => ("200", JSON),
            Mode::Job => ("202", JSON),
            Mode::Stream => ("200", "text/event-stream"),
        };
        let about = if op.mode == Mode::Stream {
            "Events named state, progress, record and log, then `done` with this value."
        } else {
            "The answer."
        };
        spec["responses"] = json!({
            status: {"description": about, "content": {kind: {"schema": contract.output_schema(op, Some(AT))}}},
            "default": {"description": "A refusal or a failure.", "content": {JSON: {"schema": {"$ref": format!("{AT}Error")}}}},
        });
        let path = paths.entry(op.path.clone()).or_insert_with(|| json!({}));
        path[op.method.to_ascii_lowercase()] = spec;
    }
    let schemas: Map<String, Value> = contract
        .definitions
        .iter()
        .map(|(k, v)| (k.clone(), contract.expand(v, Some(AT))))
        .collect();
    json!({
        "openapi": "3.1.0",
        "info": {
            "title": "masscan", "version": env!("CARGO_PKG_VERSION"),
            "description": "Every function of the masscan command line, derived from one contract.",
            "license": {"name": "AGPL-3.0-only", "identifier": "AGPL-3.0-only"},
        },
        "paths": paths,
        "components": {"schemas": schemas, "securitySchemes": {"token": {"type": "http", "scheme": "bearer"}}},
        "security": [{}, {"token": []}],
    })
}
