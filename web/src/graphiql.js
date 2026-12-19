// GraphiQL over /graphql: queries and mutations as a POST, a subscription over a WebSocket that
// speaks graphql-transport-ws. Stopping it closes the connection, which cancels the scan it
// started. `#query=...` opens the editor with that text.
import { GraphiQL, createElement, createRoot, parse } from '/graphiql-ui.js';
import { bearer, socketAt, token } from '/webmcp.js';

async function ask(body, accept, signal) {
  const headers = { 'content-type': 'application/json', accept };
  if (token.get()) headers.authorization = `Bearer ${token.get()}`;
  return fetch('/graphql', { method: 'POST', headers, body: JSON.stringify(body), signal });
}

/** The answers of one subscription: a connection of its own, `connection_init`, `subscribe`, each `next`. */
async function* answers(body, signal) {
  const ws = new WebSocket(socketAt('/graphql'), ['graphql-transport-ws', ...bearer()]);
  const said = [];
  let opened = false;
  let wake = () => {};
  const hear = (message) => { said.push(message); wake(); };
  ws.addEventListener('open', () => { opened = true; ws.send(JSON.stringify({ type: 'connection_init' })); });
  ws.addEventListener('message', ({ data }) => {
    const message = JSON.parse(data);
    if (message.type === 'connection_ack') ws.send(JSON.stringify({ type: 'subscribe', id: '1', payload: body }));
    // The protocol's keep-alive: a ping is answered at once, a pong is nothing to show.
    else if (message.type === 'ping') ws.send(JSON.stringify({ type: 'pong' }));
    else if (message.type !== 'pong') hear(message);
  });
  ws.addEventListener('close', ({ code, reason }) => hear({ type: 'closed', code, reason, opened }));
  signal.addEventListener('abort', () => ws.close());
  try {
    for (;;) {
      while (!said.length) await new Promise((go) => { wake = go; });
      const message = said.shift();
      if (message.type === 'next') yield message.payload;
      else if (message.type === 'error') return yield { errors: message.payload };
      else if (message.type === 'complete') return;
      // A browser is not told why a connection was refused (a token, the host); HTTP says it.
      else if (!message.opened) return yield (await ask(body, 'application/json', signal)).json();
      else throw new Error(`the connection closed: ${message.code} ${message.reason}`);
    }
  } finally {
    ws.close();
  }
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
