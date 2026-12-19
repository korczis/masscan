//! Properties over generated input: hostile bytes never panic a decoder, every bounded store stays
//! within its bounds, and a stream reads the same however it was cut, reordered or repeated.

use packet::account::Account;
use packet::batch::{self, Record};
use packet::decode::{LINKS, Packet};
use packet::http::{Exchange, Message};
use packet::journal::Journal;
use packet::stream::{Piece, Side};
use proptest::prelude::*;

fn links() -> impl Strategy<Value = u16> {
    prop_oneof![
        prop::sample::select(LINKS.iter().map(|(n, _)| *n).collect::<Vec<_>>()),
        any::<u16>()
    ]
}

proptest! {
    #![proptest_config(ProptestConfig { cases: 512, ..ProptestConfig::default() })]

    /// Property 3: what a decoder points at lies inside what was captured, whatever the bytes and
    /// whatever length the capture claims the packet had on the wire.
    #[test]
    fn a_payload_lies_inside_what_was_captured(link in links(), data in prop::collection::vec(any::<u8>(), 0..256), wire in any::<u32>()) {
        let p = Packet::decode(link, &data, wire);
        prop_assert!(p.payload.start <= p.payload.end);
        prop_assert!(p.payload.end <= data.len());
        prop_assert_eq!(p.link, link);
        if (wire as usize) > data.len() {
            prop_assert!(p.problems & packet::decode::CUT != 0, "a cut packet says so");
        }
    }

    #[test]
    fn a_dns_parser_takes_any_datagram(data in prop::collection::vec(any::<u8>(), 0..600)) {
        let _ = packet::dns::parse(&data);
    }

    /// Property 5: an account never holds more than its bounds, and what is released leaves it.
    #[test]
    fn an_account_stays_within_its_bounds(most_items in 0u64..20, most_bytes in 0u64..500,
                                          steps in prop::collection::vec((any::<bool>(), 0usize..100), 0..200)) {
        let mut a = Account::new(most_items, most_bytes);
        let mut held: Vec<usize> = Vec::new();
        for (take, size) in steps {
            if take || held.is_empty() {
                if a.admit(size) {
                    held.push(size);
                }
            } else {
                let size = held.swap_remove(0);
                a.release(size);
            }
            prop_assert!(a.items <= most_items && a.bytes <= most_bytes);
            prop_assert_eq!(a.items, held.len() as u64);
            prop_assert_eq!(a.bytes, held.iter().sum::<usize>() as u64);
        }
    }

    /// Property 10: a reader that resumes from any cursor gets every retained event once, in
    /// order, and is told exactly how many it can no longer get.
    #[test]
    fn a_cursor_sees_every_event_once_or_a_gap_of_exact_size(
        most_events in 1u64..12, most_bytes in 1u64..200, most_event in 1usize..64,
        texts in prop::collection::vec("[a-z]{0,40}", 0..60), cursor in 0u64..80,
        page in 1usize..8, page_bytes in 0usize..120,
    ) {
        let mut j = Journal::new(most_events, most_bytes, most_event);
        let mut given = 0u64;
        for t in &texts {
            if j.push(t).is_some() {
                given += 1;
            }
            let room = j.account();
            prop_assert!(room.items <= most_events && room.bytes <= most_bytes);
        }
        prop_assert_eq!(j.next(), given + 1);
        prop_assert_eq!(j.refused + given, texts.len() as u64);
        let Some(mut read) = j.read(cursor, page, page_bytes) else {
            prop_assert!(cursor > j.next());
            return Ok(());
        };
        let start = cursor.max(1);
        prop_assert_eq!(read.gap, j.first().saturating_sub(start));
        let mut expect = start.max(j.first());
        loop {
            prop_assert!(read.events.len() <= page);
            for e in &read.events {
                prop_assert_eq!(e.sequence, expect);
                expect += 1;
            }
            prop_assert_eq!(read.cursor, expect);
            if !read.more {
                break;
            }
            prop_assert!(!read.events.is_empty(), "a page that says more gives at least one");
            read = j.read(read.cursor, page, page_bytes).expect("a cursor it gave out");
            prop_assert_eq!(read.gap, 0);
        }
        prop_assert_eq!(expect, j.next());
    }

    /// Records fill batches within both bounds; each record is in one batch or counted as too big.
    #[test]
    fn batches_keep_their_bounds_and_lose_nothing_uncounted(
        bodies in prop::collection::vec(0usize..300, 0..40), most_records in 1usize..10, most_bytes in 0usize..2000,
    ) {
        let records: Vec<Record> = bodies.iter().enumerate()
            .map(|(i, n)| Record { number: i as u64, body: vec![b'x'; *n], ..Record::default() }).collect();
        let (batches, too_big) = batch::encode(&records, 3, 1, most_records, most_bytes);
        let mut kept = 0usize;
        for b in &batches {
            prop_assert!(b.len() <= most_bytes);
            let count = u32::from_le_bytes(b[4..8].try_into().unwrap()) as usize;
            prop_assert!(count >= 1 && count <= most_records);
            kept += count;
        }
        prop_assert_eq!(kept + too_big, records.len());
    }

    /// TCP reassembly: segments cut anywhere, sent in any order and some twice, come out as the
    /// bytes that were sent, once, then the end.
    #[test]
    fn a_stream_reads_the_same_however_it_was_cut_and_reordered(
        text in prop::collection::vec(any::<u8>(), 1..200), isn in any::<u32>(),
        cuts in prop::collection::vec(any::<prop::sample::Index>(), 0..12),
        order in any::<prop::sample::Index>(), twice in prop::collection::vec(any::<prop::sample::Index>(), 0..4),
    ) {
        let mut at: Vec<usize> = cuts.iter().map(|i| i.index(text.len())).collect();
        at.extend([0, text.len()]);
        at.sort_unstable();
        at.dedup();
        let mut segments: Vec<(usize, usize)> = at.windows(2).map(|w| (w[0], w[1])).collect();
        let first = order.index(segments.len());
        segments.rotate_left(first);
        for i in &twice {
            let again = segments[i.index(segments.len())];
            segments.push(again);
        }
        let (mut side, mut room, mut out) = (Side::default(), Account::new(u64::MAX, 1 << 20), Vec::<Result<Vec<u8>, u64>>::new());
        let mut take = |p: Piece<'_>| out.push(match p {
            Piece::Data(d) => Ok(d.to_vec()),
            Piece::Gap(n) => Err(n),
            Piece::End => Err(u64::MAX),
        });
        side.push(isn, (true, false), &[], 0, &mut room, &mut take);
        for (from, to) in segments {
            let fin = to == text.len();
            side.push(isn.wrapping_add(1).wrapping_add(from as u32), (false, fin), &text[from..to], (to - from) as u64, &mut room, &mut take);
        }
        let mut seen: Vec<u8> = Vec::new();
        let mut ended = false;
        for piece in &out {
            match piece {
                Ok(d) => { prop_assert!(!ended); seen.extend(d); }
                Err(n) => { prop_assert_eq!(*n, u64::MAX, "no gap where nothing was lost"); ended = true; }
            }
        }
        prop_assert_eq!(&seen, &text);
        prop_assert!(ended);
        prop_assert!(!side.midstream);
        prop_assert_eq!(room.bytes, 0, "nothing stays held once it came out");
    }

    /// HTTP messages read alike however the bytes of a direction were cut.
    #[test]
    fn http_reads_alike_however_cut(cuts in prop::collection::vec(any::<prop::sample::Index>(), 0..10), body in "[a-z]{0,30}") {
        let text = format!("POST /x HTTP/1.1\r\nHost: example.com\r\nContent-Length: {}\r\n\r\n{body}GET / HTTP/1.0\r\n\r\n", body.len()).into_bytes();
        let read = |at: &[usize]| {
            let mut ex = Exchange::default();
            let mut out: Vec<Message> = Vec::new();
            let mut from = 0;
            for &to in at.iter().chain([text.len()].iter()) {
                ex.push(0, &Piece::Data(&text[from..to]), &mut |m| out.push(m));
                from = to;
            }
            ex.push(0, &Piece::End, &mut |m| out.push(m));
            out
        };
        let mut at: Vec<usize> = cuts.iter().map(|i| i.index(text.len())).collect();
        at.sort_unstable();
        let whole = read(&[]);
        prop_assert_eq!(whole.len(), 2);
        prop_assert!(whole.iter().all(|m| m.complete));
        prop_assert_eq!(read(&at), whole);
    }

    /// Hostile bytes in either direction never panic the HTTP reader, and it holds at most a head.
    #[test]
    fn http_takes_any_bytes(pieces in prop::collection::vec((0usize..2, prop::collection::vec(any::<u8>(), 0..400)), 0..20)) {
        let mut ex = Exchange::default();
        for (side, data) in &pieces {
            ex.push(*side, &Piece::Data(data), &mut |_| {});
            prop_assert!(ex.held() <= 2 * (packet::http::HEAD + 400));
        }
        ex.close(&mut |_| {});
    }
}
