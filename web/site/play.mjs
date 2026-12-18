// The interactive figures, each once, so that a page of its own and a feature page show the same.
// Every one has a text beside it that says the same without scripts.
import { surfaces } from '../figures.mjs';
import { block, canvas, chosen, css, esc, figure, mono, zooming } from './html.mjs';
import { icon } from './icons.mjs';

const label = (text, control, about = '') => `<label class="block"><span class="mb-1 block text-base font-medium text-heading">${text}</span>${control}${about && `<span class="mt-1 block text-base text-body">${about}</span>`}</label>`;
const slider = (name, text, min, max) => label(`${text}: <span x-text="${name}"></span>`, `<input type="range" min="${min}" max="${max}" x-model.number="${name}" class="h-11 w-full min-w-32 accent-brand">`);
const quiet = '<noscript><p class="my-3">This figure needs scripts. The text on this page says the same.</p></noscript>';
const group = (title, html) => `<fieldset class="${css.card}"><legend class="float-start mb-3 w-full text-lg font-semibold text-heading">${title}</legend><div class="clear-both space-y-4">${html}</div></fieldset>`;

export const contract = ({ matrix }) => figure({
  id: 'contract', component: 'graph', name: 'From a surface to an answer', about: 'Choose a card to follow its edges. Ctrl or Cmd with the wheel, or two fingers, zoom; a drag moves the drawing. A narrow screen leaves out the answers.',
  controls: `<label class="block"><span class="mb-1 block text-base font-medium text-heading">Operations</span><select x-model="group" class="${css.field}">${[...new Set(matrix.operations.map((o) => o.id.split('.')[0]))].map((g) => `<option>${g}</option>`).join('')}</select></label>${zooming}`,
  inner: canvas('The contract as a graph; a table has the same'), under: chosen,
});

export const order = () => figure({
  id: 'probes', component: 'order', name: 'One square is one port of one address', about: 'A column is an address, a row a port. Squares fade with age.',
  inner: '<canvas x-ref="alt" class="hidden"></canvas><div x-ref="box" role="img" aria-label="A grid of addresses and ports; the squares light up in the order masscan sends its probes" class="w-full overflow-hidden rounded-base border border-default" :class="full && \'min-h-0 flex-1\'"></div>',
  under: `<p class="my-3 text-base text-heading" aria-live="off" x-text="says"></p><div class="grid items-end gap-4 sm:grid-cols-2 lg:grid-cols-4">${slider('bits', 'Addresses, as a power of two', 1, 8)}${slider('ports', 'Ports', 1, 32)}${slider('speed', 'Probes per second', 1, 400)}${label('Seed', `<input type="number" min="0" max="999999999" x-model.number="seed" class="${css.field}">`)}</div>
<div class="mt-4 flex flex-wrap gap-3"><button type="button" class="${css.primary}" @click="playing = !playing" x-text="playing ? 'Pause' : 'Play'">Play</button><button type="button" class="${css.button}" @click="step()">One probe</button><button type="button" class="${css.button}" @click="again()">Start again</button><label class="inline-flex min-h-11 items-center gap-2"><input type="checkbox" x-model="plain" class="size-5 rounded-sm border border-default-medium text-brand"> In plain order instead</label></div>`,
});

