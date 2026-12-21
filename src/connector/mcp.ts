/**
 * A small, stateless Model Context Protocol server over Streamable HTTP.
 *
 * Every request is a JSON-RPC message POSTed to /mcp and answered with plain
 * JSON. There are no sessions and no server-to-client stream, which is all a
 * set of pure calculation tools needs, and it keeps the endpoint a single
 * function a Cloudflare Worker can run.
 */
import { TOOLS } from './tools';
import { SpecError } from './runSpec';

export const SERVER_INFO = { name: 'cabinetry', title: 'Cabinetry', version: '0.1.0' };
export const PROTOCOL_VERSIONS = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05'];
const PREFERRED_VERSION = '2025-06-18';
/** A job file with a hundred cabinets is well under this. */
export const MAX_BODY_BYTES = 1_000_000;

const INSTRUCTIONS =
  'Cabinetry designs custom cabinet runs and works out the cut list, sheet nesting and price with the same code as the Cabinetry app (https://cabinetry.tallystickstudios.com). ' +
  'Start with cabinetry_catalog for item keys, then cabinetry_plan_run with a run spec. Sizes are inches. Pass the same run to the cut list, sheet layout and estimate tools for detail, and cabinetry_export_job to open the design in the app.';

type Id = string | number | null;
interface RpcRequest {
  jsonrpc: '2.0';
  id?: Id;
  method: string;
  params?: Record<string, unknown>;
}

const ok = (id: Id, result: unknown) => ({ jsonrpc: '2.0' as const, id, result });
const fail = (id: Id, code: number, message: string) => ({ jsonrpc: '2.0' as const, id, error: { code, message } });

/** Answer one JSON-RPC message. Notifications (no id) get no answer. */
export function handleRpc(msg: unknown): object | null {
  if (!msg || typeof msg !== 'object' || (msg as RpcRequest).jsonrpc !== '2.0') {
    return fail(null, -32600, 'Invalid Request');
  }
  const req = msg as RpcRequest;
  const isNotification = !('id' in req) || req.id === undefined;
  if (typeof req.method !== 'string') return isNotification ? null : fail(req.id ?? null, -32600, 'Invalid Request');
  if (isNotification) return null;
  const id = req.id as Id;

  switch (req.method) {
    case 'initialize': {
      const asked = req.params?.protocolVersion;
      const protocolVersion =
        typeof asked === 'string' && PROTOCOL_VERSIONS.includes(asked) ? asked : PREFERRED_VERSION;
      return ok(id, {
        protocolVersion,
        capabilities: { tools: { listChanged: false } },
        serverInfo: SERVER_INFO,
        instructions: INSTRUCTIONS,
      });
    }
    case 'ping':
      return ok(id, {});
    case 'tools/list':
      return ok(id, {
        tools: TOOLS.map((t) => ({
          name: t.name,
          title: t.title,
          description: t.description,
          inputSchema: t.inputSchema,
          annotations: { title: t.title, readOnlyHint: true, idempotentHint: true, openWorldHint: false },
        })),
      });
    case 'tools/call': {
      const name = req.params?.name;
      const tool = TOOLS.find((t) => t.name === name);
      if (!tool) return fail(id, -32602, `Unknown tool: ${String(name)}`);
      const args = req.params?.arguments;
      if (args !== undefined && (typeof args !== 'object' || args === null || Array.isArray(args))) {
        return fail(id, -32602, 'arguments must be an object');
      }
      try {
        const data = tool.run((args ?? {}) as Record<string, unknown>);
        return ok(id, {
          content: [{ type: 'text', text: JSON.stringify(data) }],
          structuredContent: data,
        });
      } catch (e) {
        // A bad run spec is the caller's to fix, so it comes back as a tool
        // error Claude can read and correct, not a protocol failure.
        const message = e instanceof SpecError ? e.message : `Cabinetry could not work that out: ${(e as Error).message}`;
        return ok(id, { content: [{ type: 'text', text: message }], isError: true });
      }
    }
    case 'resources/list':
      return ok(id, { resources: [] });
    case 'prompts/list':
      return ok(id, { prompts: [] });
    default:
      return fail(id, -32601, `Method not found: ${req.method}`);
  }
}

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, GET, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Accept, Mcp-Protocol-Version, Mcp-Session-Id, Authorization',
};

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', ...CORS },
  });
}

/** The /mcp endpoint. */
export async function handleMcpRequest(request: Request): Promise<Response> {
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
  if (request.method === 'GET') {
    // No server-initiated stream on a stateless server; the spec answers 405.
    return new Response('This MCP endpoint takes JSON-RPC over POST.', {
      status: 405,
      headers: { Allow: 'POST, OPTIONS', ...CORS },
    });
  }
  if (request.method === 'DELETE') return new Response(null, { status: 405, headers: { Allow: 'POST, OPTIONS', ...CORS } });
  if (request.method !== 'POST') return new Response(null, { status: 405, headers: { Allow: 'POST, OPTIONS', ...CORS } });

  const declared = Number(request.headers.get('Content-Length') ?? 0);
  if (declared > MAX_BODY_BYTES) return json(fail(null, -32600, 'Request too large'), 413);
  const text = await request.text();
  if (text.length > MAX_BODY_BYTES) return json(fail(null, -32600, 'Request too large'), 413);

  let msg: unknown;
  try {
    msg = JSON.parse(text);
  } catch {
    return json(fail(null, -32700, 'Parse error'), 400);
  }

  if (Array.isArray(msg)) {
    // Batches were dropped from the spec in 2025-06-18 but older clients send them.
    if (msg.length === 0 || msg.length > 20) return json(fail(null, -32600, 'Invalid Request'), 400);
    const answers = msg.map(handleRpc).filter((a): a is object => a !== null);
    return answers.length ? json(answers) : new Response(null, { status: 202, headers: CORS });
  }
  const answer = handleRpc(msg);
  return answer ? json(answer) : new Response(null, { status: 202, headers: CORS });
}
