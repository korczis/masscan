mod common;
use common::*;
use packet::pool::Pool;
use packet::source::{Fill, LONGEST, Loss, Recorded, Source};

/// Number, time, length on the wire, and the bytes kept.
type Read = (u64, u64, u32, Vec<u8>);

fn read_all(file: Vec<u8>, snaplen: u32) -> (Vec<Read>, Fill) {
    let mut s = Recorded::open(std::io::Cursor::new(file), snaplen).unwrap();
    let pool = Pool::new(1, 256, 4);
    let mut all = Vec::new();
    loop {
        let mut f = pool.take().unwrap();
        let end = s.fill(f.buffer()).unwrap();
        let lease = f.share();
        for (frame, data) in lease.packets() {
            all.push((frame.number, frame.time, frame.wire, data.to_vec()));
        }
        if end != Fill::More {
            assert_eq!(s.loss(), Loss::default());
            return (all, end);
        }
    }
}

#[test]
fn every_packet_once_in_order_across_buffers() {
    let packets: Vec<Vec<u8>> =
        (0..9).map(|i| segment(i % 2 == 1, i, ACK, &[i as u8; 40])).collect();
    let (all, end) = read_all(pcap(1, &packets), 65535);
    assert_eq!(end, Fill::End(None));
    assert_eq!(all.len(), 9);
    for (i, (number, time, wire, data)) in all.iter().enumerate() {
        assert_eq!((*number, *time, *wire), (i as u64 + 1, i as u64 * 1_000_000_000, 94));
        assert_eq!(data, &packets[i]);
    }
}

#[test]
fn snaplen_cuts_and_the_wire_length_stays() {
    let (all, _) = read_all(pcap(1, &[segment(false, 1, ACK, &[1; 100])]), 60);
    assert_eq!((all[0].2, all[0].3.len()), (154, 60));
}

#[test]
fn byte_orders_and_precisions() {
    let p = segment(false, 1, ACK, b"");
    let mut big = vec![
        0xa1, 0xb2, 0x3c, 0x4d, 0, 2, 0, 4, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0xff, 0xff, 0, 0, 0, 1,
    ];
    big.extend(3u32.to_be_bytes());
    big.extend(7u32.to_be_bytes());
    big.extend((p.len() as u32).to_be_bytes());
    big.extend((p.len() as u32).to_be_bytes());
    big.extend(&p);
    let (all, _) = read_all(big.clone(), 65535);
    assert_eq!(all[0].1, 3_000_000_007);
    big[..4].copy_from_slice(&[0xa1, 0xb2, 0xc3, 0xd4]);
    assert_eq!(read_all(big, 65535).0[0].1, 3_000_007_000);
    let mut nano = pcap(1, &[p]);
    nano[..4].copy_from_slice(&[0x4d, 0x3c, 0xb2, 0xa1]);
    nano[28..32].copy_from_slice(&9u32.to_le_bytes());
    assert_eq!(read_all(nano, 65535).0[0].1, 9);
}

#[test]
fn what_is_not_a_capture_is_refused() {
    let open = |b: Vec<u8>| Recorded::open(std::io::Cursor::new(b), 100).err().unwrap();
    assert_eq!(open(vec![]), "not a pcap file");
    assert!(open(vec![0x0a, 0x0d, 0x0d, 0x0a, 0, 0]).contains("pcapng"));
    assert_eq!(open(pcap(1, &[])[..10].to_vec()), "the file ends within its head");
    assert_eq!(open(pcap(105, &[])), "link type 105 is not read");
}

#[test]
fn damage_ends_the_read_after_what_was_whole() {
    let good = pcap(1, &[segment(false, 1, ACK, b"a"), segment(false, 2, ACK, b"b")]);
    let (all, end) = read_all(good[..good.len() - 3].to_vec(), 65535);
    assert_eq!((all.len(), end), (1, Fill::End(Some("the file ends within a packet".into()))));
    let (_, end) = read_all(good[..24 + 16 + 55 + 5].to_vec(), 65535);
    assert_eq!(end, Fill::End(Some("the file ends within a packet".into())));
    let mut huge = pcap(1, &[]);
    huge.extend([0; 8]);
    huge.extend((LONGEST + 1).to_le_bytes());
    huge.extend([0; 4]);
    let (_, end) = read_all(huge, 65535);
    assert!(matches!(end, Fill::End(Some(why)) if why.contains("more than 262144")));
}

#[test]
fn a_packet_no_buffer_holds_is_an_error() {
    let mut s = Recorded::open(std::io::Cursor::new(pcap(1, &[vec![0; 300]])), 65535).unwrap();
    let pool = Pool::new(1, 256, 4);
    let mut f = pool.take().unwrap();
    assert!(s.fill(f.buffer()).unwrap_err().contains("no buffer holds"));
    assert_eq!(s.link(), 1);
}

struct Broken;
impl std::io::Read for Broken {
    fn read(&mut self, _: &mut [u8]) -> std::io::Result<usize> {
        Err(std::io::Error::other("disk gone"))
    }
}

struct Slow(Vec<u8>, usize, bool);
impl std::io::Read for Slow {
    fn read(&mut self, into: &mut [u8]) -> std::io::Result<usize> {
        self.2 = !self.2;
        if self.2 {
            return Err(std::io::ErrorKind::Interrupted.into());
        }
        let n = into.len().min(3).min(self.0.len() - self.1);
        into[..n].copy_from_slice(&self.0[self.1..self.1 + n]);
        self.1 += n;
        Ok(n)
    }
}

#[test]
fn reads_that_are_short_or_interrupted_still_read_everything() {
    let file = pcap(1, &[segment(false, 1, ACK, b"abc")]);
    let mut s = Recorded::open(Slow(file, 0, false), 65535).unwrap();
    let pool = Pool::new(1, 256, 4);
    let mut f = pool.take().unwrap();
    assert_eq!(s.fill(f.buffer()).unwrap(), Fill::End(None));
    assert_eq!(f.share().len(), 1);
    assert!(Recorded::open(Broken, 1).err().unwrap().contains("disk gone"));
}
