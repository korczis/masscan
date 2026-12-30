// The pages that explain, and the rule that every heading leads somewhere. From topics.yaml come the
// reasons, the readers, the words and the questions; from the documents one page for each of their
// parts; from the features one for each claim; from the tutorial, the prompts and the example session
// one for each step, prompt and scene. Nothing here is listed twice: what is in the data has a page.
import { a, badge, code, css, esc, mono, note, repository, rich, slug } from './html.mjs';
import { icon } from './icons.mjs';
import { plain } from './parts.mjs';
import * as play from './play.mjs';
import { element, inside, named, parse, text } from './speak.mjs';

const hubs = ['why', 'for', 'learn', 'questions'];
const arrow = icon('right', 'size-4');
const paragraphs = (texts, root, matrix) => texts.map((p) => `<p class="my-4 max-w-3xl text-lg leading-8">${rich(p, root, matrix)}</p>`).join('');

/** A tile: its whole face is the target of its link. */
export const tile = (root, { to, title, about, icon: name }) => `<article class="group relative flex flex-col ${css.card} transition hover:border-brand hover:shadow-md motion-reduce:transition-none">
<span class="mb-4 inline-flex size-11 items-center justify-center rounded-base bg-brand-softer text-fg-brand-strong">${icon(name, 'size-6')}</span>
<h3 class="mb-2 text-xl font-bold tracking-tight text-heading"><a href="${root}${to}" class="inline-flex min-h-11 items-center after:absolute after:inset-0 group-hover:text-fg-brand focus:outline-none focus-visible:after:rounded-base focus-visible:after:ring-4 focus-visible:after:ring-brand-medium">${esc(title)}</a></h3><p class="flex-1 text-base leading-7">${esc(about)}</p></article>`;
export const tiles = (root, some) => `<div class="grid gap-4 md:grid-cols-2 lg:grid-cols-3">${some.map((t) => tile(root, t)).join('\n')}</div>`;

/** The topics of one group, as tiles show them. */
export const under = (topics, hub) => topics[hub].topics.map((t) => ({ ...t, to: `${hub}/${t.id}/` }));

/** The way on, after a page that stands in a row. */
const row = (root, around, label) => `<nav class="mt-12 flex flex-wrap justify-between gap-4 border-t border-default pt-6" aria-label="${label}">${around[0] ? a(`${root}${around[0].to}`, `← ${esc(around[0].title)}`, 'row') : '<span></span>'}${around[1] ? a(`${root}${around[1].to}`, `${esc(around[1].title)} →`, 'row') : ''}</nav>`;
const beside = (all, i) => [all[i - 1], all[i + 1]];

