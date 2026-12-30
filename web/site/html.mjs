// What every page of the site is made of: escaping, tables, code, schemas, Markdown, the layout.
import { dirname, normalize } from 'node:path/posix';
import hljs from 'highlight.js/lib/common';
import graphql from 'highlight.js/lib/languages/graphql';
import { Marked } from 'marked';
import { starts, usual } from './calls.mjs';
import { flow } from './flow.mjs';
import { icon } from './icons.mjs';
import { each, fill } from './kit/ui/slots.mjs';

hljs.registerLanguage('graphql', graphql);

export const repository = 'https://github.com/korczis/masscan';
export const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

export const css = {
  link: 'font-medium text-fg-brand underline underline-offset-2 hover:no-underline',
  row: 'inline-flex min-h-11 min-w-11 items-center gap-1.5 font-medium text-fg-brand hover:underline',
  lead: 'group/lead -my-3 inline-block min-w-11 py-3 underline-offset-4 hover:text-fg-brand hover:underline focus:outline-none focus-visible:rounded-base focus-visible:ring-4 focus-visible:ring-brand-medium',
  stat: 'inline-flex min-h-11 items-start font-medium text-fg-brand hover:underline',
  card: 'rounded-base border border-default bg-neutral-primary-soft p-5 shadow-xs sm:p-6',
  h2: 'mb-3 mt-10 scroll-mt-24 text-2xl font-bold tracking-tight text-heading',
  h3: 'mb-2 mt-6 scroll-mt-24 text-lg font-semibold text-heading',
  button: 'inline-flex min-h-11 items-center justify-center gap-2 rounded-base border border-default-medium bg-neutral-secondary-medium px-4 text-base font-medium text-heading hover:bg-neutral-tertiary-medium focus:outline-none focus:ring-4 focus:ring-neutral-tertiary',
  primary: 'inline-flex min-h-11 items-center justify-center gap-2 rounded-base bg-brand px-5 text-base font-medium text-white hover:bg-brand-strong focus:outline-none focus:ring-4 focus:ring-brand-medium',
  segment: 'inline-flex min-h-11 min-w-11 items-center justify-center border border-default-medium bg-neutral-secondary-medium px-3 text-base font-medium text-heading first:rounded-s-base last:rounded-e-base hover:bg-neutral-tertiary-medium focus:z-10 focus:outline-none focus:ring-4 focus:ring-neutral-tertiary',
  pill: 'inline-flex min-h-11 items-center rounded-base px-4 text-start text-base font-medium focus:outline-none focus-visible:ring-4 focus-visible:ring-brand-medium',
  field: 'block min-h-11 w-full rounded-base border border-default-medium bg-neutral-secondary-medium px-3 text-base text-heading focus:border-brand focus:ring-brand',
};

export const a = (href, text, kind = 'link') => `<a href="${href}" class="${css[kind]}">${text}</a>`;
/** One of several to choose from: Flowbite's pills. `on` says in the page's script whether it is the chosen one. */
export const pill = (on, act, inner, attributes = '') => `<button type="button" @click="${act}" :aria-pressed="String(${on})" class="${css.pill}" :class="${on} ? 'bg-brand text-white' : 'bg-neutral-tertiary text-heading hover:bg-neutral-quaternary'"${attributes}>${inner}</button>`;
/** Flowbite's alert, for what a reader should know before going on. */
export const note = (html) => `<div role="note" class="my-4 flex max-w-3xl items-start gap-3 rounded-base border border-brand-subtle bg-brand-softer p-4 text-fg-brand-strong">${icon('info', 'mt-0.5 size-5')}<div>${html}</div></div>`;
export const mono = (text) => `<code class="rounded-sm bg-neutral-tertiary px-1 py-0.5 font-mono text-sm text-heading">${esc(text)}</code>`;
export const badge = (text, kind = 'none') => `<span class="inline-block whitespace-nowrap rounded-sm px-2 py-0.5 text-sm font-medium ${{
  good: 'bg-success-soft text-fg-success-strong', bad: 'bg-danger-soft text-fg-danger-strong', info: 'bg-brand-softer text-fg-brand-strong', none: 'bg-neutral-tertiary text-heading',
}[kind]}">${esc(text)}</span>`;
export const card = (title, body, id = '') => `<section class="${css.card}"${id && ` id="${id}"`}><h2 class="mb-3 text-xl font-bold tracking-tight text-heading">${title}</h2>${body}</section>`;

