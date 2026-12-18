// What every page of the site is made of: escaping, tables, code, schemas, Markdown, the layout.
import { dirname, normalize } from 'node:path/posix';
import hljs from 'highlight.js/lib/common';
import graphql from 'highlight.js/lib/languages/graphql';
import { Marked } from 'marked';
import { each, fill } from './kit/ui/slots.mjs';

hljs.registerLanguage('graphql', graphql);

export const repository = 'https://github.com/korczis/masscan';
export const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

export const css = {
  link: 'font-medium text-fg-brand underline underline-offset-2 hover:no-underline',
  row: 'inline-flex min-h-11 min-w-11 items-center font-medium text-fg-brand hover:underline',
  card: 'rounded-base border border-default bg-neutral-primary-soft p-5 shadow-xs sm:p-6',
  h2: 'mb-3 mt-10 scroll-mt-24 text-2xl font-bold tracking-tight text-heading',
  h3: 'mb-2 mt-6 scroll-mt-24 text-lg font-semibold text-heading',
  button: 'inline-flex min-h-11 items-center justify-center gap-2 rounded-base border border-default-medium bg-neutral-secondary-medium px-4 text-base font-medium text-heading hover:bg-neutral-tertiary-medium focus:outline-none focus:ring-4 focus:ring-neutral-tertiary',
  primary: 'inline-flex min-h-11 items-center justify-center rounded-base bg-brand px-5 text-base font-medium text-white hover:bg-brand-strong focus:outline-none focus:ring-4 focus:ring-brand-medium',
  field: 'block min-h-11 w-full rounded-base border border-default-medium bg-neutral-secondary-medium px-3 text-base text-heading focus:border-brand focus:ring-brand',
};

export const a = (href, text, kind = 'link') => `<a href="${href}" class="${css[kind]}">${text}</a>`;
export const mono = (text) => `<code class="rounded-sm bg-neutral-tertiary px-1 py-0.5 font-mono text-sm text-heading">${esc(text)}</code>`;
export const badge = (text, kind = 'none') => `<span class="inline-block rounded-sm px-2 py-0.5 text-sm font-medium ${{
  good: 'bg-success-soft text-fg-success-strong', bad: 'bg-danger-soft text-fg-danger-strong', info: 'bg-brand-softer text-fg-brand-strong', none: 'bg-neutral-tertiary text-heading',
}[kind]}">${esc(text)}</span>`;
export const card = (title, body, id = '') => `<section class="${css.card}"${id && ` id="${id}"`}><h2 class="mb-3 text-xl font-bold tracking-tight text-heading">${title}</h2>${body}</section>`;

/** A table that scrolls inside its own box. Cells are markup; `filter` gives it a search field. */
export function table(caption, head, rows, filter = false) {
  const body = rows.map((cells) => `<tr class="border-b border-default last:border-0"${filter ? ' x-show="fits($el)"' : ''}>${cells.map((c, i) => `<${i ? 'td' : 'th scope="row"'} class="px-4 py-2.5 ${filter ? 'align-middle' : 'align-top'} ${i ? '' : 'font-medium text-heading'}">${c}</${i ? 'td' : 'th'}>`).join('')}</tr>`).join('\n');
  const box = `<div class="relative overflow-x-auto rounded-base border border-default" tabindex="0" role="region" aria-label="${esc(caption)}">
<table class="w-full text-left text-base text-body"><caption class="sr-only">${esc(caption)}</caption><thead class="border-b border-default bg-neutral-secondary-soft text-sm text-heading"><tr>${head.map((h) => `<th scope="col" class="px-4 py-3 font-semibold">${h}</th>`).join('')}</tr></thead><tbody>${body}</tbody></table></div>`;
  if (!filter) return box;
  return `<div x-data="filter"><label class="mb-4 block max-w-md"><span class="mb-1 block text-base font-medium text-heading">Filter ${rows.length} rows</span><input type="search" x-model="want" class="${css.field}"></label>${box}</div>`;
}

const aliases = { mjs: 'js', sh: 'bash', py: 'python', text: 'plaintext', '': 'plaintext' };

