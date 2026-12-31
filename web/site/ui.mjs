// The larger parts of the pages, after Flowbite Pro's blocks: the advanced table, tabs, an accordion,
// a stepper, feature cards, the headline of the landing page. All are plain functions of data, and
// every fact is in the markup, so a page without scripts still says everything.
import { a, code, css, esc, named } from './html.mjs';
import { icon } from './icons.mjs';

const words = (html) => html.replace(/<[^>]+>/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
const tool = 'inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-base border border-default-medium bg-neutral-primary-soft px-4 text-base font-medium text-heading hover:bg-neutral-secondary-medium focus:outline-none focus:ring-4 focus:ring-neutral-tertiary sm:w-auto';
const menu = 'z-30 hidden max-h-80 w-72 overflow-y-auto rounded-base border border-default bg-neutral-primary-medium p-3 shadow-lg';
const box = 'size-5 rounded-xs border border-default-medium bg-neutral-secondary-medium text-brand focus:ring-2 focus:ring-brand-soft';
let made = 0;

/**
 * The advanced table. `columns` are names, or { name, facet, number, hidden }: a facet gets a filter
 * with the values found in it, a number sorts as one, a hidden column waits in the column menu.
 * `rows` are lists of markup, or { cells, more }, where `more` opens under the row. A cell may be
 * { html, value } when it sorts and filters by something else than its words.
 */
export function grid(caption, columns, rows, { size = 25, file = 'table' } = {}) {
  made += 1;
  const id = `grid-${made}`;
  const heads = columns.map((c) => (typeof c === 'string' ? { name: c } : c));
  const bodies = rows.map((row) => (Array.isArray(row) ? { cells: row } : row));
  const opens = bodies.some((b) => b.more);
  const cell = (c) => (typeof c === 'object' ? c : { html: c, value: words(String(c)) });
  const facets = heads.flatMap((h, i) => {
    if (!h.facet) return [];
    const count = new Map();
    const code = bodies.every(({ cells }) => /^<code[^>]*>[^<]*<\/code>$/.test(cell(cells[i]).html));
    for (const { cells } of bodies) { const { value } = cell(cells[i]); count.set(value, (count.get(value) ?? 0) + 1); }
    return [{ ...h, i, code, values: [...count].sort(([x], [y]) => x.localeCompare(y, 'en', { numeric: true })) }];
  });
  const body = bodies.map(({ cells, more }) => `<tbody data-row role="rowgroup" class="border-b border-default last:border-0"><tr role="row" class="hover:bg-neutral-secondary-soft">${opens ? `<td role="cell" class="w-12 ps-2">${more ? `<button type="button" x-cloak class="inline-flex size-11 items-center justify-center rounded-base text-body hover:bg-neutral-tertiary" aria-expanded="false" @click="open($el)"><span class="sr-only">Details of ${esc(cell(cells[0]).value)}</span>${icon('down')}</button>` : ''}</td>` : ''}${cells.map((c, i) => { const { html, value } = cell(c); return `<${i ? 'td role="cell"' : 'th scope="row" role="rowheader"'}${i ? named(esc(heads[i].name)) : ''} data-value="${esc(value)}" class="px-4 py-2.5 align-middle ${i ? '' : 'font-medium text-heading'} ${heads[i].number ? 'text-end tabular-nums' : ''}"${heads[i].hidden ? ' hidden' : ''}>${html}</${i ? 'td' : 'th'}>`; }).join('')}</tr>${more ? `<tr data-more role="row"><td role="cell" colspan="${heads.length + 1}" class="bg-neutral-secondary-soft px-6 py-4">${more}</td></tr>` : ''}</tbody>`).join('\n');
  return `<section id="${id}" x-data="grid(${size}, '${esc(file)}')" aria-label="${esc(caption)}" class="my-6 rounded-base border border-default bg-neutral-primary-soft shadow-xs">
<div x-cloak class="flex flex-col gap-3 border-b border-default p-4 lg:flex-row lg:items-center lg:justify-between">
<label class="relative block w-full lg:max-w-sm"><span class="sr-only">Filter ${rows.length} rows</span><span class="pointer-events-none absolute inset-y-0 start-0 flex items-center ps-3 text-body">${icon('search')}</span><input type="search" x-model="want" placeholder="Filter ${rows.length} rows" class="${css.field} ps-10"></label>
<div class="grid grid-cols-2 items-center gap-2 sm:flex sm:flex-wrap">
${facets.map((f) => `<div class="max-sm:w-full"><button type="button" data-dropdown-toggle="${id}-f${f.i}" class="${tool}">${icon('filter', 'size-4')}${esc(f.name)}<span x-show="(picked[${f.i}] ?? []).length" x-text="(picked[${f.i}] ?? []).length" class="rounded-sm bg-brand-softer px-1.5 text-sm text-fg-brand-strong"></span></button>
<div id="${id}-f${f.i}" class="${menu}"><fieldset><legend class="mb-2 text-base font-semibold text-heading">${esc(f.name)}</legend>${f.values.map(([value, count]) => `<label class="flex min-h-11 cursor-pointer items-center gap-3"><input type="checkbox" value="${esc(value)}" :checked="(picked[${f.i}] ?? []).includes($el.value)" @change="pick(${f.i}, $el.value)" class="${box}"><span class="flex-1 text-heading"${f.code ? ' translate="no"' : ''}>${esc(value || 'none')}</span><span class="text-body">${count}</span></label>`).join('')}</fieldset></div></div>`).join('\n')}
<div class="max-sm:w-full"><button type="button" data-dropdown-toggle="${id}-columns" class="${tool}">${icon('columns', 'size-4')}Columns</button>
<div id="${id}-columns" class="${menu}"><fieldset><legend class="mb-2 text-base font-semibold text-heading">Columns</legend>${heads.map((h, i) => `<label class="flex min-h-11 cursor-pointer items-center gap-3"><input type="checkbox" :checked="!hidden.includes(${i})" @change="column(${i})"${i ? '' : ' disabled'} class="${box}"><span class="text-heading">${esc(h.name)}</span></label>`).join('')}</fieldset></div></div>
<div class="max-sm:w-full"><button type="button" data-dropdown-toggle="${id}-save" class="${tool}">${icon('save', 'size-4')}Export</button>
<div id="${id}-save" class="${menu}"><ul>${['csv', 'json'].map((kind) => `<li><button type="button" @click="save('${kind}')" class="flex min-h-11 w-full items-center rounded-base px-3 text-start text-heading hover:bg-neutral-tertiary">These rows as ${kind.toUpperCase()}</button></li>`).join('')}</ul></div></div>
</div></div>
<div class="cards relative overflow-x-auto" tabindex="0" role="region" aria-label="${esc(caption)}, the rows">
<table role="table" class="w-full text-left text-base text-body"><caption class="sr-only">${esc(caption)}</caption><thead role="rowgroup" data-sorts class="border-b border-default bg-neutral-secondary-soft text-sm text-heading"><tr role="row">${opens ? '<td class="w-12"></td>' : ''}${heads.map((h, i) => `<th scope="col" role="columnheader" class="px-4 ${h.number ? 'text-end' : ''}"${h.hidden ? ' hidden' : ''} :aria-sort="sort === ${i} ? (down ? 'descending' : 'ascending') : 'none'"><button type="button" @click="by(${i})" class="inline-flex min-h-11 items-center gap-1 font-semibold">${esc(h.name)}<span class="text-body" :class="sort === ${i} && 'text-fg-brand'">${icon('sort', 'size-4')}</span></button></th>`).join('')}</tr></thead>
${body}</table></div>
<div x-cloak class="flex flex-col items-start justify-between gap-3 border-t border-default p-4 md:flex-row md:items-center"><p role="status" x-text="says" class="text-base"></p>
<div class="flex flex-wrap items-center gap-3"><label class="inline-flex items-center gap-2"><span>Rows</span><select x-model.number="size" class="${css.field} w-auto pe-9">${[...new Set([10, size, 50, 100])].sort((x, y) => x - y).map((n) => `<option>${n}</option>`).join('')}<option value="100000">All</option></select></label>
<nav aria-label="Pages of ${esc(caption)}" x-show="pages > 1" class="inline-flex"><button type="button" @click="turn(-1)" :disabled="page === 1" class="${tool} w-auto! rounded-e-none disabled:opacity-60">Previous</button><span class="inline-flex min-h-11 items-center border-y border-default-medium px-4 text-heading md:hidden" x-text="$say('{1} of {2}', page, pages)"></span><template x-for="p in near" :key="p.at"><button type="button" @click="turn(p.to - page)" :disabled="!p.to" :aria-label="p.to ? $say('Page {1}', p.to) : $say('More pages')" :aria-current="p.to === page && 'page'" class="${css.segment} rounded-none! tabular-nums max-md:hidden -ms-px first-of-type:ms-0" :class="p.to === page && 'bg-brand-softer! text-fg-brand-strong!'" x-text="p.to || '…'"></button></template><button type="button" @click="turn(1)" :disabled="page === pages" class="${tool} w-auto! rounded-s-none disabled:opacity-60">Next</button></nav></div></div>
</section>`;
}

/**
 * One of several ways to say the same: Flowbite's tabs, or a list to choose from where the box is
 * narrow. The choice holds for every page. `parts` are [name, markup]; `before` stands over each.
 */
export function tabs(label, parts, before = '') {
  made += 1;
  const id = `tabs-${made}`;
  return `<div class="@container my-4" x-data="choice"><label class="mb-3 block @min-[40rem]:hidden"><span class="sr-only">${esc(label)}</span><select x-model="chosen" @change="show()" class="${css.field}">${parts.map(([name]) => `<option value="${esc(name)}">${esc(name)}</option>`).join('')}</select></label>
<div class="mb-4 hidden border-b border-default @min-[40rem]:block"><ul class="-mb-px flex flex-wrap text-center text-base font-medium" id="${id}" role="tablist" aria-label="${esc(label)}" data-tabs-toggle="#${id}-panels" data-tabs-active-classes="text-fg-brand border-brand" data-tabs-inactive-classes="text-body border-transparent hover:text-heading hover:border-default-medium">
${parts.map(([name], i) => `<li role="presentation"><button type="button" class="inline-flex min-h-11 items-center border-b-2 px-4" id="${id}-tab-${i}" data-tabs-target="#${id}-${i}" role="tab" aria-controls="${id}-${i}" aria-selected="${!i}" data-name="${esc(name)}" @click="keep('${esc(name)}')">${esc(name)}</button></li>`).join('')}</ul></div>
${before}<div id="${id}-panels" class="[&>div>:first-child]:mt-0 [&>div>:last-child]:mb-0">${parts.map(([name, html], i) => `<div id="${id}-${i}" role="tabpanel" aria-label="${esc(name)}"${i ? ' class="hidden"' : ''}>${html}</div>`).join('\n')}</div></div>`;
}

/** Flowbite's accordion, flush. `parts` are [question, markup, link to the page of the same]. */
export function accordion(parts) {
  made += 1;
  const id = `fold-${made}`;
  return `<div id="${id}" data-accordion="collapse" data-active-classes="text-heading" data-inactive-classes="text-heading" class="my-4">${parts.map(([question, html, link = ''], i) => `<h3 id="${id}-h${i}"><button type="button" class="flex min-h-14 w-full items-center justify-between gap-3 border-b border-default py-4 text-start text-lg font-medium text-heading hover:text-fg-brand focus:outline-none focus-visible:ring-4 focus-visible:ring-brand-medium" data-accordion-target="#${id}-${i}" aria-expanded="false" aria-controls="${id}-${i}"><span class="flex flex-wrap items-center gap-x-3 gap-y-1">${question}</span>${icon('down', 'size-5', 'data-accordion-icon')}</button></h3><div id="${id}-${i}" class="hidden" aria-labelledby="${id}-h${i}"><div class="max-w-3xl border-b border-default py-4 text-base leading-7">${html}${link && `<p class="mt-2">${link}</p>`}</div></div>`).join('\n')}</div>`;
}

/** What is true of one thing, as cards beside each other. `rows` are [name, markup]; those with much
    to say take the whole width and come last, so that no row is left with a hole. */
export function definitions(caption, rows) {
  const long = ([, html]) => words(html).length > 90;
  const shown = [...rows.filter((row) => !long(row)), ...rows.filter(long)];
  return `<dl aria-label="${esc(caption)}" class="my-6 flex flex-wrap gap-3">${shown.map((row) => `<div class="min-w-0 grow rounded-base border border-default bg-neutral-primary-soft p-4 shadow-xs ${long(row) ? 'basis-full' : 'basis-full sm:basis-64'}"><dt class="mb-1 text-sm font-semibold text-body">${row[0]}</dt><dd class="wrap-anywhere text-heading">${row[1]}</dd></div>`).join('')}</dl>`;
}

/** A number on a card is a question, so it leads to what it counts; one that leads nowhere is refused. */
const fact = (root, { text, to }) => {
  if (!to) throw new Error(`the fact "${text}" leads nowhere`);
  return `<a href="${root}${esc(to)}" class="relative z-10 inline-flex min-h-11 items-center rounded-base bg-neutral-tertiary px-3 text-heading underline-offset-4 hover:text-fg-brand hover:underline focus:outline-none focus-visible:ring-4 focus-visible:ring-brand-medium">${esc(text)}</a>`;
};

/** A card that leads somewhere, its whole face the target of its link. */
export const feature = (root, f) => `<article class="group relative flex flex-col ${css.card} transition hover:border-brand hover:shadow-md motion-reduce:transition-none">
<span class="mb-4 inline-flex size-11 items-center justify-center rounded-base bg-brand-softer text-fg-brand-strong">${icon(f.icon, 'size-6')}</span>
<h3 class="mb-2 text-xl font-bold tracking-tight text-heading"><a href="${root}features/${f.id}/" class="inline-flex min-h-11 min-w-11 items-center after:absolute after:inset-0 group-hover:text-fg-brand focus:outline-none focus-visible:after:rounded-base focus-visible:after:ring-4 focus-visible:after:ring-brand-medium">${esc(f.title)}</a></h3>
<p class="mb-4 flex-1 text-base leading-7">${esc(f.about)}</p>
<p class="flex flex-wrap gap-2 text-sm">${f.facts.map((said) => fact(root, said)).join('')}</p></article>`;

/** Flowbite's vertical stepper. `steps` are { id, title, html, next }; the reader ticks them off. */
export const stepper = (steps) => `<ol x-data="steps" class="relative ms-5 border-s-2 border-default">${steps.map((s, i) => `<li class="mb-12 ms-9 last:mb-0"><span class="absolute -start-[1.35rem] flex size-10 items-center justify-center rounded-full border-4 border-neutral-primary bg-neutral-tertiary text-base font-bold text-heading" :class="done.includes('${s.id}') && 'bg-success-soft! text-fg-success-strong!'">${i + 1}</span>
<h2 id="${s.id}" class="mb-2 scroll-mt-24 pt-1 text-2xl font-bold tracking-tight text-heading">${esc(s.title)}</h2>${s.html}
<div class="mt-2 flex max-w-3xl flex-wrap items-center justify-between gap-x-6">${s.next}<label class="inline-flex min-h-11 cursor-pointer items-center gap-3" x-cloak><input type="checkbox" :checked="done.includes('${s.id}')" @change="tick('${s.id}')" class="${box}"><span class="font-medium text-heading">Done</span></label></div></li>`).join('\n')}</ol>`;

/** A band across the whole page, outside the column of text. */
export const band = (html, tone = '') => `<section class="${tone} relative left-1/2 right-1/2 -mx-[50vw] w-screen"><div class="mx-auto max-w-screen-xl px-4 py-12 lg:px-6 lg:py-16">${html}</div></section>`;

/** A headline of a band, with a line under it. */
export const headline = (title, about) => `<div class="mb-8 max-w-3xl"><h2 class="mb-3 text-3xl font-extrabold tracking-tight text-heading md:text-4xl">${title}</h2><p class="text-lg leading-8">${about}</p></div>`;

/** The one command, large, with a button that copies it. */
export const command = (text) => code(text, 'sh');

/** Files a reader can take, each with where it goes. */
export const download = (root, name) => a(`${root}configs/${name}`, 'Download the file', 'row');
