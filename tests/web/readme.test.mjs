// The pictures of the README: that they lose nothing of the data they are drawn from, that they move
// in a browser and stand still for whoever asked for that, and that a card or a letter is where it
// should be. That the committed files are these pictures is checked by `node web/docs.mjs --check`.
// Then the wiki, which is written from the README and the documents.
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { WIDTH, banner, layout, map, script, terminal, tokens, wrap } from '../../web/pictures.mjs';
import { leads, pages, written } from '../../web/wiki.mjs';
import { load, root } from './harness.mjs';

const { chromium } = load('playwright-core');
const browser = await chromium.launch({ channel: 'chrome' });
after(() => browser.close());
const demo = JSON.parse(readFileSync(join(root, 'docs/generated/demo.json'), 'utf8'));
const said = (parts) => parts.map(([text]) => text).join('');
const dense = (text) => text.replace(/\s+/g, '');

/** Opens a picture as a page of its own, which is where its elements can be asked. */
async function look(svg, motion, ask, argument) {
  const page = await browser.newPage({ reducedMotion: motion, viewport: { width: WIDTH, height: 1200 } });
  await page.route('http://picture.test/', (route) => route.fulfill({ contentType: 'image/svg+xml', body: svg }));
  await page.goto('http://picture.test/');
  const answer = await page.evaluate(ask, argument);
  await page.close();
  return answer;
}
/** The text of the terminal a reader sees at a second, or without an animation. */
const seen = (second) => {
  for (const a of document.getAnimations()) { a.pause(); a.currentTime = second * 1000; }
  const box = document.querySelector('#inside rect').getBBox();
  return [...document.querySelectorAll('.rows text')].filter((t) => {
    const { top, bottom } = t.getBoundingClientRect();
    return getComputedStyle(t).opacity === '1' && bottom > box.y && top < box.y + box.height;
  }).map((t) => t.textContent).join(' ');
};

test('highlighted text is the text, and a verdict has its colour', () => {
  const text = '{"a <b> & \'c\'": [1, true], "admitted": false}';
  const parts = tokens(text, 'json');
  assert.equal(said(parts), text);
  assert.deepEqual(parts.filter(([, kind]) => kind === 'yes' || kind === 'no'), [['true', 'yes'], ['false', 'no']]);
});

test('lines break at a space, keep a word of two colours whole, and cut only what cannot fit', () => {
  const parts = [['one two ', 'text'], ['three', 'string'], [', ', 'punctuation'], ['x'.repeat(25), 'number'], [' end', 'text']];
  const lines = wrap(parts, 12, 2).map(said);
  for (const line of lines) assert.ok(line.trimEnd().length <= 12, line);
  assert.equal(dense(lines.join('')), dense(said(parts)));
  assert.equal(lines[0].trimEnd(), 'one two');
  assert.equal(lines[1].trimEnd(), '  three,');
});

test('the terminal shows every step of the session, in order, on lines that fit', () => {
  for (const cols of [50, 96]) {
    const { rows, seconds } = script(demo, cols);
    const all = dense(rows.flatMap((row) => row.words.map((w) => w.text)).join(''));
    let from = 0;
    for (const { title, steps } of demo.scenes) for (const text of [`# ${title}.`, ...steps.map((s) => s.text)]) {
      const at = all.indexOf(dense(text), from);
      assert.ok(at >= 0, `${cols} columns lose ${text.slice(0, 60)}`);
      from = at;
    }
    for (const { words } of rows) assert.ok(words.map((w) => w.text).join('').trimEnd().length <= cols);
    const times = rows.flatMap((row) => row.words.map((w) => w.at));
    assert.deepEqual(times, [...times].sort((a, b) => a - b));
    assert.ok(seconds > times.at(-1));
  }
});

test('a session that fits the window does not scroll', () => {
  const short = terminal({ title: 'x', about: 'y', scenes: [{ title: 'a', about: 'b', steps: [{ who: 'shell', text: 'ls' }, { who: 'output', text: 'one\ntwo' }] }] });
  assert.match(short, /\.rows\{transform:translateY\(0px\)\}/);
});