/** Code, highlighted when the site is built, with a button that copies it. */
export function code(text, language = '') {
  const shown = hljs.highlight(text, { language: aliases[language] ?? language }).value;
  return `<div class="relative my-4" x-data="copy"><button type="button" @click="copy()" class="absolute end-1 top-1 inline-flex min-h-11 min-w-11 items-center justify-center rounded-base bg-neutral-secondary-soft px-2 text-sm font-medium text-body hover:bg-neutral-tertiary" x-text="done ? 'Copied' : 'Copy'">Copy</button><pre tabindex="0" class="overflow-x-auto rounded-base border border-default bg-neutral-secondary-soft p-4 max-sm:pt-12 sm:pe-20 text-sm leading-6 text-heading"><code x-ref="text">${shown}</code></pre></div>`;
}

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
    return [[path ? `${mono(path + name)}` : named(name), type(shape), esc(shape.description ?? ''), shape.default === undefined ? (schema.required?.includes(name) ? 'required' : '') : mono(JSON.stringify(shape.default))],
      ...properties(inner, named, `${path}${name}${shape.type === 'array' ? '[]' : ''}.`)];
  });
}

/** A visual: its name, its controls, full screen, and whatever `inner` draws into. */
export function figure({ id, component, name, about = '', controls = '', inner, under = '' }) {
  return `<figure id="${id}" x-data="${component}" class="my-6" :class="full ? 'fixed inset-0 z-50 m-0! flex flex-col overflow-auto bg-neutral-primary p-4' : ''" @keydown.escape.window="full && toggle()">
<div class="mb-3 flex flex-wrap items-end gap-3"><figcaption class="min-w-0 flex-1 basis-64"><span class="block text-lg font-semibold text-heading">${esc(name)}</span><span class="block text-base text-body">${about}</span></figcaption>${controls}
<button type="button" @click="toggle()" :aria-pressed="String(full)" class="${css.button}" x-text="full ? 'Close' : 'Full screen'">Full screen</button></div>
${inner}${under}</figure>`;
}
const hidden = 'class="absolute inset-0 flex items-center justify-center text-base text-body"';
export const chart = (name, { height, head, sub, alt }, root) => figure({
  id: `chart-${name}`, component: `chart('${name}')`, name: head, about: esc(sub),
  inner: `<div x-ref="box" role="img" aria-label="${esc(alt)}" class="w-full" :class="full && 'min-h-0 flex-1'" style="height:${height}px"><img alt="" src="${root}figures/${name}-light.svg" class="dark:hidden"><img alt="" src="${root}figures/${name}-dark.svg" class="hidden dark:block"></div>`,
});
let drawn = 0;
const diagram = (text) => figure({
  id: `diagram-${drawn += 1}`, component: 'diagram', name: 'How the parts fit together',
  inner: `<div x-ref="box" role="img" aria-label="Flow chart; its text version is below" class="relative flex min-h-64 justify-center overflow-x-auto rounded-base border border-default bg-neutral-primary-soft p-4" :class="full && 'min-h-0 flex-1'"><p ${hidden}>Drawing</p></div>`,
  under: `<details class="mt-2"><summary class="inline-flex min-h-11 cursor-pointer items-center font-medium text-heading">Text version</summary><pre x-ref="text" tabindex="0" class="overflow-x-auto rounded-base border border-default bg-neutral-secondary-soft p-4 text-sm text-heading">${esc(text)}</pre></details>`,
});

const slug = (text) => text.replace(/<[^>]+>/g, '').toLowerCase().replace(/&\w+;/g, '').replace(/[^\w\- ]/g, '').replaceAll(' ', '-');

/**
 * A Markdown file of the repository as a page: links lead to the page of what they name or to the
 * file on GitHub, the first mention of an operation in a block links to it, figures are live.
 */