/** A document in its parts, by its headings of the second level. A line of code is no heading. */
export function parts(doc) {
  const found = [];
  let fenced = false;
  for (const line of doc.text.split('\n')) {
    if (line.startsWith('```')) fenced = !fenced;
    if (!fenced && line.startsWith('## ')) found.push({ title: line.slice(3).replace(/`/g, ''), id: slug(line.slice(3)), lines: [] });
    else found.at(-1)?.lines.push(line);
  }
  return found.map(({ title, id, lines }) => {
    const body = lines.join('\n').trim();
    const [first, ...rest] = body.split(/\n{2,}/);
    const prose = /^[A-Z][\s\S]{40,}[.]$/.test(first) && !/^\*\*/.test(first);
    return { id, title: title.replace(/^\d+\. /, ''), to: `docs/${doc.name}/${id}/`, lead: prose ? plain(first) : `${title.replace(/^\d+\. /, '')}, a part of the document ${doc.title}. ${doc.lead}`, text: prose ? rest.join('\n\n') : body };
  });
}

/** Every claim of the features, with a place of its own. */
export const claimed = (features) => features.flatMap((f) => f.points.map(([name, ...words]) => ({ f, name, words: words.join(', ').replace(/^[a-z]/, (c) => c.toUpperCase()), to: `claims/${f.id}-${slug(name)}/` })));

/** What the pages of a topic, a part, a claim, a step, a prompt and a scene hold. */
export function explained(d, { written, list, feature, facts, groups, proof, proved }) {
  const { topics, features, matrix, documents, tutorial, prompts, demo } = d;
  const names = new Map();
  const pages = [];
  const add = (p) => { names.set(p.route, p.title); pages.push(p); };
  // The names of the links are read when a page is drawn, after every page has been added.
  const on = (root, see) => `<h2 class="${css.h2}" id="on">Read on</h2>${list(see.map((to) => a(root + to, `${esc(d.titles.get(to))} ${arrow}`, 'row')))}`;

  for (const hub of hubs) {
    const { title, heading, about, text: told, topics: all } = topics[hub];
    const tiled = under(topics, hub);
    add({ route: `${hub}/`, title, heading, lead: about, ...(hub === 'questions' ? { facts: { '@type': 'FAQPage', mainEntity: all.map((t) => ({ '@type': 'Question', name: t.title, acceptedAnswer: { '@type': 'Answer', text: t.about } })) } } : {}), html: (root) => `${paragraphs(told, root, matrix)}<div class="mt-8">${tiles(root, tiled)}</div>` });
    all.forEach((t, i) => add({
      route: `${hub}/${t.id}/`, title: t.title, lead: t.about, trail: [[`${hub}/`, title]],
      ...(hub === 'learn' ? { facts: { '@type': 'DefinedTerm', name: t.title, description: t.about, inDefinedTermSet: 'learn/' } } : {}),
      html: (root) => `${t.before ? `<div class="grid gap-4 md:grid-cols-2"><section class="rounded-base border border-default bg-neutral-secondary-soft p-6"><h2 class="mb-3 text-xl font-bold text-heading">masscan alone</h2><p class="leading-7">${rich(t.before)}</p></section><section class="rounded-base border border-success bg-neutral-primary-soft p-6"><h2 class="mb-3 text-xl font-bold text-heading">With this fork</h2><p class="leading-7">${rich(t.after)}</p></section></div>` : ''}${paragraphs(t.text, root, matrix)}${t.command ? code(`curl -fsSL ${d.config.site}install.sh | sh -s -- ${t.command}`, 'sh') : ''}${t.figure ? play[t.figure](d) : ''}
${t.features ? `<div class="my-8 grid gap-4 md:grid-cols-2">${features.filter((f) => f.group === t.features).map((f) => feature(root, { ...f, ...facts(f, d) })).join('')}</div>` : ''}
${t.proofs ? `<h2 class="${css.h2}" id="proof">Proof</h2><p class="max-w-3xl">These tests passed on ${d.verified.date}.</p>${t.proofs.map((p) => proved(root, proof(p, d))).join('')}` : ''}${on(root, t.see)}${row(root, beside(tiled, i), title)}`,
    }));
  }

  for (const doc of documents) {
    const all = parts(doc);
    all.forEach((s, i) => add({
      route: s.to, title: s.title, lead: s.lead, trail: [['docs/', 'Docs'], [`docs/${doc.name}/`, doc.title]],
      html: (root) => `${written(root, { path: doc.path, text: s.text, home: `docs/${doc.name}/`, name: s.title })}<p class="mt-8">${a(`${root}docs/${doc.name}/#${s.id}`, 'Read it in the whole document', 'row')}</p>${row(root, beside(all, i), esc(doc.title))}`,
    }));
  }

  const all = claimed(features);
  all.forEach((c, i) => add({
    route: c.to, title: c.name, lead: `${c.words}. A claim of the feature ${c.f.title}, with the tests that prove it.`, trail: [['claims/', 'Claims']],
    html: (root) => `<div class="max-w-3xl">${c.f.proofs[c.name].map((t) => { const p = proof(t, d); return `<section class="${css.card} mb-4"><p class="mb-2">${badge(p.test.state, 'good')} ${a(`${root}tests/${p.suite.id}/`, esc(p.suite.name))}</p>${proved(root, p)}<p>${a(`${repository}/blob/master/${p.test.file}${p.test.line ? `#L${p.test.line}` : ''}`, 'Its source', 'row')}</p><p class="font-medium text-heading">Run it yourself</p>${code(p.suite.run, 'sh')}</section>`; }).join('')}</div>
<div class="mt-10 max-w-xl">${feature(root, { ...c.f, ...facts(c.f, d) })}</div>${row(root, beside(all.map((x) => ({ ...x, title: x.name })), i), 'Claims')}`,
  }));

  const steps = tutorial.map((s) => ({ ...s, to: `tutorial/${s.id}/` }));
  steps.forEach((s, i) => add({
    route: s.to, title: s.title, lead: `Step ${i + 1} of the tutorial. ${s.why}`.replace(/`/g, ''), trail: [['tutorial/', 'Tutorial']],
    html: (root) => `${code((s.run ?? s.show).trim(), s.language ?? 'sh')}${s.said ? `<h2 class="${css.h2}" id="answer">Answer</h2>${code(s.said, 'json')}` : ''}${s.note ? note(rich(s.note)) : ''}${s.learn ? `<p>${a(root + s.learn[0], `${esc(s.learn[1])} ${arrow}`, 'row')}</p>` : ''}${row(root, beside(steps, i), 'Tutorial')}`,
  }));

  const asked = prompts.map((p) => ({ ...p, to: `prompts/${p.id}/` }));
  add({ route: 'prompts/', title: 'Prompts to start from', lead: 'Texts to give an agent that has the tools of this server. Each names the operations to use and says when to wait for you.', html: (root) => tiles(root, asked.map((p) => ({ ...p, icon: p.sends ? 'job' : 'plan' }))) });
  asked.forEach((p, i) => add({
    route: p.to, title: p.title, lead: `${p.about} ${p.sends ? 'It may transmit, after your yes.' : 'It sends nothing.'}`, trail: [['prompts/', 'Prompts']],
    html: (root) => `${code(p.text.trim(), 'text')}<h2 class="${css.h2}" id="operations">Operations</h2>${list(p.uses.map((id) => a(`${root}operations/${id}/`, mono(id), 'row')))}${row(root, beside(asked, i), 'Prompts')}`,
  }));

  const scenes = demo.scenes.map((s) => ({ ...s, to: `session/${slug(s.title)}/` }));
  add({ route: 'session/', title: 'An example session', heading: demo.title, lead: demo.about, html: (root) => `${play.cinema(d)}${tiles(root, scenes.map((s) => ({ ...s, icon: 'terminal' })))}` });
  scenes.forEach((s, i) => add({
    route: s.to, title: `Session: ${s.title}`, lead: s.about, trail: [['session/', 'Session']],
    html: (root) => `${play.transcript(s, root)}<p class="mt-6">${a(`${root}session/?scene=${i + 1}`, 'Play it', 'row')}</p>${row(root, beside(scenes, i), 'Session')}`,
  }));
  return pages;
}

