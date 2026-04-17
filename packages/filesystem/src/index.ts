/**
 * Filesystem MCP Server
 * Tools: read_file, write_file, append_file, delete_file, list_directory,
 *        create_directory, move_file, copy_file, file_info, search_files, tree
 */

import * as fs from "fs/promises";
import * as path from "path";
import { createReadStream } from "fs";
import { createInterface } from "readline";
import { BaseMCPServer } from "../../shared/utils/base-server.js";
import { successResult, errorResult, jsonResult } from "../../shared/types/index.js";

const ALLOWED_ROOT = process.env.FILESYSTEM_ROOT || process.cwd();

function safePath(userPath: string): string {
  const resolved = path.resolve(ALLOWED_ROOT, userPath.replace(/^\//, ""));
  if (!resolved.startsWith(path.resolve(ALLOWED_ROOT))) {
    throw new Error(`Path traversal blocked: ${userPath}`);
  }
  return resolved;
}

async function dirTree(dirPath: string, depth: number = 0, maxDepth: number = 3): Promise<string> {
  if (depth > maxDepth) return "";
  const entries = await fs.readdir(dirPath, { withFileTypes: true });
  const lines: string[] = [];
  for (const entry of entries) {
    if (entry.name.startsWith(".") && depth === 0) continue;
    const prefix = "  ".repeat(depth) + (entry.isDirectory() ? "📁 " : "📄 ");
    lines.push(prefix + entry.name);
    if (entry.isDirectory() && depth < maxDepth) {
      lines.push(await dirTree(path.join(dirPath, entry.name), depth + 1, maxDepth));
    }
  }
  return lines.join("\n");
}

class FilesystemServer extends BaseMCPServer {
  constructor() {
    super({ name: "mcp-filesystem", version: "1.0.0", description: "Full filesystem operations" });
  }

  protected registerTools(): void {
    this.addTool({
      definition: {
        name: "read_file",
        description: "Read the contents of a file. Supports text and binary files.",
        inputSchema: {
          type: "object",
          properties: {
            path: { type: "string", description: "File path relative to allowed root" },
            encoding: { type: "string", description: "Encoding: utf8 (default), base64, hex", default: "utf8" },
          },
          required: ["path"],
        },
      },
      handler: async (args) => {
        try {
          const enc = (args.encoding as BufferEncoding) || "utf8";
          const content = await fs.readFile(safePath(args.path as string), enc);
          return successResult(content as string);
        } catch (e) { return errorResult(String(e)); }
      },
    });

    this.addTool({
      definition: {
        name: "write_file",
        description: "Write content to a file. Creates the file and parent directories if they don't exist.",
        inputSchema: {
          type: "object",
          properties: {
            path: { type: "string", description: "File path to write to" },
            content: { type: "string", description: "Content to write" },
            encoding: { type: "string", description: "Encoding: utf8 (default), base64", default: "utf8" },
          },
          required: ["path", "content"],
        },
      },
      handler: async (args) => {
        try {
          const p = safePath(args.path as string);
          await fs.mkdir(path.dirname(p), { recursive: true });
          await fs.writeFile(p, args.content as string, (args.encoding as BufferEncoding) || "utf8");
          return successResult(`File written: ${args.path} (${(args.content as string).length} chars)`);
        } catch (e) { return errorResult(String(e)); }
      },
    });

    this.addTool({
      definition: {
        name: "append_file",
        description: "Append content to an existing file or create it if it doesn't exist.",
        inputSchema: {
          type: "object",
          properties: {
            path: { type: "string" },
            content: { type: "string" },
          },
          required: ["path", "content"],
        },
      },
      handler: async (args) => {
        try {
          const p = safePath(args.path as string);
          await fs.mkdir(path.dirname(p), { recursive: true });
          await fs.appendFile(p, args.content as string, "utf8");
          return successResult(`Appended to: ${args.path}`);
        } catch (e) { return errorResult(String(e)); }
      },
    });

    this.addTool({
      definition: {
        name: "delete_file",
        description: "Delete a file or empty directory.",
        inputSchema: {
          type: "object",
          properties: {
            path: { type: "string" },
            recursive: { type: "boolean", description: "Delete directory recursively", default: false },
          },
          required: ["path"],
        },
      },
      handler: async (args) => {
        try {
          const p = safePath(args.path as string);
          if (args.recursive) {
            await fs.rm(p, { recursive: true, force: true });
          } else {
            await fs.unlink(p);
          }
          return successResult(`Deleted: ${args.path}`);
        } catch (e) { return errorResult(String(e)); }
      },
    });

    this.addTool({
      definition: {
        name: "list_directory",
        description: "List files and directories. Returns names, types, sizes, and modified dates.",
        inputSchema: {
          type: "object",
          properties: {
            path: { type: "string", description: "Directory path (default: root)", default: "." },
            show_hidden: { type: "boolean", default: false },
          },
        },
      },
      handler: async (args) => {
        try {
          const p = safePath((args.path as string) || ".");
          const entries = await fs.readdir(p, { withFileTypes: true });
          const result = await Promise.all(
            entries
              .filter((e) => args.show_hidden || !e.name.startsWith("."))
              .map(async (e) => {
                const stat = await fs.stat(path.join(p, e.name)).catch(() => null);
                return {
                  name: e.name,
                  type: e.isDirectory() ? "directory" : "file",
                  size: stat?.size || 0,
                  modified: stat?.mtime?.toISOString() || "",
                };
              })
          );
          return jsonResult(result);
        } catch (e) { return errorResult(String(e)); }
      },
    });

    this.addTool({
      definition: {
        name: "create_directory",
        description: "Create a directory and all parent directories.",
        inputSchema: {
          type: "object",
          properties: { path: { type: "string" } },
          required: ["path"],
        },
      },
      handler: async (args) => {
        try {
          await fs.mkdir(safePath(args.path as string), { recursive: true });
          return successResult(`Directory created: ${args.path}`);
        } catch (e) { return errorResult(String(e)); }
      },
    });

    this.addTool({
      definition: {
        name: "move_file",
        description: "Move or rename a file or directory.",
        inputSchema: {
          type: "object",
          properties: {
            source: { type: "string" },
            destination: { type: "string" },
          },
          required: ["source", "destination"],
        },
      },
      handler: async (args) => {
        try {
          await fs.rename(safePath(args.source as string), safePath(args.destination as string));
          return successResult(`Moved: ${args.source} → ${args.destination}`);
        } catch (e) { return errorResult(String(e)); }
      },
    });

    this.addTool({
      definition: {
        name: "copy_file",
        description: "Copy a file to a new location.",
        inputSchema: {
          type: "object",
          properties: {
            source: { type: "string" },
            destination: { type: "string" },
          },
          required: ["source", "destination"],
        },
      },
      handler: async (args) => {
        try {
          const dest = safePath(args.destination as string);
          await fs.mkdir(path.dirname(dest), { recursive: true });
          await fs.copyFile(safePath(args.source as string), dest);
          return successResult(`Copied: ${args.source} → ${args.destination}`);
        } catch (e) { return errorResult(String(e)); }
      },
    });

    this.addTool({
      definition: {
        name: "file_info",
        description: "Get detailed metadata about a file or directory.",
        inputSchema: {
          type: "object",
          properties: { path: { type: "string" } },
          required: ["path"],
        },
      },
      handler: async (args) => {
        try {
          const p = safePath(args.path as string);
          const stat = await fs.stat(p);
          return jsonResult({
            path: args.path,
            type: stat.isDirectory() ? "directory" : "file",
            size_bytes: stat.size,
            size_human: stat.size > 1048576 ? `${(stat.size / 1048576).toFixed(2)} MB`
              : stat.size > 1024 ? `${(stat.size / 1024).toFixed(1)} KB` : `${stat.size} B`,
            created: stat.birthtime.toISOString(),
            modified: stat.mtime.toISOString(),
            accessed: stat.atime.toISOString(),
            permissions: stat.mode.toString(8),
          });
        } catch (e) { return errorResult(String(e)); }
      },
    });

    this.addTool({
      definition: {
        name: "search_files",
        description: "Search for files by name pattern or content. Supports glob patterns.",
        inputSchema: {
          type: "object",
          properties: {
            directory: { type: "string", default: "." },
            pattern: { type: "string", description: "Filename pattern (e.g. *.ts, config.*)" },
            content_search: { type: "string", description: "Search for this text inside files" },
            max_results: { type: "number", default: 50 },
          },
          required: ["pattern"],
        },
      },
      handler: async (args) => {
        try {
          const baseDir = safePath((args.directory as string) || ".");
          const pattern = args.pattern as string;
          const contentSearch = args.content_search as string | undefined;
          const maxResults = (args.max_results as number) || 50;
          const matches: string[] = [];

          async function walk(dir: string): Promise<void> {
            if (matches.length >= maxResults) return;
            const entries = await fs.readdir(dir, { withFileTypes: true }).catch(() => []);
            for (const entry of entries) {
              if (matches.length >= maxResults) break;
              const fullPath = path.join(dir, entry.name);
              const relPath = path.relative(baseDir, fullPath);
              if (entry.name.startsWith(".") || entry.name === "node_modules") continue;

              if (entry.isDirectory()) {
                await walk(fullPath);
              } else {
                const nameMatch = entry.name.match(pattern.replace(/\*/g, ".*").replace(/\?/g, "."));
                if (nameMatch || entry.name.includes(pattern.replace(/\*/g, ""))) {
                  if (contentSearch) {
                    const content = await fs.readFile(fullPath, "utf8").catch(() => "");
                    if (content.includes(contentSearch)) matches.push(relPath);
                  } else {
                    matches.push(relPath);
                  }
                }
              }
            }
          }

          await walk(baseDir);
          return jsonResult({ matches, count: matches.length, truncated: matches.length >= maxResults });
        } catch (e) { return errorResult(String(e)); }
      },
    });

    this.addTool({
      definition: {
        name: "tree",
        description: "Show directory tree structure up to specified depth.",
        inputSchema: {
          type: "object",
          properties: {
            path: { type: "string", default: "." },
            max_depth: { type: "number", default: 3, description: "Maximum depth (1-5)" },
          },
        },
      },
      handler: async (args) => {
        try {
          const p = safePath((args.path as string) || ".");
          const maxDepth = Math.min((args.max_depth as number) || 3, 5);
          const tree = await dirTree(p, 0, maxDepth);
          return successResult(`${args.path || "."}/\n${tree}`);
        } catch (e) { return errorResult(String(e)); }
      },
    });
  }
}

new FilesystemServer().start();
