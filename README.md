# Habitica MCP

A small Cloudflare Worker that lets Claude read and update Habitica: tasks, stats and rewards. It speaks MCP over plain HTTP `POST` and calls the Habitica v3 API. One file, no runtime dependencies.

- **Endpoint:** `https://rayyan-habitica.rayyanhabitica.workers.dev/mcp`
- **Worker:** `rayyan-habitica`, in the `cognitivv-consulting` Cloudflare account
- **Code:** `src/index.ts`

## Tools

| Tool | What it does | Parameters |
| :--- | :--- | :--- |
| `get_user_stats` | Level, XP, health, gold, mana and profile | none |
| `get_tasks` | Lists tasks, optionally by type | `type`: `habits`, `dailies`, `todos`, `rewards`, `completed` |
| `create_task` | Adds a habit, daily, to-do or reward | `text` and `type` (required), `notes`, `priority`, `value`, `date` |
| `update_task` | Edits a task | `taskId` (required), `text`, `notes`, `priority`, `date` |
| `score_task` | Checks a task off, or scores a habit up or down | `taskId` (required), `direction`: `up` or `down` |
| `delete_task` | Deletes a task | `taskId` (required) |
| `buy_reward` | Buys a reward with gold | `key` (required) |

`priority` is Habitica's difficulty: `0.1` trivial, `1` easy, `1.5` medium, `2` hard. `value` is the gold cost of a reward.

### Due dates

`date` sets a to-do's real due date, so the Habitica app shows Today, Tomorrow or overdue. Pass it as `YYYY-MM-DD`. In `update_task`, an empty string clears it.

A plain date is sent to Habitica as noon UTC. Habitica would otherwise read it as midnight UTC, which is the previous evening in US time zones.

Not supported yet: repeat schedules for dailies, reminders, checklists and tags. Set those in the Habitica app.

## Secrets

These live on the Worker in Cloudflare, under Settings > Variables and Secrets. Never commit them.

| Name | Value |
| :--- | :--- |
| `AUTH_TOKEN` | Password for the `/mcp` endpoint |
| `HABITICA_API_USER` | Habitica User ID |
| `HABITICA_API_KEY` | Habitica API Token |
| `HABITICA_CLIENT_ID` | Your User ID followed by `-RayyanHabitica` |

The User ID and API Token are in Habitica under Settings > Site Data. Changing a secret takes effect on the next request.

## Connecting Claude

Add the endpoint as a custom connector and send the token as a header:

```text
Authorization: Bearer <AUTH_TOKEN>
```

If the client can't send headers, `?token=<AUTH_TOKEN>` on the URL also works. Prefer the header, because URLs end up in logs.

## How requests are handled

- Any path other than `/mcp` returns `404`.
- A wrong or missing token returns `401`. If `AUTH_TOKEN` is not set on the Worker, the endpoint is open, so keep it set.
- `POST /mcp` handles `initialize`, `notifications/*` (returns `202`), `ping`, `tools/list` and `tools/call`. Other methods get a JSON-RPC "Method not supported" error.
- `initialize` echoes the client's `protocolVersion`, or `2025-06-18` if none is sent.
- A non-`POST` request to `/mcp` with a valid token returns a plain-text "server active" message.

## Develop and deploy

```sh
npm install
npx wrangler dev      # run locally
npx tsc --noEmit      # type-check
npx wrangler deploy   # deploy by hand
```

Pushing to `main` deploys automatically once the repo is connected to the Worker under Settings > Builds.

Quick check after a deploy:

```sh
curl -s https://rayyan-habitica.rayyanhabitica.workers.dev/mcp \
  -H "Authorization: Bearer $AUTH_TOKEN" -H "Content-Type: application/json" \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/list"}'
```

It should list seven tools.
