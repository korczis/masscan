// The pages of another language, made from English ones: where their links lead, how the versions
// name each other, what the scripts say, and everything that stops the build.
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { cached } from '../../web/site/kit/og.mjs';
import { time } from '../../web/site/client/judge.mjs';
import { catalogue, parse, serialize } from '../../web/site/i18n.mjs';
import './i18n.test.mjs';
import { either } from '../../web/site/mastheads.mjs';
import { charted, drawing, languages, names, offer, relink, speak, spoken, unsaid } from '../../web/site/languages.mjs';

const page = (body, up = './') => `<!DOCTYPE html><html lang="en" data-root="${up}"><head><title>x</title></head><body>${body}</body></html>`;
const pages = [
  { route: '', kind: 'landing', title: 'Home', lead: 'The start', html: page('<a href="docs/">Docs</a><a href="./">Home</a>') },
  { route: 'why/', kind: 'topics', title: 'Why', lead: 'Reasons', html: page('<p>Why</p>', '../') },
  { route: 'docs/', kind: 'documents', title: 'Docs', lead: 'All of them', html: page('<p>Untranslated</p>', '../') },
];
const words = (more = []) => catalogue([['cs/x.yaml', [['Docs', 'Dokumentace'], ['Home', 'Domů'], ['Why', 'Proč'], ['Reasons', 'Důvody'], ...more].map(([en, cs]) => (en === cs ? { en, cs, same: true } : { en, cs }))]]);
const czech = (change = {}) => speak({ id: 'cs', pending: ['documents'], words: words(change.more) }, change.pages ?? pages, { client: change.client ?? [], graph: change.graph, either: change.either });

test('a language has the pages that are not pending, and its search leads to the English rest', () => {
  const { made, has, search, faults } = czech();
  assert.deepEqual(faults, []);
  assert.deepEqual([...has], ['', 'why/']);
  assert.match(serialize(made[0].document), /<html lang="cs" data-root="\.\/" data-files="\.\.\/">/);
  assert.match(serialize(made[1].document), /<html lang="cs" data-root="\.\.\/" data-files="\.\.\/\.\.\/">/);
  assert.deepEqual(search, [{ route: 'why/', title: 'Proč', lead: 'Důvody' }, { route: '../docs/', title: 'Docs', lead: 'All of them', lang: 'en', also: 'Dokumentace' }]);
});

test('a missing, an unused and a left-over entry each stop the build', () => {
  assert.deepEqual(czech({ pages: [...pages, { ...pages[1], route: 'b/', html: page('<p>New words</p>', '../') }] }).faults, ['no translation of "New words"']);
  assert.match(czech({ more: [['Gone', 'Pryč']] }).faults.join(), /cs\/x\.yaml: no page says "Gone"/);
  assert.deepEqual(speak({ id: 'cs', pending: ['documents', 'gone'], words: words() }, pages, { client: [] }).faults, ['languages.yaml: no page is of the kind gone, so take it off the list']);
});

test('a text the results may choose needs its translation, whether this build chose it or not', () => {
  assert.deepEqual(czech({ either: ['Asked'], more: [['Asked', 'Dotázáno']] }).faults, []);
  assert.deepEqual(czech({ either: ['Asked'] }).faults, ['no translation of "Asked"']);
  assert.ok(Object.values(either).length > 1);
});

test('a link stays among the pages of its language, and one step up is the rest', () => {
  const read = (href, route, tag = 'a', name = 'href') => {
    const document = parse(page(`<${tag} ${name}="${href}"></${tag}>`));
    relink(document, route, { pages: new Set(['', 'why/', 'docs/']), has: new Set(['', 'why/']) });
    return serialize(document).match(/<body><[^ ]+ ([^>]*)>/)[1];
  };
  assert.equal(read('../why/#a', 'why/'), 'href="../why/#a"');
  assert.equal(read('./', ''), 'href="./"');
  assert.equal(read('../', 'why/'), 'href="../"');
  assert.equal(read('docs/?f=1', ''), 'href="../docs/?f=1" hreflang="en"');
  assert.equal(read('../docs/', 'why/'), 'href="../../docs/" hreflang="en"');
  assert.equal(read('./install.sh', ''), 'href="../install.sh"', 'a file has no language');
  assert.equal(read('api.json', 'why/'), 'href="../../why/api.json"', 'a file beside a page stays where it is');
  assert.equal(read('assets/a.png', '', 'img', 'src'), 'src="../assets/a.png"');
  for (const href of ['https://example.org/', '#main', 'mailto:a@example.org', '/x', '']) assert.equal(read(href, ''), `href="${href}"`);
});

