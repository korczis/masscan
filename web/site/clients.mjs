// How each MCP client is told about masscan: one function from what the operator chose to every
// configuration. The page builds them in the browser, the build publishes them as files, and
// web/docs.mjs keeps examples/clients/ equal to them.

import { phrase } from './client/say.mjs';

/** The arguments of masscan as an MCP server over standard streams. */
export const stdio = ({ allow, rate }) => ['--mcp', '--mcp-transport=stdio', ...allow.flatMap((range) => ['--allow', range]), ...(rate ? ['--max-rate', String(rate)] : [])];

/** What the examples of this repository use. The network is one nobody should find at home. */
export const usual = { command: 'masscand', allow: ['10.20.0.0/24'], rate: 1000, url: 'http://127.0.0.1:8642/mcp', http: false };

const word = (s) => (/^[\w@%+=:,./-]+$/.test(s) ? s : `'${s.replaceAll("'", "'\\''")}'`);
const json = (value) => `${JSON.stringify(value, null, 2)}\n`;
const toml = (value) => (Array.isArray(value) ? `[${value.map(toml).join(', ')}]` : JSON.stringify(value));

/**
 * Every configuration for one choice. `file` is where it goes, `name` its file in
 * examples/clients/. `tools` are the operations of the contract with their MCP names and effects.
 */
export function clients(choice, tools) {
  const { command, url, http } = choice;
  const args = stdio(choice);
  const server = http ? { type: 'http', url } : { command, args };
  const may = (effects) => tools.filter((t) => effects.includes(t.effect)).map((t) => `mcp__masscan__${t.mcp}`);
  return [
    { id: 'claude-code', client: 'Claude Code', file: phrase('your shell'), name: 'claude-code.sh', language: 'sh', about: phrase('One command. Add --scope user to have it in every project.'),
      text: http ? `claude mcp add --transport http masscan ${word(url)}\n` : `claude mcp add masscan -- ${[command, ...args].map(word).join(' ')}\n` },
    { id: 'project', client: 'Claude Code, for a team', file: phrase('.mcp.json in the project'), name: 'mcp.json', language: 'json', about: phrase('Everyone who opens the project is asked whether to use it.'), text: json({ mcpServers: { masscan: server } }) },
    { id: 'permissions', client: 'Claude Code permissions', file: '.claude/settings.json', name: 'claude-settings.json', language: 'json',
      about: phrase('Derived from the effect of each operation. What only reads runs without a question; what transmits or changes a job asks first.'),
      text: json({ permissions: { allow: may(['read', 'process']), ask: may(['network', 'state']) } }) },
    { id: 'claude-desktop', client: 'Claude Desktop', file: 'claude_desktop_config.json', name: 'claude_desktop_config.json', language: 'json', about: phrase('Open it from Settings, Developer, Edit Config. It starts the program itself, so it always uses standard streams.'), text: json({ mcpServers: { masscan: { command, args } } }) },
    { id: 'cursor', client: 'Cursor', file: '.cursor/mcp.json', name: 'cursor.json', language: 'json', about: phrase('In the project, or in your home directory for all projects.'), text: json({ mcpServers: { masscan: http ? { url } : { command, args } } }) },
    { id: 'vscode', client: 'VS Code', file: '.vscode/mcp.json', name: 'vscode.json', language: 'json', about: phrase('VS Code names the list servers, not mcpServers.'), text: json({ servers: { masscan: http ? { type: 'http', url } : { type: 'stdio', command, args } } }) },
    { id: 'codex', client: 'Codex', file: '~/.codex/config.toml', name: 'codex.toml', language: 'ini', about: phrase('Codex reads TOML.'), text: `[mcp_servers.masscan]\n${http ? `url = ${toml(url)}` : `command = ${toml(command)}\nargs = ${toml(args)}`}\n` },
    { id: 'gemini', client: 'Gemini CLI', file: '~/.gemini/settings.json', name: 'gemini.json', language: 'json', about: phrase('An address goes under httpUrl.'), text: json({ mcpServers: { masscan: http ? { httpUrl: url } : { command, args } } }) },
  ];
}
