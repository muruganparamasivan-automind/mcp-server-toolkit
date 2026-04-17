/**
 * Web MCP Server
 * Tools: http_get, http_post, http_put, http_delete, scrape_page,
 *        extract_links, take_screenshot_url, check_url_status, download_file, parse_rss
 */

import { BaseMCPServer } from "../../shared/utils/base-server.js";
import { successResult, errorResult, jsonResult } from "../../shared/types/index.js";

const DEFAULT_TIMEOUT = parseInt(process.env.WEB_TIMEOUT_MS || "15000");
const USER_AGENT = process.env.WEB_USER_AGENT || "Mozilla/5.0 (compatible; MCPWebBot/1.0)";

async function fetchWithTimeout(url: string, options: RequestInit = {}, timeout = DEFAULT_TIMEOUT): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeout);
  try {
    return await fetch(url, { ...options, signal: controller.signal, headers: { "User-Agent": USER_AGENT, ...(options.headers as Record<string, string> || {}) } });
  } finally {
    clearTimeout(timer);
  }
}

function stripHtml(html: string): string {
  return html
    .replace(/<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/gi, "")
    .replace(/<style\b[^<]*(?:(?!<\/style>)<[^<]*)*<\/style>/gi, "")
    .replace(/<nav\b[^<]*(?:(?!<\/nav>)<[^<]*)*<\/nav>/gi, "")
    .replace(/<footer\b[^<]*(?:(?!<\/footer>)<[^<]*)*<\/footer>/gi, "")
    .replace(/<[^>]+>/g, " ")
    .replace(/\s{3,}/g, "\n\n")
    .replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&nbsp;/g, " ")
    .trim();
}

class WebServer extends BaseMCPServer {
  constructor() {
    super({ name: "mcp-web", version: "1.0.0", description: "HTTP requests, web scraping, and URL utilities" });
  }

