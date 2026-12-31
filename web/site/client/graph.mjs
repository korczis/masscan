// A node graph, after the component of korczis/grand-finale: ELK Layered computes the places in a
// web worker, Cytoscape.js draws them as they are. It fits its box and never makes the page scroll
// sideways; where that would make it too small to read, the last column is left to the table below.
// A plain wheel and one finger belong to the page; Ctrl or Cmd with the wheel, two fingers, a drag
// and keys zoom and pan.
import cytoscape from 'cytoscape';
import ELK from 'elkjs/lib/elk-api.js';
import { color } from './theme-color.mjs';

const font = 'ui-sans-serif, system-ui, sans-serif';
const pen = document.createElement('canvas').getContext('2d');
const width = (label, size = 13) => { pen.font = `600 ${size}px ${font}`; return Math.ceil(Math.max(...label.split('\n').map((line) => pen.measureText(line).width))) + 32; };
const height = (label) => 24 + 16 * label.split('\n').length;
const accents = { surface: 'fg-brand', engine: 'heading', options: 'fg-purple', read: 'fg-success', process: 'fg-success', state: 'fg-warning', network: 'fg-danger', answer: 'body', start: 'body', refused: 'fg-danger' };

function style() {
  const line = color('default-medium');
  const edge = color('body-subtle');
  const brand = color('fg-brand');
  return [
    { selector: 'node', style: { shape: 'round-rectangle', width: 'data(w)', height: 'data(h)', label: 'data(label)', 'text-wrap': 'wrap', 'line-height': 1.2, color: color('heading'), 'background-color': color('neutral-primary'), 'border-width': 1.5, 'border-color': line, 'font-family': font, 'font-size': 13, 'font-weight': 600, 'text-valign': 'center' } },
    ...Object.entries(accents).map(([kind, name]) => ({ selector: `node.${kind}`, style: { 'border-color': color(name) } })),
    { selector: 'edge', style: { width: 1.5, 'line-color': edge, 'target-arrow-color': edge, 'target-arrow-shape': 'triangle', 'arrow-scale': 0.8, 'curve-style': 'straight', 'source-endpoint': 'data(start)', 'target-endpoint': 'data(end)' } },
    { selector: 'edge.bent', style: { 'curve-style': 'segments', 'edge-distances': 'endpoints', 'segment-weights': 'data(weights)', 'segment-distances': 'data(distances)' } },
    { selector: 'edge.options', style: { 'line-style': 'dashed', 'line-color': color('fg-purple'), 'target-arrow-color': color('fg-purple') } },
    { selector: 'edge.no', style: { 'line-style': 'dashed' } },
    { selector: 'node.said', style: { 'border-width': 0, 'background-color': color('neutral-primary-soft'), 'font-size': 11, 'font-weight': 400, events: 'no' } },
    { selector: '.dim', style: { opacity: 0.25 } },
    { selector: 'node.on', style: { 'border-width': 3 } },
    { selector: 'edge.on', style: { width: 3, 'line-color': brand, 'target-arrow-color': brand } },
    { selector: 'node:active', style: { 'overlay-opacity': 0 } },
  ];
}

/** Bend points as Cytoscape wants them: along and beside the line between the two ends. */
function bends({ startPoint: s, endPoint: t, bendPoints = [] }) {
  const [dx, dy] = [t.x - s.x, t.y - s.y];
  const square = dx * dx + dy * dy;
  return {
    weights: bendPoints.map((p) => ((p.x - s.x) * dx + (p.y - s.y) * dy) / square),
    distances: bendPoints.map((p) => ((p.y - s.y) * dx - (p.x - s.x) * dy) / Math.sqrt(square)),
  };
}

