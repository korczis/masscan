// One call in the words of every surface, as the pages and the form on them show it.
import { examples } from '../src/webmcp.js';

/** Where the server listens unless told otherwise, and the command that starts it there. */
export const usual = '127.0.0.1:8080';
export const starts = `masscan --api --mcp --webmcp --listen ${usual}`;

/** The one that needs no server, which is why it comes first. */
export const alone = 'Command line';

/** Whether a server can listen at what somebody wrote: a name or an address, and a port. */
export const listens = (said) => { const port = Number(said.match(/^(?:[\w.-]+|\[[\da-f:.]+\]):(\d{1,5})$/i)?.[1]); return port > 0 && port < 65536; };

/** The call as [surface, language, text], for a server at `address`. */
export function calls(tool, input, address = usual) {
  const all = examples(tool, input, `http://${address}`);
  const own = all.filter(([name]) => name === alone).map(([name, language, text]) => [name, language, text.replace(/^masscand /, 'masscan --call ').replace(/ \\\n {2}--server \S+/, '')]);
  return [...own, ...all.filter(([name]) => name !== alone)];
}
