// One call in the words of every surface, as the pages and the form on them show it.
import { examples } from '../src/webmcp.js';

/** Where the server listens unless told otherwise, and the command that starts it there. */
export const usual = '127.0.0.1:8642';
export const starts = `masscand --api --mcp --webmcp --listen ${usual}`;

/** The one that needs no server, which is why it comes first. */
export const alone = 'Command line';

/** A value a reader can paste for each switch that takes one and has no default. The files are those of the documents. */
const given = {
  'systemd-unit': 'user', 'server-config': 'masscand.yaml', 'service-executable': '"$(command -v masscand)"', masscan: '"$(command -v masscan)"',
  allow: '10.20.0.0/24', 'token-file': 'masscand.token', 'public-host': 'scan.example.org', 'state-dir': '"$HOME/masscan-jobs"',
};

/** The command that shows a switch at work, with nothing left to fill in. */
export function switched({ name, role, value, default: usually }) {
  if (name === 'mcp-transport') return 'masscand --mcp --mcp-transport=stdio';
  if (value && !(usually ?? given[name])) throw new Error(`switch ${name} has no value to show`);
  const said = `--${name}${value ? `=${usually ?? given[name]}` : ''}`;
  if (role === 'surface') return `masscand ${said}`;
  return `${name === 'token-file' ? 'umask 077; openssl rand -hex 32 > masscand.token\n' : ''}masscand ${name === 'server-config' ? '' : '--api --mcp --webmcp '}${said}`;
}

/** Whether a server can listen at what somebody wrote: a name or an address, and a port. */
export const listens = (said) => { const port = Number(said.match(/^(?:[\w.-]+|\[[\da-f:.]+\]):(\d{1,5})$/i)?.[1]); return port > 0 && port < 65536; };

/** Whether a call means nothing without a server that runs: it asks about a job, or leaves one behind. */
export const needs = (tool, input) => tool.route.mode === 'job' || 'job' in input;

/** Where a call can be opened with its values in place: in the form of this site, and in Swagger UI,
    which finds an operation by its group and its name. */
export function opened(root, id, input) {
  const asked = `?call=${id}&input=${encodeURIComponent(JSON.stringify(input))}`;
  return { compose: `${root}compose/${asked}`, swagger: `${root}swagger/${asked}#/${id.split('.')[0]}/${id}` };
}

/** The call as [surface, language, text], for a server at `address`. `more` is a switch
    the operator must have given for it. */
export function calls(tool, input, address = usual, more = '') {
  const all = examples(tool, input, `http://${address}`);
  if (needs(tool, input)) return all;
  const own = all.filter(([name]) => name === alone).map(([name, language, text]) => [name, language, text.replace(/ \\\n {2}--server \S+/, '').replace(/^masscand/, more ? `$& ${more}` : '$&')]);
  return [...own, ...all.filter(([name]) => name !== alone)];
}
