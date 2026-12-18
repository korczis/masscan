// Serves a built site the way GitHub Pages does: under /masscan/, with its own 404 page.
import { existsSync, readFileSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join, normalize } from 'node:path';

const types = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.xml': 'application/xml', '.txt': 'text/plain; charset=utf-8' };

/** Resolves with the address of the site and a way to stop serving it. */
export async function serve(dir) {
  const server = createServer((request, response) => {
    const path = normalize(decodeURIComponent(new URL(request.url, 'http://x').pathname));
    const at = join(dir, path.replace(/^\/masscan\//, '/'));
    const file = existsSync(at) && statSync(at).isDirectory() ? join(at, 'index.html') : at;
    const found = path.startsWith('/masscan/') && existsSync(file);
    response.writeHead(found ? 200 : 404, { 'content-type': types[found ? extname(file) : '.html'] ?? 'text/plain; charset=utf-8' });
    response.end(readFileSync(found ? file : join(dir, '404.html')));
  });
  await new Promise((resolve) => { server.listen(0, '127.0.0.1', resolve); });
  return { url: `http://127.0.0.1:${server.address().port}/masscan/`, stop: () => server.close() };
}
