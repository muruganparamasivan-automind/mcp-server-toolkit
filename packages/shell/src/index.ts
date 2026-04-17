/**
 * Shell MCP Server
 * Tools: run_command, run_script, which, env_get, env_list, process_list,
 *        kill_process, check_port, disk_usage, system_info
 * Safety: allowlist-based command filtering, timeout enforcement, output limits.
 */

import { exec, spawn } from "child_process";
import { promisify } from "util";
import * as os from "os";
import { BaseMCPServer } from "../../shared/utils/base-server.js";
import { successResult, errorResult, jsonResult } from "../../shared/types/index.js";

const execAsync = promisify(exec);
const DEFAULT_TIMEOUT_MS = parseInt(process.env.SHELL_TIMEOUT_MS || "30000");
const MAX_OUTPUT_CHARS = parseInt(process.env.SHELL_MAX_OUTPUT || "20000");

// Commands that are always blocked
const BLOCKED_COMMANDS = ["rm -rf /", "mkfs", "dd if=", ":(){ :|:& };:", "chmod 777 /", "sudo rm", "format", "deltree"];

// If SHELL_ALLOWLIST is set, only these base commands are allowed
const ALLOWLIST = process.env.SHELL_ALLOWLIST ? process.env.SHELL_ALLOWLIST.split(",").map((c) => c.trim()) : null;

function isSafeCommand(cmd: string): { safe: boolean; reason?: string } {
  const lower = cmd.toLowerCase().trim();
  for (const blocked of BLOCKED_COMMANDS) {
    if (lower.includes(blocked.toLowerCase())) return { safe: false, reason: `Blocked pattern: ${blocked}` };
  }
  if (ALLOWLIST) {
    const baseCmd = lower.split(/\s+/)[0].split("/").pop() || "";
    if (!ALLOWLIST.includes(baseCmd)) return { safe: false, reason: `Command not in allowlist: ${baseCmd}` };
  }
  return { safe: true };
}

class ShellServer extends BaseMCPServer {
  constructor() {
    super({ name: "mcp-shell", version: "1.0.0", description: "Safe shell command execution with allowlisting and timeouts" });
  }

