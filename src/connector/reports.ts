/**
 * Turn the app's own cut list, nesting and estimate results into compact,
 * shop-readable JSON for Claude. Sizes come back as tape-measure fractions
 * (`23 1/4`) alongside the decimal inches, money in whole cents.
 */
import type { Material, Project } from '../domain/types';
import { computeEstimate, type CostLine, type Estimate } from '../domain/estimate';
import { BOUGHT_IN, rollupCutList } from '../domain/partsGenerator';
import { sheetToDxf } from '../domain/dxf';
import { formatFrac, round2 } from '../domain/units';
import type { LaidOutItem, RunLayout } from './runSpec';

const frac = (n: number) => formatFrac(n);
const pct = (n: number) => Math.round(n * 1000) / 10;

function materialName(materials: Material[], id: string): string {
  if (id === BOUGHT_IN) return 'Bought in';
  return materials.find((m) => m.id === id)?.name ?? id;
}

export function layoutReport(layout: RunLayout) {
  const row = (it: LaidOutItem) => ({
    name: it.name,
    item: it.item,
    kind: it.kind,
    from_left: frac(it.from),
    width: frac(it.width),
    ...(it.height !== undefined ? { height: frac(it.height) } : {}),
    ...(it.depth !== undefined ? { depth: frac(it.depth) } : {}),
    ...(it.mount ? { bottom_above_floor: frac(it.mount) } : {}),
  });
  return {
    wall_length: frac(layout.wallLength),
    base: layout.base.map(row),
    uppers: layout.uppers.map(row),
    base_open_space: frac(layout.baseOpen),
    upper_open_space: frac(layout.upperOpen),
    problems: layout.problems,
  };
}

export function cutListReport(project: Project, estimate: Estimate = computeEstimate(project)) {
  const rows = rollupCutList(estimate.parts);
  const groups = new Map<string, ReturnType<typeof rowOut>[]>();
  function rowOut(r: (typeof rows)[number]) {
    // Only sheet goods get banded; solid stock is edged by shaping, as the
    // estimate counts it.
    const sheet = project.materials.find((m) => m.id === r.materialId)?.kind === 'sheet';
    const edges = sheet ? (['front', 'back', 'left', 'right'] as const).filter((e) => r.banded[e]) : [];
    return {
      part: r.name,
      qty: r.qty,
      length: frac(r.length),
      width: frac(r.width),
      thickness: frac(r.thickness),
      grain: r.grain,
      ...(edges.length ? { edgeband: edges } : {}),
      cabinets: r.cabinets,
      ...(r.notes ? { notes: r.notes } : {}),
    };
  }
  for (const r of rows) {
    const name = materialName(project.materials, r.materialId);
    const list = groups.get(name) ?? [];
    list.push(rowOut(r));
    groups.set(name, list);
  }
  return {
    job: project.name,
    units: 'inches',
    note: 'Length runs along the grain. Rows merge identical parts across cabinets.',
    part_count: estimate.parts.reduce((a, p) => a + p.qty, 0),
    materials: [...groups.entries()].map(([material, parts]) => ({ material, parts })),
    warnings: estimate.warnings,
  };
}

export interface SheetOptions {
  include_placements?: boolean;
  dxf?: { material: string; sheet: number };
}

export function sheetReport(project: Project, opts: SheetOptions = {}, estimate: Estimate = computeEstimate(project)) {
  const { takeoff } = estimate;
  const sheetGoods = takeoff.sheetResults.map((r) => {
    const mat = project.materials.find((m) => m.id === r.materialId);
    const size = mat && mat.kind === 'sheet' ? `${frac(mat.sheetWidth)} x ${frac(mat.sheetLength)}` : undefined;
    return {
      material: r.materialName,
      material_id: r.materialId,
      ...(size ? { sheet_size: size } : {}),
      sheets_nested: r.sheets.length,
      // What the estimate prices: the nested count plus the job's sheet waste.
      sheets_to_buy: Math.ceil(r.sheets.length * (1 + project.pricing.sheetWasteFactor)),
      average_yield_pct: pct(r.averageYield),
      ...(r.unplaced.length
        ? { unplaced: r.unplaced.map((u) => ({ part: u.name, cabinet: u.cabinetName, size: `${frac(u.w)} x ${frac(u.h)}`, reason: u.reason })) }
        : {}),
      ...(opts.include_placements
        ? {
            layouts: r.sheets.map((s) => ({
              sheet: s.index + 1,
              yield_pct: pct(s.yield),
              parts: s.placements.map((pl) => ({
                part: pl.name,
                cabinet: pl.cabinetName,
                x: frac(pl.x),
                y: frac(pl.y),
                w: frac(pl.w),
                h: frac(pl.h),
                ...(pl.rotated ? { rotated: true } : {}),
              })),
            })),
          }
        : {}),
    };
  });

  let dxf: { file_name: string; content: string } | { error: string } | undefined;
  if (opts.dxf) {
    const want = opts.dxf.material.toLowerCase();
    const res = takeoff.sheetResults.find(
      (r) => r.materialId.toLowerCase() === want || r.materialName.toLowerCase() === want,
    );
    const sheet = res?.sheets[opts.dxf.sheet - 1];
    if (!res || !sheet) {
      dxf = { error: `No sheet ${opts.dxf.sheet} of "${opts.dxf.material}" in this job.` };
    } else {
      const slug = (s: string) => s.replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '').toLowerCase();
      dxf = {
        file_name: `${slug(project.name)}-${slug(res.materialName)}-sheet-${opts.dxf.sheet}.dxf`,
        content: sheetToDxf(sheet, { materialName: res.materialName, jobName: project.name }),
      };
    }
  }

  return {
    job: project.name,
    kerf: frac(project.defaults.kerf),
    sheet_trim: frac(project.defaults.sheetTrim),
    sheet_goods: sheetGoods,
    lumber: takeoff.lumberPlans.map((l) => ({
      material: l.materialName,
      net_board_feet: round2(l.netBoardFeet),
      buy_board_feet: round2(l.grossBoardFeet),
      pieces: l.pieces,
    })),
    edgeband_feet: [...takeoff.edgebandFeet.entries()].map(([id, feet]) => ({
      material: materialName(project.materials, id),
      feet: round2(feet),
    })),
    ...(dxf ? { dxf } : {}),
  };
}

