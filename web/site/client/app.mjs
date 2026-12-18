// The behaviour of the site. Every page is complete without it; this adds search, charts a reader
// can query, the graph, the simulation, and the theme. A library loads when its figure comes near.
import Alpine from 'alpinejs';
import { boot } from '../kit/ui/theme.mjs';

const { root } = document.documentElement.dataset;
const dark = () => document.documentElement.classList.contains('dark');
const data = async (name) => (await fetch(`${root}data/${name}`)).json();
const near = (el, run) => new IntersectionObserver((seen, watch) => {
  if (seen.some((s) => s.isIntersecting)) { watch.disconnect(); run(); }
}, { rootMargin: '300px' }).observe(el);

/** A choice the reader makes is in the address, so it can be shared. */
const query = {
  get: (name, other) => new URLSearchParams(location.search).get(name) ?? other,
  set(name, value) {
    const now = new URL(location.href);
    if (value === '' || value === null) now.searchParams.delete(name); else now.searchParams.set(name, value);
    history.replaceState(null, '', now);
  },
};

/** What every figure can do: fill the screen, by button, Escape and address, and follow the theme. */
const frame = {
  full: false,
  start(draw) {
    near(this.$root, async () => {
      await draw();
      this.$root.dataset.ready = '';
      document.addEventListener('dark-mode', draw);
      if (query.get('full') === this.$root.id) this.toggle();
    });
  },
  toggle() {
    this.full = !this.full;
    query.set('full', this.full ? this.$root.id : null);
    document.documentElement.classList.toggle('overflow-hidden', this.full);
    // The page behind a full screen cannot be reached by keyboard.
    for (let el = this.$root; el !== document.body; el = el.parentElement) {
      for (const other of el.parentElement.children) if (other !== el) other.inert = this.full;
    }
    this.$nextTick(() => this.sized?.());
  },
};

Alpine.data('copy', () => ({
  done: false,
  async copy() {
    await navigator.clipboard.writeText(this.$refs.text.textContent);
    this.done = true;
    setTimeout(() => { this.done = false; }, 1500);
  },
}));

Alpine.data('filter', () => ({
  want: query.get('filter', ''),
  init() { this.$watch('want', (want) => query.set('filter', want)); },
  fits(row) { return row.textContent.toLowerCase().includes(this.want.toLowerCase()); },
}));

Alpine.data('search', () => ({
  root, all: [], want: query.get('q', ''),
  async init() { this.$watch('want', (want) => query.set('q', want)); this.all = await data('search.json'); },
  get found() {
    const words = this.want.toLowerCase().split(/\s+/).filter(Boolean);
    const rank = (p) => words.filter((w) => p.title.toLowerCase().includes(w)).length;
    return words.length ? this.all.filter((p) => words.every((w) => `${p.title} ${p.lead} ${p.route}`.toLowerCase().includes(w))).sort((a, b) => rank(b) - rank(a)) : [];
  },
  get hits() { return this.found.slice(0, 30); },
  get says() { return this.want ? `${this.found.length} of ${this.all.length} pages` : `${this.all.length} pages to search`; },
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

Alpine.data('diagram', () => ({
  ...frame,
  init() {
    this.start(async () => {
      const { default: mermaid } = await import('mermaid');
      mermaid.initialize({ startOnLoad: false, theme: dark() ? 'dark' : 'neutral', fontFamily: 'inherit', flowchart: { htmlLabels: true } });
      const { svg } = await mermaid.render(`${this.$root.id}-drawing`, this.$refs.text.textContent);
      this.$refs.box.innerHTML = svg;
    });
  },
}));

Alpine.data('graph', () => ({
  ...frame, root, chosen: null, group: query.get('group', 'scan'), drawn: null,
  init() {
    this.start(async () => {
      if (!this.drawn) {
        const [{ open }, contract] = await Promise.all([import('./graph.mjs'), data('graph.json')]);
        this.drawn = Object.assign(open(this.$refs.box, contract, `${root}assets/elk-worker.js`, (node) => { this.chosen = node; }), { __v_skip: true });
        this.$watch('group', (group) => { query.set('group', group); this.drawn.draw(group); });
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
}));

const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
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

boot(Alpine, window);

const tool = document.getElementById('tool');
if (tool) import('./tools.mjs').then(({ open }) => open(tool, root, dark));
