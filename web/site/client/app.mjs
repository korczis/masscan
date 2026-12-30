// The behaviour of the site. Every page is complete without it; this adds search, tables and charts
// a reader can query, the graph, the simulations, the player and the theme. A library loads when
// its figure comes near.
import Alpine from 'alpinejs';
import { boot } from '../kit/ui/theme.mjs';
import { alone, listens, usual as ours } from '../calls.mjs';
import { clients } from '../clients.mjs';
import { dark, data, files, frame, lang, query, root, still } from './address.mjs';
import { address, judge, time } from './judge.mjs';
import { model } from './job.mjs';
import { player } from './player.mjs';
import { say } from './say.mjs';
import { grid } from './table.mjs';

const go = (href) => { location.href = root + href; };
const kept = (name) => JSON.parse(localStorage.getItem(name) ?? '[]');
const copied = (self, text) => {
  self.done = true;
  setTimeout(() => { self.done = false; }, 2000);
  return navigator.clipboard.writeText(text);
};

Alpine.magic('say', () => say);
// The same page in another language, as it is shown now: with its filters, its figure and its place.
for (const link of document.querySelectorAll('[data-language]')) { const { href } = link; link.addEventListener('click', () => { link.href = href + location.search + location.hash; }); }

Alpine.data('copy', () => ({ done: false, copy() { return copied(this, this.$refs.text.textContent); } }));

/** Which surface the calls are shown for, on this page and the next. Flowbite's tabs do the showing. */
Alpine.data('choice', () => ({
  chosen: '',
  init() {
    const said = localStorage.getItem('surface');
    this.chosen = this.tabs.some((tab) => tab.dataset.name === said) ? said : this.tabs[0].dataset.name;
    if (document.readyState === 'complete') this.show(); else addEventListener('load', () => this.show());
  },
  get tabs() { return [...this.$root.querySelectorAll('[role=tab]')]; },
  show() { this.tabs.find((tab) => tab.dataset.name === this.chosen).click(); },
  keep(name) { this.chosen = name; localStorage.setItem('surface', name); },
}));

/** Where the reader's own server listens. Every command of the site names it, on this page and the next. */
const remembered = localStorage.getItem('server') ?? '';
Alpine.store('server', { address: listens(remembered) ? remembered : ours });
Alpine.data('server', () => ({
  said: '',
  init() {
    this.said = this.$store.server.address;
    this.$watch('said', () => { if (this.fits) { this.$store.server.address = this.said; localStorage.setItem('server', this.said); } });
  },
  get fits() { return listens(this.said); },
}));

Alpine.data('grid', grid);

/** Words as a reader may type them: without capitals, accents or háčky. */
const folded = (text) => text.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '');

/** The search page keeps the words in its address; the dialog waits until it is opened. */
Alpine.data('search', (page) => ({
  root, all: [], want: page ? query.get('q', '') : '',
  init() { if (page) { this.$watch('want', (want) => query.set('q', want)); this.load(); } },
  async load() {
    if (!this.all.length) this.all = await data(lang === 'en' ? 'search.json' : `search.${lang}.json`);
    this.$nextTick(() => this.$refs.words.focus());
  },
  get found() {
    const words = folded(this.want).split(/\s+/).filter(Boolean);
    const rank = (p) => words.filter((w) => folded(p.title).includes(w)).length;
    return words.length ? this.all.filter((p) => words.every((w) => folded(`${p.title} ${p.lead} ${p.route} ${p.also ?? ''}`).includes(w))).sort((a, b) => rank(b) - rank(a)) : [];
  },
  get hits() { return this.found.slice(0, 30); },
  get says() { return this.want ? say('{1} of {2} pages', this.found.length, this.all.length) : say('{1} pages to search', this.all.length); },
}));

Alpine.data('steps', () => ({
  done: kept('masscan-steps'),
  tick(id) {
    this.done = this.done.includes(id) ? this.done.filter((d) => d !== id) : [...this.done, id];
    localStorage.setItem('masscan-steps', JSON.stringify(this.done));
  },
}));

Alpine.data('chart', (name) => ({
  ...frame,
  init() {
    let chart;
    const load = async () => {
      const [{ show }, matrix, bench] = await Promise.all([import('./charts.mjs'), data('matrix.json'), data('benchmarks.json')]);
      this.$refs.box.replaceChildren();
      chart = show(this.$refs.box, name, matrix, bench);
    };
    this.start(async () => { if (!chart) await load(); chart.paint(dark()); });
  },
}));