/** Words of a test, a program or another source, which stay as they are in every language. */
export const quote = (text) => `<span lang="en" translate="no">${esc(text)}</span>`;

/** What opens a <details>, with the sign of it. */
export const summary = (text) => `<summary class="inline-flex min-h-11 cursor-pointer list-none items-center gap-2 font-medium text-heading"><span class="transition-transform in-open:rotate-180 motion-reduce:transition-none">${icon('down', 'size-4')}</span>${text}</summary>`;

/** What a cell says of its column where site.css shows each row as a card of its own. */
export const named = (name) => ` data-label="${name.replace(/<[^>]+>/g, '').replaceAll('"', '&quot;')}"`;

/** A table. Where its box is narrow each row becomes a card. Cells are markup. ui.mjs has the one for many rows. */
export function table(caption, head, rows) {
  const stacked = head.length > 2;
  const body = rows.map((cells) => `<tr role="row" class="border-b border-default last:border-0">${cells.map((c, i) => `<${i ? 'td role="cell"' : 'th scope="row" role="rowheader"'}${stacked && i ? named(head[i]) : ''} class="px-4 py-2.5 align-top ${i ? '' : 'font-medium text-heading'}">${c}</${i ? 'td' : 'th'}>`).join('')}</tr>`).join('\n');
  return `<div class="not-format${stacked ? ' cards' : ' pair'} relative my-4 overflow-x-auto rounded-base border border-default" tabindex="0" role="region" aria-label="${esc(caption)}">
<table role="table" class="w-full text-left text-base text-body"><caption class="sr-only">${esc(caption)}</caption><thead role="rowgroup" class="border-b border-default bg-neutral-secondary-soft text-sm text-heading"><tr role="row">${head.map((h) => `<th scope="col" role="columnheader" class="px-4 py-3 font-semibold">${h}</th>`).join('')}</tr></thead><tbody role="rowgroup">${body}</tbody></table></div>`;
}

const known = new WeakMap();
/** The page of what a piece of code names: an operation, a switch of the server or an option of
    masscan, also with its value. Where a switch and an option share a name, the server is meant. */
export function entity(said, matrix) {
  if (!known.has(matrix)) known.set(matrix, new Map([['options', '--', matrix.options], ['switches', '--', matrix.switches], ['operations', '', matrix.operations]].flatMap(([kind, dashes, all]) => all.map((x) => [dashes + (x.id ?? x.name), `${kind}/${x.id ?? x.name}/`]))));
  return known.get(matrix).get(said.match(/^(--[\w-]+)(?=[ =]|$)/)?.[1] ?? said);
}

