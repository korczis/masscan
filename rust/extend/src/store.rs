//! Where installed packages are kept: a folder the server owns.
//!
//! ```text
//! content/<digest>   the package, as package::pack made it; its SHA-256 is its name
//! ids/<id>.json      {"sum": SHA-256 of "record" as written, "record": the id's revisions and activations}
//! ```
//!
//! Every file is written to a temporary name, synced and renamed, so a reader sees the old file or the
//! new one. A file that is cut short or was changed is refused when it is loaded, with the reason, and
//! the others are kept.

use crate::limits::{ACTIVATIONS, IDS, REVISIONS};
use crate::manifest::is_id;
use crate::package::{Package, pack, unpack};
use crate::{Error, sha256};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::BTreeMap;
use std::fs::{self, File};
use std::io::Write;
use std::path::{Path, PathBuf};

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Revision {
    pub number: u64,
    pub digest: String,
    pub version: String,
}

/// One id: its revisions, oldest first, and the revisions it was activated with, last is active.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Record {
    pub id: String,
    pub revisions: Vec<Revision>,
    pub activations: Vec<u64>,
}

#[derive(Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct Signed {
    sum: String,
    record: Value,
}

impl Record {
    pub fn revision(&self, number: u64) -> Option<&Revision> {
        self.revisions.iter().find(|r| r.number == number)
    }

    /// The active revision.
    pub fn active(&self) -> Option<&Revision> {
        self.activations.last().and_then(|n| self.revision(*n))
    }

    fn check(&self, id: &str, content: &Path) -> Result<(), String> {
        if self.id != id {
            return Err(format!("it is the record of {:?}", self.id));
        }
        if self.revisions.is_empty() || self.revisions.len() > REVISIONS {
            return Err(format!("it has 1 to {REVISIONS} revisions"));
        }
        if self.revisions.windows(2).any(|w| w[0].number >= w[1].number) {
            return Err("its revisions are not in order".into());
        }
        if self.activations.len() > ACTIVATIONS {
            return Err(format!("it remembers at most {ACTIVATIONS} activations"));
        }
        if let (Some(n), None) = (self.activations.last(), self.active()) {
            return Err(format!("its active revision {n} is not one of its revisions"));
        }
        for revision in &self.revisions {
            if !content.join(&revision.digest).is_file() {
                return Err(format!("the content of revision {} is missing", revision.number));
            }
        }
        Ok(())
    }
}

/// Writes a file so that it is there whole or not at all.
fn write(dir: &Path, name: &str, bytes: &[u8]) -> std::io::Result<()> {
    let temporary = dir.join(format!(".{name}.tmp"));
    let mut file = File::create(&temporary)?;
    file.write_all(bytes)?;
    file.sync_all()?;
    fs::rename(&temporary, dir.join(name))?;
    File::open(dir)?.sync_all()
}

pub struct Store {
    root: PathBuf,
    records: BTreeMap<String, Record>,
    refused: Vec<Error>,
}

impl Store {
    /// Opens a store, making its folders if needed, and loads every record it can.
    pub fn open(root: &Path) -> Result<Self, Error> {
        let at = root.display().to_string();
        let io = |e: std::io::Error| Error::new(&at, e.to_string());
        fs::create_dir_all(root.join("content")).map_err(io)?;
        fs::create_dir_all(root.join("ids")).map_err(io)?;
        let mut store = Self { root: root.into(), records: BTreeMap::new(), refused: Vec::new() };
        let ids = fs::read_dir(root.join("ids")).map_err(io)?;
        let mut names: Vec<_> = ids
            .map(|e| e.map(|e| e.file_name().to_string_lossy().into_owned()))
            .collect::<Result<_, _>>()
            .map_err(io)?;
        names.sort();
        for name in names {
            let file = format!("ids/{name}");
            if name.starts_with('.') {
                // A write that never got to its rename; the file it would have replaced is intact.
                fs::remove_file(root.join(&file)).map_err(io)?;
                continue;
            }
            match store.read(&name) {
                Ok(record) if store.records.len() < IDS => {
                    store.records.insert(record.id.clone(), record);
                }
                Ok(_) => store.refused.push(Error::new(&file, format!("more than {IDS} ids"))),
                Err(message) => store.refused.push(Error::new(&file, message)),
            }
        }
        Ok(store)
    }

    fn read(&self, name: &str) -> Result<Record, String> {
        let id = name.strip_suffix(".json").filter(|id| is_id(id)).ok_or("not <id>.json")?;
        let bytes = fs::read(self.root.join("ids").join(name)).map_err(|e| e.to_string())?;
        let signed: Signed =
            serde_json::from_slice(&bytes).map_err(|e| format!("unreadable: {e}"))?;
        if sha256(signed.record.to_string().as_bytes()) != signed.sum {
            return Err("its sum does not match: it was changed or cut".into());
        }
        let record: Record = serde_json::from_value(signed.record).map_err(|e| e.to_string())?;
        record.check(id, &self.root.join("content"))?;
        Ok(record)
    }

