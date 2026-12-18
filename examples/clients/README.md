# Client configurations

One file for each MCP client, derived from [`web/site/clients.mjs`](../../web/site/clients.mjs) by
`node web/docs.mjs`. The network is an example: put in one you are authorised to scan.
[Use it from an agent](../../docs/surfaces/agents.md) explains them, and the
[site](https://korczis.github.io/masscan/claude/#configure) makes them from your own values.

<!-- begin clients -->
| Client | File | Goes to | Note |
|---|---|---|---|
| Claude Code | [claude-code.sh](claude-code.sh) | `your shell` | One command. Add --scope user to have it in every project. |
| Claude Code, for a team | [mcp.json](mcp.json) | `.mcp.json in the project` | Everyone who opens the project is asked whether to use it. |
| Claude Code permissions | [claude-settings.json](claude-settings.json) | `.claude/settings.json` | Derived from the effect of each operation. What only reads runs without a question; what transmits or changes a job asks first. |
| Claude Desktop | [claude_desktop_config.json](claude_desktop_config.json) | `claude_desktop_config.json` | Open it from Settings, Developer, Edit Config. It starts the program itself, so it always uses standard streams. |
| Cursor | [cursor.json](cursor.json) | `.cursor/mcp.json` | In the project, or in your home directory for all projects. |
| VS Code | [vscode.json](vscode.json) | `.vscode/mcp.json` | VS Code names the list servers, not mcpServers. |
| Codex | [codex.toml](codex.toml) | `~/.codex/config.toml` | Codex reads TOML. |
| Gemini CLI | [gemini.json](gemini.json) | `~/.gemini/settings.json` | An address goes under httpUrl. |
<!-- end clients -->
