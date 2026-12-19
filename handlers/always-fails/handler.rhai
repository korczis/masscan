// This handler exists to show what a failing handler looks like. It throws on every batch, so the
// batch gives nothing, the fault is counted and the instance is replaced.
fn handle(records) {
    throw `always-fails fails on purpose, on a batch of ${records.len()} records`;
}