test('the versions of a page name each other, and a page with one version offers none', () => {
  const at = (id, folder) => ({ id, name: id, short: id.toUpperCase(), href: `${folder}why/`, url: `https://example.org/${folder}why/` });
  const slot = '<p><span data-languages="look"></span></p>';
  const both = parse(page(slot));
  offer(both, 'en', [at('en', ''), at('cs', 'cs/')]);
  const html = serialize(both);
  assert.match(html, /<span><a href="cs\/why\/" hreflang="cs" lang="cs" class="look" aria-label="CS, cs" title="cs" data-language="">CS<\/a><\/span>/);
  assert.deepEqual([...html.matchAll(/rel="alternate" hreflang="([\w-]+)" href="([^"]+)"/g)].map((m) => m.slice(1)),
    [['en', 'https://example.org/why/'], ['cs', 'https://example.org/cs/why/'], ['x-default', 'https://example.org/why/']]);
  const alone = parse(page(slot));
  offer(alone, 'en', [at('en', '')]);
  assert.equal(serialize(alone), page('<p></p>'));
});

test('what a script says is translated with the page, and words it only binds are refused', () => {
  assert.deepEqual(spoken("say('One') + this.say('no') + $say('It\\'s {1}', n) + essay('no')"), ['One', "It's {1}"]);
  assert.deepEqual(spoken("about: phrase('Later')"), ['Later']);
  for (const hidden of ['say("Hidden")', '$say(`Hidden`)', 'phrase("Hidden")']) assert.throws(() => spoken(hidden), /say takes its text in single quotes/, hidden);
  const said = { ...pages[1], html: page(`<b x-text="$say('{1} of {2}', a, b)"></b>`, '../') };
  const { made, faults } = czech({ pages: [pages[0], said, pages[2]], more: [['<n1/> of <n2/>', '<n1/> z <n2/>'], ['</script>', '<\\/script>']], client: ['</script>'] });
  assert.deepEqual(faults.filter((f) => !/script/.test(f) && !/"Why"/.test(f)), []);
  const script = serialize(made[1].document).match(/<script type="application\/json" id="words">(.*?)<\/script>/)[1];
  assert.equal(JSON.parse(script)['{1} of {2}'], '<n1/> z <n2/>');
  assert.ok(!script.includes('<'), 'no word ends the script');
  assert.deepEqual(unsaid(parse(page(`<b x-text="on ? 'Bound words' : $say('Said')" :title="'after='"></b><i class="x">'Text'</i>`))), ['the words "Bound words" are bound and not said']);
  assert.deepEqual(unsaid(parse(page('<img :alt="`Picture ${n}`"><b x-bind:aria-label="\'More words\'"></b>'))), ['the words "Picture " are bound and not said', 'the words "More words" are bound and not said']);
});

test('a drawing speaks the language of its text version, and what names a thing stays', () => {
  const said = { 'job: may send': 'úloha: smí vysílat', 'One engine': 'Jedno jádro', 'One policy.': 'Jedna politika.', no: 'ne' };
  const parts = { direction: 'FLOW', nodes: [
    { id: 'J', label: 'job\nmay send', about: 'may send', href: 'why/' }, { id: 'engine', label: 'One engine', about: 'One policy.', href: 'docs/?a=1' },
    { id: 'scan.plan', label: 'scan.plan', group: 'scan' }, { id: 'answer Text', label: 'Text' }], edges: [{ from: 'J', to: 'engine', label: 'no' }, { from: 'J', to: 'answer Text' }] };
  const drawn = drawing(parts, (text) => said[text] ?? assert.fail(text), (href) => (href === 'why/' ? href : `../${href}`));
  assert.deepEqual(drawn, { direction: 'FLOW', nodes: [
    { id: 'J', label: 'úloha\nsmí vysílat', about: 'smí vysílat', href: 'why/' }, { id: 'engine', label: 'Jedno jádro', about: 'Jedna politika.', href: '../docs/?a=1' },
    { id: 'scan.plan', label: 'scan.plan', group: 'scan' }, { id: 'answer Text', label: 'Text' }], edges: [{ from: 'J', to: 'engine', label: 'ne' }, { from: 'J', to: 'answer Text' }] });
  const flow = `<script type="application/json" x-ref="parts">${JSON.stringify({ nodes: [{ id: 'a', label: 'Why', href: 'docs/' }], edges: [] })}</script>`;
  const { made, faults, contract } = czech({ pages: [pages[0], { ...pages[1], html: page(`<p>Why</p>${flow}`, '../') }, pages[2], { route: 'graph/', kind: 'simulator', title: 'Why', lead: 'Reasons', html: page('', '../') }], graph: parts, more: Object.entries(said) });
  assert.deepEqual(faults, []);
  assert.match(serialize(made[1].document), /"label":"Proč","href":"\.\.\/docs\/"/);
  assert.equal(contract.nodes[1].label, 'Jedno jádro');
});

