//! systemd: the unit that keeps the service running, and the word to systemd that it is ready.
//! Rendering only reads settings and returns text. Installing is `scripts/service.sh`.

use std::ffi::OsStr;
use std::os::unix::net::UnixDatagram;
use std::path::{Component, Path};

/// Seconds systemd waits beyond the service's own deadline before it ends what is left.
const MARGIN: u64 = 10;
/// The account of the system service; it owns the state and nothing else.
pub const ACCOUNT: &str = "masscand";
pub const STATE: &str = "/var/lib/";

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Manager {
    User,
    System,
}

/// What a unit is made of. The arguments are as a program gets them; `unit` writes them down.
pub struct Unit {
    pub manager: Manager,
    /// Empty when the settings file says what is served, because that may change with a restart.
    pub surfaces: String,
    pub executable: String,
    pub args: Vec<String>,
    pub state: String,
    /// The file with the bearer token. Only its path is ever written down.
    pub token: Option<String>,
    /// Reached from other machines, so it waits for the network.
    pub public: bool,
    /// Something it needs is in a home directory.
    pub home: bool,
    /// Something it needs is in a directory for temporary files.
    pub tmp: bool,
    /// It listens below port 1024, which only a right of its own allows.
    pub low_port: bool,
    /// The service's own deadline for its scans, in seconds.
    pub stop: u64,
}

/// One argument as systemd reads it, which is not how a shell does: `%` begins a specifier, and a
/// quoted word takes C's escapes. `$` stays as it is, because the command begins with `:`.
pub fn word(text: &str) -> String {
    let bare = |b: u8| b.is_ascii_alphanumeric() || b"/-_=.,:+@%[]".contains(&b);
    let mut out = String::new();
    for c in text.chars() {
        match c {
            '%' => out.push_str("%%"),
            '"' | '\\' => out.extend(['\\', c]),
            '\n' => out.push_str("\\n"),
            c if c.is_ascii_control() => out.push_str(&format!("\\x{:02x}", u32::from(c))),
            c => out.push(c),
        }
    }
    if !text.is_empty() && text.bytes().all(bare) { out } else { format!("\"{out}\"") }
}

impl Unit {
    pub fn render(&self) -> String {
        let system = self.manager == Manager::System;
        let mut args: Vec<String> = self.args.iter().map(|a| word(a)).collect();
        args.push(word(&format!("--state-dir={}", self.state)));
        if let Some(token) = &self.token {
            // %d is the directory where systemd puts a credential for this service alone.
            let own = || word(&format!("--token-file={token}"));
            args.push(if system { "--token-file=%d/token".to_owned() } else { own() });
        }
        let mut out = format!(
            "# Printed by masscand --systemd-unit; change the settings and print it again.\n\
             [Unit]\nDescription=masscan as a service{}{}\n\
             Documentation=https://korczis.github.io/masscan/docs/service/\n",
            if self.surfaces.is_empty() { "" } else { ": " },
            self.surfaces
        );
        if system {
            let network = if self.public { "network-online.target" } else { "network.target" };
            if self.public {
                out.push_str("Wants=network-online.target\n");
            }
            out.push_str(&format!("After={network}\n"));
        }
        out.push_str(&format!(
            "# An address or another program may come a little later than this: try for 100 seconds.\n\
             StartLimitIntervalSec=180\nStartLimitBurst=20\n\n\
             [Service]\n\
             # Ready means that it answers on its address, not only that the program began.\n\
             Type=notify\nNotifyAccess=main\n\
             ExecStart=:{} {}\n\
             Restart=on-failure\nRestartSec=5\n\
             # 2 and 3 are refused settings. They stay refused, so it is not tried again.\n\
             RestartPreventExitStatus=2 3\n\
             # masscand stops its scans itself and lets each write down where it was. Whatever is\n\
             # left after that is ended by systemd, so no scan outlives the service.\n\
             KillMode=mixed\nTimeoutStartSec=90\nTimeoutStopSec={}\n\
             StandardOutput=journal\nStandardError=journal\nSyslogIdentifier=masscand\nUMask=0077\n",
            word(&self.executable),
            args.join(" "),
            self.stop + MARGIN,
        ));
        if system {
            out.push_str(&self.account());
        }
        let target = if system { "multi-user.target" } else { "default.target" };
        out.push_str(&format!("\n[Install]\nWantedBy={target}\n"));
        out
    }

    /// What only the system's own manager can give: an account, a state directory, a credential,
    /// and walls that still let masscan take its one right from its file.
    fn account(&self) -> String {
        let mut out = format!("\nUser={ACCOUNT}\nGroup={ACCOUNT}\n");
        match self.state.strip_prefix(STATE) {
            Some(name) if is_state_name(name) => {
                out.push_str(&format!("StateDirectory={name}\nStateDirectoryMode=0700\n"));
            }
            _ => out.push_str(&format!("ReadWritePaths={}\n", word(&self.state))),
        }
        if let Some(token) = &self.token {
            out.push_str(&format!("LoadCredential=token:{}\n", token.replace('%', "%%")));
        }
        if self.low_port {
            out.push_str("AmbientCapabilities=CAP_NET_BIND_SERVICE\n");
        }
        out.push_str(&format!(
            "# The server holds no capability{}. masscan, which it starts, takes the right to send\n\
             # raw packets from its own file, and that is why new privileges stay possible. Settings\n\
             # that would forbid them without saying so (a system call filter, PrivateDevices,\n\
             # DynamicUser) are left out on purpose: with them every scan that transmits would fail.\n\
             NoNewPrivileges=no\nCapabilityBoundingSet=CAP_NET_RAW CAP_NET_ADMIN{}\n\
             ProtectSystem=strict\nProtectHome={}\nPrivateTmp={}\nProtectControlGroups=yes\n",
            if self.low_port { " but the one to use a port below 1024" } else { "" },
            if self.low_port { " CAP_NET_BIND_SERVICE" } else { "" },
            if self.home { "read-only" } else { "yes" },
            if self.tmp { "no" } else { "yes" }
        ));
        out
    }
}

/// Whether systemd takes this below /var/lib as the name of a state directory. There a colon would
/// name a link, and a step up is refused.
fn is_state_name(name: &str) -> bool {
    let mut steps = Path::new(name).components();
    let plain = !name.is_empty() && steps.all(|step| matches!(step, Component::Normal(_)));
    plain && !name.contains(':') && word(name) == name
}

/// Tells the service manager, if one asked to be told. Anywhere else it does nothing.
pub fn notify(socket: Option<&OsStr>, state: &str) -> std::io::Result<()> {
    let Some(name) = socket else { return Ok(()) };
    let sender = UnixDatagram::unbound()?;
    #[cfg(target_os = "linux")]
    if let Some(name) = name.as_encoded_bytes().strip_prefix(b"@") {
        use std::os::linux::net::SocketAddrExt;
        let address = std::os::unix::net::SocketAddr::from_abstract_name(name)?;
        return sender.send_to_addr(state.as_bytes(), &address).map(drop);
    }
    sender.send_to(state.as_bytes(), name).map(drop)
}
