// The editor page: scripts over the operations, and packet filters. It is fetched when it is first
// opened, as are CodeMirror and the graph. Nothing runs by itself: a link may carry a script or a
// filter, and only a person starts it.

/** What both views share: the address they are kept in, a section as large as the window, a box. */
function frame({ h, ui }, view, query) {
  const keep = (changes) => {
    for (const [key, value] of Object.entries(changes)) {
      if (value === '' || value === null) query.delete(key); else query.set(key, value);
    }
    history.replaceState(null, '', `#/ide/${view}${query.size ? `?${query}` : ''}`);
  };
  /** A card that can fill the window; Escape or the same button brings it back. */
  const large = (name, title, ...body) => {
    const button = ui.button('Full screen', () => size(query.get('full') !== name));
    const card = ui.card(title, ...body);
    button.classList.add('ms-auto');
    card.firstElementChild.append(button);
    const size = (full) => {
      card.classList.toggle('ide-full', full);
      button.textContent = full ? 'Leave full screen' : 'Full screen';
      keep({ full: full ? name : null });
      card.dispatchEvent(new Event('sized'));
    };
    card.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !e.defaultPrevented && query.get('full') === name) size(false); });
    if (query.get('full') === name) size(true);
    return card;
  };
  const tabs = h('nav', { ariaLabel: 'Editors', className: 'mb-2 flex gap-2 border-b border-default' }, [['script', 'Script'], ['filter', 'Filter']].map(([id, label]) => h('a', {
    href: `#/ide/${id}`, className: `inline-flex min-h-11 items-center border-b-2 px-4 text-sm font-medium lg:min-h-9 ${id === view ? 'border-brand text-fg-brand' : 'border-transparent text-body hover:text-heading'}`, ...(id === view ? { ariaCurrent: 'page' } : {}),
  }, label)));
  return { keep, large, tabs, box: () => h('div', { className: 'ide-editor' }) };
}

/**
 * The calls of a script over time: a lane for each operation, a bar for each call. Ctrl or Cmd with
 * the wheel zooms, a drag moves, and a choice leads to the row of the table.
 */
async function timeline(box, made, began, choose) {
  const { ecInit } = await import('/echarts.js');
  if (!box.chart) {
    box.chart = ecInit(box);
    box.chart.on('click', ({ dataIndex }) => choose(dataIndex));
  }
  const lanes = [...new Set(made.map((c) => c.operation))].reverse();
  const ink = getComputedStyle(box).color;
  box.ariaLabel = `${made.length} calls over time, ${made.filter((c) => !c.ok).length} of them refused; the table has each`;
  box.chart.setOption({
    animation: false, textStyle: { color: ink }, grid: { left: 8, right: 24, top: 8, bottom: 8, containLabel: true },
    tooltip: { confine: true, formatter: ({ dataIndex: i }) => `${i + 1}. ${made[i].operation}<br>${made[i].ms.toFixed(1)} ms, ${made[i].error ?? 'ok'}` },
    dataZoom: [{ type: 'inside', zoomOnMouseWheel: 'ctrl', moveOnMouseWheel: false, preventDefaultMouseMove: false }],
    xAxis: { type: 'value', min: 0, axisLabel: { color: ink, formatter: '{value} ms' }, splitLine: { lineStyle: { opacity: 0.25 } } },
    yAxis: { type: 'category', data: lanes, axisLabel: { color: ink } },
    series: [{
      type: 'custom', encode: { x: [0, 1], y: 2 },
      data: made.map((c) => ({ value: [Math.max(0, c.time - c.ms - began), c.time - began, lanes.indexOf(c.operation)], itemStyle: { color: c.ok ? '#2a78d6' : '#d03b3b' } })),
      renderItem: (_, api) => {
        const [x, y] = api.coord([api.value(0), api.value(2)]);
        const height = Math.min(28, api.size([0, 1])[1] * 0.6);
        return { type: 'rect', shape: { x, y: y - height / 2, width: Math.max(3, api.coord([api.value(1), 0])[0] - x), height, r: 3 }, style: { fill: api.visual('color') } };
      },
    }],
  });
}

