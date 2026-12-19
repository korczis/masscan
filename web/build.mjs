// Builds web/dist/: the stylesheet, ECharts cut to what the page draws, the editor and the graph
// of the editor page, the colours of code, Flowbite's script, and the pages of Swagger UI and GraphiQL
// with the libraries they need. The files are committed, so `cargo build` needs no node; --check
// refuses stale ones.
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const here = dirname(fileURLToPath(import.meta.url));
const out = mkdtempSync(join(tmpdir(), 'masscand-web-'));
execFileSync(join(here, 'node_modules/.bin/tailwindcss'), ['-i', 'src/app.css', '-o', join(out, 'app.css'), '--minify'], { cwd: here, stdio: 'ignore' });
for (const name of ['echarts', 'editor', 'flow', 'highlight']) await build({ entryPoints: [join(here, `src/${name}.mjs`)], outfile: join(out, `${name}.js`), bundle: true, minify: true, format: 'esm', legalComments: 'inline' });
const from = (path) => readFileSync(join(here, 'node_modules', path), 'utf8');
const licensed = (library, name, licence) => `/*! ${name}; its licence:\n${from(`${library}/${licence}`).trim()}\n*/\n`;
writeFileSync(join(out, 'flowbite.js'), from('flowbite/dist/flowbite.min.js'));
writeFileSync(join(out, 'elk-worker.js'), from('elkjs/lib/elk-worker.min.js'));
const editor = join(out, 'editor.js');
writeFileSync(editor, licensed('@codemirror/view', 'CodeMirror', 'LICENSE') + readFileSync(editor, 'utf8'));
const highlight = join(out, 'highlight.js');
writeFileSync(highlight, licensed('highlight.js', 'highlight.js', 'LICENSE') + readFileSync(highlight, 'utf8'));
const flow = join(out, 'flow.js');
writeFileSync(flow, licensed('cytoscape', 'Cytoscape.js', 'LICENSE') + licensed('elkjs', 'elkjs', 'LICENSE.md') + readFileSync(flow, 'utf8'));

const version = (library) => `${library} ${JSON.parse(from(`${library}/package.json`)).version}`;
const unmapped = (text) => text.replace(/\n\/[/*]# sourceMappingURL=.*/g, '');
const apache = `/*! ${version('swagger-ui-dist')}, Apache-2.0. ${from('swagger-ui-dist/NOTICE').trim().replaceAll(/\s+/g, ' ')} */\n`;
// The bundle hangs itself on `this`, which a module does not have; the server's page loads it as one.
const bundle = unmapped(from('swagger-ui-dist/swagger-ui-bundle.js'));
const named = bundle.replace('.SwaggerUIBundle=o()}(this,', '.SwaggerUIBundle=o()}(globalThis,');
if (named === bundle) throw new Error('swagger-ui-bundle.js no longer starts the way this build knows');
writeFileSync(join(out, 'swagger-ui.js'), apache + named);
writeFileSync(join(out, 'swagger-ui.css'), apache + unmapped(from('swagger-ui-dist/swagger-ui.css')));

// The page's security policy lets no library load a font from a data: address, so none is shipped.
await build({
  entryPoints: { 'graphiql-ui': join(here, 'src/graphiql.mjs') }, outdir: out, bundle: true, minify: true, format: 'esm', legalComments: 'inline',
  define: { 'process.env.NODE_ENV': '"production"' },
});
const css = join(out, 'graphiql-ui.css');
writeFileSync(css, licensed('graphiql', version('graphiql'), 'LICENSE') + readFileSync(css, 'utf8').replace(/@font-face\{[^}]*\}/g, ''));

const pages = {
  swagger: { name: 'Swagger UI', about: 'Every HTTP operation of masscand, documented and ready to try.' },
  graphiql: { name: 'GraphiQL', about: 'Every operation of masscand over GraphQL, typed, with an editor that knows the schema.' },
};
for (const [file, facts] of Object.entries(pages)) {
  const page = readFileSync(join(here, 'src/tool.html'), 'utf8');
  writeFileSync(join(out, `${file}.html`), page.replace(/\{\{(\w+)\}\}/g, (_, key) => ({ file, ...facts })[key]));
}

const stale = readdirSync(out).filter((name) => {
  const fresh = readFileSync(join(out, name));
  const path = join(here, 'dist', name);
  let old = null;
  try { old = readFileSync(path); } catch { /* not built yet */ }
  if (old?.equals(fresh)) return false;
  if (!process.argv.includes('--check')) { mkdirSync(dirname(path), { recursive: true }); writeFileSync(path, fresh); }
  return true;
});
console.log(`web: ${stale.length ? stale.join(', ') : 'nothing'} ${process.argv.includes('--check') ? 'stale' : 'written'}`);
if (process.argv.includes('--check') && stale.length) process.exit(1);