test('in a browser the terminal types, scrolls and ends with the refusal; without motion it is at the end', async () => {
  const svg = terminal(demo);
  const { seconds } = script(demo, 96);
  const [first, middle, last, still] = [await look(svg, 'no-preference', seen, 2), await look(svg, 'no-preference', seen, seconds / 2), await look(svg, 'no-preference', seen, seconds - 0.5), await look(svg, 'reduce', seen, 0)];
  assert.match(first, /# Install/);
  assert.doesNotMatch(first, /# Plan/);
  assert.doesNotMatch(middle, /# Install|# Refuse/);
  assert.match(last, /scope_denied/);
  assert.equal(still, last);
});

test('the banner lights each probe once, in the order it was given', async () => {
  const backwards = (i) => 42 * 13 - 1 - i;
  const svg = banner({ order: backwards, icon: '<circle r="9"/>', words: { name: 'a & b', line: 'c', lines: ['one', 'two'] }, facts: ['1 fact'] }, 'dark');
  const dots = [...svg.matchAll(/<path class="wave w(\d+)" d="([^"]+)"/g)].flatMap(([, , d]) => [...d.matchAll(/M(\d+) (\d+)h0/g)].map(([, x, y]) => (x - 30) / 20 + ((y - 20) / 20) * 42));
  assert.deepEqual(dots, Array.from({ length: 42 * 13 }, (_, i) => backwards(i)));
  const moving = () => document.getAnimations().length;
  assert.ok(await look(svg, 'no-preference', moving) > 0);
  assert.equal(await look(svg, 'reduce', moving), 0);
});

test('no letter of the banner leaves the card or lies on another', async () => {
  for (const mode of ['dark', 'light']) {
    const boxes = await look(readFileSync(join(root, `docs/figures/banner-${mode}.svg`), 'utf8'), 'reduce', () => [...document.querySelectorAll('text')].map((t) => { const { x, y, width, height } = t.getBBox(); return { x, y, right: x + width, bottom: y + height }; }));
    for (const [i, a] of boxes.entries()) {
      assert.ok(a.x >= 0 && a.right <= WIDTH, `${mode}: text ${i}`);
      for (const b of boxes.slice(i + 1)) assert.ok(a.right <= b.x || b.right <= a.x || a.bottom <= b.y + 8 || b.bottom <= a.y + 8, `${mode}: text ${i} is covered`);
    }
  }
});

test('the map: cards apart, edges from card to card, letters inside, a refusal in its colour', async () => {
  const nodes = [{ id: 'a', kind: 'caller', lines: ['Caller', 'asks'] }, { id: 'b', kind: 'engine', lines: ['Server', 'judges what is asked'] }, { id: 'c', kind: 'refused', lines: ['Refused'] }, { id: 'd', kind: 'sends', lines: ['Scanner'] }];
  const placed = await layout({ nodes, edges: [{ from: 'a', to: 'b' }, { from: 'b', to: 'c' }, { from: 'b', to: 'd' }] });
  for (const [i, a] of placed.nodes.entries()) for (const b of placed.nodes.slice(i + 1)) assert.ok(a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y, `${a.id} covers ${b.id}`);
  const on = (p, n) => p.x >= n.x - 1 && p.x <= n.x + n.w + 1 && p.y >= n.y - 1 && p.y <= n.y + n.h + 1;
  for (const e of placed.edges) {
    assert.ok(on(e.points[0], placed.nodes.find((n) => n.id === e.from)));
    assert.ok(on(e.points.at(-1), placed.nodes.find((n) => n.id === e.to)));
  }
  assert.match(map({ head: 'h', sub: 's', alt: 'x' }, placed, 'light'), /class="edge" stroke="#d1242f"/);
  await assert.rejects(layout({ nodes, edges: [{ from: 'a', to: 'nobody' }] }), /no card nobody/);

  const outside = await look(readFileSync(join(root, 'docs/figures/map-dark.svg'), 'utf8'), 'reduce', () => {
    const cards = [...document.querySelectorAll('g > rect')].map((r) => r.getBBox());
    return [...document.querySelectorAll('g > text')].filter((t) => { const b = t.getBBox(); return !cards.some((c) => b.x >= c.x + 4 && b.x + b.width <= c.x + c.width - 4 && b.y >= c.y && b.y + b.height <= c.y + c.height); }).map((t) => t.textContent);
  });
  assert.deepEqual(outside, []);
});

test('every document is a page of the wiki, and every link of it leads somewhere', () => {
  const dir = mkdtempSync(join(tmpdir(), 'masscan-wiki-'));
  after(() => rmSync(dir, { recursive: true, force: true }));
  writeFileSync(join(dir, 'Gone.md'), 'a document that is no more');
  assert.match(execFileSync('node', [join(root, 'web/wiki.mjs'), dir], { encoding: 'utf8' }), /^wiki: \d+ pages\n$/);
  const all = pages();
  assert.deepEqual(readdirSync(dir).sort(), [...all.map((p) => `${p.name}.md`), '_Footer.md', '_Sidebar.md'].sort());
  assert.equal(new Set(all.map((p) => p.name)).size, all.length);
  const github = 'https://github.com/korczis/masscan';
  for (const file of readdirSync(dir)) {
    const text = readFileSync(join(dir, file), 'utf8').replace(/^```[^]*?^```$/gm, '');
    assert.doesNotMatch(text, /^---\n/);
    for (const [, target] of text.matchAll(/\]\(([^)\s]+)\)/g)) {
      assert.match(target, /^(?:https?:|#)/, `${file}: ${target}`);
      const [page] = target.split('#');
      if (page.startsWith(`${github}/wiki/`)) assert.ok(existsSync(join(dir, `${page.slice(github.length + 6)}.md`)), `${file}: ${target}`);
      if (page.startsWith(`${github}/blob/master/`)) assert.ok(existsSync(join(root, page.slice(github.length + 13))), `${file}: ${target}`);
    }
    for (const [, image] of text.matchAll(/(?:src|srcset)="([^"]+)"/g)) {
      assert.match(image, /^https:/, `${file}: ${image}`);
      const [, local] = image.match(/^https:\/\/raw\.githubusercontent\.com\/korczis\/masscan\/master\/(.+)$/) ?? [];
      if (local) assert.ok(existsSync(join(root, local)), `${file}: ${image}`);
    }
  }
  assert.equal(spawnSync('node', [join(root, 'web/wiki.mjs')]).status, 2);
});

test('a link keeps its anchor, and code is left as it is', () => {
  const all = pages();
  assert.equal(leads('jobs.md#states', 'docs/surfaces/fork.md', all), 'https://github.com/korczis/masscan/wiki/Jobs#states');
  assert.equal(leads('../../LICENSE', 'docs/surfaces/fork.md', all), 'https://github.com/korczis/masscan/blob/master/LICENSE');
  assert.equal(leads('#here', 'README.md', all), '#here');
  const code = '```md\n[x](y.md)\n```';
  assert.ok(written({ path: 'README.md', text: `# a\n\n${code}\n` }, all).includes(code));
});
