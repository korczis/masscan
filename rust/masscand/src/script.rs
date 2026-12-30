//! Scripts in Rhai over the contract's operations. A script holds no right its caller has not:
//! each function is one operation, carried out by `Engine::call`, which checks and admits it as it
//! does for every surface. The language itself reaches no file, process, network or clock.

use crate::contract::{Contract, Operation, text};
use crate::engine::{Engine, Sink, describe_operations};
use crate::fault::{Code, Fault};
use crate::jobs::now_ms;
use rhai::serde::{from_dynamic, to_dynamic};
use rhai::{
    ASTNode, Dynamic, Engine as Rhai, EvalAltResult, Expr, FnCallExpr, Map as Bag,
    OptimizationLevel, Position, Scope, Stmt,
};
use serde_json::{Map, Value, json};
use std::cell::RefCell;
use std::collections::{BTreeMap, BTreeSet};
use std::rc::Rc;
use std::sync::Arc;
use std::time::Duration;
use tokio::runtime::Handle;
use tokio::sync::watch;
use tokio::time::{Instant, sleep, sleep_until};

/// Scripts at the same time; the others wait for their turn.
pub const TURNS: usize = 4;
const STEPS: u64 = 100_000_000;
const CALLS: usize = 1000;
const PRINTED: usize = 1 << 20;

/// Functions besides the operations and Rhai's own.
const OURS: [(&str, &str, &str); 1] =
    [("sleep", "sleep(ms)", "Waits, at most until the script's deadline.")];

/// Words of the language that look like functions and are not registered as such.
const BUILT_IN: [&str; 11] = [
    "Fn",
    "call",
    "curry",
    "debug",
    "is_def_fn",
    "is_def_var",
    "is_shared",
    "print",
    "this",
    "type_of",
    "eval",
];

/// The scripts that come with the server, each a file a test runs.
pub const LIBRARY: [(&str, &str); 6] = [
    ("compare-rates", include_str!("../../../examples/scripts/compare-rates.rhai")),
    ("two-steps", include_str!("../../../examples/scripts/two-steps.rhai")),
    ("what-changed", include_str!("../../../examples/scripts/what-changed.rhai")),
    ("follow-a-job", include_str!("../../../examples/scripts/follow-a-job.rhai")),
    ("filter-for-a-scan", include_str!("../../../examples/scripts/filter-for-a-scan.rhai")),
    ("block-by-block", include_str!("../../../examples/scripts/block-by-block.rhai")),
];

/// `scan.plan` is the function `scan_plan`.
fn function(op: &Operation) -> String {
    op.id.replace('.', "_")
}

/// What a script may call: every operation, except to run a script in turn.
fn callable(contract: &Contract) -> impl Iterator<Item = &Operation> {
    contract.operations.iter().filter(|o| !matches!(o.id.as_str(), "script.run" | "script.stream"))
}

/// The names an operation's input has.
fn names<'c>(contract: &'c Contract, op: &'c Operation) -> impl Iterator<Item = &'c str> {
    op.input.keys().map(String::as_str).chain(contract.accepted(op).map(|o| o.name.as_str()))
}

/// The contract's spelling: a script may write `wait_ms` where the contract has `wait-ms`.
fn spelled(contract: &Contract, op: &Operation, name: &str) -> Option<String> {
    let dashed = name.replace('_', "-");
    names(contract, op).find(|n| **n == *name || **n == *dashed).map(str::to_owned)
}

/// The language with its limits, before any function of ours.
fn language() -> Rhai {
    let mut lang = Rhai::new();
    lang.set_max_operations(STEPS)
        .set_max_call_levels(64)
        .set_max_expr_depths(64, 32)
        .set_max_variables(256)
        .set_max_functions(256)
        .set_max_string_size(4 << 20)
        .set_max_array_size(100_000)
        .set_max_map_size(10_000)
        .set_optimization_level(OptimizationLevel::None)
        .disable_symbol("eval");
    lang
}