async function script(kit, query) {
  const { h, ui, ask, attempt, control, tool, main, field } = kit;
  const { keep, large, tabs, box } = frame(kit, 'script', query);
  const [{ functions }, { scripts }, [{ openEditor }]] = await Promise.all([ask('script.functions', {}), ask('script.library', {}), kit.part('/editor.js')]);
  const named = (name) => scripts.find((s) => s.name === name);
  const start = named(query.get('name')) ?? scripts[0];
  const place = box();
  const uses = h('p', { className: 'my-3 flex min-h-8 flex-wrap items-center gap-2', role: 'status' });
  const notice = h('div', { ariaLive: 'polite' });
  const says = h('div', { ariaLive: 'polite', id: 'ended' });
  const output = h('div');
  const calls = h('div', {}, h('p', {}, 'No call yet.'));
  const lanes = h('div', { className: 'mb-4 h-56 text-heading', role: 'img', ariaLabel: 'Calls over time', hidden: true });
  const params = control('params', { ...tool('script.run').inputSchema.properties.params, maxLength: 10_000 }, false);
  params.set(JSON.parse(query.get('params') ?? JSON.stringify(start.params)));
  let editor;
  let stop = null;

  const given = () => { try { return JSON.parse(params.read() ?? '{}'); } catch (error) { throw Object.assign(new Error(`params is not JSON: ${error.message}`), { code: 'invalid_input' }); } };
  const remember = () => {
    const now = { source: editor.text(), params: params.read() ?? '' };
    const known = named(query.get('name') ?? start.name);
    keep({ source: now.source === known.source ? null : now.source, params: now.params === JSON.stringify(known.params) ? null : now.params });
  };
  const check = async (source) => {
    // Nothing written is nothing checked, and what was said of the last text goes with it.
    if (!source) { uses.replaceChildren(); return []; }
    // A check that did not come back marks nothing in the text and says why; leaving the page ends it too.
    const { findings, operations, valid, error } = await ask('script.check', { source }).catch((e) => ({ findings: [], operations: [], error: e }));
    if (error) { uses.replaceChildren(ui.badge(`not checked: ${error.message}`, 'none')); return findings; }
    uses.replaceChildren(ui.badge(valid ? 'parses' : 'does not parse', valid ? 'good' : 'bad'), ...operations.map(({ id, effect }) => h('span', {}, ui.link(`#/operations/${id}`, id), ` (${effect})`)));
    return findings;
  };
  const halt = () => stop?.abort();
  const run = () => attempt(notice, async () => {
    halt();
    const mine = new AbortController();
    stop = mine;
    const lines = [];
    const made = [];
    const began = Date.now();
    let due = false;
    const choose = (index) => calls.querySelectorAll('tbody tr').forEach((row, i) => {
      row.classList.toggle('bg-brand-softer', i === index);
      if (i === index) row.scrollIntoView({ block: 'nearest' });
    });
    const paint = () => {
      due = false;
      output.replaceChildren(ui.code(lines.join('\n') || 'Nothing printed yet.'));
      lanes.hidden = !made.length;
      if (made.length) timeline(lanes, made, began, choose);
      calls.replaceChildren(made.length ? ui.table('Calls', ['Operation', 'Answer', 'Time'], made.map((c) => [ui.link(`#/operations/${c.operation}`, c.operation), ui.badge(c.error ?? 'ok', c.ok ? 'good' : 'bad'), `${c.ms.toFixed(1)} ms`])) : h('p', {}, 'No call yet.'));
    };
    // Many events in one frame are drawn once.
    const draw = () => { if (!due) { due = true; requestAnimationFrame(paint); } };
    says.replaceChildren(ui.badge('running', 'busy'));
    draw();
    const take = { print: (data) => lines.push(data.text), call: (data, time) => made.push({ ...data, time }) };
    try {
      const done = await ask('script.stream', { source: editor.text(), params: given() }, { signal: AbortSignal.any([mine.signal, kit.state.leave.signal]), onEvent: ({ type, data, time }) => { take[type](data, time); draw(); } });
      const { error } = done;
      says.replaceChildren(h('p', { className: 'mb-3 flex flex-wrap items-center gap-3' }, ui.badge(done.state, done.state === 'succeeded' ? 'good' : 'bad'), `${done.calls.length} calls, ${done.ms.toFixed(0)} ms`, error?.line ? ui.button(`Go to line ${error.line}`, () => editor.goto(error)) : null),
        error ? ui.alert({ code: error.code ?? done.state, message: error.message }) : ui.code(done.value));
    } catch (error) {
      says.replaceChildren(ui.badge(mine.signal.aborted ? 'stopped' : 'not run', 'none'));
      throw error;
    }
  });

  const pick = h('select', { id: 'library', className: field, onchange: () => { const s = named(pick.value); query.set('name', s.name); params.set(s.params); editor.set(s.source); about.textContent = s.summary; remember(); } },
    scripts.map((s) => h('option', { value: s.name, selected: s === start }, s.title)));
  const about = h('p', { className: 'mt-1 text-sm' }, start.summary);
  const list = h('div', { className: 'mt-4 max-h-96 overflow-y-auto', tabIndex: 0, role: 'region', ariaLabel: 'Functions' });
  const show = (want) => list.replaceChildren(ui.table('Functions', ['Function', 'What it does', 'Takes'], functions.filter((f) => JSON.stringify(f).toLowerCase().includes(want.toLowerCase())).map((f) => [
    h('div', {}, f.operation ? h('a', { href: `#/operations/${f.operation}`, className: 'inline-flex min-h-11 items-center font-mono text-xs font-medium text-fg-brand hover:underline lg:min-h-6' }, f.signature) : h('code', { className: 'text-heading' }, f.signature), h('p', {}, ui.badge(f.effect, f.effect === 'network' ? 'bad' : 'none'))), f.description, f.inputs.map((i) => i.name).join(', ')])));

  main.append(tabs, notice,
    h('div', { className: 'grid items-start gap-x-2 xl:grid-cols-2' },
      h('div', { className: 'min-w-0' }, large('editor', 'Script',
        h('label', { htmlFor: 'library', className: 'mb-2 block text-sm font-medium text-heading' }, "The server's scripts"), pick, about,
        h('div', { className: 'mt-4' }, place), uses,
        h('div', { className: 'my-4 flex flex-wrap items-center gap-3' }, ui.button('Run', run, 'brand'), ui.button('Stop', halt), h('span', { className: 'text-sm' }, 'Ctrl or Cmd with Enter runs it. A script may do what you may, no more.')), params.el)),
      h('div', { className: 'min-w-0' }, ui.card('Result', says), ui.card('Output', output), ui.card('Calls', lanes, h('div', { className: 'max-h-96 overflow-y-auto', tabIndex: 0, role: 'region', ariaLabel: 'Every call' }, calls)))),
    ui.card('Functions', h('label', { htmlFor: 'functions', className: 'mb-2 block text-sm font-medium text-heading' }, 'Search the functions'), h('input', { id: 'functions', type: 'search', className: field, oninput: (e) => show(e.target.value) }), list));
  show('');
  params.el.addEventListener('input', remember);
  editor = openEditor({ parent: place, text: query.get('source') ?? start.source, label: 'Script', language: 'rhai', known: functions, check, change: remember, run });
}

