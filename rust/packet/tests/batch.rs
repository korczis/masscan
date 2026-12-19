use packet::batch::{self, HEAD, MAGIC, RECORD, Record, encode};
use serde_json::json;

fn u32_at(b: &[u8], at: usize) -> u32 {
    u32::from_le_bytes(b[at..at + 4].try_into().unwrap())
}

#[test]
fn a_record_is_laid_out_as_the_abi_says() {
    let r = Record {
        kind: batch::PACKET,
        flags: batch::CUT,
        number: 7,
        time: 9,
        captured: 60,
        wire: 1500,
        link: 1,
        ethertype: 0x0800,
        vlan: [10, 4095],
        version: 4,
        proto: 6,
        hops: 64,
        tcp: 2,
        sport: 40000,
        dport: 80,
        src: [1; 16],
        dst: [2; 16],
        flow: 3,
        payload_wire: 1446,
        seq: 11,
        ack: 12,
        problems: 1,
        body: b"abc".to_vec(),
    };
    let (batches, too_big) = encode(std::slice::from_ref(&r), 5, 6, 10, 1000);
    assert_eq!((batches.len(), too_big), (1, 0));
    let b = &batches[0];
    assert_eq!(&b[..4], MAGIC);
    assert_eq!(u32_at(b, 4), 1);
    assert_eq!(u64::from_le_bytes(b[8..16].try_into().unwrap()), 5);
    assert_eq!(u64::from_le_bytes(b[16..24].try_into().unwrap()), 6);
    let rec = &b[HEAD..];
    assert_eq!(b.len(), HEAD + RECORD + 8);
    assert_eq!(u32_at(rec, 0) as usize, RECORD + 8);
    assert_eq!(&rec[4..8], &[1, 0, 1, 0]);
    assert_eq!(u32_at(rec, 24), 60);
    assert_eq!(&rec[32..40], &[1, 0, 0, 8, 10, 0, 0xff, 0x0f], "link, ethertype, the two VLANs");
    assert_eq!(&rec[40..44], &[4, 6, 64, 2], "version, protocol, hops, TCP flags");
    assert_eq!(&rec[44..48], &[0x40, 0x9c, 80, 0]);
    assert_eq!(rec[48], 1);
    assert_eq!(rec[64], 2);
    assert_eq!(u32_at(rec, 104), 3, "body length");
    assert_eq!(&rec[RECORD..RECORD + 3], b"abc");
    assert_eq!(&rec[RECORD + 3..RECORD + 8], &[0; 5], "padding");
    assert_eq!(r.size(), RECORD + 8);
}

#[test]
fn batches_are_split_by_count_and_bytes_and_a_record_too_big_is_counted() {
    let small = Record::default().with(batch::FLOW, &json!({"a": 1}));
    let big = Record { body: vec![0; 500], ..Record::default() };
    let all = [small.clone(), small.clone(), small.clone(), big, small.clone()];
    let (batches, too_big) = encode(&all, 1, 0, 2, HEAD + 2 * small.size());
    assert_eq!(too_big, 1);
    let counts: Vec<_> = batches.iter().map(|b| u32_at(b, 4)).collect();
    assert_eq!(counts, [2, 2]);
    let (batches, _) = encode(&all[..3], 1, 0, 10, HEAD + 2 * small.size());
    assert_eq!(batches.iter().map(|b| u32_at(b, 4)).collect::<Vec<_>>(), [2, 1]);
    assert!(encode(&[], 1, 0, 10, 100).0.is_empty());
}
