# Proofs

What the server's page promises about the tree of results, proved with Lean of a model of
`web/src/tree.js`. [docs/surfaces/page.md](../docs/surfaces/page.md) says what follows from it and what does not.

```sh
lake build                                      # checks every proof
lake exe vectors > ../tests/fixtures/tree.json    # the model's answers, which the page's code must give
```

The model holds open findings only. That a later answer replaces an earlier one, and that text a host sent changes
no count, is tested in `tests/web/tree.test.mjs` and not proved.

`Tree.lean` holds the model and its theorems, `Vectors.lean` the cases. No library is needed beside Lean;
`lean-toolchain` names its version.
