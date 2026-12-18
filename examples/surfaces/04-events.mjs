// 4. Long polling with a cursor: no busy waiting, and a client that reconnects loses nothing.
const url = process.env.MASSCAND_URL ?? 'http://127.0.0.1:8765';
const scan = { range: ['10.0.0.0/30'], ports: '80,443', offline: true, wait: 1, ...JSON.parse(process.env.SCAN ?? '{}') };
const headers = { 'content-type': 'application/json', authorization: `Bearer ${process.env.MASSCAND_TOKEN ?? ''}` };

const started = await fetch(`${url}/api/v1/scans`, { method: 'POST', headers, body: JSON.stringify(scan) });
if (!started.ok) throw new Error(await started.text());
const { id } = await started.json();

let cursor = 0;
let finished = false;
while (!finished) {
  // Answers as soon as there is news, or after ten seconds with an empty page.
  const response = await fetch(`${url}/api/v1/jobs/${id}/events?after=${cursor}&wait-ms=10000`, { headers });
  const page = await response.json();
  for (const { seq, type, data } of page.events) console.log(seq, type, JSON.stringify(data));
  ({ cursor, finished } = page);
}
