# always-fails

Exists to show what a failing handler looks like. It throws on every batch, so the batch gives
nothing, the fault (`trap`, with the script's message) is counted and shown, and the instance is
replaced. Its fixture expects that trap (`two.json` is `{"fault": "trap"}`), so it passes its trial
and can be installed and bound to a rule, to watch faults counted while the capture goes on
(`rust/extend/tests/trial.rs` checks both). It says nothing, so never bind it for real work.
