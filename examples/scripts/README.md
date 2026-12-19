# Scripts

Rhai scripts that come with the server. Each runs offline with the parameters in its head, and a test
runs it as it stands. [docs/surfaces/scripting.md](../../docs/surfaces/scripting.md) explains the language
and what a script may do.

<!-- begin scripts -->
<!-- end scripts -->

Start a server, and run one through it:

```sh
masscand --api --mcp --webmcp
```

```sh
jq -n --rawfile source examples/scripts/two-steps.rhai \
  '{source: $source, params: {range: ["10.0.0.0/30"], ports: "80,443", offline: true}}' \
  | curl -sS http://127.0.0.1:8642/api/v1/scripts/run -H 'content-type: application/json' -d @-
```

Or open the page of the server, choose *Editor*, and pick it from the list.

A new script needs a line in `LIBRARY` in `rust/masscand/src/script.rs`, a title, a summary and its
`params` in the first comment lines. A test refuses a file that is missing there.
