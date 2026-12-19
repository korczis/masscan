//! A package: a manifest, its code and its fixtures, as flat named files. Its digest covers every name
//! and every byte, so two packages with one digest are the same package.

use crate::limits::{FILE_BYTES, FILES, PACKAGE_BYTES};
use crate::manifest::{self, Manifest, is_name};
use crate::{Error, sha256};
use serde_json::Value;
use std::collections::BTreeMap;
use std::fs;
use std::io::Read;
use std::path::Path;

#[derive(Debug, Clone)]
pub struct Package {
    manifest: Manifest,
    files: BTreeMap<String, Vec<u8>>,
    digest: String,
}

/// The files in one byte string: for each, sorted by name, the name's length (u32), the name, the
/// content's length (u64), the content. The digest of a package is the SHA-256 of this.
pub fn pack(files: &BTreeMap<String, Vec<u8>>) -> Vec<u8> {
    let mut out = Vec::new();
    for (name, content) in files {
        out.extend_from_slice(&(name.len() as u32).to_le_bytes());
        out.extend_from_slice(name.as_bytes());
        out.extend_from_slice(&(content.len() as u64).to_le_bytes());
        out.extend_from_slice(content);
    }
    out
}

fn take(bytes: &mut &[u8], count: u64) -> Result<Vec<u8>, String> {
    let count = usize::try_from(count).ok().filter(|c| *c <= bytes.len());
    let count = count.ok_or("the archive ends inside a file")?;
    let (head, rest) = bytes.split_at(count);
    *bytes = rest;
    Ok(head.to_vec())
}

/// What [`pack`] made, read back with every length checked.
pub fn unpack(mut bytes: &[u8]) -> Result<BTreeMap<String, Vec<u8>>, String> {
    let mut files = BTreeMap::new();
    while !bytes.is_empty() {
        let size = take(&mut bytes, 4)?;
        let name = take(&mut bytes, u64::from(u32::from_le_bytes(size.try_into().unwrap())))?;
        let name = String::from_utf8(name).map_err(|_| "a name is not UTF-8")?;
        let size = take(&mut bytes, 8)?;
        let content = take(&mut bytes, u64::from_le_bytes(size.try_into().unwrap()))?;
        if files.insert(name, content).is_some() {
            return Err("a name comes twice".into());
        }
    }
    Ok(files)
}

impl Package {
    /// Reads a folder of plain files. A file over the limit is refused before it is read.
    pub fn from_dir(dir: &Path) -> Result<Self, Error> {
        let at = dir.display().to_string();
        let io = |e: std::io::Error| Error::new(&at, e.to_string());
        let mut files = BTreeMap::new();
        for entry in fs::read_dir(dir).map_err(io)? {
            let entry = entry.map_err(io)?;
            let name = entry.file_name().to_string_lossy().into_owned();
            let meta = entry.metadata().map_err(io)?;
            if !meta.is_file() {
                return Err(Error::new(&name, "a package holds plain files and no folder or link"));
            }
            if files.len() == FILES {
                return Err(Error::new(&at, format!("a package has at most {FILES} files")));
            }
            let mut content = Vec::new();
            let file = fs::File::open(entry.path()).map_err(io)?;
            file.take(FILE_BYTES + 1).read_to_end(&mut content).map_err(io)?;
            files.insert(name, content);
        }
        Self::from_files(files)
    }

    /// Checks files given by name: their names and sizes, the manifest, that the code is the one it
    /// names, and that every fixture is there.
    pub fn from_files(files: BTreeMap<String, Vec<u8>>) -> Result<Self, Error> {
        if files.len() > FILES {
            return Err(Error::new("package", format!("a package has at most {FILES} files")));
        }
        let mut total = 0;
        for (name, content) in &files {
            if !is_name(name) {
                return Err(Error::new(
                    name,
                    "a name is 1 to 128 of A-Z, a-z, 0-9, . _ - and no path",
                ));
            }
            if content.len() as u64 > FILE_BYTES {
                return Err(Error::new(name, format!("a file has at most {FILE_BYTES} bytes")));
            }
            total += content.len() as u64;
        }
        if total > PACKAGE_BYTES {
            return Err(Error::new(
                "package",
                format!("a package has at most {PACKAGE_BYTES} bytes"),
            ));
        }
        let text =
            files.get(manifest::FILE).ok_or_else(|| Error::new(manifest::FILE, "missing"))?;
        let text =
            std::str::from_utf8(text).map_err(|_| Error::new(manifest::FILE, "not UTF-8"))?;
        let manifest = Manifest::parse(text)?;
        let code =
            files.get(&manifest.entry).ok_or_else(|| Error::new(&manifest.entry, "missing"))?;
        if sha256(code) != manifest.sha256 {
            let message =
                format!("its SHA-256 is {}, the manifest says {}", sha256(code), manifest.sha256);
            return Err(Error::new(&manifest.entry, message));
        }
        for fixture in &manifest.fixtures {
            files.get(&fixture.pcap).ok_or_else(|| Error::new(&fixture.pcap, "missing"))?;
            let expect =
                files.get(&fixture.expect).ok_or_else(|| Error::new(&fixture.expect, "missing"))?;
            let expect: Value = serde_json::from_slice(expect).map_err(|e| Error {
                file: fixture.expect.clone(),
                line: Some(e.line()),
                message: e.to_string(),
            })?;
            if !expect.is_array() && !expects_fault(&expect) {
                return Err(Error::new(
                    &fixture.expect,
                    "the expected observations are an array, or {\"fault\": <kind>}",
                ));
            }
        }
        let digest = sha256(&pack(&files));
        Ok(Self { manifest, files, digest })
    }

    pub fn manifest(&self) -> &Manifest {
        &self.manifest
    }

    pub fn files(&self) -> &BTreeMap<String, Vec<u8>> {
        &self.files
    }

    pub fn file(&self, name: &str) -> Option<&[u8]> {
        self.files.get(name).map(Vec::as_slice)
    }

    /// The bytes of `entry`.
    pub fn code(&self) -> &[u8] {
        &self.files[&self.manifest.entry]
    }

    /// SHA-256 of [`pack`] of the files, as hex.
    pub fn digest(&self) -> &str {
        &self.digest
    }
}

/// Whether a fixture expects a fault of a kind the sandbox names, and nothing else.
fn expects_fault(expect: &Value) -> bool {
    let fault = expect.as_object().filter(|o| o.len() == 1).and_then(|o| o.get("fault"));
    fault.is_some_and(|kind| serde_json::from_value::<crate::FaultKind>(kind.clone()).is_ok())
}
