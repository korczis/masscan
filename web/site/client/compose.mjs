// A call put together from the contract: a form for the input of any operation, checked as the
// server checks it, and the same call in the words of every surface. Nothing is sent.
import hljs from 'highlight.js/lib/core';
import bash from 'highlight.js/lib/languages/bash';
import javascript from 'highlight.js/lib/languages/javascript';
import json from 'highlight.js/lib/languages/json';
import graphql from 'highlight.js/lib/languages/graphql';
import { calls } from '../calls.mjs';
import { say } from './say.mjs';

export { needs } from '../calls.mjs';

for (const [name, language] of Object.entries({ sh: bash, js: javascript, json, graphql })) hljs.registerLanguage(name, language);

const types = { array: () => say('must be a list'), string: () => say('must be text'), number: () => say('must be a number'), boolean: () => say('must be a boolean'), object: () => say('must be an object') };
const kinds = (schema) => (schema.anyOf ?? [schema]).flatMap((s) => s.type ?? typeof s.const);

/** What a typed field shows for a value, and the value that its words stand for. */
export const shown = (value) => (Array.isArray(value) ? value.join(', ') : typeof value === 'object' ? JSON.stringify(value) : String(value));
export function meant(schema, text) {
  const may = kinds(schema);
  if (may.includes('array')) return text.split(',').map((s) => s.trim()).filter(Boolean).map((s) => meant(schema.items, s));
  if (may.includes('boolean') && /^(true|false)$/.test(text)) return text === 'true';
  if ((may.includes('number') || may.includes('integer')) && text.trim() && !Number.isNaN(Number(text))) return Number(text);
  return text;
}

/** What is wrong with a value, in words, or nothing. The keywords are those the contract uses. */
export function wrong(schema, value) {
  if (schema.anyOf) { const all = schema.anyOf.map((s) => wrong(s, value)); return all.includes('') ? '' : all.reduce((one, other) => say('{1}, or {2}', one, other)); }
  if (schema.const !== undefined) return value === schema.const ? '' : say('must be {1}', String(schema.const));
  if (schema.enum) return schema.enum.includes(value) ? '' : say('must be one of {1}', schema.enum.join(', '));
  const is = Array.isArray(value) ? 'array' : typeof value;
  const want = schema.type === 'integer' ? 'number' : schema.type;
  if (is !== want) return types[want]();
  if (is === 'array') return value.length < (schema.minItems ?? 0) ? say('needs at least one') : value.map((v) => wrong(schema.items, v)).find(Boolean) ?? '';
  if (is === 'string') return schema.pattern && !new RegExp(schema.pattern, 'u').test(value) ? say('has a character it may not have') : '';
  if (schema.type === 'integer' && !Number.isInteger(value)) return say('must be a whole number');
  if (value < schema.minimum || value <= schema.exclusiveMinimum) return schema.minimum === undefined ? say('must be above {1}', String(schema.exclusiveMinimum)) : say('must be {1} or more', String(schema.minimum));
  return value > schema.maximum ? say('must be {1} or less', String(schema.maximum)) : '';
}

/** The input an address holds, as far as the operation knows it; nothing, if it is no input. */
export function given(tool, text) {
  try {
    const known = Object.entries(JSON.parse(text)).filter(([name]) => Object.hasOwn(tool.inputSchema.properties ?? {}, name));
    return Object.fromEntries(known);
  } catch { return null; }
}

/** The fields of a form for the names that `input` holds. */
export const fields = (tool, input) => Object.keys(input).map((name) => {
  const schema = tool.inputSchema.properties[name];
  return { name, about: schema.description, choices: schema.enum ?? (schema.type === 'boolean' ? [true, false] : null), wrong: wrong(schema, input[name]) };
});

/** The call on every surface, each as [name, plain, marked up]. */
export const said = (tool, input, address) => calls(tool, input, address).map(([name, language, text]) => [name, text, hljs.highlight(text, { language }).value]);