/** A sentence of a YAML source: `code` in backticks, which links to the page of what it names. */
export const rich = (text, root = '', matrix = undefined) => esc(text).replace(/`([^`]+)`/g, (_, said) => { const to = matrix && entity(said, matrix); return to ? a(root + to, mono(said)) : mono(said); });

const aliases = { rhai: 'rust', mjs: 'js', sh: 'bash', py: 'python', text: 'plaintext', '': 'plaintext' };

const spoken = { rhai: 'Rhai', sh: 'Shell', bash: 'Shell', js: 'JavaScript', mjs: 'JavaScript', python: 'Python', py: 'Python', json: 'JSON', yaml: 'YAML', graphql: 'GraphQL', ini: 'TOML', http: 'HTTP' };

/** Text to take away: a bar with what it is and a button, and the text under it, its long lines wrapped. */
export const block = (name, inner, attributes = '') => `<div class="not-format my-4 overflow-hidden rounded-base border border-default bg-neutral-secondary-soft" ${attributes}><div class="flex items-center justify-between gap-3 border-b border-default ps-4 pe-1"><span class="text-sm font-medium text-body">${name}</span><button type="button" @click="copy()" class="inline-flex min-h-11 min-w-11 items-center justify-center gap-2 rounded-base px-3 text-sm font-medium text-heading hover:bg-neutral-tertiary focus:outline-none focus-visible:ring-4 focus-visible:ring-inset focus-visible:ring-brand-medium">${icon('copy', 'size-4')}<span x-text="done ? $say('Copied') : $say('Copy')">Copy</span></button><span role="status" class="sr-only" x-text="done ? $say('Copied to the clipboard') : ''"></span></div><pre class="whitespace-pre-wrap wrap-anywhere p-4 text-sm leading-6 text-heading">${inner}</pre></div>`;

/** Code, highlighted when the site is built, with a button that copies it. Where it names the server, it follows the reader's. */
export const code = (text, language = '') => block(spoken[language] ?? 'Text', `<code x-ref="text">${hljs.highlight(text, { language: aliases[language] ?? language }).value.replaceAll(usual, `<span data-server>${usual}</span>`)}</code>`, 'x-data="copy"');

/** What a call over the network needs first: a server, at an address the reader can change. `when` says in the page's script whether it is needed. */
export const serving = (when, next = '', more = '') => `<div data-serving x-data="server" x-show="${when}" x-cloak class="my-4"><p class="font-medium text-heading">Start the server in another terminal</p>${code(more ? `${starts} ${more}` : starts, 'sh')}
<div class="flex flex-wrap items-center gap-x-4 gap-y-2"><label class="inline-flex items-center gap-3"><span class="font-medium text-heading">Address</span><input type="text" x-model="said" spellcheck="false" autocomplete="off" :aria-invalid="String(!fits)" class="${css.field} w-48 font-mono"></label><p class="min-w-60 flex-1" role="status" x-text="fits ? $say('Another program has this port? Choose a free one, and every command on this site follows.') : $say('Write a host and a port, as in 127.0.0.1:8090.')"></p></div>${next && `<p class="mt-5 font-medium text-heading">${next}</p>`}</div>`;

/** A schema in words: `integer, 0 to 65535`. */
export function type(schema) {
  if (schema.anyOf) return schema.anyOf.map(type).join(' or ');
  if (schema.const !== undefined) return mono(schema.const);
  if (schema.enum) return `one of ${schema.enum.filter((v) => v !== null).map(mono).join(', ')}`;
  const kinds = [schema.type].flat();
  const kind = kinds.find((k) => k !== 'null') ?? 'any';
  const least = schema.minimum ?? (schema.exclusiveMinimum !== undefined ? `above ${schema.exclusiveMinimum}` : undefined);
  const range = schema.maximum === undefined ? (least === undefined ? '' : `, from ${least}`) : `, ${least ?? 'up'} to ${schema.maximum.toLocaleString('en-US')}`;
  const said = kind === 'array' ? `list of ${type(schema.items)}` : `${{ string: 'text', boolean: 'yes or no', number: 'number', integer: 'integer', object: 'object', any: 'any value' }[kind]}${range}`;
  return kinds.includes('null') ? `${said}, or nothing` : said;
}

/** The properties of a schema, one row each, the nested ones under their parent. */
export function properties(schema, named = (name) => mono(name), path = '') {
  return Object.entries(schema.properties ?? {}).flatMap(([name, shape]) => {
    const inner = shape.type === 'array' ? shape.items : shape;
    return [[path ? `${mono(path + name)}` : named(name), type(shape), rich(shape.description ?? ''), shape.default === undefined ? (schema.required?.includes(name) ? 'required' : '') : mono(JSON.stringify(shape.default))],
      ...properties(inner, named, `${path}${name}${shape.type === 'array' ? '[]' : ''}.`)];
  });
}

/** A visual: its name, its controls, full screen, and whatever `inner` draws into. */
export function figure({ id, component, name, about = '', controls = '', inner, under = '' }) {
  return `<figure id="${id}" x-data="${component}" class="not-format my-6" :class="full ? 'fixed inset-0 z-50 m-0! flex flex-col overflow-auto bg-neutral-primary p-4' : ''" @keydown.escape.window="full && toggle()">
