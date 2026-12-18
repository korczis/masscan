//! The classic BPF machine: its instructions, what a kernel refuses to load, and what a program
//! does with a packet. Sizes, codes and the listing are those of libpcap.

use serde_json::{Value, json};

/// Most instructions a kernel loads.
pub const LONGEST: usize = 4096;
const CELLS: usize = 16;

/// One instruction. `at` is the part of the source it came from, in characters.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub struct Insn {
    pub code: u16,
    pub jt: u8,
    pub jf: u8,
    pub k: u32,
    pub at: Option<(usize, usize)>,
}

/// What the registers held after an instruction.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Step {
    pub pc: usize,
    pub a: u32,
    pub x: u32,
}

fn load(packet: &[u8], at: Option<u32>, size: u16) -> Option<u32> {
    let at = at? as usize;
    let bytes = packet.get(at..at.checked_add([4, 2, 1][usize::from(size >> 3)])?)?;
    Some(bytes.iter().fold(0, |n, b| n << 8 | u32::from(*b)))
}

fn alu(op: u16, a: u32, b: u32) -> Option<u32> {
    Some(match op {
        0x00 => a.wrapping_add(b),
        0x10 => a.wrapping_sub(b),
        0x20 => a.wrapping_mul(b),
        0x30 => a.checked_div(b)?,
        0x40 => a | b,
        0x50 => a & b,
        0x60 => a.checked_shl(b).unwrap_or(0),
        0x70 => a.checked_shr(b).unwrap_or(0),
        0x80 => a.wrapping_neg(),
        0x90 => a.checked_rem(b)?,
        _ => a ^ b,
    })
}

/// How many bytes of the packet the program keeps; 0 drops it. The program has passed `check`.
/// `seen` is told every step.
pub fn run(program: &[Insn], packet: &[u8], length: u32, mut seen: impl FnMut(Step)) -> u32 {
    let (mut pc, mut a, mut x, mut cells) = (0, 0u32, 0u32, [0u32; CELLS]);
    loop {
        let Insn { code, jt, jf, k, .. } = program[pc];
        let other = if code & 0x08 == 0 { k } else { x };
        let next = match code & 0x07 {
            0 | 1 => {
                let size = code & 0x18;
                let value = match code & 0xe0 {
                    0x00 => Some(k),
                    0x20 => load(packet, Some(k), size),
                    0x40 => load(packet, x.checked_add(k), size),
                    0x60 => Some(cells[k as usize]),
                    0x80 => Some(length),
                    _ => load(packet, Some(k), size).map(|b| (b & 0xf) * 4),
                };
                // A load from beyond the packet ends the program.
                let Some(value) = value else {
                    seen(Step { pc, a, x });
                    return 0;
                };
                *(if code & 1 == 0 { &mut a } else { &mut x }) = value;
                0
            }
            2 => {
                cells[k as usize] = a;
                0
            }
            3 => {
                cells[k as usize] = x;
                0
            }
            4 => {
                let Some(value) = alu(code & 0xf0, a, other) else {
                    seen(Step { pc, a, x });
                    return 0;
                };
                a = value;
                0
            }
            5 => {
                let holds = match code & 0xf0 {
                    0x00 => None,
                    0x10 => Some(a == other),
                    0x20 => Some(a > other),
                    0x30 => Some(a >= other),
                    _ => Some(a & other != 0),
                };
                holds.map_or(k as usize, |yes| usize::from(if yes { jt } else { jf }))
            }
            6 => {
                seen(Step { pc, a, x });
                return if code & 0x18 == 0x10 { a } else { k };
            }
            _ => {
                if code & 0x80 == 0 {
                    x = a
                } else {
                    a = x
                }
                0
            }
        };
        seen(Step { pc, a, x });
        pc += next + 1;
    }
}

impl Insn {
    pub const fn new(code: u16, k: u32) -> Self {
        Self { code, jt: 0, jf: 0, k, at: None }
    }

    pub const fn is_jump(self) -> bool {
        self.code & 0x07 == 5
    }

    /// Where the program may go from `pc`: nowhere, on, or to one of two places.
    pub fn next(self, pc: usize) -> Vec<usize> {
        match self.code & 0x07 {
            6 => vec![],
            5 if self.code & 0xf0 == 0 => vec![pc + 1 + self.k as usize],
            5 => [self.jt, self.jf].map(|j| pc + 1 + usize::from(j)).to_vec(),
            _ => vec![pc + 1],
        }
    }