test('a card is drawn once for each picture, and a broken file is drawn again', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'cards-'));
  const asked = join(dir, 'asked');
  const png = Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), Buffer.alloc(8), Buffer.from([0, 0, 4, 176, 0, 0, 2, 118])]);
  writeFileSync(join(dir, 'png'), png);
  const renderer = join(dir, 'renderer');
  writeFileSync(renderer, `#!/bin/sh\n[ "$1" = --version ] && exec echo 1\necho x >> '${asked}'\ncat > /dev/null\ncat '${dir}/png'\n`, { mode: 0o755 });
  const draw = cached(join(dir, 'kept'), renderer);
  const times = () => readFileSync(asked, 'utf8').length / 2;
  assert.deepEqual([await draw('<svg/>', 'a'), await draw('<svg/>', 'a')], [png, png]);
  assert.equal(times(), 1);
  await draw('<svg id="b"/>', 'b');
  assert.equal(times(), 2, 'another picture');
  for (const file of readdirSync(join(dir, 'kept'))) writeFileSync(join(dir, 'kept', file), 'no picture');
  assert.deepEqual(await draw('<svg/>', 'a'), png);
  assert.equal(times(), 3);
  writeFileSync(join(dir, 'png'), 'no picture');
  await assert.rejects(draw('<svg id="c"/>', 'c'), /refused the card 'c' \(exit 0\)/);
  rmSync(dir, { recursive: true });
});

test('the catalogues of the site can be read, and none has a fault', () => {
  const all = languages();
  assert.ok(all.length > 0);
  for (const { id, name, short, pending, words: { faults } } of all) {
    assert.ok(name && short && Array.isArray(pending), id);
    assert.deepEqual(faults, [], id);
  }
});

test('a name from the data needs no translation, and an entry for one is refused', () => {
  const contract = { operations: [{ id: 'scan.run', http: 'POST /api/v1/scans/run', mcp: 'masscan_scan_run', cli: 'masscand scan run', graphql: null }], options: [{ name: 'rate', aliases: ['max-rate'] }, { name: 'ports' }], switches: [{ name: 'allow' }] };
  const called = names(contract, [{ tests: [{ name: 'two of 3 doors are closed', file: 'tests/web/a.test.mjs' }], coverage: [{ file: 'web/site/b.mjs' }] }], ['tests.json']);
  for (const name of ['scan.run', 'operations/scan.run/', 'POST /api/v1/scans/run', '--max-rate', '--ports', '--allow', 'a.test.mjs', 'b.mjs', 'tests.json', 'two of <n1/> doors are closed']) assert.ok(called.has(name), name);
  const own = [...pages.slice(0, 1), { ...pages[1], title: 'scan.run', html: page('<p>Why</p><p>two of 3 doors are closed</p><p>--allow</p>', '../') }];
  const told = (more) => speak({ id: 'cs', pending: [], words: words(more) }, own, { client: [], names: called });
  assert.deepEqual(told().faults, []);
  assert.match(serialize(told().made[1].document), /two of 3 doors are closed/);
  assert.equal(told().search[0].title, 'scan.run');
  assert.ok(told([['--allow', '--allow']]).faults.some((fault) => /"--allow" is a name and needs no entry/.test(fault)));
});

test('the rows of the charts speak the language, lead to its pages, and keep their numbers', () => {
  const tree = { groups: [{ name: 'Suite', says: '1 file', children: [{ name: 'a.rs', value: 3, says: 'all of it', href: 'coverage/' }] }] };
  const flow = { nodes: [{ name: 'Suite' }, { name: 'refused', kind: 'none' }], links: [{ source: 'Suite', target: 'refused', value: 2 }] };
  const costs = { across: ['HTTP'], down: ['scan.run'], cells: [{ value: [0, 0, 1.5, 0.2], href: 'operations/scan.run/' }] };
  const made = charted({ options: tree, coverage: tree, costs, flow }, (text) => `cs ${text}`, (href) => `../${href}`);
  assert.deepEqual(made.options, { groups: [{ name: 'cs Suite', says: 'cs 1 file', children: [{ name: 'a.rs', value: 3, says: 'cs all of it', href: '../coverage/' }] }] });
  assert.deepEqual(made.coverage, made.options);
  assert.deepEqual(made.flow, { nodes: [{ name: 'cs Suite' }, { name: 'cs refused', kind: 'none' }], links: [{ source: 'cs Suite', target: 'cs refused', value: 2 }] });
  assert.deepEqual(made.costs, { ...costs, cells: [{ value: [0, 0, 1.5, 0.2], href: '../operations/scan.run/' }] });
});

test('a very short time keeps its digits', () => {
  assert.equal(time(1e-7), '0.0001 milliseconds');
  assert.equal(time(90), '1.5 minutes');
});
