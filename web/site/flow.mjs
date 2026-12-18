// A Mermaid flow chart or state diagram of a document as nodes and edges, for the same component
// that draws the contract. GitHub draws the text itself; the site draws this. What it cannot read
// it refuses, so a diagram never loses a line on the site.
const name = /^(\[\*\]|\w+)(?:\["([^"]+)"\]|\[([^\]]+)\]|\{"([^"]+)"\})?$/;

export function flow(text, leads = () => undefined) {
  const [first, ...lines] = text.split('\n').map((line) => line.trim()).filter(Boolean);
  if (!/^(flowchart (TB|LR)|stateDiagram-v2)$/.test(first)) throw new Error(`no flow chart or state diagram: ${first}`);
  const nodes = new Map();
  const edges = [];
  const node = (said, end) => {
    const [, id, ...labels] = said.trim().match(name) ?? [];
    if (!id) throw new Error(`cannot read ${said}`);
    const key = id === '[*]' ? end : id;
    const label = labels.find(Boolean) ?? { start: 'new', done: 'another job' }[key];
    if (!nodes.has(key) || label) {
      const shown = (label ?? key).split('<br>').join('\n');
      const href = leads(shown.split('\n')[0]);
      nodes.set(key, { id: key, label: shown, kind: id === '[*]' ? 'start' : /refused|failed|^no\b/i.test(shown) ? 'refused' : 'engine', about: shown.split('\n').slice(1).join(' '), ...(href ? { href } : {}) });
    }
    return key;
  };
  for (const line of lines) {
    const [, left, , quoted, bare, right, after] = line.match(/^(.+?) (-->|-\.->)(?:\|(?:"([^"]+)"|([^|]+))\|)? (.+?)(?:: (.+))?$/) ?? [];
    if (!left) throw new Error(`cannot read ${line}`);
    const label = quoted ?? bare ?? after;
    for (const from of left.split(' & ')) for (const to of right.split(' & ')) edges.push({ from: node(from, 'start'), to: node(to, 'done'), ...(label ? { label } : {}), ...(line.includes('-.->') ? { kind: 'no' } : {}) });
  }
  return { direction: 'FLOW', nodes: [...nodes.values()], edges };
}
