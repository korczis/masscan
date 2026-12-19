// The browser's half of the derived surfaces. /webmcp.json carries every operation with its
// schemas and its route; `call` asks the server over that route, and `register` offers each one
// to the browser's agent. The server validates and admits every call, so a tool can do nothing
// the HTTP API would refuse, and nothing here names an operation.

/** The bearer token, for this tab only. */
export const token = {
  get: () => sessionStorage.getItem('masscand-token') ?? '',
  set: (value) => sessionStorage.setItem('masscand-token', value),
};

export class Refused extends Error {
  constructor(fault) {
    super(fault.message);
    Object.assign(this, fault);
  }
}

/**
 * The request of one operation: path, query and body, as the contract's route says. `at` is the
 * route to take: `path` is the HTTP API's, `page` this page's own, there also without the API.
 */
export function request({ route }, input = {}, at = 'path') {
  const rest = { ...input };
  const path = (route[at] ?? route.path).replace(/\{([^}]+)\}/g, (_, name) => {
    const value = encodeURIComponent(rest[name] ?? '');
    delete rest[name];
    return value;
  });
  if (route.method === 'POST') return { method: 'POST', url: path, body: JSON.stringify(rest) };
  const query = new URLSearchParams(Object.entries(rest));
  return { method: route.method, url: query.size ? `${path}?${query}` : path };
}

/** Server-sent events of a response, one parsed message at a time. */
export async function* messages(body) {
  const reader = body.pipeThrough(new TextDecoderStream()).getReader();
  let held = '';
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return;
    const parts = (held + value).split('\n\n');
    held = parts.pop();
    for (const part of parts.filter((p) => !p.startsWith(':'))) {
      const field = (name) => part.split('\n').find((l) => l.startsWith(`${name}: `))?.slice(name.length + 2);
      yield { id: field('id'), event: field('event'), data: JSON.parse(field('data') || 'null') };
    }
  }
}

/** How often a stream that can be resumed is opened again after it broke, each time after twice the pause. */
export const RESUMES = 3;
export const PAUSE_MS = 500;

/**
 * Carries out one operation. Aborting `signal` closes the request, which cancels its own scan.
 *
 * A stream that reads from a cursor (a job's `after`, a session's `cursor`) and breaks before its
 * end, because a proxy closed it or the connection went, is opened again with the last id it
 * carried as `Last-Event-ID`, so it goes on where it broke, nothing twice and nothing lost. A
 * stream that starts something new is never opened twice: that would start it again.
 */
export async function call(tool, input, { signal, onEvent = () => {}, surface = 'web' } = {}) {
  const { url, method, body } = request(tool, input, 'page');
  const headers = { 'x-masscan-surface': surface };
  if (body) headers['content-type'] = 'application/json';
  if (token.get()) headers.authorization = `Bearer ${token.get()}`;
  const resumable = ['after', 'cursor'].some((name) => name in (tool.inputSchema?.properties ?? {}));
  let seen;
  for (let broke = 0; ; broke += 1) {
    if (seen) headers['last-event-id'] = seen;
    const response = await fetch(url, { method, body, headers, signal });
    if (!response.ok) throw new Refused((await response.json()).error);
    if (tool.route.mode !== 'stream') return response.json();
    try {
      for await (const { id, event, data } of messages(response.body)) {
        seen = id ?? seen;
        if (event === 'done') return data;
        if (event === 'error') throw new Refused(data.error);
        onEvent(data);
      }
    } catch (error) {
      // The server's refusal and the reader's own stop end it; a connection that went does not.
      if (error instanceof Refused || signal?.aborted) throw error;
    }
    if (!resumable || broke === RESUMES) throw new Refused({ code: 'failed', message: 'the stream ended early', retry: true, details: [] });
    await new Promise((go) => setTimeout(go, PAUSE_MS * 2 ** broke));
  }
}

/**
 * A value with GraphQL's names and words, which hold no dash. The server translates them back. The
 * keys of a map, an object whose schema names no properties, are data and stay as they are.
 */
