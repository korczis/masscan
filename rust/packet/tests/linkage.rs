//! The proofs are about the code that runs: every claim the audit checks is listed in
//! `proofs/linkage.json` with the theorems that meet it, and every core named there is called by
//! the production files named, or is listed as unlinked with its reason.

use serde_json::Value;
use std::path::Path;

fn root() -> &'static Path {
    Path::new(env!("CARGO_MANIFEST_DIR")).ancestors().nth(2).unwrap()
}

fn read(path: &str) -> String {
    std::fs::read_to_string(root().join(path)).unwrap_or_else(|e| panic!("{path}: {e}"))
}

/// The source of a file without its comments, so a mention in prose is no call.
fn code(path: &str) -> String {
    read(path).lines().filter(|l| !l.trim_start().starts_with("//")).collect::<Vec<_>>().join("\n")
}

#[test]
fn every_claim_is_linked_to_the_code_that_runs_or_says_why_not() {
    let linkage: Value = serde_json::from_str(&read("proofs/linkage.json")).unwrap();
    let audit = read("proofs/Packet/Audit.lean");
    let proofs = read("proofs/Packet/Proofs.lean");
    let cores = read("rust/packet/src/proved.rs");
    let claims = linkage["claims"].as_array().unwrap();
    let ids: Vec<&str> = claims.iter().map(|c| c["id"].as_str().unwrap()).collect();
    let table = audit.split("def claims").nth(1).unwrap().split("def audit").next().unwrap();
    let audited: Vec<&str> =
        table.split("(\"").skip(1).map(|s| s.split('"').next().unwrap()).collect();
    assert_eq!(ids, audited, "the linkage lists the audit's claims, in its order");
    let mut unlinked = Vec::new();
    for claim in claims {
        let id = claim["id"].as_str().unwrap();
        for theorem in claim["theorems"].as_array().unwrap() {
            let theorem = theorem.as_str().unwrap();
            assert!(
                audit.contains(&format!("``{theorem}")),
                "{id}: the audit does not check {theorem}"
            );
            assert!(proofs.contains(&format!("theorem {theorem} ")), "{id}: no theorem {theorem}");
        }
        for (core, files) in claim["cores"].as_object().unwrap() {
            assert!(
                cores.contains(&format!("pub fn {core}(")),
                "{id}: proved.rs has no core {core}"
            );
            let files = files.as_array().unwrap();
            let why = claim["unlinked"][core].as_str();
            assert_eq!(
                files.is_empty(),
                why.is_some(),
                "{id}: {core} has callers or a reason, not both"
            );
            for file in files {
                let file = file.as_str().unwrap();
                let text = code(file);
                let called = text.contains(&format!("proved::{core}("))
                    || (text.contains(&format!("proved::{core};"))
                        && text.contains(&format!(" {core}(")));
                assert!(called, "{id}: {file} does not call proved::{core}");
            }
            if let Some(why) = why {
                assert!(why.len() > 40, "{id}: {core} is unlinked for a reason, said in full");
                unlinked.push(core.clone());
            }
        }
    }
    // Shrinks only: a core that gains a caller leaves this list in the same change.
    assert_eq!(unlinked, ["scope"]);
}
