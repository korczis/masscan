use packet::journal::{Journal, Read};

fn texts(r: &Read) -> Vec<String> {
    r.events.iter().map(|e| e.text.to_string()).collect()
}

#[test]
fn reads_go_on_from_their_cursor() {
    let mut j = Journal::new(10, 1000, 100);
    for t in ["a", "bb", "ccc"] {
        j.push(t).unwrap();
    }
    let r = j.read(1, 2, 1000).unwrap();
    assert_eq!((texts(&r), r.cursor, r.gap, r.more), (vec!["a".into(), "bb".into()], 3, 0, true));
    let r = j.read(r.cursor, 10, 1000).unwrap();
    assert_eq!((texts(&r), r.cursor, r.more), (vec!["ccc".into()], 4, false));
    let r = j.read(4, 10, 1000).unwrap();
    assert!(r.events.is_empty() && r.cursor == 4);
    assert!(j.read(5, 10, 1000).is_none(), "a cursor from another journal");
}

#[test]
fn a_byte_bound_stops_a_read_but_never_before_the_first() {
    let mut j = Journal::new(10, 1000, 100);
    for t in ["aaaa", "bbbb", "cccc"] {
        j.push(t);
    }
    assert_eq!(texts(&j.read(0, 10, 9).unwrap()).len(), 2);
    assert_eq!(texts(&j.read(0, 10, 1).unwrap()).len(), 1);
}

#[test]
fn what_the_budget_pushed_out_is_a_gap_of_exact_size() {
    let mut j = Journal::new(3, 1000, 100);
    for i in 0..5 {
        j.push(&i.to_string());
    }
    assert_eq!((j.first(), j.next()), (3, 6));
    let r = j.read(1, 10, 1000).unwrap();
    assert_eq!((r.gap, r.events[0].sequence, r.cursor), (2, 3, 6));
    let mut j = Journal::new(100, 6, 100);
    for t in ["abc", "def", "gh"] {
        j.push(t);
    }
    assert_eq!((j.first(), j.account().bytes, j.account().items), (2, 5, 2));
}

#[test]
fn an_event_longer_than_allowed_is_refused_and_counted() {
    let mut j = Journal::new(10, 1000, 3);
    assert_eq!(j.push("toolong"), None);
    assert_eq!(j.push("ok"), Some(1));
    assert_eq!(j.refused, 1);
    // One that the whole journal could never hold is refused without emptying it.
    let mut j = Journal::new(10, 4, 10);
    j.push("abcd");
    assert_eq!(j.push("abcde"), None);
    assert_eq!((j.first(), j.next()), (1, 2), "the held event stays");
}

#[test]
fn a_journal_with_no_room_keeps_nothing() {
    let mut j = Journal::new(0, 100, 10);
    assert_eq!((j.push("a"), j.refused), (None, 1));
}
