/**
 * GitHub MCP Server
 * Tools: list_repos, get_repo, list_issues, create_issue, update_issue,
 *        list_prs, get_pr, create_pr, list_commits, get_file, create_file,
 *        update_file, search_code, list_branches, create_branch, get_user
 */

import { BaseMCPServer } from "../../shared/utils/base-server.js";
import { successResult, errorResult, jsonResult } from "../../shared/types/index.js";

const GITHUB_TOKEN = process.env.GITHUB_TOKEN || "";
const GITHUB_API = "https://api.github.com";

async function gh(path: string, options: RequestInit = {}): Promise<unknown> {
  const res = await fetch(`${GITHUB_API}${path}`, {
    ...options,
    headers: {
      Authorization: `Bearer ${GITHUB_TOKEN}`,
      Accept: "application/vnd.github.v3+json",
      "Content-Type": "application/json",
      "User-Agent": "mcp-github-server/1.0",
      ...(options.headers as Record<string, string> || {}),
    },
  });
  const data = await res.json();
  if (!res.ok) throw new Error(`GitHub API ${res.status}: ${(data as any).message || JSON.stringify(data)}`);
  return data;
}

class GitHubServer extends BaseMCPServer {
  constructor() {
    super({ name: "mcp-github", version: "1.0.0", description: "Full GitHub API: repos, issues, PRs, code, branches" });
  }

