use packet::http::{Exchange, HEAD, Message};
use packet::stream::Piece;
use serde_json::json;

fn feed(ex: &mut Exchange, pieces: &[(usize, Piece<'_>)]) -> Vec<Message> {
    let mut out = Vec::new();
    for (side, piece) in pieces {
        ex.push(*side, piece, &mut |m| out.push(m));
    }
    out
}

fn split_everywhere(side: usize, text: &[u8]) -> Vec<Vec<Message>> {
    (0..=text.len())
        .map(|at| {
            let mut ex = Exchange::default();
            feed(
                &mut ex,
                &[
                    (side, Piece::Data(&text[..at])),
                    (side, Piece::Data(&text[at..])),
                    (side, Piece::End),
                ],
            )
        })
        .collect()
}

const ASK: &[u8] = b"POST /a?b HTTP/1.1\r\nHost: example.com\r\nContent-Length: 5\r\n\r\nhelloGET / HTTP/1.0\r\n\r\n";
const SAY: &[u8] = b"HTTP/1.1 200 OK\r\nTransfer-Encoding: chunked\r\n\r\n3;x=y\r\nabc\r\n2\r\nde\r\n0\r\nT: 1\r\n\r\nHTTP/1.1 404 No\r\nContent-Length: 0\r\n\r\n";

#[test]
fn requests_read_alike_however_split() {
    let all = split_everywhere(0, ASK);
    for messages in &all {
        assert_eq!(messages, &all[0]);
    }
    let m = &all[0];
    assert_eq!(m.len(), 2);
    assert_eq!(m[0].body["method"], "POST");
    assert_eq!(m[0].body["target"], "/a?b");
    assert_eq!(m[0].body["host"], "example.com");
    assert_eq!(m[0].body["body-length"], 5);
    assert_eq!(m[1].body["version"], "1.0");
    assert!(m.iter().all(|m| m.complete));
}

#[test]
fn chunked_answers_read_alike_however_split() {
    let all = split_everywhere(1, SAY);
    for messages in &all {
        assert_eq!(messages, &all[0]);
    }
    let m = &all[0];
    assert_eq!(m.len(), 2);
    assert_eq!(
        (m[0].body["status"].clone(), m[0].body["body-length"].clone()),
        (json!(200), json!(5))
    );
    assert_eq!(m[1].body["reason"], "No");
}

#[test]
fn heads_and_bodiless_answers() {
    let mut ex = Exchange::default();
    let m = feed(
        &mut ex,
        &[
            (0, Piece::Data(b"HEAD / HTTP/1.1\r\n\r\nGET / HTTP/1.1\r\n\r\n")),
            (
                1,
                Piece::Data(
                    b"HTTP/1.1 100 Continue\r\n\r\nHTTP/1.1 200 OK\r\nContent-Length: 99\r\n\r\n",
                ),
            ),
            (1, Piece::Data(b"HTTP/1.1 304 Same\r\n\r\nHTTP/1.1 204 None\r\n\r\n")),
        ],
    );
    let statuses: Vec<_> = m.iter().map(|m| m.body["status"].clone()).collect();
    assert_eq!(
        statuses,
        [json!(null), json!(null), json!(100), json!(200), json!(304), json!(204)]
    );
    assert!(m.iter().all(|m| m.complete && m.body["body-length"] == 0));
}

#[test]
fn an_upgrade_ends_reading() {
    let mut ex = Exchange::default();
    let m = feed(
        &mut ex,
        &[(1, Piece::Data(b"HTTP/1.1 101 Switching\r\nUpgrade: websocket\r\n\r\n\x81\x05hello"))],
    );
    assert_eq!(m.len(), 0, "the 101 is handed out when the direction ends");
    let m = feed(&mut ex, &[(1, Piece::Data(b"HTTP/1.1 200 OK\r\n\r\n")), (1, Piece::End)]);
    assert_eq!(m.len(), 1);
    assert_eq!(m[0].body["status"], 101);
}

#[test]
fn a_head_that_counts_its_body_twice_is_refused() {
    for head in [
        "POST / HTTP/1.1\r\nTransfer-Encoding: chunked\r\nContent-Length: 3\r\n\r\nabc",
        "POST / HTTP/1.1\r\nTransfer-Encoding: gzip\r\n\r\n",
        "POST / HTTP/1.1\r\nContent-Length: 3, 4\r\n\r\nabc",
        "POST / HTTP/1.1\r\nContent-Length: x\r\n\r\nabc",
    ] {
        let mut ex = Exchange::default();
        let m = feed(
            &mut ex,
            &[(0, Piece::Data(head.as_bytes())), (0, Piece::Data(b"GET / HTTP/1.1\r\n\r\n"))],
        );
        assert!(m.is_empty(), "{head}");
    }
    let mut ex = Exchange::default();
    let m =
        feed(&mut ex, &[(0, Piece::Data(b"POST / HTTP/1.1\r\nContent-Length: 2, 2\r\n\r\nab"))]);
    assert_eq!(m[0].body["body-length"], 2);
}

#[test]
fn an_answer_without_length_ends_with_the_connection() {
    let mut ex = Exchange::default();
    let m = feed(
        &mut ex,
        &[
            (1, Piece::Data(b"HTTP/1.0 200 OK\r\nTransfer-Encoding: gzip\r\n\r\nabc")),
            (1, Piece::Gap(4)),
            (1, Piece::Data(b"def")),
        ],
    );
    assert!(m.is_empty());
    let mut out = Vec::new();
    ex.close(&mut |m| out.push(m));
    assert_eq!(
        (out[0].body["body-length"].clone(), out[0].body["missing"].clone()),
        (json!(6), json!(4))
    );
    assert!(!out[0].complete);
    let mut ex = Exchange::default();
    let m = feed(&mut ex, &[(1, Piece::Data(b"HTTP/1.0 200 OK\r\n\r\nabc")), (1, Piece::End)]);
    assert!(m[0].complete);
}

#[test]
fn gaps_inside_a_counted_body_are_known_and_elsewhere_end_reading() {
    let mut ex = Exchange::default();
    let m = feed(
        &mut ex,
        &[
            (0, Piece::Data(b"POST / HTTP/1.1\r\nContent-Length: 6\r\n\r\nab")),
            (0, Piece::Gap(2)),
            (0, Piece::Data(b"ef")),
        ],
    );
    assert_eq!((m[0].complete, m[0].body["missing"].clone()), (false, json!(2)));
    let m = feed(
        &mut ex,
        &[(0, Piece::Data(b"POST / HTTP/1.1\r\nContent-Length: 2\r\n\r\n")), (0, Piece::Gap(2))],
    );
    assert!(!m[0].complete);
    // In chunks.
    let mut ex = Exchange::default();
    let m = feed(
        &mut ex,
        &[
            (1, Piece::Data(b"HTTP/1.1 200 OK\r\nTransfer-Encoding: chunked\r\n\r\n4\r\na")),
            (1, Piece::Gap(1)),
            (1, Piece::Gap(2)),
            (1, Piece::Data(b"\r\n0\r\n\r\n")),
        ],
    );
    assert_eq!((m[0].complete, m[0].body["missing"].clone()), (false, json!(3)));
    // Within a head: the message is lost, and the direction is no longer read.
    let mut ex = Exchange::default();
    let m = feed(
        &mut ex,
        &[
            (0, Piece::Data(b"GET / HT")),
            (0, Piece::Gap(3)),
            (0, Piece::Data(b"GET / HTTP/1.1\r\n\r\n")),
        ],
    );
    assert!(m.is_empty());
    // Within a body by more than it has left.
    let m = feed(
        &mut Exchange::default(),
        &[(0, Piece::Data(b"POST / HTTP/1.1\r\nContent-Length: 2\r\n\r\n")), (0, Piece::Gap(9))],
    );
    assert_eq!((m[0].complete, m[0].body["missing"].clone()), (false, json!(9)));
}

#[test]
fn broken_chunked_coding_ends_reading() {
    for body in ["zz\r\n", "3\r\nabcX\r\n", "-1\r\n"] {
        let mut ex = Exchange::default();
        let text = format!("HTTP/1.1 200 OK\r\nTransfer-Encoding: chunked\r\n\r\n{body}");
        let m = feed(&mut ex, &[(1, Piece::Data(text.as_bytes())), (1, Piece::Data(b"0\r\n\r\n"))]);
        assert_eq!((m.len(), m[0].complete), (1, false), "{body}");
    }
    let mut ex = Exchange::default();
    let long = vec![b'1'; HEAD + 1];
    let m = feed(
        &mut ex,
        &[
            (1, Piece::Data(b"HTTP/1.1 200 OK\r\nTransfer-Encoding: chunked\r\n\r\n")),
            (1, Piece::Data(&long)),
        ],
    );
    assert!(!m[0].complete);
}

#[test]
fn what_is_not_http_or_too_long_is_not_read() {
    let mut ex = Exchange::default();
    assert!(feed(&mut ex, &[(0, Piece::Data(b"\x16\x03\x01 tls hello\r\n\r\n"))]).is_empty());
    assert!(feed(&mut ex, &[(0, Piece::Data(b"GET / HTTP/1.1\r\n\r\n"))]).is_empty());
    let mut ex = Exchange::default();
    let mut head = b"GET / HTTP/1.1\r\nX: ".to_vec();
    head.extend(vec![b'a'; HEAD]);
    assert!(
        feed(&mut ex, &[(0, Piece::Data(&head[..HEAD / 2])), (0, Piece::Data(&head[HEAD / 2..]))])
            .is_empty()
    );
    assert_eq!(ex.held(), 0);
    let mut ex = Exchange::default();
    feed(&mut ex, &[(1, Piece::Data(b"HTT"))]);
    assert_eq!(ex.held(), 3);
    let m = feed(&mut ex, &[(1, Piece::Data(b"P/1.1 200 OK\r\nContent-Length: 0\r\n\r\n"))]);
    assert_eq!(m[0].body["status"], 200);
}

#[test]
fn header_text_is_bounded_and_inert() {
    let mut ex = Exchange::default();
    let long = "v".repeat(300);
    let text = format!(
        "GET / HTTP/1.1\r\nX-A: one\r\nx-a: two\r\nX-L: {long}\r\nX-L: more\r\nX-E: \u{9b}31m\r\n\r\n"
    );
    let m = feed(&mut ex, &[(0, Piece::Data(text.as_bytes()))]);
    let h = &m[0].body["headers"];
    assert_eq!(h["x-a"], "one, two");
    assert_eq!(h["x-l"].as_str().unwrap().len(), 256, "a full value takes no more");
    assert_eq!(h["x-e"], "\u{fffd}31m", "a C1 control a terminal obeys is replaced");
}

#[test]
fn many_requests_without_answers_are_followed_without_them() {
    let mut ex = Exchange::default();
    let heads = "HEAD / HTTP/1.1\r\n\r\n".repeat(70);
    assert_eq!(feed(&mut ex, &[(0, Piece::Data(heads.as_bytes()))]).len(), 70);
    let answers = "HTTP/1.1 200 OK\r\nContent-Length: 1\r\n\r\n".repeat(64);
    assert_eq!(feed(&mut ex, &[(1, Piece::Data(answers.as_bytes()))]).len(), 64);
    let m = feed(&mut ex, &[(1, Piece::Data(b"HTTP/1.1 200 OK\r\nContent-Length: 1\r\n\r\nx"))]);
    assert_eq!(m[0].body["body-length"], 1);
}

#[test]
fn nothing_more_is_said_of_a_direction_no_longer_read() {
    let mut ex = Exchange::default();
    let m = feed(&mut ex, &[(0, Piece::Data(b"\x00\x01")), (0, Piece::Gap(5)), (0, Piece::End)]);
    assert!(m.is_empty());
}

#[test]
fn a_stream_joined_midway_is_never_read_as_messages() {
    // A request inside a body would look whole: a side joined midway says nothing at all.
    let mut ex = Exchange::default();
    let said = feed(&mut ex, &[(0, Piece::Gap(0)), (0, Piece::Data(b"GET /x HTTP/1.1\r\n\r\n"))]);
    assert!(said.is_empty());
    let answered =
        feed(&mut ex, &[(1, Piece::Data(b"HTTP/1.1 200 OK\r\nContent-Length: 0\r\n\r\n"))]);
    assert_eq!(answered[0].body["status"], 200, "the other side, seen from its start, still reads");
}
