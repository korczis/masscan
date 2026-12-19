// The pictures of the README that are not charts: the banner, the recorded session as a terminal, and
// the map of who reaches the network. GitHub runs no script in Markdown, so what the site plays live
// is written here as SVG that moves by itself, from the same data. Whoever asked their system for
// less motion sees the last frame, and so does a program that does not animate SVG.
//
// Everything is a function of its input: no clock, no random number, no measured font. That is what
// lets `node web/docs.mjs --check` refuse a stale picture on any machine.
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const hljs = require('highlight.js');
const ELK = require('elkjs/lib/elk.bundled.js');

export const WIDTH = 880;
const sans = "system-ui, -apple-system, 'Segoe UI', Helvetica, Arial, sans-serif";
const mono = "ui-monospace, 'SF Mono', Menlo, Consolas, 'DejaVu Sans Mono', monospace";
const round = (n) => Math.round(n * 100) / 100;
const escapes = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' };
const esc = (text) => text.replace(/[&<>"]/g, (c) => escapes[c]);
const svg = (height, label, style, body) => `<svg xmlns="http://www.w3.org/2000/svg" width="${WIDTH}" height="${height}" viewBox="0 0 ${WIDTH} ${height}" role="img" aria-label="${esc(label)}">
<style>${style}</style>
${body}
</svg>
`;

// The terminal --------------------------------------------------------------------------------------

const paints = {
  text: '#e6edf3', soft: '#8b949e', prompt: '#3fb950', you: '#ffa657', claude: '#d2a8ff', call: '#58a6ff', scene: '#6e7681',
  attr: '#7ee787', string: '#a5d6ff', number: '#79c0ff', built_in: '#d2a8ff', title: '#d2a8ff', literal: '#79c0ff', punctuation: '#8b949e',
  yes: '#3fb950', no: '#ff7b72',
};

/** What highlight.js makes of a text, as [text, kind]; a kind without a colour is plain text. */
export function tokens(text, language) {
  const said = { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#x27;': "'" };
  const open = [];
  const out = [];
  for (const [, begins, ends, words] of hljs.highlight(text, { language }).value.matchAll(/<span class="hljs-(\w+)[^>]*">|(<\/span>)|([^<]+)/g)) {
    if (begins) open.push(begins);
    else if (ends) open.pop();
    else {
      const plain = words.replace(/&(?:amp|lt|gt|quot|#x27);/g, (e) => said[e]);
      const kind = { true: 'yes', false: 'no' }[plain] ?? open.findLast((k) => paints[k]) ?? 'text';
      out.push([plain, kind]);
    }
  }
  return out;
}

/** Breaks [text, kind] parts into lines of at most `cols` characters, at a space where there is one. */
export function wrap(parts, cols, indent = 0) {
  // A word ends with a space and may have several colours: `80,` is a number and a comma.
  const words = [[]];
  for (const [text, kind] of parts) {
    for (const piece of text.split(/(?<= )/)) {
      words.at(-1).push([piece, kind]);
      if (piece.endsWith(' ')) words.push([]);
    }
  }
  const lines = [[]];
  let used = 0;
  const next = () => { lines.push([[' '.repeat(indent), 'text']]); used = indent; };
  for (const word of words) {
    if (used > indent && used + word.map(([text]) => text).join('').trimEnd().length > cols) next();
    for (let [text, kind] of word) {
      while (text.trimEnd().length > cols - used) {
        lines.at(-1).push([text.slice(0, cols - used), kind]);
        text = text.slice(cols - used);
        next();
      }
      lines.at(-1).push([text, kind]);
      used += text.length;
    }
  }
  return lines;
}

/** The answer of a program on as few lines as it needs; JSON keeps no line break inside a string. */
const flat = (json) => json.replace(/\n\s*/g, ' ');
const speak = {
  shell: (text, cols) => ({ typed: true, lines: wrap([['❯ ', 'prompt'], ...tokens(text, 'bash')], cols, 2) }),
  you: (text, cols) => ({ typed: true, lines: wrap([['> ', 'you'], [text, 'text']], cols, 2) }),
  output: (text, cols) => ({ lines: (text.startsWith('{') ? [flat(text)] : text.split('\n')).flatMap((line) => wrap(line.startsWith('{') ? tokens(line, 'json') : [[line, 'soft']], cols, 2)) }),
  claude: (text, cols) => ({ lines: wrap([['● ', 'claude'], [text, 'text']], cols, 2) }),
  call: (text, cols) => ({ lines: wrap([['● ', 'call'], ...tokens(text, 'javascript')], cols, 2) }),
  answer: (text, cols) => ({ lines: wrap([['  └ ', 'soft'], ...tokens(flat(text), 'json')], cols, 4) }),
};
/** Seconds: a word typed, a line printed, the pause after a step, the last frame. */
const pace = { word: 0.09, line: 0.07, after: { shell: 0.5, you: 0.7, output: 1.2, claude: 1.8, call: 0.6, answer: 1.6 }, hold: 6 };

/** The session as rows of words, each word with the second it appears at, and how long it all takes. */
export function script({ scenes }, cols) {
  const rows = [];
  let now = 0;
  const empty = () => rows.push({ at: now, words: [] });
  for (const { title, about, steps } of scenes) {
    if (rows.length) empty();
    for (const line of wrap([[`# ${title}. ${about}`, 'scene']], cols, 2)) rows.push({ at: now, words: line.map(([text, kind]) => ({ text, kind, at: now })) });
    now += 0.8;
    for (const { who, text } of steps) {
      if (who === 'you' || who === 'claude' || who === 'call') empty();
      const { typed, lines } = speak[who](text, cols);
      for (const line of lines) {
        rows.push({ at: now, words: line.map(([words, kind]) => { if (typed) now += pace.word; return { text: words, kind, at: now }; }) });
        if (!typed) now += pace.line;
      }
      now += pace.after[who];
    }
  }
  empty();
  rows.push({ at: now, words: [{ text: '❯ ', kind: 'prompt', at: now }] });
  return { rows, seconds: now + pace.hold };
}

/** A window of macOS that plays the session and begins again. `size` is the size of its letters. */
export function terminal(demo, { size = 14, shown = 22 } = {}) {
  const [edge, pad, bar, step, letter] = [12, 18, 40, Math.round(size * 1.5), size * 0.602];
  const cols = Math.floor((WIDTH - 2 * (edge + pad)) / letter);
  const { rows, seconds } = script(demo, cols);
  const inside = shown * step + 2 * pad;
  const height = edge * 2 + bar + inside;
  const percent = (at) => `${round((at / seconds) * 100)}%`;
  const times = [...new Set(rows.flatMap((row) => row.words.map((w) => w.at)))].sort((a, b) => a - b);
  const name = new Map(times.map((at, i) => [at, `t${i}`]));
  // The rows move up by one whenever a row begins below the last one that fits.
  const scrolled = rows.slice(shown).map(({ at }, i) => [at, -(i + 1) * step]);
  const last = scrolled.at(-1)?.[1] ?? 0;
  const style = `
text{font:${size}px ${mono};white-space:pre}
${Object.entries(paints).map(([kind, colour]) => `.${kind}{fill:${colour}}`).join('')}
.rows{transform:translateY(${last}px)}
@media (prefers-reduced-motion:no-preference){
.rows{animation:up ${round(seconds)}s step-end infinite}
.cursor{animation:blink 1s step-end infinite}
@keyframes up{0%{transform:translateY(0)}${scrolled.map(([at, y]) => `${percent(at)}{transform:translateY(${y}px)}`).join('')}100%{transform:translateY(${last}px)}}
@keyframes blink{50%{opacity:0}}
${times.map((at) => `.${name.get(at)}{animation:${name.get(at)} ${round(seconds)}s step-end infinite}@keyframes ${name.get(at)}{0%{opacity:0}${percent(at)}{opacity:1}}`).join('\n')}
}`;
  // A word is an element of its own, because only elements can appear one after another.
  const drawn = rows.map(({ words }, y) => {
    let x = 0;
    return words.map(({ text, kind, at }) => {
      const here = x;
      x += text.length;
      return text.trim() ? `<text class="${kind} ${name.get(at)}" x="${round(here * letter)}" y="${(y + 1) * step - Math.round(size * 0.4)}">${esc(text.trimEnd())}</text>` : '';
    }).join('');
  }).filter(Boolean).join('\n');
  const { at } = rows.at(-1);
  const lights = ['#ff5f57', '#febc2e', '#28c840'].map((colour, i) => `<circle cx="${edge + 22 + i * 20}" cy="${edge + bar / 2}" r="6" fill="${colour}"/>`).join('');
  return svg(height, `${demo.title}. ${demo.about}`, style, `<defs>
<clipPath id="inside"><rect x="${edge}" y="${edge + bar}" width="${WIDTH - 2 * edge}" height="${inside}"/></clipPath>
<filter id="shadow" x="-5%" y="-5%" width="110%" height="112%"><feDropShadow dx="0" dy="3" stdDeviation="5" flood-color="#000" flood-opacity=".35"/></filter>
</defs>
<rect x="${edge}" y="${edge}" width="${WIDTH - 2 * edge}" height="${bar + inside}" rx="12" fill="#0d1117" stroke="#30363d" filter="url(#shadow)"/>
<path d="M${edge} ${edge + bar}V${edge + 12}a12 12 0 0 1 12-12H${WIDTH - edge - 12}a12 12 0 0 1 12 12V${edge + bar}z" fill="#21262d"/>
${lights}
<text class="soft" x="${WIDTH / 2}" y="${edge + bar / 2 + 5}" text-anchor="middle" style="font:600 13px ${sans}">masscan in Claude Code</text>
<g clip-path="url(#inside)"><g transform="translate(${edge + pad} ${edge + bar + pad})"><g class="rows">
${drawn}
<g class="${name.get(at)}"><rect class="cursor" x="${round(2 * letter)}" y="${(rows.length - 1) * step + Math.round(size * 0.2)}" width="${round(letter)}" height="${Math.round(size * 1.15)}" fill="#e6edf3"/></g>
</g></g></g>`);
}

// The banner ----------------------------------------------------------------------------------------

const skies = {
  dark: { from: '#0b1020', to: '#12265c', ink: '#ffffff', soft: '#b6c2dd', dot: '#6ea8ff', hit: '#ffffff', line: '#26365f', pill: '#16244a' },
  light: { from: '#ffffff', to: '#dbe8ff', ink: '#0f172a', soft: '#475569', dot: '#1c64f2', hit: '#f47230', line: '#c7d7f5', pill: '#eef4ff' },
};
const field = { wide: 42, high: 13, step: 20, waves: 26, seconds: 9 };

/**
 * The name, over a field of probes. A column is an address, a row is a port, and the dots light up in
 * the order masscan would send: `order` is its own permutation, a function from a number to a place.
 */
export function banner({ order, icon, words, facts }, mode) {
  const c = skies[mode];
  const { wide, high, step, waves, seconds } = field;
  const total = wide * high;
  const paths = Array.from({ length: waves }, () => '');
  for (let i = 0; i < total; i += 1) {
    const at = order(i);
    paths[Math.floor((i / total) * waves)] += `M${(at % wide) * step + 30} ${Math.floor(at / wide) * step + 20}h0`;
  }
  let x = 48;
  const pills = facts.map((fact) => {
    const width = Math.round(fact.length * 7.4) + 26;
    const here = x;
    x += width + 10;
    return `<rect x="${here}" y="206" width="${width}" height="30" rx="15" fill="${c.pill}" stroke="${c.line}"/><text x="${here + width / 2}" y="226" text-anchor="middle" font-size="13.5" font-weight="600" fill="${c.ink}">${esc(fact)}</text>`;
  }).join('');
  const style = `
text{font-family:${sans}}
.wave{stroke:${c.dot};stroke-width:5;stroke-linecap:round;fill:none}
${paths.map((_, i) => `.w${i}{opacity:${round(0.75 - (i / waves) * 0.6)}}`).join('')}
@media (prefers-reduced-motion:no-preference){
.wave{animation:probe ${seconds}s linear infinite}
${paths.map((_, i) => `.w${i}{animation-delay:${round((i / waves) * seconds - seconds)}s}`).join('')}
@keyframes probe{0%{opacity:1;stroke:${c.hit};stroke-width:8}6%{opacity:.85;stroke:${c.dot};stroke-width:5}70%{opacity:.2}100%{opacity:.12}}
}`;
  return svg(280, `${words.name}: ${words.line}`, style, `<defs>
<linearGradient id="sky" x2="1" y2="1"><stop stop-color="${c.from}"/><stop offset="1" stop-color="${c.to}"/></linearGradient>
<linearGradient id="fade"><stop offset=".5" stop-color="#000"/><stop offset=".85" stop-color="#fff"/></linearGradient>
<mask id="right"><rect width="${WIDTH}" height="280" fill="url(#fade)"/></mask>
<clipPath id="card"><rect width="${WIDTH}" height="280" rx="16"/></clipPath>
</defs>
<g clip-path="url(#card)"><rect width="${WIDTH}" height="280" fill="url(#sky)"/>
<g mask="url(#right)">${paths.map((d, i) => `<path class="wave w${i}" d="${d}"/>`).join('')}</g></g>
<rect x=".5" y=".5" width="${WIDTH - 1}" height="279" rx="16" fill="none" stroke="${c.line}"/>
<svg x="48" y="44" width="56" height="56" viewBox="0 0 32 32">${icon}</svg>
<text x="120" y="91" font-size="54" font-weight="800" letter-spacing="-1.5" fill="${c.ink}">${esc(words.name)}</text>
${words.lines.map((line, i) => `<text x="48" y="${142 + i * 30}" font-size="22" font-weight="${i ? 400 : 600}" fill="${i ? c.soft : c.ink}">${esc(line)}</text>`).join('\n')}
${pills}`);
}

// The map -------------------------------------------------------------------------------------------

const sheets = {
  dark: { ground: '#0d1117', card: '#161b22', line: '#30363d', ink: '#f0f6fc', soft: '#9da7b3', caller: '#8b949e', surface: '#4493f8', engine: '#3fb950', sends: '#f0883e', refused: '#f85149' },
  light: { ground: '#ffffff', card: '#f6f8fa', line: '#d1d9e0', ink: '#1f2328', soft: '#59636e', caller: '#59636e', surface: '#0969da', engine: '#1a7f37', sends: '#bc4c00', refused: '#d1242f' },
};
/** A letter is about this wide. Text is never measured: another machine has another font. */
const span = (line, i) => line.length * (i ? 6.5 : 7.9) + 34;

/** Places the cards with ELK Layered, like the site's graph; `nodes` hold lines, the first in bold. */
export async function layout({ nodes, edges }) {
  const ids = new Set(nodes.map((n) => n.id));
  for (const { from, to } of edges) for (const id of [from, to]) if (!ids.has(id)) throw new Error(`no card ${id}`);
  const { children, edges: routes, height, width } = await new ELK().layout({
    id: 'map',
    layoutOptions: { 'elk.algorithm': 'layered', 'elk.direction': 'RIGHT', 'elk.edgeRouting': 'ORTHOGONAL', 'elk.layered.considerModelOrder.strategy': 'NODES_AND_EDGES', 'elk.spacing.nodeNode': '14', 'elk.layered.spacing.nodeNodeBetweenLayers': '38', 'elk.spacing.edgeNode': '12', 'elk.padding': '[top=0,left=0,bottom=0,right=0]' },
    children: nodes.map((n) => ({ id: n.id, width: Math.ceil(Math.max(...n.lines.map(span))), height: 18 + 18 * n.lines.length })),
    edges: edges.map((e, i) => ({ id: `${i}`, sources: [e.from], targets: [e.to] })),
  });
  return {
    width, height,
    nodes: nodes.map((n, i) => ({ ...n, x: children[i].x, y: children[i].y, w: children[i].width, h: children[i].height })),
    edges: edges.map((e, i) => { const [{ startPoint, bendPoints = [], endPoint }] = routes[i].sections; return { ...e, points: [startPoint, ...bendPoints, endPoint] }; }),
  };
}

/** The map as a picture: cards coloured by kind, and edges along which something moves. */
export function map({ head, sub, alt }, placed, mode) {
  const c = sheets[mode];
  const [pad, top] = [24, 84];
  // One scale for all: the cards fill the width, and letters are never stretched beyond it.
  const scale = Math.min(1.1, (WIDTH - 2 * pad) / placed.width);
  const height = Math.ceil(placed.height * scale + top + pad);
  const kind = new Map(placed.nodes.map((n) => [n.id, n.kind]));
  const colour = (e) => c[kind.get(e.to) === 'refused' ? 'refused' : kind.get(e.from)];
  const style = `
text{font-family:${sans}}
.edge{fill:none;stroke-width:1.75;stroke-dasharray:5 5}
@media (prefers-reduced-motion:no-preference){.edge{animation:flow 1s linear infinite}@keyframes flow{to{stroke-dashoffset:-10}}}`;
  const edges = placed.edges.map((e) => {
    const { x, y } = e.points.at(-1);
    return `<path class="edge" stroke="${colour(e)}" d="M${e.points.map((p) => `${round(p.x)} ${round(p.y)}`).join('L')}"/><path fill="${colour(e)}" d="M${round(x)} ${round(y)}l-8 -4.500v9z"/>`;
  }).join('\n');
  const cards = placed.nodes.map((n) => `<rect x="${round(n.x)}" y="${round(n.y)}" width="${n.w}" height="${n.h}" rx="10" fill="${c.card}" stroke="${c[n.kind]}" stroke-width="1.75"/>${n.lines.map((line, i) => `<text x="${round(n.x + n.w / 2)}" y="${round(n.y + 22 + i * 18)}" text-anchor="middle" font-size="${i ? 12 : 14}"${i ? '' : ' font-weight="700"'} fill="${i ? c.soft : c.ink}">${esc(line)}</text>`).join('')}`).join('\n');
  return svg(height, alt, style, `<rect x=".5" y=".5" width="${WIDTH - 1}" height="${height - 1}" rx="12" fill="${c.ground}" stroke="${c.line}"/>
<text x="${pad}" y="36" font-size="18" font-weight="700" fill="${c.ink}">${esc(head)}</text>
<text x="${pad}" y="58" font-size="13" fill="${c.soft}">${esc(sub)}</text>
<g transform="translate(${round((WIDTH - placed.width * scale) / 2)} ${top}) scale(${round(scale)})">
${edges}
${cards}
</g>`);
}
