//! The GraphQL projection: one typed schema, built from the contract when the server starts. What
//! only reads is a query, what has an effect is a mutation, what streams is a subscription.

use crate::contract::{Contract, Effect, Mode, Operation, camel, pascal};
use crate::engine::{Engine, Told, told};
use crate::fault::Fault;
use async_graphql::async_trait::async_trait;
use async_graphql::dynamic::{
    Enum, EnumItem, Field, FieldFuture, InputObject, InputValue, Object, ResolverContext, Scalar,
    Schema, Subscription, SubscriptionField, SubscriptionFieldFuture, Type, TypeRef,
};
use async_graphql::extensions::{
    Extension, ExtensionContext, ExtensionFactory, NextResolve, ResolveInfo,
};
use async_graphql::registry::MetaType;
use async_graphql::{Error, ErrorExtensionValues, Name, PathSegment, ServerResult, Value as Gql};
use futures_util::StreamExt;
use serde_json::{Value, json};
use std::collections::BTreeMap;
use std::sync::Arc;
use tokio::sync::mpsc::channel;

/// GraphiQL's introspection is 13 deep and asks for some 200 fields.
const DEPTH: usize = 20;
const COMPLEXITY: usize = 1000;

/// A word of the contract as a GraphQL name: `utf-8` is `utf_8`.
fn word(value: &str) -> String {
    value.replace(['-', '.'], "_")
}

/// The JSON type a schema names, `null` left out.
fn kind(schema: &Value) -> &str {
    let kinds =
        schema["type"].as_array().map_or(std::slice::from_ref(&schema["type"]), Vec::as_slice);
    kinds.iter().filter_map(Value::as_str).find(|k| *k != "null").unwrap_or("string")
}

/// What an operation answers. A streaming one answers many times: each event, then the end.
fn answer(op: &Operation) -> Value {
    if op.mode == Mode::Stream {
        json!({"type": "object", "properties": {"event": {"ref": "Event"}, "done": op.output}})
    } else {
        op.output.clone()
    }
}

/// Gathers the types the operations mention. A name stands for one shape; two would be a fault of
/// the contract, so building stops there.
struct Types {
    contract: &'static Contract,
    made: BTreeMap<String, Value>,
    words: BTreeMap<String, String>,
    out: Vec<Type>,
}

impl Types {
    /// Whether `name` is new here. It may come again, but only for the same shape.
    fn first(&mut self, name: &str, schema: &Value) -> bool {
        let old = self.made.insert(name.to_owned(), schema.clone());
        assert!(old.as_ref().is_none_or(|old| old == schema), "two shapes share the name {name}");
        old.is_none()
    }

    /// The type of a schema, registered as `name` when it needs a name of its own.
    fn of(&mut self, schema: &Value, name: &str, input: bool) -> TypeRef {
        if let Some(to) = schema["ref"].as_str() {
            return self.of(&self.contract.definitions[to], to, input);
        }
        if let Some(words) = schema["enum"].as_array() {
            let name = self.words.entry(json!(words).to_string()).or_insert(name.into()).clone();
            if self.first(&name, &json!(words)) {
                let items = words.iter().filter_map(Value::as_str);
                let items = items.map(|w| EnumItem::new(word(w)).description(format!("`{w}`")));
                self.out.push(Enum::new(&name).items(items).into());
            }
            return TypeRef::named(name);
        }
        if let Some(kinds) = schema["anyOf"].as_array() {
            if self.first(name, schema) {
                let about = kinds.iter().map(|k| match kind(k) {
                    "integer" => format!("an integer from {} to {}", k["minimum"], k["maximum"]),
                    "boolean" => "`true` or `false`".into(),
                    _ => format!("`{}`", k["const"]),
                });
                let about = about.collect::<Vec<_>>().join(", or ");
                self.out.push(Scalar::new(name).description(about).into());
            }
            return TypeRef::named(name);
        }
        // What may be any JSON says no type.
        if schema.get("type").is_none() {
            return TypeRef::named("JSON");
        }
        match kind(schema) {
            "array" => {
                let item = self.of(&schema["items"], name, input);
                TypeRef::List(Box::new(TypeRef::NonNull(Box::new(item))))
            }
            "object" if schema["properties"].is_object() && input => {
                self.input(&format!("{name}Input"), schema)
            }
            "object" if schema["properties"].is_object() => self.object(name, schema),
            "object" => TypeRef::named("JSON"),
            // GraphQL's Int has 32 bits; what may be larger says so.
            "integer" if schema["maximum"].as_i64().is_some_and(|m| m <= i32::MAX.into()) => {
                TypeRef::named(TypeRef::INT)
            }
            "integer" => TypeRef::named("Long"),
            "number" => TypeRef::named(TypeRef::FLOAT),
            "boolean" => TypeRef::named(TypeRef::BOOLEAN),
            _ => TypeRef::named(TypeRef::STRING),
        }
    }