export function open(box, contract, workerUrl, choose) {
  const elk = new ELK({ workerUrl });
  const cy = cytoscape({ container: box, elements: [], userZoomingEnabled: false, userPanningEnabled: false, boxSelectionEnabled: false, autoungrabify: true, minZoom: 0.2, maxZoom: 3 });
  let from = null;
  let pinch = null;
  let swiped = false;
  let turn = 0;
  let wide = 0;

  const place = (nodes, edges, narrow, direction, told) => elk.layout({
    id: 'all',
    layoutOptions: { 'elk.algorithm': 'layered', 'elk.direction': direction, 'elk.edgeRouting': 'ORTHOGONAL', 'elk.layered.considerModelOrder.strategy': 'NODES_AND_EDGES', 'elk.layered.cycleBreaking.strategy': told ? 'MODEL_ORDER' : 'GREEDY', 'elk.spacing.nodeNode': '16', 'elk.layered.spacing.nodeNodeBetweenLayers': narrow ? '30' : '56', 'elk.padding': '[top=12,left=12,bottom=12,right=12]' },
    children: nodes.map((n) => ({ id: n.id, width: width(n.label), height: height(n.label) })),
    edges: edges.map((e, i) => ({ id: String(i), sources: [e.from], targets: [e.to], labels: e.label ? [{ text: e.label, width: width(e.label, 11) - 20, height: 18, layoutOptions: { 'elk.edgeLabels.inline': 'true' } }] : [] })),
  });

  const light = (node) => {
    cy.elements().removeClass('dim on');
    if (node) { const lit = node.union(node.predecessors()).union(node.successors()); const told = cy.nodes('.said').filter((n) => lit.edges().some((e) => `label of ${e.id()}` === n.id())); cy.elements().not(lit).not(told).addClass('dim'); lit.addClass('on'); }
    choose(node ? contract.nodes.find((n) => n.id === node.id()) : null);
    box.dataset.chosen = node ? node.id() : '';
  };
  cy.on('tap', (event) => { if (!swiped) light(event.target === cy || event.target.isEdge() ? null : event.target); });

  const self = {
    paint() { cy.style(style()); },
    fit() { cy.fit(undefined, 12); if (cy.zoom() > 1) { cy.zoom(1); cy.center(); } },
    zoom(by, at = { x: box.clientWidth / 2, y: box.clientHeight / 2 }) { cy.zoom({ level: cy.zoom() * by, renderedPosition: at }); },
    async draw(group) {
      turn += 1;
      const mine = turn;
      wide = box.clientWidth;
      let edges = contract.edges.filter((e) => [e.from, e.to].every((id) => { const { group: g } = contract.nodes.find((n) => n.id === id); return !g || g === group; }))
        .filter((e, _, all) => e.from !== 'engine' || all.some((x) => x.from === e.to));
      const narrow = box.clientWidth < 600;
      if (narrow) edges = edges.filter((e) => !e.to.startsWith('answer '));
      const nodes = contract.nodes.filter((n) => edges.some((e) => e.from === n.id || e.to === n.id));
      // FLOW runs as the width allows: to the right where that stays readable, else downwards.
      const flow = contract.direction === 'FLOW';
      let laid = await place(nodes, edges, narrow, flow ? 'RIGHT' : contract.direction ?? 'RIGHT', flow);
      if (flow && laid.width * 0.85 > box.clientWidth) laid = await place(nodes, edges, narrow, 'DOWN', flow);
      if (mine !== turn) return;
      const at = new Map(laid.children.map((n) => [n.id, { x: n.x + n.width / 2, y: n.y + n.height / 2, w: n.width, h: n.height }]));
      box.style.height = box.parentElement.classList.contains('fixed') ? '' : `${Math.max(240, Math.ceil(laid.height * Math.min(1, box.clientWidth / laid.width)) + 8)}px`;
      cy.elements().remove();
      cy.add([...nodes.map((n) => ({ data: { id: n.id, label: n.label, w: at.get(n.id).w, h: at.get(n.id).h }, position: at.get(n.id), classes: n.kind })),
        // What an edge says stands where the layout kept a place for it, and so on no card.
        ...laid.edges.flatMap((e) => (e.labels ?? []).map((l) => ({ data: { id: `label of edge ${e.id}`, label: l.text, w: l.width, h: l.height }, position: { x: l.x + l.width / 2, y: l.y + l.height / 2 }, classes: 'said' }))),
        ...laid.edges.map((e) => {
          const { from: source, to: target, kind = '' } = edges[e.id];
          const [line] = e.sections;
          const [a, b] = [at.get(source), at.get(target)];
          return { data: { id: `edge ${e.id}`, source, target, ...bends(line), start: `${line.startPoint.x - a.x}px ${line.startPoint.y - a.y}px`, end: `${line.endPoint.x - b.x}px ${line.endPoint.y - b.y}px` }, classes: `${line.bendPoints ? 'bent' : ''} ${source} ${kind}` };
        })]);
      cy.resize();
      self.fit();
      // Another width draws it again and keeps what was chosen; another group starts anew.
      const chosen = cy.getElementById(box.dataset.group === group ? box.dataset.chosen : '');
      light(chosen.nonempty() ? chosen : null);
      Object.assign(box.dataset, { group, nodes: String(nodes.length), shown: nodes.map((n) => n.id).join(' ') });
    },
    key(event) {
      const act = { '+': () => self.zoom(1.25), '-': () => self.zoom(0.8), 0: self.fit, ArrowLeft: () => cy.panBy({ x: 60, y: 0 }), ArrowRight: () => cy.panBy({ x: -60, y: 0 }), ArrowUp: () => cy.panBy({ x: 0, y: 60 }), ArrowDown: () => cy.panBy({ x: 0, y: -60 }) }[event.key];
      if (act) { event.preventDefault(); act(); }
    },
    wheel(event, full) {
      if (!event.ctrlKey && !event.metaKey && !full) return;
      event.preventDefault();
      self.zoom(Math.exp(-event.deltaY / 300), { x: event.offsetX, y: event.offsetY });
    },
    drag(event) {
      if (event.pointerType === 'touch') return;
      if (event.type === 'pointerdown') { from = { x: event.clientX, y: event.clientY }; swiped = false; }
      else if (event.type === 'pointerup') from = null;
      else if (from) { cy.panBy({ x: event.clientX - from.x, y: event.clientY - from.y }); from = { x: event.clientX, y: event.clientY }; }
    },
    touch(event, full) {
      const { touches: t, type } = event;
      if (type === 'touchstart') { swiped = false; from = { x: t[0].clientX, y: t[0].clientY }; }
      if (t.length !== 2) {
        pinch = null;
        if (type !== 'touchmove') return;
        swiped ||= Math.hypot(t[0].clientX - from.x, t[0].clientY - from.y) > 8;
        // Cytoscape would hold the page still; outside full screen one finger scrolls it.
        if (full) { cy.panBy({ x: t[0].clientX - from.x, y: t[0].clientY - from.y }); from = { x: t[0].clientX, y: t[0].clientY }; } else event.stopPropagation();
        return;
      }
      event.preventDefault();
      const { left, top } = box.getBoundingClientRect();
      const middle = { x: (t[0].clientX + t[1].clientX) / 2 - left, y: (t[0].clientY + t[1].clientY) / 2 - top };
      const apart = Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY);
      if (pinch) { cy.panBy({ x: middle.x - pinch.middle.x, y: middle.y - pinch.middle.y }); self.zoom(apart / pinch.apart, middle); }
      pinch = { middle, apart };
    },
  };
  box.graph = cy;
  // The direction and the size of the drawing follow the width, so another width draws it again.
  const sized = new ResizeObserver(() => { if (wide && wide !== box.clientWidth) self.draw(box.dataset.group); });
  sized.observe(box);
  // A graph that is gone draws nothing more, also when its layout is still on the way.
  cy.one('destroy', () => { turn += 1; sized.disconnect(); });
  return self;
}
