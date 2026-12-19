// Notices a source that sends SYN to more than `config.ports` distinct ports. `state` maps a source to
// the ports it tried. A source is told once: after that its ports are no longer added, so what is kept
// stays bounded by `config.sources` sources of `config.ports + 1` ports each.
fn handle(records) {
    let seen = [];
    for r in records {
        if r.proto != 6 || r.flags != "S" { continue; }
        if !(r.src in state) && state.len() >= config.sources { continue; }
        let ports = state[r.src] ?? #{};
        if ports.len() > config.ports { continue; }
        ports[`${r.dport}`] = true;
        state[r.src] = ports;
        if ports.len() > config.ports {
            seen.push(#{
                kind: "syn-scan",
                severity: "notice",
                record: r.index,
                fields: #{ source: r.src, ports: ports.len() }
            });
        }
    }
    seen
}
