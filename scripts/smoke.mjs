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
    if (tools.length < 1000) fail(`expected >1000 tools, got ${tools.length}`);

    const catalog = tools.find((t) => t.name === "x402_catalog");
    if (!catalog) fail("x402_catalog tool missing");

    // Every generated tool must have title, description, inputSchema, annotations.
    const generated = tools.filter((t) => t.name.startsWith("x402_") && t.name !== "x402_catalog");
    const bad = generated.find((t) => !t.title || !t.description || !t.inputSchema || !t.annotations);
    if (bad) fail(`tool ${bad.name} missing title/description/inputSchema/annotations`);

    // Path-param tools must declare their params as required properties.
    const withPath = generated.filter((t) => t.inputSchema?.required?.length > 0);
    if (withPath.length < 100) fail(`only ${withPath.length} tools declare required path params`);
    const sample = withPath[0];
    for (const req of sample.inputSchema.required) {
      if (!sample.inputSchema.properties?.[req]?.description) {
        fail(`tool ${sample.name} param ${req} lacks description`);
      }
    }

    const ro = generated.filter((t) => t.annotations?.readOnlyHint === true).length;
    console.log(`SMOKE OK: ${tools.length} tools, ${generated.length} generated, ${withPath.length} with required params, ${ro} read-only`);
    child.kill();
    process.exit(0);
  }
}, 200);
