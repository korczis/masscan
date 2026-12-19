// A masscand of its own for each test file, a real Chrome with WebMCP, and the lines of the page's
// scripts that ran. Coverage is kept per page load and merged: a byte counts when any load ran it.
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { leaks } from '../../web/site/leaks.mjs';

export const root = join(dirname(fileURLToPath(import.meta.url)), '../..');
export const load = createRequire(join(root, 'web/package.json'));
const { chromium } = load('playwright-core');

export const masscand = process.env.MASSCAND ?? join(root, 'bin/masscand');

/** Starts the service, with every surface unless `args` choose; resolves with its address and a way to stop it. */
export async function serve(...given) {
  // A function among the arguments prepares the state folder before the server opens it.
  const prepare = given.find((a) => typeof a === 'function');
  const args = given.filter((a) => typeof a !== 'function');
  const surfaces = args.some((a) => /^--(api|mcp|webmcp)$/.test(a)) ? [] : ['--api', '--mcp', '--webmcp'];
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'masscand-web-')));
  prepare?.(join(dir, 'state'));
  const child = spawn(masscand, [...surfaces, '--listen', '127.0.0.1:0', '--masscan', join(root, 'bin/masscan'), '--state-dir', join(dir, 'state'), ...args], { stdio: ['ignore', 'pipe', 'inherit'] });
  // A test that fails before its `stop` must not keep this program, and so the whole suite, waiting.
  const left = () => { child.kill('SIGKILL'); rmSync(dir, { recursive: true, force: true }); };
  process.once('exit', left);
  child.unref();
  const lines = createInterface({ input: child.stdout });
  const url = await new Promise((resolve, reject) => {
    lines.once('line', (line) => resolve(line.match(/http:\/\/\S+/)[0]));
    child.once('exit', (code) => reject(new Error(`masscand ended with ${code}`)));
  });
  child.stdout.unref();
  return {
    url, dir,
    stop: () => new Promise((resolve) => {
      child.ref();
      child.once('exit', () => { process.off('exit', left); rmSync(dir, { recursive: true, force: true }); resolve(); });
      child.kill();
    }),
  };
}

/**
 * What `seen` finds, as soon as it finds something. When time is up it says what did not come, and
 * why the last look failed: a test that hangs names nothing.
 */
export async function until(what, seen, seconds = 30) {
  const end = performance.now() + seconds * 1000;
  let cause;
  let timer;
  let over = false;
  // The timer can fire before performance.now() reaches `end` (libuv rounds its clock). A loop
  // that read only the clock then started a look after the timer had fired, the fired timer won
  // the race against a look that had answered, and a falsy look read as one that hung. So the
  // loop also stops once the timer has fired. A look can hang as well, so none is waited for
  // longer than the whole.
  const late = new Promise((resolve) => {
    timer = setTimeout(() => {
      over = true;
      resolve({ error: new Error('the last look has not come back') });
    }, seconds * 1000);
  });
  try {
    while (!over && performance.now() < end) {
      const look = Promise.resolve().then(seen).then((found) => ({ found }), (error) => ({ error }));
      const { found, error } = await Promise.race([look, late]);
      if (found) return found;
      cause = error;
      await new Promise((resolve) => { setTimeout(resolve, 20); });
    }
  } finally { clearTimeout(timer); }
  throw new Error(`not within ${seconds} seconds: ${what}`, { cause });
}

/**
 * Waits until the page has offered `count` tools. page.waitForFunction cannot: it takes the promise
 * of an async predicate for a yes and returns at once.
 */
export const offered = (page, count) => page.evaluate(async (n) => {
  const end = performance.now() + 20_000;
  for (;;) {
    const { length } = await document.modelContext.getTools();
    if (length === n) return;
    if (performance.now() > end) throw new Error(`${length} of ${n} tools after 20 seconds`);
    await new Promise((resolve) => { setTimeout(resolve, 20); });
  }
}, count);

const counted = ['app.js', 'ide.js', 'capture.js', 'webmcp.js', 'theme.js', 'swagger.js', 'graphiql.js'];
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

/** Lines holding code no load ran, as `file:line: from the first character that did not run`. */
export function unrun(files) {
  return files.flatMap((name) => {
    const bytes = ran.get(name);
    const source = readFileSync(join(root, 'web/src', name), 'utf8');
    let at = 0;
    return source.split('\n').flatMap((line, i) => {
      const start = at;
      at += line.length + 1;
      const from = [...line].findIndex((c, k) => /[\w$]/.test(c) && !bytes?.[start + k]);
      const comment = /^\s*(\/\/|\/?\*)/.test(line);
      return from >= 0 && !comment ? [`${name}:${i + 1}: ${line.slice(from)}`] : [];
    });
  });
}

