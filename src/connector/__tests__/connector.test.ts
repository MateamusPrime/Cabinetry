import { describe, expect, it } from 'vitest';
import { buildRunProject, projectFromJob, SpecError, type RunSpec } from '../runSpec';
import { cutListReport, estimateReport, planReport, sheetReport } from '../reports';
import { TOOLS } from '../tools';
import { handleMcpRequest, handleRpc, PROTOCOL_VERSIONS } from '../mcp';
import worker from '../../worker/index';
import { computeEstimate } from '../../domain/estimate';
import { migrateProject } from '../../domain/jobOps';
import demoJob from '../../../demo-kitchen.cabinetry.json';

const demo = JSON.parse(JSON.stringify(demoJob)) as unknown;

const tenFoot: RunSpec = {
  name: 'Ten foot run',
  wall_length: "10'",
  base: [
    { item: 'base-3drawer', width: 18 },
    { item: 'dw-24' },
    { item: 'base-sink' },
    { item: 'base-door-drawer', width: 30 },
  ],
  uppers: [{ item: 'wall-2door', width: 30 }, { item: 'gap', width: 36 }, { item: 'wall-2door', width: 30 }],
};

function call(name: string, args: Record<string, unknown>) {
  return handleRpc({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }) as {
    result: { content: { text: string }[]; structuredContent?: Record<string, unknown>; isError?: boolean };
  };
}

