#!/usr/bin/env node
// Smoke test: spawn the MCP server over stdio, initialize, list tools,
// and assert the generated fleet tools carry real schemas.
// Also exercises the free discovery tools without making any payment.
// Usage: node scripts/smoke.mjs

import { spawn } from "node:child_process";

const child = spawn(process.execPath, ["index.mjs"], { stdio: ["pipe", "pipe", "inherit"] });
let buf = "";
child.stdout.on("data", (d) => (buf += d));

const send = (o) => child.stdin.write(JSON.stringify(o) + "\n");
const fail = (msg) => { console.error("SMOKE FAIL:", msg); child.kill(); process.exit(1); };

send({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "smoke", version: "0" } } });
setTimeout(() => send({ jsonrpc: "2.0", method: "notifications/initialized" }), 400);
setTimeout(() => send({ jsonrpc: "2.0", id: 2, method: "tools/list", params: {} }), 1200);

const timer = setTimeout(() => fail("timed out waiting for smoke responses"), 30000);
const handled = new Set();
let toolsValidated = false;
let searchValidated = false;
let budgetValidated = false;
let generatedCount = 0;
let requiredCount = 0;
let readOnlyCount = 0;
let toolCount = 0;

function parseToolJson(msg, label) {
  const text = msg.result?.content?.[0]?.text;
  if (!text) fail(`${label} returned no text content`);
  try { return JSON.parse(text); } catch (e) { fail(`${label} returned non-JSON content: ${String(e?.message ?? e)}`); }
}

function finishIfDone() {
  if (!toolsValidated || !searchValidated || !budgetValidated) return;
  clearTimeout(timer);
  console.log(`SMOKE OK: ${toolCount} tools, ${generatedCount} generated, ${requiredCount} with required params, ${readOnlyCount} read-only, catalog search + budget verified`);
  child.kill();
  process.exit(0);
}

const poll = setInterval(() => {
  for (const line of buf.split("\n")) {
    if (!line.trim()) continue;
    let msg;
    try { msg = JSON.parse(line); } catch { continue; }
    if (![2, 3, 4].includes(msg.id) || handled.has(msg.id)) continue;
    handled.add(msg.id);

    if (msg.id === 2) {
      const tools = msg.result?.tools ?? [];
      toolCount = tools.length;
      if (tools.length < 50 || tools.length > 300) fail(`expected 50-300 tools (collapsed surface), got ${tools.length}`);

      const catalog = tools.find((t) => t.name === "x402_catalog");
      if (!catalog) fail("x402_catalog tool missing");
      const search = tools.find((t) => t.name === "x402_catalog_search");
      if (!search) fail("x402_catalog_search tool missing");
      if (!search.inputSchema?.properties?.q) fail("x402_catalog_search missing q input");
      const budget = tools.find((t) => t.name === "x402_budget");
      if (!budget) fail("x402_budget tool missing");
      const call = tools.find((t) => t.name === "x402_call");
      if (!call) fail("x402_call router tool missing");
      for (const f of ["product", "endpoint", "args"]) {
        if (!call.inputSchema?.properties?.[f]) fail(`x402_call missing arg ${f}`);
      }

      // Spec products collapse into x402_call; curated products keep tools.
      const utilityTools = ["x402_catalog", "x402_catalog_search", "x402_budget", "x402_call"];
      const generated = tools.filter((t) => t.name.startsWith("x402_") && !utilityTools.includes(t.name));
      generatedCount = generated.length;
      const bad = generated.find((t) => !t.title || !t.description || !t.inputSchema || !t.annotations);
      if (bad) fail(`tool ${bad.name} missing title/description/inputSchema/annotations`);

      // Path-param tools must declare their params as required properties.
      const withPath = generated.filter((t) => t.inputSchema?.required?.length > 0);
      requiredCount = withPath.length;
      if (withPath.length < 10) fail(`only ${withPath.length} tools declare required path params`);
      const sample = withPath[0];
      for (const req of sample.inputSchema.required) {
        if (!sample.inputSchema.properties?.[req]?.description) {
          fail(`tool ${sample.name} param ${req} lacks description`);
        }
      }

      // Premium brief bundles must expose POST body fields as first-class tool
      // inputs, including array-valued parameters.
      const newsBundle = tools.find((t) => t.name === "x402_brief_post_v1_bundles_news_compare");
      if (!newsBundle) fail("brief news-compare bundle tool missing");
      if (!newsBundle.description?.includes("$0.08")) fail("news-compare bundle missing exact endpoint price in description");
      for (const f of ["q", "languages", "body"]) {
        if (!newsBundle.inputSchema?.properties?.[f]) fail(`news-compare bundle missing input ${f}`);
      }
      for (const f of ["q", "languages"]) {
        if (!newsBundle.inputSchema?.required?.includes(f)) fail(`news-compare bundle input ${f} is not required`);
      }
      if (newsBundle.inputSchema.properties.languages.type !== "array") fail("news-compare languages input is not an array");
      const watchlist = tools.find((t) => t.name === "x402_brief_post_v1_bundles_watchlist_scan");
      if (!watchlist) fail("brief watchlist-scan bundle tool missing");
      if (!watchlist.inputSchema?.properties?.prediction_queries || !watchlist.inputSchema?.properties?.news_queries) {
        fail("watchlist-scan bundle missing array inputs");
      }

      readOnlyCount = generated.filter((t) => t.annotations?.readOnlyHint === true).length;
      toolsValidated = true;
      send({ jsonrpc: "2.0", id: 3, method: "tools/call", params: { name: "x402_catalog_search", arguments: { q: "prediction markets", limit: 5 } } });
      send({ jsonrpc: "2.0", id: 4, method: "tools/call", params: { name: "x402_budget", arguments: {} } });
    }

    if (msg.id === 3) {
      const out = parseToolJson(msg, "x402_catalog_search");
      if (!Array.isArray(out.hits) || out.count < 1 || out.total_matches < out.count) fail("catalog search returned no hits or an inconsistent total for prediction markets");
      const hit = out.hits[0];
      if (!hit.product?.name || !hit.endpoint?.path || !hit.endpoint?.price_usdc || !hit.endpoint?.price_type) fail("catalog search hit lacks product, endpoint path, price, or price type");
      if (!out.usage?.includes("x402_call")) fail("catalog search lacks usage guidance");
      searchValidated = true;
    }

    if (msg.id === 4) {
      const out = parseToolJson(msg, "x402_budget");
      if (!out.day_utc || !("reserved_today_usdc" in out) || !out.attempts_file) fail("budget tool missing day/reserved/attempts fields");
      budgetValidated = true;
    }

    finishIfDone();
  }
}, 200);
