//! The graph a capture runs: only the stages its handlers need, checked by `proved::graph`.

use crate::proved;
use serde_json::{Value, json};

/// What flows along an edge. The numbers are those `proved::graph` compares.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord)]
pub enum Kind {
    Frame = 1,
    Packet = 2,
    Flow = 3,
    Stream = 4,
    Dns = 5,
    Http = 6,
    Observation = 7,
}

impl Kind {
    pub const fn name(self) -> &'static str {
        match self {
            Self::Frame => "frame",
            Self::Packet => "packet",
            Self::Flow => "flow",
            Self::Stream => "stream",
            Self::Dns => "dns",
            Self::Http => "http",
            Self::Observation => "observation",
        }
    }

    /// What a handler can take.
    pub fn input(name: &str) -> Option<Self> {
        [Self::Packet, Self::Flow, Self::Dns, Self::Http].into_iter().find(|k| k.name() == name)
    }
}

/// A stage of the runtime: its name, what it takes and what it gives.
const STAGES: [(&str, Option<Kind>, Option<Kind>); 6] = [
    ("source", None, Some(Kind::Frame)),
    ("decode", Some(Kind::Frame), Some(Kind::Packet)),
    ("flows", Some(Kind::Packet), Some(Kind::Flow)),
    ("dns", Some(Kind::Packet), Some(Kind::Dns)),
    ("streams", Some(Kind::Flow), Some(Kind::Stream)),
    ("http", Some(Kind::Stream), Some(Kind::Http)),
];

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Node {
    pub name: String,
    pub takes: Option<Kind>,
    pub gives: Option<Kind>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Plan {
    pub nodes: Vec<Node>,
    pub edges: Vec<(usize, usize)>,
}

impl Plan {
    /// The plan for handlers taking these inputs, each named.
    pub fn of(handlers: &[(String, Kind)]) -> Result<Self, String> {
        // Which stages are needed: each one a handler needs, and what those need, back to the source.
        let mut needed = [false; STAGES.len()];
        let mut want: Vec<Kind> = handlers.iter().map(|(_, k)| *k).collect();
        while let Some(kind) = want.pop() {
            let stage = STAGES.iter().position(|(_, _, gives)| *gives == Some(kind));
            if let Some(i) = stage.filter(|i| !needed[*i]) {
                needed[i] = true;
                want.extend(STAGES[i].1);
            }
        }
        let mut nodes = Vec::new();
        for (i, (name, takes, gives)) in STAGES.iter().enumerate() {
            if needed[i] {
                nodes.push(Node { name: (*name).into(), takes: *takes, gives: *gives });
            }
        }
        for (name, kind) in handlers {
            nodes.push(Node {
                name: name.clone(),
                takes: Some(*kind),
                gives: Some(Kind::Observation),
            });
        }
        if !handlers.is_empty() {
            nodes.push(Node {
                name: "journal".into(),
                takes: Some(Kind::Observation),
                gives: None,
            });
        }
        // Every node that takes something gets it from every earlier node that gives it.
        let mut edges = Vec::new();
        for (to, node) in nodes.iter().enumerate() {
            for (from, earlier) in nodes[..to].iter().enumerate() {
                if node.takes.is_some() && earlier.gives == node.takes {
                    edges.push((from, to));
                }
            }
        }
        let plan = Self { nodes, edges };
        plan.check()?;
        Ok(plan)
    }

    /// Asks the proved core whether this graph may run.
    pub fn check(&self) -> Result<(), String> {
        let kind = |k: Option<Kind>| k.map_or(0, |k| k as u64);
        let gives: Vec<u64> = self.nodes.iter().map(|n| kind(n.gives)).collect();
        let takes: Vec<u64> = self.nodes.iter().map(|n| kind(n.takes)).collect();
        let from: Vec<u64> = self.edges.iter().map(|e| e.0 as u64).collect();
        let to: Vec<u64> = self.edges.iter().map(|e| e.1 as u64).collect();
        if proved::graph(&gives, &takes, &from, &to).ok {
            return Ok(());
        }
        Err("the pipeline has a cycle, an input nothing brings, or an edge between different kinds"
            .into())
    }

    pub fn has(&self, stage: &str) -> bool {
        self.nodes.iter().any(|n| n.name == stage)
    }

    pub fn json(&self) -> Value {
        let name = |k: Option<Kind>| k.map(Kind::name);
        let nodes: Vec<Value> = self.nodes.iter().enumerate().map(|(id, n)| {
            json!({"id": id, "name": n.name, "takes": name(n.takes), "gives": name(n.gives)})
        }).collect();
        let edges: Vec<Value> = self.edges.iter().map(|(a, b)| json!([a, b])).collect();
        json!({"nodes": nodes, "edges": edges})
    }
}
