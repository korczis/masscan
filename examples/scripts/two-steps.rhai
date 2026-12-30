// Scan in two steps
// Looks for open ports first, then asks only the hosts that answered for their banners.
// params: {"range": ["10.0.0.0/30"], "ports": "80,443", "offline": true}

let first = scan_run(#{
    range: params.range, ports: params.ports, offline: params.offline, wait: 0, label: "ports",
});
let open = first.records.filter(|r| r.status == "open");
print(`${open.len()} open ports`);

if open.is_empty() {
    return #{ hosts: [], banners: [] };
}

let hosts = [];
for record in open {
    if !(record.ip in hosts) { hosts.push(record.ip); }
}
let second = scan_run(#{
    range: hosts, ports: params.ports, offline: params.offline, banners: true, label: "banners",
});
let banners = second.records.filter(|r| r.kind == "banner");
#{ hosts: hosts, banners: banners.map(|r| #{ ip: r.ip, port: r.port, banner: r.banner }) }
