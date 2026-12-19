//! Rights a handler may ask for, as bits with names. Whether one is in force is decided by
//! `packet::proved::effect`, and nowhere else.

/// The first bytes of a packet's payload.
pub const PAYLOAD: u64 = 1;

/// Every right, by name.
pub const RIGHTS: &[(&str, u64)] = &[("payload", PAYLOAD)];

/// The bits of these names, or the first name that is no right.
pub fn bits<S: AsRef<str>>(names: &[S]) -> Result<u64, String> {
    names.iter().try_fold(0, |bits, name| {
        let name = name.as_ref();
        let found = RIGHTS.iter().find(|(known, _)| *known == name);
        found.map(|(_, bit)| bits | bit).ok_or_else(|| format!("no right is called {name:?}"))
    })
}

/// The names of these bits; bits without a name are left out.
pub fn names(bits: u64) -> Vec<&'static str> {
    RIGHTS.iter().filter(|(_, bit)| bits & bit == *bit).map(|(name, _)| *name).collect()
}

/// Whether a handler that asked for `requested` and was granted `granted` may use `right`.
pub fn may(right: u64, requested: u64, granted: u64) -> bool {
    packet::proved::effect(right, requested, granted).ok
}
