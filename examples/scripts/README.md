# Scripts

Rhai scripts that come with the server. Each runs offline with the parameters in its head, and a test
runs it as it stands. [docs/surfaces/scripting.md](../../docs/surfaces/scripting.md) explains the language
and what a script may do.

<!-- begin scripts -->
| Script | What it does |
|---|---|
| [Block by block](block-by-block.rhai) | Splits the targets into CIDR blocks and scans one after another. A refused block is noted and the others go on. |
| [Compare rates](compare-rates.rhai) | Plans the same scan at several rates and says how long each would take. Nothing is sent. |
| [The filter for a scan](filter-for-a-scan.rhai) | Derives the filter that lets only a scan's answers through, and scans with it. |
| [Follow a job](follow-a-job.rhai) | Starts a scan that goes on by itself, reads its events until it ends, then its records. |
| [Scan in two steps](two-steps.rhai) | Looks for open ports first, then asks only the hosts that answered for their banners. |
| [What changed](what-changed.rhai) | Scans a network and compares it with the last complete scan of it that the server kept: which open ports are new, and which are gone. |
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