const key = (said) => said.replace(/\d+/g, '').replace(/[^\p{L}]+/gu, ' ').trim().toLowerCase();

/** Which page a heading means: one that says so in topics.yaml, else the page that has its title. */
export function meanings(d, pages) {
  const known = new Map();
  const say = (words, to) => { if (known.has(key(words))) throw new Error(`two pages are meant by the heading "${words}": ${known.get(key(words))} and ${to}`); known.set(key(words), to); };
  for (const [to, names] of Object.entries(d.topics.pages)) for (const name of names) say(name, to);
  for (const hub of hubs) {
    for (const name of d.topics[hub].names) say(name, `${hub}/`);
    for (const t of d.topics[hub].topics) for (const name of t.names ?? []) say(name, `${hub}/${t.id}/`);
  }
  for (const p of pages) for (const words of [p.title, p.heading]) if (words && !known.has(key(words))) known.set(key(words), p.route);
  return known;
}

const some = (node, is) => inside(node).some((n) => element(n) && (is(n) || some(n, is)));

/**
 * A page whose headings lead somewhere: to the page of what they name, or, in a document, to the
 * page of that part. A heading that is a button is answered by a link in what it opens. `lost`
 * gets each heading that leads nowhere, and the build refuses the site.
 */
export function leading(html, { route, root }, { known, sections }, lost) {
  const document = parse(html);
  const ids = new Map();
  const doc = route.match(/^docs\/([^/]+)\//)?.[1];
  const visit = (node, main, linked) => {
    if (!element(node) && !inside(node).length) return;
    const here = main || node.tagName === 'main';
    const within = linked || node.tagName === 'a';
    if (element(node) && named(node, 'aria-labelledby')) ids.set(named(node, 'aria-labelledby'), node);
    if (here && /^h[23]$/.test(node.tagName) && !within && !some(node, (n) => n.tagName === 'a')) {
      const said = text(node).trim();
      const id = named(node, 'id');
      if (some(node, (n) => n.tagName === 'button')) {
        queue.push(() => { if (!ids.has(id) || !some(ids.get(id), (n) => n.tagName === 'a')) lost.push(`${route}: what "${said}" opens leads nowhere`); });
        return;
      }
      const part = sections.get(`${doc}#${id}`);
      const to = part ?? known.get(key(said));
      if (to === route && !id) return;
      // A heading of the third level stands under one that has a page, so it leads to itself.
      const href = to !== undefined && to !== route ? root + to : id && (node.tagName === 'h3' || to === route) ? `#${id}` : undefined;
      if (!href) { lost.push(`${route}: the heading "${said}" leads to no page`); return; }
      const link = { nodeName: 'a', tagName: 'a', namespaceURI: node.namespaceURI, attrs: [{ name: 'href', value: href }, { name: 'class', value: css.lead }], childNodes: node.childNodes, parentNode: node };
      for (const child of link.childNodes) child.parentNode = link;
      node.childNodes = [link];
      return;
    }
    for (const child of [...inside(node)]) visit(child, here, within);
  };
  const queue = [];
  visit(document, false, false);
  for (const check of queue) check();
  return document;
}

/** What topics.yaml names must exist: routes, features, tests. */
export function astray({ topics, suites }, routes) {
  return [...hubs.flatMap((hub) => topics[hub].topics.flatMap((t) => [
    ...t.see.filter((to) => !routes.has(to)).map((to) => `the topic ${hub}/${t.id} leads to ${to}, which is no page`),
    ...(t.figure && !play[t.figure] ? [`the topic ${hub}/${t.id} has no figure ${t.figure}`] : []),
    ...(hub === 'why' && !t.proofs?.length ? [`the reason ${t.id} names no test`] : []),
    ...(t.proofs ?? []).filter((p) => !suites.some((s) => s.tests?.some((x) => `${s.id}: ${x.name}` === p && x.state === 'passed'))).map((p) => `the topic ${hub}/${t.id} names a test that did not pass or does not exist: ${p}`),
  ])), ...Object.keys(topics.pages).filter((to) => !routes.has(to)).map((to) => `topics.yaml gives names to ${to}, which is no page`)];
}
