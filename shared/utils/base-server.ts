/**
 * Base MCP Server - Handles JSON-RPC protocol, tool registration, and stdio transport.
 * All MCP servers in this toolkit extend this class.
 */

import { createInterface } from "readline";
import { RegisteredTool, MCPToolResult, ServerConfig } from "../../shared/types/index.js";

interface JSONRPCRequest {
  jsonrpc: "2.0";
  id: number | string | null;
  method: string;
  params?: Record<string, unknown>;
}

interface JSONRPCResponse {
  jsonrpc: "2.0";
  id: number | string | null;
  result?: unknown;
  error?: { code: number; message: string; data?: unknown };
}

export abstract class BaseMCPServer {
  protected tools: Map<string, RegisteredTool> = new Map();
  protected config: ServerConfig;

  constructor(config: ServerConfig) {
    this.config = config;
    this.registerTools();
  }

  protected abstract registerTools(): void;

  protected addTool(tool: RegisteredTool): void {
    this.tools.set(tool.definition.name, tool);
  }

  private send(data: JSONRPCResponse): void {
    process.stdout.write(JSON.stringify(data) + "\n");
  }

  private async handleRequest(req: JSONRPCRequest): Promise<void> {
    try {
      switch (req.method) {
        case "initialize":
          this.send({
            jsonrpc: "2.0",
            id: req.id,
            result: {
              protocolVersion: "2024-11-05",
              capabilities: { tools: {}, resources: {} },
              serverInfo: { name: this.config.name, version: this.config.version },
            },
          });
          break;

        case "tools/list":
          this.send({
            jsonrpc: "2.0",
            id: req.id,
            result: {
              tools: Array.from(this.tools.values()).map((t) => t.definition),
            },
          });
          break;

        case "tools/call": {
          const { name, arguments: args = {} } = req.params as { name: string; arguments: Record<string, unknown> };
          const tool = this.tools.get(name);
          if (!tool) {
            this.send({
              jsonrpc: "2.0",
              id: req.id,
              error: { code: -32601, message: `Tool not found: ${name}` },
            });
            return;
          }
          const result: MCPToolResult = await tool.handler(args);
          this.send({ jsonrpc: "2.0", id: req.id, result });
          break;
        }

        case "resources/list":
          this.send({ jsonrpc: "2.0", id: req.id, result: { resources: [] } });
          break;

        case "ping":
          this.send({ jsonrpc: "2.0", id: req.id, result: {} });
          break;

        default:
          this.send({
            jsonrpc: "2.0",
            id: req.id,
            error: { code: -32601, message: `Method not found: ${req.method}` },
          });
      }
    } catch (err) {
      this.send({
        jsonrpc: "2.0",
        id: req.id,
        error: { code: -32603, message: err instanceof Error ? err.message : String(err) },
      });
    }
  }

  start(): void {
    const rl = createInterface({ input: process.stdin, terminal: false });
    rl.on("line", async (line: string) => {
      if (!line.trim()) return;
      try {
        const req: JSONRPCRequest = JSON.parse(line);
        await this.handleRequest(req);
      } catch {
        // Ignore malformed input
      }
    });
    rl.on("close", () => process.exit(0));
    process.stderr.write(`[${this.config.name}] MCP server started (${this.tools.size} tools)\n`);
  }
}
