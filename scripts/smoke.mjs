#!/usr/bin/env node
// Smoke test: spawn the MCP server over stdio, initialize, list tools,
// and assert the generated fleet tools carry real schemas.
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

const timer = setTimeout(() => fail("timed out waiting for tools/list"), 30000);

const poll = setInterval(() => {
  for (const line of buf.split("\n")) {
    if (!line.trim()) continue;
    let msg;
    try { msg = JSON.parse(line); } catch { continue; }
    if (msg.id !== 2) continue;
    clearInterval(poll); clearTimeout(timer);

    const tools = msg.result?.tools ?? [];
    if (tools.length < 50 || tools.length > 300) fail(`expected 50-300 tools (collapsed surface), got ${tools.length}`);

    const catalog = tools.find((t) => t.name === "x402_catalog");
    if (!catalog) fail("x402_catalog tool missing");
    const call = tools.find((t) => t.name === "x402_call");
    if (!call) fail("x402_call router tool missing");
    for (const f of ["product", "endpoint", "args"]) {
      if (!call.inputSchema?.properties?.[f]) fail(`x402_call missing arg ${f}`);
    }

    // Spec products collapse into x402_call; curated products keep tools.
    const generated = tools.filter((t) => t.name.startsWith("x402_") && !["x402_catalog", "x402_call"].includes(t.name));
    const bad = generated.find((t) => !t.title || !t.description || !t.inputSchema || !t.annotations);
    if (bad) fail(`tool ${bad.name} missing title/description/inputSchema/annotations`);

    // Path-param tools must declare their params as required properties.
    const withPath = generated.filter((t) => t.inputSchema?.required?.length > 0);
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

    const ro = generated.filter((t) => t.annotations?.readOnlyHint === true).length;
    console.log(`SMOKE OK: ${tools.length} tools, ${generated.length} generated, ${withPath.length} with required params, ${ro} read-only`);
    child.kill();
    process.exit(0);
  }
}, 200);
