//! The guest that runs Rhai handlers, ABI 1 of `docs/surfaces/handlers.md`. It imports nothing: what
//! it may read is what the host writes into its memory, and what it says is the text it answers.
//!
//! A script error answers `{"error": "..."}` instead of an array, so the host sees why the whole batch
//! gave nothing. A panic aborts, which the host sees as a trap.

use rhai::{AST, Array, CallFnOptions, Dynamic, Engine, Map, Scope};
use std::cell::RefCell;
use std::net::{Ipv4Addr, Ipv6Addr};
use std::rc::Rc;

/// Rhai's own ceilings. Fuel and the epoch of the host stop a script first; these keep a single
/// value or call from taking the memory the host granted.
const OPERATIONS: u64 = 50_000_000;
const CALL_LEVELS: usize = 32;
const EXPR_DEPTH: usize = 64;
const FN_EXPR_DEPTH: usize = 32;
const STRING_BYTES: usize = 64 << 10;
const ARRAY_ITEMS: usize = 8_192;
const MAP_ITEMS: usize = 8_192;
const VARIABLES: usize = 1_024;
const FUNCTIONS: usize = 256;

const HEAD: usize = 24;
const RECORD: usize = 112;
const KINDS: [&str; 5] = ["", "packet", "flow", "dns", "http"];

/// `config` and `state` as the script sees them; replaced on each `configure`.
type Vars = Rc<RefCell<(Dynamic, Dynamic)>>;

struct Guest {
    input: Vec<u8>,
    output: Vec<u8>,
    engine: Engine,
    vars: Vars,
    source: Option<String>,
    ast: Option<AST>,
}

thread_local! {
    static GUEST: RefCell<Guest> = RefCell::new(Guest::new());
}

impl Guest {
    fn new() -> Self {
        let vars: Vars = Rc::new(RefCell::new((Dynamic::UNIT, Dynamic::UNIT)));
        let mut engine = Engine::new();
        engine
            .set_max_operations(OPERATIONS)
            .set_max_call_levels(CALL_LEVELS)
            .set_max_expr_depths(EXPR_DEPTH, FN_EXPR_DEPTH)
            .set_max_string_size(STRING_BYTES)
            .set_max_array_size(ARRAY_ITEMS)
            .set_max_map_size(MAP_ITEMS)
            .set_max_variables(VARIABLES)
            .set_max_functions(FUNCTIONS)
            .disable_symbol("eval")
            .on_print(|_| {})
            .on_debug(|_, _, _| {});
        // Functions of Rhai see no outer variable, so `config` and `state` are resolved by name.
        // `state` is shared, so what a function writes to it stays; `config` is a constant.
        let seen = vars.clone();
        #[allow(deprecated)]
        engine.on_var(move |name, _, _| {
            let vars = seen.borrow();
            Ok(match name {
                "state" => Some(vars.1.clone()),
                "config" => Some(vars.0.clone()),
                _ => None,
            })
        });
        Self { input: Vec::new(), output: Vec::new(), engine, vars, source: None, ast: None }
    }

    fn answer(&mut self, text: &str) -> i64 {
        self.output.clear();
        self.output.extend_from_slice(text.as_bytes());
        ((self.output.as_ptr() as u32 as i64) << 32) | self.output.len() as i64
    }

    fn read(&self, ptr: i32, len: i32) -> Result<&[u8], String> {
        let fits = ptr as usize == self.input.as_ptr() as usize && len as usize <= self.input.len();
        fits.then(|| &self.input[..len as usize]).ok_or_else(|| "read past what alloc gave".into())
    }

    /// Starts anew: new settings and an empty state. The script is compiled again only if it changed,
    /// so a host that configures before every batch of a handler with `state: none` pays little.
    fn configure(&mut self, ptr: i32, len: i32) -> Result<(), String> {
        let text: serde_json::Value =
            serde_json::from_slice(self.read(ptr, len)?).map_err(|e| e.to_string())?;
        let source = text.get("source").and_then(|s| s.as_str()).ok_or("no source")?;
        let config = text.get("config").cloned().unwrap_or_else(|| serde_json::json!({}));
        let config = rhai::serde::to_dynamic(config).map_err(|e| e.to_string())?;
        if self.source.as_deref() != Some(source) {
            self.ast = None;
            let ast = self.engine.compile(source).map_err(|e| e.to_string())?;
            if !ast.iter_functions().any(|f| f.name == "handle" && f.params.len() == 1) {
                return Err("the script has no fn handle(records)".into());
            }
            self.source = Some(source.into());
            self.ast = Some(ast);
        }
        *self.vars.borrow_mut() = (config, Dynamic::from_map(Map::new()).into_shared());
        Ok(())
    }

    fn handle(&mut self, ptr: i32, len: i32) -> Result<String, String> {
        let ast = self.ast.as_ref().ok_or("handle before configure")?;
        let records = records(self.read(ptr, len)?)?;
        let options = CallFnOptions::new().eval_ast(false).rewind_scope(true);
        let said: Dynamic = self
            .engine
            .call_fn_with_options(options, &mut Scope::new(), ast, "handle", (records,))
            .map_err(|e| e.to_string())?;
        let said = said.into_array().map_err(|t| format!("handle answered {t}, not an array"))?;
        let mut out = Vec::with_capacity(said.len());
        for item in said {
            let mut item =
                item.try_cast::<Map>().ok_or("an observation is a map with kind and fields")?;
            item.entry("severity".into()).or_insert_with(|| "info".into());
            item.entry("fields".into()).or_insert_with(|| Map::new().into());
            let value: serde_json::Value =
                rhai::serde::from_dynamic(&item.into()).map_err(|e| e.to_string())?;
            out.push(value);
        }
        Ok(serde_json::Value::Array(out).to_string())
    }
}

