# MCP Server Toolkit

> The most comprehensive Model Context Protocol (MCP) server collection for Claude Desktop — 7 production-grade servers, 60+ tools, zero mandatory API keys, plug-and-play setup.

[![CI](https://github.com/muruganparamasivan-automind/mcp-server-toolkit/actions/workflows/ci.yml/badge.svg)](https://github.com/muruganparamasivan-automind/mcp-server-toolkit/actions)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.6-blue)](https://www.typescriptlang.org/)
[![MCP](https://img.shields.io/badge/MCP-2024--11--05-orange)](https://modelcontextprotocol.io)
[![Node](https://img.shields.io/badge/node-%3E%3D18-green)](https://nodejs.org)
[![License: MIT](https://img.shields.io/badge/License-MIT-green.svg)](LICENSE)

---

## Servers & Tools

| Server | Tools | API Key Required | Description |
|---|---|---|---|
| 🗂️ **Filesystem** | 11 | None | read, write, search, tree, move, copy, delete |
| 🗄️ **Database** | 9 | None (SQLite) | query, execute, CRUD, schema, export CSV |
| 🌐 **Web** | 8 | None | GET/POST/PUT/DELETE, scrape, RSS, link extraction |
| 🐙 **GitHub** | 13 | GitHub Token | repos, issues, PRs, commits, code search, branches |
| 🧠 **Memory** | 9 | None | persistent K/V store, semantic search, facts |
| 🖥️ **Shell** | 7 | None | safe command exec, system info, port check, disk usage |
| 🌤️ **Weather** | 4 | None (optional OWM) | current, forecast, air quality, sunrise/sunset |

**Total: 61 tools across 7 servers**

---

## Quickstart

### 1. Install

```bash
git clone https://github.com/muruganparamasivan-automind/mcp-server-toolkit.git
cd mcp-server-toolkit
npm install
npm run build
```

### 2. Add to Claude Desktop

Edit your Claude Desktop config (`~/Library/Application Support/Claude/claude_desktop_config.json` on macOS):

```json
{
  "mcpServers": {
    "filesystem": {
      "command": "node",
      "args": ["/absolute/path/to/mcp-server-toolkit/packages/filesystem/dist/index.js"],
      "env": { "FILESYSTEM_ROOT": "/Users/yourname/Documents" }
    },
    "database": {
      "command": "node",
      "args": ["/absolute/path/to/mcp-server-toolkit/packages/database/dist/index.js"],
      "env": { "DB_TYPE": "sqlite", "DB_PATH": "/Users/yourname/.mcp/data.db" }
    },
    "web": {
      "command": "node",
      "args": ["/absolute/path/to/mcp-server-toolkit/packages/web/dist/index.js"]
    },
    "github": {
      "command": "node",
      "args": ["/absolute/path/to/mcp-server-toolkit/packages/github/dist/index.js"],
      "env": { "GITHUB_TOKEN": "ghp_your_token" }
    },
    "memory": {
      "command": "node",
      "args": ["/absolute/path/to/mcp-server-toolkit/packages/memory/dist/index.js"]
    },
    "shell": {
      "command": "node",
      "args": ["/absolute/path/to/mcp-server-toolkit/packages/shell/dist/index.js"]
    },
    "weather": {
      "command": "node",
      "args": ["/absolute/path/to/mcp-server-toolkit/packages/weather/dist/index.js"]
    }
  }
}
```

Restart Claude Desktop → tools appear automatically.

---

## Tool Reference

### 🗂️ Filesystem (11 tools)
| Tool | What it does |
|---|---|
| `read_file` | Read file contents with encoding support |
| `write_file` | Write file, auto-creates parent dirs |
| `append_file` | Append to file |
| `delete_file` | Delete file or directory (recursive option) |
| `list_directory` | List with sizes, types, modified dates |
| `create_directory` | Create directory tree |
| `move_file` | Move / rename |
| `copy_file` | Copy file |
| `file_info` | Detailed metadata (size, dates, permissions) |
| `search_files` | Search by name pattern or file contents |
| `tree` | Show directory tree up to N depth |

### 🗄️ Database (9 tools)
SQLite out of the box. Set `DB_TYPE=postgres` or `mysql` for production DBs.

| Tool | What it does |
|---|---|
| `query` | SELECT with params, auto-limit |
| `execute` | INSERT / UPDATE / DELETE / DDL |
| `list_tables` | List all tables |
| `describe_table` | Schema: columns, types, constraints, indexes |
| `insert_row` | Insert single row by column map |
| `update_rows` | Update rows with WHERE clause |
| `delete_rows` | Delete rows (WHERE required for safety) |
| `create_table` | Create table from column definitions |
| `export_csv` | Export table or query to CSV |

### 🌐 Web (8 tools)
| Tool | What it does |
|---|---|
| `http_get` | GET with headers, returns body + headers |
| `http_post` | POST with JSON / form body |
| `http_put` | PUT request |
| `http_delete` | DELETE request |
| `scrape_page` | Extract clean text from webpage |
| `extract_links` | Extract & categorize all links |
| `check_url_status` | Bulk URL health check |
| `parse_rss` | Fetch and parse RSS/Atom feeds |

### 🐙 GitHub (13 tools)
Requires `GITHUB_TOKEN` with `repo` and `workflow` scopes.

| Tool | What it does |
|---|---|
| `get_user` | Get user profile |
| `list_repos` | List repos with filters |
| `get_repo` | Detailed repo info |
| `list_issues` | Issues with label/assignee filters |
| `create_issue` | Create issue with labels |
| `update_issue` | Update title, body, state, labels |
| `list_prs` | Pull requests |
| `create_pr` | Create pull request |
| `list_commits` | Commit history with filters |
| `get_file` | Get file contents from any branch |
| `search_code` | Search code across GitHub |
| `list_branches` | List all branches |
| `create_branch` | Create branch from any ref |

### 🧠 Memory (9 tools)
Persistent JSON-based memory that survives across Claude sessions.

| Tool | What it does |
|---|---|
| `remember` | Store key-value with tags, category, importance |
| `recall` | Retrieve by exact key |
| `search_memory` | Semantic keyword search across memories |
| `forget` | Delete a memory |
| `list_memories` | List all with filters |
| `remember_fact` | Quick unkeyed fact storage |
| `recall_facts` | Retrieve facts with keyword filter |
| `export_memory` | Export all to JSON |
| `clear_all` | Clear everything (requires confirmation) |

### 🖥️ Shell (7 tools)
Safety-first: blocked patterns list + optional allowlist.

| Tool | What it does |
|---|---|
| `run_command` | Execute shell command with timeout |
| `run_script` | Run multi-line script |
| `system_info` | OS, CPU, RAM, uptime |
| `which` | Check if command is available |
| `env_list` | List env vars (sensitive masked) |
| `disk_usage` | Disk usage for path |
| `check_port` | Check if port is open |

### 🌤️ Weather (4 tools)
No API key needed — uses Open-Meteo (free, unlimited).

| Tool | What it does |
|---|---|
| `current_weather` | Current conditions for any city |
| `forecast` | Up to 16-day forecast |
| `air_quality` | AQI + pollutants (PM2.5, ozone, NO2…) |
| `sunrise_sunset` | Sunrise/sunset + daylight hours |

---

## Architecture

```
mcp-server-toolkit/
├── packages/
│   ├── filesystem/         # 11 tools — file ops
│   ├── database/           # 9 tools  — SQLite/Postgres/MySQL
│   ├── web/                # 8 tools  — HTTP + scraping
│   ├── github/             # 13 tools — GitHub API
│   ├── memory/             # 9 tools  — persistent K/V memory
│   ├── shell/              # 7 tools  — safe shell execution
│   └── weather/            # 4 tools  — weather data
├── shared/
│   ├── types/index.ts      # Shared MCP types
│   └── utils/base-server.ts # JSON-RPC server base class
├── examples/
│   └── claude_desktop_config.json
└── tsconfig.base.json
```

Each server is a standalone Node.js process communicating over stdio using the MCP JSON-RPC protocol. The `BaseMCPServer` class handles all protocol boilerplate — each server only implements `registerTools()`.

---

## Extending with new servers

```typescript
import { BaseMCPServer } from "../../shared/utils/base-server.js";
import { successResult } from "../../shared/types/index.js";

class MyCustomServer extends BaseMCPServer {
  constructor() {
    super({ name: "mcp-custom", version: "1.0.0", description: "My custom server" });
  }

  protected registerTools(): void {
    this.addTool({
      definition: {
        name: "my_tool",
        description: "Does something useful",
        inputSchema: {
          type: "object",
          properties: { input: { type: "string" } },
          required: ["input"],
        },
      },
      handler: async (args) => {
        return successResult(`Processed: ${args.input}`);
      },
    });
  }
}

new MyCustomServer().start();
```

---

## Roadmap

- [ ] Email server (Gmail + SMTP)
- [ ] Slack server (messages, channels, search)
- [ ] Calendar server (Google Calendar + iCal)
- [ ] Notion server (pages, databases, search)
- [ ] Jira server (issues, sprints, projects)
- [ ] Docker server (containers, images, logs)
- [ ] AWS server (S3, EC2, Lambda basics)
- [ ] npm/PyPI package search server

---

## Author

Built by [Murugan Paramasivan](https://github.com/muruganparamasivan-automind) — AI/Agentic AI Solution Leader

---

## License

MIT License
