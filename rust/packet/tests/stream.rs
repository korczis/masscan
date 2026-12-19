use packet::account::Account;
use packet::stream::{Piece, Side};

fn shown(p: Piece<'_>) -> String {
    match p {
        Piece::Data(d) => format!("D:{}", String::from_utf8_lossy(d)),
        Piece::Gap(n) => format!("G:{n}"),
        Piece::End => "E".into(),
    }
}

struct T {
    side: Side,
    room: Account,
    out: Vec<String>,
}

impl T {
    fn new(bytes: u64) -> Self {
        Self { side: Side::default(), room: Account::new(u64::MAX, bytes), out: Vec::new() }
    }
    fn push(&mut self, seq: u32, syn: bool, fin: bool, data: &str) -> &mut Self {
        self.cut(seq, syn, fin, data, data.len() as u64)
    }
    fn cut(&mut self, seq: u32, syn: bool, fin: bool, data: &str, wire: u64) -> &mut Self {
        let out = &mut self.out;
        self.side.push(seq, (syn, fin), data.as_bytes(), wire, &mut self.room, &mut |p| {
            out.push(shown(p))
        });
        self
    }
    fn close(&mut self) -> &mut Self {
        let out = &mut self.out;
        self.side.close(&mut self.room, &mut |p| out.push(shown(p)));
        self
    }
    fn took(&mut self) -> Vec<String> {
        std::mem::take(&mut self.out)
    }
}

#[test]
fn in_order_after_the_syn() {
    let mut t = T::new(1000);
    t.push(100, true, false, "").push(101, false, false, "ab").push(103, false, true, "cd");
    assert_eq!(t.took(), ["D:ab", "D:cd", "E"]);
    assert!(!t.side.midstream);
    t.push(105, false, false, "late");
    assert_eq!((t.took().len(), t.side.repeated), (0, 4));
}

#[test]
fn out_of_order_is_held_then_given_in_order() {
    let mut t = T::new(1000);
    t.push(0, true, false, "").push(4, false, false, "cd").push(6, false, false, "ef");
    assert_eq!((t.took().len(), t.side.held(), t.room.bytes), (0, 4, 4));
    t.push(1, false, false, "abc");
    assert_eq!(t.took(), ["D:abc", "D:cd", "D:ef"]);
    assert_eq!((t.side.held(), t.room.bytes, t.room.items), (0, 0, 0));
}

#[test]
fn retransmissions_and_overlaps_come_out_once() {
    let mut t = T::new(1000);
    t.push(0, true, false, "").push(1, false, false, "abcd");
    t.push(1, false, false, "abcd"); // whole repeat
    t.push(3, false, false, "cdef"); // overlaps the end
    assert_eq!(t.took(), ["D:abcd", "D:ef"]);
    assert_eq!(t.side.repeated, 6);
    // Two held copies at one place: the longer one wins, the shorter counts as repeated.
    t.push(9, false, false, "ij").push(9, false, false, "ijkl").push(9, false, false, "i");
    t.push(7, false, false, "gh");
    assert_eq!(t.took(), ["D:gh", "D:ij", "D:kl"]);
    // A held segment that the stream already passed in part.
    let mut t = T::new(1000);
    t.push(0, true, false, "").push(3, false, false, "cdef").push(1, false, false, "abcd");
    assert_eq!(t.took(), ["D:abcd", "D:ef"]);
}

#[test]
fn a_stream_seen_from_its_middle_says_so() {
    let mut t = T::new(1000);
    t.push(5000, false, false, "xy");
    assert_eq!(t.took(), ["G:0", "D:xy"]);
    assert!(t.side.midstream);
}

#[test]
fn sequence_numbers_wrap() {
    let mut t = T::new(1000);
    t.push(u32::MAX - 1, true, false, "")
        .push(u32::MAX, false, false, "ab")
        .push(1, false, true, "c");
    assert_eq!(t.took(), ["D:ab", "D:c", "E"]);
}

#[test]
fn a_cut_packet_leaves_a_gap_of_its_rest() {
    let mut t = T::new(1000);
    t.push(0, true, false, "").cut(1, false, false, "ab", 10).push(11, false, false, "z");
    assert_eq!(t.took(), ["D:ab", "G:8", "D:z"]);
    // A cut segment behind the stream: what was not seen of it is not a gap.
    t.cut(10, false, false, "", 4);
    assert!(t.took().is_empty());
}

#[test]
fn what_lies_too_far_ahead_is_strange() {
    let mut t = T::new(1000);
    t.push(0, true, false, "").push((1 << 30) + 5, false, false, "far");
    assert_eq!((t.took().len(), t.side.strange, t.side.held()), (0, 3, 0));
}

#[test]
fn a_full_room_gives_up_the_oldest_held_with_a_gap() {
    let mut t = T::new(4);
    t.push(0, true, false, "").push(5, false, false, "ee").push(9, false, false, "ii");
    assert!(t.took().is_empty());
    t.push(13, false, false, "mm");
    assert_eq!(t.took(), ["G:4", "D:ee"], "only as much is given up as the new one needs");
    assert_eq!(t.side.held(), 4);
}

#[test]
fn without_room_and_nothing_held_a_segment_comes_out_after_its_gap() {
    let mut t = T::new(1);
    t.push(0, true, false, "").push(5, false, false, "toolong");
    assert_eq!(t.took(), ["G:4", "D:toolong"]);
}

#[test]
fn a_segment_before_everything_held_goes_out_first() {
    let mut t = T::new(4);
    t.push(0, true, false, "").push(20, false, false, "zzzz").push(5, false, false, "ee");
    assert_eq!(t.took(), ["G:4", "D:ee"]);
    assert_eq!(t.side.held(), 4);
}

#[test]
fn eviction_can_pass_the_start_of_the_new_segment() {
    let mut t = T::new(4);
    t.push(0, true, false, "").push(3, false, false, "cdef").push(5, false, false, "efgh");
    assert_eq!(t.took(), ["G:2", "D:cdef", "D:gh"]);
    assert_eq!(t.side.repeated, 2);
    // Before everything held and larger than the room: out at once, then the held copy is old.
    let mut t = T::new(4);
    t.push(0, true, false, "").push(3, false, false, "cdef").push(2, false, false, "bcdefg");
    assert_eq!(t.took(), ["G:1", "D:bcdefg"]);
    assert_eq!((t.side.repeated, t.room.bytes), (4, 0));
}

#[test]
fn close_gives_what_was_held_and_the_gap_to_the_end() {
    let mut t = T::new(1000);
    t.push(0, true, false, "").push(5, false, false, "ee").push(9, false, true, "");
    t.close();
    assert_eq!(t.took(), ["G:4", "D:ee", "G:2", "E"]);
    let mut t = T::new(1000);
    t.push(0, true, false, "a").close();
    assert_eq!(t.took(), ["D:a"]);
}

#[test]
fn a_fin_behind_the_stream_ends_it_where_it_ended() {
    let mut t = T::new(1000);
    t.push(0, true, false, "").push(1, false, false, "abcdef");
    t.push(3, false, true, "cd");
    assert_eq!(t.took(), ["D:abcdef"]);
    t.close();
    assert_eq!(t.took(), Vec::<String>::new());
}
