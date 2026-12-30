// What changed
// Scans a network and compares it with the last complete scan of it that the server kept: which open ports are new, and which are gone.
// params: {"range": ["10.0.0.0/30"], "ports": "80,443", "offline": true}

// The open ports of a job, each once, from all of its records.
fn found(job) {
    let open = #{};
    let offset = 0;
    while offset != () {
        let page = jobs_results(#{ job: job, offset: offset, limit: 10000 });
        for r in page.records {
            if r.kind == "status" && r.status == "open" { open[`${r.ip} ${r.proto}/${r.port}`] = true; }
        }
        offset = page.next;
    }
    open
}

let before = jobs_list(#{ limit: 500 }).jobs.filter(|j| j.state == "succeeded" && !j.partial && j.plan.whole == true && j.plan.transmits != params.offline);
let done = scan_run(#{ range: params.range, ports: params.ports, offline: params.offline, wait: 0, label: "what changed" });
// Only the same question can have another answer: a port one scan never asked has not closed.
let same = before.filter(|j| !done.job.partial && j.plan.ranges == done.job.plan.ranges && j.plan.ports == done.job.plan.ports);
if same.is_empty() {
    print("no scan of this network and these ports to compare with");
    return #{ opened: [], gone: [], compared: () };
}

let was = found(same[0].id);
let now = found(done.job.id);
#{ opened: now.keys().filter(|x| !(x in was)), gone: was.keys().filter(|x| !(x in now)), compared: same[0].id }
