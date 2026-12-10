# Serica MCP server

Serica can run a local [Model Context Protocol](https://modelcontextprotocol.io) server, so an AI agent on this computer (Claude Code, Claude Desktop, any MCP client) can list, open, read and close tabs.

It is **off by default**, listens on **127.0.0.1 only**, and every request needs an access token.

## Turn it on

Settings → AI → **Local MCP endpoint**. When it is running the row shows `Listening on http://127.0.0.1:7531/mcp`, and **Copy config** copies a ready-made Claude Desktop entry. **Configure…** opens the AI panel's Agents tab, which shows the token (with **New** to replace it) and the Claude Code command.

If the port is taken, the row shows the error instead.

## Connect a client

Transport: Streamable HTTP, JSON responses (no SSE stream), no sessions. Endpoint: `POST http://127.0.0.1:7531/mcp` with `Authorization: Bearer <token>`.

**Claude Code**

```sh
claude mcp add --transport http serica http://127.0.0.1:7531/mcp --header "Authorization: Bearer <token>"
```

**Claude Desktop** (`claude_desktop_config.json`, which is what Copy config gives you). Desktop reaches HTTP servers through `mcp-remote`:

```json
{
  "mcpServers": {
    "serica": {
      "command": "npx",
      "args": ["-y", "mcp-remote", "http://127.0.0.1:7531/mcp", "--header", "Authorization:${SERICA_AUTH}"],
      "env": { "SERICA_AUTH": "Bearer <token>" }
    }
  }
}
```

**MCP Inspector** (to check it by hand):

```sh
npx @modelcontextprotocol/inspector --cli http://127.0.0.1:7531/mcp --transport http --header "Authorization: Bearer <token>" --method tools/list
npx @modelcontextprotocol/inspector --cli http://127.0.0.1:7531/mcp --transport http --header "Authorization: Bearer <token>" --method tools/call --tool-name list_tabs
```

Use `127.0.0.1`, not `localhost`: the server listens on IPv4 only, and some clients try `::1` first for `localhost`.

## Tools

| Tool | Arguments | Does |
|---|---|---|
| `list_tabs` | `allSpaces?: boolean` | Tabs in the active space (or all): id, title, URL, pinned, sleeping, active |
| `open_url` | `url?: string` | Opens a URL or search text in a new tab (no url: a new tab page) |
| `get_page_text` | `tabId?: string` | Title, URL and text of a page (the active tab by default; the selection if there is one). Private tabs are never read |
| `close_tab` | `tabId: string` | Closes a tab |
| `navigate` | `url: string` | Loads a URL or search text in the active tab |
| `get_status` | | Active space and tab, tab count, whether Shields is on |
| `get_shields_stats` | | What Shields has blocked |
| `sleep_inactive_tabs` | | Puts background tabs to sleep |
| `media_control` | `action`, `tabId?`, `value?` | play, pause, toggle, next, previous, mute, unmute, seek, volume |

Only `http(s)` URLs can be opened or navigated to: no `file:`, `data:` or Serica's own pages.

**Renamed in the fix pass.** The tools used to be `browser_list_tabs`, `browser_create_tab`, `browser_read_page`, `browser_close_tab`, `browser_navigate`, `browser_get_status`, `browser_get_adblock_stats`, `browser_zen_optimize` and `browser_media_control`. There are no aliases: reconnect the client, or update any prompt that names the old tools.

## Security

- Bound to 127.0.0.1. Requests whose `Host` or `Origin` is not local are refused (DNS-rebinding protection).
- No token, no access (401). The token is compared in constant time and stored in the app data folder. Anyone with it can control your tabs: keep it private, use **New** to revoke it, and turn the server off when you don't need it.
- Requests are size- and time-limited (4 MB body, 30 s per request, 25 messages per batch).