<div class="mb-3 flex flex-wrap items-end gap-3"><figcaption class="min-w-0 flex-1 basis-full md:basis-64"><span class="block text-lg font-semibold text-heading">${esc(name)}</span><span class="block text-base text-body">${about}</span></figcaption>${controls}
<button type="button" @click="toggle()" :aria-pressed="String(full)" class="${css.button}" x-text="full ? $say('Close') : $say('Full screen')">Full screen</button></div>
${inner}${under}</figure>`;
}
export const chart = (name, { height, head, sub, alt }, root) => figure({
  id: `chart-${name}`, component: `chart('${name}')`, name: head, about: esc(sub),
  inner: `<div x-ref="box" role="img" aria-label="${esc(alt)}" class="w-full" :class="full && 'min-h-0 flex-1'" style="height:${height}px"><img alt="" src="${root}figures/${name}-light.svg" class="dark:hidden"><img alt="" src="${root}figures/${name}-dark.svg" class="hidden dark:block"></div>`,
});
const gestures = '@keydown="key($event)" @wheel="wheel($event)" @pointerdown="drag($event)" @pointermove="drag($event)" @pointerup="drag($event)" @touchstart="touch($event)" @touchmove="touch($event)" @touchend="touch($event)"';
/** The box a node graph is drawn in, and the card it says more about. */
export const canvas = (label) => `<div x-ref="box" tabindex="0" role="application" aria-label="${esc(label)}" ${gestures} class="h-96 w-full cursor-grab touch-pan-y overflow-hidden rounded-base border border-default bg-neutral-primary-soft focus:outline-none focus:ring-4 focus:ring-brand-medium" :class="full && 'min-h-0 flex-1 touch-none'"></div>`;
export const chosen = `<p class="mt-3 flex min-h-11 flex-wrap items-center gap-3" aria-live="polite"><template x-if="chosen"><span><strong class="text-heading" x-text="chosen.label.split('\\n')[0]"></strong> <span x-text="chosen.about"></span> <a x-show="chosen.href" :href="root + chosen.href" class="${css.link}">Open its page</a></span></template></p>`;
/** Flowbite's button group. */
export const zooming = `<div role="group" aria-label="Zoom" class="inline-flex -space-x-px rounded-base shadow-xs"><button type="button" class="${css.segment}" @click="zoom(0.8)" aria-label="Zoom out">${icon('less')}</button><button type="button" class="${css.segment}" @click="zoom(1.25)" aria-label="Zoom in">${icon('more')}</button><button type="button" class="${css.segment}" @click="fit()">Fit</button></div>`;

let drawn = 0;
/** A flow chart written in Mermaid, which GitHub draws itself, drawn here by the graph component. */
export function diagram(text, name, root, leads) {
  const parts = flow(text, leads);
  const label = (id) => esc(parts.nodes.find((n) => n.id === id).label.replaceAll('\n', ': '));
  return figure({
    id: `diagram-${drawn += 1}`, component: 'flow', name, about: 'Choose a card to follow its edges.', controls: zooming,
    inner: `<script type="application/json" x-ref="parts">${JSON.stringify(parts).replaceAll('<', '\\u003c')}</script>${canvas(`${name}, as a flow chart; its text version is below`)}`,
    under: `${chosen}<details>${summary('Text version')}${table(name, ['From', 'To', 'When or with'], parts.edges.map((e) => [label(e.from), label(e.to), esc(e.label ?? '')]))}</details>`,
  });
}

export const slug = (text) => text.replace(/<[^>]+>/g, '').toLowerCase().replace(/&\w+;/g, '').replace(/[^\w\- ]/g, '').replaceAll(' ', '-');

/**
 * A Markdown file of the repository as a page: links lead to the page of what they name or to the
 * file on GitHub, the first mention of an operation in a block links to it, figures are live.
 */
export function markdown(text, { path, root, routes, matrix, figures, leads: named, shown = {}, home = '', name: about = '' }) {
  let seen = new Set();
  let heading = about;
  const anchors = new Map([...text.matchAll(/^#{2,4} (.+)$/gm)].map(([, said]) => [slug(said), said]));
  const suites = new Set(routes.values());
  // A file of tests is a suite, which has a page with what its tests did.
  const suite = (said) => { const to = said.replace(/^tests\/\w+\/(\w+)\.test\.mjs$/, 'tests/$1/'); return suites.has(to) ? to : undefined; };
  const leads = (href) => {
    // A part of a document that stands alone leads to the other parts in the whole.
    if (/^(https?:|#)/.test(href)) return home && href.startsWith('#') && !anchors.has(href.slice(1)) ? `${root}${home}${href}` : href;
    const [file, anchor] = href.split('#');
    const full = normalize(`${dirname(path)}/${file}`);
    const route = routes.get(full);
    return route === undefined ? `${repository}/blob/master/${full}` : `${root}${route}${anchor ? `#${anchor}` : ''}`;
  };
  const inline = new Marked({
    renderer: {
      heading({ tokens, depth }) { const html = this.parser.parseInline(tokens); heading = html.replace(/<[^>]+>/g, ''); return `<h${depth} id="${slug(html)}" class="scroll-mt-24">${html}</h${depth}>`; },
      paragraph({ tokens }) { seen = new Set(); return `<p>${this.parser.parseInline(tokens)}</p>`; },
      list({ items, ordered }) { const tag = ordered ? 'ol' : 'ul'; return `<${tag}>${items.map((i) => { seen = new Set(); return `<li>${this.parser.parse(i.tokens, false)}</li>`; }).join('')}</${tag}>`; },
      text(token) { return token.tokens ? this.parser.parseInline(token.tokens) : token.text; },
      table({ header, rows }) { return table('Table', header.map((c) => this.parser.parseInline(c.tokens)), rows.map((r) => { seen = new Set(); return r.map((c) => this.parser.parseInline(c.tokens)); })); },
      blockquote({ tokens }) { return `<div class="not-format"><blockquote class="my-4 max-w-3xl rounded-base border-s-4 border-brand bg-neutral-secondary-soft px-4 py-3 leading-7 text-heading [&_p]:my-0">${this.parser.parse(tokens)}</blockquote></div>`; },
      strong({ tokens }) { return `<strong>${this.parser.parseInline(tokens)}</strong>`; },
      link({ href, tokens }) { const inner = this.parser.parseInline(tokens).replace(/<\/?a\b[^>]*>/g, ''); return a(esc(leads(href)), inner); },
      codespan({ text: said }) {
        const to = entity(said, matrix) ?? suite(said);
        if (!to || seen.has(to)) return mono(said);
        seen.add(to);
        return a(root + to, mono(said));
      },
      code({ text: source, lang }) { return lang === 'mermaid' ? diagram(source, heading || 'How the parts fit together', root, named) : code(source, lang); },
      html({ text: raw }) { const part = raw.match(/data-shown="(\w+)"/)?.[1]; if (part) return shown[part]; const name = raw.match(/figures\/(\w+)-light\.svg/)?.[1]; return name ? chart(name, figures[name], root) : ''; },
    },
  });
  return `<div class="format max-w-none lg:format-lg">${inline.parse(text)}</div>`;
}

const main = [['why/', 'Why'], ['tutorial/', 'Tutorial'], ['claude/', 'Claude'], ['operations/', 'Operations'], ['docs/', 'Docs'], ['tests/', 'Evidence']];
const columns = {
  Start: [['why/', 'Why this fork'], ['for/', 'Start from your work'], ['tutorial/', 'Tutorial'], ['claude/', 'Use it in Claude'], ['features/', 'Features'], ['questions/', 'Questions']],
  Learn: [['learn/', 'The words'], ['docs/', 'Documents'], ['docs/fork/', 'What the fork changes'], ['examples/', 'Examples'], ['prompts/', 'Prompts'], ['session/', 'An example session']],
  Try: [['compose/', 'Compose a call'], ['plan/', 'Would it run?'], ['job/', 'Follow a job'], ['order/', 'The order of probes'], ['graph/', 'The contract as a graph']],
  Reference: [['operations/', 'Operations'], ['options/', 'Options'], ['switches/', 'Switches'], ['swagger/', 'Swagger UI'], ['graphiql/', 'GraphiQL'], ['data/', 'Machine-readable']],
  Evidence: [['claims/', 'Claims and their tests'], ['tests/', 'Test results'], ['coverage/', 'Coverage'], ['matrix/', 'What exists where'], ['docs/verification/', 'What it costs'], ['docs/paper/', 'The paper'], ['search/', 'Search']],
};
const bar = 'inline-flex min-h-11 items-center gap-2 rounded-base text-base font-medium hover:text-fg-brand focus:outline-none focus-visible:ring-4 focus-visible:ring-brand-medium';

/** Flowbite's mega menu: the features by group, and the figures a reader can drive. */
const mega = (root, features, groups, here) => `<li><button type="button" id="features-button" data-dropdown-toggle="features-menu" data-dropdown-placement="bottom-start" class="${bar} ${here ? 'text-fg-brand' : 'text-heading'} w-full justify-between max-md:px-3">Features ${icon('down', 'size-4')}</button>
<div id="features-menu" class="z-50 hidden max-h-[75vh] w-[calc(100vw-2rem)] max-w-5xl overflow-y-auto rounded-base border border-default bg-neutral-primary-medium p-5 shadow-lg"><div class="grid gap-6 md:grid-cols-2 lg:grid-cols-4" aria-labelledby="features-button">${[...Object.entries(groups).map(([id, [title]]) => [title, features.filter((f) => f.group === id).map((f) => [`features/${f.id}/`, f.title, f.icon])]), ['Try it', columns.Try.map(([to, text]) => [to, text, 'play'])]].map(([title, links]) => `<div><p class="mb-2 text-sm font-semibold uppercase tracking-wide text-heading">${title}</p><ul>${links.map(([to, text, name]) => `<li><a href="${root}${to}" class="flex min-h-11 items-center gap-3 rounded-base px-2 text-base text-body hover:bg-neutral-tertiary hover:text-heading"><span class="text-fg-brand">${icon(name)}</span>${esc(text)}</a></li>`).join('')}</ul></div>`).join('')}</div><p class="mt-4 border-t border-default pt-2">${a(`${root}features/`, 'All features', 'row')}</p></div></li>`;

/** The search over every page. On its own page it keeps the words in the address. */
export const search = (own) => `<label class="mb-4 block"><span class="mb-1 block text-base font-medium text-heading">Search every page</span><input type="search" x-ref="words" x-model="want" class="${css.field}"></label><p role="status" class="mb-3" x-text="says"></p><ul class="${own ? 'space-y-4' : 'max-h-[50vh] space-y-2 overflow-y-auto'}"><template x-for="hit in hits" :key="hit.route"><li class="${own ? css.card : 'rounded-base border border-default p-3'}"><a class="${css.row}" :href="root + hit.route" :hreflang="hit.lang" :lang="hit.lang" x-text="hit.title"></a><p :lang="hit.lang" x-text="hit.lead"></p></li></template></ul>`;
const finder = `<div id="find" tabindex="-1" aria-hidden="true" aria-label="Search" class="fixed inset-0 z-50 hidden h-full max-h-full w-full items-start justify-center overflow-y-auto overflow-x-hidden p-4"><div class="relative mt-12 w-full max-w-2xl rounded-base border border-default bg-neutral-primary-soft p-5 shadow-lg" x-data="search(false)" @find.window="load()"><div class="mb-4 flex items-center justify-between border-b border-default pb-3"><h2 class="text-xl font-semibold text-heading">Search</h2><button type="button" data-modal-hide="find" class="inline-flex size-11 items-center justify-center rounded-base text-body hover:bg-neutral-tertiary hover:text-heading focus:outline-none focus-visible:ring-4 focus-visible:ring-brand-medium">${icon('cross')}<span class="sr-only">Close</span></button></div>${search(false)}</div></div>`;

/** What a long page holds, beside it on a wide screen: read from its own headings. */
const contents = (html) => [...html.matchAll(/<h2 (?:class="[^"]*" )?id="([^"]+)"[^>]*>([\s\S]*?)<\/h2>/g)].map(([, id, text]) => [id, text.replace(/<[^>]+>/g, '').trim()]);

/** A whole page. `trail` holds its ancestors as [route, name]; `toc` lists its parts beside it. */
export function page({ route, title, lead, html, trail = [], wide = false, toc = false, header, after = '', facts }, { commit, date, features, groups, site }) {
  const root = '../'.repeat(route.split('/').length - 1) || './';
  const nav = main.map(([href, text]) => ({ href: root + href, text, current: route.startsWith(href) && !main.some(([other]) => other.length > href.length && route.startsWith(other)) ? 'aria-current="page"' : '' }));
  const about = 'masscan with an HTTP API, MCP, WebMCP, GraphQL and one command line, all derived from one contract.';
  const crumbs = route && fill('breadcrumb', { home: root, home_text: 'Home', current: esc(title), items: each('breadcrumb-item', trail.map(([to, text]) => ({ href: root + to, text: esc(text) }))) });
  const body = html(root);
  const parts = toc ? contents(body) : [];
  const beside = parts.length > 2 ? `<div class="gap-10 xl:grid xl:grid-cols-[minmax(0,1fr)_15rem]"><div class="min-w-0 [&>h2:first-child]:mt-0">${body}</div><aside class="hidden xl:block"><nav data-toc aria-label="On this page" class="sticky top-24 max-h-[calc(100vh-8rem)] overflow-y-auto border-s border-default ps-4"><p class="mb-2 text-sm font-semibold uppercase tracking-wide text-heading">On this page</p><ul>${parts.map(([id, text]) => `<li><a href="#${id}" class="flex min-h-11 items-center text-base text-body hover:text-heading data-here:font-medium data-here:text-fg-brand">${text}</a></li>`).join('')}</ul></nav></aside></div>` : body;
  const tools = `<span class="max-lg:hidden" data-languages="${bar} min-w-11 justify-center px-2 text-body"></span><button type="button" x-data @click="$dispatch('find')" data-find data-modal-target="find" data-modal-toggle="find" class="${bar} min-w-11 justify-center px-2 text-body">${icon('search')}<span class="sr-only">Search, Ctrl or Cmd with K</span></button>${fill('theme-toggle', { label: 'Dark mode' })}`;
  const column = ([name, links]) => fill('footer-column', { title: name, links: each('footer-link', links.map(([href, text]) => ({ href: root + href, text }))) });
  return `<!doctype html>
