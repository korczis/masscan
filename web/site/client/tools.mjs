// Swagger UI and GraphiQL over the published documents. No server stands behind a public page, so
// neither sends anything: Swagger UI has no "Try it out", GraphiQL answers questions about the
// schema here and says so for the rest.
const add = (tag, props) => new Promise((resolve) => { document.head.append(Object.assign(document.createElement(tag), props, { onload: resolve })); });
// What `selector` names in `box` once it holds text. React draws after render() returns and
// GraphiQL's editors later still; a click on Execute before the query editor held its query ran
// nothing. No timer: a tool that never draws is never called ready, and the visit that waits
// for readiness names it.
const drawn = (box, selector) => new Promise((resolve) => {
  const watch = new MutationObserver(() => {
    if (box.querySelector(selector)?.textContent.trim()) { watch.disconnect(); resolve(); }
  });
  watch.observe(box, { childList: true, subtree: true, characterData: true });
});

const tools = {
  async swagger(box, root) {
    await Promise.all([add('link', { rel: 'stylesheet', href: `${root}assets/swagger-ui.css` }), add('script', { src: `${root}assets/swagger-ui.js` })]);
    globalThis.SwaggerUIBundle({ url: `${root}data/openapi.json`, domNode: box, deepLinking: true, docExpansion: 'list', filter: true, showExtensions: true, supportedSubmitMethods: [], validatorUrl: null });
    // Swagger UI has its own name for the dark theme.
    const paint = () => document.documentElement.classList.toggle('dark-mode', document.documentElement.classList.contains('dark'));
    paint();
    document.addEventListener('dark-mode', paint);
  },
  async graphiql(box, root, dark) {
    const [{ render }, { buildSchema, graphql }, sdl] = await Promise.all([import('./graphiql.mjs'), import('graphql'), fetch(`${root}data/schema.graphql`).then((response) => response.text()),
      add('link', { rel: 'stylesheet', href: `${root}assets/graphiql-ui.css` })]);
    const schema = buildSchema(sdl);
    const fetcher = ({ query: source, operationName }) => (/\b__(schema|type)\b/.test(source)
      ? graphql({ schema, source, operationName }) : { errors: [{ message: 'This page has no server. Run `masscand --api` and open /graphiql there.' }] });
    const asked = new URLSearchParams(location.hash.slice(1)).get('query') ?? 'query {\n  systemStatus { name version ready }\n}\n';
    box.replaceChildren();
    const { loaded, draw } = render(box, (theme) => ({ fetcher, defaultQuery: asked, forcedTheme: theme }));
    const paint = () => draw(dark() ? 'dark' : 'light');
    const ready = drawn(box, '.graphiql-query-editor .CodeMirror-code');
    document.addEventListener('dark-mode', paint);
    paint();
    await Promise.all([loaded, ready]);
  },
};

/** A button that cannot do its work yet cannot be pressed yet. */
export async function open(box, root, dark) {
  box.inert = true;
  await tools[box.dataset.tool](box, root, dark);
  box.inert = false;
  box.dataset.ready = '';
}
