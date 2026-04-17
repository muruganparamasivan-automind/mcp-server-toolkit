/**
 * Memory MCP Server
 * Persistent key-value memory + semantic search for Claude across sessions.
 * Tools: remember, recall, search_memory, forget, list_memories,
 *        remember_fact, recall_facts, export_memory, import_memory, clear_all
 */

import * as fs from "fs/promises";
import * as path from "path";
import { createHash } from "crypto";
import { BaseMCPServer } from "../../shared/utils/base-server.js";
import { successResult, errorResult, jsonResult } from "../../shared/types/index.js";

const MEMORY_DIR = process.env.MEMORY_DIR || "./data/memory";
const MEMORY_FILE = path.join(MEMORY_DIR, "memories.json");

interface Memory {
  id: string;
  key: string;
  value: string;
  tags: string[];
  category: string;
  importance: number;
  created_at: string;
  updated_at: string;
  access_count: number;
}

interface MemoryStore {
  memories: Record<string, Memory>;
  facts: string[];
  metadata: { created_at: string; total_memories: number };
}

async function loadStore(): Promise<MemoryStore> {
  try {
    await fs.mkdir(MEMORY_DIR, { recursive: true });
    const raw = await fs.readFile(MEMORY_FILE, "utf8");
    return JSON.parse(raw);
  } catch {
    return { memories: {}, facts: [], metadata: { created_at: new Date().toISOString(), total_memories: 0 } };
  }
}

async function saveStore(store: MemoryStore): Promise<void> {
  await fs.mkdir(MEMORY_DIR, { recursive: true });
  store.metadata.total_memories = Object.keys(store.memories).length;
  await fs.writeFile(MEMORY_FILE, JSON.stringify(store, null, 2));
}

function makeId(key: string): string {
  return createHash("md5").update(key).digest("hex").slice(0, 8);
}

function relevanceScore(memory: Memory, query: string): number {
  const q = query.toLowerCase();
  const text = `${memory.key} ${memory.value} ${memory.tags.join(" ")} ${memory.category}`.toLowerCase();
  const words = q.split(/\s+/);
  const matches = words.filter((w) => w.length > 2 && text.includes(w)).length;
  return (matches / words.length) * (1 + memory.importance * 0.2) * (1 + Math.log(1 + memory.access_count) * 0.1);
}

class MemoryServer extends BaseMCPServer {
  constructor() {
    super({ name: "mcp-memory", version: "1.0.0", description: "Persistent memory store with semantic search for Claude" });
  }

