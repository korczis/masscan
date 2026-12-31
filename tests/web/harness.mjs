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
export async function serve(...args) {
  const surfaces = args.some((a) => /^--(api|mcp|webmcp)$/.test(a)) ? [] : ['--api', '--mcp', '--webmcp'];
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'masscand-web-')));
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

const counted = ['app.js', 'job.js', 'tree.js', 'found.js', 'ide.js', 'webmcp.js', 'theme.js', 'swagger.js', 'graphiql.js'];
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

const widths = [360, 390, 768, 1024, 1280, 1568, 1920];

/**
 * What does not fit the window at any width from a phone to a wide screen: a page wider than it, a box
 * that scrolls sideways, a bar for a pixel or two, and a button that lies over text. Each width is seen in
 * the font of this system and in a wide one, because a page in the font of the system is as wide as that is:
 * what fits on a Mac ran out of its column on Linux.
 */
export async function misfits(page) {
  const before = page.viewportSize();
  const found = [];
  for (const [width, font] of widths.flatMap((w) => [[w, ''], [w, 'Verdana, "DejaVu Sans"']])) {
    await page.setViewportSize({ width, height: 900 });
    found.push(...await page.evaluate(async ([w, font]) => {
      document.documentElement.style.fontFamily = font;
      await new Promise((resolve) => { requestAnimationFrame(() => requestAnimationFrame(resolve)); });
      const name = (e) => `${w}${font && ' in a wide font'}: ${e.tagName.toLowerCase()} "${(e.ariaLabel ?? e.textContent).trim().slice(0, 40)}"`;
      const bars = (e, axis) => /auto|scroll/.test(getComputedStyle(e)[`overflow${axis}`]);
      const shown = [...document.querySelectorAll('main, main *')].filter((e) => e.checkVisibility());
      const inside = (text, button) => [...text.getClientRects()].some((r) => r.right > button.left && r.left < button.right && r.bottom > button.top && r.top < button.bottom);
      const covered = (button) => [...button.parentElement.querySelectorAll('pre')].some((pre) => {
        const range = document.createRange();
        range.selectNodeContents(pre);
        return inside(range, button.getBoundingClientRect());
      });
      // Where the text of an element is seen; what is there for a screen reader alone is not.
      const lines = (e) => {
        const texts = document.createTreeWalker(e, NodeFilter.SHOW_TEXT);
        const rects = [];
        while (texts.nextNode()) {
          if (texts.currentNode.parentElement.closest('.sr-only') || getComputedStyle(texts.currentNode.parentElement).position === 'absolute') continue;
          const range = document.createRange();
          range.selectNodeContents(texts.currentNode);
          rects.push(...range.getClientRects());
        }
        return rects;
      };
      const broken = (e) => new Set(lines(e).map((r) => Math.round(r.top / 8))).size > 1 && lines(e).some((r, i, all) => r.top >= all[0].bottom);
      const torn = (e) => [...e.childNodes].some((text) => text.nodeType === 3 && [...text.data.matchAll(/\p{L}{2,}/gu)].some((word) => {
        const range = document.createRange();
        range.setStart(text, word.index);
        range.setEnd(text, word.index + word[0].length);
        const [first, ...rest] = range.getClientRects();
        return rest.some((r) => r.top >= first.bottom - 1);
      }));
      // A name that ends in three dots stays in its column; its whole text is in the title.
      const cut = (e) => [...e.querySelectorAll('*')].filter((x) => getComputedStyle(x).textOverflow === 'ellipsis' && x.closest('[title]')?.title);
      const wide = (e) => { const ends = cut(e).flatMap(lines).map((r) => r.top); return getComputedStyle(e.closest('thead')).position !== 'absolute' && lines(e).some((r) => !ends.includes(r.top) && r.right > e.getBoundingClientRect().right + 1); };
      return [
        ...(document.documentElement.scrollWidth > innerWidth ? [`${w}: the page is ${document.documentElement.scrollWidth} wide`] : []),
        ...shown.filter((e) => bars(e, 'X') && e.scrollWidth > e.clientWidth).map((e) => `${name(e)} scrolls sideways`),
        ...shown.filter((e) => bars(e, 'Y') && e.scrollHeight > e.clientHeight && e.scrollHeight - e.clientHeight < 8).map((e) => `${name(e)} scrolls for nothing`),
        // A state, a number, a time and the name of a network are read at one glance: none is broken in two, and no head runs into the next.
        ...shown.filter((e) => (e.matches('td.n, td .ui-badge') || (e.matches('dd') && /^\d{1,3}(,\d{3})*$/.test(e.textContent)) || (e.matches('.branch > :not(.more, button)') && !e.textContent.includes(':'))) && broken(e)).map((e) => `${name(e)} is broken in two`),
        ...shown.filter((e) => e.matches('th') && !e.closest('thead').matches('.sr-only') && wide(e)).map((e) => `${name(e)} is wider than its column`),
        // A desk has room for columns, and no word is torn.
        ...shown.filter((e) => w >= 1280 && e.matches('thead:not(.sr-only)') && getComputedStyle(e).position === 'absolute').map((e) => `${name(e)} has no columns on a desk`),
        ...shown.filter((e) => e.matches('td, td *') && torn(e)).map((e) => `${name(e)} has a torn word`),
        ...shown.filter((e) => e.matches('thead') && getComputedStyle(e).position !== 'absolute' && lines(e).some((r) => r.height && r.bottom > e.getBoundingClientRect().bottom + 1)).map((e) => `${name(e)} is higher than its line`),
        ...shown.filter((e) => e.tagName === 'BUTTON' && covered(e)).map((e) => `${name(e)} lies over text`),
      ];
    }, [width, font]));
  }
  await page.evaluate(() => { document.documentElement.style.fontFamily = ''; });
  await page.setViewportSize(before);
  return found;
}

export function shot(page, name) {
  const dir = process.env.SHOTS;
  if (!dir) return undefined;
  mkdirSync(dir, { recursive: true });
  // What still turns or fades is shown as it ends.
  return page.screenshot({ path: join(dir, `${name}.png`), animations: 'disabled' });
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
