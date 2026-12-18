// The one door to CodeMirror: an editor for scripts in Rhai and for packet filters. What it
// completes and explains comes from the server's contract; what it marks comes from the server's
// own compiler.
import { acceptCompletion, autocompletion, closeBrackets, closeBracketsKeymap, completionKeymap } from '@codemirror/autocomplete';
import { defaultKeymap, history, historyKeymap } from '@codemirror/commands';
import { HighlightStyle, StreamLanguage, bracketMatching, indentOnInput, indentUnit, syntaxHighlighting } from '@codemirror/language';
import { lintGutter, lintKeymap, linter } from '@codemirror/lint';
import { EditorState, StateEffect, StateField } from '@codemirror/state';
import { Decoration, EditorView, hoverTooltip, keymap, lineNumbers } from '@codemirror/view';
import { tags } from '@lezer/highlight';

const KEYWORDS = ['break', 'catch', 'const', 'continue', 'do', 'else', 'false', 'fn', 'for', 'if', 'in', 'let', 'loop', 'private', 'return', 'switch', 'this', 'throw', 'true', 'try', 'until', 'while'];
const underscored = (name) => name.replaceAll('-', '_');

const rhai = (known) => StreamLanguage.define({
  name: 'rhai',
  startState: () => ({ open: '' }),
  token(stream, state) {
    if (state.open) {
      const end = state.open === '/*' ? '*/' : state.open;
      const kind = end === '*/' ? 'comment' : 'string';
      while (!stream.eol()) { if (stream.match(end)) { state.open = ''; return kind; } if (stream.next() === '\\') stream.next(); }
      if (end === '"' || end === "'") state.open = '';
      return kind;
    }
    if (stream.eatSpace()) return null;
    if (stream.match(/^\/\/.*/)) return 'comment';
    const opening = stream.match(/^(\/\*|["'`])/);
    if (opening) { [state.open] = opening; return opening[0] === '/*' ? 'comment' : 'string'; }
    if (stream.match(/^(0x[\da-f_]+|\d[\d_]*(\.\d+)?)/i)) return 'number';
    const word = stream.match(/^[A-Za-z_]\w*/);
    if (!word) { stream.next(); return 'operator'; }
    if (KEYWORDS.includes(word[0])) return 'keyword';
    return known.some((f) => f.name === word[0]) ? 'variableName.function' : 'variableName';
  },
  languageData: { commentTokens: { line: '//', block: { open: '/*', close: '*/' } }, closeBrackets: { brackets: ['(', '[', '{', '"', '`'] } },
});

const filter = (known) => {
  const kinds = { keyword: 'keyword', protocol: 'variableName.function', number: 'atom', 'left-out': 'invalid' };
  return StreamLanguage.define({
    name: 'filter',
    token(stream) {
      if (stream.eatSpace()) return null;
      const word = stream.match(/^[\w.:-]+/);
      if (!word) { stream.next(); return 'operator'; }
      return kinds[known.find((w) => w.name === word[0].toLowerCase())?.kind] ?? 'number';
    },
  });
};

/** The function whose map `text` ends in: `scan_plan(#{ range: [], ` is inside scan_plan. */
function calling(text) {
  let depth = 0;
  for (let i = text.length - 1; i > 0; i -= 1) {
    if ('}])'.includes(text[i])) depth += 1;
    else if ('{[('.includes(text[i])) {
      if (depth === 0) return text[i] === '{' && text[i - 1] === '#' ? text.slice(0, i - 1).match(/(\w+)\s*\(\s*$/)?.[1] : null;
      depth -= 1;
    }
  }
  return null;
}

const languages = {
  rhai: {
    of: rhai,
    complete: (known) => (context) => {
      const word = context.matchBefore(/\w*/);
      const before = context.state.sliceDoc(0, word.from);
      const within = /[{,]\s*$/.test(before) && known.find((f) => f.name === calling(before));
      if (word.from === word.to && !context.explicit && !within) return null;
      const options = within
        ? within.inputs.map((i) => ({ label: underscored(i.name), apply: `${underscored(i.name)}: `, type: 'property', detail: i.required ? `${i.type}, required` : i.type, info: i.description, boost: i.required ? 1 : 0 }))
        : [...known.map((f) => ({ label: f.name, type: 'function', detail: f.effect, info: f.description, apply: f.inputs.length ? `${f.name}(#{  })` : `${f.name}(` })), ...KEYWORDS.map((label) => ({ label, type: 'keyword' }))];
      return { from: word.from, options, validFor: /^\w*$/ };
    },
    word: /\w+/g,
    about: (known, name) => { const f = known.find((x) => x.name === name); return f && `${f.signature}\n${f.description}`; },
  },
  filter: {
    of: filter,
    complete: (known) => (context) => {
      const word = context.matchBefore(/[\w-]*/);
      if (word.from === word.to && !context.explicit) return null;
      return { from: word.from, options: known.filter((w) => w.kind !== 'left-out').map((w) => ({ label: w.name, type: 'keyword', detail: w.value === null ? w.kind : `${w.kind} ${w.value}` })), validFor: /^[\w-]*$/ };
    },
    word: /[\w-]+/g,
    about: (known, name) => { const w = known.find((x) => x.name === name); return w && (w.kind === 'left-out' ? `${w.name} is not supported here` : `${w.kind} ${w.name}${w.value === null ? '' : ` is ${w.value}`}`); },
  },
};

const colours = HighlightStyle.define([
  { tag: tags.keyword, color: 'var(--color-fg-brand-strong)', fontWeight: '600' },
  { tag: [tags.string, tags.atom], color: 'var(--color-fg-success-strong)' },
  { tag: tags.number, color: 'var(--color-fg-warning)' },
  { tag: tags.comment, color: 'var(--color-body)', fontStyle: 'italic' },
  { tag: tags.function(tags.variableName), color: 'var(--color-fg-brand)' },
  { tag: tags.invalid, color: 'var(--color-fg-danger-strong)', textDecoration: 'underline' },
]);
const look = EditorView.theme({
  '&': { color: 'var(--color-heading)', backgroundColor: 'var(--color-neutral-primary)', fontSize: '16px', height: '100%', minHeight: '6rem' },
  '&.cm-focused': { outline: '2px solid var(--color-brand)' },
  '.cm-scroller': { fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace', lineHeight: '1.5' },
  '.cm-content': { caretColor: 'var(--color-heading)' },
  '.cm-gutters': { backgroundColor: 'var(--color-neutral-secondary-soft)', color: 'var(--color-body)', border: 'none' },
  '.cm-marked': { backgroundColor: 'var(--color-brand-softer)', outline: '1px solid var(--color-fg-brand)' },
  '.cm-marked span': { color: 'var(--color-fg-brand-strong)' },
  '.cm-tooltip': { backgroundColor: 'var(--color-neutral-primary-soft)', color: 'var(--color-heading)', border: '1px solid var(--color-default-medium)', maxWidth: 'min(32rem, 90vw)' },
  '.cm-tooltip-autocomplete ul li[aria-selected]': { backgroundColor: 'var(--color-brand)', color: '#fff' },
  '.cm-about': { padding: '.5rem .75rem', whiteSpace: 'pre-wrap' },
});

const marking = StateEffect.define();
const marked = StateField.define({
  create: () => Decoration.none,
  update(now, { changes, effects }) {
    const effect = effects.find((e) => e.is(marking));
    if (!effect) return changes.empty ? now : Decoration.none;
    const [from, to] = effect.value;
    return from < to ? Decoration.set([Decoration.mark({ class: 'cm-marked' }).range(from, to)]) : Decoration.none;
  },
  provide: (field) => EditorView.decorations.from(field),
});

/**
 * Opens an editor in `parent`. `check` answers with findings (line, column, severity, message),
 * `change` hears every edit, `run` is what Ctrl or Cmd with Enter does. Tab leaves the editor.
 */
export function openEditor({ parent, text, label, language, known, check, change, run }) {
  const { of, complete, word, about } = languages[language];
  const place = ({ doc }, { line, column }) => { const l = doc.line(Math.min(line, doc.lines)); return Math.min(l.from + column - 1, l.to); };
  const findings = async (view) => (await check(view.state.doc.toString())).map(({ severity, message, ...at }) => {
    const from = place(view.state, at);
    return { from, to: view.state.wordAt(from)?.to ?? from, severity, message };
  });
  const view = new EditorView({
    parent,
    state: EditorState.create({
      doc: text,
      extensions: [
        keymap.of([{ key: 'Mod-Enter', run: () => { run(); return true; } }, { key: 'Tab', run: acceptCompletion }, ...closeBracketsKeymap, ...defaultKeymap, ...historyKeymap, ...completionKeymap, ...lintKeymap]),
        lineNumbers(), history(), bracketMatching(), closeBrackets(), indentOnInput(), indentUnit.of('    '), lintGutter(), marked, look, EditorView.lineWrapping,
        of(known), syntaxHighlighting(colours), autocompletion({ override: [complete(known)] }), linter(findings, { delay: 300 }),
        hoverTooltip(({ state }, pos) => {
          const { from, text: line } = state.doc.lineAt(pos);
          const found = [...line.matchAll(word)].find((m) => from + m.index <= pos && pos <= from + m.index + m[0].length);
          const told = found && about(known, found[0]);
          return told ? { pos: from + found.index, end: from + found.index + found[0].length, create: () => { const dom = document.createElement('div'); dom.className = 'cm-about'; dom.textContent = told; return { dom }; } } : null;
        }),
        EditorView.contentAttributes.of({ 'aria-label': label }),
        EditorView.updateListener.of((update) => { if (update.docChanged) change(update.state.doc.toString()); }),
      ],
    }),
  });
  return {
    view,
    text: () => view.state.doc.toString(),
    set: (next) => view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: next } }),
    /** Marks characters, counted as the server does: one for each, whatever its encoding. */
    mark(from, to) {
      const all = [...view.state.doc.toString()];
      const unit = (n) => all.slice(0, n).join('').length;
      view.dispatch({ effects: marking.of([unit(from), unit(to)]) });
    },
    goto(at) { view.dispatch({ selection: { anchor: place(view.state, at) }, scrollIntoView: true }); view.focus(); },
  };
}
