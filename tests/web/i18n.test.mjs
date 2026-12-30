// The pass that turns an English page into one of another language, on pages made for it: what it
// takes for a text, what it puts in its place, and everything a catalogue may get wrong.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { catalogue, orphans, parse, said, serialize, texts, translate } from '../../web/site/i18n.mjs';

const page = (body, head = '') => `<!DOCTYPE html><html lang="en"><head>${head}</head><body>${body}</body></html>`;
const keys = (body, head) => texts(parse(page(body, head))).map((u) => u.key);
const body = (document) => serialize(document).match(/<body>([^]*)<\/body>/)[1];
const put = (html, entries) => {
  const words = catalogue([['test.yaml', entries]]);
  assert.deepEqual(words.faults, []);
  const document = parse(page(html));
  assert.deepEqual(translate(document, words), []);
  assert.deepEqual(orphans(words), []);
  return body(document);
};

test('a text ends where a block does, and what stands in it is a mark', () => {
  assert.deepEqual(keys('<p>Ask <a href="x">the server</a> for <code>--rate</code>.</p><ul><li>One</li><li>Two</li></ul>'),
    ['Ask <t1>the server</t1> for <t2/>.', 'One', 'Two']);
  assert.deepEqual(keys('<div>Before <p>Inside</p> after</div>'), ['Before', 'Inside', 'after']);
});

test('what is wrapped around a text is no part of it', () => {
  assert.deepEqual(keys('<a href="x"><span><svg></svg></span>Features</a> <footer><a href="x"><span>Features</span></a></footer>'), ['Features', 'Features']);
  assert.deepEqual(keys('<button><svg></svg><span>Close</span></button><span>Open</span>'), ['Close', 'Open']);
});

test('an icon beside a text stays where it was, and one between words is a mark', () => {
  assert.deepEqual(keys('<p><svg></svg> Copy <span><svg></svg></span></p><p>From <svg></svg> to</p>'), ['Copy', 'From <t1/> to']);
  assert.equal(put('<p><svg></svg> Copy</p>', [{ en: 'Copy', cs: 'Kopírovat' }]), '<p><svg></svg> Kopírovat</p>');
});

test('code, pictures, scripts, marked words and other languages are no texts', () => {
  assert.deepEqual(keys('<pre>make all</pre><code>make</code><script>let word;</script><style>body {}</style><svg><text>word</text></svg><p translate="no">SYN cookie</p><p lang="cs">Česky</p><p>12 3.5 %</p><!-- word -->'), []);
});

test('what is read out is a text as well: names, pictures, the description of the page', () => {
  assert.deepEqual(keys('<img alt="A drawing"><p>See <a aria-label="The source" href="x">it</a></p><input placeholder="Your address"><table><tr><td data-label="Cost">1</td></tr></table>', '<meta name="description" content="All of it"><meta name="author" content="Some body"><title>Name</title>').sort(),
    ['A drawing', 'All of it', 'Cost', 'Name', 'See <t1>it</t1>', 'The source', 'Your address']);
});

test('a template of the page is read too', () => {
  assert.deepEqual(keys('<template><p>Later <b>then</b></p></template>'), ['Later <t1>then</t1>']);
});

test('a number is a mark, and a version, an address or a name with digits is not', () => {
  assert.deepEqual(keys('<p>149 of 1,490 options since 2026-12-30.</p><p>HTTP/1.1 over IPv4 at 127.0.0.1:8642 with h2 and 3x</p>'),
    ['<n1/> of <n2/> options since <n3/>.', 'HTTP/1.1 over IPv4 at <n1/> with h2 and 3x']);
});

test('a translation may move the marks, and keeps what they stand for', () => {
  assert.equal(put('<p>Ask <a href="x">the server</a> for <code>--rate</code> now.</p>', [{ en: 'Ask <t1>the server</t1> for <t2/> now.', cs: 'O <t2/> teď požádejte <t1>server</t1>.' }]),
    '<p>O <code>--rate</code> teď požádejte <a href="x">server</a>.</p>');
});

test('the space beside a text stays, and so do its neighbours', () => {
  assert.equal(put('<div>Before <p>Inside</p> after</div>', [{ en: 'Before', cs: 'Před' }, { en: 'Inside', cs: 'Uvnitř' }, { en: 'after', cs: 'po' }]), '<div>Před <p>Uvnitř</p> po</div>');
});

test('a number is written as the language does, and a date, a year and an address as they were', () => {
  const nbsp = '\u00a0';
  assert.equal(put('<p>1,490 options, 2.50 ms, 2026 and 2026-12-30.</p>', [{ en: '<n1/> options, <n2/> ms, <n3/> and <n4/>.', cs: '<n1/> voleb, <n2/> ms, <n3/> a <n4/>.' }]),
    `<p>1&nbsp;490 voleb, 2,50 ms, 2026 a 2026-12-30.</p>`.replace(nbsp, '&nbsp;'));
});

test('the number chooses the form', () => {
  const forms = [{ en: '<n1/> options', cs: { one: '<n1/> volba', few: '<n1/> volby', many: '<n1/> volby', other: '<n1/> voleb' } }];
  for (const [n, word] of [['1', '1 volba'], ['3', '3 volby'], ['1.5', '1,5 volby'], ['149', '149 voleb']]) assert.equal(put(`<p>${n} options</p>`, forms), `<p>${word}</p>`);
});