describe('run spec', () => {
  it('lays a ten foot wall out left to right and closes the end with a filler', () => {
    const { project, layout } = buildRunProject(tenFoot);
    expect(layout.wallLength).toBe(120);
    expect(layout.base.map((b) => [b.item, b.from, b.width])).toEqual([
      ['base-3drawer', 0, 18],
      ['dw-24', 18, 24],
      ['base-sink', 42, 36],
      ['base-door-drawer', 78, 30],
    ]);
    // 12" left over is more than a filler should take, so it stays open.
    expect(layout.base).toHaveLength(4);
    expect(layout.baseOpen).toBe(12);
    expect(layout.problems).toEqual([]);
    expect(project.cabinets.filter((c) => c.type === 'base')).toHaveLength(3);
    expect(project.appliances).toHaveLength(1);
    // Uppers hang level and step past the window gap.
    const uppers = layout.uppers.filter((u) => u.kind === 'cabinet');
    expect(uppers.map((u) => u.from)).toEqual([0, 66]);
    expect(new Set(uppers.map((u) => u.mount)).size).toBe(1);
  });

  it('adds a filler of the exact leftover when it is 6" or less', () => {
    const { layout, project } = buildRunProject({ wall_length: '9\' 4 1/2"', base: [{ item: 'base-2door', width: 36 }, { item: 'base-2door', width: 36 }, { item: 'base-2door', width: 36 }] });
    const last = layout.base.at(-1)!;
    expect(last).toMatchObject({ kind: 'filler', from: 108, width: 4.5 });
    expect(layout.baseOpen).toBe(0);
    expect(project.cabinets.find((c) => c.type === 'filler')?.width).toBe(4.5);
  });

  it('fills the rest of the wall with standard cabinets on request', () => {
    const { layout } = buildRunProject({ wall_length: 120, fill: 'cabinets', base: [{ item: 'base-sink' }], uppers: [] });
    const filled = layout.base.slice(1);
    expect(filled.every((f) => f.width % 3 === 0 || f.kind === 'filler')).toBe(true);
    expect(layout.base.reduce((a, b) => a + b.width, 0)).toBe(120);
    expect(layout.baseOpen).toBe(0);
  });

  it('leaves the end open with fill "none"', () => {
    const { layout } = buildRunProject({ wall_length: 40, fill: 'none', base: [{ item: 'base-2door', width: 36 }] });
    expect(layout.base).toHaveLength(1);
    expect(layout.baseOpen).toBe(4);
  });

  it('steps the uppers past a tall pantry', () => {
    const { layout } = buildRunProject({
      wall_length: 96,
      base: [{ item: 'tall-pantry', width: 24 }, { item: 'base-2door', width: 36 }, { item: 'base-2door', width: 36 }],
      uppers: [{ item: 'wall-2door', width: 36 }, { item: 'wall-2door', width: 36 }],
    });
    expect(layout.uppers.map((u) => u.from)).toEqual([24, 60]);
    expect(layout.problems).toEqual([]);
  });

  it('hangs an over-range microwave with a cabinet over it', () => {
    const { layout, project } = buildRunProject({
      wall_length: 96,
      base: [{ item: 'base-2door', width: 33 }, { item: 'range-30' }, { item: 'base-2door', width: 33 }],
      uppers: [{ item: 'wall-2door', width: 33 }, { item: 'micro-otr' }, { item: 'wall-2door', width: 33 }],
    });
    const micro = project.appliances.find((a) => a.kind === 'microwave')!;
    // Microwave bottom 20" over the 36" range.
    expect(micro.mountHeight).toBe(56);
    const over = project.cabinets.find((c) => c.overAppliance === micro.id)!;
    expect(over.mountHeight).toBe(73);
    expect(over.mountHeight! + over.height).toBe(84);
    expect(over.width).toBe(30);
    expect(layout.uppers.map((u) => u.from)).toEqual([0, 33, 33, 63]);
    expect(layout.problems).toEqual([]);
  });

  it('flags a run that is longer than the wall', () => {
    const { layout } = buildRunProject({ wall_length: 60, base: [{ item: 'base-2door', width: 36 }, { item: 'base-2door', width: 36 }] });
    expect(layout.problems.join(' ')).toMatch(/past the end of the wall/);
  });

  it('applies construction and material choices', () => {
    const { project } = buildRunProject({ wall_length: 48, construction: 'frameless', box_material: 'ply-birch-34', base: [{ item: 'base-2door' }] });
    expect(project.defaults.construction).toBe('frameless');
    expect(project.cabinets[0].boxMaterialId).toBe('ply-birch-34');
  });

  it('explains bad input in words Claude can act on', () => {
    expect(() => buildRunProject({ wall_length: 'ten' })).toThrow(SpecError);
    expect(() => buildRunProject({ wall_length: 120, base: [{ item: 'base-unicorn' }] })).toThrow(/unknown item "base-unicorn"/);
    expect(() => buildRunProject({ wall_length: 120, base: [{ item: 'wall-2door' }] })).toThrow(/put it in uppers/);
    expect(() => buildRunProject({ wall_length: 120, uppers: [{ item: 'dw-24' }] })).toThrow(/put it in base/);
    expect(() => buildRunProject({ wall_length: 120, base: [{ item: 'gap' }] })).toThrow(/needs a width/);
    expect(() => buildRunProject({ wall_length: 120, box_material: 'nope' })).toThrow(/box_material/);
    expect(() => buildRunProject({ wall_length: 9999 })).toThrow(/outside/);
  });
});