  protected registerTools(): void {
    this.addTool({
      definition: {
        name: "remember",
        description: "Store a piece of information with a key for later retrieval. Overwrites if key exists.",
        inputSchema: {
          type: "object",
          properties: {
            key: { type: "string", description: "Unique identifier for this memory" },
            value: { type: "string", description: "Content to remember" },
            tags: { type: "array", items: { type: "string" }, description: "Tags for categorization" },
            category: { type: "string", description: "Category (e.g. preference, fact, task, person, project)", default: "general" },
            importance: { type: "number", description: "Importance 1-5 (default 3)", default: 3 },
          },
          required: ["key", "value"],
        },
      },
      handler: async (args) => {
        try {
          const store = await loadStore();
          const id = makeId(args.key as string);
          const now = new Date().toISOString();
          const existing = store.memories[id];
          store.memories[id] = {
            id,
            key: args.key as string,
            value: args.value as string,
            tags: (args.tags as string[]) || [],
            category: (args.category as string) || "general",
            importance: Math.min(5, Math.max(1, (args.importance as number) || 3)),
            created_at: existing?.created_at || now,
            updated_at: now,
            access_count: existing?.access_count || 0,
          };
          await saveStore(store);
          return successResult(`Remembered: "${args.key}" (id: ${id})`);
        } catch (e) { return errorResult(String(e)); }
      },
    });

    this.addTool({
      definition: {
        name: "recall",
        description: "Retrieve a specific memory by its exact key.",
        inputSchema: {
          type: "object",
          properties: { key: { type: "string" } },
          required: ["key"],
        },
      },
      handler: async (args) => {
        try {
          const store = await loadStore();
          const id = makeId(args.key as string);
          const memory = store.memories[id];
          if (!memory) return errorResult(`No memory found for key: "${args.key}"`);
          memory.access_count++;
          await saveStore(store);
          return jsonResult(memory);
        } catch (e) { return errorResult(String(e)); }
      },
    });

    this.addTool({
      definition: {
        name: "search_memory",
        description: "Search memories by relevance to a query. Returns best matches sorted by relevance.",
        inputSchema: {
          type: "object",
          properties: {
            query: { type: "string", description: "Natural language search query" },
            top_k: { type: "number", description: "Number of results to return", default: 5 },
            category: { type: "string", description: "Filter by category" },
            min_importance: { type: "number", description: "Minimum importance level (1-5)", default: 1 },
          },
          required: ["query"],
        },
      },
      handler: async (args) => {
        try {
          const store = await loadStore();
          let memories = Object.values(store.memories);
          if (args.category) memories = memories.filter((m) => m.category === args.category);
          if (args.min_importance) memories = memories.filter((m) => m.importance >= (args.min_importance as number));

          const scored = memories
            .map((m) => ({ ...m, _score: relevanceScore(m, args.query as string) }))
            .filter((m) => m._score > 0)
            .sort((a, b) => b._score - a._score)
            .slice(0, (args.top_k as number) || 5);

          return jsonResult({ query: args.query, results: scored, total_searched: memories.length });
        } catch (e) { return errorResult(String(e)); }
      },
    });

    this.addTool({
      definition: {
        name: "forget",
        description: "Delete a specific memory by key.",
        inputSchema: {
          type: "object",
          properties: { key: { type: "string" } },
          required: ["key"],
        },
      },
      handler: async (args) => {
        try {
          const store = await loadStore();
          const id = makeId(args.key as string);
          if (!store.memories[id]) return errorResult(`No memory found for key: "${args.key}"`);
          delete store.memories[id];
          await saveStore(store);
          return successResult(`Forgotten: "${args.key}"`);
        } catch (e) { return errorResult(String(e)); }
      },
    });

    this.addTool({
      definition: {
        name: "list_memories",
        description: "List all stored memories with optional filters.",
        inputSchema: {
          type: "object",
          properties: {
            category: { type: "string" },
            tag: { type: "string" },
            sort_by: { type: "string", enum: ["created_at", "updated_at", "importance", "access_count"], default: "updated_at" },
            limit: { type: "number", default: 50 },
          },
        },
      },
      handler: async (args) => {
        try {
          const store = await loadStore();
          let memories = Object.values(store.memories);
          if (args.category) memories = memories.filter((m) => m.category === args.category);
          if (args.tag) memories = memories.filter((m) => m.tags.includes(args.tag as string));

          const sortBy = (args.sort_by as keyof Memory) || "updated_at";
          memories.sort((a, b) => String(b[sortBy]).localeCompare(String(a[sortBy])));
          memories = memories.slice(0, (args.limit as number) || 50);

          return jsonResult({ total: Object.keys(store.memories).length, shown: memories.length, memories: memories.map((m) => ({ key: m.key, value: m.value.slice(0, 100) + (m.value.length > 100 ? "..." : ""), category: m.category, tags: m.tags, importance: m.importance, updated_at: m.updated_at })) });
        } catch (e) { return errorResult(String(e)); }
      },
    });

    this.addTool({
      definition: {
        name: "remember_fact",
        description: "Store a quick, unkeyed fact or note in a simple list.",
        inputSchema: {
          type: "object",
          properties: { fact: { type: "string", description: "Fact or note to remember" } },
          required: ["fact"],
        },
      },
      handler: async (args) => {
        try {
          const store = await loadStore();
          store.facts.push(`[${new Date().toISOString()}] ${args.fact}`);
          await saveStore(store);
          return successResult(`Fact stored. Total facts: ${store.facts.length}`);
        } catch (e) { return errorResult(String(e)); }
      },
    });

    this.addTool({
      definition: {
        name: "recall_facts",
        description: "Retrieve all stored quick facts, optionally filtered by keyword.",
        inputSchema: {
          type: "object",
          properties: {
            filter: { type: "string", description: "Keyword filter" },
            limit: { type: "number", default: 20 },
          },
        },
      },
      handler: async (args) => {
        try {
          const store = await loadStore();
          let facts = store.facts;
          if (args.filter) facts = facts.filter((f) => f.toLowerCase().includes((args.filter as string).toLowerCase()));
          return jsonResult({ total: facts.length, facts: facts.slice(-(args.limit as number || 20)) });
        } catch (e) { return errorResult(String(e)); }
      },
    });

    this.addTool({
      definition: {
        name: "export_memory",
        description: "Export all memories to a JSON string (for backup or transfer).",
        inputSchema: { type: "object", properties: {} },
      },
      handler: async () => {
        try {
          const store = await loadStore();
          return successResult(JSON.stringify(store, null, 2));
        } catch (e) { return errorResult(String(e)); }
      },
    });

    this.addTool({
      definition: {
        name: "clear_all",
        description: "Clear all memories permanently. Use with caution.",
        inputSchema: {
          type: "object",
          properties: { confirm: { type: "string", description: "Must be 'YES_CLEAR_ALL' to confirm" } },
          required: ["confirm"],
        },
      },
      handler: async (args) => {
        try {
          if (args.confirm !== "YES_CLEAR_ALL") return errorResult("Confirmation required: set confirm to 'YES_CLEAR_ALL'");
          const emptyStore: MemoryStore = { memories: {}, facts: [], metadata: { created_at: new Date().toISOString(), total_memories: 0 } };
          await saveStore(emptyStore);
          return successResult("All memories cleared.");
        } catch (e) { return errorResult(String(e)); }
      },
    });
  }
}

new MemoryServer().start();
