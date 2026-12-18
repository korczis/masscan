// GraphiQL over /graphql. A subscription comes as server-sent events; stopping it closes the
// request, which cancels the scan it started. `#query=...` opens the editor with that text.
import { GraphiQL, createElement, createRoot } from '/graphiql-ui.js';
import { messages, token } from '/webmcp.js';

async function ask(body, accept, signal) {
  const headers = { 'content-type': 'application/json', accept };
  if (token.get()) headers.authorization = `Bearer ${token.get()}`;
  return fetch('/graphql', { method: 'POST', headers, body: JSON.stringify(body), signal });
}

async function* answers(body, signal) {
  const response = await ask(body, 'text/event-stream', signal);
  if (!response.ok) yield response.json();
  else for await (const { event, data } of messages(response.body)) if (event === 'next') yield data;
}

/** What GraphiQL iterates over; its stop button calls `return`, also while an answer is awaited. */
function follow(body) {
  const stop = new AbortController();
  const told = answers(body, stop.signal);
  return {
    [Symbol.asyncIterator]() { return this; },
    next: () => told.next().catch((error) => { if (stop.signal.aborted) return { done: true }; throw error; }),
    return: async () => { stop.abort(); return { done: true }; },
  };
}

const fetcher = (body, { documentAST } = {}) => (
  documentAST?.definitions.some((d) => d.operation === 'subscription' && (!body.operationName || d.name?.value === body.operationName))
    ? follow(body) : ask(body, 'application/json').then((response) => response.json()));

const start = new URLSearchParams(location.hash.slice(1)).get('query')
  ?? '# Every operation of the contract is a field here: what reads is a query, what acts is a\n# mutation, what streams is a subscription. The book on the left lists them all.\nquery {\n  systemStatus { name version masscan ready missing }\n}\n';
const root = createRoot(document.getElementById('tool'));
const { classList } = document.documentElement;
const draw = () => root.render(createElement(GraphiQL, { fetcher, defaultQuery: start, forcedTheme: classList.contains('dark') ? 'dark' : 'light' }));
new MutationObserver(draw).observe(document.documentElement, { attributeFilter: ['class'] });
draw();
