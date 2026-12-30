// The filter for a scan
// Derives the filter that lets only a scan's answers through, and scans with it.
// params: {"range": ["10.0.0.0/30"], "ports": "80,443", "port": "61000", "offline": true}

let scan = #{ range: params.range, ports: params.ports, adapter_port: [params.port] };
let filter = bpf_derive(scan);
print(filter.expression);
for note in filter.notes { print(note); }

scan.bpf = filter.expression;
scan.offline = params.offline;
scan.wait = 0;
let done = scan_run(scan);
#{ instructions: filter.program.instructions.len(), state: done.job.state, records: done.records.len() }
