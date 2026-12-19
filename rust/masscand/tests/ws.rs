//! The WebSocket surface: the operations' socket (`masscan.v1`) and GraphQL's
//! (`graphql-transport-ws`), through a running server and a real WebSocket client.

mod common;

use base64::{Engine as _, engine::general_purpose::URL_SAFE_NO_PAD as BASE64URL};
use common::{Server, TOKEN, policy, real, with_token};
use futures_util::{SinkExt, StreamExt};
use masscand::engine::STREAMS;
use serde_json::{Value, json};
use std::collections::HashMap;
use tokio::net::TcpStream;
use tokio_tungstenite::tungstenite::client::IntoClientRequest;
use tokio_tungstenite::tungstenite::protocol::CloseFrame;
use tokio_tungstenite::tungstenite::{Error, Message};
use tokio_tungstenite::{WebSocketStream, client_async};

type Socket = WebSocketStream<TcpStream>;

fn offline(wait: u64) -> Value {
    json!({"range": ["10.0.0.0/30"], "ports": "80", "offline": true, "wait": wait, "rate": 1000})
}

/// A connection to `path`, offering `protocols` and sending `headers`; the handshake's answer.
async fn connect(
    s: &Server,
    path: &str,
    protocols: &[&str],
    headers: &[(&str, &str)],
) -> Result<(Socket, Option<String>), Error> {
    let mut request = format!("ws://{}{path}", s.address).into_client_request().unwrap();
    if !protocols.is_empty() {
        request
            .headers_mut()
            .insert("sec-websocket-protocol", protocols.join(", ").parse().unwrap());
    }
    for (name, value) in headers {
        let name = tokio_tungstenite::tungstenite::http::HeaderName::try_from(*name).unwrap();
        request.headers_mut().insert(name, value.parse().unwrap());
    }
    let tcp = TcpStream::connect(&s.address).await.unwrap();
    let (socket, answer) = client_async(request, tcp).await?;
    let chosen =
        answer.headers().get("sec-websocket-protocol").map(|v| v.to_str().unwrap().to_owned());
    Ok((socket, chosen))
}

async fn ops(s: &Server) -> Socket {
    connect(s, "/api/v1/ws", &["masscan.v1"], &[]).await.unwrap().0
}

async fn send(socket: &mut Socket, message: Value) {
    socket.send(Message::Text(message.to_string().into())).await.unwrap();
}

/// The next message that is JSON text.
async fn next(socket: &mut Socket) -> Value {
    loop {
        match socket.next().await.unwrap().unwrap() {
            Message::Text(text) => return serde_json::from_str(&text).unwrap(),
            Message::Close(frame) => panic!("closed: {frame:?}"),
            _ => {}
        }
    }
}

/// Messages of one call until its `done` or `error`.
async fn until_end(socket: &mut Socket, id: &str) -> Vec<Value> {
    let mut said = Vec::new();
    loop {
        let message = next(socket).await;
        if message["id"] != id {
            continue;
        }
        let end = ["done", "error"].contains(&message["type"].as_str().unwrap());
        said.push(message);
        if end {
            return said;
        }
    }
}

/// The close the server ends the connection with.
async fn closed(socket: &mut Socket) -> CloseFrame {
    loop {
        match socket.next().await {
            Some(Ok(Message::Close(Some(frame)))) => return frame,
            Some(Ok(_)) => {}
            other => panic!("no close frame: {other:?}"),
        }
    }
}

/// Every stream turn of the server, once the calls of closed connections have given theirs back.
async fn every_turn(s: &Server) -> Vec<tokio::sync::OwnedSemaphorePermit> {
    let mut turns = Vec::new();
    while turns.len() < STREAMS {
        match s.engine.open_stream() {
            Ok(turn) => turns.push(turn),
            Err(_) => tokio::time::sleep(std::time::Duration::from_millis(10)).await,
        }
    }
    turns
}

