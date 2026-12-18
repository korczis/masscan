//! The HTTP projection: a route per operation, OpenAPI, GraphQL and MCP over HTTP, and the web
//! interface.

use crate::contract::{Contract, Effect, Mode, Operation, scalar};
use crate::engine::{Engine, Told, told};
use crate::fault::{Code, Fault};
use crate::{graphql, mcp};
use async_graphql::dynamic::Schema;
use axum::Router;
use axum::body::{Body, Bytes, to_bytes};
use axum::extract::{Query, RawPathParams, Request, State};
use axum::http::{HeaderMap, HeaderValue, StatusCode, header};
use axum::middleware::{Next, from_fn_with_state};
use axum::response::Response;
use axum::routing::{MethodFilter, MethodRouter, get, on, post};
use futures_util::stream::{Stream, StreamExt, iter, once, unfold};
use serde_json::{Map, Value, json};
use std::collections::BTreeMap;
use std::convert::Infallible;
use std::future::{Future, ready};
use std::sync::Arc;
use std::time::Duration;
use tokio::sync::mpsc::{Receiver, channel};

const MAX_BODY: usize = 32 << 20;
const KEEP_ALIVE: Duration = Duration::from_secs(15);

const ASSETS: [(&str, &str, &[u8]); 20] = [
    ("/", "text/html; charset=utf-8", include_bytes!("../../../web/src/index.html")),
    ("/app.css", "text/css", include_bytes!("../../../web/dist/app.css")),
    ("/app.js", "text/javascript", include_bytes!("../../../web/src/app.js")),
    ("/ide.js", "text/javascript", include_bytes!("../../../web/src/ide.js")),
    ("/editor.js", "text/javascript", include_bytes!("../../../web/dist/editor.js")),
    ("/flow.js", "text/javascript", include_bytes!("../../../web/dist/flow.js")),
    ("/elk-worker.js", "text/javascript", include_bytes!("../../../web/dist/elk-worker.js")),
    ("/webmcp.js", "text/javascript", include_bytes!("../../../web/src/webmcp.js")),
    ("/echarts.js", "text/javascript", include_bytes!("../../../web/dist/echarts.js")),
    ("/theme.js", "text/javascript", include_bytes!("../../../web/src/theme.js")),
    ("/flowbite.js", "text/javascript", include_bytes!("../../../web/dist/flowbite.js")),
    ("/swagger", "text/html; charset=utf-8", include_bytes!("../../../web/dist/swagger.html")),
    ("/swagger.js", "text/javascript", include_bytes!("../../../web/src/swagger.js")),
    ("/swagger-ui.js", "text/javascript", include_bytes!("../../../web/dist/swagger-ui.js")),
    ("/swagger-ui.css", "text/css", include_bytes!("../../../web/dist/swagger-ui.css")),
    ("/graphiql", "text/html; charset=utf-8", include_bytes!("../../../web/dist/graphiql.html")),
    ("/graphiql.js", "text/javascript", include_bytes!("../../../web/src/graphiql.js")),
    ("/graphiql-ui.js", "text/javascript", include_bytes!("../../../web/dist/graphiql-ui.js")),
    ("/graphiql-ui.css", "text/css", include_bytes!("../../../web/dist/graphiql-ui.css")),
    ("/icon.svg", "image/svg+xml", include_bytes!("../../../web/src/icon.svg")),
];

pub struct Site {
    pub engine: Arc<Engine>,
    /// Names this server answers to; anything else in `Host` is a rebinding attempt.
    pub hosts: Vec<String>,
}

type Shared = Arc<Site>;