describe('reports', () => {
  it('match what the app computes for the same job', () => {
    const fromJob = projectFromJob(demo);
    const app = computeEstimate(migrateProject(JSON.parse(JSON.stringify(demo))));
    expect(estimateReport(fromJob).summary.client_total).toBeCloseTo(app.clientTotal, 2);
    const sheets = sheetReport(fromJob);
    expect(sheets.sheet_goods.map((s) => s.sheets_nested)).toEqual(app.takeoff.sheetResults.map((r) => r.sheets.length));
  });

  it('cut list groups parts by material with shop fractions', () => {
    const { project } = buildRunProject(tenFoot);
    const cut = cutListReport(project);
    expect(cut.part_count).toBeGreaterThan(20);
    const names = cut.materials.map((m) => m.material);
    expect(names).toContain('Prefinished Maple Ply 3/4"');
    const side = cut.materials.flatMap((m) => m.parts).find((p) => /side/i.test(p.part))!;
    expect(side.length).toMatch(/^\d+( \d+\/\d+)?$/);
    // Solid stock is shaped, not banded, so its rows carry no edgeband.
    const solid = cut.materials.find((m) => m.material.startsWith('Hard Maple'))!;
    expect(solid.parts.every((p) => !('edgeband' in p))).toBe(true);
  });

  it('sheet layouts can list placements and hand back a DXF', () => {
    const { project } = buildRunProject(tenFoot);
    const r = sheetReport(project, { include_placements: true, dxf: { material: 'ply-prefin-maple-34', sheet: 1 } });
    const box = r.sheet_goods.find((s) => s.material_id === 'ply-prefin-maple-34')!;
    expect(box.sheets_nested).toBeGreaterThan(0);
    expect(box.sheets_to_buy).toBeGreaterThanOrEqual(box.sheets_nested);
    expect((box as { layouts: { parts: unknown[] }[] }).layouts[0].parts.length).toBeGreaterThan(0);
    expect(r.dxf && 'content' in r.dxf && r.dxf.content).toContain('SECTION');
    const missing = sheetReport(project, { dxf: { material: 'ply-prefin-maple-34', sheet: 99 } });
    expect(missing.dxf).toHaveProperty('error');
  });

  it('plan gives the layout and the headline numbers in one go', () => {
    const { project, layout } = buildRunProject(tenFoot);
    const plan = planReport(project, layout);
    expect(plan.layout?.base[0]).toMatchObject({ name: 'Base 1', from_left: '0', width: '18' });
    expect(plan.estimate.client_total).toBeGreaterThan(0);
    expect(plan.estimate.margin_pct).toBeGreaterThan(0);
    expect(plan.estimate.margin_pct).toBeLessThan(100);
    expect(plan.sheet_goods!.length).toBeGreaterThan(0);
  });
});

describe('tools', () => {
  it('every tool has a name, a description and an object schema', () => {
    for (const t of TOOLS) {
      expect(t.name).toMatch(/^cabinetry_[a-z_]+$/);
      expect(t.description.length).toBeGreaterThan(40);
      expect(t.inputSchema.type).toBe('object');
    }
  });

  it('catalog lists presets and appliances with their lane', () => {
    const r = call('cabinetry_catalog', {}).result;
    const data = r.structuredContent as { cabinets: { key: string; lane: string }[]; appliances: { key: string; lane: string }[] };
    expect(data.cabinets.find((c) => c.key === 'wall-2door')?.lane).toBe('uppers');
    expect(data.appliances.find((a) => a.key === 'dw-24')?.lane).toBe('base');
    expect(data.appliances.find((a) => a.key === 'micro-otr')?.lane).toBe('uppers');
  });

  it('plan, cut list, sheets and estimate all take the same run', () => {
    for (const name of ['cabinetry_cut_list', 'cabinetry_sheet_layouts', 'cabinetry_estimate']) {
      const r = call(name, { run: tenFoot }).result;
      expect(r.isError).toBeFalsy();
      expect(JSON.parse(r.content[0].text)).toEqual(r.structuredContent);
    }
    expect(call('cabinetry_plan_run', { run: tenFoot }).result.isError).toBeFalsy();
  });

  it('takes an exported job as an object or as text', () => {
    const a = call('cabinetry_estimate', { job: demo }).result.structuredContent as { summary: { client_total: number } };
    const b = call('cabinetry_estimate', { job: JSON.stringify(demo) }).result.structuredContent as { summary: { client_total: number } };
    expect(a.summary.client_total).toBe(b.summary.client_total);
  });

  it('export gives a job file the app can open', () => {
    const r = call('cabinetry_export_job', { run: tenFoot }).result.structuredContent as { file_name: string; content: string };
    expect(r.file_name).toBe('Ten-foot-run.cabinetry.json');
    const reopened = migrateProject(JSON.parse(r.content));
    expect(reopened.cabinets).toHaveLength(buildRunProject(tenFoot).project.cabinets.length);
  });

  it('returns a readable tool error for a bad run', () => {
    const r = call('cabinetry_plan_run', { run: { wall_length: 120, base: [{ item: 'nope' }] } }).result;
    expect(r.isError).toBe(true);
    expect(r.content[0].text).toMatch(/cabinetry_catalog/);
    expect(call('cabinetry_estimate', {}).result.isError).toBe(true);
    expect(call('cabinetry_estimate', { job: { name: 'x' } }).result.content[0].text).toMatch(/not a Cabinetry job/);
  });
});

