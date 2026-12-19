// The packet runtime in the page: capture sessions, their plan as a graph, their stream as it comes,
// replacing a rule's handler while the capture runs, and the handler packages with their revisions.
// Fetched when one of these pages is opened. Everything a handler said is untrusted text: it is put
// in the page as text, cut to a bounded length, and marked as such.

/** Events kept on the page at most; older ones leave as new ones come, and the page says so. */
const KEPT = 500;
/** Characters of a handler's fields shown in one row. */
const SHOWN = 400;

const severities = { info: 'none', notice: 'busy', warning: 'bad', alert: 'bad' };
const stateKind = (s) => (s === 'running' ? 'busy' : 'good');
/** What a counter counts, first those that say what the capture did. */
const counted = {
  frames: 'Frames the source gave', matched: 'Frames the filter let through', records: 'Records the rules were handed',
  flows: 'Flows begun', evicted: 'Flows evicted before they ended', epoch: 'Times the flow table started again',
  outside: 'Frames the filter left out', fragments: 'IP fragments put together', http_messages: 'HTTP messages reassembled',
};
/** Counters of what went wrong. */
const wrong = { cut: 'Frames cut short', broken: 'Frames that did not decode', unsupported: 'Frames of a link or protocol not decoded', dns_unparsed: 'DNS messages that did not parse' };
Object.assign(counted, wrong);
const order = Object.keys(counted);
/** A counter this page does not know comes first, where it is seen. */
const rank = (name) => order.indexOf(name);

/**
 * A handler's words as one bounded line of text. JSON already writes C0 controls as escapes; the
 * C1 controls and the invisible and direction-changing marks, which could make the text read as
 * something else, are written as their codes too.
 */
