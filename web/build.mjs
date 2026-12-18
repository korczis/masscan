// Builds web/dist/: the stylesheet, ECharts cut to what the page draws, and Flowbite's script.
// The three files are committed, so `cargo build` needs no node; --check refuses stale ones.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const here = dirname(fileURLToPath(import.meta.url));
const out = mkdtempSync(join(tmpdir(), 'masscand-web-'));
execFileSync(join(here, 'node_modules/.bin/tailwindcss'), ['-i', 'src/app.css', '-o', join(out, 'app.css'), '--minify'], { cwd: here, stdio: 'ignore' });
await build({ entryPoints: [join(here, 'src/echarts.mjs')], outfile: join(out, 'echarts.js'), bundle: true, minify: true, format: 'esm', legalComments: 'inline' });
writeFileSync(join(out, 'flowbite.js'), readFileSync(join(here, 'node_modules/flowbite/dist/flowbite.min.js')));
const stale = ['app.css', 'echarts.js', 'flowbite.js'].filter((name) => {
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