fn number(bytes: &[u8], at: usize, size: usize) -> u64 {
    bytes[at..at + size].iter().rev().fold(0, |n, b| n << 8 | u64::from(*b))
}

/// The records of a batch as maps. Every length is checked before it is used.
fn records(batch: &[u8]) -> Result<Array, String> {
    if batch.len() < HEAD || &batch[..4] != b"MPB1" {
        return Err("not a batch".into());
    }
    let count = number(batch, 4, 4);
    let (mut at, mut out) = (HEAD, Array::new());
    for index in 0..count {
        let rest = &batch[at.min(batch.len())..];
        let size = if rest.len() >= RECORD { number(rest, 0, 4) as usize } else { 0 };
        if size < RECORD || size > rest.len() || size % 8 != 0 {
            return Err(format!("record {index} has a bad length"));
        }
        let rec = &rest[..size];
        let body_len = number(rec, 104, 4) as usize;
        if body_len > size - RECORD {
            return Err(format!("record {index} has a body longer than itself"));
        }
        out.push(record(index, rec, &rec[RECORD..RECORD + body_len])?.into());
        at += size;
    }
    if at != batch.len() {
        return Err("bytes after the last record".into());
    }
    Ok(out)
}

fn address(rec: &[u8], at: usize) -> String {
    match rec[40] {
        4 => Ipv4Addr::from(<[u8; 4]>::try_from(&rec[at..at + 4]).unwrap()).to_string(),
        6 => Ipv6Addr::from(<[u8; 16]>::try_from(&rec[at..at + 16]).unwrap()).to_string(),
        _ => String::new(),
    }
}

fn flags(bits: u8) -> String {
    "FSRPAUEC".chars().enumerate().filter(|(i, _)| bits & (1 << i) != 0).map(|(_, c)| c).collect()
}

fn record(index: u64, rec: &[u8], body: &[u8]) -> Result<Map, String> {
    let n = |at, size| Dynamic::from_int(number(rec, at, size) as i64);
    let kind = number(rec, 4, 2) as usize;
    let bits = number(rec, 6, 2);
    let vlan = number(rec, 36, 2);
    let mut map = Map::new();
    let mut put = |key: &str, value: Dynamic| {
        map.insert(key.into(), value);
    };
    put("index", Dynamic::from_int(index as i64));
    put("kind", KINDS.get(kind).copied().unwrap_or("").into());
    put("number", n(8, 8));
    put("time", n(16, 8));
    put("captured", n(24, 4));
    put("length", n(28, 4));
    put("link", n(32, 2));
    put("ethertype", n(34, 2));
    put("vlan", Dynamic::from_int(if vlan == 0xffff { -1 } else { vlan as i64 }));
    put("version", n(40, 1));
    put("proto", n(41, 1));
    put("ttl", n(42, 1));
    put("flags", flags(rec[43]).into());
    put("sport", n(44, 2));
    put("dport", n(46, 2));
    put("src", address(rec, 48).into());
    put("dst", address(rec, 64).into());
    put("flow", n(80, 8));
    put("payload_length", n(88, 4));
    put("seq", n(92, 4));
    put("ack", n(96, 4));
    put("problems", n(100, 4));
    put("cut", (bits & 1 != 0).into());
    put("reverse", (bits & 2 != 0).into());
    put("incomplete", (bits & 4 != 0).into());
    put("uncertain", (bits & 8 != 0).into());
    if kind == 1 {
        put("payload", Dynamic::from_blob(body.to_vec()));
    } else {
        let data: serde_json::Value =
            serde_json::from_slice(body).map_err(|e| format!("record {index}: {e}"))?;
        put("data", rhai::serde::to_dynamic(data).map_err(|e| e.to_string())?);
    }
    Ok(map)
}

fn error(text: &str) -> String {
    serde_json::json!({ "error": text }).to_string()
}

#[unsafe(no_mangle)]
pub extern "C" fn abi() -> i32 {
    1
}

#[unsafe(no_mangle)]
pub extern "C" fn alloc(len: i32) -> i32 {
    GUEST.with_borrow_mut(|g| {
        g.input.clear();
        g.input.resize(len.max(0) as usize, 0);
        g.input.as_ptr() as i32
    })
}

#[unsafe(no_mangle)]
pub extern "C" fn configure(ptr: i32, len: i32) -> i64 {
    GUEST.with_borrow_mut(|g| {
        let said = g.configure(ptr, len).err().unwrap_or_default();
        g.answer(&said)
    })
}

#[unsafe(no_mangle)]
pub extern "C" fn handle(ptr: i32, len: i32) -> i64 {
    GUEST.with_borrow_mut(|g| {
        let said = g.handle(ptr, len).unwrap_or_else(|e| error(&e));
        g.answer(&said)
    })
}