export function bounded(value) {
  const visible = JSON.stringify(value).replace(/[\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`);
  return visible.length > SHOWN ? `${visible.slice(0, SHOWN)}… (${visible.length - SHOWN} more)` : visible;
}

/**
 * The plan as the graph component wants it: one node per stage, a rule's stage named with the
 * handler and generation it runs, an edge where one stage gives what the next takes.
 */
export function planGraph(plan, rules) {
  const ran = new Map(rules.map((r) => [r.rule, r]));
  const nodes = plan.nodes.map((n) => {
    const rule = ran.get(n.name);
    const what = rule ? `${rule.handler ?? rule.bound.handler}${rule.generation ? ` g${rule.generation}` : ''}` : `${n.takes ?? 'source'} → ${n.gives ?? 'journal'}`;
    return { id: String(n.id), label: `${n.name}\n${what}`, kind: rule ? 'surface' : n.takes ? 'process' : 'read' };
  });
  return { direction: 'FLOW', nodes, edges: plan.edges.map(([from, to]) => ({ from: String(from), to: String(to) })) };
}

export const capture = {
  async list({ h, ui, ask, attempt, form, tool, main, time }, query) {
    const notice = h('div', { ariaLive: 'polite' });
    const { el, read } = form(tool('capture.start'), query);
    const plan = h('div');
    const preview = () => attempt(notice, async () => {
      const wanted = Object.fromEntries(Object.entries(await read()).filter(([k]) => k in tool('capture.plan').inputSchema.properties));
      const p = await ask('capture.plan', wanted);
      plan.replaceChildren(ui.card('Plan', await graphBox(h, p.plan, p.rules), ui.code(p)));
    });
    const start = () => attempt(notice, async () => { location.hash = `#/captures/${(await ask('capture.start', await read())).session}`; });
    const { captures } = await ask('capture.list', {});
    main.append(
      ui.card('Captures', captures.length
        ? ui.table('Captures', ['Session', 'State', 'Source', 'Frames', 'Events', 'Created'], captures.map((c) => [
          ui.link(`#/captures/${c.session}`, c.session), ui.badge(c.state, stateKind(c.state)), c.source, String(c.counters.frames), String(c.stream.events), time(c.created)]))
        : h('p', {}, 'No capture yet. A capture replays a recording through filters and handlers and sends nothing.')),
      ui.card('Start a capture', h('p', { className: 'mb-4' }, 'A recording (pcap), the operator\'s filter, and the handler each rule runs. ',
        ui.link('#/handlers', 'Handlers'), ' lists what is installed.'), notice, el,
        h('div', { className: 'mt-6 flex flex-wrap gap-3' }, ui.button('Plan', preview), ui.button('Start', start, 'brand'))),
      plan);
  },

  async session({ h, ui, ask, attempt, main, state, field, time }, id) {
    const notice = h('div', { ariaLive: 'polite' });
    const head = h('div');
    const rules = h('div');
    const graph = h('div');
    const body = h('tbody', { role: 'rowgroup' });
    const said = h('p', { className: 'mt-2 text-sm text-body', role: 'status', id: 'events-state' });
    const events = [];
    let cursor = 1;
    let gap = 0;
    let dropped = 0;
    let paused = false;
    let resume;
    let drawnPlan = '';
    const { extensions } = await ask('extensions.list', {});

    const row = (e) => h('tr', { role: 'row', className: e.kind?.startsWith('masscan.') ? 'font-medium' : '' },
      [String(e.seq), e.kind, ui.badge(e.severity, severities[e.severity]), e.rule ?? '', e.generation ? `g${e.generation}` : '', String(e.packet ?? ''),
        h('span', {}, e.untrusted ? ui.badge('untrusted', 'none') : '', ' ', bounded(e.fields))].map((c, i) => {
        const td = h('td', { role: 'cell' }, c);
        td.dataset.label = ['Seq', 'Kind', 'Severity', 'Rule', 'Generation', 'Packet', 'Fields'][i];
        return td;
      }));
    const drawEvents = () => {
      body.replaceChildren(...events.map(row));
      said.textContent = `${events.length} events shown, the newest last`
        + `${dropped ? `; ${dropped} older left the page` : ''}${gap ? `; ${gap} the server no longer held` : ''}${paused ? '; paused' : ''}.`;
    };

    const replace = (r) => {
      const choice = h('select', { className: field, ariaLabel: `Handler for ${r.rule}` },
        extensions.filter((x) => x.revisions.some((v) => v.manifest?.input === r.input)).map((x) => h('option', { value: x.id, selected: x.id === r.bound?.handler }, x.id)));
      // Refused or not, the rules are read again, so the next try starts from what runs now.
      return h('div', { className: 'flex flex-wrap items-center gap-2' }, choice, ui.button('Replace', () => attempt(notice, async () => {
        try {
          const done = await ask('bindings.upsert', { session: id, rule: r.rule, handler: choice.value, 'expected-generation': r.generation });
          notice.replaceChildren(h('p', { role: 'status', className: 'mb-4' }, `${r.rule} runs generation ${done.generation} (${done.steps.join(', ')}).`));
        } finally {
          await draw();
        }
      })));
    };

    const draw = async () => {
      const s = await ask('capture.status', { session: id });
      const running = s.state === 'running';
      head.replaceChildren(
        h('p', { className: 'mb-4', id: 'state' }, ui.badge(s.state, stateKind(s.state)), ` ${s.source}, created ${time(s.created)}${s.reason ? `, ${s.reason}` : ''}`),
        h('p', { className: 'mb-4' }, 'Filter: ', h('code', {}, s.filter ?? 'none')),
        // The counters as cards, what the capture did first; one that counts what went wrong is marked
        // once it is more than 0.
        ui.stats({ id: 'counters', ariaLabel: 'Counters', className: 'grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5' },
          Object.entries(s.counters).sort(([a], [b]) => rank(a) - rank(b)).map(([name, value]) => ({
            name: name.replace(/_/g, ' '), value: value.toLocaleString('en-US'), about: counted[name] ?? '', tone: value > 0 && name in wrong ? 'warn' : 'none',
          }))),
        // What the source lost names no packet: what it cannot know reads 'unknown', never 0.
        h('dl', { className: 'mt-3 grid grid-cols-1 gap-3 sm:grid-cols-3', id: 'loss', ariaLabel: 'What the source lost' },
          Object.entries(s.loss).map(([name, value]) => h('div', { className: 'rounded-base border border-default p-3' },
            h('dt', { className: 'text-sm text-body' }, name === 'received' ? 'received by the system' : `dropped by the ${name}`),
            h('dd', { className: 'text-lg font-semibold text-heading tabular-nums' }, value === null ? 'unknown' : value.toLocaleString('en-US'))))),
        h('div', { className: 'mt-4 flex flex-wrap gap-3' },
          running ? ui.button('Stop the capture', () => attempt(notice, async () => { await ask('capture.stop', { session: id }); await draw(); }), 'danger') : null,
          running ? ui.button(paused ? 'Go on reading' : 'Pause reading', () => { paused = !paused; if (!paused) resume?.(); drawEvents(); draw(); }) : null,
          ui.button('Export what is shown', () => {
            const blob = new Blob([events.map((e) => JSON.stringify(e)).join('\n')], { type: 'application/x-ndjson' });
            const a = h('a', { href: URL.createObjectURL(blob), download: `${id}.ndjson` });
            a.click();
            URL.revokeObjectURL(a.href);
          })));
      rules.replaceChildren(ui.table('Rules', ['Rule', 'Input', 'Filter', 'Generation', 'Draining', 'Pinned flows', 'Handler', 'Dropped', 'Faults', 'Said', 'Replace'], s.rules.map((r) => [
        r.rule, r.input, r.filter ?? '', `g${r.generation}`, r.draining.join(' '), String(r.pinned),
        r.bound && ui.link(`#/handlers/${r.bound.handler}`, `${r.bound.handler} r${r.bound.revision}`),
        String(r.dropped), String(r.faults), String(r.observations), running ? replace(r) : ''])));
      const now = JSON.stringify([s.plan, s.rules.map((r) => [r.rule, r.generation, r.bound?.handler])]);
      if (now !== drawnPlan) {
        drawnPlan = now;
        graph.replaceChildren(await graphBox(h, s.plan, s.rules));
      }
      return running;
    };

    main.append(
      ui.card(`Capture ${id}`, notice, head),
      ui.card('Rules and their handlers', h('p', { className: 'mb-4' }, 'Replacing a handler prepares it away from the capture and makes it the rule\'s next generation; work already taken stays with the generation it was taken under. ',
        ui.link('#/operations/bindings.upsert', 'bindings.upsert'), ' says how.'), rules),
      ui.card('Plan', graph),
      ui.card('Events', h('p', { className: 'mb-4' }, 'Read from the server\'s journal by cursor; a reader that leaves never stops the capture. Fields a handler said are untrusted text. ',
        ui.link('#/operations/stream.read', 'stream.read'), ' says how.'),
      h('div', { className: 'ui-table', role: 'region', ariaLabel: 'Events' }, h('table', { role: 'table', className: 'wide', id: 'events' },
        h('caption', { className: 'sr-only' }, 'Events'),
        h('thead', { role: 'rowgroup' }, h('tr', { role: 'row' }, ['Seq', 'Kind', 'Severity', 'Rule', 'Generation', 'Packet', 'Fields'].map((c) => h('th', { scope: 'col', role: 'columnheader' }, c)))),
        body)), said));

    let running = await draw();
    drawEvents();
    // Read until the page is left: each read waits up to a second for something new.
    while (!state.leave.signal.aborted) {
      // Paused, the reading waits here until it is told to go on; the page says when it waits.
      if (paused) {
        said.dataset.reading = 'paused';
        await new Promise((r) => { resume = r; });
        said.dataset.reading = 'on';
      }
      // A refusal or a lost server ends the reading and is shown; leaving the page is no refusal.
      const page = await ask('stream.read', { session: id, cursor, limit: 200, 'max-bytes': 262144, 'wait-ms': running ? 1000 : 0 });
      gap += page.gap;
      events.push(...page.events);
      if (events.length > KEPT) dropped += events.splice(0, events.length - KEPT).length;
      cursor = page.cursor;
      drawEvents();
      if (page.running !== running) running = await draw();
      if (!page.running && !page.more) break;
    }
  },

  async handlers({ h, ui, ask, attempt, main }, id) {
    const notice = h('div', { ariaLive: 'polite' });
    if (!id) {
      const { extensions, refused } = await ask('extensions.list', {});
      main.append(ui.card('Handlers', h('p', { className: 'mb-4' }, 'Packages this server has. A capture names one by its id; its active revision is the one new rules get.'),
        ui.table('Handlers', ['Handler', 'Input', 'Active', 'Revisions', 'Rights', 'About'], extensions.map((x) => {
          const { manifest: m } = x.revisions.find((r) => r.number === x.active);
          return [ui.link(`#/handlers/${x.id}`, x.id), m.input, `r${x.active}`, String(x.revisions.length), m.rights.join(', ') || 'none', m.title];
        })), refused.length ? ui.alert({ code: 'refused', message: 'Packages of the operator\'s folder that were not installed', details: refused }) : null));
      return;
    }
    const draw = async () => {
      const x = await ask('extensions.list', {}).then(({ extensions }) => extensions.find((e) => e.id === id));
      if (!x) throw Object.assign(new Error(`no handler ${id}`), { code: 'not_found', details: [] });
      const active = x.revisions.find((r) => r.number === x.active);
      const m = active.manifest;
      main.replaceChildren(
        ui.card(`Handler ${id}`, notice, h('p', { className: 'mb-4' }, m.description),
          ui.table('What it is', ['Input', 'Runtime', 'State', 'Rights', 'Links', 'Prefilter', 'Digest'], [[m.input, m.runtime, m.state, m.rights.join(', ') || 'none', m.links.join(', '), m.prefilter || 'none', active.digest]]),
          h('h3', { className: 'mt-4 mb-2 font-medium text-heading' }, 'Budget'), ui.table('Budget', Object.keys(m.budget), [Object.values(m.budget).map(String)]),
          h('p', { className: 'mt-4' }, 'Proved claims it rests on: ', m.proofs.join(', '), '. ', ui.link('#/operations/extensions.validate', 'extensions.validate'), ' runs it on its fixtures.')),
        ui.card('Revisions', ui.table('Revisions', ['Revision', 'Version', 'Digest', '', ''], x.revisions.map((r) => [
          `r${r.number}`, r.version, r.digest.slice(0, 16), r.number === x.active ? ui.badge('active', 'good') : '',
          r.number === x.active ? '' : ui.button('Activate', () => attempt(notice, async () => { await ask('extensions.activate', { id, revision: r.number }); await draw(); }))])),
        h('p', { className: 'mt-4' }, `Activations, oldest first: ${x.activations.map((n) => `r${n}`).join(' → ')}.`),
        h('div', { className: 'mt-4' }, ui.button('Roll back', () => attempt(notice, async () => { await ask('extensions.rollback', { id }); await draw(); })))));
    };
    await draw();
  },
};

async function graphBox(h, plan, rules) {
  const box = h('div', { className: 'h-80 w-full rounded-base border border-default', role: 'img', ariaLabel: 'The stages of the capture and the rules they feed' });
  const listing = h('ol', { className: 'mt-2 list-inside list-decimal text-sm text-body' },
    plan.nodes.map((n) => h('li', {}, `${n.name}: takes ${n.takes ?? 'what the source reads'}, gives ${n.gives ?? 'events to the journal'}`)));
  const wrap = h('div', {}, box, listing);
  queueMicrotask(async () => {
    const { open } = await import('/flow.js');
    const drawn = open(box, planGraph(plan, rules), '/elk-worker.js', () => {});
    drawn.paint();
    await drawn.draw('');
  });
  return wrap;
}