#[tokio::test(flavor = "multi_thread")]
async fn a_job_is_followed_over_a_socket_as_over_server_sent_events() {
    let s = Server::offline().await;
    let (mut socket, chosen) = connect(&s, "/api/v1/ws", &["masscan.v1"], &[]).await.unwrap();
    assert_eq!(chosen.as_deref(), Some("masscan.v1"));
    send(&mut socket, json!({"type": "ping"})).await;
    assert_eq!(next(&mut socket).await, json!({"type": "pong"}));
    socket.send(Message::Ping(vec![1].into())).await.unwrap();

    // A scan streamed over the socket: its events in order, then its answer.
    send(
        &mut socket,
        json!({"type": "call", "id": "scan", "operation": "scan.stream", "input": offline(0)}),
    )
    .await;
    let said = until_end(&mut socket, "scan").await;
    let (done, events) = said.split_last().unwrap();
    assert_eq!(
        (&done["type"], &done["result"]["job"]["state"]),
        (&json!("done"), &json!("succeeded"))
    );
    let seqs: Vec<u64> = events.iter().map(|e| e["event"]["seq"].as_u64().unwrap()).collect();
    assert_eq!(seqs, (1..=seqs.len() as u64).collect::<Vec<_>>(), "in order, none missing");
    let job = done["result"]["job"]["id"].as_str().unwrap().to_owned();

    // The same job followed again from a cursor: what comes after it, nothing twice.
    let input = json!({"job": job, "after": 2});
    send(
        &mut socket,
        json!({"type": "call", "id": "again", "operation": "jobs.stream", "input": input}),
    )
    .await;
    let again = until_end(&mut socket, "again").await;
    assert_eq!(again[0]["event"]["seq"], 3);
    assert_eq!(again.len(), events.len() - 2 + 1);

    // Any operation goes over it; one that does not stream answers at once.
    send(&mut socket, json!({"type": "call", "id": "v", "operation": "system.status"})).await;
    assert_eq!(until_end(&mut socket, "v").await[0]["result"]["name"], "masscand");
    send(&mut socket, json!({"type": "call", "id": "x", "operation": "no.such", "input": {}}))
        .await;
    assert_eq!(until_end(&mut socket, "x").await[0]["error"]["code"], "not_found");
    // Stopping a call that is not running says nothing; the connection goes on.
    send(&mut socket, json!({"type": "stop", "id": "gone"})).await;
    send(&mut socket, json!({"type": "ping"})).await;
    assert_eq!(next(&mut socket).await["type"], "pong");
    socket.close(None).await.unwrap();
}

#[tokio::test(flavor = "multi_thread")]
async fn calls_are_bounded_by_id_by_connection_and_by_the_server() {
    let s = Server::offline().await;
    let job = s.call("scan.start", offline(20)).await.json()["id"].as_str().unwrap().to_owned();
    let mut socket = ops(&s).await;
    let follow = |id: &str| json!({"type": "call", "id": id, "operation": "jobs.stream", "input": {"job": job}});
    for n in 0..masscand::ws::CALLS {
        send(&mut socket, follow(&format!("f{n}"))).await;
    }
    send(&mut socket, follow("f0")).await;
    let twice = until_end(&mut socket, "f0").await;
    assert_eq!(twice.last().unwrap()["error"]["code"], "conflict", "{twice:?}");
    send(&mut socket, follow("one-more")).await;
    let more = until_end(&mut socket, "one-more").await;
    assert_eq!(more.last().unwrap()["error"]["code"], "prerequisite_missing");

    // A stop ends that call only; the job goes on.
    send(&mut socket, json!({"type": "stop", "id": "f1"})).await;
    loop {
        let message = next(&mut socket).await;
        if message["type"] == "stopped" {
            assert_eq!(message["id"], "f1");
            break;
        }
    }
    assert!(["queued", "running"].contains(&s.engine.store.get(&job).unwrap().state().as_str()));
    drop(socket);

    // The server's own bound on streams holds here too.
    let turns = every_turn(&s).await;
    let mut socket = ops(&s).await;
    send(&mut socket, follow("late")).await;
    assert_eq!(until_end(&mut socket, "late").await[0]["error"]["code"], "prerequisite_missing");
    drop(turns);
    s.call("jobs.cancel", json!({"job": job})).await;
}

#[tokio::test(flavor = "multi_thread")]
async fn a_closed_connection_cancels_the_scan_it_started_and_no_other() {
    let s = Server::offline().await;
    let other = s.call("scan.start", offline(30)).await.json()["id"].as_str().unwrap().to_owned();
    let mut socket = ops(&s).await;
    send(
        &mut socket,
        json!({"type": "call", "id": "s", "operation": "scan.stream", "input": offline(30)}),
    )
    .await;
    assert_eq!(next(&mut socket).await["type"], "event");
    let job = s.running(|j| j.id != other).await;
    drop(socket);
    let view = s.until(&job, "cancelled").await;
    assert_eq!(view["partial"], true);
    assert_eq!(s.engine.store.get(&other).unwrap().state(), "running");
    s.call("jobs.cancel", json!({"job": other})).await;
}