pub fn router(site: Shared) -> Router {
    let mut routes: BTreeMap<&str, MethodRouter<Shared>> = BTreeMap::new();
    for op in &site.engine.contract.operations {
        let filter = match op.method.as_str() {
            "GET" => MethodFilter::GET,
            "DELETE" => MethodFilter::DELETE,
            _ => MethodFilter::POST,
        };
        let handler = move |State(site): State<Shared>,
                            path: RawPathParams,
                            query: Query<Vec<(String, String)>>,
                            request: Request| async move {
            operate(&site, op, &path, query.0, request).await.unwrap_or_else(|f| fault(&f))
        };
        let route = routes.remove(op.path.as_str()).unwrap_or_default();
        routes.insert(&op.path, route.merge(on(filter, handler)));
    }
    let mut router = Router::new();
    for (path, route) in routes {
        router = router.route(path, route);
    }
    for (path, kind, bytes) in ASSETS {
        router = router
            .route(path, get(move || async move { respond(200, kind, Bytes::from_static(bytes)) }));
    }
    let contract = site.engine.contract;
    let (api, tools) =
        (Bytes::from(openapi(contract).to_string()), Bytes::from(webmcp(contract).to_string()));
    let graph = graphql::schema(contract);
    let sdl = Bytes::from(graph.sdl());
    router
        .route("/openapi.json", get(move || async move { respond(200, JSON, api) }))
        .route("/webmcp.json", get(move || async move { respond(200, JSON, tools) }))
        .route(
            "/healthz",
            get(|| async { respond(200, "text/plain", Bytes::from_static(b"ok\n")) }),
        )
        .route("/mcp", post(mcp_post))
        .route("/schema.graphql", get(move || async move { respond(200, "text/plain", sdl) }))
        .route("/graphql", post(move |site, request| graphql_post(graph, site, request)))
        .fallback(|| async {
            fault(&Fault::new(Code::NotFound, "no such route; GET /openapi.json lists them"))
        })
        .layer(from_fn_with_state(site.clone(), guard))
        .with_state(site)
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
    let path = request.uri().path();
    let open = ASSETS.iter().any(|(p, ..)| *p == path) || path == "/healthz";
    let token = text(header::AUTHORIZATION).and_then(|v| v.strip_prefix("Bearer "));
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
    path: &RawPathParams,
    query: Vec<(String, String)>,
    request: Request,
) -> Result<Response, Fault> {
    let caller = caller(request.headers());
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
    }
    let engine = site.engine.clone();
    if op.mode == Mode::Stream {
        let (sink, events) = channel(64);
        let call = async move { engine.call(&op.id, input, caller, Some(sink)).await };
        let end = |answer: Result<Value, Fault>| match answer {
            Ok(v) => Ok(frame("done", None, &v)),
            Err(f) => Err(f),
        };
        let each = |event: Value| {
            frame(event["type"].as_str().unwrap_or_default(), event["seq"].as_u64(), &event)
        };
        return stream(call, events, each, end).await;
    }
    let answer = engine.call(&op.id, input, caller, None).await?;
    let mut response =
        respond(if op.mode == Mode::Job { 202 } else { 200 }, JSON, answer.to_string());
    if op.mode == Mode::Job {
        let location = format!("/api/v1/jobs/{}", answer["id"].as_str().unwrap_or_default());
        response
            .headers_mut()
            .insert(header::LOCATION, HeaderValue::from_str(&location).expect("a job id is ASCII"));
    }
    Ok(response)
}

/// One server-sent event.
fn frame(event: &str, id: Option<u64>, data: &Value) -> String {
    let id = id.map_or(String::new(), |id| format!("id: {id}\n"));
    format!("{id}event: {event}\ndata: {data}\n\n")
}

/// Frames as server-sent events, with a comment now and then so that nobody between gives up on a
/// quiet scan. Dropping the body drops the frames.
fn sse(frames: impl Stream<Item = String> + Send + 'static) -> Response {
    let frames = unfold(Box::pin(frames), |mut frames| async move {
        let frame = match tokio::time::timeout(KEEP_ALIVE, frames.next()).await {
            Ok(frame) => frame?,
            Err(_) => ": still here\n\n".to_owned(),
        };
        Some((Ok::<_, Infallible>(frame), frames))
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
) -> Result<Response, Fault> {
    let write = move |said: Told<T>| match said {
        Told::Event(event) => Ok(each(event)),
        Told::End(answer) => end(answer),
    };
    let mut said = Box::pin(told(call, events).map(write));
    let first = said.next().await.expect("a call ends")?;
    let rest = said.map(|s| s.unwrap_or_else(|f| frame("error", None, &f.json())));
    Ok(sse(once(ready(first)).chain(rest)))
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
    let next = graph.execute_stream(asked).map(|answer| frame("next", None, &json!(answer)));
    sse(next.chain(iter(["event: complete\ndata: \n\n".to_owned()])))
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
        let (out, events) = channel(64);
        let call = async move {
            mcp::answer(&engine, request, "mcp", Some(out)).await.unwrap_or_else(|r| r.body)
        };
        let message = |v: Value| format!("event: message\ndata: {v}\n\n");
        let end = |v: Value| Ok(format!("event: message\ndata: {v}\n\n"));
        return stream(call, events, message, end).await.unwrap_or_else(|f| fault(&f));
    }
    match mcp::answer(&engine, request, "mcp", None).await {
        Ok(v) => respond(200, JSON, v.to_string()),
        Err(refusal) => respond(refusal.status, JSON, refusal.body.to_string()),
    }
}

/// What the web page registers as WebMCP tools: the MCP tools, plus the route each one calls.
pub fn webmcp(contract: &'static Contract) -> Value {
    let mut tools = mcp::tools(contract);
    let graph = graphql::schema(contract);
    for (tool, op) in tools.iter_mut().zip(&contract.operations) {
        tool["annotations"] = json!({
            "readOnlyHint": matches!(op.effect, Effect::Read | Effect::Process),
            "untrustedContentHint": true,
            "consequentialHint": op.destructive || op.effect == Effect::Network,
        });
        tool["route"] = json!({"id": op.id, "method": op.method, "path": op.path, "mode": op.mode, "cli": format!("masscand {}", op.command()), "graphql": graphql::query(&graph, op)});
    }
    json!({"fingerprint": contract.fingerprint, "tools": tools})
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