Alpine.data('map', (name, kind) => ({
  ...frame,
  init() {
    let chart;
    let rows;
    this.start(async () => {
      if (!chart) {
        const [{ map }, all] = await Promise.all([import('./maps.mjs'), data('maps.json')]);
        rows = all[name];
        this.$refs.box.replaceChildren();
        chart = map(this.$refs.box, kind, go);
      }
      chart.show(rows, dark());
    });
  },
}));

/** The contract, or a flow chart of a document: the same component over other nodes and edges. */
const canvas = (nodes, group) => ({
  ...frame, root, chosen: null, group, drawn: null,
  init() {
    this.start(async () => {
      if (!this.drawn) {
        const [{ open }, parts] = await Promise.all([import('./graph.mjs'), nodes.call(this)]);
        this.drawn = Object.assign(open(this.$refs.box, parts, `${files}assets/elk-worker.js`, (node) => { this.chosen = node; }), { __v_skip: true });
        this.$watch('group', (chosen) => { query.set('group', chosen); this.drawn.draw(chosen); });
      }
      this.drawn.paint();
      await this.drawn.draw(this.group);
    });
  },
  sized() { this.drawn.draw(this.group); },
  zoom(by) { this.drawn.zoom(by); },
  fit() { this.drawn.fit(); },
  key(event) { this.drawn.key(event); },
  wheel(event) { this.drawn.wheel(event, this.full); },
  drag(event) { this.drawn.drag(event); },
  touch(event) { this.drawn.touch(event, this.full); },
});
Alpine.data('graph', () => canvas(() => data(lang === 'en' ? 'graph.json' : `graph.${lang}.json`), query.get('group', 'scan')));
Alpine.data('flow', () => canvas(function () { return JSON.parse(this.$refs.parts.textContent); }, ''));

Alpine.data('order', () => ({
  ...frame, bits: Number(query.get('addresses', 5)), ports: Number(query.get('ports', 16)), seed: Number(query.get('seed', 1)), speed: 60, plain: false, playing: !still, says: '', sim: null,
  init() {
    this.start(async () => {
      if (!this.sim) {
        const { simulate } = await import('./probes.mjs');
        this.sim = Object.assign(simulate(this.$refs.box, this), { __v_skip: true });
        this.$watch('[bits, ports, seed, plain]', () => { for (const [name, value] of [['addresses', this.bits], ['ports', this.ports], ['seed', this.seed]]) query.set(name, value); this.sim.again(); });
      }
      this.sim.paint();
    });
  },
  sized() { this.sim.resize(); },
  step() { this.playing = false; this.sim.step(); },
  again() { this.sim.again(); },
}));

/** A plan under an operator's limits, judged while the reader types. */
const asked = { targets: '10.20.0.0/24', ports: '80,443', rate: 500, retries: 0, allow: '10.20.0.0/24', maxRate: 1000, maxPackets: 10_000_000 };
Alpine.data('plan', () => ({
  ...frame, offline: false, chart: null,
  ...Object.fromEntries(Object.entries(asked).map(([name, usual]) => [name, typeof usual === 'number' ? Number(query.get(name, usual)) : query.get(name, usual)])),
  init() {
    this.start(async () => {
      if (!this.chart) {
        const { map } = await import('./maps.mjs');
        this.chart = Object.assign(map(this.$refs.box, 'rates', go), { __v_skip: true });
        this.$watch(Object.keys(asked).join(' + "\\n" + '), () => { for (const [name, usual] of Object.entries(asked)) query.set(name, this[name] === usual ? null : this[name]); this.paint(); });
      }
      this.paint();
    });
  },
  paint() { const { probes } = this.said; if (probes) this.chart.show({ probes, rate: this.rate, maxRate: this.maxRate }, dark()); },
  get said() {
    try {
      if (!(this.rate > 0)) throw new Error(say('the rate must be above 0'));
      return judge(this, this);
    } catch ({ message }) { return { fault: message }; }
  },
  get facts() {
    const { ranges, addresses, probes, seconds } = this.said;
    return ranges ? [[say('Addresses'), addresses.toLocaleString(lang)], [say('Probes'), probes.toLocaleString(lang)], [say('Least time'), time(seconds)]] : [];
  },
  get outside() { return (this.said.outside ?? []).map((ends) => say('{1} to {2}', ...ends.map(address))).join(', '); },
}));

