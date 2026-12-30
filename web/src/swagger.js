// Swagger UI over this server's own OpenAPI document. Its "Execute" sends real requests from this
// tab, with the tab's token, and the server admits or refuses them like any other.
import '/swagger-ui.js';
import { filled, token } from '/webmcp.js';

globalThis.SwaggerUIBundle({
  // An address with ?call=ID&input=JSON brings the values of a call along; sending it is a click.
  spec: filled(await (await fetch('/openapi.json')).json(), location.search),
  domNode: document.getElementById('tool'),
  deepLinking: true,
  docExpansion: 'list',
  filter: true,
  showExtensions: true,
  // No third party judges the document, and none learns that it exists.
  validatorUrl: null,
  requestInterceptor: (asked) => {
    if (token.get()) asked.headers.authorization = `Bearer ${token.get()}`;
    asked.headers['x-masscan-surface'] = 'web';
    return asked;
  },
});
