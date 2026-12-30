export interface Env {
  HABITICA_API_USER: string;
  HABITICA_API_KEY: string;
  HABITICA_CLIENT_ID: string;
  AUTH_TOKEN: string;
}

const HABITICA_BASE_URL = "https://habitica.com/api/v3";

function getHeaders(env: Env) {
  return {
    "x-api-user": env.HABITICA_API_USER,
    "x-api-key": env.HABITICA_API_KEY,
    "x-client": env.HABITICA_CLIENT_ID || "cognitivv-claude-mcp",
    "Content-Type": "application/json",
  };
}

async function habiticaFetch(endpoint: string, env: Env, method = "GET", body?: any) {
  const res = await fetch(`${HABITICA_BASE_URL}${endpoint}`, {
    method,
    headers: getHeaders(env),
    body: body ? JSON.stringify(body) : undefined,
  });
  const data: any = await res.json();
  if (!res.ok) {
    throw new Error(data.message || `Habitica API error: ${res.status}`);
  }
  return data.data;
}

// Habitica reads a bare YYYY-MM-DD as midnight UTC, which lands on the previous
// day in US time zones. Noon UTC stays on the intended calendar day almost everywhere.
function withDueDate(args: any) {
  const body = { ...args };
  delete body.taskId;
  if (body.date === "") {
    body.date = null;
  } else if (typeof body.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(body.date)) {
    body.date = `${body.date}T12:00:00.000Z`;
  }
  return body;
}