describe('MCP protocol', () => {
  it('initializes with the version the client asks for when it knows it', () => {
    const r = handleRpc({ jsonrpc: '2.0', id: 0, method: 'initialize', params: { protocolVersion: '2025-03-26' } }) as { result: { protocolVersion: string; capabilities: object; serverInfo: { name: string } } };
    expect(r.result.protocolVersion).toBe('2025-03-26');
    expect(r.result.capabilities).toHaveProperty('tools');
    expect(r.result.serverInfo.name).toBe('cabinetry');
    const unknown = handleRpc({ jsonrpc: '2.0', id: 0, method: 'initialize', params: { protocolVersion: '1999-01-01' } }) as { result: { protocolVersion: string } };
    expect(PROTOCOL_VERSIONS).toContain(unknown.result.protocolVersion);
  });

  it('lists tools as read-only', () => {
    const r = handleRpc({ jsonrpc: '2.0', id: 2, method: 'tools/list' }) as { result: { tools: { name: string; annotations: { readOnlyHint: boolean } }[] } };
    expect(r.result.tools.map((t) => t.name)).toEqual(TOOLS.map((t) => t.name));
    expect(r.result.tools.every((t) => t.annotations.readOnlyHint)).toBe(true);
  });

  it('answers unknown methods and tools with JSON-RPC errors', () => {
    expect(handleRpc({ jsonrpc: '2.0', id: 3, method: 'nope' })).toMatchObject({ error: { code: -32601 } });
    expect(handleRpc({ jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'nope' } })).toMatchObject({ error: { code: -32602 } });
    expect(handleRpc({ id: 3, method: 'ping' })).toMatchObject({ error: { code: -32600 } });
    expect(handleRpc({ jsonrpc: '2.0', method: 'notifications/initialized' })).toBeNull();
  });

  const post = (body: unknown) =>
    handleMcpRequest(
      new Request('https://cabinetry.example/mcp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream' },
        body: typeof body === 'string' ? body : JSON.stringify(body),
      }),
    );

  it('speaks Streamable HTTP: JSON answers, 202 for notifications, 405 for GET', async () => {
    const res = await post({ jsonrpc: '2.0', id: 1, method: 'ping' });
    expect(res.status).toBe(200);
    expect(res.headers.get('Content-Type')).toBe('application/json');
    expect(await res.json()).toEqual({ jsonrpc: '2.0', id: 1, result: {} });

    expect((await post({ jsonrpc: '2.0', method: 'notifications/initialized' })).status).toBe(202);
    expect((await handleMcpRequest(new Request('https://cabinetry.example/mcp'))).status).toBe(405);
    expect((await post('{not json')).status).toBe(400);
    const batch = await post([{ jsonrpc: '2.0', id: 1, method: 'ping' }, { jsonrpc: '2.0', method: 'notifications/initialized' }]);
    expect(await batch.json()).toHaveLength(1);
    expect((await post('x'.repeat(1_000_001))).status).toBe(413);
  });

  it('the Worker sends /mcp to the connector and everything else to the app', async () => {
    const assets = { fetch: async () => new Response('app') };
    const mcp = await worker.fetch(
      new Request('https://cabinetry.example/mcp', { method: 'POST', body: JSON.stringify({ jsonrpc: '2.0', id: 9, method: 'ping' }) }),
      { ASSETS: assets },
    );
    expect(await mcp.json()).toMatchObject({ id: 9 });
    const page = await worker.fetch(new Request('https://cabinetry.example/jobs'), { ASSETS: assets });
    expect(await page.text()).toBe('app');
  });
});
