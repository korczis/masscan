//! The sandbox handlers run in: one Wasmtime engine, a store of their own for each instance, fuel and
//! an epoch deadline for time, a limiter for memory, and no import at all.
//!
//! A fault spoils the whole batch and the instance: it answers the same fault from then on, and the
//! caller makes a new one from [`Compiled`].

use crate::limits::{MODULE_BYTES, TABLE_ELEMENTS, TICKS, WASM_STACK};
use crate::manifest::{Manifest, Runtime, State, is_id};
use crate::package::Package;
use jsonschema::Validator;
use packet::proved;
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value, json};
use std::sync::{Arc, OnceLock};
use wasmtime::{
    Config, Engine, ExternType, Memory, Module, ResourceLimiter, Store, StoreLimits,
    StoreLimitsBuilder, Trap, TypedFunc, ValType,
};

/// The guest that runs Rhai handlers, built by `rust/guest/build.sh`.
pub const RHAI_GUEST: &[u8] = include_bytes!("rhai-guest.wasm");

const PAGE: u64 = 64 << 10;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum FaultKind {
    /// The code trapped, or said it failed.
    Trap,
    /// It used the fuel of a batch.
    Fuel,
    /// It ran past its epoch deadline.
    Time,
    /// It wanted more memory than granted.
    Memory,
    /// It answered more than `output-bytes`.
    OutputSize,
    /// Its answer is not JSON.
    NotJson,
    /// Its answer, or the settings, break a schema.
    Schema,
    /// It does not keep ABI 1.
    Abi,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Fault {
    pub kind: FaultKind,
    pub detail: String,
}

fn fault(kind: FaultKind, detail: impl Into<String>) -> Fault {
    Fault { kind, detail: detail.into() }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum Severity {
    Info,
    Notice,
    Warning,
    Alert,
}

/// What a handler said about a batch, or about one record of it.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Observation {
    pub kind: String,
    pub severity: Severity,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub record: Option<u64>,
    #[serde(default)]
    pub fields: Map<String, Value>,
}

/// Grants what a store's limits grant and remembers whether it refused memory, so that the trap that
/// follows is reported as what it is.
struct Limits {
    inner: StoreLimits,
    refused: bool,
}

impl ResourceLimiter for Limits {
    fn memory_growing(
        &mut self,
        now: usize,
        want: usize,
        most: Option<usize>,
    ) -> wasmtime::Result<bool> {
        let ok = self.inner.memory_growing(now, want, most)?;
        self.refused |= !ok;
        Ok(ok)
    }

    fn table_growing(
        &mut self,
        now: usize,
        want: usize,
        most: Option<usize>,
    ) -> wasmtime::Result<bool> {
        self.inner.table_growing(now, want, most)
    }

    fn instances(&self) -> usize {
        self.inner.instances()
    }

    fn tables(&self) -> usize {
        self.inner.tables()
    }

    fn memories(&self) -> usize {
        self.inner.memories()
    }
}

pub struct Sandbox {
    engine: Engine,
    guest: OnceLock<Result<Module, Fault>>,
}

impl Sandbox {
    pub fn new() -> Self {
        let mut config = Config::new();
        config
            .consume_fuel(true)
            .epoch_interruption(true)
            .max_wasm_stack(WASM_STACK)
            .wasm_simd(false)
            .wasm_relaxed_simd(false)
            .wasm_multi_memory(false)
            .wasm_memory64(false);
        Self { engine: Engine::new(&config).unwrap(), guest: OnceLock::new() }
    }

    /// One tick of the clock every instance's deadline is counted in. A thread of the caller calls it
    /// at a steady rate; a call that runs past its deadline stops even if it has fuel left.
    pub fn tick(&self) {
        self.engine.increment_epoch();
    }

    fn module(&self, code: &[u8]) -> Result<Module, Fault> {
        if code.len() > MODULE_BYTES {
            return Err(fault(
                FaultKind::Abi,
                format!("a module has at most {MODULE_BYTES} bytes"),
            ));
        }
        let module =
            Module::new(&self.engine, code).map_err(|e| fault(FaultKind::Abi, format!("{e:#}")))?;
        if let Some(import) = module.imports().next() {
            let name = format!("{}.{}", import.module(), import.name());
            return Err(fault(
                FaultKind::Abi,
                format!("a handler imports nothing, this one {name}"),
            ));
        }
        let i32 = |t: ValType| matches!(t, ValType::I32);
        let i64 = |t: ValType| matches!(t, ValType::I64);
        let wants: [(&str, usize, usize, bool); 4] = [
            ("abi", 0, 1, false),
            ("alloc", 1, 1, false),
            ("configure", 2, 1, true),
            ("handle", 2, 1, true),
        ];
        for (name, params, results, wide) in wants {
            let kept = match module.get_export(name) {
                Some(ExternType::Func(f)) => {
                    let (p, r): (Vec<_>, Vec<_>) = (f.params().collect(), f.results().collect());
                    p.len() == params
                        && p.into_iter().all(i32)
                        && r.len() == results
                        && r.into_iter().all(|t| if wide { i64(t) } else { i32(t) })
                }
                _ => false,
            };
            if !kept {
                return Err(fault(FaultKind::Abi, format!("{name} is not exported as ABI 1 says")));
            }
        }
        if !matches!(module.get_export("memory"), Some(ExternType::Memory(_))) {
            return Err(fault(FaultKind::Abi, "memory is not exported"));
        }
        Ok(module)
    }

    /// Compiles a package's code, or takes the prepared Rhai guest, and checks that it keeps ABI 1.
    pub fn compile(&self, package: &Package) -> Result<Compiled, Fault> {
        let manifest = package.manifest().clone();
        let (module, source) = match manifest.runtime {
            Runtime::Wasm => (self.module(package.code())?, None),
            Runtime::Rhai => {
                let guest = self.guest.get_or_init(|| self.module(RHAI_GUEST)).clone()?;
                let source = std::str::from_utf8(package.code())
                    .map_err(|_| fault(FaultKind::Abi, "the script is not UTF-8"))?;
                (guest, Some(source.to_string()))
            }
        };
        // Manifest::parse compiled this schema already; a package has no other way in.
        let output = jsonschema::validator_for(&manifest.output).expect("a checked schema");
        let compiled = Compiled { module, source, manifest, output: Arc::new(output) };
        let mut probe = compiled.instantiate(TICKS)?;
        let abi = probe.abi.call(&mut probe.store, ()).map_err(|e| probe.fault_of(e))?;
        if abi != 1 {
            return Err(fault(FaultKind::Abi, format!("abi() answers {abi}, not 1")));
        }
        Ok(compiled)
    }
}

impl Default for Sandbox {
    fn default() -> Self {
        Self::new()
    }
}

/// Code that passed the checks, ready to be instantiated as often as needed.
#[derive(Clone)]
pub struct Compiled {
    module: Module,
    source: Option<String>,
    manifest: Manifest,
    output: Arc<Validator>,
}

impl Compiled {
    pub fn manifest(&self) -> &Manifest {
        &self.manifest
    }

    /// A fresh instance. Each call may run for `ticks` of [`Sandbox::tick`], at most `TICKS`.
    pub fn instantiate(&self, ticks: u64) -> Result<Instance, Fault> {
        let ticks = ticks.min(TICKS);
        let budget = &self.manifest.budget;
        let limits = StoreLimitsBuilder::new()
            .memory_size((budget.memory_pages * PAGE) as usize)
            .table_elements(TABLE_ELEMENTS)
            .instances(1)
            .tables(1)
            .memories(1)
            .build();
        let mut store = Store::new(self.module.engine(), Limits { inner: limits, refused: false });
        store.limiter(|l| l);
        store.set_fuel(budget.fuel).unwrap();
        store.set_epoch_deadline(ticks);
        let made = wasmtime::Instance::new(&mut store, &self.module, &[]);
        let instance = made.map_err(|e| fault_of(&store, e))?;
        let memory = instance.get_memory(&mut store, "memory").unwrap();
        let abi = instance.get_typed_func(&mut store, "abi").unwrap();
        let alloc = instance.get_typed_func(&mut store, "alloc").unwrap();
        let configure = instance.get_typed_func(&mut store, "configure").unwrap();
        let handle = instance.get_typed_func(&mut store, "handle").unwrap();
        Ok(Instance {
            compiled: self.clone(),
            store,
            memory,
            abi,
            alloc,
            configure,
            handle,
            ticks,
            settings: Vec::new(),
            handled: 0,
            fault: None,
        })
    }
}

fn fault_of(store: &Store<Limits>, e: wasmtime::Error) -> Fault {
    if store.data().refused {
        return fault(FaultKind::Memory, "it wanted more memory than memory-pages grants");
    }
    match e.downcast_ref::<Trap>() {
        Some(Trap::OutOfFuel) => fault(FaultKind::Fuel, "it used all the fuel of a batch"),
        Some(Trap::Interrupt) => fault(FaultKind::Time, "it ran past its deadline"),
        _ => fault(FaultKind::Trap, format!("{e:#}")),
    }
}

/// One instance of a handler, with its own memory and state.
pub struct Instance {
    compiled: Compiled,
    store: Store<Limits>,
    memory: Memory,
    abi: TypedFunc<(), i32>,
    alloc: TypedFunc<i32, i32>,
    configure: TypedFunc<(i32, i32), i64>,
    handle: TypedFunc<(i32, i32), i64>,
    ticks: u64,
    settings: Vec<u8>,
    handled: u64,
    fault: Option<Fault>,
}

impl Instance {
    fn fault_of(&self, e: wasmtime::Error) -> Fault {
        fault_of(&self.store, e)
    }

    /// Gives the handler its settings: `config` with the defaults of the manifest, checked against its
    /// schema. With `state: none` they are given again before every batch, which starts it anew.
    pub fn configure(&mut self, config: Option<&Value>) -> Result<(), Fault> {
        let settings = self
            .compiled
            .manifest
            .settings(config)
            .map_err(|e| fault(FaultKind::Schema, format!("config: {e}")))?;
        let mut text = json!({ "config": settings });
        if let Some(source) = &self.compiled.source {
            text["source"] = json!(source);
        }
        self.settings = text.to_string().into_bytes();
        self.guarded(|me| me.reconfigure())
    }

    fn reconfigure(&mut self) -> Result<(), Fault> {
        let settings = std::mem::take(&mut self.settings);
        let said = self.call(self.configure.clone(), &settings);
        self.settings = settings;
        let said = String::from_utf8_lossy(&said?).into_owned();
        if said.is_empty() {
            Ok(())
        } else {
            Err(fault(FaultKind::Trap, format!("configure: {said}")))
        }
    }

    /// Runs one batch. Either every observation is returned, each checked, or a fault and none.
    pub fn handle(&mut self, batch: &[u8]) -> Result<Vec<Observation>, Fault> {
        self.guarded(|me| me.run(batch))
    }

    fn guarded<T>(&mut self, work: impl FnOnce(&mut Self) -> Result<T, Fault>) -> Result<T, Fault> {
        if let Some(fault) = &self.fault {
            return Err(fault.clone());
        }
        let result = work(self);
        if let Err(fault) = &result {
            self.fault = Some(fault.clone());
        }
        result
    }

    fn run(&mut self, batch: &[u8]) -> Result<Vec<Observation>, Fault> {
        let most = self.compiled.manifest.budget.batch_bytes;
        if batch.len() as u64 > most {
            return Err(fault(
                FaultKind::Abi,
                format!("a batch of {} bytes, the budget is {most}", batch.len()),
            ));
        }
        if self.settings.is_empty() {
            return Err(fault(FaultKind::Abi, "a batch before configure"));
        }
        if self.handled > 0 && self.compiled.manifest.state == State::None {
            self.reconfigure()?;
        }
        self.handled += 1;
        let said = self.call(self.handle.clone(), batch)?;
        let records = batch.get(4..8).map_or(0, |n| u32::from_le_bytes(n.try_into().unwrap()));
        self.observations(&said, u64::from(records))
    }

    /// Writes `input` where the guest's `alloc` said, calls `func`, and reads its answer, every span
    /// checked by `proved::span`.
    fn call(&mut self, func: TypedFunc<(i32, i32), i64>, input: &[u8]) -> Result<Vec<u8>, Fault> {
        self.store.set_fuel(self.compiled.manifest.budget.fuel).unwrap();
        self.store.set_epoch_deadline(self.ticks);
        let len = input.len() as i32;
        let at = self.alloc.call(&mut self.store, len).map_err(|e| self.fault_of(e))?;
        let size = self.memory.data_size(&self.store) as u64;
        let room = proved::span(size, u64::from(at as u32), input.len() as u64);
        if !room.ok {
            return Err(fault(FaultKind::Abi, "alloc gave room outside its memory"));
        }
        self.memory.data_mut(&mut self.store)[at as u32 as usize..room.end as usize]
            .copy_from_slice(input);
        let answer = func.call(&mut self.store, (at, len)).map_err(|e| self.fault_of(e))? as u64;
        let (at, count) = (answer >> 32, answer & 0xffff_ffff);
        let most = self.compiled.manifest.budget.output_bytes;
        if count > most {
            return Err(fault(
                FaultKind::OutputSize,
                format!("{count} bytes, output-bytes is {most}"),
            ));
        }
        let size = self.memory.data_size(&self.store) as u64;
        let span = proved::span(size, at, count);
        if !span.ok {
            return Err(fault(FaultKind::Abi, "the answer lies outside its memory"));
        }
        Ok(self.memory.data(&self.store)[at as usize..span.end as usize].to_vec())
    }

    /// The answer as observations, all of them checked before any is given back.
    fn observations(&self, said: &[u8], records: u64) -> Result<Vec<Observation>, Fault> {
        let not_json = |e: String| fault(FaultKind::NotJson, e);
        let text = std::str::from_utf8(said).map_err(|e| not_json(e.to_string()))?;
        let value: Value = serde_json::from_str(text).map_err(|e| not_json(e.to_string()))?;
        let items = match value {
            Value::Array(items) => items,
            Value::Object(o) if o.len() == 1 && o.get("error").is_some_and(Value::is_string) => {
                return Err(fault(FaultKind::Trap, o["error"].as_str().unwrap()));
            }
            _ => return Err(fault(FaultKind::Schema, "the answer is not an array")),
        };
        let schema =
            |i: usize, e: String| fault(FaultKind::Schema, format!("observation {i}: {e}"));
        let mut out = Vec::with_capacity(items.len());
        for (i, item) in items.into_iter().enumerate() {
            let fields = item.get("fields").cloned().unwrap_or_else(|| json!({}));
            self.compiled
                .output
                .validate(&fields)
                .map_err(|e| schema(i, format!("fields: {e}")))?;
            let seen: Observation =
                serde_json::from_value(item).map_err(|e| schema(i, e.to_string()))?;
            if !is_id(&seen.kind) {
                return Err(schema(i, format!("kind {:?} is not an id", seen.kind)));
            }
            if seen.record.is_some_and(|r| r >= records) {
                return Err(schema(i, format!("the batch has {records} records")));
            }
            out.push(seen);
        }
        Ok(out)
    }
}
