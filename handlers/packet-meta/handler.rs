//! packet-meta: for each batch, how many packets each protocol had and how many bytes they were on
//! the wire. ABI 1 of docs/surfaces/handlers.md; built by rust/guest/build.sh into handler.wasm.

use std::cell::RefCell;

thread_local! {
    static IO: RefCell<(Vec<u8>, Vec<u8>)> = const { RefCell::new((Vec::new(), Vec::new())) };
}

fn number(bytes: &[u8], at: usize, size: usize) -> u64 {
    bytes[at..at + size].iter().rev().fold(0, |n, b| n << 8 | u64::from(*b))
}

/// Packets of TCP, UDP, ICMP and the rest, all records, and the bytes on the wire.
fn count(batch: &[u8]) -> Option<[u64; 6]> {
    if batch.len() < 24 || &batch[..4] != b"MPB1" {
        return None;
    }
    let (mut at, mut seen) = (24, [0u64; 6]);
    for _ in 0..number(batch, 4, 4) {
        let rec = batch.get(at..at + 112)?;
        let size = number(rec, 0, 4) as usize;
        if size < 112 || at + size > batch.len() {
            return None;
        }
        seen[4] += 1;
        seen[5] += number(rec, 28, 4);
        let slot = match (number(rec, 4, 2), rec[41]) {
            (1, 6) => 0,
            (1, 17) => 1,
            (1, 1 | 58) => 2,
            _ => 3,
        };
        seen[slot] += 1;
        at += size;
    }
    Some(seen)
}

fn answer(out: &mut Vec<u8>, text: String) -> i64 {
    *out = text.into_bytes();
    ((out.as_ptr() as u32 as i64) << 32) | out.len() as i64
}

#[unsafe(no_mangle)]
pub extern "C" fn abi() -> i32 {
    1
}

#[unsafe(no_mangle)]
pub extern "C" fn alloc(len: i32) -> i32 {
    IO.with_borrow_mut(|(input, _)| {
        input.clear();
        input.resize(len.max(0) as usize, 0);
        input.as_ptr() as i32
    })
}

#[unsafe(no_mangle)]
pub extern "C" fn configure(_ptr: i32, _len: i32) -> i64 {
    IO.with_borrow_mut(|(_, out)| answer(out, String::new()))
}

#[unsafe(no_mangle)]
pub extern "C" fn handle(_ptr: i32, len: i32) -> i64 {
    IO.with_borrow_mut(|(input, out)| {
        let text = match count(&input[..(len.max(0) as usize).min(input.len())]) {
            Some([tcp, udp, icmp, other, records, bytes]) => format!(
                "[{{\"kind\":\"batch\",\"severity\":\"info\",\"fields\":{{\"records\":{records},\
                 \"bytes\":{bytes},\"tcp\":{tcp},\"udp\":{udp},\"icmp\":{icmp},\"other\":{other}}}}}]"
            ),
            None => "{\"error\":\"not a batch\"}".into(),
        };
        answer(out, text)
    })
}
