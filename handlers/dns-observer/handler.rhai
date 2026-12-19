// One observation for each question and each answer; an answer that says the name does not exist is
// also a notice of its own.
fn handle(records) {
    let seen = [];
    for r in records {
        let m = r.data;
        let asked = if m.questions.is_empty() { #{ name: "", "type": "" } } else { m.questions[0] };
        if !m.answer {
            seen.push(#{ kind: "dns-query", record: r.index, fields: #{ name: asked.name, "type": asked["type"] } });
            continue;
        }
        seen.push(#{
            kind: "dns-answer",
            record: r.index,
            fields: #{ name: asked.name, code: m.code, answers: m.answers.len() }
        });
        if m.code == "NXDOMAIN" {
            seen.push(#{ kind: "nxdomain", severity: "notice", record: r.index, fields: #{ name: asked.name } });
        }
    }
    seen
}