export const compose = ({ matrix }, first = 'scan.plan') => figure({
  id: 'compose', component: `compose('${first}')`, name: 'Put a call together', about: 'Choose an operation, fill in its input, and take the call for your surface. This page sends nothing.',
  controls: label('Operation', `<select :value="id" @change="choose($el.value)" class="${css.field}">${[...new Set(matrix.operations.map((o) => o.id.split('.')[0]))].map((g) => `<optgroup label="${g}">${matrix.operations.filter((o) => o.id.startsWith(`${g}.`)).map((o) => `<option value="${o.id}"${o.id === first ? ' selected' : ''}>${esc(o.title)}</option>`).join('')}</optgroup>`).join('')}</select>`),
  inner: `${quiet}<div x-cloak x-show="tool" class="grid items-start gap-6 lg:grid-cols-2">
<form @submit.prevent class="${css.card} min-w-0 space-y-5" aria-label="The input"><p class="text-base" x-text="tool?.description"></p>
<template x-for="field in fields" :key="id + field.name"><div>
<div class="mb-1 flex items-center justify-between gap-3"><label :for="'in-' + field.name" class="text-base font-medium text-heading" x-text="field.name"></label><button type="button" @click="drop(field.name)" class="inline-flex min-h-11 min-w-11 items-center justify-center rounded-base text-body hover:bg-neutral-tertiary"><span class="sr-only" x-text="'Remove ' + field.name"></span>${icon('cross', 'size-4')}</button></div>
<template x-if="field.choices"><select :id="'in-' + field.name" @change="put(field.name, $el.value)" class="${css.field}"><template x-for="choice in field.choices" :key="choice"><option :value="choice" :selected="choice === input[field.name]" x-text="choice"></option></template></select></template>
<template x-if="!field.choices"><input type="text" :id="'in-' + field.name" :value="parts.shown(input[field.name])" @change="put(field.name, $el.value)" :aria-invalid="String(Boolean(field.wrong))" autocomplete="off" spellcheck="false" class="${css.field} font-mono"></template>
<p class="mt-1 text-base" x-text="field.about"></p><p x-show="field.wrong" role="alert" class="mt-1 text-base font-medium text-fg-danger-strong" x-text="'The server would refuse it: it ' + field.wrong + '.'"></p></div></template>
<p x-show="!fields.length">Nothing to fill in.</p>
<div x-show="more.length">${label('Add an input', `<select @change="add($el.value); $el.value = ''" class="${css.field}"><option value="">Choose one</option><template x-for="name in more" :key="name"><option :value="name" x-text="name"></option></template></select>`)}</div></form>
<div class="min-w-0"><div role="group" aria-label="Surface" class="mb-3 flex flex-wrap gap-2"><template x-for="[name] in words" :key="name"><button type="button" @click="surface = name" :aria-pressed="String(surface === name)" class="min-h-11 rounded-base border px-4 text-base font-medium" :class="surface === name ? 'border-brand bg-brand-softer text-fg-brand-strong' : 'border-default-medium bg-neutral-primary-soft text-heading hover:bg-neutral-tertiary'" x-text="name"></button></template></div>
${block('<span x-text="surface"></span>', '<code x-html="word[2]"></code>', 'role="group" aria-label="The call"')}</div></div>`,
});

const field = (name, text, kind = 'text', about = '') => label(text, `<input ${kind === 'text' ? 'type="text" spellcheck="false" autocomplete="off"' : 'type="number" min="0"'} x-model${kind === 'text' ? '' : '.number'}="${name}" class="${css.field} font-mono">`, about);
export const plan = () => figure({
  id: 'plan', component: 'plan', name: 'Would it run?', about: 'A request on one side, the limits of the operator on the other. The verdict uses the words of the server.',
  inner: `${quiet}<div x-cloak class="grid items-start gap-6 lg:grid-cols-3">
${group('The request', `${field('targets', 'Targets', 'text', 'Addresses, CIDR or first-last')}${field('ports', 'Ports', 'text', 'U: for UDP, S: for SCTP, for all ports after it')}${field('rate', 'Packets a second', 'number')}${field('retries', 'Retries', 'number')}<label class="inline-flex min-h-11 items-center gap-3"><input type="checkbox" x-model="offline" class="size-5 rounded-xs border border-default-medium text-brand"><span class="font-medium text-heading">Offline, send nothing</span></label>`)}
${group('The operator', `${field('allow', mono('--allow'))}${field('maxRate', mono('--max-rate'), 'number')}${field('maxPackets', mono('--max-packets'), 'number')}`)}
<div class="space-y-4" aria-live="polite"><div class="rounded-base border-2 p-5" :class="said.fault ? 'border-warning bg-warning-soft' : said.admitted ? 'border-success bg-success-soft' : 'border-danger bg-danger-soft'"><p class="text-xl font-bold text-heading" x-text="said.fault ? 'Cannot be read' : said.admitted ? 'Admitted' : 'Refused'"></p><p class="text-heading" x-text="said.fault ?? said.refusal ?? (offline ? 'It is rehearsed and sends nothing.' : 'Every address is inside the scope, and the limits hold.')"></p><p x-show="outside" class="mt-2 text-heading">Outside: <span class="font-mono" x-text="outside"></span></p></div>
<dl class="${css.card} space-y-3"><template x-for="[name, value] in facts" :key="name"><div class="flex items-baseline justify-between gap-4"><dt x-text="name"></dt><dd class="text-end text-xl font-bold tabular-nums text-heading" x-text="value"></dd></div></template></dl></div></div>
<p class="mb-2 mt-6 font-medium text-heading" x-cloak>Least time of this scan at other rates</p>`,
  under: '<div x-ref="box" role="img" aria-label="Line chart: the least time of the scan falls as the rate rises; rates above the limit of the operator are marked as refused" class="h-72 w-full" :class="full && \'min-h-72 flex-1\'"></div>',
});

