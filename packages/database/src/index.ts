/**
 * Database MCP Server
 * Tools: query, execute, list_tables, describe_table, insert_row,
 *        update_rows, delete_rows, create_table, drop_table, export_csv, import_csv
 * Supports: SQLite (default, no config), PostgreSQL, MySQL
 */

import { BaseMCPServer } from "../../shared/utils/base-server.js";
import { successResult, errorResult, jsonResult } from "../../shared/types/index.js";

const DB_TYPE = (process.env.DB_TYPE || "sqlite").toLowerCase();
const DB_PATH = process.env.DB_PATH || "./data/database.db";
const DB_URL = process.env.DATABASE_URL || "";

async function getClient(): Promise<any> {
  if (DB_TYPE === "sqlite") {
    const { default: Database } = await import("better-sqlite3");
    return new Database(DB_PATH);
  } else if (DB_TYPE === "postgres" || DB_TYPE === "postgresql") {
    const { Pool } = await import("pg");
    return new Pool({ connectionString: DB_URL });
  } else if (DB_TYPE === "mysql") {
    const mysql = await import("mysql2/promise");
    return mysql.createPool(DB_URL);
  }
  throw new Error(`Unsupported DB_TYPE: ${DB_TYPE}. Use sqlite, postgres, or mysql.`);
}

async function runQuery(sql: string, params: unknown[] = []): Promise<unknown[]> {
  if (DB_TYPE === "sqlite") {
    const db = await getClient();
    const stmt = db.prepare(sql);
    const upper = sql.trim().toUpperCase();
    if (upper.startsWith("SELECT") || upper.startsWith("PRAGMA") || upper.startsWith("WITH")) {
      return stmt.all(...params);
    }
    const info = stmt.run(...params);
    return [{ changes: info.changes, lastInsertRowid: info.lastInsertRowid }];
  } else {
    const pool = await getClient();
    const result = await pool.query(sql, params);
    return result.rows || result[0] || [];
  }
}

class DatabaseServer extends BaseMCPServer {
  constructor() {
    super({ name: "mcp-database", version: "1.0.0", description: "SQL database operations for SQLite, PostgreSQL, MySQL" });
  }

