# Examples

From one synchronous request to a streamed, cancellable scan. Each runs as it is against
`masscan --api --mcp --webmcp` and scans offline unless `SCAN` says otherwise. They are explained in
[docs/surfaces/integrate.md](../../docs/surfaces/integrate.md) and run by
[`tests/surfaces/examples.test.mjs`](../../tests/surfaces/examples.test.mjs).

| File | Needs |
|---|---|
| [01-plan.sh](01-plan.sh) | curl |
| [02-command-line.sh](02-command-line.sh) | masscand on the `PATH`, no server |
| [03-job.py](03-job.py) | Python 3 |
| [04-events.mjs](04-events.mjs), [05-stream.mjs](05-stream.mjs) | Node 22 |
| [06-mcp.mjs](06-mcp.mjs) | `npm install @modelcontextprotocol/sdk` |
| [07-webmcp.mjs](07-webmcp.mjs) | `npm install playwright-core`, and Google Chrome |

[masscand.yaml](masscand.yaml) is a settings file for the service, explained in
[operate.md](../../docs/surfaces/operate.md#a-settings-file).

`MASSCAND_URL` and `MASSCAND_TOKEN` name the server; `SCAN` is a JSON object of scan options.
