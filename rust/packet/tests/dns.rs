use packet::dns::parse;
use serde_json::json;

fn head(id: u16, flags: u16, asked: u16, answered: u16) -> Vec<u8> {
    let mut m = Vec::new();
    for half in [id, flags, asked, answered, 0, 0] {
        m.extend(half.to_be_bytes());
    }
    m
}

fn labels(name: &str) -> Vec<u8> {
    let mut out = Vec::new();
    for label in name.split('.').filter(|l| !l.is_empty()) {
        out.push(label.len() as u8);
        out.extend(label.as_bytes());
    }
    out.push(0);
    out
}

fn answer(m: &mut Vec<u8>, name: &[u8], kind: u16, data: &[u8]) {
    m.extend(name);
    m.extend(kind.to_be_bytes());
    m.extend(1u16.to_be_bytes());
    m.extend(300u32.to_be_bytes());
    m.extend((data.len() as u16).to_be_bytes());
    m.extend(data);
}

#[test]
fn a_question() {
    let mut m = head(0x1234, 0x0100, 1, 0);
    m.extend(labels("www.example.com"));
    m.extend([0, 1, 0, 1]);
    let v = parse(&m).unwrap();
    assert_eq!(v["id"], 0x1234);
    assert_eq!(v["answer"], false);
    assert_eq!(v["questions"], json!([{"name": "www.example.com", "type": "A", "class": "IN"}]));
    assert_eq!((v["more"].clone(), v["code"].clone()), (json!(0), json!("NOERROR")));
}

#[test]
fn an_answer_with_pointers_and_every_kind_of_data() {
    let mut m = head(7, 0x8183, 1, 7);
    m.extend(labels("example.com"));
    m.extend([0, 28, 0x80, 1]); // AAAA, class IN with the multicast bit
    let at_name = [0xc0, 12];
    answer(&mut m, &at_name, 1, &[192, 0, 2, 7]);
    answer(&mut m, &at_name, 28, &[0x20, 1, 0xd, 0xb8, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 9]);
    let mut cname = labels("www");
    cname.pop();
    cname.extend(at_name);
    answer(&mut m, &at_name, 5, &cname);
    let mut mx = vec![0, 10];
    mx.extend(at_name);
    answer(&mut m, &at_name, 15, &mx);
    answer(&mut m, &at_name, 16, b"\x05hello");
    answer(&mut m, &at_name, 99, b"");
    answer(&mut m, &at_name, 1, &[1, 2]); // an A of the wrong size is described, not read
    let v = parse(&m).unwrap();
    assert_eq!((v["answer"].clone(), v["code"].clone()), (json!(true), json!("NXDOMAIN")));
    assert_eq!(v["questions"][0]["class"], "IN");
    let data: Vec<_> = v["answers"].as_array().unwrap().iter().map(|a| a["data"].clone()).collect();
    assert_eq!(
        data,
        [
            json!("192.0.2.7"),
            json!("2001:db8::9"),
            json!("www.example.com"),
            json!("10 example.com"),
            json!("6 bytes"),
            json!("0 bytes"),
            json!("2 bytes")
        ]
    );
    let kinds: Vec<_> =
        v["answers"].as_array().unwrap().iter().map(|a| a["type"].clone()).collect();
    assert_eq!(kinds[5], "TYPE99");
    assert_eq!(v["answers"][0]["ttl"], 300);
}

#[test]
fn names_and_codes() {
    for (number, name) in
        [(2, "NS"), (6, "SOA"), (12, "PTR"), (33, "SRV"), (41, "OPT"), (65, "HTTPS"), (255, "ANY")]
    {
        let mut m = head(1, 0, 1, 0);
        m.push(0);
        m.extend((number as u16).to_be_bytes());
        m.extend([0, 3]);
        let v = parse(&m).unwrap();
        assert_eq!(v["questions"][0]["type"], name);
        assert_eq!(v["questions"][0]["name"], ".");
        assert_eq!(v["questions"][0]["class"], "CLASS3");
    }
    for (code, name) in
        [(1, "FORMERR"), (2, "SERVFAIL"), (4, "NOTIMP"), (5, "REFUSED"), (9, "RCODE9")]
    {
        assert_eq!(parse(&head(1, 0x0200 | code, 0, 0)).unwrap()["code"], name);
        assert_eq!(parse(&head(1, 0x0200 | code, 0, 0)).unwrap()["truncated"], true);
    }
}

#[test]
fn hostile_names_are_inert_text() {
    let mut m = head(1, 0, 1, 0);
    m.extend([4, b'a', b'.', 0x1b, b'"', 0, 0, 1, 0, 1]);
    assert_eq!(parse(&m).unwrap()["questions"][0]["name"], "a\\046\\027\\034");
}