const badge = 'inline-flex items-center rounded-sm px-2 py-0.5 text-sm font-medium';
const events = (list, empty) => `<ol class="max-h-80 overflow-y-auto ps-2"><template x-for="e in ${list}" :key="job.id + '-' + e.seq"><li class="relative border-s border-default-medium pb-3 ps-5"><span class="absolute -start-1.5 top-2 size-3 rounded-full border border-neutral-primary" :class="{ state: 'bg-brand', record: 'bg-success', progress: 'bg-neutral-quaternary' }[e.type]"></span><span class="text-body tabular-nums" x-text="e.seq"></span> <span class="${badge} bg-neutral-tertiary text-heading" x-text="e.type"></span> <span class="text-heading" x-text="e.text"></span></li></template></ol><p x-show="!${list}.length" class="text-body">${empty}</p>`;
export const job = () => figure({
  id: 'job', component: 'job', name: 'A job, and somebody who reads it', about: 'Cut the connection while it runs, and join again. Cancel the scan, and resume it. The hosts are made up.',
  inner: `${quiet}<div x-cloak class="mb-5 flex flex-wrap gap-3"><button type="button" class="${css.primary}" @click="playing = !playing" :disabled="job.ended()" x-text="playing ? 'Pause' : 'Play'">Play</button><button type="button" class="${css.button}" @click="step()" :disabled="job.ended()">One step</button><button type="button" class="${css.button}" @click="job.link()" x-text="job.online ? 'Cut the connection' : 'Connect again'"></button><button type="button" class="${css.button}" x-show="job.state === 'running'" @click="job.cancel(); playing = false">Cancel the scan</button><button type="button" class="${css.button}" x-show="job.state === 'cancelled'" @click="resume()">Resume it</button><button type="button" class="${css.button}" @click="again()">Start again</button></div>
<div x-cloak class="mb-5"><div class="mb-2 flex justify-between gap-4 text-heading"><span>Job <span x-text="job.id"></span>: <strong x-text="job.state"></strong></span><span class="tabular-nums"><span x-text="job.sent"></span> of <span x-text="job.total"></span> probes, <span x-text="job.records"></span> open</span></div><div role="progressbar" aria-label="Probes sent" aria-valuemin="0" :aria-valuemax="job.total" :aria-valuenow="job.sent" class="h-2.5 w-full rounded-full bg-neutral-quaternary"><div class="h-2.5 rounded-full bg-brand transition-all motion-reduce:transition-none" :style="{ width: job.sent / job.total * 100 + '%' }"></div></div></div>
<div x-cloak class="grid items-start gap-6 md:grid-cols-2"><section class="${css.card}"><h3 class="mb-3 text-lg font-semibold text-heading">What the server keeps</h3>${events('job.kept', 'No event yet.')}</section>
<section class="${css.card}"><h3 class="mb-3 flex flex-wrap items-center gap-2 text-lg font-semibold text-heading">What you have <span class="${badge}" :class="job.online ? 'bg-success-soft text-fg-success-strong' : 'bg-danger-soft text-fg-danger-strong'" x-text="job.online ? 'connected' : 'connection lost'"></span></h3><p class="mb-3">Next you ask for <code class="font-mono text-sm text-heading" x-text="'after=' + (job.seen.at(-1)?.seq ?? 0)"></code></p>${events('job.seen', 'Nothing arrived yet.')}</section></div>`,
});

const speakers = { you: 'You', claude: 'Claude', call: 'Tool', answer: 'Answer', shell: 'Shell', output: 'Output' };
/** The text version of a scene, and the page of each tool it calls. */
export const transcript = (scene, root) => `<ol class="space-y-4">${scene.steps.map((s) => `<li><p class="text-sm font-semibold text-heading">${speakers[s.who]}${s.operation ? `, <a class="${css.link}" href="${root}operations/${s.operation}/">${s.operation}</a>` : ''}</p><pre tabindex="0" class="whitespace-pre-wrap break-words rounded-base border border-default bg-neutral-secondary-soft p-3 font-mono text-sm leading-6 text-heading">${esc(s.text)}</pre></li>`).join('')}</ol>`;

