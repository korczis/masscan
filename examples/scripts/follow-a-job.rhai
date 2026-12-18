// Follow a job
// Starts a scan that goes on by itself, reads its events until it ends, then its records.
// params: {"range": ["10.0.0.0/30"], "ports": "80", "offline": true}

let job = scan_start(#{ range: params.range, ports: params.ports, offline: params.offline, wait: 0 });
let after = 0;
loop {
    let page = jobs_events(#{ job: job.id, after: after, wait_ms: 1000 });
    for event in page.events {
        print(`${event.seq} ${event.type}`);
    }
    after = page.cursor;
    if page.finished { break; }
}
let records = jobs_results(#{ job: job.id });
#{ state: jobs_get(#{ job: job.id }).state, records: records.total }