  protected registerTools(): void {
    this.addTool({
      definition: {
        name: "get_user",
        description: "Get authenticated user info or a specific GitHub user's profile.",
        inputSchema: {
          type: "object",
          properties: { username: { type: "string", description: "Username (omit for authenticated user)" } },
        },
      },
      handler: async (args) => {
        try {
          const data = await gh(args.username ? `/users/${args.username}` : "/user");
          return jsonResult(data);
        } catch (e) { return errorResult(String(e)); }
      },
    });

    this.addTool({
      definition: {
        name: "list_repos",
        description: "List repositories for authenticated user or a specific user/org.",
        inputSchema: {
          type: "object",
          properties: {
            owner: { type: "string", description: "User or org name (omit for authenticated user)" },
            type: { type: "string", enum: ["all", "owner", "public", "private", "member"], default: "owner" },
            sort: { type: "string", enum: ["created", "updated", "pushed", "full_name"], default: "updated" },
            per_page: { type: "number", default: 30 },
          },
        },
      },
      handler: async (args) => {
        try {
          const path = args.owner ? `/users/${args.owner}/repos` : "/user/repos";
          const params = new URLSearchParams({ type: (args.type as string) || "owner", sort: (args.sort as string) || "updated", per_page: String(args.per_page || 30) });
          const repos = await gh(`${path}?${params}`) as any[];
          return jsonResult(repos.map((r: any) => ({ name: r.name, full_name: r.full_name, description: r.description, stars: r.stargazers_count, language: r.language, private: r.private, updated_at: r.updated_at, url: r.html_url })));
        } catch (e) { return errorResult(String(e)); }
      },
    });

    this.addTool({
      definition: {
        name: "get_repo",
        description: "Get detailed info about a specific repository.",
        inputSchema: {
          type: "object",
          properties: { owner: { type: "string" }, repo: { type: "string" } },
          required: ["owner", "repo"],
        },
      },
      handler: async (args) => {
        try {
          return jsonResult(await gh(`/repos/${args.owner}/${args.repo}`));
        } catch (e) { return errorResult(String(e)); }
      },
    });

    this.addTool({
      definition: {
        name: "list_issues",
        description: "List issues in a repository with filters.",
        inputSchema: {
          type: "object",
          properties: {
            owner: { type: "string" }, repo: { type: "string" },
            state: { type: "string", enum: ["open", "closed", "all"], default: "open" },
            labels: { type: "string", description: "Comma-separated label names" },
            assignee: { type: "string" }, per_page: { type: "number", default: 30 },
          },
          required: ["owner", "repo"],
        },
      },
      handler: async (args) => {
        try {
          const params = new URLSearchParams({ state: (args.state as string) || "open", per_page: String(args.per_page || 30) });
          if (args.labels) params.set("labels", args.labels as string);
          if (args.assignee) params.set("assignee", args.assignee as string);
          const issues = await gh(`/repos/${args.owner}/${args.repo}/issues?${params}`) as any[];
          return jsonResult(issues.filter((i: any) => !i.pull_request).map((i: any) => ({ number: i.number, title: i.title, state: i.state, labels: i.labels.map((l: any) => l.name), assignee: i.assignee?.login, created_at: i.created_at, url: i.html_url })));
        } catch (e) { return errorResult(String(e)); }
      },
    });

    this.addTool({
      definition: {
        name: "create_issue",
        description: "Create a new issue in a repository.",
        inputSchema: {
          type: "object",
          properties: {
            owner: { type: "string" }, repo: { type: "string" },
            title: { type: "string" }, body: { type: "string" },
            labels: { type: "array", items: { type: "string" } },
            assignees: { type: "array", items: { type: "string" } },
          },
          required: ["owner", "repo", "title"],
        },
      },
      handler: async (args) => {
        try {
          const issue = await gh(`/repos/${args.owner}/${args.repo}/issues`, { method: "POST", body: JSON.stringify({ title: args.title, body: args.body || "", labels: args.labels || [], assignees: args.assignees || [] }) });
          return jsonResult(issue);
        } catch (e) { return errorResult(String(e)); }
      },
    });

    this.addTool({
      definition: {
        name: "update_issue",
        description: "Update an existing issue (title, body, state, labels, assignees).",
        inputSchema: {
          type: "object",
          properties: {
            owner: { type: "string" }, repo: { type: "string" }, issue_number: { type: "number" },
            title: { type: "string" }, body: { type: "string" },
            state: { type: "string", enum: ["open", "closed"] },
            labels: { type: "array", items: { type: "string" } },
          },
          required: ["owner", "repo", "issue_number"],
        },
      },
      handler: async (args) => {
        try {
          const payload: Record<string, unknown> = {};
          if (args.title) payload.title = args.title;
          if (args.body) payload.body = args.body;
          if (args.state) payload.state = args.state;
          if (args.labels) payload.labels = args.labels;
          const issue = await gh(`/repos/${args.owner}/${args.repo}/issues/${args.issue_number}`, { method: "PATCH", body: JSON.stringify(payload) });
          return jsonResult(issue);
        } catch (e) { return errorResult(String(e)); }
      },
    });

    this.addTool({
      definition: {
        name: "list_prs",
        description: "List pull requests in a repository.",
        inputSchema: {
          type: "object",
          properties: {
            owner: { type: "string" }, repo: { type: "string" },
            state: { type: "string", enum: ["open", "closed", "all"], default: "open" },
            per_page: { type: "number", default: 20 },
          },
          required: ["owner", "repo"],
        },
      },
      handler: async (args) => {
        try {
          const params = new URLSearchParams({ state: (args.state as string) || "open", per_page: String(args.per_page || 20) });
          const prs = await gh(`/repos/${args.owner}/${args.repo}/pulls?${params}`) as any[];
          return jsonResult(prs.map((p: any) => ({ number: p.number, title: p.title, state: p.state, author: p.user.login, base: p.base.ref, head: p.head.ref, created_at: p.created_at, url: p.html_url, mergeable: p.mergeable })));
        } catch (e) { return errorResult(String(e)); }
      },
    });

    this.addTool({
      definition: {
        name: "create_pr",
        description: "Create a pull request.",
        inputSchema: {
          type: "object",
          properties: {
            owner: { type: "string" }, repo: { type: "string" },
            title: { type: "string" }, body: { type: "string" },
            head: { type: "string", description: "Branch to merge from" },
            base: { type: "string", description: "Branch to merge into", default: "main" },
            draft: { type: "boolean", default: false },
          },
          required: ["owner", "repo", "title", "head"],
        },
      },
      handler: async (args) => {
        try {
          const pr = await gh(`/repos/${args.owner}/${args.repo}/pulls`, { method: "POST", body: JSON.stringify({ title: args.title, body: args.body || "", head: args.head, base: args.base || "main", draft: args.draft || false }) });
          return jsonResult(pr);
        } catch (e) { return errorResult(String(e)); }
      },
    });

    this.addTool({
      definition: {
        name: "list_commits",
        description: "List commits in a repository with optional filters.",
        inputSchema: {
          type: "object",
          properties: {
            owner: { type: "string" }, repo: { type: "string" },
            branch: { type: "string", description: "Branch name (default: default branch)" },
            author: { type: "string" }, since: { type: "string", description: "ISO 8601 date" },
            per_page: { type: "number", default: 20 },
          },
          required: ["owner", "repo"],
        },
      },
      handler: async (args) => {
        try {
          const params = new URLSearchParams({ per_page: String(args.per_page || 20) });
          if (args.branch) params.set("sha", args.branch as string);
          if (args.author) params.set("author", args.author as string);
          if (args.since) params.set("since", args.since as string);
          const commits = await gh(`/repos/${args.owner}/${args.repo}/commits?${params}`) as any[];
          return jsonResult(commits.map((c: any) => ({ sha: c.sha.slice(0, 7), message: c.commit.message.split("\n")[0], author: c.commit.author.name, date: c.commit.author.date, url: c.html_url })));
        } catch (e) { return errorResult(String(e)); }
      },
    });

    this.addTool({
      definition: {
        name: "get_file",
        description: "Get the contents of a file from a repository.",
        inputSchema: {
          type: "object",
          properties: {
            owner: { type: "string" }, repo: { type: "string" },
            path: { type: "string", description: "File path in repo" },
            ref: { type: "string", description: "Branch, tag, or commit SHA" },
          },
          required: ["owner", "repo", "path"],
        },
      },
      handler: async (args) => {
        try {
          const params = args.ref ? `?ref=${args.ref}` : "";
          const file = await gh(`/repos/${args.owner}/${args.repo}/contents/${args.path}${params}`) as any;
          const content = Buffer.from(file.content, "base64").toString("utf8");
          return jsonResult({ path: file.path, sha: file.sha, size: file.size, content });
        } catch (e) { return errorResult(String(e)); }
      },
    });

    this.addTool({
      definition: {
        name: "search_code",
        description: "Search for code across GitHub repositories.",
        inputSchema: {
          type: "object",
          properties: {
            query: { type: "string", description: "Search query (supports repo:, language:, extension: qualifiers)" },
            per_page: { type: "number", default: 10 },
          },
          required: ["query"],
        },
      },
      handler: async (args) => {
        try {
          const params = new URLSearchParams({ q: args.query as string, per_page: String(args.per_page || 10) });
          const results = await gh(`/search/code?${params}`) as any;
          return jsonResult({ total_count: results.total_count, items: results.items?.map((i: any) => ({ name: i.name, path: i.path, repo: i.repository.full_name, url: i.html_url })) });
        } catch (e) { return errorResult(String(e)); }
      },
    });

    this.addTool({
      definition: {
        name: "list_branches",
        description: "List all branches in a repository.",
        inputSchema: {
          type: "object",
          properties: { owner: { type: "string" }, repo: { type: "string" } },
          required: ["owner", "repo"],
        },
      },
      handler: async (args) => {
        try {
          const branches = await gh(`/repos/${args.owner}/${args.repo}/branches?per_page=100`) as any[];
          return jsonResult(branches.map((b: any) => ({ name: b.name, sha: b.commit.sha.slice(0, 7), protected: b.protected })));
        } catch (e) { return errorResult(String(e)); }
      },
    });

    this.addTool({
      definition: {
        name: "create_branch",
        description: "Create a new branch from an existing branch or commit.",
        inputSchema: {
          type: "object",
          properties: {
            owner: { type: "string" }, repo: { type: "string" },
            branch_name: { type: "string" },
            from_branch: { type: "string", description: "Source branch (default: main)", default: "main" },
          },
          required: ["owner", "repo", "branch_name"],
        },
      },
      handler: async (args) => {
        try {
          const ref = await gh(`/repos/${args.owner}/${args.repo}/git/refs/heads/${args.from_branch || "main"}`) as any;
          const sha = ref.object.sha;
          const newRef = await gh(`/repos/${args.owner}/${args.repo}/git/refs`, { method: "POST", body: JSON.stringify({ ref: `refs/heads/${args.branch_name}`, sha }) });
          return jsonResult(newRef);
        } catch (e) { return errorResult(String(e)); }
      },
    });
  }
}

new GitHubServer().start();