    /// The instruction as `tcpdump -d` names it, and what it works on.
    pub fn name(self, pc: usize) -> Option<(&'static str, String)> {
        let k = self.k;
        let (hex, plain) = (format!("#0x{k:x}"), format!("#{k}"));
        let cell = format!("M[{k}]");
        let with = |named: String| if self.code & 0x08 == 0 { named } else { "x".into() };
        Some(match self.code {
            0x00 => ("ld", hex),
            0x01 => ("ldx", hex),
            0x20 => ("ld", format!("[{k}]")),
            0x28 => ("ldh", format!("[{k}]")),
            0x30 => ("ldb", format!("[{k}]")),
            0x40 => ("ld", format!("[x + {k}]")),
            0x48 => ("ldh", format!("[x + {k}]")),
            0x50 => ("ldb", format!("[x + {k}]")),
            0x60 => ("ld", cell),
            0x61 => ("ldx", cell),
            0x80 => ("ld", "#pktlen".into()),
            0x81 => ("ldx", "#pktlen".into()),
            0xb1 => ("ldxb", format!("4*([{k}]&0xf)")),
            0x02 => ("st", cell),
            0x03 => ("stx", cell),
            0x04 | 0x0c => ("add", with(plain)),
            0x14 | 0x1c => ("sub", with(plain)),
            0x24 | 0x2c => ("mul", with(plain)),
            0x34 | 0x3c => ("div", with(plain)),
            0x44 | 0x4c => ("or", with(hex)),
            0x54 | 0x5c => ("and", with(hex)),
            0x64 | 0x6c => ("lsh", with(plain)),
            0x74 | 0x7c => ("rsh", with(plain)),
            0x84 => ("neg", String::new()),
            0x94 | 0x9c => ("mod", with(plain)),
            0xa4 | 0xac => ("xor", with(hex)),
            0x05 => ("ja", (pc + 1).saturating_add(k as usize).to_string()),
            0x15 | 0x1d => ("jeq", with(hex)),
            0x25 | 0x2d => ("jgt", with(hex)),
            0x35 | 0x3d => ("jge", with(hex)),
            0x45 | 0x4d => ("jset", with(hex)),
            0x06 => ("ret", plain),
            0x16 => ("ret", String::new()),
            0x07 => ("tax", String::new()),
            0x87 => ("txa", String::new()),
            _ => return None,
        })
    }

    /// The instruction for every surface.
    fn json(self, pc: usize) -> Value {
        let (op, arg) = self.name(pc).unwrap_or(("?", String::new()));
        let next = self.next(pc);
        let mut text = format!("({pc:03}) {op:<8} {arg}");
        if let [yes, no] = next[..] {
            text = format!("{text:<32}jt {yes}\tjf {no}");
        }
        let mut out = json!({
            "pc": pc, "op": op, "arg": arg, "text": text.trim_end(), "next": next,
            "code": self.code, "jt": self.jt, "jf": self.jf, "k": self.k,
        });
        if let Some((from, to)) = self.at {
            out["from"] = json!(from);
            out["to"] = json!(to);
        }
        out
    }
}

pub fn listing(program: &[Insn]) -> Vec<Value> {
    program.iter().enumerate().map(|(pc, insn)| insn.json(pc)).collect()
}

/// What makes a kernel refuse a program: it could leave it, run for ever, or read beside its memory.
pub fn check(program: &[Insn]) -> Result<(), String> {
    if program.is_empty() || program.len() > LONGEST {
        return Err(format!("a program has 1 to {LONGEST} instructions, not {}", program.len()));
    }
    for (pc, insn) in program.iter().enumerate() {
        let Some((name, _)) = insn.name(pc) else {
            return Err(format!("instruction {pc}: no such code {}", insn.code));
        };
        if matches!(insn.code, 0x60 | 0x61 | 0x02 | 0x03) && insn.k as usize >= CELLS {
            return Err(format!("instruction {pc}: {name} has {CELLS} cells, not {}", insn.k));
        }
        if matches!(insn.code, 0x34 | 0x94) && insn.k == 0 {
            return Err(format!("instruction {pc}: {name} by zero"));
        }
        if matches!(insn.code, 0x64 | 0x74) && insn.k > 31 {
            return Err(format!("instruction {pc}: {name} by more than 31 bits"));
        }
        if insn.next(pc).iter().any(|to| *to >= program.len()) {
            return Err(format!("instruction {pc}: {name} leaves the program"));
        }
    }
    Ok(())
}

/// The program as iptables' `-m bpf --bytecode` takes it; with line breaks it is `tcpdump -ddd`.
pub fn bytecode(program: &[Insn]) -> String {
    let each = program.iter().map(|i| format!(",{} {} {} {}", i.code, i.jt, i.jf, i.k));
    format!("{}{}", program.len(), each.collect::<String>())
}

/// Reads either form of `bytecode`.
pub fn read(text: &str) -> Result<Vec<Insn>, String> {
    let mut lines = text.split([',', '\n']).map(str::trim).filter(|l| !l.is_empty());
    let count = lines.next().and_then(|n| n.parse::<usize>().ok());
    let count = count.ok_or("bytecode starts with the number of instructions")?;
    let insn = |(pc, line): (usize, &str)| {
        let mut fields = line.split_whitespace().map(|n| n.parse::<u32>().ok());
        let mut field = |most: u32| fields.next().flatten().filter(|n| *n <= most);
        let read = (field(0xffff), field(0xff), field(0xff), field(u32::MAX));
        let (Some(code), Some(jt), Some(jf), Some(k)) = read else {
            return Err(format!("instruction {pc}: not four numbers: {line}"));
        };
        Ok(Insn { code: code as u16, jt: jt as u8, jf: jf as u8, k, at: None })
    };
    let program = lines.enumerate().map(insn).collect::<Result<Vec<_>, _>>()?;
    if program.len() != count {
        return Err(format!("{count} instructions announced, {} given", program.len()));
    }
    check(&program)?;
    Ok(program)
}