async function filter(kit, query) {
  const { h, ui, ask, attempt, control, tool, main, field, fileText } = kit;
  const { keep, large, tabs, box } = frame(kit, 'filter', query);
  // All at once: were the graph fetched when it is first drawn, the page could be gone by then.
  const [{ words }, [{ openEditor }, { open }]] = await Promise.all([ask('bpf.language', {}), kit.part('/editor.js', '/flow.js')]);
  const [example] = tool('bpf.run').inputSchema.examples;
  const { properties, examples: [scan] } = tool('bpf.derive').inputSchema;
  const place = box();
  const notice = h('div', { ariaLive: 'polite' });
  const status = h('p', { className: 'my-3 flex min-h-8 flex-wrap items-center gap-3', role: 'status' });
  const notes = h('ul', { className: 'mt-3 list-inside list-disc text-sm' });
  const listing = h('div', { className: 'max-h-[32rem] overflow-y-auto', tabIndex: 0, role: 'region', ariaLabel: 'Program' });
  const bytecode = h('div', { className: 'mt-4' });
  const packets = h('div', { className: 'mt-4' });
  const walk = h('div', { className: 'mt-4', ariaLive: 'polite' });
  const canvas = h('div', { tabIndex: 0, role: 'application', ariaLabel: 'The program as a graph; the listing is its text version', className: 'ide-graph' });
  const tooMany = h('p', { hidden: true });
  const link = control('link', { ...tool('bpf.compile').inputSchema.properties.link }, false);
  link.set(query.get('link') ?? 'ethernet');
  const about = ['range', 'ports', 'adapter-port'].map((name) => { const c = control(name, properties[name], false); c.set(scan[name]); return c; });
  let program = { instructions: [] };
  let data = example.data;
  let graph = null;
  let turn = 0;
  let tried = '';
  let editor;

  const rows = () => listing.querySelectorAll('tbody tr');
  /** Shows one instruction everywhere: its row, its node, and the words it came from. */
  const point = (pc) => {
    const at = program.instructions[pc];
    rows().forEach((row, i) => row.classList.toggle('bg-brand-softer', i === pc));
    editor.mark(at?.from ?? 0, at?.to ?? 0);
    if (canvas.graph) { canvas.graph.nodes().removeClass('on'); canvas.graph.getElementById(String(pc)).addClass('on'); }
  };
  const draw = async () => {
    const many = program.instructions.length > 150;
    canvas.hidden = many;
    tooMany.hidden = !many;
    tooMany.textContent = `${program.instructions.length} instructions are too many to draw; the listing has them all.`;
    if (many || !program.instructions.length) return;
    const kind = ({ op, k }) => (op === 'ret' ? (k ? 'read' : 'network') : op.startsWith('j') ? 'surface' : 'answer');
    const contract = {
      direction: 'DOWN',
      nodes: program.instructions.map((i) => ({ id: String(i.pc), label: i.op === 'ret' ? (i.k ? 'pass' : 'drop') : `${i.op} ${i.arg}`.trim(), kind: kind(i) })),
      edges: program.instructions.flatMap((i) => i.next.map((to, way) => ({ from: String(i.pc), to: String(to), ...(i.next.length > 1 ? { label: way ? 'no' : 'yes', kind: way ? 'no' : 'yes' } : {}) }))),
    };
    canvas.graph?.destroy();
    graph = open(canvas, contract, '/elk-worker.js', (node) => { if (node) point(Number(node.id)); });
    graph.paint();
    await graph.draw('');
  };
  const list = () => {
    listing.replaceChildren(ui.table('Program', ['Instruction', 'Goes on at', 'From'], program.instructions.map((i) => [
      h('button', { type: 'button', className: 'min-h-11 text-left font-mono text-heading sm:min-h-6', onclick: () => point(i.pc), onfocus: () => point(i.pc) }, `${String(i.pc).padStart(3, '0')} ${i.op} ${i.arg}`),
      i.next.length > 1 ? `${i.next[0]} if so, ${i.next[1]} if not` : i.next.join(''), i.from === undefined ? '' : [...editor.text()].slice(i.from, i.to).join('')])));
    bytecode.replaceChildren(h('h3', { className: 'mb-2 font-medium text-heading' }, 'For iptables -m bpf --bytecode'), ui.code(program.bytecode));
  };
  const given = () => ({ expression: editor.text(), link: link.read() ?? 'ethernet' });
  const remember = () => { const { expression, link: on } = given(); keep({ expression: expression === example.expression ? null : expression, link: on === 'ethernet' ? null : on }); };
  const check = async (expression) => {
    turn += 1;
    const mine = turn;
    // What the packets said belongs to the filter they were tried on; a check changes nothing in it.
    if (tried !== JSON.stringify(given())) { walk.replaceChildren(); packets.replaceChildren(); }
    try {
      const next = await ask('bpf.compile', given());
      if (mine !== turn) return [];
      program = next;
      status.replaceChildren(ui.badge('compiles', 'good'), `${next.instructions.length} instructions`, ui.link(`#/scan?${new URLSearchParams({ bpf: expression.replaceAll(/\s+/g, ' ').trim() })}`, 'Scan with it'));
      list();
      await draw();
      return [];
    } catch (error) {
      // Overtaken by a newer check, or nobody is there any more to be told.
      if (mine !== turn || !canvas.isConnected) return [];
      if (error.code !== 'invalid_input') throw error;
      const [text = `1:1: ${error.message}`] = error.details;
      const [, line = 1, column = 1, message = text] = text.match(/^(\d+):(\d+): (.*)$/s) ?? [];
      status.replaceChildren(ui.badge('does not compile', 'bad'), message);
      return [{ line: Number(line), column: Number(column), severity: 'error', message }];
    }
  };
  const derive = () => attempt(notice, async () => {
    const read = Object.fromEntries(about.map((c) => [c.name, c.read()]).filter(([, v]) => v !== undefined));
    const found = await ask('bpf.derive', read);
    link.set('ethernet');
    editor.set(found.expression);
    notes.replaceChildren(...found.notes.map((note) => h('li', {}, note)));
  });
  const follow = (index, summary) => attempt(notice, async () => {
    const [{ trace }, { instructions }] = await Promise.all([ask('bpf.run', { expression: editor.text(), data, limit: 0, trace: index }), ask('bpf.compile', given())]);
    const says = h('output', { className: 'font-mono text-sm text-heading' });
    const step = (at) => { const { pc, a, x } = trace[at]; says.textContent = `step ${at + 1} of ${trace.length}: ${instructions[pc].text.trim()}   A = 0x${a.toString(16)}   X = 0x${x.toString(16)}`; point(pc); };
    const slider = h('input', { id: 'step', type: 'range', min: 0, max: trace.length - 1, value: 0, className: 'h-11 w-full accent-brand', oninput: (e) => step(Number(e.target.value)) });
    walk.replaceChildren(h('label', { htmlFor: 'step', className: 'block text-sm font-medium text-heading' }, `The way of packet ${index}: ${summary}`), slider, says);
    step(0);
  });
  const tryOn = () => attempt(notice, async () => {
    tried = JSON.stringify(given());
    const { results, matched, packets: all, truncated } = await ask('bpf.run', { expression: editor.text(), data, limit: 200 });
    packets.replaceChildren(h('p', { className: 'mb-3', role: 'status' }, `${matched} of ${all} packets pass${truncated ? `; the first ${results.length} are shown` : ''}`),
      ui.table('Packets', ['Packet', 'Verdict', 'Steps', ''], results.map((r) => [`${r.index}: ${r.summary}`, ui.badge(r.matched ? 'passes' : 'dropped', r.matched ? 'good' : 'none'), String(r.steps), ui.button(`Follow ${r.index}`, () => follow(r.index, r.summary))])));
  });
  const file = h('input', { id: 'capture', type: 'file', accept: '.pcap,.cap', className: field, onchange: async () => { data = await fileText(file, true); await tryOn(); } });

  const figure = large('graph', 'Where a packet goes', h('p', { className: 'mb-3 text-sm' }, 'A solid line is yes, a dashed one no. Choose an instruction to see the words it came from. Ctrl or Cmd with the wheel, or two fingers, zoom; a drag moves the drawing.'),
    h('div', { className: 'mb-3 flex gap-3' }, ui.button('Zoom out', () => graph.zoom(0.8)), ui.button('Zoom in', () => graph.zoom(1.25)), ui.button('Fit', () => graph.fit())), canvas, tooMany);
  const full = () => figure.classList.contains('ide-full');
  figure.addEventListener('sized', () => graph?.draw(''));
  canvas.addEventListener('keydown', (e) => graph?.key(e));
  canvas.addEventListener('wheel', (e) => graph?.wheel(e, full()), { passive: false });
  for (const kind of ['pointerdown', 'pointermove', 'pointerup']) canvas.addEventListener(kind, (e) => graph?.drag(e));
  for (const kind of ['touchstart', 'touchmove', 'touchend']) canvas.addEventListener(kind, (e) => graph?.touch(e, full()), { passive: false });
  // The canvas holds the colours it was painted with.
  const repaint = new MutationObserver(() => graph?.paint());
  repaint.observe(document.documentElement, { attributeFilter: ['class'] });
  kit.state.leave.signal.addEventListener('abort', () => { turn += 1; repaint.disconnect(); canvas.graph?.destroy(); });

  main.append(tabs, notice,
    h('div', { className: 'grid items-start gap-x-2 xl:grid-cols-2' },
      h('div', { className: 'min-w-0' },
        ui.card('Filter', place, status, link.el),
        ui.card('From a scan', h('p', { className: 'mb-4 text-sm' }, 'Writes the filter that lets only the answers to this scan through.'), h('div', { className: 'grid gap-4 md:grid-cols-2' }, about.map((c) => c.el)), h('div', { className: 'mt-4' }, ui.button('Derive the filter', derive, 'brand')), notes),
        ui.card('Try it on packets', h('label', { htmlFor: 'capture', className: 'mb-2 block text-sm font-medium text-heading' }, 'A pcap file; without one, two answers to a scan'), file, h('div', { className: 'mt-4' }, ui.button('Try', tryOn, 'brand')), packets, walk)),
      h('div', { className: 'min-w-0' }, figure, ui.card('Program', listing, bytecode))));
  link.el.addEventListener('change', () => { remember(); editor.set(editor.text()); });
  editor = openEditor({ parent: place, text: query.get('expression') ?? example.expression, label: 'Filter', language: 'filter', known: words, check, change: remember, run: tryOn });
}

export const ide = { script, filter };