<html lang="en" data-root="${root}">
<head>
${fill('head', { stylesheet: `${root}assets/site.css`, theme_color: '#1d4ed8' })}
<title>${esc(route ? `${title} - masscan, derived` : title)}</title>
<meta name="description" content="${esc(lead)}">
${facts ? `<script type="application/ld+json">${JSON.stringify({ '@context': 'https://schema.org', ...facts, ...(facts.inDefinedTermSet ? { inDefinedTermSet: site + facts.inDefinedTermSet } : {}) }).replaceAll('<', '\\u003c')}</script>\n` : ''}<link rel="icon" href="${root}assets/icon.svg" type="image/svg+xml">
</head>
<body class="bg-neutral-primary font-sans text-base text-body antialiased">
${fill('skip-link', { text: 'Skip to the content' })}
${fill('navbar', { home: root, mark: 'm', name: 'masscan', nav_items: mega(root, features, groups, route.startsWith('features/')) + each('nav-item', nav) + `<li class="lg:hidden" data-languages="${bar} w-full px-3 text-heading md:px-0"></li>`, theme_toggle: tools, actions: `<span class="max-lg:hidden">${fill('nav-cta', { href: repository, text: 'GitHub' })}</span>`, menu_label: 'Open the main menu' })}
<main id="main" class="overflow-x-clip pt-16"><div class="mx-auto ${wide ? 'max-w-screen-2xl' : 'max-w-screen-xl'} px-4 ${route ? 'py-8 lg:py-12' : ''} lg:px-6">
${route ? header(root, crumbs) : ''}
${beside}${after}
</div></main>
${finder}
${fill('footer', { home: root, mark: 'm', name: 'masscan', about, columns: Object.entries(columns).map(column).join('\n'), legal: `AGPL-3.0. Built from ${a(`${repository}/commit/${commit}`, mono(commit.slice(0, 7)))} on ${date}.`, credits: `A fork of ${a('https://github.com/robertdavidgraham/masscan', 'masscan')}.` })}
${fill('scripts', { flowbite_js: `${root}assets/flowbite.js`, app_js: `${root}assets/app.js` })}
</body>
</html>
`;
}
