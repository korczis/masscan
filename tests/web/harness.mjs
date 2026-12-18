// A masscand of its own for each test file, a real Chrome with WebMCP, and the lines of the page's
// scripts that ran. Coverage is kept per page load and merged: a byte counts when any load ran it.
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';

export const root = join(dirname(fileURLToPath(import.meta.url)), '../..');
export const load = createRequire(join(root, 'web/package.json'));
const { chromium } = load('playwright-core');

export const masscand = process.env.MASSCAND ?? join(root, 'bin/masscand');

/** Starts `masscand serve`; resolves with its address and a way to stop it. */
export async function serve(...args) {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'masscand-web-')));
  const child = spawn(masscand, ['serve', '--listen', '127.0.0.1:0', '--masscan', join(root, 'bin/masscan'), '--state-dir', join(dir, 'state'), ...args], { stdio: ['ignore', 'pipe', 'inherit'] });
  const lines = createInterface({ input: child.stdout });
  const url = await new Promise((resolve, reject) => {
    lines.once('line', (line) => resolve(line.match(/http:\/\/\S+/)[0]));
    child.once('exit', (code) => reject(new Error(`masscand ended with ${code}`)));
  });
  return {
    url, dir,
    stop: () => new Promise((resolve) => { child.once('exit', () => { rmSync(dir, { recursive: true, force: true }); resolve(); }); child.kill(); }),
  };
}

const counted = ['app.js', 'webmcp.js', 'theme.js'];
const ran = new Map(counted.map((name) => [name, null]));

/** Marks the bytes one load ran. Ranges nest, and an inner one overrides the outer. */
function merge(entries) {
  for (const { url, source, functions } of entries) {
    const name = counted.find((n) => url.endsWith(`/${n}`));
    if (!name || !source) continue;
    const here = new Uint8Array(source.length);
    const ranges = functions.flatMap((f) => f.ranges).sort((a, b) => (b.endOffset - b.startOffset) - (a.endOffset - a.startOffset));
    for (const r of ranges) here.fill(r.count ? 1 : 0, r.startOffset, r.endOffset);
    const all = ran.get(name) ?? new Uint8Array(source.length);
    here.forEach((v, i) => { all[i] |= v; });
    ran.set(name, all);
  }
}

/** Lines holding code no load ran, as `file:line: text`. */
export function unrun() {
  return counted.flatMap((name) => {
    const bytes = ran.get(name);
    const source = readFileSync(join(root, 'web/src', name), 'utf8');
    let at = 0;
    return source.split('\n').flatMap((line, i) => {
      const start = at;
      at += line.length + 1;
      const code = [...line].some((c, k) => /[\w$]/.test(c) && !bytes?.[start + k]);
      const comment = /^\s*(\/\/|\/?\*)/.test(line);
      return code && !comment ? [`${name}:${i + 1}: ${line.trim()}`] : [];
    });
  });
}

export function coverage() {
  const missed = unrun();
  const lines = counted.reduce((n, name) => n + readFileSync(join(root, 'web/src', name), 'utf8').split('\n').filter((l) => l.trim() && !/^\s*(\/\/|\/?\*)/.test(l)).length, 0);
  return { lines, covered: lines - missed.length, missed };
}

/** A browser; `webmcp: false` is the browser most people have today. */
export async function browser({ webmcp = true } = {}) {
  const args = webmcp ? ['--enable-features=WebMCP'] : ['--disable-features=WebMCP'];
  return chromium.launch({ channel: process.env.CHROME_CHANNEL ?? 'chrome', args });
}

const opened = new Set();

/** Closes, and so counts, every page a test left open. */
export const closeAll = () => Promise.all([...opened].map((close) => close()));

/** Opens a page, collecting what ran and everything the page complained about. */
export async function open(chrome, url, options = {}) {
  const context = await chrome.newContext({ viewport: { width: 1280, height: 900 }, ...options });
  const page = await context.newPage();
  const faults = [];
  page.on('pageerror', (e) => faults.push(`pageerror ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error') faults.push(`console ${m.text()}`); });
  const start = () => page.coverage.startJSCoverage({ resetOnNavigation: false });
  const stop = async () => merge(await page.coverage.stopJSCoverage());
  await start();
  await page.goto(url);
  const close = async () => { if (opened.delete(close)) { await stop(); await context.close(); } };
  opened.add(close);
  return {
    page, faults,
    reload: async () => { await stop(); await start(); await page.reload(); },
    close,
  };
}

export function shot(page, name) {
  const dir = process.env.SHOTS;
  if (!dir) return undefined;
  mkdirSync(dir, { recursive: true });
  return page.screenshot({ path: join(dir, `${name}.png`) });
}

export function save(name, value) {
  if (process.env.EVIDENCE) {
    mkdirSync(process.env.EVIDENCE, { recursive: true });
    writeFileSync(join(process.env.EVIDENCE, name), `${JSON.stringify(value, null, 2)}\n`);
  }
}
