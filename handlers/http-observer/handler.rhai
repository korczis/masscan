// One observation for each HTTP/1.x message the shared reassembly handed on: a request says its
// method, target and host; an answer its status and how many body bytes were seen. A message the
// reassembly could not see whole is also a notice, with how many bytes it lacked.
fn handle(records) {
    let seen = [];
    for r in records {
        let m = r.data;
        if m.request {
            let host = if m.host == () { "" } else { m.host };
            seen.push(#{ kind: "http-request", record: r.index, fields: #{ method: m.method, target: m.target, host: host } });
        } else {
            seen.push(#{ kind: "http-response", record: r.index, fields: #{ status: m.status, length: m["body-length"] } });
        }
        if r.incomplete {
            let missing = if m.missing == () { 0 } else { m.missing };
            seen.push(#{ kind: "http-incomplete", severity: "notice", record: r.index, fields: #{ missing: missing } });
        }
    }
    seen
}
