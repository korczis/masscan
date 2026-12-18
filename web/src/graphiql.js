// GraphiQL over /graphql. A subscription comes as server-sent events; stopping it closes the
// request, which cancels the scan it started. `#query=...` opens the editor with that text.
import { GraphiQL, createElement, createRoot, parse } from '/graphiql-ui.js';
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

/** Read from the text that is sent: GraphiQL's own reading of it lags behind what was just typed. */
function subscribes({ query, operationName }) {
  try {
    return parse(query).definitions.some((d) => d.operation === 'subscription' && (!operationName || d.name?.value === operationName));
  } catch {
    return false; // The server says what is wrong with it.
  }
}

const fetcher = (body) => (subscribes(body) ? follow(body) : ask(body, 'application/json').then((response) => response.json()));

// A link's query opens a tab of its own; without one, the tabs of the last visit come back.
const query = new URLSearchParams(location.hash.slice(1)).get('query') ?? undefined;
const start = '# Every operation of the contract is a field here: what reads is a query, what acts is a\n# mutation, what streams is a subscription. The book on the left lists them all.\nquery {\n  systemStatus { name version masscan ready missing }\n}\n';
const root = createRoot(document.getElementById('tool'));
const { classList } = document.documentElement;
const draw = () => root.render(createElement(GraphiQL, { fetcher, query, defaultQuery: start, forcedTheme: classList.contains('dark') ? 'dark' : 'light' }));
new MutationObserver(draw).observe(document.documentElement, { attributeFilter: ['class'] });
draw();
