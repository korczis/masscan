// GraphiQL with React, in one piece: both are CommonJS, whose names a dynamic import does not see.
import { GraphiQL } from 'graphiql';
import { createElement } from 'react';
import { createRoot } from 'react-dom/client';

/** Draws GraphiQL into `box`, and again for each theme. */
export function render(box, props) {
  const view = createRoot(box);
  // GraphiQL leaves the text fields of its editors without a name.
  new MutationObserver(() => {
    for (const field of box.querySelectorAll('textarea:not([aria-label])')) field.setAttribute('aria-label', field.closest('[aria-label]')?.getAttribute('aria-label') ?? 'Editor');
  }).observe(box, { childList: true, subtree: true });
  return (theme) => view.render(createElement(GraphiQL, props(theme)));
}