    fn save(&self, record: &Record) -> Result<(), Error> {
        let file = format!("{}.json", record.id);
        let value = serde_json::to_value(record).unwrap();
        let signed = Signed { sum: sha256(value.to_string().as_bytes()), record: value };
        let text = serde_json::to_vec(&signed).unwrap();
        write(&self.root.join("ids"), &file, &text).map_err(|e| Error::new(&file, e.to_string()))
    }

    /// Files that were refused when the store was opened, each with its reason.
    pub fn refused(&self) -> &[Error] {
        &self.refused
    }

    pub fn ids(&self) -> impl Iterator<Item = &str> {
        self.records.keys().map(String::as_str)
    }

    pub fn record(&self, id: &str) -> Option<&Record> {
        self.records.get(id)
    }

    /// Keeps a package as the next revision of its id and answers its number; a package kept before
    /// answers its old number. When the id has all its revisions, the oldest one that is neither active
    /// nor `in_use` goes.
    pub fn add(&mut self, package: &Package, in_use: &dyn Fn(u64) -> bool) -> Result<u64, Error> {
        let manifest = package.manifest();
        let id = manifest.id.clone();
        let file = format!("{id}.json");
        let mut record = match self.records.get(&id) {
            Some(record) => record.clone(),
            None if self.records.len() >= IDS => {
                return Err(Error::new(&file, format!("the store keeps at most {IDS} ids")));
            }
            None => Record { id: id.clone(), revisions: Vec::new(), activations: Vec::new() },
        };
        if let Some(kept) = record.revisions.iter().find(|r| r.digest == package.digest()) {
            return Ok(kept.number);
        }
        let mut gone = Vec::new();
        if record.revisions.len() >= REVISIONS {
            let active = record.active().map(|r| r.number);
            let free =
                record.revisions.iter().position(|r| Some(r.number) != active && !in_use(r.number));
            let free = free.ok_or_else(|| {
                Error::new(&file, format!("all {REVISIONS} revisions are active or in use"))
            })?;
            gone.push(record.revisions.remove(free));
        }
        let content = self.root.join("content");
        let digest = package.digest().to_string();
        write(&content, &digest, &pack(package.files()))
            .map_err(|e| Error::new(&digest, e.to_string()))?;
        let number = record.revisions.last().map_or(1, |r| r.number + 1);
        record.revisions.push(Revision { number, digest, version: manifest.version.clone() });
        self.save(&record)?;
        self.records.insert(id, record);
        for revision in gone {
            self.forget(&revision.digest);
        }
        Ok(number)
    }

    /// Removes content that no revision of any id names any more.
    fn forget(&self, digest: &str) {
        let named = self.records.values().flat_map(|r| &r.revisions).any(|r| r.digest == digest);
        if !named {
            // Content nobody names is only space; failing to remove it changes nothing else.
            let _ = fs::remove_file(self.root.join("content").join(digest));
        }
    }

    /// Makes a revision the active one of its id. The previous ones stay, for a rollback.
    pub fn activate(&mut self, id: &str, number: u64) -> Result<(), Error> {
        let file = format!("{id}.json");
        let mut record =
            self.records.get(id).cloned().ok_or_else(|| Error::new(&file, "no such id"))?;
        record
            .revision(number)
            .ok_or_else(|| Error::new(&file, format!("no revision {number}")))?;
        // Activating what is active already changes nothing: a request asked twice, by a client
        // that retried or by two surfaces, leaves one activation, not a history of the same one.
        if record.active().map(|r| r.number) == Some(number) {
            return Ok(());
        }
        record.activations.push(number);
        let over = record.activations.len().saturating_sub(ACTIVATIONS);
        record.activations.drain(..over);
        self.save(&record)?;
        self.records.insert(id.into(), record);
        Ok(())
    }

    /// Reads a revision back, checking that its content is still what was kept.
    pub fn load(&self, id: &str, number: u64) -> Result<Package, Error> {
        let file = format!("{id}.json");
        let record = self.records.get(id).ok_or_else(|| Error::new(&file, "no such id"))?;
        let revision = record
            .revision(number)
            .ok_or_else(|| Error::new(&file, format!("no revision {number}")))?;
        let at = format!("content/{}", revision.digest);
        let bytes = fs::read(self.root.join(&at)).map_err(|e| Error::new(&at, e.to_string()))?;
        if sha256(&bytes) != revision.digest {
            return Err(Error::new(&at, "its SHA-256 is not its name: it was changed or cut"));
        }
        let files = unpack(&bytes).map_err(|e| Error::new(&at, e))?;
        Package::from_files(files)
    }
}