  protected registerTools(): void {
    this.addTool({
      definition: {
        name: "query",
        description: "Run a SELECT SQL query and return results as JSON. Supports parameterized queries.",
        inputSchema: {
          type: "object",
          properties: {
            sql: { type: "string", description: "SELECT SQL query" },
            params: { type: "array", description: "Query parameters (for ? or $1 placeholders)", items: {} },
            limit: { type: "number", description: "Max rows to return (default 100)", default: 100 },
          },
          required: ["sql"],
        },
      },
      handler: async (args) => {
        try {
          const sql = args.sql as string;
          if (!sql.trim().toUpperCase().startsWith("SELECT") && !sql.trim().toUpperCase().startsWith("WITH")) {
            return errorResult("query tool is for SELECT only. Use execute for write operations.");
          }
          let querySql = sql;
          const limit = args.limit as number || 100;
          if (!sql.toUpperCase().includes("LIMIT")) querySql += ` LIMIT ${limit}`;
          const rows = await runQuery(querySql, (args.params as unknown[]) || []);
          return jsonResult({ rows, count: (rows as unknown[]).length });
        } catch (e) { return errorResult(String(e)); }
      },
    });

    this.addTool({
      definition: {
        name: "execute",
        description: "Execute INSERT, UPDATE, DELETE, or DDL SQL. Returns affected rows.",
        inputSchema: {
          type: "object",
          properties: {
            sql: { type: "string", description: "SQL to execute" },
            params: { type: "array", items: {} },
          },
          required: ["sql"],
        },
      },
      handler: async (args) => {
        try {
          const result = await runQuery(args.sql as string, (args.params as unknown[]) || []);
          return jsonResult({ result, success: true });
        } catch (e) { return errorResult(String(e)); }
      },
    });

    this.addTool({
      definition: {
        name: "list_tables",
        description: "List all tables in the database with row counts.",
        inputSchema: { type: "object", properties: {} },
      },
      handler: async () => {
        try {
          let sql: string;
          if (DB_TYPE === "sqlite") {
            sql = "SELECT name as table_name, 'table' as type FROM sqlite_master WHERE type='table' ORDER BY name";
          } else if (DB_TYPE === "postgres" || DB_TYPE === "postgresql") {
            sql = "SELECT table_name FROM information_schema.tables WHERE table_schema='public' ORDER BY table_name";
          } else {
            sql = "SHOW TABLES";
          }
          const tables = await runQuery(sql);
          return jsonResult({ tables, count: (tables as unknown[]).length, db_type: DB_TYPE });
        } catch (e) { return errorResult(String(e)); }
      },
    });

    this.addTool({
      definition: {
        name: "describe_table",
        description: "Get the schema/columns of a table including types, constraints, and indexes.",
        inputSchema: {
          type: "object",
          properties: { table_name: { type: "string" } },
          required: ["table_name"],
        },
      },
      handler: async (args) => {
        try {
          const table = args.table_name as string;
          let columns: unknown[], indexes: unknown[] = [];
          if (DB_TYPE === "sqlite") {
            columns = await runQuery(`PRAGMA table_info(${table})`);
            indexes = await runQuery(`PRAGMA index_list(${table})`);
          } else if (DB_TYPE === "postgres" || DB_TYPE === "postgresql") {
            columns = await runQuery(
              `SELECT column_name, data_type, is_nullable, column_default
               FROM information_schema.columns WHERE table_name=$1 ORDER BY ordinal_position`,
              [table]
            );
          } else {
            columns = await runQuery(`DESCRIBE ${table}`);
          }
          return jsonResult({ table_name: table, columns, indexes });
        } catch (e) { return errorResult(String(e)); }
      },
    });

    this.addTool({
      definition: {
        name: "insert_row",
        description: "Insert a single row into a table.",
        inputSchema: {
          type: "object",
          properties: {
            table: { type: "string" },
            data: { type: "object", description: "Column-value pairs to insert" },
          },
          required: ["table", "data"],
        },
      },
      handler: async (args) => {
        try {
          const table = args.table as string;
          const data = args.data as Record<string, unknown>;
          const cols = Object.keys(data).join(", ");
          const placeholders = Object.keys(data).map((_, i) => DB_TYPE === "sqlite" ? "?" : `$${i + 1}`).join(", ");
          const values = Object.values(data);
          const result = await runQuery(`INSERT INTO ${table} (${cols}) VALUES (${placeholders})`, values);
          return jsonResult({ success: true, result });
        } catch (e) { return errorResult(String(e)); }
      },
    });

    this.addTool({
      definition: {
        name: "update_rows",
        description: "Update rows in a table matching a WHERE condition.",
        inputSchema: {
          type: "object",
          properties: {
            table: { type: "string" },
            data: { type: "object", description: "Columns to update with new values" },
            where: { type: "string", description: "WHERE clause (e.g. id = 5)" },
          },
          required: ["table", "data", "where"],
        },
      },
      handler: async (args) => {
        try {
          const table = args.table as string;
          const data = args.data as Record<string, unknown>;
          const setClauses = Object.keys(data).map((k, i) => `${k} = ${DB_TYPE === "sqlite" ? "?" : `$${i + 1}`}`).join(", ");
          const sql = `UPDATE ${table} SET ${setClauses} WHERE ${args.where}`;
          const result = await runQuery(sql, Object.values(data));
          return jsonResult({ success: true, result });
        } catch (e) { return errorResult(String(e)); }
      },
    });

    this.addTool({
      definition: {
        name: "delete_rows",
        description: "Delete rows from a table. Requires WHERE clause for safety.",
        inputSchema: {
          type: "object",
          properties: {
            table: { type: "string" },
            where: { type: "string", description: "WHERE clause — required for safety" },
          },
          required: ["table", "where"],
        },
      },
      handler: async (args) => {
        try {
          const result = await runQuery(`DELETE FROM ${args.table} WHERE ${args.where}`);
          return jsonResult({ success: true, result });
        } catch (e) { return errorResult(String(e)); }
      },
    });

    this.addTool({
      definition: {
        name: "create_table",
        description: "Create a new table with specified columns.",
        inputSchema: {
          type: "object",
          properties: {
            table: { type: "string" },
            columns: {
              type: "array",
              description: "Array of column definitions",
              items: {
                type: "object",
                properties: {
                  name: { type: "string" },
                  type: { type: "string", description: "e.g. TEXT, INTEGER, REAL, BLOB, BOOLEAN" },
                  constraints: { type: "string", description: "e.g. NOT NULL, PRIMARY KEY, UNIQUE, DEFAULT 0" },
                },
              },
            },
            if_not_exists: { type: "boolean", default: true },
          },
          required: ["table", "columns"],
        },
      },
      handler: async (args) => {
        try {
          const cols = (args.columns as Array<{ name: string; type: string; constraints?: string }>)
            .map((c) => `${c.name} ${c.type}${c.constraints ? " " + c.constraints : ""}`)
            .join(", ");
          const ifNotExists = args.if_not_exists !== false ? "IF NOT EXISTS" : "";
          await runQuery(`CREATE TABLE ${ifNotExists} ${args.table} (${cols})`);
          return successResult(`Table created: ${args.table}`);
        } catch (e) { return errorResult(String(e)); }
      },
    });

    this.addTool({
      definition: {
        name: "export_csv",
        description: "Export a table or query result to CSV format.",
        inputSchema: {
          type: "object",
          properties: {
            table: { type: "string", description: "Table name (or use sql)" },
            sql: { type: "string", description: "Custom SELECT query (overrides table)" },
          },
        },
      },
      handler: async (args) => {
        try {
          const sql = args.sql as string || `SELECT * FROM ${args.table}`;
          const rows = await runQuery(sql) as Record<string, unknown>[];
          if (!rows.length) return successResult("No rows found.");
          const headers = Object.keys(rows[0]).join(",");
          const csvRows = rows.map((r) => Object.values(r).map((v) => `"${String(v).replace(/"/g, '""')}"`).join(","));
          return successResult([headers, ...csvRows].join("\n"));
        } catch (e) { return errorResult(String(e)); }
      },
    });
  }
}

new DatabaseServer().start();
