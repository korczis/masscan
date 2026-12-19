//! Properties of a job's stream over the WebSocket: however a connection breaks and is taken up
//! again from the last event seen, every event comes once, in order, and the stream ends; and every
//! follower of one running job reads the same events.

mod common;

use common::Server;
use futures_util::{SinkExt, StreamExt};
use proptest::prelude::*;
use serde_json::{Value, json};
use tokio::net::TcpStream;
use tokio::runtime::Runtime;
use tokio_tungstenite::tungstenite::Message;
use tokio_tungstenite::tungstenite::client::IntoClientRequest;
use tokio_tungstenite::{WebSocketStream, client_async};

type Socket = WebSocketStream<TcpStream>;

fn offline(wait: u64) -> Value {
    json!({"range": ["10.0.0.0/30"], "ports": "80", "offline": true, "wait": wait, "rate": 1000})
}

async fn connect(s: &Server) -> Socket {
    let mut request = format!("ws://{}/api/v1/ws", s.address).into_client_request().unwrap();
    request.headers_mut().insert("sec-websocket-protocol", "masscan.v1".parse().unwrap());
    let tcp = TcpStream::connect(&s.address).await.unwrap();
    client_async(request, tcp).await.unwrap().0
}

async fn follow(socket: &mut Socket, job: &str, after: Option<u64>) {
    let input = match after {
        Some(after) => json!({"job": job, "after": after}),
        None => json!({"job": job}),
    };
    let call = json!({"type": "call", "id": "f", "operation": "jobs.stream", "input": input});
    socket.send(Message::Text(call.to_string().into())).await.unwrap();
}

/// What one connection gave before it ended: the events' numbers, and whether `done` came. With
/// `cut`, the connection is dropped after that many events, as a network that goes would.
async fn read(socket: &mut Socket, cut: Option<usize>) -> (Vec<u64>, bool) {
    let mut seqs = Vec::new();
    while cut.is_none_or(|cut| seqs.len() < cut) {
        let Some(Ok(Message::Text(text))) = socket.next().await else { panic!("the socket ended") };
        let message: Value = serde_json::from_str(&text).unwrap();
        match message["type"].as_str().unwrap() {
            "event" => seqs.push(message["event"]["seq"].as_u64().unwrap()),
            "done" => return (seqs, true),
            other => panic!("{other}: {message}"),
        }
    }
    (seqs, false)
}

/// A client that keeps a cursor: each connection is cut where `cuts` says, the next one asks for
/// what comes after the last event it saw. What it read in all, and how many connections it took.
async fn taken_up(s: &Server, job: &str, cuts: &[usize]) -> (Vec<u64>, usize) {
    let mut seen: Vec<u64> = Vec::new();
    for connection in 0.. {
        let mut socket = connect(s).await;
        follow(&mut socket, job, seen.last().copied()).await;
        let (seqs, done) = read(&mut socket, cuts.get(connection).copied()).await;
        seen.extend(seqs);
        if done {
            return (seen, connection + 1);
        }
        drop(socket);
    }
    unreachable!()
}

fn server() -> (Runtime, Server, String, Vec<u64>) {
    let runtime = Runtime::new().unwrap();
    let (s, job, all) = runtime.block_on(async {
        let s = Server::offline().await;
        let job =
            s.call("scan.run", offline(0)).await.json()["job"]["id"].as_str().unwrap().to_owned();
        let (all, _) = taken_up(&s, &job, &[]).await;
        (s, job, all)
    });
    (runtime, s, job, all)
}

proptest! {
    #![proptest_config(ProptestConfig { cases: 64, ..ProptestConfig::default() })]

    /// Every event once, in order, and the end, however many times and wherever the connection
    /// broke; a connection cut before any event still moves on.
    #[test]
    fn a_stream_taken_up_after_any_breaks_reads_as_one(cuts in prop::collection::vec(0usize..12, 0..6)) {
        thread_local! { static ONE: (Runtime, Server, String, Vec<u64>) = server(); }
        ONE.with(|(runtime, s, job, all)| {
            prop_assert_eq!(all, &(1..=all.len() as u64).collect::<Vec<_>>());
            prop_assert!(all.len() > 3, "a scan says something: {all:?}");
            let (read, connections) = runtime.block_on(taken_up(s, job, &cuts));
            prop_assert_eq!(&read, all);
            prop_assert!(connections <= cuts.len() + 1);
            Ok(())
        })?;
    }

    /// A cursor anywhere, even past the end, gives exactly what comes after it, then the end.
    #[test]
    fn a_cursor_anywhere_gives_what_comes_after_it(after in 0u64..40) {
        thread_local! { static ONE: (Runtime, Server, String, Vec<u64>) = server(); }
        ONE.with(|(runtime, s, job, all)| {
            let (seqs, done) = runtime.block_on(async {
                let mut socket = connect(s).await;
                follow(&mut socket, job, Some(after)).await;
                read(&mut socket, None).await
            });
            prop_assert!(done);
            let expected: Vec<u64> = all.iter().copied().filter(|seq| *seq > after).collect();
            prop_assert_eq!(seqs, expected);
            Ok(())
        })?;
    }
}

/// Followers of one job while it runs, each joining at its own moment, read the same events,
/// and each stream ends when the job does.
#[tokio::test(flavor = "multi_thread")]
async fn every_follower_of_a_running_job_reads_the_same_and_ends() {
    let s = Server::offline().await;
    let input =
        json!({"range": ["198.18.0.0/23"], "ports": "80", "offline": true, "wait": 1, "rate": 200});
    let job = s.call("scan.start", input).await.json()["id"].as_str().unwrap().to_owned();
    let mut followers = Vec::new();
    for n in 0..6u64 {
        let mut socket = connect(&s).await;
        followers.push(tokio::spawn({
            let job = job.clone();
            async move {
                follow(&mut socket, &job, None).await;
                read(&mut socket, None).await
            }
        }));
        tokio::time::sleep(std::time::Duration::from_millis(150 * n)).await;
    }
    let mut read = Vec::new();
    for follower in followers {
        read.push(
            tokio::time::timeout(std::time::Duration::from_secs(60), follower)
                .await
                .unwrap()
                .unwrap(),
        );
    }
    let (first, _) = &read[0];
    assert_eq!(first, &(1..=first.len() as u64).collect::<Vec<_>>());
    for (seqs, done) in &read {
        assert!(done, "every stream ends");
        assert_eq!(seqs, first, "every follower reads the same");
    }
    assert_eq!(s.engine.store.get(&job).unwrap().state(), "succeeded");
}
