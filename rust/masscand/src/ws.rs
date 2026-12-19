//! WebSocket, beside server-sent events: one connection carries many calls at once.
//!
//! - `GET /api/v1/ws` (and `/web/v1/ws` for the page) speaks `masscan.v1`. A client sends
//!   `{"type":"call","id":"…","operation":"jobs.stream","input":{…}}`, and gets each event as
//!   `{"type":"event","id":"…","event":{…}}`, then `done` with the answer or `error` with the
//!   refusal. `{"type":"stop","id":"…"}` ends one call, as closing its SSE request does: a follow
//!   detaches and the job goes on; a scan the call started is cancelled. Closing the connection
//!   stops every call it carries. The cursors are the operations' own (`after`, `cursor`), so a
//!   client that lost the connection calls again from the last `seq` it saw.
//! - `GET /graphql` speaks `graphql-transport-ws`, the protocol GraphiQL and the usual GraphQL
//!   clients use for subscriptions; queries and mutations may go over it too.
//!
//! A browser cannot set `Authorization` on a WebSocket, so the token may also come as the
//! subprotocol `bearer.<token in base64url>`; the server never names it back. The bounds are those
//! of SSE: each call holds one of the server's stream turns, a connection runs at most [`CALLS`] at
//! once, a message is at most the body limit, and a reader that falls behind slows its own calls.

use crate::engine::{Engine, Told, told};
use crate::fault::{Code, Fault};
use async_graphql::dynamic::Schema;
use axum::extract::ws::{CloseFrame, Message, WebSocket};
use futures_util::StreamExt;
use serde_json::{Value, json};
use std::collections::HashMap;
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};
use tokio::sync::mpsc::{Sender, channel};
use tokio::task::JoinHandle;

/// The subprotocol of the operations' socket.
pub const OPERATIONS: &str = "masscan.v1";
/// The subprotocol of the GraphQL socket.
pub const GRAPHQL: &str = "graphql-transport-ws";
/// The prefix of the subprotocol that carries the token, for a browser.
pub const BEARER: &str = "bearer.";
/// Calls one connection runs at once.
pub const CALLS: usize = 16;
/// Messages of the calls waiting to be written to one connection.
const QUEUE: usize = 64;

/// One call a connection runs, and whether its client stopped it.
struct Running {
    task: JoinHandle<()>,
    stopped: Arc<AtomicBool>,
}
/// The calls a connection runs, by the id its client gave each.
type Calls = HashMap<String, Running>;
/// A message a call says, with the mark of the call: once its client stopped it, what it had
/// queued is not written, so nothing of a call comes after its client was told it stopped.
type Said = (Arc<AtomicBool>, Value);
/// What a message asks for: the replies to write, or the close that ends the connection.
type Step = Result<Vec<Value>, (u16, String)>;

/// Serves one connection: reads what the client asks, writes the replies and what the calls say,
/// until either side closes. Every call still running when it ends is stopped.
async fn serve(
    mut socket: WebSocket,
    mut read: impl FnMut(Value, &Sender<Said>, &mut Calls) -> Step,
) {
    let (out, mut said) = channel::<Said>(QUEUE);
    let mut calls = Calls::new();
    let ended = loop {
        tokio::select! {
            asked = socket.recv() => {
                let text = match asked {
                    Some(Ok(Message::Text(text))) => text,
                    Some(Ok(Message::Binary(_))) => break Some((4400, "send JSON as text".to_owned())),
                    Some(Ok(Message::Ping(_) | Message::Pong(_))) => continue,
                    _ => break None,
                };
                let Ok(message) = serde_json::from_str::<Value>(&text) else {
                    break Some((4400, "a message is one JSON object".to_owned()));
                };
                calls.retain(|_, call| !call.task.is_finished());
                match read(message, &out, &mut calls) {
                    Err(close) => break Some(close),
                    Ok(replies) => {
                        for reply in replies {
                            write(&mut socket, &reply).await;
                        }
                    }
                }
            }
            // A connection that went is seen by the next read.
            Some((stopped, next)) = said.recv() => {
                if !stopped.load(Ordering::Acquire) {
                    write(&mut socket, &next).await;
                }
            }
        }
    };
    for call in calls.values() {
        call.task.abort();
    }
    if let Some((code, why)) = ended {
        let _ = socket.send(Message::Close(Some(CloseFrame { code, reason: why.into() }))).await;
    }
}

async fn write(socket: &mut WebSocket, message: &Value) {
    let _ = socket.send(Message::Text(message.to_string().into())).await;
}

/// Stops a call: nothing it queued is written after this, and its task ends.
fn stop(call: &Running) {
    call.stopped.store(true, Ordering::Release);
    call.task.abort();
}

/// Starts a call's task, marked so that a stop silences what it queued.
fn start(calls: &mut Calls, id: String, task: impl FnOnce(Arc<AtomicBool>) -> JoinHandle<()>) {
    let stopped = Arc::new(AtomicBool::new(false));
    calls.insert(id, Running { task: task(stopped.clone()), stopped });
}

/// The refusal of one call, as the client reads it.
fn refused(id: &str, f: &Fault) -> Value {
    json!({"type": "error", "id": id, "error": f.json()["error"]})
}

