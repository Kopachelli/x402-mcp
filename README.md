# x402-mcp

<a href="https://mcprush.com/kopachelli/kopachelli-x402-api-fleet-mcp"><img width="380" height="200" src="https://mcprush.com/badge/kopachelli-x402-api-fleet-mcp/card.svg" alt="Kopachelli x402 API Fleet MCP server" loading="lazy" /></a>

[![Glama](https://glama.ai/mcp/servers/Kopachelli/x402-mcp/badge)](https://glama.ai/mcp/servers/Kopachelli/x402-mcp)

[![mcprush](https://img.shields.io/endpoint?url=https%3A%2F%2Fmcprush.com%2Fbadge%2Fkopachelli-x402-api-fleet-mcp%2Fshields.json)](https://mcprush.com/to/kopachelli-x402-api-fleet-mcp?ref=badge)

[![Glama](https://glama.ai/mcp/servers/Kopachelli/x402-mcp/badges/score.svg)](https://glama.ai/mcp/servers/Kopachelli/x402-mcp)

Also listed on [FiatDock](https://fiatdock.com/service/svc_c248f4bb-57b7-4736-9722-93b386ec21e1) — the x402-native MCP marketplace — and [MCP Server Hub](https://mcpserverhub.com).

MCP (Model Context Protocol) server exposing the Kopachelli x402 paid-API fleet as tools.
Works with Claude Desktop, Cursor, Devin, and any stdio MCP client.

## Tools

- `x402_catalog_search` — search endpoints by job/data need; use this first
- `x402_budget` — show local spending guardrails and conservative reserved spend
- `x402_catalog` — list all products, prices, endpoints (large; use only when search is insufficient)
- `x402_<product>_<method>_<path>` — one tool per paid endpoint, generated live
  from `https://x402-catalog.kopachelli.workers.dev/v1/catalog` (5-min cache).

Public product documentation: <https://github.com/Kopachelli/x402-fleet-docs>

Tool args: path parameters are exposed as named arguments (e.g. `lat`, `lon`).
For GET endpoints, other declared params fold into the query string automatically;
for POST/PUT/PATCH/DELETE endpoints, declared params become first-class JSON body
fields (including array/object inputs such as the premium `brief` bundles). Every
tool also accepts `query` (object → extra URL params), `body` (object → additional
or overriding JSON body fields), `operationId`, and `restart` for the durable
operation ledger.


Premium discovery now includes eight multi-source `brief` bundles ($0.05-$0.25):
chain-state, rates-fx, token-liquidity, local-conditions, prediction-markets,
news-compare, watchlist-scan, and second-opinion. Their inputs are exposed
directly as typed MCP arguments once the catalog cache refreshes.

## Payment modes

| Mode | Env | Behavior |
|---|---|---|
| Catalog | (none) | Calls return HTTP 402 `payment_required` details for out-of-band payment |
| Auto-pay | `X402_PRIVATE_KEY` | Signs EIP-712 authorization per call, pays via facilitator, returns result + settlement tx |
| Guardrails | `X402_MAX_USDC_PER_CALL`, `X402_DAILY_BUDGET_USDC` | Optional local caps checked against the exact HTTP 402 amount before anything is signed |

**Mainnet Base by default** (`eip155:8453`) because the fleet is a production
mainnet deployment. If `X402_PRIVATE_KEY` is set, real USDC will be spent. A
testnet network such as `eip155:84532` only works against separate testnet
deployments; it cannot pay these production endpoints.

Every call response includes `x402_cost`: quoted USDC, charged USDC when settled,
atomic amounts, settlement status, network, payer, and transaction hash. The quoted
amount comes from the live HTTP 402 challenge when available, so dynamic or
range-priced endpoints still report their exact price before payment. `x402_budget`
shows the configured caps and conservative same-day reservation total. Reservations
are recorded before payment-capable calls and can overstate settled spend, but they
never intentionally exceed a configured cap. Guardrail values are decimal USDC
(for example `0.05`); invalid values fail server startup rather than silently
disabling protection.

## Client config (Claude Desktop / Cursor / Devin)

```json
{
  "mcpServers": {
    "x402-fleet": {
      "command": "node",
      "args": ["F:/x402/x402-mcp/index.mjs"],
      "env": {
        "X402_PRIVATE_KEY": "0x...mainnet-key-real-usdc..."
      }
    }
  }
}
```

Omit `X402_PRIVATE_KEY` for catalog-only mode. Never configure a mainnet key unless you intend the client to spend real USDC per call.

## Operation ledger (v0.2.0)

Every tool call that can spend USDC now goes through [effect-ledger](https://www.npmjs.com/package/effect-ledger),
a durable record of external action outcomes (SQLite at `~/.x402-mcp/ledger.db`,
override with `X402_LEDGER_PATH`).

- **Replay:** repeating an identical call returns the recorded result instead of paying again.
- **Dedupe:** concurrent duplicate calls collapse to a single execution.
- **Unknown ≠ failed:** if the paid request's response is lost after payment may have
  settled, the tool reports `ledger_status: "unknown"` and tells you not to retry
  blindly. There is no provider status lookup for these endpoints, so unknown
  records stay unknown until you decide.
- **Fingerprint binding:** reusing an `operationId` with different arguments is rejected.

Tool args added:

| Arg | Purpose |
|---|---|
| `operationId` | Your durable intent id (job id, run id). Omit to derive one from the arguments — identical arguments dedupe, which may not match your intent for repeat purchases. |
| `restart` | Explicitly re-run a `failed`/`unknown` operation. Only for `failed`; for `unknown` use it only if you are certain no payment settled. |

Pre-payment failures (network down, 402 with no key) are recorded as `failed` —
safe to retry. Failures after the signed request was sent are `unknown`.

Requires Node >= 22.13 (`node:sqlite`).

## Built with

This server and the fleet it fronts are built on Kopachelli's open-source
reliability packages:

- [effect-ledger](https://www.npmjs.com/package/effect-ledger) — exactly-once
  semantics for paid operations (replay, dedupe, unknown-outcome tracking)
- [x402-receipt](https://www.npmjs.com/package/x402-receipt) — x402 payment
  artifact verification
- [one-flight](https://www.npmjs.com/package/one-flight) — in-flight request
  deduplication
- [httpsig-js](https://www.npmjs.com/package/httpsig-js) — RFC 9421 HTTP Message
  Signatures
- [verifiable-log](https://www.npmjs.com/package/verifiable-log) — hash-chained
  audit trails
- [time-budget](https://www.npmjs.com/package/time-budget) — deadline propagation
