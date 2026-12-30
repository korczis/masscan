// What a Markdown document is made of, for the site and for web/docs.mjs.
import { load as parse } from 'js-yaml';

/** Markdown as plain words. */
export const plain = (markdown) => markdown.replace(/\[([^\]]+)\]\([^)]*\)/g, '$1').replace(/[`*]/g, '').replace(/\s+/g, ' ').trim();

/** A document in parts: its front matter, title, first paragraph (the lead of its page) and the rest. */
export function document(whole) {
  const [, head = '', title, body] = whole.match(/^(?:---\n([\s\S]*?)---\n+)?# (.+)\n([\s\S]*)$/);
  const first = body.split(/\n\n+/).find((p) => /^[A-Z\w`*]/.test(p.trim()));
  return { front: head.trim() ? parse(head) : {}, title, body, first, rest: body.replace(first, '') };
}