/// The operations' socket: every operation of the contract, by its id.
pub async fn operations(socket: WebSocket, engine: Arc<Engine>, caller: &'static str) {
    serve(socket, move |message, out, calls| {
        let Some(id) = message["id"].as_str().map(str::to_owned) else {
            return match message["type"].as_str() {
                Some("ping") => Ok(vec![json!({"type": "pong"})]),
                _ => Err((4400, "a message is a call or a stop with its id, or a ping".to_owned())),
            };
        };
        match message["type"].as_str() {
            Some("stop") => Ok(calls.remove(&id).map_or_else(Vec::new, |call| {
                stop(&call);
                vec![json!({"type": "stopped", "id": id})]
            })),
            Some("call") if calls.contains_key(&id) => Ok(vec![refused(
                &id,
                &Fault::new(Code::Conflict, format!("a call {id} runs on this connection")),
            )]),
            Some("call") if calls.len() >= CALLS => Ok(vec![refused(
                &id,
                &Fault::new(
                    Code::PrerequisiteMissing,
                    format!("{CALLS} calls run on this connection; stop one first"),
                ),
            )]),
            Some("call") => match engine.open_stream() {
                Err(f) => Ok(vec![refused(&id, &f)]),
                Ok(permit) => {
                    let operation = message["operation"].as_str().unwrap_or_default().to_owned();
                    let input = message.get("input").cloned().unwrap_or_else(|| json!({}));
                    let (engine, out, named) = (engine.clone(), out.clone(), id.clone());
                    start(calls, id, |stopped| {
                        tokio::spawn(async move {
                            let _turn = permit;
                            call(engine, operation, input, caller, &named, &out, &stopped).await;
                        })
                    });
                    Ok(Vec::new())
                }
            },
            _ => Err((4400, "a message is a call or a stop with its id, or a ping".to_owned())),
        }
    })
    .await;
}

/// One call: its events as they come, then its answer.
async fn call(
    engine: Arc<Engine>,
    operation: String,
    input: Value,
    caller: &'static str,
    id: &str,
    out: &Sender<Said>,
    stopped: &Arc<AtomicBool>,
) {
    let (sink, events) = channel(QUEUE);
    let answer = async move { engine.call(&operation, input, caller, Some(sink)).await };
    let mut said = Box::pin(told(answer, events));
    while let Some(said) = said.next().await {
        let message = match said {
            Told::Event(event) => json!({"type": "event", "id": id, "event": event}),
            Told::End(Ok(result)) => json!({"type": "done", "id": id, "result": result}),
            Told::End(Err(f)) => refused(id, &f),
        };
        // A connection that ended has stopped this call already.
        let _ = out.send((stopped.clone(), message)).await;
    }
}

/// The GraphQL socket, as `graphql-transport-ws` says: `connection_init` first, then
/// `subscribe`, `next` and `complete` by id, `ping` and `pong` at any time.
pub async fn graphql(socket: WebSocket, engine: Arc<Engine>, graph: Schema) {
    let mut acked = false;
    serve(socket, move |message, out, calls| {
        let id = message["id"].as_str().map(str::to_owned);
        match (message["type"].as_str(), id) {
            (Some("connection_init"), _) if acked => {
                Err((4429, "Too many initialisation requests".to_owned()))
            }
            (Some("connection_init"), _) => {
                acked = true;
                Ok(vec![json!({"type": "connection_ack"})])
            }
            (Some("ping"), _) => Ok(vec![json!({"type": "pong"})]),
            (Some("pong"), _) => Ok(Vec::new()),
            (Some("subscribe"), _) if !acked => Err((4401, "Unauthorized".to_owned())),
            (Some("subscribe"), Some(id)) if calls.contains_key(&id) => {
                Err((4409, format!("Subscriber for {id} already exists")))
            }
            (Some("subscribe"), Some(id)) => {
                let asked =
                    serde_json::from_value::<async_graphql::Request>(message["payload"].clone());
                let Ok(asked) = asked else {
                    return Err((4400, "the payload is no GraphQL request".to_owned()));
                };
                let permit = match engine.open_stream() {
                    Ok(permit) => permit,
                    Err(f) => {
                        return Ok(vec![
                            json!({"type": "error", "id": id, "payload": [{"message": f.message}]}),
                        ]);
                    }
                };
                let mut answers = graph.execute_stream(asked.data(engine.clone()));
                let (out, named) = (out.clone(), id.clone());
                start(calls, id, |stopped| {
                    tokio::spawn(async move {
                        let _turn = permit;
                        while let Some(answer) = answers.next().await {
                            let next = json!({"type": "next", "id": named, "payload": answer});
                            let _ = out.send((stopped.clone(), next)).await;
                        }
                        let _ = out.send((stopped, json!({"type": "complete", "id": named}))).await;
                    })
                });
                Ok(Vec::new())
            }
            (Some("complete"), Some(id)) => {
                if let Some(call) = calls.remove(&id) {
                    stop(&call);
                }
                Ok(Vec::new())
            }
            _ => Err((4400, "Invalid message".to_owned())),
        }
    })
    .await;
}
