// GraphiQL with React, in one piece: both are CommonJS, whose names a dynamic import does not see.
import { GraphiQL } from 'graphiql';
import { createElement } from 'react';
import { createRoot } from 'react-dom/client';

/** GraphiQL in `box`: `draw` draws it, and again for each theme; `loaded` waits for its editors, which come later than its buttons. */
export function render(box, props) {
  const view = createRoot(box);
  let come;
  const loaded = new Promise((resolve) => { come = resolve; });
  new MutationObserver(() => {
    if (['.graphiql-query-editor', '.result-window'].every((part) => box.querySelector(`${part} .CodeMirror`))) come();
    // GraphiQL leaves the text fields of its editors without a name.
    for (const field of box.querySelectorAll('textarea:not([aria-label])')) field.setAttribute('aria-label', field.closest('[aria-label]')?.getAttribute('aria-label') ?? 'Editor');
  }).observe(box, { childList: true, subtree: true });
  return { loaded, draw: (theme) => view.render(createElement(GraphiQL, props(theme))) };
}
