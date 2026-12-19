//! The output format: what the writer puts down, the reader gives back, and the reader refuses
//! every malformed record instead of trusting it.

use capture::frames::{
    Backend, Counters, HEADER_MOST, Header, Latency, Link, Loss, Pair, Reader, Reason, Record,
    SCHEMA, SNAPLEN_MOST, TEXT_MOST, UNKNOWN, Writer, header, record,
};
use std::io::{self, ErrorKind, Read, Write};

fn sample(snaplen: u32) -> Header {
    Header {
        schema: SCHEMA.into(),
        interface: None,
        file: Some("example.pcap".into()),
        link: Link { number: 1, name: "EN10MB".into() },
        snaplen: Pair { requested: snaplen, effective: snaplen },
        buffer: None,
        promiscuous: Pair { requested: false, effective: false },
        direction: "both".into(),
        latency: Latency { immediate: false, ms: 100 },
        precision: Pair { requested: "micro".into(), effective: "micro".into() },
        filter: String::new(),
        instructions: 0,
        libpcap: "libpcap version 1.10.1".into(),
        backend: Backend {
            system: "linux".into(),
            kind: "savefile".into(),
            counters: Counters { received: false, kernel: false, interface: false },
            notes: vec![],
        },
        unsupported: vec![],
    }
}

/// Hands out its bytes a few at a time, and is interrupted once.
struct Trickle {
    bytes: Vec<u8>,
    at: usize,
    interrupted: bool,
}

impl Read for Trickle {
    fn read(&mut self, buf: &mut [u8]) -> io::Result<usize> {
        if !self.interrupted {
            self.interrupted = true;
            return Err(ErrorKind::Interrupted.into());
        }
        let n = 3.min(buf.len()).min(self.bytes.len() - self.at);
        buf[..n].copy_from_slice(&self.bytes[self.at..self.at + n]);
        self.at += n;
        Ok(n)
    }
}

fn written(snaplen: u32, write: impl FnOnce(&mut Writer<&mut Vec<u8>>)) -> Vec<u8> {
    let mut out = Vec::new();
    let mut writer = Writer::new(&mut out);
    writer.header(&sample(snaplen)).unwrap();
    write(&mut writer);
    writer.flush().unwrap();
    out
}

#[test]
fn what_is_written_is_read_back_whatever_the_reads_cut() {
    let bodies: Vec<Vec<u8>> = [0usize, 1, 7, 8, 9, 64].iter().map(|n| vec![0xab; *n]).collect();
    let loss = Loss { received: 10, kernel: 2, interface: UNKNOWN };
    let out = written(64, |w| {
        for (i, body) in bodies.iter().enumerate() {
            w.packet(1_000_000_000 * i as u64 + 5, 100, body).unwrap();
        }
        w.loss(&loss).unwrap();
        w.end(Reason::Seconds, "done after 2 s").unwrap();
    });
    // Every record is a multiple of 8 bytes long after the header line.
    let line = out.iter().position(|b| *b == b'\n').unwrap() + 1;
    // Packets: 24 bytes and the body padded; loss: 32; end: 16, and 4 + 14 bytes of text padded.
    let sizes: usize = [24, 32, 32, 32, 40, 88].iter().sum::<usize>() + 32 + 16 + 24;
    assert_eq!(out.len() - line, sizes);

    let mut reader = Reader::new(Trickle { bytes: out, at: 0, interrupted: false });
    assert_eq!(reader.header().unwrap(), sample(64));
    for (i, body) in bodies.iter().enumerate() {
        let packet =
            Record::Packet { time: 1_000_000_000 * i as u64 + 5, wire: 100, data: body.clone() };
        assert_eq!(reader.record().unwrap(), Some(packet));
    }
    assert_eq!(reader.record().unwrap(), Some(Record::Loss(loss)));
    let end = Record::End { reason: Reason::Seconds, text: "done after 2 s".into() };
    assert_eq!(reader.record().unwrap(), Some(end));
    assert_eq!(reader.record().unwrap(), None);
}

#[test]
fn the_writer_keeps_lengths_within_bounds() {
    let big = vec![1; SNAPLEN_MOST as usize + 10];
    // Three bytes each, so that the limit falls inside a character.
    let text = "\u{2603}".repeat(TEXT_MOST as usize);
    let out = written(SNAPLEN_MOST, |w| {
        w.packet(7, 3, &[9; 16]).unwrap();
        w.packet(8, 0, &big).unwrap();
        w.end(Reason::Error, &text).unwrap();
    });
    let mut reader = Reader::new(&out[..]);
    reader.header().unwrap();
    let Some(Record::Packet { wire, data, .. }) = reader.record().unwrap() else { panic!() };
    assert_eq!((wire, data.len()), (16, 16), "the wire is never shorter than what was captured");
    let Some(Record::Packet { wire, data, .. }) = reader.record().unwrap() else { panic!() };
    assert_eq!((wire, data.len()), (SNAPLEN_MOST, SNAPLEN_MOST as usize));
    let Some(Record::End { text, .. }) = reader.record().unwrap() else { panic!() };
    assert_eq!(text.len(), 4095);
    assert!(text.chars().all(|c| c == '\u{2603}'));
}

/// Counts the writes it gets.
struct Counted(Vec<usize>);

impl Write for Counted {
    fn write(&mut self, buf: &[u8]) -> io::Result<usize> {
        self.0.push(buf.len());
        Ok(buf.len())
    }

    fn flush(&mut self) -> io::Result<()> {
        Ok(())
    }
}