/// How an operation is carried out for a script; `None` ends the script.
type Ask = Rc<dyn Fn(&'static Operation, Value) -> Option<Result<Value, Fault>>>;

fn bind(lang: &mut Rhai, contract: &'static Contract, ask: &Ask) {
    for op in callable(contract) {
        let carry = {
            let ask = ask.clone();
            move |input: Bag| -> Result<Dynamic, Box<EvalAltResult>> {
                let input: Map<String, Value> = from_dynamic(&Dynamic::from_map(input))?;
                let named = |(k, v): (String, Value)| (spelled(contract, op, &k).unwrap_or(k), v);
                match ask(op, Value::Object(input.into_iter().map(named).collect())) {
                    Some(Ok(answer)) => to_dynamic(answer),
                    Some(Err(fault)) => Err(thrown(&fault)),
                    None => {
                        Err(EvalAltResult::ErrorTerminated(Dynamic::UNIT, Position::NONE).into())
                    }
                }
            }
        };
        if op.required.is_empty() {
            let carry = carry.clone();
            lang.register_fn(function(op), move || carry(Bag::new()));
        }
        lang.register_fn(function(op), carry);
    }
}

/// A refusal as a value a script can catch: `catch (e) { e.code }`.
fn thrown(fault: &Fault) -> Box<EvalAltResult> {
    let facts = to_dynamic(&fault.json()["error"]).unwrap_or(Dynamic::UNIT);
    EvalAltResult::ErrorRuntime(facts, Position::NONE).into()
}

fn finding(severity: &str, message: impl Into<String>, at: Position) -> Value {
    json!({
        "severity": severity, "message": message.into(),
        "line": at.line().unwrap_or(1), "column": at.position().unwrap_or(1).max(1),
    })
}

/// Every function a script can call, for a reader and for an editor.
pub fn functions(contract: &Contract) -> Vec<Value> {
    let described = describe_operations(contract);
    let of = |op: &Operation| {
        let schema = contract.input_schema(op, None);
        let inputs = schema["properties"].as_object().into_iter().flatten().map(|(name, s)| {
            let kinds = s["anyOf"].as_array().cloned().unwrap_or_else(|| vec![s.clone()]);
            let kinds: Vec<String> = kinds.iter().map(|k| text(&k["type"])).collect();
            json!({
                "name": name, "type": kinds.join(" or "), "description": s["description"],
                "required": op.required.contains(name),
            })
        });
        let about = described.iter().find(|d| d["id"] == op.id);
        json!({
            "name": function(op), "operation": op.id, "effect": op.effect,
            "signature": format!("{}({})", function(op), if schema["properties"].as_object().is_some_and(Map::is_empty) { "" } else { "#{ ... }" }),
            "description": about.map(|d| d["summary"].clone()), "inputs": inputs.collect::<Vec<_>>(),
        })
    };
    let ours = OURS.iter().map(|(name, signature, about)| {
        json!({"name": name, "operation": null, "effect": "read", "signature": signature, "description": about, "inputs": []})
    });
    callable(contract).map(of).chain(ours).collect()
}

/// The same for an editor that reads Rhai's definition files.
pub fn definitions(contract: &Contract) -> String {
    let mut out = String::from(
        "// Generated by `masscand generate` from .ai/repo/surface/. Do not edit.\nmodule static;\n",
    );
    for f in functions(contract) {
        let wants = |required: bool| {
            let all = f["inputs"].as_array().into_iter().flatten();
            all.filter(|i| i["required"] == required).map(|i| text(&i["name"])).collect::<Vec<_>>()
        };
        out.push_str(&format!("\n/// {}\n", text(&f["description"])));
        for (word, names) in [("Required", wants(true)), ("Optional", wants(false))] {
            if !names.is_empty() {
                out.push_str(&format!("///\n/// {word}: {}\n", names.join(", ")));
            }
        }
        let argument = if f["operation"].is_null() { "ms: int" } else { "input: Map" };
        out.push_str(&format!("fn {}({argument});\n", text(&f["name"])));
    }
    out
}

/// A script of the library: its title, what it is about and what it may be given, from its head.
pub fn library() -> Vec<Value> {
    let one = |(name, source): (&str, &str)| {
        let head = source.lines().map_while(|l| l.strip_prefix("//")).map(str::trim);
        let (params, words): (Vec<&str>, Vec<&str>) = head.partition(|l| l.starts_with("params: "));
        let params = params.first().and_then(|p| serde_json::from_str(&p["params: ".len()..]).ok());
        let (title, summary) = words.split_first().unwrap_or((&name, &[]));
        json!({
            "name": name, "title": title, "summary": summary.join(" "),
            "params": params.unwrap_or(json!({})), "source": source,
        })
    };
    LIBRARY.into_iter().map(one).collect()
}

/// What is wrong with a script and which operations it names, without running it. Rhai looks a
/// function up only when it is called, so a name nobody has is found here.
pub fn check(contract: &'static Contract, source: &str) -> Value {
    let mut lang = language();
    bind(&mut lang, contract, &(Rc::new(|_, _| None) as Ask));
    let ast = match lang.compile(source) {
        Ok(ast) => ast,
        Err(e) => {
            let found = finding("error", e.err_type().to_string(), e.position());
            return json!({"valid": false, "findings": [found], "operations": []});
        }
    };
    let signatures = lang.gen_fn_signatures(true);
    let mut known: BTreeSet<&str> =
        signatures.iter().filter_map(|s| s.split('(').next()).map(str::trim).collect();
    known.extend(BUILT_IN);
    known.extend(OURS.map(|(name, ..)| name));
    let own: BTreeSet<String> = ast.iter_functions().map(|f| f.name.to_owned()).collect();
    let (mut findings, mut used) = (Vec::new(), BTreeMap::new());
    let mut visit = |call: &FnCallExpr, at: Position| {
        let name = call.name.as_str();
        if call.op_token.is_some() || own.contains(name) {
            return;
        }
        let Some(op) = callable(contract).find(|o| function(o) == name) else {
            if !known.contains(name) {
                findings.push(finding("warning", format!("there is no function {name}"), at));
            }
            return;
        };
        used.insert(op.id.as_str(), op.effect);
        if let Some(Expr::Map(written, _)) = call.args.first() {
            for (key, _) in &written.0 {
                if spelled(contract, op, &key.name).is_none() {
                    let message = format!("{name} takes no {}", key.name);
                    findings.push(finding("warning", message, key.pos));
                }
            }
        }
    };
    ast.walk(&mut |path| {
        if let Some(ASTNode::Expr(Expr::FnCall(call, at)) | ASTNode::Stmt(Stmt::FnCall(call, at))) =
            path.last()
        {
            visit(call, *at);
        }
        true
    });
    let used: Vec<Value> =
        used.into_iter().map(|(id, effect)| json!({"id": id, "effect": effect})).collect();
    json!({"valid": true, "findings": findings, "operations": used})
}

/// One run, as the script's own thread sees it.
struct Run {
    engine: Arc<Engine>,
    caller: String,
    sink: Sink,
    deadline: Instant,
    /// Closed when nobody waits for the answer any more.
    wanted: watch::Receiver<()>,
    said: RefCell<Said>,
}

#[derive(Default)]
struct Said {
    seq: u64,
    output: Vec<String>,
    printed: usize,
    cut: bool,
    calls: Vec<Value>,
}

impl Run {
    fn over(&self) -> bool {
        Instant::now() >= self.deadline || self.wanted.has_changed().is_err()
    }

    /// Waits for work unless the script has to end first.
    fn wait<T>(&self, work: impl Future<Output = T>) -> Option<T> {
        let mut wanted = self.wanted.clone();
        Handle::current().block_on(async {
            tokio::select! {
                biased;
                _ = wanted.changed() => None,
                () = sleep_until(self.deadline) => None,
                done = work => Some(done),
            }
        })
    }

    fn tell(&self, kind: &str, data: &Value) {
        let Some(sink) = &self.sink else { return };
        let seq = {
            let mut said = self.said.borrow_mut();
            said.seq += 1;
            said.seq
        };
        let event = json!({"seq": seq, "time": now_ms(), "type": kind, "data": data});
        // A reader that left is noticed by `over`.
        let _ = self.wait(sink.send(event));
    }

    fn print(&self, line: &str) {
        {
            let mut said = self.said.borrow_mut();
            said.printed += line.len() + 1;
            if said.printed > PRINTED {
                said.cut = true;
                return;
            }
            said.output.push(line.to_owned());
        }
        self.tell("print", &json!({"text": line}));
    }

    fn ask(&self, op: &Operation, input: Value) -> Option<Result<Value, Fault>> {
        if self.said.borrow().calls.len() >= CALLS {
            return Some(Err(Fault::new(
                Code::ScopeDenied,
                format!("a script makes at most {CALLS} calls"),
            )));
        }
        let began = Instant::now();
        let answer = self.wait(self.engine.call(&op.id, input, &self.caller, None))?;
        let error = answer.as_ref().err().map(|f| f.code.name());
        let call = json!({
            "operation": op.id, "ok": error.is_none(), "error": error,
            "ms": began.elapsed().as_secs_f64() * 1000.0,
        });
        self.said.borrow_mut().calls.push(call.clone());
        self.tell("call", &call);
        Some(answer)
    }

    fn eval(self, source: &str, params: Value) -> Result<Value, Fault> {
        let run = Rc::new(self);
        let mut lang = language();
        let contract = run.engine.contract;
        let each = run.clone();
        bind(&mut lang, contract, &(Rc::new(move |op, input| each.ask(op, input)) as Ask));
        let each = run.clone();
        lang.on_print(move |line| each.print(line));
        let each = run.clone();
        lang.on_debug(move |line, _, at| each.print(&format!("{at:?}: {line}")));
        let each = run.clone();
        lang.on_progress(move |_| each.over().then_some(Dynamic::UNIT));
        let each = run.clone();
        lang.register_fn("sleep", move |ms: i64| {
            let time = Duration::from_millis(ms.try_into().unwrap_or(0));
            each.wait(sleep(time)).ok_or_else(|| {
                Box::new(EvalAltResult::ErrorTerminated(Dynamic::UNIT, Position::NONE))
            })
        });
        let ast = lang.compile(source).map_err(|e| {
            let at = finding("error", e.err_type().to_string(), e.position());
            let detail = format!("{}:{}: {}", at["line"], at["column"], text(&at["message"]));
            Fault::invalid("the script does not parse").with(vec![detail])
        })?;
        let mut scope = Scope::new();
        let params = to_dynamic(params).map_err(|e| Fault::invalid(e.to_string()))?;
        scope.push_constant("params", params);
        let began = Instant::now();
        let ended = lang.eval_ast_with_scope::<Dynamic>(&mut scope, &ast);
        let ended = ended.and_then(|value| from_dynamic::<Value>(&value));
        let (state, value, error) = match ended {
            Ok(value) => ("succeeded", value, Value::Null),
            Err(e) if matches!(e.unwrap_inner(), EvalAltResult::ErrorTerminated(..)) => {
                let why = json!({"message": "the deadline passed", "code": null, "line": null, "column": null});
                ("interrupted", Value::Null, why)
            }
            Err(e) => ("failed", Value::Null, fell(&e)),
        };
        let said = run.said.take();
        Ok(json!({
            "state": state, "value": value, "error": error, "output": said.output,
            "truncated": said.cut, "calls": said.calls,
            "ms": began.elapsed().as_secs_f64() * 1000.0,
        }))
    }
}

/// Why a script failed, with the refusal's code when an operation refused.
fn fell(e: &EvalAltResult) -> Value {
    let at = e.position();
    let inner = e.unwrap_inner();
    let refused = match inner {
        EvalAltResult::ErrorRuntime(thrown, _) => from_dynamic::<Value>(thrown).ok(),
        _ => None,
    };
    let refused = refused.filter(|r| r["code"].is_string()).unwrap_or_default();
    let details = refused["details"].as_array().into_iter().flatten().map(text);
    let message = refused["message"].as_str().map_or_else(
        || inner.to_string(),
        |m| std::iter::once(m.to_owned()).chain(details).collect::<Vec<_>>().join("; "),
    );
    json!({"message": message, "code": refused["code"], "line": at.line(), "column": at.position()})
}

/// Runs a script for one caller. Dropping the future ends the script and what it waits for.
pub async fn run(
    engine: &Arc<Engine>,
    input: &Map<String, Value>,
    caller: &str,
    sink: Sink,
) -> Result<Value, Fault> {
    let turn = engine.scripts.clone().acquire_owned().await;
    let most = engine.policy.max_duration;
    let seconds = input.get("deadline-seconds").and_then(Value::as_u64).unwrap_or(most).min(most);
    let (waiting, wanted) = watch::channel(());
    let source = input.get("source").map(text).unwrap_or_default();
    let params = input.get("params").cloned().unwrap_or_else(|| json!({}));
    let run = (engine.clone(), caller.to_owned());
    let work = tokio::task::spawn_blocking(move || {
        let _turn = turn;
        let (engine, caller) = run;
        let deadline = Instant::now() + Duration::from_secs(seconds);
        let said = RefCell::default();
        Run { engine, caller, sink, deadline, wanted, said }.eval(&source, params)
    });
    let answer = work.await;
    drop(waiting);
    answer.map_err(|e| Fault::new(Code::Internal, format!("the script's thread ended: {e}")))?
}