/** How many lines of each script ran, and those that did not. Each suite answers for its own. */
export function coverage(files) {
  const missed = unrun(files);
  const lines = (name) => readFileSync(join(root, 'web/src', name), 'utf8').split('\n').filter((l) => l.trim() && !/^\s*(\/\/|\/?\*)/.test(l)).length;
  return { missed, files: files.map((name) => ({ file: `web/src/${name}`, lines: lines(name), covered: lines(name) - missed.filter((m) => m.startsWith(`${name}:`)).length })) };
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
  // The counts of a document are gone once it is left, so each load is counted apart.
  const leave = (how) => async (...args) => { await stop(); await start(); return how.apply(page, args); };
  page.goto = leave(page.goto);
  page.reload = leave(page.reload);
  return {
    page, faults, reload: () => page.reload(),
    close,
  };
}

// 1440 is where a wide table of a card still stands as a table and no longer fits: a 13-column one ran off it.
const widths = [360, 390, 768, 1024, 1280, 1440, 1568, 1920];

/**
 * What does not fit the window at any width from a phone to a wide screen: a page wider than it, a box
 * that scrolls sideways, a bar for a pixel or two, and a button that lies over text.
 */
export async function misfits(page) {
  const before = page.viewportSize();
  const found = [];
  for (const width of widths) {
    await page.setViewportSize({ width, height: 900 });
    found.push(...await page.evaluate(async (w) => {
      await new Promise((resolve) => { requestAnimationFrame(() => requestAnimationFrame(resolve)); });
      const name = (e) => `${w}: ${e.tagName.toLowerCase()} "${(e.ariaLabel ?? e.textContent).trim().slice(0, 40)}"`;
      const bars = (e, axis) => /auto|scroll/.test(getComputedStyle(e)[`overflow${axis}`]);
      const shown = [...document.querySelectorAll('main, main *')].filter((e) => e.checkVisibility());
      const inside = (text, button) => [...text.getClientRects()].some((r) => r.right > button.left && r.left < button.right && r.bottom > button.top && r.top < button.bottom);
      const covered = (button) => [...button.parentElement.querySelectorAll('pre')].some((pre) => {
        const range = document.createRange();
        range.selectNodeContents(pre);
        return inside(range, button.getBoundingClientRect());
      });
      return [
        ...(document.documentElement.scrollWidth > innerWidth ? [`${w}: the page is ${document.documentElement.scrollWidth} wide`] : []),
        ...shown.filter((e) => bars(e, 'X') && e.scrollWidth > e.clientWidth).map((e) => `${name(e)} scrolls sideways`),
        ...shown.filter((e) => bars(e, 'Y') && e.scrollHeight > e.clientHeight && e.scrollHeight - e.clientHeight < 8).map((e) => `${name(e)} scrolls for nothing`),
        ...shown.filter((e) => e.tagName === 'BUTTON' && covered(e)).map((e) => `${name(e)} lies over text`),
      ];
    }, width));
  }
  await page.setViewportSize(before);
  return found;
}

export function shot(page, name) {
  const dir = process.env.SHOTS;
  if (!dir) return undefined;
  mkdirSync(dir, { recursive: true });
  return page.screenshot({ path: join(dir, `${name}.png`) });
}

/**
 * The page as a reader sees it in light and in dark, as `<name>-light.png` and `<name>-dark.png`:
 * the screens the README and the site show. The theme is switched the way the page's own button
 * switches it, and put back after.
 */
export async function pair(page, name) {
  const dir = process.env.SHOTS;
  if (!dir) return;
  mkdirSync(dir, { recursive: true });
  const paint = (dark) => page.evaluate((on) => { for (const c of ['dark', 'dark-mode']) document.documentElement.classList.toggle(c, on); }, dark);
  const was = await page.evaluate(() => document.documentElement.classList.contains('dark'));
  await page.evaluate(() => scrollTo(0, 0));
  for (const mode of ['light', 'dark']) {
    await page.emulateMedia({ colorScheme: mode });
    await paint(mode === 'dark');
    // A chart takes the theme's colours when the class changes; give it one frame and its animation.
    await page.waitForTimeout(400);
    await page.screenshot({ path: join(dir, `${name}-${mode}.png`) });
  }
  await page.emulateMedia({ colorScheme: null });
  await paint(was);
}

/** Keeps what a suite found. It is published, so it may hold nothing private; said here, where it arises. */
export function save(name, value) {
  const text = `${JSON.stringify(value, null, 2)}\n`;
  const found = leaks(name, text);
  if (found.length) throw new Error(found.join('\n'));
  if (process.env.EVIDENCE) {
    mkdirSync(process.env.EVIDENCE, { recursive: true });
    writeFileSync(join(process.env.EVIDENCE, name), text);
  }
}