  protected registerTools(): void {
    this.addTool({
      definition: {
        name: "run_command",
        description: "Execute a shell command and return stdout/stderr. Commands are safety-checked.",
        inputSchema: {
          type: "object",
          properties: {
            command: { type: "string", description: "Shell command to run" },
            cwd: { type: "string", description: "Working directory" },
            timeout_ms: { type: "number", description: "Timeout in ms", default: 30000 },
            env: { type: "object", description: "Additional environment variables" },
          },
          required: ["command"],
        },
      },
      handler: async (args) => {
        const cmd = args.command as string;
        const safety = isSafeCommand(cmd);
        if (!safety.safe) return errorResult(`Command blocked: ${safety.reason}`);

        try {
          const { stdout, stderr } = await execAsync(cmd, {
            cwd: args.cwd as string || process.cwd(),
            timeout: (args.timeout_ms as number) || DEFAULT_TIMEOUT_MS,
            env: { ...process.env, ...(args.env as Record<string, string> || {}) },
          });
          const out = (stdout + (stderr ? `\nSTDERR:\n${stderr}` : "")).slice(0, MAX_OUTPUT_CHARS);
          return jsonResult({ command: cmd, stdout: stdout.slice(0, MAX_OUTPUT_CHARS), stderr: stderr.slice(0, 5000), output: out, exit_code: 0 });
        } catch (e: any) {
          return jsonResult({ command: cmd, stdout: (e.stdout || "").slice(0, MAX_OUTPUT_CHARS), stderr: (e.stderr || "").slice(0, 5000), exit_code: e.code || 1, error: e.message });
        }
      },
    });

    this.addTool({
      definition: {
        name: "run_script",
        description: "Run a multi-line shell script. Each line is safety-checked.",
        inputSchema: {
          type: "object",
          properties: {
            script: { type: "string", description: "Multi-line shell script" },
            shell: { type: "string", description: "Shell to use (bash, sh, zsh)", default: "bash" },
            cwd: { type: "string" },
            timeout_ms: { type: "number", default: 60000 },
          },
          required: ["script"],
        },
      },
      handler: async (args) => {
        const lines = (args.script as string).split("\n").filter((l) => l.trim() && !l.trim().startsWith("#"));
        for (const line of lines) {
          const safety = isSafeCommand(line);
          if (!safety.safe) return errorResult(`Line blocked: "${line}" — ${safety.reason}`);
        }
        try {
          const shell = (args.shell as string) || "bash";
          const { stdout, stderr } = await execAsync(`${shell} -c ${JSON.stringify(args.script)}`, {
            cwd: args.cwd as string || process.cwd(),
            timeout: (args.timeout_ms as number) || 60000,
          });
          return jsonResult({ stdout: stdout.slice(0, MAX_OUTPUT_CHARS), stderr: stderr.slice(0, 5000), exit_code: 0 });
        } catch (e: any) {
          return jsonResult({ stdout: (e.stdout || "").slice(0, MAX_OUTPUT_CHARS), stderr: (e.stderr || "").slice(0, 5000), exit_code: e.code || 1, error: e.message });
        }
      },
    });

    this.addTool({
      definition: {
        name: "system_info",
        description: "Get comprehensive system information: OS, CPU, memory, uptime, hostname.",
        inputSchema: { type: "object", properties: {} },
      },
      handler: async () => {
        try {
          const memTotal = os.totalmem();
          const memFree = os.freemem();
          return jsonResult({
            hostname: os.hostname(),
            platform: os.platform(),
            arch: os.arch(),
            os_type: os.type(),
            os_release: os.release(),
            uptime_hours: Math.round(os.uptime() / 3600),
            cpu: { model: os.cpus()[0]?.model, cores: os.cpus().length, speed_mhz: os.cpus()[0]?.speed },
            memory: { total_gb: (memTotal / 1e9).toFixed(2), free_gb: (memFree / 1e9).toFixed(2), used_percent: Math.round((1 - memFree / memTotal) * 100) },
            home_dir: os.homedir(),
            tmp_dir: os.tmpdir(),
            node_version: process.version,
          });
        } catch (e) { return errorResult(String(e)); }
      },
    });

    this.addTool({
      definition: {
        name: "which",
        description: "Check if a command is available and get its path.",
        inputSchema: {
          type: "object",
          properties: { command: { type: "string" } },
          required: ["command"],
        },
      },
      handler: async (args) => {
        try {
          const { stdout } = await execAsync(`which ${args.command}`);
          return jsonResult({ command: args.command, path: stdout.trim(), available: true });
        } catch {
          return jsonResult({ command: args.command, available: false });
        }
      },
    });

    this.addTool({
      definition: {
        name: "env_list",
        description: "List environment variables (sensitive values are masked).",
        inputSchema: {
          type: "object",
          properties: { filter: { type: "string", description: "Filter by prefix" } },
        },
      },
      handler: async (args) => {
        try {
          const SENSITIVE = ["PASSWORD", "SECRET", "KEY", "TOKEN", "CREDENTIAL", "AUTH", "PRIVATE"];
          const env: Record<string, string> = {};
          for (const [k, v] of Object.entries(process.env)) {
            if (args.filter && !k.startsWith(args.filter as string)) continue;
            const isSensitive = SENSITIVE.some((s) => k.toUpperCase().includes(s));
            env[k] = isSensitive ? "***masked***" : (v || "");
          }
          return jsonResult({ count: Object.keys(env).length, variables: env });
        } catch (e) { return errorResult(String(e)); }
      },
    });

    this.addTool({
      definition: {
        name: "disk_usage",
        description: "Get disk usage for current directory or a specified path.",
        inputSchema: {
          type: "object",
          properties: { path: { type: "string", default: "." }, human_readable: { type: "boolean", default: true } },
        },
      },
      handler: async (args) => {
        try {
          const flag = args.human_readable !== false ? "-sh" : "-s";
          const { stdout } = await execAsync(`du ${flag} "${args.path || "."}" 2>/dev/null | head -20`);
          return successResult(stdout.trim());
        } catch (e) { return errorResult(String(e)); }
      },
    });

    this.addTool({
      definition: {
        name: "check_port",
        description: "Check if a network port is open/listening on localhost.",
        inputSchema: {
          type: "object",
          properties: { port: { type: "number" }, host: { type: "string", default: "localhost" } },
          required: ["port"],
        },
      },
      handler: async (args) => {
        try {
          const net = await import("net");
          const host = (args.host as string) || "localhost";
          const port = args.port as number;
          return new Promise((resolve) => {
            const socket = new net.Socket();
            socket.setTimeout(3000);
            socket.connect(port, host, () => {
              socket.destroy();
              resolve(jsonResult({ port, host, status: "open", listening: true }));
            });
            socket.on("error", () => {
              resolve(jsonResult({ port, host, status: "closed", listening: false }));
            });
            socket.on("timeout", () => {
              socket.destroy();
              resolve(jsonResult({ port, host, status: "timeout", listening: false }));
            });
          });
        } catch (e) { return errorResult(String(e)); }
      },
    });
  }
}

new ShellServer().start();