export function graph(value, schema = {}) {
  if (Array.isArray(value)) return value.map((v) => graph(v, schema.items));
  if (value && typeof value === 'object') {
    const camel = (name) => name.replace(/[-_.](\w)/g, (_, letter) => letter.toUpperCase());
    return schema.properties ? Object.fromEntries(Object.entries(value).map(([k, v]) => [camel(k), graph(v, schema.properties[k])])) : value;
  }
  return schema.enum && typeof value === 'string' ? value.replace(/[-.]/g, '_') : value;
}

/** The same call as a GraphQL request. */
export function graphql({ route, inputSchema }, input) {
  const given = graph(input, inputSchema);
  return { query: route.graphql.query, variables: route.graphql.wrapped ? { input: given } : given };
}

/** The same call on every surface that is `on`, from the same input. */
export function examples(tool, input, origin, on = ['api', 'mcp', 'webmcp']) {
  const { method, url, body } = request(tool, input);
  const { query, variables } = graphql(tool, input);
  const quote = (s) => `'${s.replaceAll("'", "'\\''")}'`;
  const all = [
    ['HTTP', 'sh', `curl -${tool.route.mode === 'stream' ? 'N' : 's'}X ${method} ${quote(origin + url)}${body ? ` \\\n  -H 'content-type: application/json' \\\n  -d ${quote(JSON.stringify(JSON.parse(body), null, 2))}` : ''}`],
    ['Command line', 'sh', `${tool.route.cli} \\\n  --server ${origin} \\\n  --json ${quote(JSON.stringify(input, null, 2))}`],
    ['GraphQL', 'graphql', query],
    ['GraphQL variables', 'json', JSON.stringify(variables, null, 2)],
    ['MCP', 'json', JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: tool.name, arguments: input } }, null, 2)],
    ['WebMCP', 'js', `const tools = await document.modelContext.getTools();\nconst tool = tools.find((t) => t.name === '${tool.name}');\nawait document.modelContext.executeTool(tool, ${JSON.stringify(input, null, 2)});`],
  ];
  // Everything but the two that have a surface of their own goes through the HTTP API.
  return all.filter(([name]) => on.includes({ MCP: 'mcp', WebMCP: 'webmcp' }[name] ?? 'api'));
}

/** Whether this browser has WebMCP, and which interface. Nothing is ever put in its place. */
export function support() {
  const native = globalThis.document?.modelContext;
  return native && typeof native.registerTool === 'function'
    ? { native, api: 'document.modelContext' }
    : { native: null, api: 'none' };
}

/** Events of a stream a WebMCP answer carries at most; docs/generated/webmcp.json says the same. */
export const STREAMED = 256;

/**
 * Registers every tool until `signal` aborts. Calls under way are not cut by that; each has its
 * own signal. A refusal is an answer the agent can read, not an exception it cannot.
 */
export async function register(tools, { signal, onCall = () => {} }) {
  const { native, api } = support();
  if (!native) return { api, registered: 0, failed: [] };
  const failed = [];
  for (const tool of tools) {
    const execute = async (input, options) => {
      onCall(tool.name);
      try {
        if (tool.route.mode !== 'stream') return await call(tool, input, { signal: options?.signal, surface: 'webmcp' });
        // The agent gets what was seen on the way, the newest STREAMED of it, and how much it missed.
        const events = [];
        let missed = 0;
        const onEvent = (event) => { events.push(event); if (events.length > STREAMED) { events.shift(); missed += 1; } };
        const result = await call(tool, input, { signal: options?.signal, onEvent, surface: 'webmcp' });
        return { events, missed, result };
      } catch (error) {
        if (!(error instanceof Refused)) throw error;
        const { code, message, retry, details } = error;
        return { error: { code, message, retry, details } };
      }
    };
    const { name, title, description, inputSchema, annotations } = tool;
    try {
      // No outputSchema: a refusal is a valid answer here and would not fit it.
      await native.registerTool({ name, title, description, inputSchema, annotations, execute }, { signal });
    } catch (error) {
      failed.push(`${name}: ${error.message}`);
    }
  }
  return { api, registered: tools.length - failed.length, failed };
}