    /// Each property with its type and description; what the schema requires is never null, unless
    /// it says `null` itself or is an answer of any JSON, which `null` is.
    fn members<'s>(&mut self, owner: &str, schema: &'s Value, input: bool) -> Vec<Member<'s>> {
        let properties = schema["properties"].as_object().into_iter().flatten();
        let mut out = Vec::new();
        for (name, shape) in properties {
            let own = if input { pascal(name) } else { format!("{owner}{}", pascal(name)) };
            let mut ty = self.of(shape, &own, input);
            let any = ["ref", "enum", "anyOf", "type"].iter().all(|k| shape.get(k).is_none());
            let null = holds(&shape["type"], "null") || any && !input;
            if holds(&schema["required"], name) && !null {
                ty = TypeRef::NonNull(Box::new(ty));
            }
            let about = match shape["ref"].as_str() {
                Some(to) => &self.contract.definitions[to]["description"],
                None => &shape["description"],
            };
            let about = about.as_str().unwrap_or_default().to_owned();
            out.push(Member { name: camel(name), ty, about, shape });
        }
        out
    }

    fn object(&mut self, name: &str, schema: &Value) -> TypeRef {
        if self.first(name, schema) {
            let mut object = Object::new(name);
            for Member { name, ty, about, .. } in self.members(name, schema, false) {
                let key = name.clone();
                let field = Field::new(name, ty, move |ctx| {
                    let held = ctx.parent_value.as_value();
                    let Some(Gql::Object(held)) = held else { return FieldFuture::Value(None) };
                    FieldFuture::from_value(held.get(key.as_str()).cloned())
                });
                object = object.field(field.description(about));
            }
            if let Some(about) = schema["description"].as_str() {
                object = object.description(about);
            }
            self.out.push(object.into());
        }
        TypeRef::named(name)
    }

    fn values(&mut self, schema: &Value) -> Vec<InputValue> {
        let value = |Member { name, ty, about, shape }: Member<'_>| {
            let value = InputValue::new(name, ty).description(about);
            match shape.get("default").map(|d| translate(shape, d.clone(), true)) {
                None => value,
                Some(Value::String(word)) if shape["enum"].is_array() => {
                    value.default_value(Gql::Enum(Name::new(word)))
                }
                Some(default) => value.default_value(gql(default)),
            }
        };
        self.members("", schema, true).into_iter().map(value).collect()
    }

    fn input(&mut self, name: &str, schema: &Value) -> TypeRef {
        if self.first(name, schema) {
            let object = InputObject::new(name);
            let object = self.values(schema).into_iter().fold(object, InputObject::field);
            self.out.push(object.into());
        }
        TypeRef::named(name)
    }

    /// An operation's own inputs one by one, or with the options of a scan as a single `input`.
    fn arguments(&mut self, op: &Operation) -> Vec<InputValue> {
        let schema = self.contract.input_schema(op, None);
        if op.accepts.is_none() {
            return self.values(&schema);
        }
        let ty = self.input(&format!("{}Input", pascal(&op.id)), &schema);
        vec![InputValue::new("input", ty).description("Every option the operation takes.")]
    }
}

struct Member<'s> {
    name: String,
    ty: TypeRef,
    about: String,
    shape: &'s Value,
}

/// Whether a schema's word or list of words has this one.
fn holds(words: &Value, word: &str) -> bool {
    words.as_array().is_some_and(|words| words.iter().any(|w| w == word))
}

fn gql(value: Value) -> Gql {
    Gql::from_json(value).expect("GraphQL holds every JSON value")
}

