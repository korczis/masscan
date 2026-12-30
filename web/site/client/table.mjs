// The advanced table over rows that are already in the page: words, facets, sorting, columns, pages
// and export. What the reader chose is in the address.
import { give, lang, query } from './address.mjs';
import { say } from './say.mjs';

/** Numbers by size, everything else as a person would sort it. */
const order = (a, b) => (a !== '' && b !== '' && !Number.isNaN(a - b) ? a - b : a.localeCompare(b, lang, { numeric: true }));
/** Words as a reader may type them: without capitals, accents or háčky. */
export const folded = (text) => text.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '');
/** What a cell says. Its value is what a filter in the address names, the same in every language; a
 *  number is the same in both. */
const says = (cell) => {
  const { value } = cell.dataset;
  if (lang === 'en' || value === '' || !Number.isNaN(Number(value))) return value;
  const words = document.createTreeWalker(cell, NodeFilter.SHOW_TEXT);
  const found = [];
  while (words.nextNode()) found.push(words.currentNode.data);
  return found.join(' ').replace(/\s+/g, ' ').replace(/ (?=[,.;:)])/g, '').trim() || value;
};
const quoted = (s) => (/[",\n]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s);

export function grid(size, file) {
  let rows = [];
  let shown = [];
  return {
    want: query.get('filter', ''), picked: {}, sort: null, down: false, page: 1, pages: 1, size, hidden: [], says: '',
    init() {
      const heads = [...this.$root.querySelectorAll('thead th')];
      this.hidden = heads.flatMap((head, i) => (head.hidden ? [i] : []));
      rows = [...this.$root.querySelectorAll('[data-row]')].map((el) => {
        const cells = [...el.querySelectorAll('[data-value]')];
        const told = cells.map(says);
        return { el, values: cells.map((cell) => cell.dataset.value), told, text: folded(told.join(' ')) };
      });
      this.$root.dataset.ready = '';
      const sorted = Number(query.get('sort', 0));
      if (heads[Math.abs(sorted) - 1]) [this.sort, this.down] = [Math.abs(sorted) - 1, sorted < 0];
      heads.forEach((_, i) => { const values = query.get(`f${i}`); if (values) this.picked[i] = values.split('|'); });
      this.$watch('want', (want) => { query.set('filter', want); this.page = 1; this.draw(); });
      this.$watch('size', () => { this.page = 1; this.draw(); });
      this.draw();
    },
    draw() {
      const words = folded(this.want).split(/\s+/).filter(Boolean);
      const picked = Object.entries(this.picked).filter(([, values]) => values.length);
      shown = rows.filter((row) => words.every((w) => row.text.includes(w)) && picked.every(([i, values]) => values.includes(row.values[i])));
      if (this.sort !== null) shown.sort((a, b) => order(a.told[this.sort], b.told[this.sort]) * (this.down ? -1 : 1));
      this.pages = Math.max(1, Math.ceil(shown.length / this.size));
      const from = (this.page - 1) * this.size;
      const here = new Set(shown.slice(from, from + this.size));
      for (const row of rows) row.el.hidden = !here.has(row);
      this.$root.querySelector('table').append(...shown.map((row) => row.el));
      this.says = shown.length ? shown.length < rows.length ? say('{1} to {2} of {3}, from {4} in all', from + 1, from + here.size, shown.length, rows.length) : say('{1} to {2} of {3}', from + 1, from + here.size, shown.length) : say('None of {1} rows fits', rows.length);
    },
    /** The pages to offer: the first, the last, the ones beside this one, and a gap where some are left out. */
    get near() {
      const some = [...new Set([1, this.page - 1, this.page, this.page + 1, this.pages])].filter((n) => n >= 1 && n <= this.pages);
      return some.flatMap((n, i) => (i && n - some[i - 1] > 1 ? [{ at: n - 0.5, to: n - some[i - 1] === 2 ? n - 1 : 0 }, { at: n, to: n }] : [{ at: n, to: n }]));
    },
    by(column) {
      [this.down, this.sort] = [this.sort === column && !this.down, column];
      query.set('sort', String((column + 1) * (this.down ? -1 : 1)));
      this.draw();
    },
    pick(column, value) {
      const now = this.picked[column] ?? [];
      this.picked[column] = now.includes(value) ? now.filter((v) => v !== value) : [...now, value];
      query.set(`f${column}`, this.picked[column].join('|'));
      this.page = 1;
      this.draw();
    },
    column(i) {
      const hide = !this.hidden.includes(i);
      this.hidden = hide ? [...this.hidden, i] : this.hidden.filter((c) => c !== i);
      this.$root.querySelectorAll('thead th')[i].hidden = hide;
      for (const { el } of rows) el.querySelectorAll('[data-value]')[i].hidden = hide;
    },
    turn(by) { this.page += by; this.draw(); },
    open(button) {
      const more = button.closest('tbody').querySelector('[data-more]');
      const opened = more.toggleAttribute('data-open');
      button.setAttribute('aria-expanded', String(opened));
    },
    save(kind) {
      const names = [...this.$root.querySelectorAll('thead th')].map((head) => head.textContent.trim());
      const columns = names.flatMap((name, i) => (this.hidden.includes(i) ? [] : [[name, i]]));
      const content = kind === 'csv'
        ? [columns.map(([name]) => name), ...shown.map((row) => columns.map(([, i]) => row.told[i]))].map((line) => line.map(quoted).join(',')).join('\n')
        : JSON.stringify(shown.map((row) => Object.fromEntries(columns.map(([name, i]) => [name, row.told[i]]))), null, 2);
      give(`${file}.${kind}`, kind === 'csv' ? 'text/csv' : 'application/json', `${content}\n`);
    },
  };
}
