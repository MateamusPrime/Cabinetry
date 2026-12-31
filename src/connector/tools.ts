/**
 * The tools the Cabinetry connector offers Claude. Every one is a pure
 * calculation over the same domain code the app runs: nothing is stored and
 * no saved job is touched, so they are all read-only. Once plans are switched
 * on, `needs` ties a tool to the plans that include it.
 */
import { APPLIANCE_PRESETS, CABINET_PRESETS, DEFAULT_CONSTRUCTION, makeCabinet, makeProject } from '../domain/defaults';
import { computeEstimate } from '../domain/estimate';
import { DEFAULT_MATERIALS } from '../domain/materials';
import { formatFrac, round2 } from '../domain/units';
import { cutListReport, estimateReport, planReport, sheetReport } from './reports';
import type { Feature } from '../plans/plans';
import { resolveProject, SpecError, type RunSpec } from './runSpec';

export interface ToolDef {
  name: string;
  title: string;
  description: string;
  inputSchema: Record<string, unknown>;
  /** The part of a plan this tool belongs to. None: anyone can use it, signed in or not. */
  needs?: Feature;
  /** `can` says what the caller's plan includes. */
  run: (args: Record<string, unknown>, can: (f: Feature) => boolean) => unknown;
}

const dimSchema = {
  type: ['number', 'string'],
  description: 'Inches as a number, or shop text: 36, "34 1/2", "10\'", "2\' 6"", "760mm".',
};

const itemSchema = {
  type: 'object',
  properties: {
    item: {
      type: 'string',
      description:
        'A cabinet or appliance key from cabinetry_catalog (for example "base-sink", "dw-24", "wall-2door"), or "gap" for open wall such as a window.',
    },
    width: dimSchema,
    height: dimSchema,
    depth: dimSchema,
    name: { type: 'string', description: 'Optional label, for example "Sink base".' },
  },
  required: ['item'],
  additionalProperties: false,
};

const runSchema = {
  type: 'object',
  description:
    'One wall, laid out left to right. Base items stand on the floor (base cabinets, tall cabinets, ranges, dishwashers, fridges); uppers hang on the wall (wall cabinets, hoods, over-range microwaves). A microwave or hood in uppers gets a cabinet over it automatically, and uppers step past tall units in the base run.',
  properties: {
    name: { type: 'string', description: 'Job name.' },
    client: { type: 'string' },
    wall_length: dimSchema,
    ceiling_height: { ...dimSchema, description: 'Default 96.' },
    construction: { type: 'string', enum: ['frameless', 'faceFrame'], description: 'Default frameless.' },
    door_mount: { type: 'string', enum: ['fullOverlay', 'halfOverlay', 'inset'] },
    box_material: { type: 'string', description: 'Sheet material id for the cabinet boxes.' },
    face_material: { type: 'string', description: 'Material id for doors and face frames.' },
    base: { type: 'array', items: itemSchema, maxItems: 40 },
    uppers: { type: 'array', items: itemSchema, maxItems: 40 },
    fill: {
      type: 'string',
      enum: ['filler', 'cabinets', 'none'],
      description:
        'Left-over wall at the end of each run. "filler" (default) closes up to 6" with a scribe filler; "cabinets" adds standard door cabinets to fill it; "none" leaves it open.',
    },
    crown: { type: 'boolean', description: 'Crown moulding on the uppers.' },
  },
  required: ['wall_length'],
  additionalProperties: false,
};

const jobSchema = {
  type: ['object', 'string'],
  description:
    'A job exported from the Cabinetry app (Jobs > Export open job to a file, a .cabinetry.json), as an object or its text. Use instead of "run" for a job already designed in the app.',
};

const sourceProps = { run: runSchema, job: jobSchema };

function sourceArgs(args: Record<string, unknown>) {
  return { run: args.run as RunSpec | undefined, job: args.job };
}

let catalogCache: unknown;
function catalog() {
  if (catalogCache) return catalogCache;
  const p = makeProject('catalog');
  catalogCache = {
    units: 'inches',
    cabinets: CABINET_PRESETS.map((preset) => {
      const c = preset.build(makeCabinet(preset.type, p), p.defaults);
      return {
        key: preset.key,
        label: preset.label,
        type: preset.type,
        lane: preset.type === 'wall' ? 'uppers' : 'base',
        width: formatFrac(c.width),
        height: formatFrac(c.height),
        depth: formatFrac(c.depth),
        description: preset.description,
      };
    }),
    appliances: APPLIANCE_PRESETS.map((a) => ({
      key: a.key,
      label: a.label,
      kind: a.kind,
      lane: a.mountHeight >= 48 ? 'uppers' : 'base',
      width: formatFrac(a.width),
      height: formatFrac(a.height),
      depth: formatFrac(a.depth),
      ...(a.panelReady ? { panel_ready: true } : {}),
    })),
    materials: DEFAULT_MATERIALS.map((m) =>
      m.kind === 'sheet'
        ? { id: m.id, kind: m.kind, name: m.name, thickness: formatFrac(m.thickness), price_per_sheet: m.costPerSheet }
        : m.kind === 'lumber'
          ? { id: m.id, kind: m.kind, name: m.name, price_per_board_foot: m.costPerBoardFoot }
          : { id: m.id, kind: m.kind, name: m.name, price_per_foot: m.costPerLinearFoot },
    ),
    defaults: {
      construction: DEFAULT_CONSTRUCTION.construction,
      door_mount: DEFAULT_CONSTRUCTION.doorMount,
      box_material: p.defaultBoxMaterialId,
      face_material: p.defaultFaceMaterialId,
      kerf: formatFrac(DEFAULT_CONSTRUCTION.kerf),
      toe_kick_height: formatFrac(DEFAULT_CONSTRUCTION.toeKickHeight),
    },
    tips: [
      'Standard base cabinets are 34 1/2" tall and 24" deep; widths usually step by 3" from 9" to 36".',
      'A 36" range or 24" dishwasher takes its own width in the base run.',
      'Put "gap" in uppers for a window or open wall, with its width.',
      'Uppers skip past a tall pantry or an 84" fridge on their own. Over a shorter fridge, add a "gap" or a short wall cabinet (set its height) in uppers.',
    ],
  };
  return catalogCache;
}