Alpine.data('job', () => ({
  ...frame, job: model(), playing: false,
  init() {
    this.start(async () => { this.playing = !still; });
    setInterval(() => { if (this.playing) this.step(); }, 350);
  },
  step() { this.job.step(); if (this.job.ended()) this.playing = false; },
  again() { this.job = model(); this.playing = !still; },
  resume() { this.job.resume(); this.playing = !still; },
}));

Alpine.data('player', player);

/** The form for any call. The contract and the words come when the form is near. */
Alpine.data('compose', (first) => ({
  ...frame, tools: [], id: query.get('call', first), input: {}, surface: localStorage.getItem('surface') ?? alone, done: false, parts: null,
  init() {
    this.start(async () => {
      if (this.parts) return;
      const [parts, { tools }] = await Promise.all([import('./compose.mjs'), data('webmcp.json')]);
      this.parts = Object.assign({ ...parts }, { __v_skip: true });
      this.$watch('surface', (name) => localStorage.setItem('surface', name));
      this.tools = tools;
      this.example();
      this.input = this.parts.given(this.tool, query.get('input', '')) ?? this.input;
    });
  },
  get tool() { return this.tools.find((t) => t.route.id === this.id) ?? this.tools[0]; },
  get fields() { return this.tool ? this.parts.fields(this.tool, this.input) : []; },
  get more() { return this.tool ? Object.keys(this.tool.inputSchema.properties ?? {}).filter((name) => !(name in this.input)) : []; },
  get words() { return this.tool ? this.parts.said(this.tool, this.input, this.$store.server.address) : []; },
  called: (name) => (name === alone ? say('Command line') : name),
  get needs() { return this.surface !== alone || Boolean(this.tool && this.parts.needs(this.tool, this.input)); },
  get word() { return this.words.find(([name]) => name === this.surface) ?? ['', '', '']; },
  example() { this.input = JSON.parse(JSON.stringify(this.tool.inputSchema.examples[0])); },
  choose(id) { this.id = id; query.set('call', id); query.set('input', null); this.example(); },
  put(name, text) {
    this.input[name] = this.parts.meant(this.tool.inputSchema.properties[name], text);
    query.set('input', JSON.stringify(this.input));
  },
  add(name) { const [value] = this.tool.inputSchema.properties[name].examples ?? ['']; this.put(name, this.parts.shown(value)); },
  drop(name) { delete this.input[name]; query.set('input', JSON.stringify(this.input)); },
  copy() { return copied(this, this.word[1]); },
}));

/** The configurations of every client, for the reader's own network. */
Alpine.data('setup', (usual, tools) => ({
  ...usual, allow: usual.allow.join(', '), chosen: 'claude-code', done: false,
  get fault() { return /[^\d.,/\s:a-f-]/i.test(this.allow) ? say('Write addresses, CIDR or first-last ranges, with commas between them.') : ''; },
  get files() { return clients({ command: this.command, url: `http://${this.$store.server.address}/mcp`, rate: this.rate, http: this.http, allow: this.fault ? [] : this.allow.split(/[\s,]+/).filter(Boolean) }, tools); },
  get file() { return this.files.find((f) => f.id === this.chosen); },
  copy() { return copied(this, this.file.text); },
}));

// Cmd or Ctrl with K opens the search from any page, as the button in the bar does.
addEventListener('keydown', (event) => {
  if (event.key === 'k' && (event.metaKey || event.ctrlKey)) { event.preventDefault(); document.querySelector('[data-find]').click(); }
});

boot(Alpine, window);
Alpine.effect(() => { const { address } = Alpine.store('server'); for (const name of document.querySelectorAll('[data-server]')) name.textContent = address; });

const tool = document.getElementById('tool');
if (tool) import('./tools.mjs').then(({ open }) => open(tool, files, dark));

// The table of contents says where the reader is: at the last heading that has passed the top, or at
// the last of all when the page has no more to scroll.
const links = [...document.querySelectorAll('[data-toc] a')];
const heads = links.map((link) => document.getElementById(link.hash.slice(1)));
const follow = () => {
  const ended = innerHeight + scrollY >= document.documentElement.scrollHeight - 2;
  const here = ended ? heads.length - 1 : Math.max(0, heads.findLastIndex((head) => head.getBoundingClientRect().top < 160));
  links.forEach((link, i) => link.toggleAttribute('data-here', i === here));
};
if (links.length) { addEventListener('scroll', follow, { passive: true }); follow(); }
