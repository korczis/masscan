// The wiki of the repository, written from the README and the documents, so that nobody keeps two
// texts. A link between documents leads to the page of the wiki, every other one to the file on
// GitHub. .github/workflows/wiki.yml publishes it.
//
//   node web/wiki.mjs DIR    write the pages into DIR, a clone of the wiki; pages of no document go
import { mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const repository = 'https://github.com/korczis/masscan';
const raw = 'https://raw.githubusercontent.com/korczis/masscan/master';
const site = 'https://korczis.github.io/masscan/';

/** Every page: the file it is made from, its title and its name, which is its address for good. */
export function pages() {
  const documents = readdirSync(join(root, 'docs/surfaces')).filter((f) => f.endsWith('.md') && f !== 'README.md').sort().map((f) => `docs/surfaces/${f}`);
  return ['README.md', 'docs/surfaces/README.md', ...documents, 'docs/masscan.md'].map((path) => {
    const text = readFileSync(join(root, path), 'utf8').replace(/^---\n[^]*?\n---\n+/, '');
    const title = text.replace(/```[^]*?```/g, '').match(/^# (.+)$/m)[1];
    const name = { 'README.md': 'Home', 'docs/surfaces/README.md': 'Documents', 'docs/masscan.md': 'The-manual-of-masscan' }[path] ?? path.match(/(\w+)\.md$/)[1].replace(/^./, (c) => c.toUpperCase());
    return { path, name, title, text };
  });
}

/** Where a link of one document leads once the document is a page of the wiki. */
export function leads(target, from, all) {
  if (/^(?:[a-z]+:|#)/.test(target)) return target;
  const [file, anchor] = target.split('#');
  const path = normalize(join(dirname(from), file)).replace(/\/$/, '');
  const page = all.find((p) => p.path === path);
  return `${page ? `${repository}/wiki/${page.name}` : `${repository}/blob/master/${path}`}${anchor ? `#${anchor}` : ''}`;
}

export function written(page, all) {
  // What stands between the marks of a code block is shown as it is, links and all.
  const body = page.text.split(/(^```[^]*?^```$)/m).map((part, i) => (i % 2 ? part : part
    .replace(/(src|srcset)="(?!https?:)([^"]+)"/g, (_, name, file) => `${name}="${raw}/${normalize(join(dirname(page.path), file))}"`)
    .replace(/\]\(([^)\s]+)\)/g, (_, target) => `](${leads(target, page.path, all)})`))).join('');
  return `<!-- Written by web/wiki.mjs from ${page.path}. Edit that file, not this page. -->\n\n${body}`;
}

export function write(dir) {
  const all = pages();
  mkdirSync(dir, { recursive: true });
  for (const old of readdirSync(dir)) if (old.endsWith('.md')) rmSync(join(dir, old));
  for (const page of all) writeFileSync(join(dir, `${page.name}.md`), written(page, all));
  writeFileSync(join(dir, '_Sidebar.md'), `**masscan**\n\n${all.map((p) => `- [${p.title}](${repository}/wiki/${p.name})`).join('\n')}\n\n[Website](${site}) · [Tutorial](${site}tutorial/) · [Repository](${repository})\n`);
  writeFileSync(join(dir, '_Footer.md'), `Written from the [documents of the repository](${repository}/tree/master/docs/surfaces). To change a page, change its document.\n`);
  return all;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  if (!process.argv[2]) { console.error('wiki: name the directory to write into'); process.exit(2); }
  console.log(`wiki: ${write(process.argv[2]).length} pages`);
}