/// A value with the contract's names and words as GraphQL spells them, or back again. Nothing
/// else changes: the engine judges the input as it does for every surface.
fn translate(schema: &Value, value: Value, out: bool) -> Value {
    match value {
        Value::Object(mut held) if schema["properties"].is_object() => {
            let named = |(name, schema): (&String, &Value)| {
                let (plain, safe) = (name.clone(), camel(name));
                let (from, to) = if out { (plain, safe) } else { (safe, plain) };
                // An input left null is an input left out.
                let value = held.remove(&from).filter(|v| !v.is_null())?;
                Some((to, translate(schema, value, out)))
            };
            Value::Object(
                schema["properties"].as_object().into_iter().flatten().filter_map(named).collect(),
            )
        }
        Value::Array(items) => {
            items.into_iter().map(|v| translate(&schema["items"], v, out)).collect()
        }
        // GraphQL lets a caller write a list of one without its brackets.
        one if kind(schema) == "array" => json!([translate(&schema["items"], one, out)]),
        Value::String(said) => {
            let words = schema["enum"].as_array().into_iter().flatten().filter_map(Value::as_str);
            let pairs = words.map(|w| (w.to_owned(), word(w)));
            let mut pairs =
                pairs.map(|(plain, safe)| if out { (plain, safe) } else { (safe, plain) });
            json!(pairs.find(|(from, _)| *from == said).map_or(said, |(_, to)| to))
        }
        value => value,
    }
}

/// A refusal as GraphQL reports one: the words, and the rest of the fault under `extensions`.
fn refusal(fault: &Fault) -> Error {
    let mut extensions = ErrorExtensionValues::default();
    let facts = fault.json();
    for name in ["code", "retry", "details"] {
        extensions.set(name, gql(facts["error"][name].clone()));
    }
    Error { message: fault.message.clone(), source: None, extensions: Some(extensions) }
}

/// Says which field a refusal belongs to. The library leaves that out for a schema that is made at
/// run time, and the GraphQL specification asks for it.
struct Placed;

impl ExtensionFactory for Placed {
    fn create(&self) -> Arc<dyn Extension> {
        Arc::new(Self)
    }
}

#[async_trait]
impl Extension for Placed {
    async fn resolve(
        &self,
        ctx: &ExtensionContext<'_>,
        info: ResolveInfo<'_>,
        next: NextResolve<'_>,
    ) -> ServerResult<Option<Gql>> {
        // Only an operation refuses, and operations are the fields at the top.
        let field = info.alias.unwrap_or(info.name).to_owned();
        next.run(ctx, info).await.map_err(|mut error| {
            let (path, own) = (std::mem::take(&mut error.path), vec![PathSegment::Field(field)]);
            error.path = if path.is_empty() { own } else { path };
            error
        })
    }
}

/// One operation with its schemas written out, ready to be called.
struct Bound {
    op: &'static Operation,
    input: Value,
    output: Value,
}

impl Bound {
    fn new(contract: &'static Contract, op: &'static Operation) -> Arc<Self> {
        let output = contract.expand(&answer(op), None);
        Arc::new(Self { op, input: contract.input_schema(op, None), output })
    }

    /// The server's engine and the input of one call.
    fn asked(&self, ctx: &ResolverContext) -> Result<(Arc<Engine>, Value), Error> {
        let given = Gql::Object(ctx.args.as_index_map().clone()).into_json()?;
        let given = if self.op.accepts.is_some() { given["input"].clone() } else { given };
        let given = if given.is_null() { json!({}) } else { given };
        Ok((ctx.data::<Arc<Engine>>()?.clone(), translate(&self.input, given, false)))
    }

    fn told(&self, value: Value) -> Gql {
        gql(translate(&self.output, value, true))
    }
}

/// A query or a mutation.
fn field(bound: Arc<Bound>, ty: TypeRef) -> Field {
    Field::new(camel(&bound.op.id), ty, move |ctx| {
        let (bound, asked) = (bound.clone(), bound.asked(&ctx));
        FieldFuture::new(async move {
            let (engine, input) = asked?;
            let answer = engine.call(&bound.op.id, input, "graphql", None).await;
            Ok(Some(bound.told(answer.map_err(|f| refusal(&f))?)))
        })
    })
}

