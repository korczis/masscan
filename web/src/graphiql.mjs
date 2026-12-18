// What web/src/graphiql.js needs of React and GraphiQL, as one file without workers or fonts.
import 'graphiql/style.css';

export { GraphiQL } from 'graphiql';
export { createElement } from 'react';
export { createRoot } from 'react-dom/client';
export { parse } from 'graphql';
