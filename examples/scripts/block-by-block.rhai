// Block by block
// Splits the targets into CIDR blocks and scans one after another. A refused block is noted and
// the others go on.
// params: {"range": ["10.0.0.0/29", "10.0.1.0/30"], "ports": "80", "offline": true}

let found = #{};
let refused = [];
for block in targets_cidr(#{ range: params.range, ports: params.ports }).ranges {
    try {
        let done = scan_run(#{ range: [block], ports: params.ports, offline: params.offline, wait: 0 });
        found[block] = done.records.len();
    } catch (error) {
        print(`${block}: ${error.message}`);
        refused.push(block);
    }
}
#{ found: found, refused: refused }