/// A subscription: `event` while the operation runs, and `done` as its last word.
fn subscription(bound: Arc<Bound>, ty: TypeRef) -> SubscriptionField {
    SubscriptionField::new(camel(&bound.op.id), ty, move |ctx| {
        let (bound, asked) = (bound.clone(), bound.asked(&ctx));
        SubscriptionFieldFuture::new(async move {
            let (engine, input) = asked?;
            let (sink, events) = channel(64);
            let op = bound.op;
            let call = async move { engine.call(&op.id, input, "graphql", Some(sink)).await };
            Ok(told(call, events).map(move |said| match said {
                Told::Event(event) => Ok(bound.told(json!({"event": event}))),
                Told::End(Ok(done)) => Ok(bound.told(json!({"done": done}))),
                Told::End(Err(fault)) => Err(refusal(&fault)),
            }))
        })
    })
}

/// The schema of every operation. It holds no engine: a request brings the one it is for.
pub fn schema(contract: &'static Contract) -> Schema {
    let mut types =
        Types { contract, made: BTreeMap::new(), words: BTreeMap::new(), out: Vec::new() };
    let (mut query, mut mutation) = (Object::new("Query"), Object::new("Mutation"));
    let mut follow = Subscription::new("Subscription");
    for op in &contract.operations {
        let name = match op.mode {
            Mode::Stream => format!("{}Update", pascal(&op.id)),
            _ => format!("{}Result", pascal(&op.id)),
        };
        let ty = TypeRef::NonNull(Box::new(types.of(&answer(op), &name, false)));
        let (bound, about) = (Bound::new(contract, op), format!("{}. {}", op.title, op.summary));
        let arguments = types.arguments(op);
        if op.mode == Mode::Stream {
            let field = subscription(bound, ty).description(about);
            follow = follow.field(arguments.into_iter().fold(field, SubscriptionField::argument));
            continue;
        }
        let field = field(bound, ty).description(about);
        let field = arguments.into_iter().fold(field, Field::argument);
        match op.effect {
            Effect::Read | Effect::Process => query = query.field(field),
            Effect::State | Effect::Network => mutation = mutation.field(field),
        }
    }
    let long = Scalar::new("Long")
        .description("A whole number up to 2^53, beyond GraphQL's 32-bit `Int`.");
    let any =
        Scalar::new("JSON").description("Any JSON value, its keys as the contract writes them.");
    let roots = Schema::build("Query", Some("Mutation"), Some("Subscription"));
    let roots =
        roots.register(query).register(mutation).register(follow).register(long).register(any);
    let all = types.out.into_iter().fold(roots, |all, ty| all.register(ty));
    let all = all.extension(Placed);
    let schema = all.limit_depth(DEPTH).limit_complexity(COMPLEXITY).finish();
    schema.expect("every type the contract names is registered")
}

/// The fields of a type, down to the last scalar. No type of the contract holds itself.
fn selection(types: &BTreeMap<String, MetaType>, ty: &str) -> String {
    let fields = types.get(ty.trim_matches(['[', ']', '!'])).and_then(MetaType::fields);
    let fields = fields.into_iter().flatten();
    let all = fields.map(|(name, field)| format!("{name}{}", selection(types, &field.ty)));
    let all = all.collect::<Vec<_>>().join(" ");
    if all.is_empty() { all } else { format!(" {{ {all} }}") }
}

/// The query that calls an operation and asks for all it answers, its input as variables.
pub fn query(schema: &Schema, op: &Operation) -> Value {
    let types = &schema.registry().types;
    let called = op.graphql();
    let (root, name) = called.split_once(' ').expect("a root and a field");
    let field = types[&pascal(root)].field_by_name(name).expect("every operation is a field");
    let list = |shown: &dyn Fn(&str, &str) -> String| {
        let all = field.args.iter().map(|(name, arg)| shown(name, &arg.ty));
        let all = all.collect::<Vec<_>>().join(", ");
        if all.is_empty() { all } else { format!("({all})") }
    };
    let (given, passed) =
        (list(&|n, ty| format!("${n}: {ty}")), list(&|n, _| format!("{n}: ${n}")));
    let wanted = selection(types, &field.ty);
    json!({
        "query": format!("{root} {}{given} {{ {name}{passed}{wanted} }}", pascal(&op.id)),
        "wrapped": op.accepts.is_some(),
    })
}