#[test]
fn what_is_not_a_message_is_refused() {
    assert!(parse(&[0; 11]).is_none());
    let bad = |tail: &[u8]| {
        let mut m = head(1, 0, 1, 0);
        m.extend(tail);
        parse(&m)
    };
    assert!(bad(&[0x40, 0, 0, 1, 0, 1]).is_none(), "label type 01");
    assert!(bad(&[0xc0, 12, 0, 1, 0, 1]).is_none(), "a pointer to itself");
    assert!(bad(&[0xc0, 40, 0, 1, 0, 1]).is_none(), "a pointer forward");
    assert!(bad(&[3, b'a']).is_none(), "a label past the end");
    assert!(bad(&[0, 0, 1]).is_none(), "a question past the end");
    // A name longer than any name may be.
    let mut long = Vec::new();
    for _ in 0..20 {
        long.push(63);
        long.extend([b'a'; 63]);
    }
    long.extend([0, 0, 1, 0, 1]);
    assert!(bad(&long).is_none());
    // Pointers chained backwards more than 16 times: question k points at question k - 1.
    let mut q = head(1, 0, 18, 0);
    q.extend([1, b'x', 0, 0, 1, 0, 1]);
    let mut previous = 12u16;
    for _ in 1..18 {
        let here = q.len() as u16;
        q.extend((0xc000 | previous).to_be_bytes());
        q.extend([0, 1, 0, 1]);
        previous = here;
    }
    assert!(parse(&q).is_none());
    q[4..6].copy_from_slice(&17u16.to_be_bytes());
    assert_eq!(parse(&q).unwrap()["questions"][16]["name"], "x", "16 jumps are still read");
    // An answer whose data runs past the end.
    let mut m = head(1, 0, 0, 1);
    answer(&mut m, &[0], 1, &[1, 2, 3, 4]);
    m.truncate(m.len() - 1);
    assert!(parse(&m).is_none());
}

#[test]
fn more_than_sixty_four_are_counted_not_described() {
    let mut m = head(1, 0, 65, 3);
    for _ in 0..65 {
        m.extend([0, 0, 1, 0, 1]);
    }
    let v = parse(&m).unwrap();
    assert_eq!((v["questions"].as_array().unwrap().len(), v["more"].clone()), (64, json!(4)));
    let mut m = head(1, 0x8000, 0, 66);
    for _ in 0..66 {
        answer(&mut m, &[0], 1, &[192, 0, 2, 1]);
    }
    let v = parse(&m).unwrap();
    assert_eq!((v["answers"].as_array().unwrap().len(), v["more"].clone()), (64, json!(2)));
}

#[test]
fn names_that_point_back_at_a_long_one_are_described_only_as_far_as_the_budget() {
    // One name of four labels of 63 bytes that each read as four characters, then 63 questions
    // that are two bytes each and point back at it: a datagram of 1.3 KB describes as 66 KB.
    let mut long = Vec::new();
    for _ in 0..4 {
        long.push(63);
        long.extend([1u8; 63]);
    }
    long.push(0);
    let mut m = head(9, 0x0100, 64, 1);
    for i in 0..64 {
        m.extend(if i == 0 { long.clone() } else { vec![0xc0, 12] });
        m.extend([0, 1, 0, 1]);
    }
    answer(&mut m, &[0xc0, 12], 1, &[192, 0, 2, 1]);
    let parsed = parse(&m).unwrap();
    let described = parsed["questions"].as_array().unwrap().len();
    assert!((1..64).contains(&described), "{described}");
    assert!(
        parsed.to_string().len() <= packet::dns::JSON_BYTES + 512,
        "{}",
        parsed.to_string().len()
    );
    assert_eq!(
        parsed["answers"],
        json!([]),
        "answers stand after questions that were not all read"
    );
    assert_eq!(parsed["more"], 64 - described + 1, "what is not described is counted");
    // The same message with short names is described whole.
    let mut short = head(9, 0x0100, 2, 1);
    for _ in 0..2 {
        short.extend(labels("www.example.com"));
        short.extend([0, 1, 0, 1]);
    }
    answer(&mut short, &[0xc0, 12], 1, &[192, 0, 2, 1]);
    let whole = parse(&short).unwrap();
    assert_eq!(
        (
            whole["questions"].as_array().unwrap().len(),
            whole["answers"].as_array().unwrap().len(),
            &whole["more"]
        ),
        (2, 1, &json!(0))
    );
}

#[test]
fn answers_are_described_only_as_far_as_the_budget() {
    let mut long = Vec::new();
    for _ in 0..4 {
        long.push(63);
        long.extend([1u8; 63]);
    }
    long.push(0);
    let mut m = head(10, 0x8180, 1, 64);
    m.extend(&long);
    m.extend([0, 1, 0, 1]);
    for _ in 0..64 {
        answer(&mut m, &[0xc0, 12], 5, &[0xc0, 12]);
    }
    let parsed = parse(&m).unwrap();
    let described = parsed["answers"].as_array().unwrap().len();
    assert!((1..64).contains(&described), "{described}");
    assert_eq!(parsed["questions"].as_array().unwrap().len(), 1);
    assert_eq!(parsed["more"], 64 - described);
}
