# Rayyan Habitica MCP Server

A remote **Model Context Protocol (MCP)** server hosted on **Cloudflare Workers (Free Tier)** that connects Claude to the **Habitica v3 API**. Once configured, you can ask Claude to manage your dailies, habits, to-dos, check your stats, and purchase rewards directly from chat.

---

## Live Endpoint

* **MCP URL:** `https://rayyan-habitica.<your-subdomain>.workers.dev/mcp`
* **Cloudflare Account:** `cognitivv-consulting`
* **Authentication:** Protected by `AUTH_TOKEN` (accepts either an `Authorization: Bearer <AUTH_TOKEN>` header or `?token=<AUTH_TOKEN>` query parameter). Requests to paths other than `/mcp` return `404 Not Found`.

> **Note:** Never commit API keys, Habitica credentials, or your `AUTH_TOKEN` to Git. All credentials are stored as encrypted Cloudflare Worker secrets.

---

## Quick Start for Rayyan

### 1. Get Your Habitica API Credentials
1. Log in to [Habitica](https://habitica.com/).
2. Go to **Settings** → **API** (or **User Icon** → **Settings** → **Site Data** depending on your UI).
3. Copy your:
   * **User ID** (used for `x-api-user`)
   * **API Token** (used for `x-api-key`)

### 2. Add Your Credentials in Cloudflare
The placeholder secrets are already created on the Worker. You only need to replace their values:

1. Log in to the [Cloudflare Dashboard](https://dash.cloudflare.com/) and select the **`cognitivv-consulting`** account.
2. Navigate to **Workers & Pages** → **`rayyan-habitica`** → **Settings** → **Variables and Secrets**.
3. Update these secrets with your real values:

| Secret Name | Header Mapped | Value to Enter |
| :--- | :--- | :--- |
| `HABITICA_API_USER` | `x-api-user` | Your Habitica **User ID** |
| `HABITICA_API_KEY` | `x-api-key` | Your Habitica **API Token** |
| `HABITICA_CLIENT_ID` | `x-client` | Already set to `cognitivv-claude-mcp` (or `<your-user-id>-ClaudeMCP`) |
| `AUTH_TOKEN` | `Authorization` | Already set (used to authenticate Claude requests) |

4. Save your changes. Updates take effect immediately on the next request—no redeployment is required.

### 3. Connect to Claude
Add the remote MCP server URL in Claude using whichever authentication option your client supports:

* **Using Bearer header (recommended when custom headers are supported):**
  * **URL:** `https://rayyan-habitica.<your-subdomain>.workers.dev/mcp`
  * **Header:** `Authorization: Bearer <AUTH_TOKEN>`
* **Using query parameter (when custom headers are not supported):**
  ```text
  https://rayyan-habitica.<your-subdomain>.workers.dev/mcp?token=<AUTH_TOKEN>
  ```

---

## Supported MCP Tools (Habitica v3)

| Tool | Description | Key Parameters |
| :--- | :--- | :--- |
| `get_user_stats` | Fetch user stats (level, XP, health, gold, mana, streak) and profile info. | *(none)* |
| `get_tasks` | List user tasks, optionally filtered by type. | `type` (`habits`, `dailies`, `todos`, `rewards`, `completed`) |
| `create_task` | Create a new habit, daily, to-do, or reward. | `text` *(required)*, `type` *(required: `habit`, `daily`, `todo`, `reward`)*, `notes`, `priority` (`0.1`, `1`, `1.5`, `2`), `value` |
| `score_task` | Check off or score a task (`up` for positive/complete, `down` for negative habit). | `taskId` *(required)*, `direction` (`up` \| `down`, default `up`) |
| `update_task` | Edit an existing task's title, notes, or priority. | `taskId` *(required)*, `text`, `notes`, `priority` |
| `delete_task` | Delete a habit, daily, to-do, or reward by ID. | `taskId` *(required)* |
| `buy_reward` | Purchase a reward using gold. | `key` *(required)* |

---

## MCP Lifecycle & HTTP Behavior

This Worker implements a stateless HTTP `POST` MCP JSON-RPC 2.0 endpoint on `/mcp`:

* **`initialize`:** Echoes the client's requested `params.protocolVersion` (defaulting to `"2025-03-26"`), returns `capabilities: { tools: {} }`, and advertises `serverInfo: { name: "rayyan-habitica", version: "1.0.0" }`.
* **`notifications/initialized` (and other `notifications/*` messages without an `id`):** Returns `202 Accepted` with an empty body.
* **`ping`:** Returns `{ "jsonrpc": "2.0", "id": <id>, "result": {} }`.
* **`OPTIONS /mcp` (CORS Preflight):** Handled before auth checks, returning `204 No Content` with CORS headers allowing `Authorization` and `Content-Type` (along with standard MCP headers).
* **`GET /mcp` (and other non-`POST` methods):** Returns `405 Method Not Allowed` with `Allow: POST, OPTIONS`, signaling to MCP clients that this endpoint uses stateless HTTP `POST` rather than an SSE stream.

---

## Verification (PowerShell)

Run the following commands in PowerShell after deploying (replace `<your-subdomain>` and `<AUTH_TOKEN>` with your real values):

```powershell
$url = "https://rayyan-habitica.<your-subdomain>.workers.dev/mcp"
$token = "<AUTH_TOKEN>"
$authHeaders = @{
    "Authorization" = "Bearer $token"
    "Content-Type"  = "application/json"
}

# 1. Unauthenticated POST /mcp should return 401
try {
    Invoke-WebRequest -Uri $url -Method Post `
        -Headers @{ "Content-Type" = "application/json" } `
        -Body '{"jsonrpc":"2.0","id":1,"method":"initialize"}'
    Write-Host "Unexpected success (expected 401)"
} catch {
    $statusCode = [int]$_.Exception.Response.StatusCode
    Write-Host "Unauthenticated POST status: $statusCode"
}

# 2. Authenticated initialize should return protocolVersion and capabilities.tools
$initBody = @{
    jsonrpc = "2.0"
    id      = 1
    method  = "initialize"
    params  = @{
        protocolVersion = "2025-03-26"
        capabilities    = @{}
        clientInfo      = @{ name = "powershell-test"; version = "1.0.0" }
    }
} | ConvertTo-Json -Depth 5

$initResp = Invoke-RestMethod -Uri $url -Method Post -Headers $authHeaders -Body $initBody
$initResp | ConvertTo-Json -Depth 5

# 3. Authenticated tools/list should return all 7 Habitica tools
$listBody = @{
    jsonrpc = "2.0"
    id      = 2
    method  = "tools/list"
} | ConvertTo-Json

$listResp = Invoke-RestMethod -Uri $url -Method Post -Headers $authHeaders -Body $listBody
Write-Host "Tool count: $($listResp.result.tools.Count)"
$listResp.result.tools | Select-Object name, description | Format-Table -AutoSize
```

---

## Local Development & Deployment

```powershell
# Install dependencies
npm install

# Run locally with Wrangler
npx wrangler dev

# Type-check TypeScript
npx tsc --noEmit

# Deploy to Cloudflare Workers
npx wrangler deploy
```

### Windows Note (`wrangler types` / `spawn UNKNOWN`)
When changing bindings in `wrangler.jsonc`, you can normally regenerate types with:

```powershell
npx wrangler types
```

On Windows, `npx wrangler types` may occasionally fail with a `spawn UNKNOWN` error. If that happens, run `npx tsc --noEmit` to verify that TypeScript compiles cleanly and proceed with `npx wrangler deploy`.