export const TOOLS: ToolDef[] = [
  {
    name: 'cabinetry_catalog',
    title: 'Cabinet styles, appliances and materials',
    description:
      'List the cabinet styles (preset keys), appliances, materials and default construction Cabinetry knows. Call this first to pick the item keys for a run.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
    run: () => catalog(),
  },
  {
    name: 'cabinetry_plan_run',
    needs: 'connector',
    title: 'Lay out a run of cabinets',
    description:
      'Lay out one wall of cabinets and get back where each cabinet lands, any problems (overlaps, a run past the wall), the parts count, sheets of plywood to buy and the price. Use this for requests like "lay out a 10-foot run with a sink base and a dishwasher". Pass the same run to cabinetry_cut_list, cabinetry_sheet_layouts or cabinetry_estimate for the detail.',
    inputSchema: { type: 'object', properties: { run: runSchema }, required: ['run'], additionalProperties: false },
    run: (args, can) => {
      const { project, layout } = resolveProject({ run: args.run as RunSpec });
      return planReport(project, layout, can('materials'));
    },
  },
  {
    name: 'cabinetry_cut_list',
    needs: 'cutList',
    title: 'Cut list',
    description:
      'The full cut list for a run or an exported job: every part by material with finished length, width and thickness, grain, edge banding and machining notes. Identical parts are merged with a quantity.',
    inputSchema: { type: 'object', properties: sourceProps, additionalProperties: false },
    run: (args) => cutListReport(resolveProject(sourceArgs(args)).project),
  },
  {
    name: 'cabinetry_sheet_layouts',
    needs: 'sheetLayouts',
    title: 'Sheet layouts (nesting)',
    description:
      'How the sheet parts nest onto full sheets, using guillotine cuts a panel saw can make: sheets per material, yield, lumber board feet and edge banding feet. Set include_placements for each part\'s position on each sheet, or dxf to get one sheet as a DXF file for a CNC.',
    inputSchema: {
      type: 'object',
      properties: {
        ...sourceProps,
        include_placements: { type: 'boolean', description: 'List every part\'s x, y, width and height on each sheet.' },
        dxf: {
          type: 'object',
          description: 'Return one sheet as DXF text.',
          properties: {
            material: { type: 'string', description: 'Material id or name.' },
            sheet: { type: 'integer', minimum: 1, description: 'Sheet number, from 1.' },
          },
          required: ['material', 'sheet'],
          additionalProperties: false,
        },
      },
      additionalProperties: false,
    },
    run: (args) => {
      const { project } = resolveProject(sourceArgs(args));
      const dxf = args.dxf as { material?: unknown; sheet?: unknown } | undefined;
      if (dxf && (typeof dxf.material !== 'string' || !Number.isInteger(dxf.sheet))) {
        throw new SpecError('dxf needs a material (id or name) and a whole sheet number.');
      }
      return sheetReport(project, {
        include_placements: !!args.include_placements,
        dxf: dxf as { material: string; sheet: number } | undefined,
      });
    },
  },
  {
    name: 'cabinetry_estimate',
    needs: 'connector',
    title: 'Estimate',
    description:
      'The priced estimate for a run or an exported job: sheet goods, lumber, edge banding, hardware, finish, labour hours, overhead, margin, tax and the client total, plus cost and price per cabinet.',
    inputSchema: { type: 'object', properties: sourceProps, additionalProperties: false },
    run: (args, can) => estimateReport(resolveProject(sourceArgs(args)).project, can('materials')),
  },
  {
    name: 'cabinetry_export_job',
    needs: 'connector',
    title: 'Job file for the Cabinetry app',
    description:
      'Turn a run into a .cabinetry.json job file. The user saves it and opens it in the Cabinetry app (Settings > Room > Save & Load > Import project file) to see it in 3D and keep designing.',
    inputSchema: { type: 'object', properties: { run: runSchema }, required: ['run'], additionalProperties: false },
    run: (args) => {
      const { project } = resolveProject({ run: args.run as RunSpec });
      const e = computeEstimate(project);
      return {
        file_name: `${project.name.replace(/\W+/g, '-')}.cabinetry.json`,
        client_total: round2(e.clientTotal),
        content: JSON.stringify(project),
      };
    },
  },
];