#[tokio::test(flavor = "multi_thread")]
async fn a_message_that_is_not_one_closes_the_connection_with_why() {
    let s = Server::offline().await;
    let wrong = [
        Message::Binary(vec![1, 2].into()),
        Message::Text("not json".into()),
        Message::Text(r#"{"type":"call"}"#.into()),
        Message::Text(r#"{"type":"dance","id":"1"}"#.into()),
    ];
    for message in wrong {
        let mut socket = ops(&s).await;
        socket.send(message).await.unwrap();
        assert_eq!(u16::from(closed(&mut socket).await.code), 4400);
    }
}

#[tokio::test(flavor = "multi_thread")]
async fn the_page_has_its_socket_and_the_token_comes_as_a_header_or_a_subprotocol() {
    let s = Server::start(real(), with_token(policy(&[]))).await;
    let refused = connect(&s, "/api/v1/ws", &["masscan.v1"], &[]).await;
    assert!(matches!(refused, Err(Error::Http(ref r)) if r.status() == 401), "{refused:?}");
    let bearer = format!("Bearer {TOKEN}");
    let (mut socket, _) =
        connect(&s, "/api/v1/ws", &["masscan.v1"], &[("authorization", &bearer)]).await.unwrap();
    send(
        &mut socket,
        json!({"type": "call", "id": "r", "operation": "scan.run", "input": offline(0)}),
    )
    .await;
    assert_eq!(
        until_end(&mut socket, "r").await.last().unwrap()["result"]["job"]["caller"],
        "http"
    );

    // A browser offers the token as a subprotocol; the server never names it back.
    let offered = format!("bearer.{}", BASE64URL.encode(TOKEN));
    let (mut page, chosen) =
        connect(&s, "/web/v1/ws", &["masscan.v1", &offered], &[]).await.unwrap();
    assert_eq!(chosen.as_deref(), Some("masscan.v1"));
    send(
        &mut page,
        json!({"type": "call", "id": "r", "operation": "scan.run", "input": offline(0)}),
    )
    .await;
    assert_eq!(until_end(&mut page, "r").await.last().unwrap()["result"]["job"]["caller"], "web");
    for wrong in ["bearer.!!", "bearer.__8", "bearer.d3Jvbmc"] {
        let refused = connect(&s, "/web/v1/ws", &["masscan.v1", wrong], &[]).await;
        assert!(matches!(refused, Err(Error::Http(ref r)) if r.status() == 401), "{wrong}");
    }
}

async fn graph(s: &Server) -> Socket {
    let (socket, chosen) = connect(s, "/graphql", &["graphql-transport-ws"], &[]).await.unwrap();
    assert_eq!(chosen.as_deref(), Some("graphql-transport-ws"));
    socket
}

async fn init(s: &Server) -> Socket {
    let mut socket = graph(s).await;
    send(&mut socket, json!({"type": "connection_init", "payload": {}})).await;
    assert_eq!(next(&mut socket).await, json!({"type": "connection_ack"}));
    socket
}

#[tokio::test(flavor = "multi_thread")]
async fn graphql_subscribes_over_graphql_transport_ws() {
    let s = Server::offline().await;
    let mut socket = init(&s).await;
    send(&mut socket, json!({"type": "ping"})).await;
    assert_eq!(next(&mut socket).await, json!({"type": "pong"}));
    send(&mut socket, json!({"type": "pong"})).await;

    let query = r#"subscription { scanStream(input: {range: "10.0.0.0/30", ports: "80", offline: true, wait: 0, rate: 1000}) { event { seq } done { job { state } } } }"#;
    send(&mut socket, json!({"type": "subscribe", "id": "1", "payload": {"query": query}})).await;
    let mut said = Vec::new();
    loop {
        let message = next(&mut socket).await;
        if message["type"] == "complete" {
            assert_eq!(message["id"], "1");
            break;
        }
        assert_eq!((&message["type"], &message["id"]), (&json!("next"), &json!("1")));
        said.push(message["payload"]["data"]["scanStream"].clone());
    }
    assert_eq!(said.last().unwrap()["done"]["job"]["state"], "succeeded");
    assert!(said.len() > 1, "events came before the end: {said:?}");

    // A query goes over it too, and `complete` from the client stops a subscription.
    send(
        &mut socket,
        json!({"type": "subscribe", "id": "q", "payload": {"query": "{ systemStatus { name } }"}}),
    )
    .await;
    assert_eq!(next(&mut socket).await["payload"]["data"]["systemStatus"]["name"], "masscand");
    assert_eq!(next(&mut socket).await, json!({"type": "complete", "id": "q"}));
    let long = r#"subscription { scanStream(input: {range: "10.0.0.0/30", ports: "80", offline: true, wait: 30, rate: 1000}) { event { seq } } }"#;
    send(&mut socket, json!({"type": "subscribe", "id": "long", "payload": {"query": long}})).await;
    assert_eq!(next(&mut socket).await["id"], "long");
    let job = s.running(|_| true).await;
    send(&mut socket, json!({"type": "complete", "id": "long"})).await;
    send(&mut socket, json!({"type": "complete", "id": "never-was"})).await;
    assert_eq!(s.until(&job, "cancelled").await["reason"], "cancelled");

    // The server's bound on streams answers one subscription, and the connection goes on.
    let turns = every_turn(&s).await;
    send(&mut socket, json!({"type": "subscribe", "id": "late", "payload": {"query": "{ systemStatus { name } }"}})).await;
    // What the stopped subscription had said before its stop may still be on its way.
    let late = loop {
        let message = next(&mut socket).await;
        if message["id"] == "late" {
            break message;
        }
    };
    assert_eq!((&late["type"], &late["id"]), (&json!("error"), &json!("late")));
    drop(turns);
}

#[tokio::test(flavor = "multi_thread")]
async fn graphql_transport_ws_closes_as_its_protocol_says() {
    let s = Server::offline().await;
    let mut socket = graph(&s).await;
    send(
        &mut socket,
        json!({"type": "subscribe", "id": "1", "payload": {"query": "{ systemStatus { name } }"}}),
    )
    .await;
    assert_eq!(u16::from(closed(&mut socket).await.code), 4401, "a subscription before the init");

    let mut socket = init(&s).await;
    send(&mut socket, json!({"type": "connection_init"})).await;
    assert_eq!(u16::from(closed(&mut socket).await.code), 4429, "a second init");

    let mut socket = init(&s).await;
    let long = r#"subscription { scanStream(input: {range: "10.0.0.0/30", ports: "80", offline: true, wait: 30, rate: 1000}) { event { seq } } }"#;
    send(&mut socket, json!({"type": "subscribe", "id": "a", "payload": {"query": long}})).await;
    assert_eq!(next(&mut socket).await["id"], "a");
    send(&mut socket, json!({"type": "subscribe", "id": "a", "payload": {"query": long}})).await;
    let frame = closed(&mut socket).await;
    assert_eq!(
        (u16::from(frame.code), frame.reason.as_str()),
        (4409, "Subscriber for a already exists")
    );

    for wrong in [json!({"type": "subscribe", "id": "p", "payload": 5}), json!({"type": "dance"})] {
        let mut socket = init(&s).await;
        send(&mut socket, wrong).await;
        assert_eq!(u16::from(closed(&mut socket).await.code), 4400);
    }
}

/// A stop and the end of its call race; whichever wins, the client hears of each call once, and
/// of a stopped call nothing after `stopped`, even when its events were already on their way.
#[tokio::test(flavor = "multi_thread")]
async fn a_stopped_call_says_nothing_after_stopped_and_every_call_ends_once() {
    let s = Server::offline().await;
    // A finished job: following it gives every event at once, a queue's worth on its way.
    let job = s.call("scan.run", offline(0)).await.json()["job"]["id"].as_str().unwrap().to_owned();
    let mut socket = ops(&s).await;
    let mut said: HashMap<String, Vec<String>> = HashMap::new();
    let hear = |message: &Value, said: &mut HashMap<String, Vec<String>>| {
        let id = message["id"].as_str().unwrap().to_owned();
        said.entry(id).or_default().push(message["type"].as_str().unwrap().to_owned());
    };
    for n in 0..40 {
        // A stop as the first event comes: the rest of them are queued behind it.
        let id = format!("j{n}");
        send(
            &mut socket,
            json!({"type": "call", "id": id, "operation": "jobs.stream", "input": {"job": job}}),
        )
        .await;
        let first = next(&mut socket).await;
        hear(&first, &mut said);
        send(&mut socket, json!({"type": "stop", "id": id})).await;
        // A stop as a quick call ends: either may come first.
        let quick = format!("s{n}");
        send(&mut socket, json!({"type": "call", "id": quick, "operation": "system.status"})).await;
        send(&mut socket, json!({"type": "stop", "id": quick})).await;
    }
    send(&mut socket, json!({"type": "ping"})).await;
    loop {
        let message = next(&mut socket).await;
        if message["type"] == "pong" {
            break;
        }
        hear(&message, &mut said);
    }
    for (id, kinds) in &said {
        let ends: Vec<_> = kinds.iter().filter(|k| *k != "event").collect();
        assert_eq!(ends.len(), 1, "{id} ends once: {kinds:?}");
        assert!(kinds.last().unwrap() != "event", "{id}: nothing after its end: {kinds:?}");
    }
}