test('a version and the number of a heading are no quantity and stay as they are', () => {
  const cs = (en, said) => [{ en, cs: said }];
  assert.equal(put('<p>OpenAPI 3.1, in 2.5 ms</p>', cs('OpenAPI <n1/>, in <n2/> ms', 'OpenAPI <n1/> za <n2/> ms')), '<p>OpenAPI 3.1 za 2,5 ms</p>');
  assert.equal(put('<h2>2.1 Closed contract</h2>', cs('<n1/> Closed contract', '<n1/> Uzavřený kontrakt')), '<h2>2.1 Uzavřený kontrakt</h2>');
  assert.equal(put('<p>Rust 1.100 or newer</p>', cs('Rust <n1/> or newer', { one: 'Rust <n1/> nebo novější', few: 'Rust <n1/> nebo novější', many: 'Rust <n1/> nebo novější', other: 'Rust <n1/> nebo novější' })), '<p>Rust 1.100 nebo novější</p>');
});

test('one of a thing is found under many of it, and has no entry of its own', () => {
  const forms = [{ en: '<n1/> switches', cs: { one: '<n1/> přepínač', few: '<n1/> přepínače', many: '<n1/> přepínače', other: '<n1/> přepínačů' } }, { en: '<n1/> minutes to read', cs: 'Doba čtení: <n1/> min' }];
  assert.equal(put('<p>1 switch</p><p>1 minute to read</p>', forms), '<p>1 přepínač</p><p>Doba čtení: 1 min</p>');
  assert.deepEqual(catalogue([['cs/x.yaml', [...forms, { en: '<n1/> switch', cs: '<n1/> přepínač' }]]]).faults, ['cs/x.yaml: "<n1/> switch" is found under "<n1/> switches" and needs no entry']);
});

test('an attribute is translated, with its numbers', () => {
  assert.equal(put('<img alt="A drawing of 1,000 probes">', [{ en: 'A drawing of <n1/> probes', cs: 'Kresba <n1/> sond' }]), '<img alt="Kresba 1&nbsp;000 sond">');
});

test('a text without a translation is a finding, with the entry it probably was', () => {
  const words = catalogue([['test.yaml', [{ en: 'The server refuses a wide scan', cs: 'Server široký sken odmítne' }]]]);
  assert.deepEqual(translate(parse(page('<p>The server refuses a wide scan now</p><p>Other</p>')), words), [
    'no translation of "The server refuses a wide scan now"; it was "The server refuses a wide scan"', 'no translation of "Other"']);
  assert.deepEqual(orphans(words), ['test.yaml: no page says "The server refuses a wide scan"']);
});

test('a catalogue that is wrong is refused, for each reason', () => {
  const wrong = (...entries) => catalogue([['a.yaml', entries]]).faults;
  assert.deepEqual(wrong({ en: 'One', cs: '' }), ['a.yaml: no translation of "One"']);
  assert.deepEqual(wrong({ en: 'One' }), ['a.yaml: no translation of "One"']);
  assert.deepEqual(wrong({ en: 'One', cs: {} }), ['a.yaml: no translation of "One"']);
  assert.deepEqual(wrong({ en: 'Swagger', cs: 'Swagger' }), ['a.yaml: "Swagger" is the same in both languages and does not say so']);
  assert.deepEqual(wrong({ en: 'Swagger', cs: 'Swagger', same: true }), []);
  assert.deepEqual(wrong({ en: 'See <t1>it</t1>', cs: 'Viz to' }), ['a.yaml: "Viz to" has other marks than "See <t1>it</t1>"']);
  assert.deepEqual(wrong({ en: '<t1>a</t1> and <t2>b</t2>', cs: '<t1>a <t2>i</t1> b</t2>' }), ['a.yaml: "<t1>a <t2>i</t1> b</t2>" closes t1 where it is not open']);
  assert.deepEqual(wrong({ en: '<n1/> options', cs: { one: '<n1/> volba', other: '<n1/> voleb' } }), ['a.yaml: "<n1/> options" lacks the form few, many']);
  assert.deepEqual(wrong({ en: 'Options', cs: { one: 'a', few: 'b', many: 'c', other: 'd' } }), ['a.yaml: "Options" has forms and no number']);
  assert.deepEqual(catalogue([['a.yaml', [{ en: 'One', cs: 'Jedna' }]], ['b.yaml', [{ en: 'One', cs: 'Jeden' }]]]).faults, ['b.yaml: "One" is translated in a.yaml already']);
});

test('what a page tells a search engine is said as the page says it, and the name of the site stays in a title', () => {
  const ld = '<script type="application/ld+json">{"@type":"FAQPage","mainEntity":[{"name":"Why?","acceptedAnswer":{"text":"Because \\u003cb>.","url":"Why?"}}]}</script>';
  const document = parse(page(ld, '<title>Why? - masscan, derived</title>'));
  assert.deepEqual(translate(document, catalogue([['a.yaml', [{ en: 'Why?', cs: 'Proč?' }, { en: 'Because <b>.', cs: 'Protože <b>.' }]]])), []);
  const html = serialize(document);
  assert.match(html, /<title>Proč\? - masscan, derived<\/title>/);
  const [, said] = html.match(/ld\+json">(.*?)<\/script>/);
  assert.deepEqual(JSON.parse(said).mainEntity, [{ name: 'Proč?', acceptedAnswer: { text: 'Protože <b>.', url: 'Why?' } }]);
  assert.ok(!said.includes('<'));
});

test('one text on its own has a translation, is no text, or is missing', () => {
  const known = catalogue([['a.yaml', [{ en: 'Plan', cs: 'Plán' }, { en: '<n1/> of <n2/>', cs: '<n1/> z <n2/>' }]]]);
  assert.deepEqual(['Plan', '3 of 1,500', '<n1/> of <n2/>', '...', 'None'].map((text) => said(known, text)), ['Plán', '3 z 1\u00a0500', '<n1/> z <n2/>', '...', undefined]);
});
