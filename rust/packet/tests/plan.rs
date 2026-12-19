use packet::plan::{Kind, Plan};

#[test]
fn only_what_the_handlers_need_is_in_the_plan() {
    let p = Plan::of(&[("count".into(), Kind::Packet)]).unwrap();
    let names: Vec<_> = p.nodes.iter().map(|n| n.name.as_str()).collect();
    assert_eq!(names, ["source", "decode", "count", "journal"]);
    assert_eq!(p.edges, [(0, 1), (1, 2), (2, 3)]);
    let p = Plan::of(&[("a".into(), Kind::Dns), ("b".into(), Kind::Dns), ("h".into(), Kind::Http)])
        .unwrap();
    let names: Vec<_> = p.nodes.iter().map(|n| n.name.as_str()).collect();
    assert_eq!(
        names,
        ["source", "decode", "flows", "dns", "streams", "http", "a", "b", "h", "journal"]
    );
    assert_eq!(
        p.edges.iter().filter(|(from, _)| *from == 3).count(),
        2,
        "both DNS handlers share one decoding"
    );
    let v = p.json();
    assert_eq!(v["nodes"][3]["gives"], "dns");
    assert_eq!(v["nodes"][0]["takes"], serde_json::Value::Null);
    assert_eq!(v["edges"][0], serde_json::json!([0, 1]));
    assert!(Plan::of(&[]).unwrap().nodes.is_empty());
}

#[test]
fn a_broken_graph_is_refused_by_the_proved_check() {
    let mut p = Plan::of(&[("count".into(), Kind::Packet)]).unwrap();
    p.edges.push((3, 0));
    assert!(p.check().unwrap_err().contains("cycle"));
    let mut p = Plan::of(&[("count".into(), Kind::Packet)]).unwrap();
    p.edges.retain(|e| *e != (1, 2));
    assert!(p.check().is_err(), "an input nothing brings");
    let mut p = Plan::of(&[("count".into(), Kind::Packet)]).unwrap();
    p.edges.push((0, 2));
    assert!(p.check().is_err(), "a frame is not a packet");
}

#[test]
fn inputs_by_name() {
    assert_eq!(Kind::input("http"), Some(Kind::Http));
    assert_eq!(Kind::input("frame"), None);
    let names: Vec<_> = [
        Kind::Frame,
        Kind::Packet,
        Kind::Flow,
        Kind::Stream,
        Kind::Dns,
        Kind::Http,
        Kind::Observation,
    ]
    .map(Kind::name)
    .to_vec();
    assert_eq!(names.len(), 7);
}

#[test]
fn an_input_no_stage_gives_is_refused() {
    assert!(Plan::of(&[("x".into(), Kind::Observation)]).is_err());
}
