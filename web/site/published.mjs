// Holds this fork to rule project.the-public-site-is-live.
//
//   node web/site/published.mjs [COMMIT]   does a reader get this commit? 0 yes, 10 not yet, 12 cannot tell
//   node web/site/published.mjs --pages    are GitHub Pages on, as the rule wants them? the same codes
//   node web/site/published.mjs --wired    does this repository still publish its site? 0 yes, 1 no
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { load } from 'js-yaml';

const root = fileURLToPath(new URL('../..', import.meta.url));
const { site } = JSON.parse(readFileSync(new URL('site-kit.json', import.meta.url), 'utf8'));
const api = 'https://api.github.com/repos/korczis/masscan';
const raw = 'https://raw.githubusercontent.com/korczis/masscan/gh-pages/';
const run = (...args) => execFileSync('git', ['-C', root, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();

/** Is the commit on master, in what production serves, and did that build's run pass? Its last job
 * tests production itself. `git` runs a command or throws; `ask` fetches. */
export async function judge(commit, { git = run, ask = fetch } = {}) {
  const within = (a, b) => { try { git('merge-base', '--is-ancestor', a, b); return true; } catch (error) { if (error.status === 1) return false; throw error; } };
  try {
    git('fetch', '--quiet', 'origin', 'master');
    const head = git('rev-parse', `${commit}^{commit}`);
    if (!within(head, 'origin/master')) return [10, `${head} is not on master`];
    const answer = await ask(`${site}revision.txt?at=${Date.now()}`);
    if (!answer.ok) return [10, `${site} answers ${answer.status}`];
    const served = (await answer.text()).trim();
    if (!within(head, served)) return [10, `production serves ${served}, which does not hold ${head}`];
    const runs = await ask(`${api}/actions/workflows/surfaces.yml/runs?head_sha=${served}&event=push`);
    if (!runs.ok) return [12, `GitHub answers ${runs.status}`];
    const [last] = (await runs.json()).workflow_runs;
    if (last?.conclusion !== 'success') return [10, `the run of ${served} is ${last?.conclusion ?? last?.status ?? 'missing'}`];
    return [0, `${head} is served by ${site} and passed its tests there: ${last.html_url}`];
  } catch (error) {
    return [12, error.message];
  }
}

/** Are Pages on, and do they serve the branch gh-pages? Without a token GitHub shows `has_pages`
 * only; production itself shows HTTPS and which build it serves. */
export async function pages({ ask = fetch } = {}) {
  try {
    const answer = await ask(api);
    if (!answer.ok) return [12, `GitHub answers ${answer.status}`];
    if (!(await answer.json()).has_pages) return [10, 'GitHub Pages are off: gh api -X POST repos/korczis/masscan/pages -f "source[branch]=gh-pages" -f "source[path]=/"'];
    const plain = await ask(site.replace('https:', 'http:'), { redirect: 'manual' });
    if (!plain.headers.get('location')?.startsWith('https:')) return [10, 'GitHub Pages do not send a reader to HTTPS'];
    const [branch, served] = await Promise.all([`${raw}revision.txt`, `${site}revision.txt`].map(async (url) => (await ask(`${url}?at=${Date.now()}`)).text()));
    const script = await ask(`${site}install.sh`);
    if (!script.ok || !(await script.text()).startsWith('#!/bin/sh')) return [10, `${site}install.sh, the command every page shows, answers ${script.status} and no script`];
    if (branch !== served) return [10, `the branch gh-pages holds ${branch.trim()}, and production serves ${served.trim()}`];
    return [0, 'GitHub Pages are on, serve the branch gh-pages and its install script, and send a reader to HTTPS'];
  } catch (error) {
    return [12, error.message];
  }
}

/** What this repository lacks to publish its site on every push to master. `read` gives a file. */
export function wired(read = (path) => readFileSync(`${root}/${path}`, 'utf8')) {
  const lacks = [];
  const want = (holds, what) => { if (!holds) lacks.push(what); };
  const yaml = (path) => load(read(path) || '{}') ?? {};
  const runs = (job) => (job?.steps ?? []).map((step) => `${step.uses ?? ''} ${step.run ?? ''}`).join('\n');
  const { on = {}, jobs = {} } = yaml('.github/workflows/surfaces.yml');
  want(on.push?.branches?.includes('master'), 'surfaces.yml runs on a push to master');
  /** A job and all it waits for. */
  const waits = (name, seen = new Set()) => { for (const n of [jobs[name]?.needs ?? []].flat()) if (!seen.has(n)) waits(n, seen.add(n)); return seen; };
  const before = waits('deploy');
  want(['current', 'rust', 'surfaces', 'network', 'install', 'bench', 'site'].every((name) => before.has(name)), 'deploy waits for the real scan, the real installation, the benchmark and the tests');
  want(/suites\.sh install/.test(runs(jobs.install)) && jobs.install.steps.some((step) => step.env?.INSTALL), 'the install command is run for real before it is published');
  want(/INSTALL="\$SITE_URL" node --test .*install\.test\.mjs/.test(runs(jobs.verify)), 'verify installs with the published command');
  want(runs(jobs.deploy).includes('sh web/site/deploy.sh web/public'), 'deploy publishes on the branch gh-pages');
  want(/site\/audit\.mjs web\/public/.test(runs(jobs.site)) && [jobs.site, jobs.deploy].every((job) => job?.steps?.some((step) => step.with?.name === 'site' && step.with.path === 'web/public')), 'the published site is the audited one');
  want(/SITE=web\/public node --test .*reader\.test\.mjs/.test(runs(jobs.site)), 'every shown command is run as a reader runs it before the site is published');
  want([].concat(jobs.verify?.needs).includes('deploy') && /site\.test\.mjs[^]*site\/audit\.mjs "\$SITE_URL"/.test(runs(jobs.verify)), 'verify tests and audits production');
  want(Object.values(jobs).every((job) => !job['continue-on-error'] && (job.steps ?? []).every((step) => !step['continue-on-error'])), 'no job may fail unnoticed');
  const daily = yaml('.github/workflows/production.yml');
  want(daily.on?.schedule?.length && /published\.mjs origin\/master/.test(Object.values(daily.jobs ?? {}).map(runs).join('\n')), 'production.yml asks every day');
  want(/INSTALL=https:\S+ node --test .*install\.test\.mjs/.test(Object.values(daily.jobs ?? {}).map(runs).join('\n')), 'production.yml installs with the published command every day');
  const gate = yaml('.ai/repo/ci/gates.yaml').gates?.find(({ id }) => id === 'published');
  want(gate?.['at-finish'] === true && gate.runs === 'node web/site/published.mjs', 'the gate published answers at finish');
  want(yaml('.ai/repo/policy.yaml').verification?.finish_requires?.includes('publication_current'), 'the policy requires publication_current');
  want(read('README.md').includes(site), 'the README links to the site');
  return lacks;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [what = 'HEAD'] = process.argv.slice(2);
  const lacks = what === '--wired' ? wired() : [];
  const [code, says] = what === '--wired' ? [lacks.length ? 1 : 0, lacks.length ? `this repository lacks: ${lacks.join('; ')}` : 'every push to master publishes the site, and production is checked daily']
    : await (what === '--pages' ? pages() : judge(what));
  console.log(`${code ? 'FAIL ' : ''}published: ${says}`);
  process.exitCode = code;
}
