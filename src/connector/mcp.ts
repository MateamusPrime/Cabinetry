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
import { planFor, type Feature } from '../plans/plans';
import { SITE_NAME, SITE_URL } from '../site';

/** What the caller may use. The Worker works it out from the sign-in (src/server/oauth.ts). */
export interface ConnectorAccess {
  can: (f: Feature) => boolean;
  planName?: string;
  /** The plan could not be checked just now. */
  unavailable?: boolean;
}
const EVERYTHING: ConnectorAccess = { can: () => true };
/** Settles what a request may use, or answers it (with a 401 that starts a sign-in). */
export type Authorize = (needsAccount: boolean) => Promise<ConnectorAccess | Response>;

export const SERVER_INFO = { name: 'cabinetry', title: SITE_NAME, version: '0.1.0' };
export const PROTOCOL_VERSIONS = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05'];
const PREFERRED_VERSION = '2025-06-18';
/** A job file with a hundred cabinets is well under this. */
export const MAX_BODY_BYTES = 1_000_000;

const INSTRUCTIONS =
  'Cabinetry designs custom cabinet runs and works out the cut list, sheet nesting and price with the same code as the Cabinetry app (' +
  SITE_URL +
  '). ' +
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
export function handleRpc(msg: unknown, access: ConnectorAccess = EVERYTHING): object | null {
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
      if (tool.needs && !access.can(tool.needs)) return ok(id, refusal(tool.title, tool.needs, access));
      try {
        const data = tool.run((args ?? {}) as Record<string, unknown>, access.can);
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

/** A tool the plan doesn't include. An ordinary tool answer, so Claude can explain it. */
function refusal(title: string, feature: Feature, access: ConnectorAccess) {
  const plan = planFor(feature);
  const text = access.unavailable
    ? `${SITE_NAME} can't check this account's plan right now. Try again in a minute.`
    : `"${title}" is part of the ${SITE_NAME} ${plan.name} plan ($${plan.monthly} a month). This account is on ${access.planName ?? 'another plan'}. Plans: ${SITE_URL}/pricing`;
  return { content: [{ type: 'text', text }], isError: true };
}

/** True when a message calls a tool that belongs to an account's plan. */
function callsAccountTool(msg: unknown): boolean {
  const m = msg as RpcRequest | null;
  return m?.method === 'tools/call' && !!TOOLS.find((t) => t.name === m.params?.name)?.needs;
}

export const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, GET, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Accept, Mcp-Protocol-Version, Mcp-Session-Id, Authorization',
  'Access-Control-Expose-Headers': 'WWW-Authenticate',
};

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', ...CORS },
  });
}

/** The /mcp endpoint. With no `authorize`, everything is open. */
export async function handleMcpRequest(request: Request, authorize?: Authorize): Promise<Response> {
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

  const access = authorize
    ? await authorize(Array.isArray(msg) ? msg.some(callsAccountTool) : callsAccountTool(msg))
    : EVERYTHING;
  if (access instanceof Response) return access;

  if (Array.isArray(msg)) {
    // Batches were dropped from the spec in 2025-06-18 but older clients send them.
    if (msg.length === 0 || msg.length > 20) return json(fail(null, -32600, 'Invalid Request'), 400);
    const answers = msg.map((m) => handleRpc(m, access)).filter((a): a is object => a !== null);
    return answers.length ? json(answers) : new Response(null, { status: 202, headers: CORS });
  }
  const answer = handleRpc(msg, access);
  return answer ? json(answer) : new Response(null, { status: 202, headers: CORS });
}
