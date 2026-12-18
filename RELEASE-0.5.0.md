# Release runbook: `@kopachelli/x402-mcp` 0.5.0

These commands are for Windows Git Bash from the maintainer machine. They publish real package/registry metadata, but they do not make x402 payments.

Release highlights now included in 0.5.0: compact job-based catalog search, `x402_budget`, optional per-call/daily spending guardrails, exact HTTP 402 quote metadata in `x402_cost`, and structured payment-requirement details in no-key catalog mode.

## 1. Preflight

```bash
cd /f/x402/x402-mcp
git checkout master
git pull --ff-only origin master
git status --short
node -v    # expected: v22.13.0 or newer
npm ci
node scripts/smoke.mjs
npm publish --access public --dry-run
```

Expected smoke result includes:

```text
SMOKE OK: 151 tools, 147 generated, 32 with required params, 91 read-only, catalog search + budget verified
```

Expected dry-run tarball contents are exactly:

```text
LICENSE
README.md
index.mjs
package.json
```

## 2. Publish the npm package

Authenticate if needed:

```bash
npm whoami --registry=https://registry.npmjs.org
```

If that returns `401` or an auth error, run:

```bash
npm login --registry=https://registry.npmjs.org
npm whoami --registry=https://registry.npmjs.org
```

Publish:

```bash
npm publish --access public
```

If npm asks for a one-time password, enter it interactively or rerun with the current code:

```bash
npm publish --access public --otp=REPLACE_WITH_CURRENT_OTP
```

Verify npm publication:

```bash
npm view @kopachelli/x402-mcp@0.5.0 version dist.tarball --registry=https://registry.npmjs.org
npm view @kopachelli/x402-mcp version --registry=https://registry.npmjs.org
```

Expected: both version outputs include `0.5.0`.

## 3. Install the pinned MCP publisher CLI

Use MCP publisher `v1.8.26`. The SHA-256 below was verified locally on 2026-12-15.

```bash
PUBDIR=/tmp/mcp-publisher-1.8.26
rm -rf "$PUBDIR"
mkdir -p "$PUBDIR"
cd "$PUBDIR"
curl -sSLo mcp-publisher.tar.gz https://github.com/modelcontextprotocol/registry/releases/download/v1.8.26/mcp-publisher_windows_amd64.tar.gz
expected=78ce28c93b3f44df8fbb3046be65aa608ca76b919c0b13490b582e8449dd2ab7
actual=$(sha256sum mcp-publisher.tar.gz | awk '{print $1}')
echo "checksum expected=$expected actual=$actual"
test "$actual" = "$expected" || { echo 'CHECKSUM MISMATCH — do not run this binary'; exit 1; }
tar xzf mcp-publisher.tar.gz
```

## 4. Validate `server.json`

```bash
PUBDIR=/tmp/mcp-publisher-1.8.26
cd /f/x402/x402-mcp
"$PUBDIR/mcp-publisher.exe" validate server.json
```

Expected:

```text
✅ server.json is valid
```

## 5. Authenticate to the MCP registry

```bash
PUBDIR=/tmp/mcp-publisher-1.8.26
"$PUBDIR/mcp-publisher.exe" login github
```

The command prints a GitHub device URL and code. Open the URL, enter the code, and authorize the application. Wait for the CLI to report success.

## 6. Publish to the MCP registry

The npm package from step 2 must already be public because registry validation checks the npm artifact.

```bash
PUBDIR=/tmp/mcp-publisher-1.8.26
cd /f/x402/x402-mcp
"$PUBDIR/mcp-publisher.exe" publish server.json
```

If registry validation cannot see the npm package immediately, wait one minute and rerun the same command. Do not change the version unless npm already has a conflicting `0.5.0` artifact.

## 7. Verify registry publication

```bash
curl -sS 'https://registry.modelcontextprotocol.io/v0.1/servers/io.github.Kopachelli%2Fx402-mcp/versions/0.5.0' \
  | node -e "let s='';process.stdin.on('data',d=>s+=d).on('end',()=>{const j=JSON.parse(s);console.log('server_version='+j.server.version);console.log('package_version='+j.server.packages[0].version);console.log('status='+(j._meta?.['io.modelcontextprotocol.registry/official']?.status||'missing'))})"
```

Expected:

```text
server_version=0.5.0
package_version=0.5.0
status=active
```

## Runtime payment warning

Publication does not require `X402_PRIVATE_KEY`. The MCP server defaults to Base mainnet (`eip155:8453`); if a user configures `X402_PRIVATE_KEY`, paid endpoint calls can spend real USDC. Never commit or paste that key into this repository.

---

## Auth amendment (0.5.1 release, 2026-12-18)

The `npm login` / `--otp` flow above no longer works non-interactively on npm v11: publish hits EOTP and the webauthn URL is masked in non-interactive output. What actually works, used for 0.5.1:

1. In the signed-in browser session, create a granular access token scoped to only `@kopachelli/x402-mcp`, 7-day expiry, "Bypass 2FA" checked, read+write publish.
2. `printf '//registry.npmjs.org/:_authToken=<token>\n' > /tmp/npmrc-pub && npm publish --access public --userconfig /tmp/npmrc-pub; rm -f /tmp/npmrc-pub`
3. Revoke the token immediately after publishing. No standing publish credentials should exist between releases.

Also note: new publishes sit in npm's staged-processing pipeline for ~3 minutes (`0.0.0-stage` appears in the versions list) before the version is visible — the registry publish step must wait for that, exactly like the "wait one minute and rerun" note above but longer.

Registry login (`mcp-publisher login github`) is a device-code flow; it can be completed in any browser already signed into GitHub by entering the printed code at the device page — no password or 2FA prompt beyond the existing session.
