// 5. Streaming: one request, server-sent events as they happen, then the result. Leaving the loop
// or aborting closes the request, and that cancels the scan.
const url = process.env.MASSCAND_URL ?? 'http://127.0.0.1:8642';
const scan = { range: ['10.0.0.0/30'], ports: '80,443', offline: true, wait: 1, ...JSON.parse(process.env.SCAN ?? '{}') };

async function* events(signal) {
  const response = await fetch(`${url}/api/v1/scans/stream`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${process.env.MASSCAND_TOKEN ?? ''}` },
    body: JSON.stringify(scan),
    signal,
  });
  if (!response.ok) throw new Error(await response.text());
  let held = '';
  for await (const chunk of response.body.pipeThrough(new TextDecoderStream())) {
    const frames = (held + chunk).split('\n\n');
    held = frames.pop();
    for (const frame of frames) {
      const [, event, data] = frame.match(/^event: (.*)\ndata: (.*)$/m) ?? [];
      if (event) yield { event, data: JSON.parse(data) };
    }
  }
}

for await (const { event, data } of events(AbortSignal.timeout(60_000))) {
  if (event === 'progress') console.log(`${data.data.percent} %`);
  if (event === 'record') console.log(data.data.ip, data.data.port, data.data.kind);
  if (event === 'error') throw new Error(data.error.message);
  if (event === 'done') console.log(data.job.state, data.records.length, 'records');
}