const line = (l: CostLine) => ({
  item: l.label,
  ...(l.detail ? { detail: l.detail } : {}),
  ...(l.qty !== undefined ? { qty: round2(l.qty) } : {}),
  ...(l.unit ? { unit: l.unit } : {}),
  ...(l.unitCost !== undefined ? { unit_cost: round2(l.unitCost) } : {}),
  amount: round2(l.amount),
});

const sum = (lines: { amount: number }[]) => round2(lines.reduce((a, l) => a + l.amount, 0));

/** The numbers a client sees, and the cost and margin behind them. */
export function estimateHeadline(e: Estimate) {
  return {
    client_total: round2(e.clientTotal),
    cabinetry_price: round2(e.cabinetryPrice),
    tax: round2(e.tax),
    delivery: round2(e.delivery),
    deposit: round2(e.deposit),
    total_cost: round2(e.totalCost),
    gross_profit: round2(e.grossProfit),
    margin_pct: pct(e.effectiveMarginPct),
    material_cost: round2(e.materialSubtotal),
    labor_cost: round2(e.laborSubtotal),
    labor_hours: round2(e.laborHours.total),
  };
}

/**
 * `materials` includes the itemised list to buy from. Without it each kind of
 * material comes as one amount, which is what a price check needs.
 */
export function estimateReport(project: Project, materials = true, estimate: Estimate = computeEstimate(project)) {
  const e = estimate;
  return {
    job: project.name,
    currency: 'USD',
    note: "Prices come from the app's default material, hardware and labour rates, not a shop's saved standards.",
    summary: estimateHeadline(e),
    materials: materials
      ? {
          sheet_goods: e.sheetLines.map(line),
          lumber: e.lumberLines.map(line),
          trim: e.trimLines.map(line),
          edgeband: e.edgebandLines.map(line),
          hardware: e.hardwareCounts.map((h) => ({ item: h.item.name, qty: h.qty, amount: round2(h.amount) })),
          finish: line(e.finishLine),
          consumables: line(e.consumablesLine),
          subtotal: round2(e.materialSubtotal),
        }
      : {
          sheet_goods: sum(e.sheetLines),
          lumber: sum(e.lumberLines),
          trim: sum(e.trimLines),
          edgeband: sum(e.edgebandLines),
          hardware: sum(e.hardwareCounts),
          finish: round2(e.finishLine.amount),
          consumables: round2(e.consumablesLine.amount),
          subtotal: round2(e.materialSubtotal),
        },
    labor: {
      lines: e.laborLines.map(line),
      hours: {
        build: round2(e.laborHours.build),
        finish: round2(e.laborHours.finish),
        install: round2(e.laborHours.install),
        design: round2(e.laborHours.design),
        total: round2(e.laborHours.total),
      },
      subtotal: round2(e.laborSubtotal),
    },
    overhead: round2(e.overhead),
    contingency: round2(e.contingency),
    per_cabinet: e.perCabinet.map((c) => ({ cabinet: c.name, cost: round2(c.cost), price: round2(c.price) })),
    warnings: e.warnings,
  };
}

/** One call's worth: the layout plus the headline of every report. */
export function planReport(project: Project, layout: RunLayout | undefined, materials = true) {
  const e = computeEstimate(project);
  const sheets = materials ? sheetReport(project, {}, e) : null;
  return {
    job: project.name,
    ...(layout ? { layout: layoutReport(layout) } : {}),
    cabinets: project.cabinets.filter((c) => !c.excluded).length,
    ...(sheets
      ? {
          parts: e.parts.reduce((a, p) => a + p.qty, 0),
          sheet_goods: sheets.sheet_goods.map((s) => ({
            material: s.material,
            sheets_nested: s.sheets_nested,
            sheets_to_buy: s.sheets_to_buy,
            yield_pct: s.average_yield_pct,
          })),
          lumber: sheets.lumber,
        }
      : {}),
    estimate: estimateHeadline(e),
    warnings: e.warnings,
  };
}
