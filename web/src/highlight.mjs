// The colours of code: highlight.js with the languages the page shows, fetched with the first of them.
import hljs from 'highlight.js/lib/core';
import bash from 'highlight.js/lib/languages/bash';
import graphql from 'highlight.js/lib/languages/graphql';
import javascript from 'highlight.js/lib/languages/javascript';
import json from 'highlight.js/lib/languages/json';

for (const [name, language] of Object.entries({ sh: bash, graphql, js: javascript, json })) hljs.registerLanguage(name, language);

/** The text as markup; everything in it that could be markup itself is escaped. */
export const highlight = (text, language) => hljs.highlight(text, { language }).value;