  protected registerTools(): void {
    this.addTool({
      definition: {
        name: "http_get",
        description: "Make an HTTP GET request and return the response body and headers.",
        inputSchema: {
          type: "object",
          properties: {
            url: { type: "string", description: "URL to fetch" },
            headers: { type: "object", description: "Additional request headers" },
            timeout_ms: { type: "number", description: "Timeout in milliseconds", default: 15000 },
          },
          required: ["url"],
        },
      },
      handler: async (args) => {
        try {
          const res = await fetchWithTimeout(args.url as string, { headers: args.headers as Record<string, string> || {} }, args.timeout_ms as number || DEFAULT_TIMEOUT);
          const body = await res.text();
          return jsonResult({
            status: res.status,
            statusText: res.statusText,
            headers: Object.fromEntries(res.headers.entries()),
            body: body.length > 50000 ? body.slice(0, 50000) + "\n[truncated]" : body,
            url: res.url,
          });
        } catch (e) { return errorResult(String(e)); }
      },
    });

    this.addTool({
      definition: {
        name: "http_post",
        description: "Make an HTTP POST request with JSON or form body.",
        inputSchema: {
          type: "object",
          properties: {
            url: { type: "string" },
            body: { type: "object", description: "Request body (sent as JSON)" },
            body_raw: { type: "string", description: "Raw body string (overrides body)" },
            headers: { type: "object" },
            content_type: { type: "string", default: "application/json" },
          },
          required: ["url"],
        },
      },
      handler: async (args) => {
        try {
          const contentType = (args.content_type as string) || "application/json";
          const bodyStr = args.body_raw ? args.body_raw as string : JSON.stringify(args.body || {});
          const res = await fetchWithTimeout(args.url as string, {
            method: "POST",
            headers: { "Content-Type": contentType, ...(args.headers as Record<string, string> || {}) },
            body: bodyStr,
          });
          const text = await res.text();
          let parsed;
          try { parsed = JSON.parse(text); } catch { parsed = text; }
          return jsonResult({ status: res.status, body: parsed, url: res.url });
        } catch (e) { return errorResult(String(e)); }
      },
    });

    this.addTool({
      definition: {
        name: "http_put",
        description: "Make an HTTP PUT request.",
        inputSchema: {
          type: "object",
          properties: {
            url: { type: "string" },
            body: { type: "object" },
            headers: { type: "object" },
          },
          required: ["url"],
        },
      },
      handler: async (args) => {
        try {
          const res = await fetchWithTimeout(args.url as string, {
            method: "PUT",
            headers: { "Content-Type": "application/json", ...(args.headers as Record<string, string> || {}) },
            body: JSON.stringify(args.body || {}),
          });
          return jsonResult({ status: res.status, body: await res.text() });
        } catch (e) { return errorResult(String(e)); }
      },
    });

    this.addTool({
      definition: {
        name: "http_delete",
        description: "Make an HTTP DELETE request.",
        inputSchema: {
          type: "object",
          properties: { url: { type: "string" }, headers: { type: "object" } },
          required: ["url"],
        },
      },
      handler: async (args) => {
        try {
          const res = await fetchWithTimeout(args.url as string, { method: "DELETE", headers: args.headers as Record<string, string> || {} });
          return jsonResult({ status: res.status, body: await res.text() });
        } catch (e) { return errorResult(String(e)); }
      },
    });

    this.addTool({
      definition: {
        name: "scrape_page",
        description: "Scrape a webpage and return clean readable text content, stripping HTML/CSS/JS.",
        inputSchema: {
          type: "object",
          properties: {
            url: { type: "string" },
            max_chars: { type: "number", description: "Max characters to return", default: 10000 },
            include_links: { type: "boolean", default: false },
          },
          required: ["url"],
        },
      },
      handler: async (args) => {
        try {
          const res = await fetchWithTimeout(args.url as string);
          const html = await res.text();
          const text = stripHtml(html);
          const maxChars = (args.max_chars as number) || 10000;
          const truncated = text.length > maxChars ? text.slice(0, maxChars) + "\n[content truncated]" : text;

          let links: string[] = [];
          if (args.include_links) {
            const linkMatches = [...html.matchAll(/href="([^"]+)"/g)];
            links = [...new Set(linkMatches.map((m) => m[1]).filter((l) => l.startsWith("http")))].slice(0, 30);
          }

          return jsonResult({ url: args.url, text: truncated, char_count: text.length, links: args.include_links ? links : undefined });
        } catch (e) { return errorResult(String(e)); }
      },
    });

    this.addTool({
      definition: {
        name: "extract_links",
        description: "Extract all links from a webpage, categorized by type.",
        inputSchema: {
          type: "object",
          properties: {
            url: { type: "string" },
            filter_domain: { type: "string", description: "Only return links from this domain" },
          },
          required: ["url"],
        },
      },
      handler: async (args) => {
        try {
          const res = await fetchWithTimeout(args.url as string);
          const html = await res.text();
          const baseUrl = new URL(args.url as string);

          const hrefMatches = [...html.matchAll(/href="([^"]+)"/g)].map((m) => m[1]);
          const srcMatches = [...html.matchAll(/src="([^"]+)"/g)].map((m) => m[1]);

          const normalize = (href: string): string => {
            try {
              return new URL(href, baseUrl.origin).href;
            } catch { return href; }
          };

          const allLinks = [...new Set([...hrefMatches, ...srcMatches].map(normalize))];
          const filterDomain = args.filter_domain as string | undefined;
          const filtered = filterDomain ? allLinks.filter((l) => l.includes(filterDomain)) : allLinks;

          const categorized = {
            internal: filtered.filter((l) => l.includes(baseUrl.hostname)),
            external: filtered.filter((l) => l.startsWith("http") && !l.includes(baseUrl.hostname)),
            images: filtered.filter((l) => /\.(jpg|jpeg|png|gif|webp|svg)/.test(l)),
            documents: filtered.filter((l) => /\.(pdf|doc|docx|xls|xlsx)/.test(l)),
          };

          return jsonResult({ url: args.url, total: filtered.length, categorized });
        } catch (e) { return errorResult(String(e)); }
      },
    });

    this.addTool({
      definition: {
        name: "check_url_status",
        description: "Check HTTP status, response time, and headers for a list of URLs.",
        inputSchema: {
          type: "object",
          properties: {
            urls: { type: "array", items: { type: "string" }, description: "URLs to check (max 20)" },
          },
          required: ["urls"],
        },
      },
      handler: async (args) => {
        try {
          const urls = (args.urls as string[]).slice(0, 20);
          const results = await Promise.all(urls.map(async (url) => {
            const t0 = Date.now();
            try {
              const res = await fetchWithTimeout(url, {}, 10000);
              return { url, status: res.status, ok: res.ok, response_ms: Date.now() - t0, content_type: res.headers.get("content-type") };
            } catch (e) {
              return { url, status: 0, ok: false, response_ms: Date.now() - t0, error: String(e) };
            }
          }));
          return jsonResult(results);
        } catch (e) { return errorResult(String(e)); }
      },
    });

    this.addTool({
      definition: {
        name: "parse_rss",
        description: "Fetch and parse an RSS/Atom feed, returning recent items.",
        inputSchema: {
          type: "object",
          properties: {
            url: { type: "string", description: "RSS/Atom feed URL" },
            max_items: { type: "number", default: 20 },
          },
          required: ["url"],
        },
      },
      handler: async (args) => {
        try {
          const res = await fetchWithTimeout(args.url as string);
          const xml = await res.text();
          const maxItems = (args.max_items as number) || 20;
          const items: Array<Record<string, string>> = [];

          const itemMatches = [...xml.matchAll(/<item>([\s\S]*?)<\/item>/g)];
          const entryMatches = [...xml.matchAll(/<entry>([\s\S]*?)<\/entry>/g)];
          const allItems = [...itemMatches, ...entryMatches].slice(0, maxItems);

          for (const match of allItems) {
            const content = match[1];
            const get = (tag: string) => content.match(new RegExp(`<${tag}[^>]*><!\\[CDATA\\[([\\s\\S]*?)\\]\\]></${tag}>|<${tag}[^>]*>([^<]*)</${tag}>`))?.[1] || content.match(new RegExp(`<${tag}[^>]*>([^<]*)</${tag}>`))?.[1] || "";
            items.push({
              title: get("title"),
              link: get("link"),
              description: get("description") || get("summary"),
              pubDate: get("pubDate") || get("published") || get("updated"),
              author: get("author") || get("dc:creator"),
            });
          }

          const feedTitle = xml.match(/<title[^>]*>(?:<!\[CDATA\[)?(.*?)(?:\]\]>)?<\/title>/)?.[1] || "";
          return jsonResult({ feed_title: feedTitle, items_count: items.length, items });
        } catch (e) { return errorResult(String(e)); }
      },
    });
  }
}

new WebServer().start();