export function markdown(text, { path, root, routes, operations, figures }) {
  let seen = new Set();
  const leads = (href) => {
    if (/^(https?:|#)/.test(href)) return href;
    const [file, anchor] = href.split('#');
    const full = normalize(`${dirname(path)}/${file}`);
    const route = routes.get(full);
    return route === undefined ? `${repository}/blob/master/${full}` : `${root}${route}${anchor ? `#${anchor}` : ''}`;
  };
  const inline = new Marked({
    renderer: {
      heading({ tokens, depth }) { const html = this.parser.parseInline(tokens); return `<h${depth} id="${slug(html)}" class="${depth > 2 ? css.h3 : css.h2}">${html}</h${depth}>`; },
      paragraph({ tokens }) { seen = new Set(); return `<p class="my-4 max-w-3xl text-base leading-7 text-body">${this.parser.parseInline(tokens)}</p>`; },
      list({ items, ordered }) { const tag = ordered ? 'ol' : 'ul'; return `<${tag} class="my-4 max-w-3xl ${ordered ? 'list-decimal' : 'list-disc'} space-y-2 ps-6 text-base leading-7 text-body">${items.map((i) => { seen = new Set(); return `<li>${this.parser.parse(i.tokens, false)}</li>`; }).join('')}</${tag}>`; },
      text(token) { return token.tokens ? this.parser.parseInline(token.tokens) : token.text; },
      table({ header, rows }) { return `<div class="my-4">${table('Table', header.map((c) => this.parser.parseInline(c.tokens)), rows.map((r) => { seen = new Set(); return r.map((c) => this.parser.parseInline(c.tokens)); }))}</div>`; },
      strong({ tokens }) { return `<strong class="font-semibold text-heading">${this.parser.parseInline(tokens)}</strong>`; },
      link({ href, tokens }) { const inner = this.parser.parseInline(tokens).replace(/<\/?a\b[^>]*>/g, ''); return a(esc(leads(href)), inner); },
      codespan({ text: said }) {
        if (!operations.has(said) || seen.has(said)) return mono(said);
        seen.add(said);
        return a(`${root}operations/${said}/`, mono(said));
      },
      code({ text: source, lang }) { return lang === 'mermaid' ? diagram(source) : code(source, lang); },
      html({ text: raw }) { const name = raw.match(/figures\/(\w+)-light\.svg/)?.[1]; return name ? chart(name, figures[name], root) : ''; },
    },
  });
  return inline.parse(text);
}

const main = [['docs/fork/', 'The fork'], ['operations/', 'Operations'], ['examples/', 'Examples'], ['docs/', 'Docs'], ['tests/', 'Tests'], ['docs/verification/', 'Cost']];
const columns = {
  Reference: [['operations/', 'Operations'], ['options/', 'Options'], ['switches/', 'Switches'], ['swagger/', 'Swagger UI'], ['graphiql/', 'GraphiQL']],
  Understand: [['docs/fork/', 'What the fork changes'], ['graph/', 'The contract as a graph'], ['order/', 'The order of probes'], ['examples/', 'Examples'], ['docs/', 'All documents']],
  Evidence: [['tests/', 'Test results'], ['coverage/', 'Coverage'], ['matrix/', 'What exists where'], ['search/', 'Search'], ['data/', 'Machine-readable']],
};

/** A whole page. `trail` holds its ancestors as [route, name]. */
export function page({ route, title, lead, html, trail = [], wide = false }, { commit, date }) {
  const root = '../'.repeat(route.split('/').length - 1) || './';
  const nav = main.map(([href, text]) => ({ href: root + href, text, current: route.startsWith(href) && !main.some(([other]) => other.length > href.length && route.startsWith(other)) ? 'aria-current="page"' : '' }));
  const about = 'masscan with an HTTP API, MCP, WebMCP, GraphQL and one command line, all derived from one contract.';
  const crumbs = route && fill('breadcrumb', { home: root, home_text: 'Home', current: esc(title), items: each('breadcrumb-item', trail.map(([to, text]) => ({ href: root + to, text: esc(text) }))) });
  const column = ([name, links]) => fill('footer-column', { title: name, links: each('footer-link', links.map(([href, text]) => ({ href: root + href, text }))) });
  return `<!doctype html>
<html lang="en" data-root="${root}">
<head>
${fill('head', { stylesheet: `${root}assets/site.css`, theme_color: '#1d4ed8' })}
<title>${esc(route ? `${title} - masscan, derived` : title)}</title>
<meta name="description" content="${esc(lead)}">
<link rel="icon" href="${root}assets/icon.svg" type="image/svg+xml">
</head>
<body class="bg-neutral-primary font-sans text-base text-body antialiased">
${fill('skip-link', { text: 'Skip to the content' })}
${fill('navbar', { home: root, mark: 'm', name: 'masscan', nav_items: each('nav-item', nav), theme_toggle: fill('theme-toggle', { label: 'Dark mode' }), actions: fill('nav-cta', { href: repository, text: 'GitHub' }), menu_label: 'Open the main menu' })}
<main id="main" class="pt-16"><div class="mx-auto ${wide ? 'max-w-screen-2xl' : 'max-w-screen-xl'} px-4 py-8 lg:px-6 lg:py-12">
${crumbs}${route ? `<h1 class="mb-3 text-3xl font-extrabold tracking-tight text-heading md:text-4xl">${esc(title)}</h1><p class="mb-8 max-w-3xl text-lg text-body">${esc(lead)}</p>` : ''}
${html(root)}
</div></main>
${fill('footer', { home: root, mark: 'm', name: 'masscan', about, columns: Object.entries(columns).map(column).join('\n'), legal: `AGPL-3.0. Built from ${a(`${repository}/commit/${commit}`, commit.slice(0, 7))} on ${date}.`, credits: `A fork of ${a('https://github.com/robertdavidgraham/masscan', 'masscan')}.` })}
${fill('scripts', { flowbite_js: `${root}assets/flowbite.js`, app_js: `${root}assets/app.js` })}
</body>
</html>
`;
}