export const cinema = ({ demo }, name = demo.title) => figure({
  id: 'cinema', component: 'player', name, about: esc(demo.about),
  controls: demo.scenes.length > 1 ? `<div role="group" aria-label="Scene" class="flex flex-wrap gap-2">${demo.scenes.map((s, i) => `<button type="button" @click="choose(${i})" :aria-pressed="String(scene === ${i})" class="min-h-11 rounded-base border px-4 text-base font-medium" :class="scene === ${i} ? 'border-brand bg-brand-softer text-fg-brand-strong' : 'border-default-medium bg-neutral-primary-soft text-heading hover:bg-neutral-tertiary'">${i + 1}. ${esc(s.title)}</button>`).join('')}</div>` : '',
  inner: `<div class="dark flex min-h-0 flex-1 flex-col overflow-hidden rounded-base border border-default bg-gray-950 shadow-xl"><div class="flex items-center gap-2 border-b border-gray-800 px-4 py-3" aria-hidden="true"><span class="size-3 rounded-full bg-red-400"></span><span class="size-3 rounded-full bg-yellow-300"></span><span class="size-3 rounded-full bg-green-400"></span><span class="ms-2 truncate font-mono text-sm text-gray-300" x-text="scenes[scene]?.title">${esc(demo.scenes[0].title)}</span></div>
<div x-ref="stage" tabindex="0" role="region" aria-label="The recorded session. Space plays and pauses, the arrow keys step." @keydown="key($event)" class="h-96 space-y-4 overflow-y-auto p-4 font-mono text-sm leading-6 text-gray-100 focus:outline-none focus-visible:ring-4 focus-visible:ring-inset focus-visible:ring-blue-400" :class="full && 'h-auto min-h-0 flex-1 text-base leading-7'">
<template x-for="s in stage" :key="scene + '-' + s.i"><div :class="{ you: 'border-s-4 border-blue-400 ps-3', shell: 'border-s-4 border-blue-400 ps-3', call: 'text-green-300', answer: 'text-gray-300', output: 'text-gray-300' }[s.who]"><span class="me-2 select-none text-gray-400" x-text="{ you: '>', shell: '$', claude: '●', call: '⏺', answer: '⎿', output: '' }[s.who]"></span><span class="whitespace-pre-wrap break-words" x-text="s.text"></span></div></template></div>
<div class="flex flex-wrap items-center gap-3 border-t border-gray-800 px-4 py-2 text-gray-200"><button type="button" @click="toggleplay()" class="inline-flex min-h-11 items-center gap-2 rounded-base bg-blue-700 px-4 text-base font-medium text-white hover:bg-blue-800" x-text="playing ? 'Pause' : 'Play'">Play</button><label class="flex min-w-40 flex-1 items-center gap-3"><span class="sr-only">Position</span><input type="range" min="0" :max="steps.length" :value="at" @input="jump($el.value)" class="h-11 w-full accent-blue-400"></label><span class="text-sm tabular-nums" x-text="says"></span><label class="flex items-center gap-2"><span class="text-sm">Speed</span><select x-model.number="speed" class="min-h-11 rounded-base border-gray-600 bg-gray-900 text-base text-gray-100"><option>1</option><option>2</option><option>4</option></select></label></div></div>`,
});

/** A map of many things; `beside` says where the same stands as a table. */
export const map = (name, kind, { title, about, alt, height }) => figure({
  id: `map-${name}`, component: `map('${name}', '${kind}')`, name: title, about,
  inner: `<div x-ref="box" role="img" aria-label="${esc(alt)}" class="relative w-full" :class="full && 'min-h-0 flex-1'" style="height:${height}px"><p class="absolute inset-0 flex items-center justify-center text-base text-body">Drawing</p></div>`,
});

const key = (entries) => `<ul class="flex flex-wrap gap-x-5 gap-y-1">${entries.map(([color, text]) => `<li class="inline-flex items-center gap-2"><span class="size-3 rounded-xs" style="background:${color}"></span>${text}</li>`).join('')}</ul>`;
export const maps = {
  options: () => map('options', 'treemap', { title: 'The map of options', about: key([['#257de0', 'typed input'], ['#f47230', 'an operation'], ['#00b894', 'set by the operator'], ['#b9b9b9', 'refused, with the reason']]), alt: 'Treemap: every option of masscan in its group, coloured by how it is reached; the table has the same', height: 560 }),
  coverage: () => map('coverage', 'treemap', { title: 'The map of the code', about: key([['#00b894', 'every line run by a test'], ['#f2a600', 'some lines not run'], ['#f47230', 'less than 90 %']]), alt: 'Treemap: every file of the fork sized by its lines and coloured by coverage; the table has the same', height: 480 }),
  costs: (operations) => map('costs', 'heatmap', { title: 'What each call costs', about: 'Median in milliseconds over loopback, coloured by its logarithm.', alt: `Heat map: the median time of each operation over ${Object.values(surfaces).slice(0, 4).join(', ')}; each operation has a table`, height: 40 + operations * 24 }),
  flow: () => map('flow', 'sankey', { title: 'Where an option goes', about: 'From its group to the way it is reached. The width of a band is the number of options.', alt: 'Sankey diagram: options from their groups to the way they are reached', height: 460 }),
};
