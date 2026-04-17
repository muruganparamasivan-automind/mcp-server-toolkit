/**
 * Shared types for MCP Server Toolkit
 */

export interface MCPTool {
  name: string;
  description: string;
  inputSchema: {
    type: "object";
    properties: Record<string, unknown>;
    required?: string[];
  };
}

export interface MCPToolResult {
  content: Array<{
    type: "text" | "image" | "resource";
    text?: string;
    data?: string;
    mimeType?: string;
  }>;
  isError?: boolean;
}

export interface MCPResource {
  uri: string;
  name: string;
  description?: string;
  mimeType?: string;
}

export interface ServerConfig {
  name: string;
  version: string;
  description: string;
}

export type ToolHandler = (args: Record<string, unknown>) => Promise<MCPToolResult>;

export interface RegisteredTool {
  definition: MCPTool;
  handler: ToolHandler;
}

export function successResult(text: string): MCPToolResult {
  return { content: [{ type: "text", text }] };
}

export function errorResult(message: string): MCPToolResult {
  return { content: [{ type: "text", text: `Error: ${message}` }], isError: true };
}

export function jsonResult(data: unknown): MCPToolResult {
  return { content: [{ type: "text", text: JSON.stringify(data, null, 2) }] };
}