const TOOLS = [
  {
    name: "get_user_stats",
    description: "Fetch user stats: level, XP, health, gold, mana, and streak info.",
    inputSchema: { type: "object", properties: {} },
  },
  {
    name: "get_tasks",
    description: "Get tasks by type (habits, dailies, todos, rewards).",
    inputSchema: {
      type: "object",
      properties: {
        type: { type: "string", enum: ["habits", "dailies", "todos", "rewards", "completed"] },
      },
    },
  },
  {
    name: "create_task",
    description: "Add a new habit, daily, or to-do.",
    inputSchema: {
      type: "object",
      properties: {
        text: { type: "string", description: "Task title" },
        type: { type: "string", enum: ["habit", "daily", "todo", "reward"] },
        notes: { type: "string", description: "Additional notes" },
        priority: { type: "number", description: "0.1 (Trivial), 1 (Easy), 1.5 (Medium), 2 (Hard)" },
        value: { type: "number", description: "Gold cost if creating a reward" },
        date: {
          type: "string",
          description: "Due date for a to-do, as YYYY-MM-DD. Habitica shows it as Today, Tomorrow, etc. To-dos only.",
        },
      },
      required: ["text", "type"],
    },
  },
  {
    name: "score_task",
    description: "Check off or score a task (direction: 'up' to check off/positive, 'down' for negative habit).",
    inputSchema: {
      type: "object",
      properties: {
        taskId: { type: "string", description: "The UUID of the task" },
        direction: { type: "string", enum: ["up", "down"], default: "up" },
      },
      required: ["taskId"],
    },
  },
  {
    name: "update_task",
    description: "Edit an existing task title, notes, priority, or due date.",
    inputSchema: {
      type: "object",
      properties: {
        taskId: { type: "string" },
        text: { type: "string" },
        notes: { type: "string" },
        priority: { type: "number" },
        date: {
          type: "string",
          description: "Due date for a to-do, as YYYY-MM-DD. Pass an empty string to clear it.",
        },
      },
      required: ["taskId"],
    },
  },
  {
    name: "delete_task",
    description: "Delete a daily, habit, to-do, or reward by ID.",
    inputSchema: {
      type: "object",
      properties: {
        taskId: { type: "string" },
      },
      required: ["taskId"],
    },
  },
  {
    name: "buy_reward",
    description: "Purchase a reward using gold.",
    inputSchema: {
      type: "object",
      properties: {
        key: { type: "string", description: "Key or ID of the reward item" },
      },
      required: ["key"],
    },
  },
];

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);

    if (url.pathname !== "/mcp") {
      return new Response("Not Found", { status: 404 });
    }

    const authHeader = request.headers.get("Authorization");
    const queryToken = url.searchParams.get("token");
    const expectedToken = env.AUTH_TOKEN;

    if (
      expectedToken &&
      authHeader !== `Bearer ${expectedToken}` &&
      queryToken !== expectedToken
    ) {
      return new Response(JSON.stringify({ error: "Unauthorized access" }), {
        status: 401,
        headers: { "Content-Type": "application/json" },
      });
    }

    if (request.method === "POST") {
      try {
        const body: any = await request.json();
        const { id, method, params } = body;

        // MCP handshake: without these, a client never gets as far as tools/list.
        if (method === "initialize") {
          return new Response(
            JSON.stringify({
              jsonrpc: "2.0",
              id,
              result: {
                protocolVersion: params?.protocolVersion || "2025-06-18",
                capabilities: { tools: {} },
                serverInfo: { name: "rayyan-habitica", version: "1.0.0" },
              },
            }),
            { headers: { "Content-Type": "application/json" } }
          );
        }

        if (typeof method === "string" && method.startsWith("notifications/")) {
          return new Response(null, { status: 202 });
        }

        if (method === "ping") {
          return new Response(
            JSON.stringify({ jsonrpc: "2.0", id, result: {} }),
            { headers: { "Content-Type": "application/json" } }
          );
        }

        if (method === "tools/list") {
          return new Response(
            JSON.stringify({ jsonrpc: "2.0", id, result: { tools: TOOLS } }),
            { headers: { "Content-Type": "application/json" } }
          );
        }

        if (method === "tools/call") {
          const { name, arguments: args } = params;
          let resultData: any;

          switch (name) {
            case "get_user_stats": {
              const user = await habiticaFetch("/user?allowErrors=true", env);
              resultData = { stats: user.stats, profile: user.profile };
              break;
            }
            case "get_tasks": {
              const endpoint = args?.type ? `/tasks/user?type=${args.type}` : "/tasks/user";
              resultData = await habiticaFetch(endpoint, env);
              break;
            }
            case "create_task": {
              resultData = await habiticaFetch("/tasks/user", env, "POST", withDueDate(args));
              break;
            }
            case "score_task": {
              const dir = args.direction || "up";
              resultData = await habiticaFetch(`/tasks/${args.taskId}/score/${dir}`, env, "POST");
              break;
            }
            case "update_task": {
              resultData = await habiticaFetch(`/tasks/${args.taskId}`, env, "PUT", withDueDate(args));
              break;
            }
            case "delete_task": {
              resultData = await habiticaFetch(`/tasks/${args.taskId}`, env, "DELETE");
              break;
            }
            case "buy_reward": {
              resultData = await habiticaFetch(`/user/inventory/buy/${args.key}`, env, "POST");
              break;
            }
            default:
              return new Response(
                JSON.stringify({
                  jsonrpc: "2.0",
                  id,
                  error: { code: -32601, message: `Tool not found: ${name}` },
                }),
                { headers: { "Content-Type": "application/json" } }
              );
          }

          return new Response(
            JSON.stringify({
              jsonrpc: "2.0",
              id,
              result: {
                content: [{ type: "text", text: JSON.stringify(resultData, null, 2) }],
              },
            }),
            { headers: { "Content-Type": "application/json" } }
          );
        }

        return new Response(
          JSON.stringify({
            jsonrpc: "2.0",
            id,
            error: { code: -32601, message: "Method not supported" },
          }),
          { headers: { "Content-Type": "application/json" } }
        );
      } catch (err: any) {
        return new Response(
          JSON.stringify({
            jsonrpc: "2.0",
            error: { code: -32603, message: err.message },
          }),
          { status: 500, headers: { "Content-Type": "application/json" } }
        );
      }
    }

    return new Response("Habitica MCP Server active. Send POST JSON-RPC requests.", { status: 200 });
  },
};