#[test]
fn the_writer_writes_in_blocks() {
    let mut counted = Counted(vec![]);
    let mut writer = Writer::new(&mut counted);
    for _ in 0..100 {
        writer.packet(1, 1000, &[0; 1000]).unwrap();
    }
    drop(writer);
    // 100 records of 1024 bytes: one block of 64 KiB went out unasked, and the rest waits for a
    // flush that did not come.
    assert_eq!(counted.0, vec![65536]);
}

fn rec(kind: u8, body: &[u8]) -> Vec<u8> {
    let mut out = vec![kind, 0, 0, 0, 0, 0, 0, 0];
    out.extend(body);
    out
}

fn packet_body(time: u64, captured: u32, wire: u32, data: &[u8]) -> Vec<u8> {
    let mut out = time.to_le_bytes().to_vec();
    out.extend(captured.to_le_bytes());
    out.extend(wire.to_le_bytes());
    out.extend(data);
    out
}

fn end_body(reason: u8, length: u32, text: &[u8]) -> Vec<u8> {
    let mut out = vec![reason, 0, 0, 0, 0, 0, 0, 0];
    out.extend(length.to_le_bytes());
    out.extend(text);
    out
}

#[test]
fn every_part_of_a_record_is_waited_for() {
    let whole = [
        rec(1, &packet_body(1, 3, 3, &[1, 2, 3, 0, 0, 0, 0, 0])),
        rec(2, &[0; 24]),
        rec(3, &end_body(3, 2, &[b'o', b'k', 0, 0])),
    ];
    for bytes in whole {
        for cut in 0..bytes.len() {
            assert_eq!(record(&bytes[..cut], 64), Ok(None), "{cut} bytes of {bytes:?}");
        }
        let (_, used) = record(&bytes, 64).unwrap().unwrap();
        assert_eq!(used, bytes.len());
    }
}

#[test]
fn a_malformed_record_is_refused() {
    let mut reserved = rec(2, &[0; 24]);
    reserved[3] = 1;
    let cases = [
        (reserved, "reserved part is not zero"),
        (rec(9, &[0; 24]), "no record has the type 9"),
        (rec(1, &packet_body(1, 65, 65, &[0; 72])), "a packet of 65 bytes"),
        (rec(1, &packet_body(1, 4, 3, &[0; 8])), "a packet of 4 bytes, 3 on the wire"),
        (rec(1, &packet_body(1, 3, 3, &[1, 2, 3, 0, 0, 0, 0, 9])), "padding is not zero"),
        (rec(3, &end_body(0, 0, &[0; 4])), "no end has the reason 0"),
        (rec(3, &end_body(6, 0, &[0; 4])), "no end has the reason 6"),
        (rec(3, &end_body(1, TEXT_MOST + 1, &[])), "more than 4096"),
        (rec(3, &end_body(1, 1, &[b'x', 0, 0, 1])), "an end's padding is not zero"),
        (rec(3, &end_body(1, 2, &[0xff, 0xfe, 0, 0])), "an end's text"),
    ];
    for (bytes, expected) in cases {
        let refused = record(&bytes, 64).unwrap_err();
        assert!(refused.contains(expected), "{refused:?} for {bytes:?}");
    }
    let mut end = rec(3, &end_body(1, 0, &[0; 4]));
    end[9] = 1;
    assert!(record(&end, 64).unwrap_err().contains("an end's reserved part"));
}

#[test]
fn a_malformed_header_is_refused() {
    assert_eq!(header(b"{\"schema\""), Ok(None));
    assert!(header(&vec![b' '; HEADER_MOST]).unwrap_err().contains("no header line"));
    assert!(header(b"[1]\n").unwrap_err().contains("the header is wrong"));
    let with = |change: &dyn Fn(&mut serde_json::Value)| {
        let mut value = serde_json::to_value(sample(64)).unwrap();
        change(&mut value);
        let mut line = serde_json::to_vec(&value).unwrap();
        line.push(b'\n');
        header(&line)
    };
    assert!(with(&|v| v["extra"] = 1.into()).unwrap_err().contains("unknown field"));
    assert!(with(&|v| v["schema"] = "masscan.capture/v2".into()).unwrap_err().contains("v2"));
    assert!(with(&|v| v["snaplen"]["effective"] = 0.into()).unwrap_err().contains("snaplen of 0"));
    let over = SNAPLEN_MOST + 1;
    assert!(with(&|v| v["snaplen"]["effective"] = over.into()).unwrap_err().contains("262145"));
    let (read, used) = with(&|_| ()).unwrap().unwrap();
    assert_eq!(read, sample(64));
    assert_eq!(used, serde_json::to_vec(&sample(64)).unwrap().len() + 1);
}

/// Fails every read.
struct Broken;

impl Read for Broken {
    fn read(&mut self, _: &mut [u8]) -> io::Result<usize> {
        Err(io::Error::other("the disk is gone"))
    }
}

#[test]
fn the_reader_says_where_its_input_ends() {
    let out = written(64, |w| w.packet(1, 1, &[1]).unwrap());
    let mut reader = Reader::new(&out[..]);
    assert_eq!(reader.record(), Err("the header is read first".into()));
    reader.header().unwrap();
    reader.record().unwrap();
    assert_eq!(reader.record(), Err("the input ends before its end record".into()));

    let mut reader = Reader::new(&out[..out.len() - 3]);
    reader.header().unwrap();
    assert_eq!(reader.record(), Err("the input ends inside a record".into()));

    let message = Reader::new(Broken).header().unwrap_err();
    assert_eq!(message, "the input can not be read: the disk is gone");
}
