// The owner's site audit (kit/site-audit) over a built site, or over production. It refuses every
// failing check except the ones `allowed.json` lists with a reason, and refuses that list when an
// entry no longer fails, so that the list can only shrink.
//
//   node web/site/audit.mjs web/public
//   node web/site/audit.mjs https://korczis.github.io/masscan/
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { languages } from './languages.mjs';
import { serve } from './serve.mjs';

const here = (path) => fileURLToPath(new URL(path, import.meta.url));

/** What speaks against a site: findings nobody allowed, allowances nobody needs, and a cut audit. */
export function judge(report, allowed, folders = languages().map(({ id }) => `/${id}`)) {
  const findings = report.checks.filter((c) => ['FAIL', 'ERROR'].includes(c.status))
    .flatMap((c) => (c.evidence?.length ? c.evidence : [c.summary]).map((line) => ({ check: c.id, line })));
  // The same foreign markup stands on the page of every language.
  const fits = (a, f) => a.check === f.check && ['', ...folders].some((l) => f.line.startsWith(`${l}${a.page}: ${a.rule} `));
  return [
    ...findings.filter((f) => !allowed.some((a) => fits(a, f))).map((f) => `${f.check} ${f.line}`),
    ...allowed.filter((a) => !findings.some((f) => fits(a, f))).map((a) => `${a.check} ${a.page}: ${a.rule} passes now, so take it off the list`),
    ...report.summary.budgetCut.map((what) => `not finished: ${what}`),
    ...(report.capped ? ['not finished: pages the audit never opened'] : []),
    // A check that broke off lists what it found until then, which can be just what is allowed.
    ...report.checks.filter((c) => c.status === 'ERROR' && c.evidence?.length).map((c) => `${c.id} did not finish: ${c.summary}`),
    ...report.checks.filter((c) => (c.evidenceTotal ?? 0) > (c.evidence?.length ?? 0)).map((c) => `${c.id} has more findings than it lists`),
  ];
}

async function main([target]) {
  const { site } = JSON.parse(readFileSync(here('site-kit.json'), 'utf8'));
  const tool = here('kit/site-audit/site-audit.cjs');
  const [, recorded] = readFileSync(here('kit/site-audit/VERSION'), 'utf8').match(/^sha256: (\w+)$/m);
  if (createHash('sha256').update(readFileSync(tool)).digest('hex') !== recorded) throw new Error('kit/site-audit is not the copy that VERSION records');
  const chrome = process.env.CHROME ?? (process.platform === 'darwin' ? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' : '/usr/bin/google-chrome');
  const served = target.startsWith('https:') ? { url: target, stop() {} } : await serve(resolve(target));
  // Every page of the sitemap is opened, and every kind of page is judged, however many there are.
  const pages = String((await (await fetch(new URL('sitemap.xml', served.url))).text()).split('<loc>').length + 1);
  const dir = mkdtempSync(join(tmpdir(), 'audit-'));
  try {
    const file = join(dir, 'report.json');
    const audit = spawn(process.execPath, [tool, served.url, '--site-url', site, '--axe', '--max-pages', pages, '--type-sample', pages, '--budget', '1200', '--json', file, '--chromium', chrome], { stdio: 'inherit' });
    const code = await new Promise((done) => { audit.once('exit', done); });
    if (code !== 0 && code !== 1) throw new Error(`the audit could not run: ${code}`);
    const against = judge(JSON.parse(readFileSync(file, 'utf8')), JSON.parse(readFileSync(here('allowed.json'), 'utf8')));
    for (const line of against) console.error(`FAIL ${line}`);
    console.log(against.length ? `audit: ${against.length} findings` : `audit: ${served.url} passes`);
    process.exitCode = against.length ? 1 : 0;
  } finally { served.stop(); rmSync(dir, { recursive: true, force: true }); }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main(process.argv.slice(2));
