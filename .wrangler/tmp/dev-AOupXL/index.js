var __defProp = Object.defineProperty;
var __name = (target, value) => __defProp(target, "name", { value, configurable: true });

// src/domain/address.ts
var emptyAddress = /* @__PURE__ */ __name(() => ({ street: "", unit: "", city: "", state: "", zip: "" }), "emptyAddress");
function cleanAddress(a) {
  const s = /* @__PURE__ */ __name((v) => typeof v === "string" ? v.trim() : "", "s");
  return {
    street: s(a?.street),
    unit: s(a?.unit),
    city: s(a?.city),
    state: s(a?.state),
    zip: s(a?.zip)
  };
}
__name(cleanAddress, "cleanAddress");
var STATES = {
  alabama: "AL",
  alaska: "AK",
  arizona: "AZ",
  arkansas: "AR",
  california: "CA",
  colorado: "CO",
  connecticut: "CT",
  delaware: "DE",
  "district of columbia": "DC",
  florida: "FL",
  georgia: "GA",
  hawaii: "HI",
  idaho: "ID",
  illinois: "IL",
  indiana: "IN",
  iowa: "IA",
  kansas: "KS",
  kentucky: "KY",
  louisiana: "LA",
  maine: "ME",
  maryland: "MD",
  massachusetts: "MA",
  michigan: "MI",
  minnesota: "MN",
  mississippi: "MS",
  missouri: "MO",
  montana: "MT",
  nebraska: "NE",
  nevada: "NV",
  "new hampshire": "NH",
  "new jersey": "NJ",
  "new mexico": "NM",
  "new york": "NY",
  "north carolina": "NC",
  "north dakota": "ND",
  ohio: "OH",
  oklahoma: "OK",
  oregon: "OR",
  pennsylvania: "PA",
  "rhode island": "RI",
  "south carolina": "SC",
  "south dakota": "SD",
  tennessee: "TN",
  texas: "TX",
  utah: "UT",
  vermont: "VT",
  virginia: "VA",
  washington: "WA",
  "west virginia": "WV",
  wisconsin: "WI",
  wyoming: "WY",
  "puerto rico": "PR"
};
var STATE_CODES = new Set(Object.values(STATES));
function stateCode(s) {
  const t = s.trim().replace(/\.$/, "");
  if (!t) return "";
  const up = t.toUpperCase();
  if (STATE_CODES.has(up)) return up;
  return STATES[t.toLowerCase()] ?? t;
}
__name(stateCode, "stateCode");
var UNIT = /^(?:apt|apartment|unit|ste|suite|lot|bldg|building|rm|room|fl|floor|#)\b\.?\s*\S*/i;
function parseAddress(text2) {
  const out = emptyAddress();
  const raw = text2.replace(/\s+/g, " ").trim();
  if (!raw) return { address: out, complete: true };
  const parts = raw.split(/\s*[,\n]\s*/).filter(Boolean);
  if (parts.length > 1 && /^(usa|us|u\.s\.a?\.?|united states(?: of america)?)$/i.test(parts[parts.length - 1])) {
    parts.pop();
  }
  let last = parts[parts.length - 1] ?? "";
  const zipMatch = last.match(/\s*(\d{5}(?:-\d{4})?)$/);
  if (zipMatch) {
    out.zip = zipMatch[1];
    last = last.slice(0, zipMatch.index).trim();
  }
  const tryState = /* @__PURE__ */ __name((s) => {
    const code = stateCode(s);
    return STATE_CODES.has(code) ? code : null;
  }, "tryState");
  if (last) {
    const st = tryState(last);
    if (st) {
      out.state = st;
      last = "";
    } else {
      const words = last.split(" ");
      for (const n of [2, 1]) {
        if (words.length <= n) continue;
        const st2 = tryState(words.slice(-n).join(" "));
        if (st2) {
          out.state = st2;
          last = words.slice(0, -n).join(" ");
          break;
        }
      }
    }
  }
  if (last) parts[parts.length - 1] = last;
  else parts.pop();
  if (parts.length === 0) return { address: out, complete: true };
  if (parts.length === 1) {
    if ((out.state || out.zip) && !/^\d/.test(parts[0])) {
      out.city = parts[0];
      return { address: out, complete: true };
    }
    out.street = parts[0];
    return { address: splitUnit(out), complete: /^\d/.test(parts[0]) };
  }
  out.city = parts.pop();
  out.street = parts.shift();
  if (parts.length === 1 && UNIT.test(parts[0])) {
    out.unit = parts[0];
    parts.pop();
  }
  const done = splitUnit(out);
  return { address: done, complete: parts.length === 0 && !!(done.city && (done.state || done.zip)) };
}
__name(parseAddress, "parseAddress");
function splitUnit(a) {
  if (a.unit || !a.street) return a;
  const m = a.street.match(/^(.*?)\s+((?:apt|apartment|unit|ste|suite|lot|#)\b\.?\s*\S+)$/i) ?? a.street.match(/^(.*?)\s+(#\s*\S+)$/);
  if (m && m[1].trim()) return { ...a, street: m[1].trim(), unit: m[2].trim() };
  return a;
}
__name(splitUnit, "splitUnit");
function migrateAddress(input) {
  const clientId = typeof input.clientId === "string" ? input.clientId : "";
  const note = typeof input.addressNote === "string" ? input.addressNote : "";
  if (typeof input.address === "string") {
    const text2 = input.address.trim();
    const parsed = parseAddress(text2);
    return { address: parsed.address, addressNote: parsed.complete ? note : text2, clientId };
  }
  if (input.address && typeof input.address === "object") {
    return { address: cleanAddress(input.address), addressNote: note, clientId };
  }
  return { address: emptyAddress(), addressNote: note, clientId };
}
__name(migrateAddress, "migrateAddress");

// src/domain/materials.ts
var sheet = /* @__PURE__ */ __name((id, name, species, thickness, costPerSheet, finishGrade, hasGrain, sheetWidth = 48, sheetLength = 96, notes) => ({
  id,
  kind: "sheet",
  name,
  species,
  thickness,
  sheetWidth,
  sheetLength,
  costPerSheet,
  hasGrain,
  finishGrade,
  notes
}), "sheet");
var DEFAULT_SHEETS = [
  // --- Cabinet-grade veneer core plywood, 4x8 ---
  // Nominal "3/4" domestic ply actually measures 23/32"; "1/2" is 15/32".
  // These are the numbers the parts math uses, so they are the actual
  // thickness rather than the nominal name. Measure your own stock and
  // correct these if your supplier runs different.
  sheet("ply-birch-34", 'Birch Plywood 3/4"', "Birch", 23 / 32, 92, "stain", true, 48, 96, 'Nominal 3/4", actual 23/32"'),
  sheet("ply-birch-12", 'Birch Plywood 1/2"', "Birch", 15 / 32, 68, "stain", true, 48, 96, 'Actual 15/32"'),
  sheet("ply-birch-14", 'Birch Plywood 1/4"', "Birch", 13 / 64, 42, "utility", true, 48, 96, "Backs and drawer bottoms"),
  sheet("ply-prefin-maple-34", 'Prefinished Maple Ply 3/4"', "Maple", 23 / 32, 108, "prefinished", true, 48, 96, "Standard box material \u2014 no interior finishing"),
  sheet("ply-prefin-maple-12", 'Prefinished Maple Ply 1/2"', "Maple", 15 / 32, 82, "prefinished", true),
  sheet("ply-prefin-maple-14", 'Prefinished Maple Ply 1/4"', "Maple", 13 / 64, 52, "prefinished", true),
  sheet("ply-maple-34", 'Maple Plywood 3/4"', "Hard Maple", 23 / 32, 98, "stain", true),
  sheet("ply-redoak-34", 'Red Oak Plywood 3/4"', "Red Oak", 23 / 32, 94, "stain", true),
  sheet("ply-whiteoak-34", 'White Oak Plywood 3/4"', "White Oak", 23 / 32, 142, "stain", true, 48, 96, "Rift-sawn runs higher"),
  sheet("ply-cherry-34", 'Cherry Plywood 3/4"', "Cherry", 23 / 32, 134, "stain", true),
  sheet("ply-walnut-34", 'Walnut Plywood 3/4"', "Walnut", 23 / 32, 188, "stain", true),
  sheet("ply-hickory-34", 'Hickory Plywood 3/4"', "Hickory", 23 / 32, 124, "stain", true),
  // --- Baltic birch, 5x5 ---
  sheet("bb-34", 'Baltic Birch 3/4" (5x5)', "Baltic Birch", 0.709, 96, "stain", true, 60, 60, "Void-free, great drawer boxes"),
  sheet("bb-12", 'Baltic Birch 1/2" (5x5)', "Baltic Birch", 0.472, 72, "stain", true, 60, 60, "Standard drawer box stock"),
  sheet("bb-14", 'Baltic Birch 1/4" (5x5)', "Baltic Birch", 0.236, 44, "utility", true, 60, 60, "Drawer bottoms"),
  // --- Sheet stock for paint and utility ---
  sheet("mdf-34", 'MDF 3/4"', "MDF", 0.75, 48, "paint", false),
  sheet("mdf-12", 'MDF 1/2"', "MDF", 0.5, 36, "paint", false),
  sheet("mdf-14", 'MDF 1/4"', "MDF", 0.25, 24, "paint", false),
  sheet("mel-white-34", 'White Melamine 3/4"', "Melamine", 0.75, 54, "melamine", false),
  sheet("pb-34", 'Particleboard 3/4"', "Particleboard", 0.75, 34, "utility", false),
  sheet("ply-paintgrade-34", 'Paint-Grade Poplar Ply 3/4"', "Poplar", 23 / 32, 86, "paint", true)
];
var lumber = /* @__PURE__ */ __name((id, name, species, costPerBoardFoot, nominalThickness = 1, actualThickness = 0.8125, stockLength = 96, stockWidth = 7, notes) => ({
  id,
  kind: "lumber",
  name,
  species,
  nominalThickness,
  actualThickness,
  costPerBoardFoot,
  hasGrain: true,
  stockLength,
  stockWidth,
  notes
}), "lumber");
var DEFAULT_LUMBER = [
  lumber("lbr-poplar-44", "Poplar 4/4 S2S", "Poplar", 4.6, 1, 0.8125, 96, 7, "Paint-grade face frames"),
  lumber("lbr-softmaple-44", "Soft Maple 4/4 S2S", "Soft Maple", 5.6, 1, 0.8125),
  lumber("lbr-hardmaple-44", "Hard Maple 4/4 S2S", "Hard Maple", 7.6, 1, 0.8125),
  lumber("lbr-redoak-44", "Red Oak 4/4 S2S", "Red Oak", 6.5, 1, 0.8125),
  lumber("lbr-whiteoak-44", "White Oak 4/4 S2S", "White Oak", 9.75, 1, 0.8125),
  lumber("lbr-cherry-44", "Cherry 4/4 S2S", "Cherry", 8.75, 1, 0.8125),
  lumber("lbr-walnut-44", "Walnut 4/4 S2S", "Walnut", 15.5, 1, 0.8125),
  lumber("lbr-hickory-44", "Hickory 4/4 S2S", "Hickory", 7.25, 1, 0.8125),
  lumber("lbr-ash-44", "Ash 4/4 S2S", "Ash", 6.25, 1, 0.8125),
  lumber("lbr-alder-44", "Alder 4/4 S2S", "Alder", 6, 1, 0.8125),
  lumber("lbr-mahogany-44", "Mahogany 4/4 S2S", "Mahogany", 14, 1, 0.8125),
  lumber("lbr-pine-44", "Pine 4/4", "Pine", 4, 1, 0.75),
  lumber("lbr-whiteoak-54", "White Oak 5/4 S2S", "White Oak", 11.5, 1.25, 1.0625, 96, 7, "Heavier doors and thick stiles"),
  lumber("lbr-hardmaple-84", "Hard Maple 8/4 S2S", "Hard Maple", 9.5, 2, 1.75, 96, 7, "Legs, posts, thick tops")
];
var DEFAULT_EDGEBAND = [
  { id: "eb-maple-pg", kind: "edgeband", name: "Maple Veneer Edgeband (pre-glued)", species: "Maple", thickness: 0.02, width: 0.8125, costPerLinearFoot: 0.34 },
  { id: "eb-birch-pg", kind: "edgeband", name: "Birch Veneer Edgeband (pre-glued)", species: "Birch", thickness: 0.02, width: 0.8125, costPerLinearFoot: 0.32 },
  { id: "eb-redoak-pg", kind: "edgeband", name: "Red Oak Veneer Edgeband", species: "Red Oak", thickness: 0.02, width: 0.8125, costPerLinearFoot: 0.36 },
  { id: "eb-whiteoak-pg", kind: "edgeband", name: "White Oak Veneer Edgeband", species: "White Oak", thickness: 0.02, width: 0.8125, costPerLinearFoot: 0.48 },
  { id: "eb-cherry-pg", kind: "edgeband", name: "Cherry Veneer Edgeband", species: "Cherry", thickness: 0.02, width: 0.8125, costPerLinearFoot: 0.46 },
  { id: "eb-walnut-pg", kind: "edgeband", name: "Walnut Veneer Edgeband", species: "Walnut", thickness: 0.02, width: 0.8125, costPerLinearFoot: 0.62 },
  { id: "eb-pvc-white", kind: "edgeband", name: "White PVC Edgeband 1mm", species: "PVC", thickness: 0.04, width: 0.875, costPerLinearFoot: 0.22 },
  { id: "eb-solid-maple", kind: "edgeband", name: 'Solid Maple Edging 1/4" x 3/4"', species: "Hard Maple", thickness: 0.25, width: 0.75, costPerLinearFoot: 0.95 }
];
var DEFAULT_MATERIALS = [
  ...DEFAULT_SHEETS,
  ...DEFAULT_LUMBER,
  ...DEFAULT_EDGEBAND
];
var DEFAULT_HARDWARE = [
  { id: "hw-hinge-softclose", name: "Concealed Hinge, Soft-Close (110\xB0)", category: "hinge", cost: 4.6, unit: "each" },
  { id: "hw-hinge-standard", name: "Concealed Hinge, Standard (no soft-close)", category: "hinge", cost: 2.4, unit: "each" },
  { id: "hw-hinge-inset", name: "Concealed Hinge, Inset Soft-Close", category: "hinge", cost: 6.2, unit: "each" },
  { id: "hw-hinge-butt", name: "Butt Hinge, Solid Brass (inset)", category: "hinge", cost: 8.5, unit: "each" },
  { id: "hw-slide-undermount", name: 'Undermount Slide, Soft-Close 21"', category: "drawerSlide", cost: 28, unit: "pair" },
  { id: "hw-slide-undermount-heavy", name: 'Undermount Slide, Heavy Duty 21"', category: "drawerSlide", cost: 44, unit: "pair" },
  { id: "hw-slide-sidemount", name: 'Side Mount Ball Bearing Slide 20"', category: "drawerSlide", cost: 9.5, unit: "pair" },
  { id: "hw-slide-epoxy", name: 'Epoxy Slide 20" (economy)', category: "drawerSlide", cost: 4.5, unit: "pair" },
  { id: "hw-pull-bar", name: 'Bar Pull, 5" CC', category: "pull", cost: 6.5, unit: "each" },
  { id: "hw-pull-cup", name: "Cup Pull, Solid Brass", category: "pull", cost: 11, unit: "each" },
  { id: "hw-knob-round", name: 'Round Knob 1-1/4"', category: "knob", cost: 4.25, unit: "each" },
  { id: "hw-lazy-susan", name: 'Lazy Susan, 28" Two-Shelf', category: "accessory", cost: 118, unit: "set" },
  { id: "hw-blind-pullout", name: "Blind Corner Pull-Out (magic corner)", category: "accessory", cost: 265, unit: "set" },
  { id: "hw-corner-hinge", name: "Corner Hinge, 45\xB0 Soft-Close", category: "hinge", cost: 8.9, unit: "each" },
  { id: "hw-shelfpin", name: "Shelf Pin, 5mm Nickel", category: "shelfPin", cost: 0.14, unit: "each" },
  { id: "hw-leveler", name: "Leg Leveler", category: "legLeveler", cost: 1.55, unit: "each" },
  { id: "hw-screws", name: "Cabinet Screws (per cabinet allowance)", category: "fastener", cost: 2.25, unit: "set" }
];
var DEFAULT_FINISHES = [
  { id: "fin-none", name: "Unfinished / Field Finished", costPerSqFt: 0 },
  { id: "fin-prefin-interior", name: "Prefinished Interior Only", costPerSqFt: 0.15, coatsNote: "Box interiors prefinished; exteriors handled separately" },
  { id: "fin-clear-lacquer", name: "Clear Pre-Cat Lacquer (sealer + 2 coats)", costPerSqFt: 0.85 },
  { id: "fin-stain-lacquer", name: "Stain + Clear Lacquer (3 step)", costPerSqFt: 1.35 },
  { id: "fin-conversion-varnish", name: "Conversion Varnish", costPerSqFt: 1.6 },
  { id: "fin-paint-2k", name: "Primer + 2K Urethane Paint", costPerSqFt: 1.95 },
  { id: "fin-waterborne", name: "Waterborne Poly (low VOC)", costPerSqFt: 1.15 },
  { id: "fin-oil", name: "Hardwax Oil", costPerSqFt: 0.7 }
];
var isSheet = /* @__PURE__ */ __name((m) => m?.kind === "sheet", "isSheet");
var isLumber = /* @__PURE__ */ __name((m) => m?.kind === "lumber", "isLumber");
function findMaterial(materials, id) {
  return materials.find((m) => m.id === id);
}
__name(findMaterial, "findMaterial");
function materialThickness(materials, id) {
  const m = findMaterial(materials, id);
  if (!m) return 0.75;
  if (m.kind === "sheet") return m.thickness;
  if (m.kind === "lumber") return m.actualThickness;
  return m.thickness;
}
__name(materialThickness, "materialThickness");

// src/domain/defaults.ts
var uid = /* @__PURE__ */ __name(() => Math.random().toString(36).slice(2, 10), "uid");
var DEFAULT_CONSTRUCTION = {
  construction: "frameless",
  doorMount: "fullOverlay",
  revealEdge: 1 / 16,
  revealBetween: 1 / 8,
  overlay: 1 / 2,
  frameStileWidth: 1.5,
  frameRailWidth: 1.5,
  frameThickness: 0.75,
  /*
   * The frame runs 1/4" proud of the box on each buried side, so a run has
   * half an inch of give between boxes. Nothing on site is square, and a run
   * built to the exact opening is a run that does not go in.
   */
  frameOverhang: 0.25,
  // A stile, not a filler. 1-1/2" reads as cabinetwork and still clears.
  cornerFrameWidth: 1.5,
  // Fronts lap half of it, leaving 1" a side exposed as the working clearance.
  cornerFrameOverlay: 0.5,
  drawerBottomGroove: 0.25,
  panelGroove: 3 / 8,
  panelFloat: 1 / 8,
  crownTopRailWidth: 3,
  backStyle: "rabbeted",
  backJoineryDepth: 0.25,
  // Butt-and-screw, which is what the app has always cut parts for. Switching
  // to dado lengthens the deck, top and fixed shelves to suit.
  carcassJoinery: "butt",
  carcassDadoDepth: 0.25,
  baseTopStyle: "stretchers",
  stretcherWidth: 4,
  // A rabbeted back squares the default box, so blocks start off.
  cornerBlocks: false,
  // Cut from a 4" rip of the box stock, stopping 2" short of the corner
  // so there is a hole for an install screw.
  cornerBlockSize: 4,
  cornerBlockGap: 2,
  toeKickHeight: 4.5,
  toeKickDepth: 3,
  toeKickFinish: "box",
  toeKickPaintColor: "#26282c",
  shelfSetback: 0.25,
  shelfSideClearance: 1 / 8,
  drawerSlideClearance: 0.5,
  drawerBoxDepthReduction: 3,
  drawerBoxHeightReduction: 0.5,
  drawerBottomGrooveUp: 0.5,
  cornerFillerWidth: 3,
  kerf: 1 / 8,
  sheetTrim: 0.25
};
var DEFAULT_LABOR = {
  shopRatePerHour: 75,
  installRatePerHour: 85,
  designRatePerHour: 95,
  hoursPerBaseCabinet: 2.5,
  hoursPerWallCabinet: 2,
  hoursPerTallCabinet: 4,
  hoursPerDoor: 0.75,
  hoursPerDrawer: 1.1,
  hoursPerFinishedEnd: 0.4,
  hoursPerFaceFrame: 0.9,
  hoursPerCornerCabinet: 1.5,
  hoursPerCrownFoot: 0.18,
  hoursPerAppliancePanel: 0.9,
  hoursPerBarWallFoot: 0.35,
  finishHoursPerSqFt: 0.05,
  hoursPerCabinetInstall: 1,
  designHoursFlat: 4,
  designHoursPerCabinet: 0.35
};
var DEFAULT_PRICING = {
  sheetWasteFactor: 0.1,
  lumberWasteFactor: 0.3,
  consumablesPct: 0.05,
  overheadPct: 0.2,
  contingencyPct: 0.05,
  targetMarginPct: 0.35,
  salesTaxPct: 0,
  taxLabor: false,
  deliveryFlat: 0,
  depositPct: 0.5
};
var STANDARD_DIMS = {
  // 34-1/2" box + 1-1/2" counter = 36" finished height
  base: { height: 34.5, depth: 24, width: 24 },
  wall: { height: 30, depth: 12, width: 24 },
  tall: { height: 84, depth: 24, width: 24 },
  vanity: { height: 31.5, depth: 21, width: 30 },
  filler: { height: 34.5, depth: 24, width: 3 }
};
function fitDrawerHeights(cabinet, spec, weights, doorReserve = 0) {
  const kick = cabinet.type === "wall" ? 0 : spec.toeKickHeight;
  const faceZone = cabinet.height - kick;
  const rows = weights.length + (doorReserve > 0 ? 1 : 0);
  const gaps = Math.max(0, rows - 1);
  const available = faceZone - 2 * spec.revealEdge - gaps * spec.revealBetween - doorReserve;
  const totalWeight = weights.reduce((a, b) => a + b, 0) || 1;
  const sixteenth = /* @__PURE__ */ __name((n) => Math.round(n * 16) / 16, "sixteenth");
  const heights = [];
  let used = 0;
  weights.forEach((w, i) => {
    if (i === weights.length - 1) {
      heights.push(sixteenth(available - used));
    } else {
      const h = sixteenth(w / totalWeight * available);
      heights.push(h);
      used += h;
    }
  });
  return heights.map((h) => ({ id: uid(), frontHeight: Math.max(2, h) }));
}
__name(fitDrawerHeights, "fitDrawerHeights");
var drawerStack = /* @__PURE__ */ __name((heights) => heights.map((h) => ({ id: uid(), frontHeight: h })), "drawerStack");
var CABINET_PRESETS = [
  {
    key: "base-2door",
    label: "Base \u2014 2 Door, 1 Shelf",
    type: "base",
    description: '24" wide standard base with a pair of doors and one adjustable shelf.',
    build: /* @__PURE__ */ __name((c) => ({ ...c, doorCount: 2, drawers: [], shelfCount: 1, adjustableShelves: true }), "build")
  },
  {
    key: "base-1door",
    label: "Base \u2014 1 Door, 1 Shelf",
    type: "base",
    description: 'Narrow base, single door. Use under 21" wide.',
    build: /* @__PURE__ */ __name((c) => ({ ...c, width: 18, doorCount: 1, drawers: [], shelfCount: 1, adjustableShelves: true }), "build")
  },
  {
    key: "base-door-drawer",
    label: "Base \u2014 Drawer over 2 Doors",
    type: "base",
    description: "The workhorse: one top drawer over a two-door cabinet.",
    build: /* @__PURE__ */ __name((c) => ({ ...c, doorCount: 2, drawers: drawerStack([6]), shelfCount: 1, adjustableShelves: true }), "build")
  },
  {
    key: "base-3drawer",
    label: "Base \u2014 3 Drawer",
    type: "base",
    description: "Three graduated drawers, no doors. Fronts size to fill the cabinet.",
    build: /* @__PURE__ */ __name((c, spec) => ({
      ...c,
      doorCount: 0,
      drawers: fitDrawerHeights(c, spec, [1, 1.55, 1.75]),
      shelfCount: 0,
      adjustableShelves: false
    }), "build")
  },
  {
    key: "base-4drawer",
    label: "Base \u2014 4 Drawer",
    type: "base",
    description: "Four drawers for utensils and flatware. Fronts size to fill the cabinet.",
    build: /* @__PURE__ */ __name((c, spec) => ({
      ...c,
      doorCount: 0,
      drawers: fitDrawerHeights(c, spec, [1, 1.2, 1.35, 1.35]),
      shelfCount: 0,
      adjustableShelves: false
    }), "build")
  },
  {
    key: "base-sink",
    label: "Base \u2014 Sink (2 Door, no shelf)",
    type: "base",
    description: '36" sink base with a false front, undermount bowl and faucet.',
    build: /* @__PURE__ */ __name((c) => ({
      ...c,
      width: 36,
      doorCount: 2,
      drawers: [{ id: uid(), frontHeight: 6, falseFront: true }],
      shelfCount: 0,
      adjustableShelves: false,
      sink: { style: "undermount", width: 30, frontToBack: 18, bowlDepth: 9, apronHeight: 10, faucet: true },
      notes: "Top panel is a false front \u2014 the sink bowl leaves no room for a box"
    }), "build")
  },
  {
    key: "base-sink-farmhouse",
    label: "Base \u2014 Farmhouse Sink",
    type: "base",
    description: '36" apron-front sink base. The apron replaces the top of the face, so the doors run shorter.',
    build: /* @__PURE__ */ __name((c) => ({
      ...c,
      width: 36,
      doorCount: 2,
      drawers: [],
      shelfCount: 0,
      adjustableShelves: false,
      sink: { style: "farmhouse", width: 30, frontToBack: 19, bowlDepth: 10, apronHeight: 10, faucet: true },
      notes: "Apron front \u2014 check the bowl weight and build a support ledge for it"
    }), "build")
  },
  {
    key: "filler-base",
    label: "Filler \u2014 Base",
    type: "filler",
    description: "Scribe strip closing a base run to a wall or appliance. Cut it oversize and scribe on site.",
    build: /* @__PURE__ */ __name((c) => ({ ...c, width: 3, height: 34.5, depth: 24, doorCount: 0, drawers: [], shelfCount: 0 }), "build")
  },
  {
    key: "filler-wall",
    label: "Filler \u2014 Wall",
    type: "filler",
    description: "Scribe strip for a wall run.",
    build: /* @__PURE__ */ __name((c) => ({ ...c, width: 3, height: 30, depth: 12, doorCount: 0, drawers: [], shelfCount: 0 }), "build")
  },
  {
    key: "base-corner-diagonal",
    label: "Base \u2014 Diagonal Corner",
    type: "base",
    description: '36" x 36" lazy-susan corner. The 45\xB0 face carries a single 17" door.',
    build: /* @__PURE__ */ __name((c) => ({
      ...c,
      width: 36,
      depth: 24,
      corner: "diagonal",
      doorCount: 1,
      hingeSide: "right",
      drawers: [],
      shelfCount: 1,
      adjustableShelves: false,
      notes: "Confirm the lazy susan diameter before building"
    }), "build")
  },
  {
    key: "base-corner-blind",
    label: "Base \u2014 Blind Corner",
    type: "base",
    description: '48" box running into the corner; 24" of it is blind behind the returning run.',
    build: /* @__PURE__ */ __name((c) => ({
      ...c,
      width: 48,
      depth: 24,
      corner: "blind",
      blindWidth: 24,
      blindSide: "left",
      doorCount: 1,
      hingeSide: "right",
      drawers: [],
      shelfCount: 1,
      adjustableShelves: true,
      notes: "Leave pull-out clearance; blind section is only reachable through the opening"
    }), "build")
  },
  {
    key: "wall-corner-diagonal",
    label: "Wall \u2014 Diagonal Corner",
    type: "wall",
    description: '24" x 24" angled corner wall cabinet with a single door on the 45\xB0 face.',
    build: /* @__PURE__ */ __name((c) => ({
      ...c,
      width: 24,
      depth: 12,
      corner: "diagonal",
      doorCount: 1,
      hingeSide: "right",
      drawers: [],
      shelfCount: 2,
      adjustableShelves: true
    }), "build")
  },
  {
    key: "wall-corner-blind",
    label: "Wall \u2014 Blind Corner",
    type: "wall",
    description: '36" wall cabinet running into the corner, 12" blind.',
    build: /* @__PURE__ */ __name((c) => ({
      ...c,
      width: 36,
      depth: 12,
      corner: "blind",
      blindWidth: 12,
      blindSide: "left",
      doorCount: 1,
      hingeSide: "right",
      drawers: [],
      shelfCount: 2,
      adjustableShelves: true
    }), "build")
  },
  {
    key: "wall-2door",
    label: "Wall \u2014 2 Door, 2 Shelves",
    type: "wall",
    description: '30" tall wall cabinet with two adjustable shelves.',
    build: /* @__PURE__ */ __name((c) => ({ ...c, doorCount: 2, drawers: [], shelfCount: 2, adjustableShelves: true }), "build")
  },
  {
    key: "wall-1door",
    label: "Wall \u2014 1 Door, 2 Shelves",
    type: "wall",
    description: "Narrow wall cabinet, single door.",
    build: /* @__PURE__ */ __name((c) => ({ ...c, width: 18, doorCount: 1, drawers: [], shelfCount: 2, adjustableShelves: true }), "build")
  },
  {
    key: "wall-open",
    label: "Wall \u2014 Open Shelving",
    type: "wall",
    description: "No doors. Finished interior, exposed shelves.",
    build: /* @__PURE__ */ __name((c) => ({ ...c, doorCount: 0, drawers: [], shelfCount: 2, adjustableShelves: false }), "build")
  },
  {
    key: "wall-microwave",
    label: "Wall \u2014 Microwave Bridge",
    type: "wall",
    description: '30" bridge sized to hang an over-range microwave beneath it, 30" over a range as microwave makers call for.',
    build: /* @__PURE__ */ __name((c) => ({
      ...c,
      width: 30,
      height: 18,
      depth: 15,
      // Underside 30" over a 36" range, which is where the microwave's top
      // goes. 18" tall so it tops out with an 84" run.
      mountHeight: bridgeBottomForMicrowave(),
      doorCount: 2,
      drawers: [],
      shelfCount: 0,
      adjustableShelves: false,
      notes: 'Hung to clear a 17" microwave over a 36" range. Verify against the actual model.'
    }), "build")
  },
  {
    key: "tall-pantry",
    label: "Tall \u2014 Pantry, 4 Shelves",
    type: "tall",
    description: '84" pantry with two doors and four adjustable shelves.',
    build: /* @__PURE__ */ __name((c) => ({ ...c, doorCount: 2, drawers: [], shelfCount: 4, adjustableShelves: true }), "build")
  },
  {
    key: "tall-oven",
    label: "Tall \u2014 Oven Cabinet",
    type: "tall",
    description: '30" cabinet with a 28-1/2" oven pocket at 30", drawers below and a door above. Doors resize to suit the opening.',
    build: /* @__PURE__ */ __name((c) => ({
      ...c,
      width: 30,
      doorCount: 2,
      // Two drawers fill the space under the oven; the pocket sets their size.
      drawers: drawerStack([12, 12]),
      shelfCount: 0,
      adjustableShelves: false,
      oven: { count: 1, width: 28.5, openingHeight: 28.5, bottomHeight: 30, showAppliance: true },
      notes: "Confirm the rough opening against the oven spec sheet before cutting"
    }), "build")
  },
  {
    key: "tall-oven-double",
    label: "Tall \u2014 Double Oven Cabinet",
    type: "tall",
    description: '30" cabinet with a 50" stacked pocket at 24", a drawer below and a short door above.',
    build: /* @__PURE__ */ __name((c) => ({
      ...c,
      width: 30,
      doorCount: 2,
      drawers: drawerStack([18]),
      shelfCount: 0,
      adjustableShelves: false,
      oven: { count: 2, width: 28.5, openingHeight: 50, bottomHeight: 24, showAppliance: true },
      notes: "Double stack \u2014 confirm the combined rough opening against the spec sheet"
    }), "build")
  },
  {
    key: "vanity-2door",
    label: "Vanity \u2014 2 Door",
    type: "vanity",
    description: '31-1/2" tall vanity base with a pair of doors.',
    build: /* @__PURE__ */ __name((c) => ({ ...c, doorCount: 2, drawers: [], shelfCount: 1, adjustableShelves: true }), "build")
  },
  {
    key: "vanity-drawers",
    label: "Vanity \u2014 Door + 3 Drawer Bank",
    type: "vanity",
    description: 'Vanity with a drawer stack. Widen to 48"+ for a double bank.',
    build: /* @__PURE__ */ __name((c, spec) => ({
      ...c,
      width: 36,
      doorCount: 0,
      drawers: fitDrawerHeights(c, spec, [1, 1.25, 1.25]),
      shelfCount: 0,
      adjustableShelves: false
    }), "build")
  }
];
var APPLIANCE_PRESETS = [
  { key: "range-30", label: 'Range 30"', kind: "range", width: 30, height: 36, depth: 25, mountHeight: 0 },
  { key: "range-36", label: 'Range 36" (pro)', kind: "range", width: 36, height: 36, depth: 27, mountHeight: 0 },
  { key: "range-48", label: 'Range 48" (pro)', kind: "range", width: 48, height: 36, depth: 27, mountHeight: 0 },
  { key: "cooktop-30", label: 'Cooktop 30"', kind: "cooktop", width: 30, height: 4, depth: 21, mountHeight: 34.5 },
  { key: "wall-oven-30", label: 'Wall Oven 30"', kind: "wallOven", width: 30, height: 29, depth: 24, mountHeight: 30 },
  { key: "wall-oven-double", label: 'Double Wall Oven 30"', kind: "wallOven", width: 30, height: 50, depth: 24, mountHeight: 18 },
  { key: "fridge-36", label: 'Refrigerator 36"', kind: "refrigerator", width: 36, height: 70, depth: 30, mountHeight: 0 },
  { key: "fridge-36-panel", label: 'Refrigerator 36" (panel ready)', kind: "refrigerator", width: 36, height: 84, depth: 25, mountHeight: 0, panelReady: true, panelCount: 2, note: "French door \u2014 two panels" },
  { key: "fridge-counter-depth", label: 'Counter-Depth Fridge 33"', kind: "refrigerator", width: 33, height: 70, depth: 25, mountHeight: 0 },
  { key: "dw-24", label: 'Dishwasher 24"', kind: "dishwasher", width: 24, height: 34, depth: 24, mountHeight: 0 },
  { key: "dw-24-panel", label: 'Dishwasher 24" (panel ready)', kind: "dishwasher", width: 24, height: 34, depth: 24, mountHeight: 0, panelReady: true, panelCount: 1 },
  // Sinks are not in this list on purpose. A sink sits in the countertop and
  // changes how its cabinet is built, so it belongs to the cabinet — put one
  // there and it follows the run, the gap maths and the cut list properly.
  // Standing one on the floor here fought all three.
  // Top at 66", the underside of a cabinet 30" over a 36" range.
  { key: "micro-otr", label: 'Over-Range Microwave 30"', kind: "microwave", width: 30, height: 17, depth: 15, mountHeight: 49 },
  { key: "micro-drawer", label: 'Microwave Drawer 24"', kind: "microwave", width: 24, height: 15, depth: 23, mountHeight: 12 },
  { key: "hood-30", label: 'Hood 30"', kind: "hood", width: 30, height: 24, depth: 20, mountHeight: 66 },
  { key: "hood-36", label: 'Hood 36"', kind: "hood", width: 36, height: 24, depth: 22, mountHeight: 66 },
  { key: "wine-24", label: 'Wine Fridge 24"', kind: "wineFridge", width: 24, height: 34, depth: 24, mountHeight: 0 }
];
function makeAppliance(preset, x = 0, z = 0) {
  return {
    id: uid(),
    name: preset.label,
    kind: preset.kind,
    width: preset.width,
    height: preset.height,
    depth: preset.depth,
    x,
    z,
    rotation: 0,
    mountHeight: preset.mountHeight,
    panelReady: preset.panelReady,
    panelCount: preset.panelCount,
    notes: preset.note
  };
}
__name(makeAppliance, "makeAppliance");
var DEFAULT_CROWN = {
  enabled: false,
  name: "Crown Moulding",
  height: 3.5,
  projection: 2.5,
  overlap: 1,
  materialId: "lbr-hardmaple-44",
  costPerLinearFoot: 6.5,
  millInShop: false,
  wasteFactor: 0.2
};
var DEFAULT_VIEW = {
  background: "#14161a",
  wallColor: "#2a2e35",
  floorColor: "#1a1d22",
  counterColor: "#3c4048",
  showGrid: true,
  showWalls: true,
  showCountertops: true,
  brightness: 1
};
var VIEW_PRESETS = [
  {
    key: "shop-dark",
    label: "Shop Dark",
    description: "The working default \u2014 easy on the eyes over a long session.",
    view: { ...DEFAULT_VIEW }
  },
  {
    key: "charcoal",
    label: "Charcoal",
    description: "Softer greys, less contrast against pale timber.",
    view: {
      ...DEFAULT_VIEW,
      background: "#22252a",
      wallColor: "#3a3f46",
      floorColor: "#2b2f35",
      counterColor: "#4a5057",
      brightness: 1.05
    }
  },
  {
    key: "studio-light",
    label: "Studio Light",
    description: "White studio backdrop. Best for a client presentation.",
    view: {
      ...DEFAULT_VIEW,
      background: "#eceef1",
      wallColor: "#f4f5f7",
      floorColor: "#d9dce0",
      counterColor: "#5b6169",
      brightness: 1.25
    }
  },
  {
    key: "warm-room",
    label: "Warm Room",
    description: "Painted walls and a warm floor \u2014 reads like a finished kitchen.",
    view: {
      ...DEFAULT_VIEW,
      background: "#d8d2c8",
      wallColor: "#e8e2d6",
      floorColor: "#9c7d5c",
      counterColor: "#3a3d42",
      brightness: 1.2
    }
  },
  {
    key: "blueprint",
    label: "Blueprint",
    description: "Cool and flat, for drawings rather than renders.",
    view: {
      ...DEFAULT_VIEW,
      background: "#16283a",
      wallColor: "#1f3b52",
      floorColor: "#1b2f44",
      counterColor: "#2c4a63",
      brightness: 1.1
    }
  }
];
var DEFAULT_LIGHT_RAIL = {
  enabled: false,
  height: 1.5,
  projection: 0.75,
  costPerLinearFoot: 3.25
};
var COOKTOP_TO_OVERHEAD_UNIT = 20;
var COOKTOP_TO_BARE_CABINET = 30;
var COOKTOP_CLEARANCE_MINIMUM = 18;
var COOKTOP_TO_MICROWAVE_CABINET = 30;
var RANGE_TOP = 36;
function bridgeBottomForMicrowave(rangeTop = RANGE_TOP, clearance = COOKTOP_TO_MICROWAVE_CABINET) {
  return rangeTop + clearance;
}
__name(bridgeBottomForMicrowave, "bridgeBottomForMicrowave");
var WALL_CABINET_BOTTOM = 54;
var DEFAULT_WALL_TOP = WALL_CABINET_BOTTOM + STANDARD_DIMS.wall.height;
function wallMountHeight(height, existing) {
  const run = existing.filter((c) => c.type === "wall" && !c.excluded);
  const top = run.length ? Math.max(...run.map((c) => (c.mountHeight ?? WALL_CABINET_BOTTOM) + c.height)) : DEFAULT_WALL_TOP;
  const aligned = top - height;
  return aligned < WALL_CABINET_BOTTOM - 6 ? WALL_CABINET_BOTTOM : aligned;
}
__name(wallMountHeight, "wallMountHeight");
function makeCabinet(type, project, overrides = {}) {
  const dims = STANDARD_DIMS[type];
  return {
    id: uid(),
    name: `${type[0].toUpperCase()}${type.slice(1)} Cabinet`,
    type,
    width: dims.width,
    height: dims.height,
    depth: dims.depth,
    x: 0,
    z: 0,
    rotation: 0,
    mountHeight: type === "wall" ? 54 : 0,
    boxMaterialId: project.defaultBoxMaterialId,
    faceMaterialId: project.defaultFaceMaterialId,
    backMaterialId: project.defaultBackMaterialId,
    drawerBoxMaterialId: project.defaultDrawerBoxMaterialId,
    drawerBottomMaterialId: project.defaultDrawerBottomMaterialId,
    edgebandId: project.defaultEdgebandId,
    doorCount: 2,
    drawers: [],
    shelfCount: 1,
    adjustableShelves: true,
    finishedLeft: false,
    finishedRight: false,
    hingeId: "hw-hinge-softclose",
    pullId: "hw-pull-bar",
    ...overrides
  };
}
__name(makeCabinet, "makeCabinet");
function makeRoom(shape, width = 168, depth = 144, height = 96) {
  const w = /* @__PURE__ */ __name((x1, z1, x2, z2) => ({
    id: uid(),
    x1,
    z1,
    x2,
    z2,
    height,
    thickness: 4.5
  }), "w");
  let walls;
  switch (shape) {
    case "singleWall":
      walls = [w(0, 0, width, 0)];
      break;
    case "uShape":
      walls = [w(0, depth, 0, 0), w(0, 0, width, 0), w(width, 0, width, depth)];
      break;
    case "galley":
      walls = [w(0, 0, width, 0), w(0, depth, width, depth)];
      break;
    case "closed":
      walls = [
        w(0, 0, width, 0),
        w(width, 0, width, depth),
        w(width, depth, 0, depth),
        w(0, depth, 0, 0)
      ];
      break;
    case "lShape":
    default:
      walls = [w(0, 0, width, 0), w(0, 0, 0, depth)];
      break;
  }
  return { walls, ceilingHeight: height };
}
__name(makeRoom, "makeRoom");
function makeProject(name = "New Project") {
  const now = (/* @__PURE__ */ new Date()).toISOString();
  const base = {
    defaultBoxMaterialId: "ply-prefin-maple-34",
    defaultFaceMaterialId: "lbr-hardmaple-44",
    defaultBackMaterialId: "ply-prefin-maple-12",
    defaultDrawerBoxMaterialId: "bb-12",
    defaultDrawerBottomMaterialId: "bb-14",
    defaultEdgebandId: "eb-maple-pg"
  };
  return {
    id: uid(),
    name,
    client: "",
    clientId: "",
    address: emptyAddress(),
    addressNote: "",
    createdAt: now,
    updatedAt: now,
    room: makeRoom("lShape"),
    cabinets: [],
    appliances: [],
    barTops: [],
    windows: [],
    crown: { ...DEFAULT_CROWN },
    lightRail: { ...DEFAULT_LIGHT_RAIL },
    view: { ...DEFAULT_VIEW },
    defaults: { ...DEFAULT_CONSTRUCTION },
    ...base,
    materials: DEFAULT_MATERIALS.map((m) => ({ ...m })),
    hardware: DEFAULT_HARDWARE.map((h) => ({ ...h })),
    finishes: DEFAULT_FINISHES.map((f) => ({ ...f })),
    selectedFinishId: "fin-stain-lacquer",
    labor: { ...DEFAULT_LABOR },
    pricing: { ...DEFAULT_PRICING },
    extras: []
  };
}
__name(makeProject, "makeProject");

// src/domain/units.ts
var FEET_INCH_RE = /^\s*(-?\d+(?:\.\d+)?)\s*(?:'|ft|feet)\s*(.*)$/i;
var MIXED_RE = /^\s*(-?\d+)\s+(\d+)\s*\/\s*(\d+)\s*$/;
var DASH_MIXED_RE = /^\s*(-?\d+)\s*-\s*(\d+)\s*\/\s*(\d+)\s*$/;
var FRACTION_RE = /^\s*(-?\d+)\s*\/\s*(\d+)\s*$/;
var DECIMAL_RE = /^\s*(-?\d+(?:\.\d+)?|-?\.\d+)\s*$/;
function parseDim(raw) {
  if (raw == null) return null;
  let s = String(raw).trim();
  if (!s) return null;
  const mm = s.match(/^\s*(-?\d+(?:\.\d+)?)\s*mm\s*$/i);
  if (mm) return Number(mm[1]) / 25.4;
  const cm = s.match(/^\s*(-?\d+(?:\.\d+)?)\s*cm\s*$/i);
  if (cm) return Number(cm[1]) / 2.54;
  const ft = s.match(FEET_INCH_RE);
  if (ft) {
    const feet = Number(ft[1]);
    const restRaw = ft[2].replace(/"|in\b|inches\b/gi, "").trim();
    const sign = feet < 0 ? -1 : 1;
    if (!restRaw) return feet * 12;
    const rest = parseDim(restRaw);
    if (rest === null) return null;
    return feet * 12 + sign * Math.abs(rest);
  }
  s = s.replace(/"|in\b|inches\b/gi, "").trim();
  if (!s) return null;
  let m = s.match(MIXED_RE) ?? s.match(DASH_MIXED_RE);
  if (m) {
    const whole = Number(m[1]);
    const num2 = Number(m[2]);
    const den = Number(m[3]);
    if (den === 0) return null;
    const sign = s.trim().startsWith("-") ? -1 : 1;
    return whole + sign * (num2 / den);
  }
  m = s.match(FRACTION_RE);
  if (m) {
    const den = Number(m[2]);
    if (den === 0) return null;
    return Number(m[1]) / den;
  }
  m = s.match(DECIMAL_RE);
  if (m) return Number(m[1]);
  return null;
}
__name(parseDim, "parseDim");
function gcd(a, b) {
  while (b) [a, b] = [b, a % b];
  return a;
}
__name(gcd, "gcd");
function formatFrac(inches, denom = 16) {
  if (!Number.isFinite(inches)) return "\u2014";
  const sign = inches < 0 ? "-" : "";
  const abs = Math.abs(inches);
  const whole = Math.floor(abs);
  let num2 = Math.round((abs - whole) * denom);
  let w = whole;
  if (num2 === denom) {
    w += 1;
    num2 = 0;
  }
  if (num2 === 0) return `${sign}${w}`;
  const g = gcd(num2, denom);
  return `${sign}${w === 0 ? "" : w + " "}${num2 / g}/${denom / g}`;
}
__name(formatFrac, "formatFrac");
function formatIn(inches, denom = 16) {
  return `${formatFrac(inches, denom)}"`;
}
__name(formatIn, "formatIn");
var sqFt = /* @__PURE__ */ __name((widthIn, heightIn) => widthIn * heightIn / 144, "sqFt");
function boardFeet(nominalThicknessIn, widthIn, lengthIn, qty = 1) {
  return nominalThicknessIn * widthIn * lengthIn * qty / 144;
}
__name(boardFeet, "boardFeet");
var round2 = /* @__PURE__ */ __name((n) => Math.round(n * 100) / 100, "round2");
var snap32 = /* @__PURE__ */ __name((n) => Math.round(n * 32) / 32, "snap32");

// src/domain/nesting.ts
function explode(parts, material) {
  const pieces = [];
  for (const p of parts) {
    const canRotate = !material.hasGrain || p.grain === "none";
    for (let i = 0; i < p.qty; i++) {
      pieces.push({
        partId: `${p.id}#${i}`,
        name: p.name,
        cabinetName: p.cabinetName,
        length: p.length,
        width: p.width,
        canRotate
      });
    }
  }
  return pieces;
}
__name(explode, "explode");
function splitFree(rect, usedW, usedH) {
  const rightW = rect.w - usedW;
  const topH = rect.h - usedH;
  const out = [];
  const horizontalArea = rect.w * topH;
  const verticalArea = rightW * rect.h;
  if (horizontalArea >= verticalArea) {
    if (rightW > 0) out.push({ x: rect.x + usedW, y: rect.y, w: rightW, h: usedH });
    if (topH > 0) out.push({ x: rect.x, y: rect.y + usedH, w: rect.w, h: topH });
  } else {
    if (rightW > 0) out.push({ x: rect.x + usedW, y: rect.y, w: rightW, h: rect.h });
    if (topH > 0) out.push({ x: rect.x, y: rect.y + usedH, w: usedW, h: topH });
  }
  return out.filter((r) => r.w > 0.01 && r.h > 0.01);
}
__name(splitFree, "splitFree");
var EPS = 1e-6;
function sameRect(a, b) {
  return Math.abs(a.x - b.x) <= EPS && Math.abs(a.y - b.y) <= EPS && Math.abs(a.w - b.w) <= EPS && Math.abs(a.h - b.h) <= EPS;
}
__name(sameRect, "sameRect");
function prune(rects) {
  const keep = [];
  for (let i = 0; i < rects.length; i++) {
    const a = rects[i];
    let contained = false;
    for (let j = 0; j < rects.length; j++) {
      if (i === j) continue;
      const b = rects[j];
      if (a.x >= b.x - EPS && a.y >= b.y - EPS && a.x + a.w <= b.x + b.w + EPS && a.y + a.h <= b.y + b.h + EPS) {
        if (sameRect(a, b)) {
          if (j < i) {
            contained = true;
            break;
          }
        } else {
          contained = true;
          break;
        }
      }
    }
    if (!contained) keep.push(a);
  }
  return keep;
}
__name(prune, "prune");
function nestSheetMaterial(parts, material, kerf, trim) {
  const pieces = explode(parts, material);
  const usableW = material.sheetWidth - 2 * trim;
  const usableL = material.sheetLength - 2 * trim;
  const unplaced = [];
  const fits = /* @__PURE__ */ __name((l, w) => l <= usableL + 1e-6 && w <= usableW + 1e-6, "fits");
  const workable = [];
  for (const p of pieces) {
    const direct = fits(p.length, p.width);
    const rotated = p.canRotate && fits(p.width, p.length);
    if (!direct && !rotated) {
      unplaced.push({
        partId: p.partId,
        name: p.name,
        cabinetName: p.cabinetName,
        w: p.width,
        h: p.length,
        reason: p.canRotate ? `Larger than a usable ${usableL}" x ${usableW}" sheet area` : `Does not fit with grain running along the ${material.sheetLength}" sheet length`
      });
      continue;
    }
    workable.push(p);
  }
  workable.sort((a, b) => {
    const am = Math.max(a.length, a.width);
    const bm = Math.max(b.length, b.width);
    if (Math.abs(am - bm) > 1e-6) return bm - am;
    return b.length * b.width - a.length * a.width;
  });
  const sheets = [];
  const freeBySheet = [];
  const newSheet = /* @__PURE__ */ __name(() => {
    sheets.push({
      index: sheets.length,
      materialId: material.id,
      sheetWidth: material.sheetWidth,
      sheetLength: material.sheetLength,
      usableWidth: usableW,
      usableLength: usableL,
      trim,
      placements: [],
      usedArea: 0,
      yield: 0
    });
    freeBySheet.push([{ x: 0, y: 0, w: usableL, h: usableW }]);
    return sheets.length - 1;
  }, "newSheet");
  for (const piece of workable) {
    const orientations = [];
    if (fits(piece.length, piece.width)) orientations.push({ w: piece.length, h: piece.width, rotated: false });
    if (piece.canRotate && fits(piece.width, piece.length))
      orientations.push({ w: piece.width, h: piece.length, rotated: true });
    let best = null;
    for (let s = 0; s < sheets.length; s++) {
      const free2 = freeBySheet[s];
      for (let r = 0; r < free2.length; r++) {
        const fr2 = free2[r];
        for (const o of orientations) {
          const needW = o.w + kerf;
          const needH = o.h + kerf;
          const okW = o.w <= fr2.w + 1e-6 && (needW <= fr2.w + 1e-6 || Math.abs(o.w - fr2.w) < 1e-6);
          const okH = o.h <= fr2.h + 1e-6 && (needH <= fr2.h + 1e-6 || Math.abs(o.h - fr2.h) < 1e-6);
          if (!okW || !okH) continue;
          const leftW = fr2.w - o.w;
          const leftH = fr2.h - o.h;
          const score = Math.min(leftW, leftH) * 1e3 + Math.max(leftW, leftH);
          if (!best || score < best.score) best = { sheet: s, rect: r, o, score };
        }
      }
      if (best) break;
    }
    if (!best) {
      const s = newSheet();
      const fr2 = freeBySheet[s][0];
      const o = orientations.find((c) => c.w <= fr2.w + 1e-6 && c.h <= fr2.h + 1e-6);
      if (!o) {
        unplaced.push({
          partId: piece.partId,
          name: piece.name,
          cabinetName: piece.cabinetName,
          w: piece.width,
          h: piece.length,
          reason: "Could not be placed on an empty sheet"
        });
        continue;
      }
      best = { sheet: s, rect: 0, o, score: 0 };
    }
    const sheet2 = sheets[best.sheet];
    const free = freeBySheet[best.sheet];
    const fr = free[best.rect];
    sheet2.placements.push({
      partId: piece.partId,
      name: piece.name,
      cabinetName: piece.cabinetName,
      x: fr.x,
      y: fr.y,
      w: best.o.w,
      h: best.o.h,
      rotated: best.o.rotated,
      grainLocked: !piece.canRotate
    });
    sheet2.usedArea += best.o.w * best.o.h;
    const usedW = Math.min(fr.w, best.o.w + kerf);
    const usedH = Math.min(fr.h, best.o.h + kerf);
    free.splice(best.rect, 1, ...splitFree(fr, usedW, usedH));
    freeBySheet[best.sheet] = prune(free);
  }
  const fullArea = material.sheetWidth * material.sheetLength;
  for (const s of sheets) s.yield = s.usedArea / fullArea;
  const totalPartArea = sheets.reduce((a, s) => a + s.usedArea, 0);
  return {
    materialId: material.id,
    materialName: material.name,
    sheets,
    unplaced,
    totalParts: pieces.length,
    totalPartArea,
    averageYield: sheets.length ? totalPartArea / (sheets.length * fullArea) : 0
  };
}
__name(nestSheetMaterial, "nestSheetMaterial");
function planLumber(parts, material, wasteFactor) {
  const rows = parts.map((p) => ({
    name: p.name,
    cabinetName: p.cabinetName,
    length: p.length,
    width: p.width,
    qty: p.qty,
    boardFeet: boardFeet(material.nominalThickness, p.width, p.length, p.qty)
  })).sort((a, b) => b.length - a.length);
  const net = rows.reduce((a, r) => a + r.boardFeet, 0);
  return {
    materialId: material.id,
    materialName: material.name,
    netBoardFeet: net,
    grossBoardFeet: net * (1 + wasteFactor),
    wasteFactor,
    pieces: rows.reduce((a, r) => a + r.qty, 0),
    rows
  };
}
__name(planLumber, "planLumber");
function buildTakeoff(parts, materials, kerf, trim, lumberWaste, edgebandForPart) {
  const byMaterial = /* @__PURE__ */ new Map();
  for (const p of parts) {
    const list = byMaterial.get(p.materialId);
    if (list) list.push(p);
    else byMaterial.set(p.materialId, [p]);
  }
  const sheetResults = [];
  const lumberPlans = [];
  for (const [materialId, group] of byMaterial) {
    const mat = materials.find((m) => m.id === materialId);
    if (!mat) continue;
    if (mat.kind === "sheet") sheetResults.push(nestSheetMaterial(group, mat, kerf, trim));
    else if (mat.kind === "lumber") lumberPlans.push(planLumber(group, mat, lumberWaste));
  }
  const edgebandFeet = /* @__PURE__ */ new Map();
  for (const p of parts) {
    const ebId = edgebandForPart(p);
    if (!ebId) continue;
    const edges = (p.banded.front ? p.width : 0) + (p.banded.back ? p.width : 0) + (p.banded.left ? p.length : 0) + (p.banded.right ? p.length : 0);
    if (edges <= 0) continue;
    const feet = edges * p.qty / 12;
    edgebandFeet.set(ebId, (edgebandFeet.get(ebId) ?? 0) + feet);
  }
  sheetResults.sort((a, b) => b.sheets.length - a.sheets.length);
  lumberPlans.sort((a, b) => b.grossBoardFeet - a.grossBoardFeet);
  return { sheetResults, lumberPlans, edgebandFeet };
}
__name(buildTakeoff, "buildTakeoff");

// src/domain/types.ts
var JOINERY_KEYS = [
  "carcassJoinery",
  "carcassDadoDepth",
  "backStyle",
  "backJoineryDepth",
  "baseTopStyle",
  "stretcherWidth",
  "cornerBlocks",
  "cornerBlockSize",
  "cornerBlockGap"
];

// src/domain/partsGenerator.ts
var BOUGHT_IN = "__bought_in__";
var NONE = { front: false, back: false, left: false, right: false };
var FRONT = { front: true, back: false, left: false, right: false };
var ALL = { front: true, back: true, left: true, right: true };
var partSeq = 0;
var nextId = /* @__PURE__ */ __name(() => `p${(partSeq++).toString(36)}`, "nextId");
function doorNote(spec) {
  const ff = spec.construction === "faceFrame";
  const how = spec.doorMount === "inset" ? "Inset" : ff ? `${formatIn(spec.doorMount === "halfOverlay" ? spec.overlay / 2 : spec.overlay)} overlay` : spec.doorMount === "halfOverlay" ? "Half overlay" : "Full overlay";
  return `${how} on ${ff ? "face frame" : "frameless box"}`;
}
__name(doorNote, "doorNote");
function specFor(cabinet, defaults) {
  const spec = {
    ...defaults,
    construction: cabinet.construction ?? defaults.construction,
    doorMount: cabinet.doorMount ?? defaults.doorMount,
    overlay: cabinet.overlay ?? defaults.overlay,
    frameOverhang: cabinet.frameOverhang ?? defaults.frameOverhang ?? 0,
    cornerBlocks: defaults.cornerBlocks ?? false,
    cornerBlockSize: defaults.cornerBlockSize ?? 4,
    cornerBlockGap: defaults.cornerBlockGap ?? 2
  };
  const own = cabinet.joinery;
  if (own) {
    for (const k of JOINERY_KEYS) {
      if (own[k] !== void 0) spec[k] = own[k];
    }
  }
  return spec;
}
__name(specFor, "specFor");
function cornerBlockShape(spec) {
  const rip = Math.max(1, spec.cornerBlockSize ?? 4);
  const gap = Math.max(0, spec.cornerBlockGap ?? 2);
  const reach = gap + rip * Math.SQRT2;
  return { rip, gap, reach, longEdge: reach * Math.SQRT2, shortEdge: gap * Math.SQRT2 };
}
__name(cornerBlockShape, "cornerBlockShape");
var FRAME_NEIGHBOUR_TOLERANCE = 0.75;
function frameOverhangs(cabinet, spec, project) {
  const none = { left: 0, right: 0 };
  if (spec.construction !== "faceFrame") return none;
  if ((cabinet.corner ?? "none") !== "none") return none;
  if (cabinet.type === "filler") return none;
  const base = spec.frameOverhang ?? 0;
  if (base <= 0) return none;
  const buried = /* @__PURE__ */ __name((side) => {
    if (side === "left" && cabinet.finishedLeft) return false;
    if (side === "right" && cabinet.finishedRight) return false;
    if (!project?.cabinets) return true;
    const n = neighbourOn(cabinet, side, project);
    return !!n && planDepthOf(n) >= planDepthOf(cabinet) - 0.5;
  }, "buried");
  return { left: buried("left") ? base : 0, right: buried("right") ? base : 0 };
}
__name(frameOverhangs, "frameOverhangs");
var planDepthOf = /* @__PURE__ */ __name((c) => c.corner === "diagonal" ? c.width : c.depth, "planDepthOf");
function neighbourOn(cabinet, side, project) {
  const others = project.cabinets;
  if (!others) return void 0;
  const along = cabinet.along ?? cabinet.x;
  const edge = side === "left" ? along : along + cabinet.width;
  const upper = cabinet.type === "wall";
  return others.find((o) => {
    if (o.id === cabinet.id || o.excluded) return false;
    if (o.wallId !== cabinet.wallId) return false;
    if (o.type === "wall" !== upper) return false;
    const oAlong = o.along ?? o.x;
    const oEdge = side === "left" ? oAlong + o.width : oAlong;
    return Math.abs(oEdge - edge) <= FRAME_NEIGHBOUR_TOLERANCE;
  });
}
__name(neighbourOn, "neighbourOn");
var NO_CORNER_ADJACENCY = { left: false, right: false };
function cornerAdjacency(cabinet, spec, project) {
  if (spec.construction !== "frameless") return NO_CORNER_ADJACENCY;
  if ((cabinet.corner ?? "none") !== "none") return NO_CORNER_ADJACENCY;
  if (!project?.cabinets || (spec.cornerFrameWidth ?? 0) <= 0) return NO_CORNER_ADJACENCY;
  const isCorner = /* @__PURE__ */ __name((c) => c?.corner === "diagonal", "isCorner");
  return {
    left: isCorner(neighbourOn(cabinet, "left", project)),
    right: isCorner(neighbourOn(cabinet, "right", project))
  };
}
__name(cornerAdjacency, "cornerAdjacency");
function boxWidth(cabinet, spec, project) {
  const o = frameOverhangs(cabinet, spec, project);
  return cabinet.width - o.left - o.right;
}
__name(boxWidth, "boxWidth");
function cornerFillerAllowance(cabinet, spec) {
  if (cabinet.corner !== "diagonal") return 0;
  if (spec.construction !== "frameless") return 0;
  return 2 * cornerFrameSetback(spec);
}
__name(cornerFillerAllowance, "cornerFillerAllowance");
function cornerFrameSetback(spec) {
  return Math.max(0, (spec.cornerFrameWidth ?? 0) - (spec.cornerFrameOverlay ?? 0));
}
__name(cornerFrameSetback, "cornerFrameSetback");
function frontalWidth(cabinet) {
  if (cabinet.corner === "diagonal") {
    return Math.max(6, (cabinet.width - cabinet.depth) * Math.SQRT2);
  }
  if (cabinet.corner === "blind") {
    return Math.max(6, cabinet.width - (cabinet.blindWidth ?? 24));
  }
  return cabinet.width;
}
__name(frontalWidth, "frontalWidth");
function blindFaceWidth(cabinet) {
  if (cabinet.corner !== "blind") return 0;
  return Math.max(0, cabinet.width - frontalWidth(cabinet));
}
__name(blindFaceWidth, "blindFaceWidth");
var NO_CROWN = { crowned: false, overlap: 0 };
function crownContext(cabinet, project) {
  const crowned = !!project.crown?.enabled && (cabinet.crown ?? (cabinet.type === "wall" || cabinet.type === "tall"));
  return { crowned, overlap: crowned ? project.crown?.overlap ?? 0 : 0 };
}
__name(crownContext, "crownContext");
function computeFaceLayout(cabinet, spec, materials, crown = NO_CROWN, adjacency = NO_CORNER_ADJACENCY) {
  const warnings = [];
  const t = materialThickness(materials, cabinet.boxMaterialId);
  const isBase = cabinet.type !== "wall";
  const kick = isBase ? spec.toeKickHeight : 0;
  const apron = cabinet.sink?.style === "farmhouse" ? cabinet.sink.apronHeight : 0;
  const faceZoneHeight = cabinet.height - kick - apron;
  const drawerRows = cabinet.drawers.length;
  const hasDoors = cabinet.doorCount > 0;
  const rows = drawerRows + (hasDoors ? 1 : 0);
  const gaps = Math.max(0, rows - 1);
  const openings = [];
  if (rows === 0) {
    return { openings, faceZoneHeight, interiorOpeningWidth: cabinet.width - 2 * t, warnings };
  }
  const faceWidth = frontalWidth(cabinet) - cornerFillerAllowance(cabinet, spec);
  if (cabinet.oven) {
    const oven = cabinet.oven;
    const openTop = oven.bottomHeight + oven.openingHeight;
    const below = oven.bottomHeight - kick;
    const above = cabinet.height - openTop;
    const span = spec.construction === "faceFrame" ? faceWidth - 2 * spec.frameStileWidth + 2 * spec.overlay : faceWidth - 2 * spec.revealEdge;
    if (below < 3) {
      warnings.push(
        `${cabinet.name}: the oven opening starts ${snap32(oven.bottomHeight)}" up, leaving no usable height below it. Raise it or drop the drawers.`
      );
    }
    if (above < 0) {
      warnings.push(
        `${cabinet.name}: the oven opening runs past the top of the cabinet. Lower it or make the cabinet taller.`
      );
    }
    if (oven.width > faceWidth - 2 * t) {
      warnings.push(
        `${cabinet.name}: a ${snap32(oven.width)}" opening will not fit between the sides of a ${snap32(cabinet.width)}" cabinet.`
      );
    }
    if (cabinet.drawers.length > 0 && below > 3) {
      const gaps2 = (cabinet.drawers.length - 1) * spec.revealBetween;
      const each = (below - 2 * spec.revealEdge - gaps2) / cabinet.drawers.length;
      let top = oven.bottomHeight - spec.revealEdge;
      cabinet.drawers.forEach((_, i) => {
        openings.push({
          kind: "drawer",
          drawerIndex: i,
          openingWidth: faceWidth - 2 * t,
          openingHeight: each,
          frontWidth: span,
          frontHeight: each,
          frontCount: 1,
          topAt: top
        });
        top -= each + spec.revealBetween;
      });
    }
    if (cabinet.doorCount > 0 && above > 3) {
      const h = above - 2 * spec.revealEdge;
      openings.push({
        kind: "door",
        openingWidth: faceWidth - 2 * t,
        openingHeight: h,
        frontWidth: cabinet.doorCount === 2 ? (span - spec.revealBetween) / 2 : span,
        frontHeight: h,
        frontCount: cabinet.doorCount,
        topAt: cabinet.height - spec.revealEdge
      });
    }
    return { openings, faceZoneHeight, interiorOpeningWidth: faceWidth - 2 * t, warnings };
  }
  if (spec.construction === "faceFrame") {
    const stile = spec.frameStileWidth;
    const rail = spec.frameRailWidth;
    const topRail = crown.crowned ? spec.crownTopRailWidth : rail;
    const openingWidth = faceWidth - 2 * stile;
    const inset2 = spec.doorMount === "inset";
    const ov = inset2 ? -spec.revealEdge : spec.doorMount === "halfOverlay" ? spec.overlay / 2 : spec.overlay;
    const requested = cabinet.drawers.map((d) => Math.max(1, d.frontHeight - 2 * ov));
    const railTotal = topRail + (1 + gaps) * rail;
    let drawerOpenings = requested;
    if (!hasDoors && drawerRows > 0) {
      const available = faceZoneHeight - railTotal;
      const asked = requested.reduce((a, b) => a + b, 0);
      if (asked > 0 && available > 0 && Math.abs(available - asked) > 1 / 32) {
        drawerOpenings = requested.map((o) => o * available / asked);
        warnings.push(
          `${cabinet.name}: drawer fronts re-fitted to the face frame \u2014 its rails take ${snap32(railTotal)}" of the ${snap32(faceZoneHeight)}" face, leaving ${snap32(available)}" of openings.`
        );
      }
    }
    const usedByDrawers2 = drawerOpenings.reduce((a, b) => a + b, 0);
    const doorOpeningHeight = faceZoneHeight - railTotal - usedByDrawers2;
    if (hasDoors && doorOpeningHeight < 4) {
      warnings.push(
        `${cabinet.name}: door opening computes to ${doorOpeningHeight.toFixed(2)}" \u2014 reduce drawer front heights or raise the cabinet.`
      );
    }
    cabinet.drawers.forEach((_, i) => {
      openings.push({
        kind: "drawer",
        drawerIndex: i,
        openingWidth,
        openingHeight: drawerOpenings[i],
        frontWidth: openingWidth + 2 * ov,
        // The front covers its opening plus the overlay, so it follows the
        // re-fitted opening rather than the height asked for the other build.
        frontHeight: drawerOpenings[i] + 2 * ov,
        frontCount: 1
      });
    });
    if (hasDoors) {
      const totalDoorWidth = openingWidth + 2 * ov;
      const frontWidth = cabinet.doorCount === 2 ? (totalDoorWidth - spec.revealBetween) / 2 : totalDoorWidth;
      openings.push({
        kind: "door",
        openingWidth,
        openingHeight: Math.max(1, doorOpeningHeight),
        frontWidth,
        frontHeight: Math.max(1, doorOpeningHeight + 2 * ov),
        frontCount: cabinet.doorCount
      });
    }
    return { openings, faceZoneHeight, interiorOpeningWidth: openingWidth, warnings };
  }
  const inset = spec.doorMount === "inset";
  const boxOpeningWidth = faceWidth - 2 * t;
  const returnStile = cornerFrameSetback(spec);
  const returns = (adjacency.left ? returnStile : 0) + (adjacency.right ? returnStile : 0);
  const spanWidth = (inset ? boxOpeningWidth - 2 * spec.revealEdge : faceWidth - 2 * spec.revealEdge) - returns;
  const crownLap = crown.crowned ? crown.overlap : 0;
  const spanHeight = inset ? faceZoneHeight - 2 * t - 2 * spec.revealEdge - crownLap : faceZoneHeight - 2 * spec.revealEdge - crownLap;
  const usedByDrawers = cabinet.drawers.reduce((a, d) => a + d.frontHeight, 0);
  const doorHeight = spanHeight - usedByDrawers - gaps * spec.revealBetween;
  if (hasDoors && doorHeight < 4) {
    warnings.push(
      `${cabinet.name}: door height computes to ${doorHeight.toFixed(2)}" \u2014 reduce drawer front heights or raise the cabinet.`
    );
  }
  if (!hasDoors && Math.abs(doorHeight) > 0.03 && drawerRows > 0) {
    warnings.push(
      `${cabinet.name}: drawer fronts leave ${doorHeight.toFixed(2)}" of unused face height. Adjust drawer heights to fill the cabinet.`
    );
  }
  cabinet.drawers.forEach((d, i) => {
    openings.push({
      kind: "drawer",
      drawerIndex: i,
      openingWidth: boxOpeningWidth,
      openingHeight: d.frontHeight,
      frontWidth: spanWidth,
      frontHeight: d.frontHeight,
      frontCount: 1
    });
  });
  if (hasDoors) {
    const frontWidth = cabinet.doorCount === 2 ? (spanWidth - spec.revealBetween) / 2 : spanWidth;
    openings.push({
      kind: "door",
      openingWidth: boxOpeningWidth,
      openingHeight: Math.max(1, doorHeight),
      frontWidth,
      frontHeight: Math.max(1, doorHeight),
      frontCount: cabinet.doorCount
    });
  }
  if (cabinet.doorCount === 1 && spanWidth > 24) {
    warnings.push(`${cabinet.name}: a single ${spanWidth.toFixed(1)}" door will sag and swing wide \u2014 use a pair.`);
  }
  return { openings, faceZoneHeight, interiorOpeningWidth: boxOpeningWidth, warnings };
}
__name(computeFaceLayout, "computeFaceLayout");
function panelPieces(style, width, height, spec) {
  if (style === "slab" || style === "beadboard") {
    return [
      {
        name: style === "beadboard" ? "Finished Panel (beadboard)" : "Finished Panel",
        length: height,
        width,
        qty: 1,
        grain: "length",
        notes: style === "beadboard" ? "Beaded face, beads running vertically" : void 0
      }
    ];
  }
  const stile = spec.frameStileWidth;
  const rail = spec.frameRailWidth;
  const raised = style === "raised";
  const groove = spec.panelGroove ?? 3 / 8;
  const float = spec.panelFloat ?? 1 / 8;
  return [
    { name: "Panel Stile", length: height, width: stile, qty: 2, grain: "length" },
    {
      name: "Panel Rail",
      length: width - 2 * stile + 2 * groove,
      width: rail,
      qty: 2,
      grain: "length",
      notes: `Length includes a ${formatFrac(groove)}" tongue at each end`
    },
    {
      name: raised ? "Raised Field" : "Flat Field",
      length: height - 2 * rail + 2 * groove - float,
      width: width - 2 * stile + 2 * groove - float,
      qty: 1,
      grain: "length",
      notes: (raised ? "Raised on all four edges; floats in the groove" : "Floats in the groove \u2014 do not glue") + `. ${formatFrac(float)}" of movement allowed`
    }
  ];
}
__name(panelPieces, "panelPieces");
function grooveSetout(cabinet, spec, materials) {
  if (spec.carcassJoinery !== "dado") return [];
  const t = materialThickness(materials, cabinet.boxMaterialId);
  const depth = spec.carcassDadoDepth ?? 0;
  if (depth <= 0) return [];
  const isWall = cabinet.type === "wall";
  const kick = isWall ? 0 : spec.toeKickHeight;
  const H = cabinet.height;
  const out = [];
  out.push({ label: "Deck", fromBottom: kick, width: t, depth });
  if (cabinet.shelfCount > 0 && !cabinet.adjustableShelves) {
    const interiorBottom = kick + t;
    const span = H - t - interiorBottom;
    const gap = span / (cabinet.shelfCount + 1);
    for (let i = 1; i <= cabinet.shelfCount; i++) {
      out.push({
        label: `Shelf ${i}`,
        fromBottom: interiorBottom + gap * i,
        width: t,
        depth
      });
    }
  }
  if (isWall || spec.baseTopStyle === "full") {
    out.push({ label: "Top", fromBottom: H - t, width: t, depth });
  }
  return out;
}
__name(grooveSetout, "grooveSetout");
function generateCabinetParts(cabinet, project) {
  const spec = specFor(cabinet, project.defaults);
  const mats = project.materials;
  const t = materialThickness(mats, cabinet.boxMaterialId);
  const bt = materialThickness(mats, cabinet.backMaterialId);
  const dbt = materialThickness(mats, cabinet.drawerBoxMaterialId);
  const ft = spec.frameThickness;
  const crown = crownContext(cabinet, project);
  const adjacency = cornerAdjacency(cabinet, spec, project);
  const layout = computeFaceLayout(cabinet, spec, mats, crown, adjacency);
  const warnings = [...layout.warnings];
  const out = [];
  const add = /* @__PURE__ */ __name((p) => {
    if (p.qty <= 0) return;
    if (p.length <= 0 || p.width <= 0) {
      warnings.push(`${cabinet.name}: skipped "${p.name}" \u2014 computed a non-positive size.`);
      return;
    }
    out.push({
      id: nextId(),
      cabinetId: cabinet.id,
      cabinetName: cabinet.name,
      name: p.name,
      category: p.category,
      materialId: p.materialId,
      length: snap32(p.length),
      width: snap32(p.width),
      thickness: p.materialId === cabinet.faceMaterialId && spec.construction === "faceFrame" && p.category.startsWith("faceFrame") ? ft : materialThickness(mats, p.materialId),
      qty: p.qty,
      grain: p.grain,
      banded: p.banded ?? NONE,
      notes: p.notes
    });
  }, "add");
  if (cabinet.type === "filler") {
    add({
      name: "Filler / Scribe",
      category: "filler",
      materialId: cabinet.faceMaterialId,
      length: cabinet.height,
      width: cabinet.width,
      qty: 1,
      grain: "length",
      banded: FRONT,
      notes: "Cut oversize and scribe to the wall on site"
    });
    if (cabinet.width > 6) {
      warnings.push(
        `${cabinet.name}: a ${snap32(cabinet.width)}" filler is wide enough to read as a mistake. Over about 4", widen the cabinets or add another unit instead.`
      );
    }
    return { parts: out, warnings, layout };
  }
  const isWall = cabinet.type === "wall";
  const isBase = !isWall;
  const kick = isBase ? spec.toeKickHeight : 0;
  const frameless = spec.construction === "frameless";
  const corner = cabinet.corner ?? "none";
  const crowned = !!project.crown?.enabled && (cabinet.crown ?? (cabinet.type === "wall" || cabinet.type === "tall"));
  const boxDepth = frameless ? cabinet.depth : cabinet.depth - ft;
  const backAllowance = spec.backStyle === "none" ? 0 : bt;
  const sideDepth = spec.backStyle === "applied" ? boxDepth - bt : boxDepth;
  const bw = boxWidth(cabinet, spec, project);
  const dado = spec.carcassJoinery === "dado" ? spec.carcassDadoDepth ?? 0 : 0;
  const interiorWidth = bw - 2 * t;
  const housedWidth = interiorWidth + 2 * dado;
  const deckDepth = boxDepth - backAllowance;
  const sideBanded = frameless ? FRONT : NONE;
  const toeNote = isBase ? `Toe notch ${spec.toeKickHeight}" H x ${spec.toeKickDepth}" D at front bottom` : void 0;
  const grooves = grooveSetout(cabinet, spec, mats);
  const setoutNote = grooves.length ? `Dados ${formatFrac(grooves[0].width)}" wide x ${formatFrac(grooves[0].depth)}" deep, from bottom edge: ${grooves.map((g) => `${g.label} ${formatFrac(g.fromBottom)}"`).join(", ")}` : void 0;
  if (corner === "diagonal") {
    const legDepth = cabinet.width;
    add({
      name: "Side (wall leg)",
      category: "side",
      materialId: cabinet.boxMaterialId,
      length: cabinet.height,
      width: legDepth - t,
      qty: 2,
      grain: "length",
      banded: sideBanded,
      notes: `${toeNote ?? ""}${toeNote ? ". " : ""}One per wall, mitred to the 45 face`.trim()
    });
    add({
      name: isBase ? "Deck / Bottom (corner)" : "Bottom (corner)",
      category: "bottom",
      materialId: cabinet.boxMaterialId,
      length: cabinet.width - t,
      width: cabinet.width - t,
      qty: 1,
      grain: "length",
      banded: FRONT,
      notes: `Square blank \u2014 cut the front corner at 45 to a ${snap32(frontalWidth(cabinet)).toFixed(2)}" face`
    });
    add({
      name: "Corner Post",
      category: "cornerPost",
      materialId: cabinet.faceMaterialId,
      length: cabinet.height - kick,
      width: 2,
      qty: 2,
      grain: "length",
      notes: "Bevelled to land the 45 degree face on the door opening"
    });
    if (frameless && (spec.cornerFrameWidth ?? 0) > 0) {
      add({
        name: "Corner Frame Stile",
        category: "faceFrameStile",
        materialId: cabinet.faceMaterialId,
        length: cabinet.height - kick,
        width: spec.cornerFrameWidth,
        qty: 2,
        grain: "length",
        banded: FRONT,
        notes: "Mitred into the box side at each end of the 45 face; door lands proud of it"
      });
    }
  } else {
    add({
      name: "Side",
      category: "side",
      materialId: cabinet.boxMaterialId,
      length: cabinet.height,
      width: sideDepth,
      qty: 2,
      grain: "length",
      banded: sideBanded,
      // Setout rides on the side, because that is the part being grooved and
      // the sheet the operator has in front of them when they cut it.
      notes: [toeNote, setoutNote].filter(Boolean).join(". ") || void 0
    });
    add({
      name: isBase ? "Deck / Bottom" : "Bottom",
      category: "bottom",
      materialId: cabinet.boxMaterialId,
      length: housedWidth,
      width: deckDepth,
      qty: 1,
      grain: "length",
      banded: frameless ? FRONT : NONE,
      notes: corner === "blind" ? `Blind corner \u2014 ${snap32(cabinet.blindWidth ?? 24)}" of this runs behind the returning cabinet` : void 0
    });
    if (corner === "blind") {
      add({
        name: "Blind Filler Panel",
        category: "filler",
        materialId: cabinet.faceMaterialId,
        length: cabinet.height - kick,
        width: Math.max(3, (cabinet.blindWidth ?? 24) - sideDepth + 3),
        qty: 1,
        grain: "length",
        banded: FRONT,
        notes: "Closes the dead corner; scribe to the returning run on site"
      });
    }
  }
  if (corner === "diagonal") {
    add({
      name: isBase ? "Top Stretcher (corner)" : "Top (corner)",
      category: isBase ? "stretcher" : "top",
      materialId: cabinet.boxMaterialId,
      length: cabinet.width - t,
      width: isBase ? spec.stretcherWidth : cabinet.width - t,
      qty: 1,
      grain: "length",
      notes: isBase ? "Gusset across the 45 face" : "Square blank, front corner cut at 45"
    });
  } else if (isBase && spec.baseTopStyle === "stretchers") {
    const apronFront = cabinet.sink?.style === "farmhouse";
    add({
      name: "Top Stretcher",
      category: "stretcher",
      materialId: cabinet.boxMaterialId,
      length: interiorWidth,
      width: spec.stretcherWidth,
      qty: apronFront ? 1 : 2,
      grain: "length",
      notes: apronFront ? "Rear only, on edge against the back. The apron takes the front" : "Front one lies flat; rear one stands on edge against the back"
    });
  } else {
    add({
      name: "Top",
      category: "top",
      materialId: cabinet.boxMaterialId,
      length: housedWidth,
      width: deckDepth,
      qty: 1,
      grain: "length",
      banded: frameless ? FRONT : NONE
    });
  }
  if (isWall) {
    add({
      name: "Hanging Nailer",
      category: "nailer",
      materialId: cabinet.boxMaterialId,
      length: interiorWidth,
      width: 3.5,
      qty: 2,
      grain: "length",
      notes: "Top and bottom, behind the back panel"
    });
  }
  if (spec.backStyle !== "none" && corner === "diagonal") {
    add({
      name: "Back (wall leg)",
      category: "back",
      materialId: cabinet.backMaterialId,
      length: isWall ? cabinet.height : cabinet.height - kick,
      width: cabinet.width - t,
      qty: 2,
      grain: "length",
      notes: "One per wall"
    });
  } else if (spec.backStyle !== "none") {
    const joined = spec.backStyle === "rabbeted" || spec.backStyle === "dadoed";
    const backWidth = joined ? interiorWidth + 2 * spec.backJoineryDepth : bw;
    const backHeight = isWall ? joined ? cabinet.height - 2 * t + 2 * spec.backJoineryDepth : cabinet.height : cabinet.height - kick;
    add({
      name: "Back",
      category: "back",
      materialId: cabinet.backMaterialId,
      length: backHeight,
      width: backWidth,
      qty: 1,
      grain: "length",
      notes: spec.backStyle === "applied" ? "Applied to rear edges" : `${spec.backStyle} ${spec.backJoineryDepth}" deep`
    });
  }
  if (spec.cornerBlocks && isBase && corner !== "diagonal") {
    const b = cornerBlockShape(spec);
    const under = isBase && spec.baseTopStyle === "stretchers" ? "stretchers" : "top";
    add({
      name: "Corner Squaring Block",
      category: "cornerBlock",
      materialId: cabinet.boxMaterialId,
      length: b.longEdge,
      width: b.rip,
      qty: 4,
      grain: "length",
      notes: `${formatFrac(b.rip)}" rip, both ends cut 45\xB0 the opposite way to ${formatFrac(snap32(b.longEdge))}" on the long edge. Laid flat across each top corner, ${under === "stretchers" ? "level with the front and rear stretchers" : "under the front and rear edges of the top"}, ${formatFrac(b.gap)}" short of the corner to leave a screw hole`
    });
  }
  if (cabinet.oven) {
    const oven = cabinet.oven;
    add({
      name: "Oven Deck",
      category: "bottom",
      materialId: cabinet.boxMaterialId,
      length: interiorWidth,
      width: Math.min(cabinet.depth - 1, 24),
      qty: 1,
      grain: "length",
      banded: FRONT,
      notes: "Carries the oven \u2014 fasten into both sides"
    });
    add({
      name: "Oven Bearer",
      category: "nailer",
      materialId: cabinet.boxMaterialId,
      length: Math.min(cabinet.depth - 2, 23),
      width: 3,
      qty: 2,
      grain: "length",
      notes: "One each side under the deck; a wall oven is heavy"
    });
    add({
      name: "Oven Header",
      category: "stretcher",
      materialId: cabinet.boxMaterialId,
      length: interiorWidth,
      width: 3.5,
      qty: 1,
      grain: "length",
      notes: `Closes the top of the ${snap32(oven.openingHeight)}" opening`
    });
  }
  if (cabinet.sink?.style === "farmhouse") {
    add({
      name: "Sink Support Ledger",
      category: "nailer",
      materialId: cabinet.boxMaterialId,
      length: deckDepth - 2,
      width: 3.5,
      qty: 2,
      grain: "length",
      notes: "Carries the filled weight of the bowl \u2014 fasten into the sides, not just the deck"
    });
    const sideFill = (interiorWidth - cabinet.sink.width) / 2;
    if (sideFill > 0.25) {
      add({
        name: "Apron Side Filler",
        category: "filler",
        materialId: cabinet.faceMaterialId,
        length: cabinet.sink.apronHeight,
        width: sideFill,
        qty: 2,
        grain: "length",
        banded: ALL,
        notes: "Closes the face beside the sink apron"
      });
    }
    if (cabinet.sink.width > cabinet.width - 2 * t) {
      warnings.push(
        `${cabinet.name}: a ${snap32(cabinet.sink.width)}" farmhouse bowl will not pass between the sides of a ${snap32(cabinet.width)}" cabinet. Widen the cabinet or use a narrower sink.`
      );
    }
  }
  if (cabinet.sink && cabinet.sink.style !== "farmhouse" && cabinet.sink.width > cabinet.width - 2 * t) {
    warnings.push(
      `${cabinet.name}: the ${snap32(cabinet.sink.width)}" bowl is wider than the ${snap32(cabinet.width - 2 * t)}" opening. Widen the cabinet.`
    );
  }
  if (isBase) {
    const kickMaterial = spec.toeKickFinish === "face" ? cabinet.faceMaterialId : cabinet.boxMaterialId;
    const kickNote = spec.toeKickFinish === "face" ? "Matches the door material" : spec.toeKickFinish === "painted" ? "Painted out" : void 0;
    if (corner === "diagonal") {
      add({
        name: "Toe Kick (45 face)",
        category: "toeKick",
        materialId: kickMaterial,
        length: frontalWidth(cabinet),
        width: spec.toeKickHeight,
        qty: 1,
        grain: "length",
        notes: `Mitred both ends at 22.5 degrees to meet the returning kicks${kickNote ? `. ${kickNote}` : ""}`
      });
      add({
        name: "Toe Kick (wall leg)",
        category: "toeKick",
        materialId: kickMaterial,
        length: cabinet.width - cabinet.depth,
        width: spec.toeKickHeight,
        qty: 2,
        grain: "length",
        notes: kickNote
      });
    } else {
      add({
        name: "Toe Kick Face",
        category: "toeKick",
        materialId: kickMaterial,
        // Full box width: the ends land in the notches cut in the sides, so
        // cutting it to the interior width leaves the notch open at each end
        // and a gap at every joint in the run.
        length: bw,
        width: spec.toeKickHeight,
        qty: 1,
        grain: "length",
        notes: `Let into the side notches, ends flush with the sides${kickNote ? `. ${kickNote}` : ""}`
      });
    }
  }
  const panelFace = /* @__PURE__ */ __name((name, style, width, height, qty, note) => {
    for (const piece of panelPieces(style, width, height, spec)) {
      add({
        name: `${name} \u2014 ${piece.name}`,
        category: "finishedPanel",
        materialId: cabinet.faceMaterialId,
        length: piece.length,
        width: piece.width,
        qty: piece.qty * qty,
        grain: piece.grain,
        banded: style === "slab" || style === "beadboard" ? FRONT : NONE,
        notes: piece.notes ? `${note}. ${piece.notes}` : note
      });
    }
  }, "panelFace");
  const panelHeight = cabinet.height - kick;
  if (cabinet.backPanel) {
    panelFace("Back", cabinet.backPanel, bw, panelHeight, 1, "Finished back");
  }
  const returnStiles = (adjacency.left ? 1 : 0) + (adjacency.right ? 1 : 0);
  if (returnStiles > 0) {
    add({
      name: "Corner Return Stile",
      category: "faceFrameStile",
      materialId: cabinet.faceMaterialId,
      length: cabinet.height - kick,
      width: spec.cornerFrameWidth,
      qty: returnStiles,
      grain: "length",
      banded: FRONT,
      notes: "Closes the end against the corner cabinet so both doors clear"
    });
  }
  const appliedEnds = (cabinet.finishedLeft ? 1 : 0) + (cabinet.finishedRight ? 1 : 0);
  const endStyle = cabinet.endPanelStyle ?? "slab";
  if (appliedEnds > 0 && endStyle !== "slab") {
    panelFace("End", endStyle, cabinet.depth, panelHeight, appliedEnds, "Applied end panel");
  }
  if (cabinet.shelfCount > 0) {
    if (corner === "diagonal") {
      add({
        name: cabinet.adjustableShelves ? "Adjustable Shelf (corner)" : "Fixed Shelf (corner)",
        category: "shelf",
        materialId: cabinet.boxMaterialId,
        length: cabinet.width - t - spec.shelfSideClearance,
        width: cabinet.width - t - spec.shelfSideClearance,
        qty: cabinet.shelfCount,
        grain: "length",
        banded: FRONT,
        notes: "Square blank, front corner cut at 45 to match the deck"
      });
    } else {
      add({
        name: cabinet.adjustableShelves ? "Adjustable Shelf" : "Fixed Shelf",
        category: "shelf",
        materialId: cabinet.boxMaterialId,
        // An adjustable shelf sits on pins and wants clearance; a fixed one is
        // housed in the sides, so it takes the dado allowance instead.
        length: cabinet.adjustableShelves ? interiorWidth - spec.shelfSideClearance : housedWidth,
        width: deckDepth - spec.shelfSetback,
        qty: cabinet.shelfCount,
        grain: "length",
        banded: FRONT,
        notes: corner === "blind" ? "Reaches into the blind section; a pull-out is the usual alternative" : void 0
      });
    }
  }
  if (!frameless) {
    const stileLength = cabinet.height - kick;
    const blindW = blindFaceWidth(cabinet);
    const stile = spec.frameStileWidth;
    const midRailLength = frontalWidth(cabinet) - 2 * stile;
    const railLength = blindW > 0 ? cabinet.width - 2 * stile : midRailLength;
    const midRails = Math.max(0, layout.openings.length - 1);
    add({
      name: "Face Frame Stile",
      category: "faceFrameStile",
      materialId: cabinet.faceMaterialId,
      length: stileLength,
      width: stile,
      qty: 2,
      grain: "length"
    });
    const topRailWidth = crowned ? spec.crownTopRailWidth : spec.frameRailWidth;
    add({
      name: crowned ? "Face Frame Top Rail (crown)" : "Face Frame Rail",
      category: "faceFrameRail",
      materialId: cabinet.faceMaterialId,
      length: railLength,
      width: topRailWidth,
      qty: 1,
      grain: "length",
      notes: crowned ? "Wider so the crown has something to fasten into" : void 0
    });
    if (blindW > 0) {
      add({
        name: "Face Frame Rail",
        category: "faceFrameRail",
        materialId: cabinet.faceMaterialId,
        length: railLength,
        width: spec.frameRailWidth,
        qty: 1,
        grain: "length",
        notes: "Bottom rail, full width"
      });
      if (midRails > 0) {
        add({
          name: "Face Frame Rail",
          category: "faceFrameRail",
          materialId: cabinet.faceMaterialId,
          length: midRailLength,
          width: spec.frameRailWidth,
          qty: midRails,
          grain: "length",
          notes: "Across the opening only, mullion to stile"
        });
      }
      const openHeight = layout.openings.reduce((sum, o) => sum + o.openingHeight, 0) + midRails * spec.frameRailWidth;
      add({
        name: "Blind Mullion",
        category: "faceFrameMullion",
        materialId: cabinet.faceMaterialId,
        length: openHeight,
        width: stile,
        qty: 1,
        grain: "length",
        notes: `Between the rails, ${snap32(blindW)}" from the ${cabinet.blindSide === "right" ? "right" : "left"} end: the edge of the opening`
      });
      if (blindW - stile > 0.5) {
        add({
          name: "Blind Panel",
          category: "filler",
          materialId: cabinet.faceMaterialId,
          length: openHeight,
          width: blindW - stile,
          qty: 1,
          grain: "length",
          notes: "Closes the frame over the blind part, stile to mullion"
        });
      }
    } else {
      add({
        name: "Face Frame Rail",
        category: "faceFrameRail",
        materialId: cabinet.faceMaterialId,
        length: railLength,
        width: spec.frameRailWidth,
        qty: midRails + 1,
        grain: "length"
      });
    }
    if (cabinet.doorCount === 2 && spec.doorMount === "inset") {
      const doorOpening = layout.openings.find((o) => o.kind === "door");
      if (doorOpening) {
        add({
          name: "Center Mullion",
          category: "faceFrameMullion",
          materialId: cabinet.faceMaterialId,
          length: doorOpening.openingHeight,
          width: spec.frameStileWidth,
          qty: 1,
          grain: "length",
          notes: "Inset door pair divider"
        });
      }
    }
  }
  if (frameless && corner === "blind" && layout.openings.length > 0) {
    const blindW = blindFaceWidth(cabinet);
    const stack = layout.openings.reduce((sum, o) => sum + o.frontHeight, 0) + (layout.openings.length - 1) * spec.revealBetween;
    const width = blindW - spec.revealBetween;
    if (width > 0.5) {
      add({
        name: "Blind Panel",
        category: "filler",
        materialId: cabinet.faceMaterialId,
        length: stack,
        width,
        qty: 1,
        grain: "length",
        banded: ALL,
        notes: "Fixed over the blind part of the face, level with the fronts"
      });
    }
  }
  for (const op of layout.openings) {
    if (op.kind === "door") {
      add({
        name: "Door",
        category: "door",
        materialId: cabinet.faceMaterialId,
        length: op.frontHeight,
        width: op.frontWidth,
        qty: op.frontCount,
        grain: "length",
        banded: ALL,
        notes: doorNote(spec)
      });
    } else {
      const idx = op.drawerIndex ?? 0;
      const isFalse = !!cabinet.drawers[idx]?.falseFront;
      add({
        name: isFalse ? `False Front ${idx + 1}` : `Drawer Front ${idx + 1}`,
        category: "drawerFront",
        materialId: cabinet.faceMaterialId,
        length: op.frontHeight,
        width: op.frontWidth,
        qty: 1,
        grain: "length",
        banded: ALL,
        notes: isFalse ? "Fixed panel \u2014 no drawer box behind it" : void 0
      });
    }
  }
  const bottomMaterialId = cabinet.drawerBottomMaterialId ?? project.defaultDrawerBottomMaterialId ?? "bb-14";
  const bottomThickness = materialThickness(mats, bottomMaterialId);
  const bottomGroove = spec.drawerBottomGroove ?? 0.25;
  const boxOuterWidth = (frameless ? interiorWidth : layout.interiorOpeningWidth) - 2 * spec.drawerSlideClearance;
  const boxDepthInside = cabinet.depth - spec.drawerBoxDepthReduction;
  const fittedFront = /* @__PURE__ */ new Map();
  const fittedOpening = /* @__PURE__ */ new Map();
  for (const op of layout.openings) {
    if (op.kind === "drawer" && op.drawerIndex !== void 0) {
      fittedFront.set(op.drawerIndex, op.frontHeight);
      fittedOpening.set(op.drawerIndex, op.openingHeight);
    }
  }
  cabinet.drawers.forEach((d, i) => {
    if (d.falseFront) return;
    const constrained = spec.construction === "faceFrame" ? fittedOpening.get(i) ?? d.frontHeight : fittedFront.get(i) ?? d.frontHeight;
    const boxHeight = d.boxHeightOverride ?? Math.max(2.5, constrained - spec.drawerBoxHeightReduction);
    if (boxOuterWidth <= 0 || boxDepthInside <= 0) {
      warnings.push(`${cabinet.name}: drawer ${i + 1} box does not fit \u2014 check width and depth.`);
      return;
    }
    add({
      name: `Drawer ${i + 1} Box Side`,
      category: "drawerBoxSide",
      materialId: cabinet.drawerBoxMaterialId,
      length: boxDepthInside,
      width: boxHeight,
      qty: 2,
      grain: "length",
      banded: FRONT
    });
    add({
      name: `Drawer ${i + 1} Box Front/Back`,
      category: "drawerBoxFrontBack",
      materialId: cabinet.drawerBoxMaterialId,
      length: boxOuterWidth - 2 * dbt,
      width: boxHeight,
      qty: 2,
      grain: "length",
      banded: FRONT
    });
    add({
      name: `Drawer ${i + 1} Bottom`,
      category: "drawerBottom",
      materialId: bottomMaterialId,
      length: boxOuterWidth - 2 * dbt + 2 * bottomGroove,
      width: boxDepthInside - 2 * dbt + 2 * bottomGroove,
      qty: 1,
      grain: "none",
      notes: `${formatFrac(bottomThickness)}" panel in a ${formatFrac(bottomGroove)}"-deep groove all round`
    });
  });
  if (corner === "diagonal" && cabinet.width - cabinet.depth < 8) {
    warnings.push(
      `${cabinet.name}: a ${cabinet.width}" diagonal corner against ${cabinet.depth}" deep runs leaves only a ${frontalWidth(cabinet).toFixed(1)}" door. Widen it \u2014 36" is standard for a 24" base run.`
    );
  }
  if (corner === "blind" && frontalWidth(cabinet) < 12) {
    warnings.push(
      `${cabinet.name}: the blind section leaves a ${frontalWidth(cabinet).toFixed(1)}" opening, too narrow to reach through.`
    );
  }
  if (corner === "diagonal" && frameless && spec.cornerFillerWidth <= 0) {
    warnings.push(
      `${cabinet.name}: a frameless corner with no filler will jam its door against the neighbouring door. Set a corner filler under Settings \u2192 Construction.`
    );
  }
  if (bw <= 2 * t) warnings.push(`${cabinet.name}: width is smaller than two side panels.`);
  if (isBase && cabinet.height <= spec.toeKickHeight + 6)
    warnings.push(`${cabinet.name}: height leaves no usable box above the toe kick.`);
  if (cabinet.depth <= spec.toeKickDepth + 4)
    warnings.push(`${cabinet.name}: depth is too shallow for the toe kick setback.`);
  return { parts: out, warnings, layout };
}
__name(generateCabinetParts, "generateCabinetParts");
function crownRunLength(cabinet, all) {
  const topOf = /* @__PURE__ */ __name((c) => (c.mountHeight ?? (c.type === "wall" ? 54 : 0)) + c.height, "topOf");
  const myTop = topOf(cabinet);
  const runOf = /* @__PURE__ */ __name((c) => c.along ?? c.x, "runOf");
  const sameRun = all.filter(
    (c) => c.id !== cabinet.id && !c.excluded && Math.abs(topOf(c) - myTop) < 0.5 && c.wallId === cabinet.wallId
  );
  const mine = runOf(cabinet);
  const touchesLeft = sameRun.some((c) => Math.abs(runOf(c) + c.width - mine) < 0.5);
  const touchesRight = sameRun.some((c) => Math.abs(mine + cabinet.width - runOf(c)) < 0.5);
  let run = frontalWidth(cabinet);
  if (!touchesLeft) run += cabinet.depth;
  if (!touchesRight) run += cabinet.depth;
  return run;
}
__name(crownRunLength, "crownRunLength");
function generateBarTopParts(bar, project) {
  const spec = project.defaults;
  const out = [];
  const warnings = [];
  const faceMaterial = bar.panelMaterialId ?? project.defaultFaceMaterialId;
  const shopBuilt = (bar.panelStyle ?? "slab") !== "none";
  const add = /* @__PURE__ */ __name((p) => {
    if (p.qty <= 0) return;
    if (p.length <= 0 || p.width <= 0) {
      warnings.push(`${bar.name}: skipped "${p.name}" \u2014 computed a non-positive size.`);
      return;
    }
    out.push({
      id: nextId(),
      cabinetId: bar.id,
      cabinetName: bar.name,
      name: p.name,
      category: p.category,
      materialId: p.materialId,
      length: snap32(p.length),
      width: snap32(p.width),
      thickness: materialThickness(project.materials, p.materialId),
      qty: p.qty,
      grain: p.grain,
      banded: p.banded ?? NONE,
      notes: p.notes
    });
  }, "add");
  if (shopBuilt) {
    add({
      name: "Bar Wall Substrate",
      category: "barTop",
      materialId: project.defaultBoxMaterialId,
      length: bar.length,
      width: bar.wallHeight,
      qty: 1,
      grain: "length",
      notes: "Skin for the pony wall; the finished panel lands on this"
    });
    for (const piece of panelPieces(bar.panelStyle, bar.length, bar.wallHeight, spec)) {
      add({
        name: `Bar Wall \u2014 ${piece.name}`,
        category: "finishedPanel",
        materialId: faceMaterial,
        length: piece.length,
        width: piece.width,
        qty: piece.qty,
        grain: piece.grain,
        banded: NONE,
        notes: piece.notes ? `Seating side. ${piece.notes}` : "Seating side"
      });
    }
  }
  if (bar.wallHeight <= 36) {
    warnings.push(
      `${bar.name}: at ${snap32(bar.wallHeight)}" the wall is no taller than the counter behind it. A raised bar normally frames to 42".`
    );
  }
  if (bar.overhangFront < 10) {
    warnings.push(
      `${bar.name}: ${snap32(bar.overhangFront)}" of knee room is tight for seating \u2014 12" is the usual minimum, 15" is comfortable.`
    );
  }
  return { parts: out, warnings };
}
__name(generateBarTopParts, "generateBarTopParts");
function generateProjectParts(project) {
  partSeq = 0;
  const parts = [];
  const warnings = [];
  const byCabinet = /* @__PURE__ */ new Map();
  for (const cab of project.cabinets) {
    if (cab.excluded) continue;
    const res = generateCabinetParts(cab, project);
    byCabinet.set(cab.id, res);
    parts.push(...res.parts);
    warnings.push(...res.warnings);
  }
  for (const bar of project.barTops ?? []) {
    if (bar.excluded) continue;
    const res = generateBarTopParts(bar, project);
    parts.push(...res.parts);
    warnings.push(...res.warnings);
  }
  const active = project.cabinets.filter((c) => !c.excluded);
  const crown = project.crown;
  if (crown?.enabled) {
    for (const cab of active) {
      const wants = cab.crown ?? (cab.type === "wall" || cab.type === "tall");
      if (!wants) continue;
      const run = crownRunLength(cab, active) * (1 + crown.wasteFactor);
      parts.push({
        id: nextId(),
        cabinetId: cab.id,
        cabinetName: cab.name,
        name: crown.name,
        category: "crown",
        materialId: crown.millInShop ? crown.materialId : BOUGHT_IN,
        length: snap32(run),
        width: crown.height,
        thickness: crown.projection,
        qty: 1,
        grain: "length",
        banded: NONE,
        notes: crown.millInShop ? `Milled in shop. Includes ${(crown.wasteFactor * 100).toFixed(0)}% for mitres` : `Bought in. Includes ${(crown.wasteFactor * 100).toFixed(0)}% for mitres`
      });
    }
  }
  const rail = project.lightRail;
  if (rail?.enabled) {
    for (const cab of active.filter((c) => c.type === "wall")) {
      parts.push({
        id: nextId(),
        cabinetId: cab.id,
        cabinetName: cab.name,
        name: "Light Rail",
        category: "lightRail",
        materialId: BOUGHT_IN,
        length: snap32(frontalWidth(cab) * 1.1),
        width: rail.height,
        thickness: rail.projection,
        qty: 1,
        grain: "length",
        notes: "Under the wall cabinets, hides the task lighting",
        banded: NONE
      });
    }
  }
  for (const app of project.appliances ?? []) {
    if (!app.panelReady) continue;
    const count = app.panelCount ?? 1;
    const panelWidth = app.width / count;
    parts.push({
      id: nextId(),
      cabinetId: app.id,
      cabinetName: app.name,
      name: "Appliance Panel",
      category: "appliancePanel",
      materialId: project.defaultFaceMaterialId,
      length: snap32(app.height),
      width: snap32(panelWidth),
      thickness: 0.75,
      qty: count,
      grain: "length",
      banded: ALL,
      notes: `${app.name} \u2014 confirm the manufacturer's panel spec before cutting`
    });
  }
  return { parts, warnings, byCabinet };
}
__name(generateProjectParts, "generateProjectParts");
function rollupCutList(parts) {
  const map = /* @__PURE__ */ new Map();
  for (const p of parts) {
    const key = [
      p.materialId,
      p.name,
      p.length.toFixed(4),
      p.width.toFixed(4),
      p.grain,
      p.notes ?? ""
    ].join("|");
    const existing = map.get(key);
    if (existing) {
      existing.qty += p.qty;
      if (!existing.cabinets.includes(p.cabinetName)) existing.cabinets.push(p.cabinetName);
    } else {
      map.set(key, {
        key,
        materialId: p.materialId,
        name: p.name,
        category: p.category,
        length: p.length,
        width: p.width,
        thickness: p.thickness,
        grain: p.grain,
        qty: p.qty,
        cabinets: [p.cabinetName],
        banded: p.banded,
        notes: p.notes
      });
    }
  }
  return [...map.values()].sort(
    (a, b) => a.materialId.localeCompare(b.materialId) || b.length * b.width - a.length * a.width
  );
}
__name(rollupCutList, "rollupCutList");

// src/domain/estimate.ts
function hingesForDoor(heightIn) {
  if (heightIn <= 40) return 2;
  if (heightIn <= 60) return 3;
  if (heightIn <= 80) return 4;
  return 5;
}
__name(hingesForDoor, "hingesForDoor");
function addTo(map, key, n) {
  map.set(key, (map.get(key) ?? 0) + n);
}
__name(addTo, "addTo");
function computeFinishSqFt(project, parts) {
  let area = 0;
  const boxMat = project.materials.find((m) => m.id === project.defaultBoxMaterialId);
  const interiorPrefinished = isSheet(boxMat) && (boxMat.finishGrade === "prefinished" || boxMat.finishGrade === "melamine");
  for (const p of parts) {
    const face = sqFt(p.length, p.width) * p.qty;
    switch (p.category) {
      // Both faces of every door and drawer front get coated.
      case "door":
      case "drawerFront":
        area += face * 2;
        break;
      case "faceFrameStile":
      case "faceFrameRail":
      case "faceFrameMullion":
      case "toeKick":
      case "cornerPost":
      case "filler":
      case "lightRail":
        area += face;
        break;
      // Crown is measured as run length, so its finished area is the profile
      // girth (roughly face height plus projection) times the run.
      case "crown":
        area += p.length * (p.width + p.thickness) / 144 * p.qty;
        break;
      // Panels show one face; the back is against the appliance.
      case "appliancePanel":
        area += face;
        break;
      case "side":
      case "bottom":
      case "top":
      case "shelf":
      case "back":
      case "stretcher":
        if (!interiorPrefinished) area += face;
        break;
      default:
        break;
    }
  }
  for (const cab of project.cabinets) {
    if (cab.excluded) continue;
    const ends = (cab.finishedLeft ? 1 : 0) + (cab.finishedRight ? 1 : 0);
    if (ends && interiorPrefinished) area += ends * sqFt(cab.height, cab.depth);
  }
  return area;
}
__name(computeFinishSqFt, "computeFinishSqFt");
function computeEstimate(project) {
  const { parts, warnings } = generateProjectParts(project);
  const { pricing, labor, materials, hardware } = project;
  const cabinetById = new Map(project.cabinets.map((c) => [c.id, c]));
  const takeoff = buildTakeoff(
    parts,
    materials,
    project.defaults.kerf,
    project.defaults.sheetTrim,
    pricing.lumberWasteFactor,
    (part) => {
      const cab = cabinetById.get(part.cabinetId);
      const anyBanded = part.banded.front || part.banded.back || part.banded.left || part.banded.right;
      if (!anyBanded) return void 0;
      const mat = materials.find((m) => m.id === part.materialId);
      if (!isSheet(mat)) return void 0;
      return cab?.edgebandId ?? project.defaultEdgebandId;
    }
  );
  const sheetLines = [];
  for (const res of takeoff.sheetResults) {
    const mat = materials.find((m) => m.id === res.materialId);
    if (!isSheet(mat)) continue;
    const nested = res.sheets.length;
    const purchase = Math.ceil(nested * (1 + pricing.sheetWasteFactor));
    sheetLines.push({
      label: mat.name,
      detail: `${nested} sheet${nested === 1 ? "" : "s"} nested at ${(res.averageYield * 100).toFixed(0)}% yield, +${(pricing.sheetWasteFactor * 100).toFixed(0)}% waste allowance`,
      qty: purchase,
      unit: "sheet",
      unitCost: mat.costPerSheet,
      amount: purchase * mat.costPerSheet
    });
  }
  const lumberLines = [];
  for (const plan of takeoff.lumberPlans) {
    const mat = materials.find((m) => m.id === plan.materialId);
    if (!isLumber(mat)) continue;
    lumberLines.push({
      label: mat.name,
      detail: `${plan.netBoardFeet.toFixed(1)} bd ft net, +${(plan.wasteFactor * 100).toFixed(0)}% for defect and ripping loss`,
      qty: Math.ceil(plan.grossBoardFeet * 10) / 10,
      unit: "bd ft",
      unitCost: mat.costPerBoardFoot,
      amount: plan.grossBoardFeet * mat.costPerBoardFoot
    });
  }
  const trimLines = [];
  const trimGroups = /* @__PURE__ */ new Map();
  for (const p of parts) {
    if (p.materialId !== BOUGHT_IN) continue;
    const rate = p.category === "crown" ? project.crown.costPerLinearFoot : project.lightRail.costPerLinearFoot;
    const key = p.name;
    const g = trimGroups.get(key) ?? { feet: 0, rate, label: p.name };
    g.feet += p.length * p.qty / 12;
    trimGroups.set(key, g);
  }
  for (const [, g] of trimGroups) {
    const feet = Math.ceil(g.feet);
    trimLines.push({
      label: g.label,
      detail: `${feet} lin ft including mitre waste, bought in`,
      qty: feet,
      unit: "lin ft",
      unitCost: g.rate,
      amount: feet * g.rate
    });
  }
  const edgebandLines = [];
  for (const [ebId, feet] of takeoff.edgebandFeet) {
    const mat = materials.find((m) => m.id === ebId);
    if (!mat || mat.kind !== "edgeband") continue;
    const withWaste = feet * 1.1;
    edgebandLines.push({
      label: mat.name,
      detail: `${feet.toFixed(0)} lin ft of banded edges, +10% waste`,
      qty: Math.ceil(withWaste),
      unit: "lin ft",
      unitCost: mat.costPerLinearFoot,
      amount: Math.ceil(withWaste) * mat.costPerLinearFoot
    });
  }
  const hwQty = /* @__PURE__ */ new Map();
  for (const cab of project.cabinets) {
    if (cab.excluded) continue;
    const spec = specFor(cab, project.defaults);
    const cabParts = parts.filter((p) => p.cabinetId === cab.id);
    const doors = cabParts.filter((p) => p.category === "door");
    for (const d of doors) {
      const hingeId = cab.hingeId ?? (spec.doorMount === "inset" ? "hw-hinge-inset" : "hw-hinge-softclose");
      addTo(hwQty, hingeId, hingesForDoor(d.length) * d.qty);
    }
    for (const dr of cab.drawers) {
      if (dr.falseFront) continue;
      addTo(hwQty, dr.slideId ?? "hw-slide-undermount", 1);
    }
    if (cab.pullId) {
      const doorPulls = doors.reduce((a, d) => a + d.qty, 0);
      let drawerPulls = 0;
      for (const p of cabParts.filter((x) => x.category === "drawerFront")) {
        drawerPulls += p.width > 24 ? 2 * p.qty : p.qty;
      }
      addTo(hwQty, cab.pullId, doorPulls + drawerPulls);
    }
    if (cab.adjustableShelves && cab.shelfCount > 0) addTo(hwQty, "hw-shelfpin", cab.shelfCount * 4);
    addTo(hwQty, "hw-screws", 1);
    if (cab.corner === "diagonal" && cab.type !== "wall") addTo(hwQty, "hw-lazy-susan", 1);
    if (cab.corner === "blind" && cab.type !== "wall") addTo(hwQty, "hw-blind-pullout", 1);
  }
  const hardwareCounts = [];
  for (const [id, qty] of hwQty) {
    const item = hardware.find((h) => h.id === id);
    if (!item) continue;
    hardwareCounts.push({ item, qty, amount: qty * item.cost });
  }
  hardwareCounts.sort((a, b) => b.amount - a.amount);
  const finishSqFt = computeFinishSqFt(project, parts);
  const finish = project.finishes.find((f) => f.id === project.selectedFinishId);
  const finishLine = {
    label: finish?.name ?? "Finish",
    detail: `${finishSqFt.toFixed(0)} sq ft of finished surface`,
    qty: Math.round(finishSqFt),
    unit: "sq ft",
    unitCost: finish?.costPerSqFt ?? 0,
    amount: finishSqFt * (finish?.costPerSqFt ?? 0)
  };
  const materialsBeforeConsumables = sheetLines.reduce((a, l) => a + l.amount, 0) + lumberLines.reduce((a, l) => a + l.amount, 0) + trimLines.reduce((a, l) => a + l.amount, 0) + edgebandLines.reduce((a, l) => a + l.amount, 0) + hardwareCounts.reduce((a, h) => a + h.amount, 0) + finishLine.amount;
  const consumablesLine = {
    label: "Consumables",
    detail: `Glue, fasteners, abrasives, spray supplies \u2014 ${(pricing.consumablesPct * 100).toFixed(0)}% of material`,
    amount: materialsBeforeConsumables * pricing.consumablesPct
  };
  const materialSubtotal = materialsBeforeConsumables + consumablesLine.amount;
  let buildHours = 0;
  let faceFrameCount = 0;
  for (const cab of project.cabinets) {
    if (cab.excluded) continue;
    if (cab.type === "filler") {
      buildHours += 0.35;
      continue;
    }
    const spec = specFor(cab, project.defaults);
    buildHours += cab.type === "wall" ? labor.hoursPerWallCabinet : cab.type === "tall" ? labor.hoursPerTallCabinet : labor.hoursPerBaseCabinet;
    buildHours += cab.doorCount * labor.hoursPerDoor;
    const realDrawers = cab.drawers.filter((d) => !d.falseFront).length;
    const falseFronts = cab.drawers.length - realDrawers;
    buildHours += realDrawers * labor.hoursPerDrawer + falseFronts * labor.hoursPerDoor;
    buildHours += ((cab.finishedLeft ? 1 : 0) + (cab.finishedRight ? 1 : 0)) * labor.hoursPerFinishedEnd;
    if (spec.construction === "faceFrame") {
      buildHours += labor.hoursPerFaceFrame;
      faceFrameCount++;
    }
    if (cab.corner && cab.corner !== "none") buildHours += labor.hoursPerCornerCabinet;
  }
  const crownFeet = parts.filter((p) => p.category === "crown").reduce((a, p) => a + p.length * p.qty / 12, 0);
  const panelCount = parts.filter((p) => p.category === "appliancePanel").reduce((a, p) => a + p.qty, 0);
  buildHours += crownFeet * labor.hoursPerCrownFoot;
  buildHours += panelCount * labor.hoursPerAppliancePanel;
  const shopBuiltBarFeet = (project.barTops ?? []).filter((b) => !b.excluded && (b.panelStyle ?? "slab") !== "none").reduce((a, b) => a + b.length / 12, 0);
  buildHours += shopBuiltBarFeet * (labor.hoursPerBarWallFoot ?? 0);
  const activeCabinets = project.cabinets.filter((c) => !c.excluded);
  const finishHours = finishSqFt * labor.finishHoursPerSqFt;
  const installHours = activeCabinets.length * labor.hoursPerCabinetInstall;
  const designHours = activeCabinets.length ? labor.designHoursFlat + activeCabinets.length * labor.designHoursPerCabinet : 0;
  const laborLines = [
    {
      label: "Shop build",
      detail: `${activeCabinets.length} cabinets${faceFrameCount ? `, ${faceFrameCount} face-framed` : ""}`,
      qty: Math.round(buildHours * 10) / 10,
      unit: "hr",
      unitCost: labor.shopRatePerHour,
      amount: buildHours * labor.shopRatePerHour
    },
    {
      label: "Finishing",
      detail: `${finishSqFt.toFixed(0)} sq ft at ${labor.finishHoursPerSqFt} hr/sq ft`,
      qty: Math.round(finishHours * 10) / 10,
      unit: "hr",
      unitCost: labor.shopRatePerHour,
      amount: finishHours * labor.shopRatePerHour
    },
    {
      label: "Installation",
      qty: Math.round(installHours * 10) / 10,
      unit: "hr",
      unitCost: labor.installRatePerHour,
      amount: installHours * labor.installRatePerHour
    },
    {
      label: "Design and shop drawings",
      qty: Math.round(designHours * 10) / 10,
      unit: "hr",
      unitCost: labor.designRatePerHour,
      amount: designHours * labor.designRatePerHour
    }
  ];
  const laborSubtotal = laborLines.reduce((a, l) => a + l.amount, 0);
  const laborHours = {
    build: buildHours,
    finish: finishHours,
    install: installHours,
    design: designHours,
    total: buildHours + finishHours + installHours + designHours
  };
  const directCost = materialSubtotal + laborSubtotal;
  const overhead = directCost * pricing.overheadPct;
  const contingency = (directCost + overhead) * pricing.contingencyPct;
  const totalCost = directCost + overhead + contingency;
  const margin = Math.min(0.95, Math.max(0, pricing.targetMarginPct));
  const cabinetryPrice = margin >= 1 ? totalCost : totalCost / (1 - margin);
  const extrasCost = project.extras.reduce((a, e) => a + e.qty * e.unitCost, 0);
  const extrasPrice = project.extras.reduce((a, e) => {
    const base = e.qty * e.unitCost;
    if (e.passThrough) return a + base * (1 + (e.markupPct ?? 0.1));
    return a + base / (1 - margin);
  }, 0);
  const delivery = pricing.deliveryFlat;
  const subtotalBeforeTax = cabinetryPrice + extrasPrice + delivery;
  const laborShareOfPrice = subtotalBeforeTax > 0 ? laborSubtotal / Math.max(totalCost, 1e-9) * cabinetryPrice : 0;
  const taxableBase = pricing.taxLabor ? subtotalBeforeTax : Math.max(0, subtotalBeforeTax - laborShareOfPrice);
  const tax = taxableBase * pricing.salesTaxPct;
  const clientTotal = subtotalBeforeTax + tax;
  const grossProfit = cabinetryPrice + extrasPrice - totalCost - extrasCost;
  const effectiveMarginPct = subtotalBeforeTax > 0 ? grossProfit / (cabinetryPrice + extrasPrice) : 0;
  const cabHours = activeCabinets.map((cab) => {
    if (cab.type === "filler") return { cab, h: 0.35 };
    const spec = specFor(cab, project.defaults);
    let h = cab.type === "wall" ? labor.hoursPerWallCabinet : cab.type === "tall" ? labor.hoursPerTallCabinet : labor.hoursPerBaseCabinet;
    const real = cab.drawers.filter((x) => !x.falseFront).length;
    h += cab.doorCount * labor.hoursPerDoor + real * labor.hoursPerDrawer + (cab.drawers.length - real) * labor.hoursPerDoor;
    if (spec.construction === "faceFrame") h += labor.hoursPerFaceFrame;
    if (cab.corner && cab.corner !== "none") h += labor.hoursPerCornerCabinet;
    return { cab, h };
  });
  const totalCabHours = cabHours.reduce((a, c) => a + c.h, 0) || 1;
  const perCabinet = cabHours.map(({ cab, h }) => ({
    cabinetId: cab.id,
    name: cab.name,
    cost: h / totalCabHours * totalCost,
    price: h / totalCabHours * cabinetryPrice
  }));
  return {
    parts,
    takeoff,
    warnings,
    sheetLines,
    lumberLines,
    trimLines,
    edgebandLines,
    hardwareCounts,
    finishLine,
    consumablesLine,
    materialSubtotal,
    laborLines,
    laborHours,
    laborSubtotal,
    directCost,
    overhead,
    contingency,
    totalCost,
    cabinetryPrice,
    extrasPrice,
    extrasCost,
    delivery,
    subtotalBeforeTax,
    tax,
    clientTotal,
    grossProfit,
    effectiveMarginPct,
    deposit: clientTotal * pricing.depositPct,
    balance: clientTotal * (1 - pricing.depositPct),
    finishSqFt,
    perCabinet
  };
}
__name(computeEstimate, "computeEstimate");

// src/domain/dxf.ts
var DXF_LAYERS = {
  /** Raw sheet outline. Reference only. */
  sheet: "SHEET",
  /** Edge-trim boundary: the usable area inside the trim allowance. */
  trim: "TRIM",
  /** Part outlines. The cut contours. */
  parts: "PARTS",
  /** Part names and sizes. Not for cutting. */
  labels: "LABELS",
  /** Grain direction arrow. Not for cutting. */
  grain: "GRAIN"
};
var LAYER_COLORS = {
  SHEET: 8,
  TRIM: 9,
  PARTS: 7,
  LABELS: 3,
  GRAIN: 5
};
function num(n) {
  const r = Math.round(n * 1e6) / 1e6;
  if (Object.is(r, -0) || r === 0) return "0";
  return String(r);
}
__name(num, "num");
function dxfText(s) {
  let out = "";
  for (const ch of s.replace(/[\r\n\t]+/g, " ")) {
    const cp = ch.codePointAt(0);
    if (cp >= 32 && cp <= 126) out += ch;
    else if (cp <= 65535) out += `\\U+${cp.toString(16).toUpperCase().padStart(4, "0")}`;
    else out += "?";
  }
  return out.trim();
}
__name(dxfText, "dxfText");
var DxfWriter = class {
  static {
    __name(this, "DxfWriter");
  }
  lines = [];
  pair(code, value) {
    this.lines.push(String(code), typeof value === "number" ? num(value) : value);
    return this;
  }
  /** Integer group codes (flags, colours) must not go through num(). */
  int(code, value) {
    this.lines.push(String(code), String(Math.trunc(value)));
    return this;
  }
  point(x, y, base = 10) {
    return this.pair(base, x).pair(base + 10, y).pair(base + 20, 0);
  }
  toString() {
    return this.lines.join("\n") + "\n";
  }
};
function closedRect(w, layer, x, y, width, height) {
  w.pair(0, "POLYLINE").pair(8, layer).int(66, 1).point(0, 0).int(70, 1);
  const corners = [
    [x, y],
    [x + width, y],
    [x + width, y + height],
    [x, y + height]
  ];
  for (const [cx, cy] of corners) w.pair(0, "VERTEX").pair(8, layer).point(cx, cy);
  w.pair(0, "SEQEND").pair(8, layer);
}
__name(closedRect, "closedRect");
function text(w, layer, x, y, height, value) {
  const v = dxfText(value);
  if (!v) return;
  w.pair(0, "TEXT").pair(8, layer).point(x, y).pair(40, height).pair(1, v).int(72, 1).point(x, y, 11).int(73, 2);
}
__name(text, "text");
function line(w, layer, x1, y1, x2, y2) {
  w.pair(0, "LINE").pair(8, layer).point(x1, y1).point(x2, y2, 11);
}
__name(line, "line");
function labelHeight(partW, partH) {
  return Math.max(0.25, Math.min(1.25, partH / 5, partW / 14));
}
__name(labelHeight, "labelHeight");
function placementSize(p) {
  return p.rotated ? { length: p.h, width: p.w } : { length: p.w, width: p.h };
}
__name(placementSize, "placementSize");
function sheetToDxf(sheet2, opts = {}) {
  const W = sheet2.sheetLength;
  const H = sheet2.sheetWidth;
  const w = new DxfWriter();
  w.pair(0, "SECTION").pair(2, "HEADER");
  w.pair(9, "$ACADVER").pair(1, "AC1009");
  w.pair(9, "$INSUNITS").int(70, 1);
  w.pair(9, "$MEASUREMENT").int(70, 0);
  w.pair(9, "$EXTMIN").point(0, 0);
  w.pair(9, "$EXTMAX").point(W, H);
  w.pair(9, "$LIMMIN").pair(10, 0).pair(20, 0);
  w.pair(9, "$LIMMAX").pair(10, W).pair(20, H);
  w.pair(0, "ENDSEC");
  const layers = Object.values(DXF_LAYERS);
  w.pair(0, "SECTION").pair(2, "TABLES");
  w.pair(0, "TABLE").pair(2, "LTYPE").int(70, 1);
  w.pair(0, "LTYPE").pair(2, "CONTINUOUS").int(70, 0).pair(3, "Solid line").int(72, 65).int(73, 0).pair(40, 0);
  w.pair(0, "ENDTAB");
  w.pair(0, "TABLE").pair(2, "LAYER").int(70, layers.length);
  for (const name of layers) {
    w.pair(0, "LAYER").pair(2, name).int(70, 0).int(62, LAYER_COLORS[name] ?? 7).pair(6, "CONTINUOUS");
  }
  w.pair(0, "ENDTAB");
  w.pair(0, "ENDSEC");
  w.pair(0, "SECTION").pair(2, "ENTITIES");
  closedRect(w, DXF_LAYERS.sheet, 0, 0, W, H);
  if (sheet2.trim > 0) {
    closedRect(w, DXF_LAYERS.trim, sheet2.trim, sheet2.trim, sheet2.usableLength, sheet2.usableWidth);
  }
  for (const p of sheet2.placements) {
    const x = sheet2.trim + p.x;
    const y = H - (sheet2.trim + p.y) - p.h;
    closedRect(w, DXF_LAYERS.parts, x, y, p.w, p.h);
    const { length, width } = placementSize(p);
    const th = labelHeight(p.w, p.h);
    const cx = x + p.w / 2;
    const cy = y + p.h / 2;
    text(w, DXF_LAYERS.labels, cx, cy + th * 0.7, th, p.name);
    text(
      w,
      DXF_LAYERS.labels,
      cx,
      cy - th * 0.7,
      th * 0.8,
      `${p.cabinetName} ${formatFrac(length)} x ${formatFrac(width)}${p.rotated ? " ROT" : ""}`
    );
  }
  const gy = Math.max(0.5, Math.min(sheet2.trim, 2) / 2);
  const glen = Math.min(6, W / 4);
  line(w, DXF_LAYERS.grain, 1, gy, 1 + glen, gy);
  line(w, DXF_LAYERS.grain, 1 + glen, gy, 1 + glen - 0.5, gy + 0.25);
  line(w, DXF_LAYERS.grain, 1 + glen, gy, 1 + glen - 0.5, gy - 0.25);
  const title = [opts.jobName, opts.materialName, `Sheet ${sheet2.index + 1}`, `${num(W)} x ${num(H)} in`].filter(Boolean).join(" - ");
  w.pair(0, "TEXT").pair(8, DXF_LAYERS.labels).point(0, H + 1).pair(40, 1).pair(1, dxfText(title));
  w.pair(0, "ENDSEC");
  w.pair(0, "EOF");
  return w.toString();
}
__name(sheetToDxf, "sheetToDxf");

// src/connector/reports.ts
var frac = /* @__PURE__ */ __name((n) => formatFrac(n), "frac");
var pct = /* @__PURE__ */ __name((n) => Math.round(n * 1e3) / 10, "pct");
function materialName(materials, id) {
  if (id === BOUGHT_IN) return "Bought in";
  return materials.find((m) => m.id === id)?.name ?? id;
}
__name(materialName, "materialName");
function layoutReport(layout) {
  const row = /* @__PURE__ */ __name((it) => ({
    name: it.name,
    item: it.item,
    kind: it.kind,
    from_left: frac(it.from),
    width: frac(it.width),
    ...it.height !== void 0 ? { height: frac(it.height) } : {},
    ...it.depth !== void 0 ? { depth: frac(it.depth) } : {},
    ...it.mount ? { bottom_above_floor: frac(it.mount) } : {}
  }), "row");
  return {
    wall_length: frac(layout.wallLength),
    base: layout.base.map(row),
    uppers: layout.uppers.map(row),
    base_open_space: frac(layout.baseOpen),
    upper_open_space: frac(layout.upperOpen),
    problems: layout.problems
  };
}
__name(layoutReport, "layoutReport");
function cutListReport(project, estimate = computeEstimate(project)) {
  const rows = rollupCutList(estimate.parts);
  const groups = /* @__PURE__ */ new Map();
  function rowOut(r) {
    const sheet2 = project.materials.find((m) => m.id === r.materialId)?.kind === "sheet";
    const edges = sheet2 ? ["front", "back", "left", "right"].filter((e) => r.banded[e]) : [];
    return {
      part: r.name,
      qty: r.qty,
      length: frac(r.length),
      width: frac(r.width),
      thickness: frac(r.thickness),
      grain: r.grain,
      ...edges.length ? { edgeband: edges } : {},
      cabinets: r.cabinets,
      ...r.notes ? { notes: r.notes } : {}
    };
  }
  __name(rowOut, "rowOut");
  for (const r of rows) {
    const name = materialName(project.materials, r.materialId);
    const list = groups.get(name) ?? [];
    list.push(rowOut(r));
    groups.set(name, list);
  }
  return {
    job: project.name,
    units: "inches",
    note: "Length runs along the grain. Rows merge identical parts across cabinets.",
    part_count: estimate.parts.reduce((a, p) => a + p.qty, 0),
    materials: [...groups.entries()].map(([material, parts]) => ({ material, parts })),
    warnings: estimate.warnings
  };
}
__name(cutListReport, "cutListReport");
function sheetReport(project, opts = {}, estimate = computeEstimate(project)) {
  const { takeoff } = estimate;
  const sheetGoods = takeoff.sheetResults.map((r) => {
    const mat = project.materials.find((m) => m.id === r.materialId);
    const size = mat && mat.kind === "sheet" ? `${frac(mat.sheetWidth)} x ${frac(mat.sheetLength)}` : void 0;
    return {
      material: r.materialName,
      material_id: r.materialId,
      ...size ? { sheet_size: size } : {},
      sheets_nested: r.sheets.length,
      // What the estimate prices: the nested count plus the job's sheet waste.
      sheets_to_buy: Math.ceil(r.sheets.length * (1 + project.pricing.sheetWasteFactor)),
      average_yield_pct: pct(r.averageYield),
      ...r.unplaced.length ? { unplaced: r.unplaced.map((u) => ({ part: u.name, cabinet: u.cabinetName, size: `${frac(u.w)} x ${frac(u.h)}`, reason: u.reason })) } : {},
      ...opts.include_placements ? {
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
            ...pl.rotated ? { rotated: true } : {}
          }))
        }))
      } : {}
    };
  });
  let dxf;
  if (opts.dxf) {
    const want = opts.dxf.material.toLowerCase();
    const res = takeoff.sheetResults.find(
      (r) => r.materialId.toLowerCase() === want || r.materialName.toLowerCase() === want
    );
    const sheet2 = res?.sheets[opts.dxf.sheet - 1];
    if (!res || !sheet2) {
      dxf = { error: `No sheet ${opts.dxf.sheet} of "${opts.dxf.material}" in this job.` };
    } else {
      const slug = /* @__PURE__ */ __name((s) => s.replace(/[^a-z0-9]+/gi, "-").replace(/^-|-$/g, "").toLowerCase(), "slug");
      dxf = {
        file_name: `${slug(project.name)}-${slug(res.materialName)}-sheet-${opts.dxf.sheet}.dxf`,
        content: sheetToDxf(sheet2, { materialName: res.materialName, jobName: project.name })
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
      pieces: l.pieces
    })),
    edgeband_feet: [...takeoff.edgebandFeet.entries()].map(([id, feet]) => ({
      material: materialName(project.materials, id),
      feet: round2(feet)
    })),
    ...dxf ? { dxf } : {}
  };
}
__name(sheetReport, "sheetReport");
var line2 = /* @__PURE__ */ __name((l) => ({
  item: l.label,
  ...l.detail ? { detail: l.detail } : {},
  ...l.qty !== void 0 ? { qty: round2(l.qty) } : {},
  ...l.unit ? { unit: l.unit } : {},
  ...l.unitCost !== void 0 ? { unit_cost: round2(l.unitCost) } : {},
  amount: round2(l.amount)
}), "line");
function estimateHeadline(e) {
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
    labor_hours: round2(e.laborHours.total)
  };
}
__name(estimateHeadline, "estimateHeadline");
function estimateReport(project, estimate = computeEstimate(project)) {
  const e = estimate;
  return {
    job: project.name,
    currency: "USD",
    note: "Prices come from the app's default material, hardware and labour rates, not a shop's saved standards.",
    summary: estimateHeadline(e),
    materials: {
      sheet_goods: e.sheetLines.map(line2),
      lumber: e.lumberLines.map(line2),
      trim: e.trimLines.map(line2),
      edgeband: e.edgebandLines.map(line2),
      hardware: e.hardwareCounts.map((h) => ({ item: h.item.name, qty: h.qty, amount: round2(h.amount) })),
      finish: line2(e.finishLine),
      consumables: line2(e.consumablesLine),
      subtotal: round2(e.materialSubtotal)
    },
    labor: {
      lines: e.laborLines.map(line2),
      hours: {
        build: round2(e.laborHours.build),
        finish: round2(e.laborHours.finish),
        install: round2(e.laborHours.install),
        design: round2(e.laborHours.design),
        total: round2(e.laborHours.total)
      },
      subtotal: round2(e.laborSubtotal)
    },
    overhead: round2(e.overhead),
    contingency: round2(e.contingency),
    per_cabinet: e.perCabinet.map((c) => ({ cabinet: c.name, cost: round2(c.cost), price: round2(c.price) })),
    warnings: e.warnings
  };
}
__name(estimateReport, "estimateReport");
function planReport(project, layout) {
  const e = computeEstimate(project);
  const sheets = sheetReport(project, {}, e);
  return {
    job: project.name,
    ...layout ? { layout: layoutReport(layout) } : {},
    cabinets: project.cabinets.filter((c) => !c.excluded).length,
    parts: e.parts.reduce((a, p) => a + p.qty, 0),
    sheet_goods: sheets.sheet_goods.map((s) => ({
      material: s.material,
      sheets_nested: s.sheets_nested,
      sheets_to_buy: s.sheets_to_buy,
      yield_pct: s.average_yield_pct
    })),
    lumber: sheets.lumber,
    estimate: estimateHeadline(e),
    warnings: e.warnings
  };
}
__name(planReport, "planReport");

// src/domain/geometry.ts
function roomCentre(room) {
  const pts = room.walls.flatMap((w) => [
    { x: w.x1, z: w.z1 },
    { x: w.x2, z: w.z2 }
  ]);
  if (pts.length === 0) return { x: 0, z: 0 };
  return {
    x: pts.reduce((a, p) => a + p.x, 0) / pts.length,
    z: pts.reduce((a, p) => a + p.z, 0) / pts.length
  };
}
__name(roomCentre, "roomCentre");
function wallFrame(wall, centre) {
  let dx = wall.x2 - wall.x1;
  let dz = wall.z2 - wall.z1;
  const length = Math.hypot(dx, dz) || 1;
  dx /= length;
  dz /= length;
  let originX = wall.x1;
  let originZ = wall.z1;
  let nx = -dz;
  let nz = dx;
  const mx = (wall.x1 + wall.x2) / 2;
  const mz = (wall.z1 + wall.z2) / 2;
  if ((centre.x - mx) * nx + (centre.z - mz) * nz < 0) {
    dx = -dx;
    dz = -dz;
    nx = -nx;
    nz = -nz;
    originX = wall.x2;
    originZ = wall.z2;
  }
  return {
    originX,
    originZ,
    dx,
    dz,
    nx,
    nz,
    length,
    rotation: Math.atan2(-dz, dx) * 180 / Math.PI
  };
}
__name(wallFrame, "wallFrame");
function placeOnWall(frame, along) {
  return {
    x: frame.originX + frame.dx * along,
    z: frame.originZ + frame.dz * along,
    rotation: frame.rotation
  };
}
__name(placeOnWall, "placeOnWall");
function projectOntoWall(frame, x, z) {
  const rx = x - frame.originX;
  const rz = z - frame.originZ;
  return {
    along: rx * frame.dx + rz * frame.dz,
    offset: rx * frame.nx + rz * frame.nz
  };
}
__name(projectOntoWall, "projectOntoWall");
function layoutWarnings(project) {
  const out = [];
  const apps = project.appliances ?? [];
  const cooking = apps.filter((a) => a.kind === "range" || a.kind === "cooktop");
  const overhead = apps.filter((a) => a.kind === "microwave" || a.kind === "hood");
  for (const cook of cooking) {
    const cookTop = cook.mountHeight + cook.height;
    for (const above of overhead) {
      if (!overlapsInPlan(cook, above)) continue;
      if (above.kind === "microwave") {
        const toTop = above.mountHeight + above.height - cookTop;
        if (toTop < COOKTOP_TO_MICROWAVE_CABINET - 0.25) {
          const wantTop = cookTop + COOKTOP_TO_MICROWAVE_CABINET;
          out.push(
            `${above.name}'s top is only ${toTop.toFixed(1)}" above ${cook.name}. Over-range microwaves hang from a cabinet at least ${COOKTOP_TO_MICROWAVE_CABINET}" over the cooking surface, so its top belongs at ${formatFrac(wantTop)}" (bottom at ${formatFrac(wantTop - above.height)}"). Check the model's manual.`
          );
        }
        continue;
      }
      const gap = above.mountHeight - cookTop;
      if (gap < COOKTOP_CLEARANCE_MINIMUM) {
        out.push(
          `${above.name} sits ${gap.toFixed(1)}" above ${cook.name}. Listed hoods want about ${COOKTOP_TO_OVERHEAD_UNIT}" \u2014 check the model's manual.`
        );
      }
    }
    for (const cab of project.cabinets) {
      if (cab.excluded || cab.type !== "wall") continue;
      const bottom = cab.mountHeight ?? 54;
      if (!overlapsInPlan(cook, cab)) continue;
      const shielded = overhead.some((o) => overlapsInPlan(cook, o) && o.mountHeight < bottom + 1);
      if (!shielded && bottom - cookTop < COOKTOP_TO_BARE_CABINET) {
        const room = bottom - cookTop;
        const needed = bridgeBottomForMicrowave(cookTop);
        out.push(
          cab.height <= 24 ? `${cab.name} leaves ${room.toFixed(1)}" over ${cook.name} \u2014 not enough for a microwave. Its underside needs to reach ${formatFrac(needed)}" (${COOKTOP_TO_MICROWAVE_CABINET}" over the cooking surface, where an over-range microwave's top goes), which puts the top of the run at ${(needed + cab.height).toFixed(0)}".` : `${cab.name} is only ${room.toFixed(1)}" above ${cook.name}. Allow ${COOKTOP_TO_BARE_CABINET}" to a bare cabinet, or hang a hood or microwave beneath it.`
        );
      }
    }
  }
  return out;
}
__name(layoutWarnings, "layoutWarnings");
function runBand(upper) {
  return upper ? [50, 108] : [0, 38];
}
__name(runBand, "runBand");
function verticalExtent(item) {
  if ("type" in item) {
    const y = item.mountHeight ?? (item.type === "wall" ? 54 : 0);
    return [y, y + item.height];
  }
  return [item.mountHeight, item.mountHeight + item.height];
}
__name(verticalExtent, "verticalExtent");
function spanAlongWall(item, frame, wallLength, upper) {
  const [by0, by1] = runBand(upper);
  const [iy0, iy1] = verticalExtent(item);
  if (Math.min(iy1, by1) - Math.max(iy0, by0) <= 1) return null;
  const f = footprint(item);
  const corners = [
    [f.x0, f.z0],
    [f.x1, f.z0],
    [f.x1, f.z1],
    [f.x0, f.z1]
  ];
  const p = corners.map(([x, z]) => projectOntoWall(frame, x, z));
  const from = Math.min(...p.map((q) => q.along));
  const to = Math.max(...p.map((q) => q.along));
  const offsetMin = Math.min(...p.map((q) => q.offset));
  if (offsetMin > 3) return null;
  if (to <= 0.5 || from >= wallLength - 0.5) return null;
  return { from, to };
}
__name(spanAlongWall, "spanAlongWall");
function runStatus(project, wallId, upper) {
  const wallIndex = project.room.walls.findIndex((w) => w.id === wallId);
  const wall = project.room.walls[wallIndex];
  const wallLength = wall ? Math.hypot(wall.x2 - wall.x1, wall.z2 - wall.z1) : 0;
  const mine = project.cabinets.filter(
    (c) => c.wallId === wallId && !c.excluded && c.type === "wall" === upper
  );
  let startsAt = 0;
  let endsAt = wallLength;
  const blockedBy = [];
  let applianceUsed = 0;
  let applianceCount = 0;
  const reach = mine.map((c) => ({ to: (c.along ?? 0) + c.width }));
  if (wall) {
    const centre = roomCentre(project.room);
    const frame = wallFrame(wall, centre);
    const mineIds = new Set(mine.map((c) => c.id));
    const foreign = [];
    for (const c of project.cabinets) {
      if (c.excluded || mineIds.has(c.id)) continue;
      const span = spanAlongWall(c, frame, wallLength, upper);
      if (span) foreign.push({ name: c.name, ...span });
    }
    for (const a of project.appliances ?? []) {
      const span = spanAlongWall(a, frame, wallLength, upper);
      if (span) foreign.push({ name: a.name, ...span });
    }
    const covered = mine.map((c) => ({ from: c.along ?? 0, to: (c.along ?? 0) + c.width })).sort((a, b) => a.from - b.from);
    const uncoveredSegments = /* @__PURE__ */ __name((from, to) => {
      const segs = [];
      let cursor = from;
      for (const c of covered) {
        if (c.to <= cursor) continue;
        if (c.from >= to) break;
        if (c.from > cursor) segs.push({ from: cursor, to: Math.min(c.from, to) });
        cursor = Math.max(cursor, c.to);
        if (cursor >= to) break;
      }
      if (cursor < to) segs.push({ from: cursor, to });
      return segs.filter((s) => s.to - s.from > 0.05);
    }, "uncoveredSegments");
    for (const item of foreign) {
      let counted = false;
      for (const seg of uncoveredSegments(item.from, item.to)) {
        if (seg.from <= 1) {
          startsAt = Math.max(startsAt, seg.to);
          blockedBy.push(item.name);
        } else if (seg.to >= wallLength - 1) {
          endsAt = Math.min(endsAt, seg.from);
          blockedBy.push(item.name);
        } else {
          applianceUsed += seg.to - seg.from;
          reach.push({ to: seg.to });
          counted = true;
        }
      }
      if (counted) applianceCount += 1;
    }
  }
  const usable = Math.max(0, endsAt - startsAt);
  const used = mine.reduce((a, c) => a + c.width, 0);
  const filledTo = Math.min(
    endsAt,
    Math.max(startsAt, ...reach.map((r) => r.to), startsAt)
  );
  const remaining = Math.max(0, endsAt - filledTo);
  return {
    wallId,
    wallIndex,
    wallLength,
    startsAt,
    endsAt,
    usable,
    used,
    applianceUsed,
    filledTo,
    remaining,
    cabinetCount: mine.length,
    applianceCount,
    blockedBy: [...new Set(blockedBy)],
    full: remaining < 1 / 16
  };
}
__name(runStatus, "runStatus");
function applyWallPlacements(project) {
  const centre = roomCentre(project.room);
  const frames = new Map(project.room.walls.map((w) => [w.id, wallFrame(w, centre)]));
  const place = /* @__PURE__ */ __name((item) => {
    if (!item.wallId) return;
    const frame = frames.get(item.wallId);
    if (!frame) return;
    const p = placeOnWall(frame, item.along ?? 0);
    item.x = p.x;
    item.z = p.z;
    item.rotation = p.rotation;
  }, "place");
  for (const c of project.cabinets) place(c);
  for (const a of project.appliances ?? []) place(a);
  for (const b of project.barTops ?? []) place(b);
}
__name(applyWallPlacements, "applyWallPlacements");
function toWorld(item, local) {
  const rad = item.rotation * Math.PI / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const [lx, ly, lz] = local;
  return [item.x + lx * cos + lz * sin, ly, item.z - lx * sin + lz * cos];
}
__name(toWorld, "toWorld");
function planDepth(item) {
  return "type" in item && item.corner === "diagonal" ? item.width : item.depth;
}
__name(planDepth, "planDepth");
function footprint(item) {
  const d = planDepth(item);
  const corners = [
    [0, 0],
    [item.width, 0],
    [item.width, d],
    [0, d]
  ];
  const pts = corners.map(([x, z]) => {
    const w = toWorld(item, [x, 0, z]);
    return [w[0], w[2]];
  });
  return {
    x0: Math.min(...pts.map((p) => p[0])),
    x1: Math.max(...pts.map((p) => p[0])),
    z0: Math.min(...pts.map((p) => p[1])),
    z1: Math.max(...pts.map((p) => p[1]))
  };
}
__name(footprint, "footprint");
function overlapsInPlan(a, b) {
  const fa = footprint(a);
  const fb = footprint(b);
  return Math.min(fa.x1, fb.x1) - Math.max(fa.x0, fb.x0) > 1 && Math.min(fa.z1, fb.z1) - Math.max(fa.z0, fb.z0) > 1;
}
__name(overlapsInPlan, "overlapsInPlan");
function cabinetOccupant(c) {
  const f = footprint(c);
  const y0 = c.mountHeight ?? (c.type === "wall" ? 54 : 0);
  return { id: c.id, name: c.name, ...f, y0, y1: y0 + c.height };
}
__name(cabinetOccupant, "cabinetOccupant");
function applianceOccupant(a) {
  return {
    id: a.id,
    name: a.name,
    ...footprint(a),
    y0: a.mountHeight,
    y1: a.mountHeight + a.height
  };
}
__name(applianceOccupant, "applianceOccupant");
function findCollisions(cabinets, appliances = []) {
  const items = [
    ...cabinets.filter((c) => !c.excluded).map(cabinetOccupant),
    ...appliances.map(applianceOccupant)
  ];
  const hits = [];
  for (let i = 0; i < items.length; i++) {
    for (let j = i + 1; j < items.length; j++) {
      const a = items[i];
      const b = items[j];
      const ox = Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0);
      const oz = Math.min(a.z1, b.z1) - Math.max(a.z0, b.z0);
      const oy = Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0);
      if (ox > 0.05 && oz > 0.05 && oy > 0.05) {
        hits.push({ a: a.id, b: b.id, aName: a.name, bName: b.name });
      }
    }
  }
  return hits;
}
__name(findCollisions, "findCollisions");

// src/domain/jobOps.ts
var HANGS_UNDER_CABINET = /* @__PURE__ */ new Set(["microwave", "hood"]);
function migrateProject(input) {
  const fresh = makeProject(input.name || "Project");
  const p = {
    ...input,
    appliances: input.appliances ?? [],
    barTops: input.barTops ?? [],
    // Drop any opening whose wall has since been deleted, or it would be
    // unreachable in the editor and invisible in the drawing.
    windows: (input.windows ?? []).filter(
      (win) => (input.room?.walls ?? []).some((w) => w.id === win.wallId)
    ),
    extras: input.extras ?? [],
    crown: { ...fresh.crown, ...input.crown ?? {} },
    lightRail: { ...fresh.lightRail, ...input.lightRail ?? {} },
    view: { ...fresh.view, ...input.view ?? {} },
    // Spreading fresh first backfills any spec field a saved project predates,
    // so a new setting arrives at its default rather than undefined.
    defaults: { ...fresh.defaults, ...input.defaults ?? {} },
    labor: { ...fresh.labor, ...input.labor ?? {} },
    pricing: { ...fresh.pricing, ...input.pricing ?? {} },
    room: input.room?.walls ? input.room : fresh.room,
    finishes: input.finishes?.length ? input.finishes : fresh.finishes,
    // Drawer bottoms used to be fixed at 1/4" Baltic Birch in the generator,
    // so an older project has no stored choice. Keep what it was building.
    defaultDrawerBottomMaterialId: input.defaultDrawerBottomMaterialId ?? "bb-14",
    ...migrateAddress(input)
  };
  const haveHw = new Set(p.hardware?.map((h) => h.id) ?? []);
  p.hardware = [...p.hardware ?? [], ...fresh.hardware.filter((h) => !haveHw.has(h.id))];
  const haveMat = new Set(p.materials?.map((m) => m.id) ?? []);
  p.materials = [...p.materials ?? [], ...fresh.materials.filter((m) => !haveMat.has(m.id))];
  if (input.defaults && input.defaults.cornerBlockGap === void 0 && input.defaults.cornerBlockSize === 3) {
    p.defaults.cornerBlockSize = fresh.defaults.cornerBlockSize;
  }
  p.cabinets = (p.cabinets ?? []).map((c) => ({
    ...c,
    corner: c.corner ?? "none",
    // A farmhouse apron and a false front want the same piece of face, so an
    // older project that has both loses the false front.
    drawers: (c.drawers ?? []).filter((d) => !(c.sink?.style === "farmhouse" && d.falseFront)),
    hingeSide: c.hingeSide ?? "right",
    joinery: c.joinery && c.joinery.cornerBlockGap === void 0 && c.joinery.cornerBlockSize === 3 ? { ...c.joinery, cornerBlockSize: fresh.defaults.cornerBlockSize } : c.joinery
  }));
  const sinkAppliances = (p.appliances ?? []).filter((a) => a.kind === "sink");
  if (sinkAppliances.length) {
    for (const s of sinkAppliances) {
      const host = p.cabinets.find(
        (c) => c.type !== "wall" && !c.excluded && overlapsInPlan(c, s)
      );
      if (!host || host.sink) continue;
      const farmhouse = /farm|apron/i.test(s.name);
      host.sink = {
        style: farmhouse ? "farmhouse" : "undermount",
        width: Math.min(s.width, host.width - 2),
        frontToBack: Math.max(12, s.depth),
        bowlDepth: Math.max(6, s.height),
        apronHeight: 10,
        faucet: true
      };
    }
    p.appliances = p.appliances.filter((a) => a.kind !== "sink");
  }
  if (p.room?.walls?.length && p.appliances?.length) {
    const centre = roomCentre(p.room);
    for (const a of p.appliances) {
      if (a.wallId) continue;
      let best = null;
      for (const w of p.room.walls) {
        const frame = wallFrame(w, centre);
        const { along, offset } = projectOntoWall(frame, a.x, a.z);
        if (along < -a.width || along > frame.length) continue;
        if (!best || Math.abs(offset) < best.dist) {
          best = { wallId: w.id, along, dist: Math.abs(offset) };
        }
      }
      if (best && best.dist < Math.max(a.depth, 18)) {
        a.wallId = best.wallId;
        a.along = Math.max(0, best.along);
      }
    }
  }
  const firstWall = p.room.walls[0];
  if (firstWall) {
    for (const c of p.cabinets) {
      if (c.wallId === void 0 && c.rotation === 0 && Math.abs(c.z) < 0.01) {
        c.wallId = firstWall.id;
        c.along = c.x;
      }
    }
  }
  applyWallPlacements(p);
  return p;
}
__name(migrateProject, "migrateProject");
function looksLikeProject(v) {
  return !!v && typeof v === "object" && Array.isArray(v.cabinets);
}
__name(looksLikeProject, "looksLikeProject");
function cookingUnder(p, app) {
  return (p.appliances ?? []).filter((a) => a.id !== app.id && (a.kind === "range" || a.kind === "cooktop") && overlapsInPlan(a, app)).sort((a, b) => b.mountHeight + b.height - (a.mountHeight + a.height))[0];
}
__name(cookingUnder, "cookingUnder");
function stackOver(p, app, cab) {
  if (app.kind === "microwave") {
    const cook = cookingUnder(p, app);
    if (cook && app.mountHeight > cook.mountHeight + cook.height) {
      app.mountHeight = Math.max(0, bridgeBottomForMicrowave(cook.mountHeight + cook.height) - app.height);
    }
  }
  const bottom = app.mountHeight + app.height;
  const run = p.cabinets.filter((c) => c.type === "wall" && !c.excluded && c.id !== cab.id);
  const runTop = run.length ? Math.max(...run.map((c) => (c.mountHeight ?? 54) + c.height)) : DEFAULT_WALL_TOP;
  const ceiling = p.room.ceilingHeight || 96;
  const height = Math.max(6, Math.round((Math.min(runTop, ceiling) - bottom) * 16) / 16);
  Object.assign(cab, {
    name: `Cabinet over ${app.name.split(" ")[0]}`,
    width: app.width,
    height,
    // Microwave makers cap the cabinet over the unit at 12-13" deep (deeper
    // blocks the top vent), so stay at a standard 12" there.
    depth: app.kind === "microwave" ? 12 : Math.max(12, Math.min(app.depth, 15)),
    // Inherit the appliance's wall and position along it. Setting only
    // x/z left it unassigned, and re-flow then packed it at the origin
    // of the free-standing run — which looked like it had jumped walls.
    wallId: app.wallId,
    along: app.along,
    x: app.x,
    z: app.z,
    rotation: app.rotation,
    mountHeight: bottom,
    // Rides on the appliance, so it follows wherever that ends up.
    overAppliance: app.id,
    notes: `Sits on the ${app.name}. Verify the appliance's required clearance above.`
  });
  p.cabinets.push(cab);
  applyWallPlacements(p);
  return cab;
}
__name(stackOver, "stackOver");

// src/domain/runEdits.ts
var TINY = 1 / 32;
function isUpperCabinet(c) {
  return c.type === "wall";
}
__name(isUpperCabinet, "isUpperCabinet");
function runOccupancy(project, wallId, upper) {
  const wall = project.room.walls.find((w) => w.id === wallId);
  if (!wall) return [];
  const frame = wallFrame(wall, roomCentre(project.room));
  const length = frame.length;
  const spans = [];
  for (const c of project.cabinets) {
    if (c.excluded) continue;
    if (c.wallId === wallId && isUpperCabinet(c) === upper) {
      const from = c.along ?? 0;
      spans.push({ id: c.id, name: c.name, kind: "cabinet", from, to: from + c.width });
      continue;
    }
    const s = spanAlongWall(c, frame, length, upper);
    if (s) spans.push({ id: c.id, name: c.name, kind: "cabinet", ...s });
  }
  for (const a of project.appliances ?? []) {
    const s = spanAlongWall(a, frame, length, upper);
    if (s) spans.push({ id: a.id, name: a.name, kind: "appliance", ...s });
  }
  return spans.sort((a, b) => a.from - b.from || a.to - b.to);
}
__name(runOccupancy, "runOccupancy");
function runProblems(project, wallId, upper) {
  const out = [];
  const status = runStatus(project, wallId, upper);
  const spans = runOccupancy(project, wallId, upper);
  if (spans.length === 0) return out;
  const ids = new Set(project.cabinets.map((c) => c.id));
  const sharesBay = /* @__PURE__ */ __name((a, b) => {
    const ca = project.cabinets.find((c) => c.id === a.id);
    const cb = project.cabinets.find((c) => c.id === b.id);
    return ca?.overAppliance === b.id || cb?.overAppliance === a.id;
  }, "sharesBay");
  for (let i = 0; i < spans.length; i++) {
    for (let j = i + 1; j < spans.length; j++) {
      const a = spans[i];
      const b = spans[j];
      if (b.from >= a.to - TINY) break;
      if (sharesBay(a, b)) continue;
      if (!ids.has(a.id) && !ids.has(b.id)) continue;
      const overlap = Math.min(a.to, b.to) - b.from;
      if (overlap <= TINY) continue;
      out.push(`${a.name} and ${b.name} overlap by ${formatFrac(overlap)}".`);
    }
  }
  const end = Math.max(...spans.map((s) => s.to));
  if (end > status.endsAt + TINY) {
    out.push(`The ${upper ? "wall" : "base"} run goes ${formatFrac(end - status.endsAt)}" past the end of the wall.`);
  }
  return out;
}
__name(runProblems, "runProblems");

// src/connector/runSpec.ts
var LIMITS = {
  maxWall: 50 * 12,
  maxItemsPerRun: 40,
  maxCabinets: 120,
  maxFillerWidth: 6
};
var SpecError = class extends Error {
  static {
    __name(this, "SpecError");
  }
};
function dim(value, label, min, max) {
  if (value === void 0 || value === null || value === "") return void 0;
  const n = typeof value === "number" ? value : parseDim(String(value));
  if (n === null || !Number.isFinite(n)) {
    throw new SpecError(`${label}: "${value}" is not a size. Use inches (36, 34 1/2) or feet (10').`);
  }
  if (n < min || n > max) throw new SpecError(`${label}: ${formatFrac(n)}" is outside ${min}" to ${max}".`);
  return n;
}
__name(dim, "dim");
var snap16 = /* @__PURE__ */ __name((n) => Math.round(n * 16) / 16, "snap16");
function buildRunProject(spec) {
  if (!spec || typeof spec !== "object") throw new SpecError("run: expected an object.");
  const wallLength = dim(spec.wall_length, "wall_length", 12, LIMITS.maxWall);
  if (wallLength === void 0) throw new SpecError(`wall_length is required, for example "10'" or 120.`);
  const ceiling = dim(spec.ceiling_height, "ceiling_height", 84, 144) ?? 96;
  const p = makeProject(spec.name?.trim() || "Claude layout");
  p.client = spec.client?.trim() ?? "";
  p.room = makeRoom("singleWall", wallLength, 144, ceiling);
  if (spec.construction) {
    if (spec.construction !== "frameless" && spec.construction !== "faceFrame") {
      throw new SpecError('construction must be "frameless" or "faceFrame".');
    }
    p.defaults.construction = spec.construction;
  }
  if (spec.door_mount) {
    if (!["fullOverlay", "halfOverlay", "inset"].includes(spec.door_mount)) {
      throw new SpecError('door_mount must be "fullOverlay", "halfOverlay" or "inset".');
    }
    p.defaults.doorMount = spec.door_mount;
  }
  if (spec.box_material) {
    const m = findMaterial(p.materials, spec.box_material);
    if (m?.kind !== "sheet") throw new SpecError(`box_material "${spec.box_material}" is not a sheet material id.`);
    p.defaultBoxMaterialId = m.id;
  }
  if (spec.face_material) {
    const m = findMaterial(p.materials, spec.face_material);
    if (!m || m.kind === "edgeband") throw new SpecError(`face_material "${spec.face_material}" is not a sheet or lumber id.`);
    p.defaultFaceMaterialId = m.id;
  }
  if (spec.crown !== void 0) p.crown.enabled = !!spec.crown;
  const wallId = p.room.walls[0].id;
  const fill = spec.fill ?? "filler";
  const base = laneItems(spec.base, "base");
  const uppers = laneItems(spec.uppers, "uppers");
  const baseLaid = placeLane(p, wallId, base, false, wallLength, fill);
  const blocked = baseLaid.items.filter((it) => it.kind !== "gap" && (it.mount ?? 0) + (it.height ?? 0) > 80).map((it) => ({ from: it.from, to: it.from + it.width }));
  const upperLaid = placeLane(p, wallId, uppers, true, wallLength, fill, blocked);
  if (p.cabinets.length > LIMITS.maxCabinets) throw new SpecError(`More than ${LIMITS.maxCabinets} cabinets.`);
  applyWallPlacements(p);
  const problems = [
    ...runProblems(p, wallId, false),
    ...runProblems(p, wallId, true),
    ...layoutWarnings(p),
    ...findCollisions(p.cabinets, p.appliances).filter((c) => !isStacked(p, c.a, c.b)).map((c) => `${c.aName} and ${c.bName} overlap.`)
  ];
  return {
    project: p,
    layout: {
      wallLength,
      base: baseLaid.items,
      uppers: upperLaid.items,
      baseOpen: baseLaid.open,
      upperOpen: upperLaid.open,
      problems: [...new Set(problems)]
    }
  };
}
__name(buildRunProject, "buildRunProject");
function laneItems(list, label) {
  if (list === void 0) return [];
  if (!Array.isArray(list)) throw new SpecError(`${label}: expected a list of items.`);
  if (list.length > LIMITS.maxItemsPerRun) throw new SpecError(`${label}: at most ${LIMITS.maxItemsPerRun} items.`);
  return list.map((it, i) => {
    if (typeof it === "string") return { item: it };
    if (!it || typeof it.item !== "string") throw new SpecError(`${label}[${i}]: each item needs an "item" key.`);
    return it;
  });
}
__name(laneItems, "laneItems");
function isStacked(p, a, b) {
  const ca = p.cabinets.find((c) => c.id === a);
  const cb = p.cabinets.find((c) => c.id === b);
  return ca?.overAppliance === b || cb?.overAppliance === a;
}
__name(isStacked, "isStacked");
function placeLane(p, wallId, items, upper, wallLength, fill, blocked = []) {
  const laid = [];
  const counts = {};
  let at = 0;
  const advance = /* @__PURE__ */ __name((width) => {
    let moved = true;
    while (moved) {
      moved = false;
      for (const b of blocked) {
        if (b.from < at + width - 1 / 32 && b.to > at + 1 / 32) {
          at = b.to;
          moved = true;
        }
      }
    }
  }, "advance");
  const laneEnd = /* @__PURE__ */ __name(() => Math.min(wallLength, ...blocked.filter((b) => b.from >= at - 1 / 32).map((b) => b.from)), "laneEnd");
  const pushCabinet = /* @__PURE__ */ __name((cab, item) => {
    advance(cab.width);
    cab.wallId = wallId;
    cab.along = at;
    p.cabinets.push(cab);
    laid.push({
      name: cab.name,
      item,
      kind: cab.type === "filler" ? "filler" : "cabinet",
      from: at,
      width: cab.width,
      height: cab.height,
      depth: cab.depth,
      mount: cab.mountHeight ?? 0
    });
    at += cab.width;
  }, "pushCabinet");
  items.forEach((it, i) => {
    const where = `${upper ? "uppers" : "base"}[${i}]`;
    const key = it.item.trim();
    const width = dim(it.width, `${where}.width`, 1, 96);
    const height = dim(it.height, `${where}.height`, 4, 108);
    const depth = dim(it.depth, `${where}.depth`, 4, 36);
    if (key === "gap") {
      if (width === void 0) throw new SpecError(`${where}: a gap needs a width.`);
      laid.push({ name: it.name ?? "Open wall", item: "gap", kind: "gap", from: at, width });
      at += width;
      return;
    }
    const preset = CABINET_PRESETS.find((c) => c.key === key);
    if (preset) {
      const cabUpper = preset.type === "wall";
      if (preset.type === "filler") {
        const fp = CABINET_PRESETS.find((c) => c.key === (upper ? "filler-wall" : "filler-base"));
        const cab2 = fp.build(makeCabinet("filler", p), p.defaults);
        if (width !== void 0) cab2.width = snap16(width);
        cab2.name = it.name ?? `Filler ${formatFrac(cab2.width)}"`;
        pushCabinet(cab2, fp.key);
        return;
      }
      if (cabUpper !== upper) {
        throw new SpecError(
          `${where}: "${key}" is a ${preset.type} cabinet; put it in ${cabUpper ? "uppers" : "base"}` + (preset.type === "tall" ? " (a tall cabinet stands in the base run and takes its wall from the uppers too)." : ".")
        );
      }
      const seed = makeCabinet(preset.type, p, {
        ...height !== void 0 ? { height } : {},
        ...depth !== void 0 ? { depth } : {}
      });
      const cab = preset.build(seed, p.defaults);
      const presetSetHeight = cab.mountHeight !== seed.mountHeight;
      if (width !== void 0) cab.width = snap16(width);
      if (height !== void 0) cab.height = height;
      if (depth !== void 0) cab.depth = depth;
      if (cab.sink) cab.sink = { ...cab.sink, width: Math.min(cab.sink.width, cab.width - 3) };
      const label = preset.label.split("\u2014")[0].trim();
      counts[label] = (counts[label] ?? 0) + 1;
      cab.name = it.name ?? `${label} ${counts[label]}`;
      if (cab.type === "wall" && !presetSetHeight) cab.mountHeight = wallMountHeight(cab.height, p.cabinets);
      pushCabinet(cab, preset.key);
      return;
    }
    const ap = APPLIANCE_PRESETS.find((a) => a.key === key);
    if (ap) {
      const app = makeAppliance(ap);
      const appUpper = app.mountHeight >= 48;
      if (appUpper !== upper) {
        throw new SpecError(`${where}: "${key}" hangs ${appUpper ? "high; put it in uppers" : "low; put it in base"}.`);
      }
      if (width !== void 0) app.width = snap16(width);
      if (height !== void 0) app.height = height;
      if (depth !== void 0) app.depth = depth;
      if (it.name) app.name = it.name;
      advance(app.width);
      app.wallId = wallId;
      app.along = at;
      p.appliances.push(app);
      applyWallPlacements(p);
      laid.push({
        name: app.name,
        item: ap.key,
        kind: "appliance",
        from: at,
        width: app.width,
        height: app.height,
        depth: app.depth,
        mount: app.mountHeight
      });
      if (upper && HANGS_UNDER_CABINET.has(app.kind)) {
        const over = stackOver(p, app, makeCabinet("wall", p, { doorCount: 2, shelfCount: 0, drawers: [] }));
        const entry = laid[laid.length - 1];
        entry.mount = app.mountHeight;
        laid.push({
          name: over.name,
          item: "wall-2door",
          kind: "cabinet",
          from: at,
          width: over.width,
          height: over.height,
          depth: over.depth,
          mount: over.mountHeight
        });
      }
      at += app.width;
      return;
    }
    throw new SpecError(
      `${where}: unknown item "${key}". Call cabinetry_catalog for cabinet and appliance keys, or use "gap".`
    );
  });
  let open = snap16(laneEnd() - at);
  if (items.length && open > 1 / 32 && fill !== "none") {
    if (fill === "cabinets" && open >= 9) {
      const count = Math.ceil(open / 36);
      const each = Math.max(9, Math.floor(open / count / 3) * 3);
      const preset = CABINET_PRESETS.find((c) => c.key === (upper ? "wall-2door" : "base-door-drawer"));
      const end = laneEnd();
      for (let n = 0; n < count && end - at >= each; n++) {
        const seed = makeCabinet(preset.type, p);
        const cab = preset.build(seed, p.defaults);
        cab.width = each;
        if (each < 21) cab.doorCount = 1;
        const label = preset.label.split("\u2014")[0].trim();
        counts[label] = (counts[label] ?? 0) + 1;
        cab.name = `${label} ${counts[label]}`;
        if (cab.type === "wall") cab.mountHeight = wallMountHeight(cab.height, p.cabinets);
        pushCabinet(cab, preset.key);
      }
      open = snap16(laneEnd() - at);
    }
    if (open > 1 / 32 && open <= LIMITS.maxFillerWidth) {
      const fp = CABINET_PRESETS.find((c) => c.key === (upper ? "filler-wall" : "filler-base"));
      const cab = fp.build(makeCabinet("filler", p), p.defaults);
      cab.width = open;
      cab.name = `Filler ${formatFrac(open)}"`;
      pushCabinet(cab, fp.key);
      open = 0;
    }
  }
  return { items: laid, open: Math.max(0, open) };
}
__name(placeLane, "placeLane");
function projectFromJob(job) {
  const parsed = typeof job === "string" ? safeParse(job) : job;
  if (!looksLikeProject(parsed)) {
    throw new SpecError('job: not a Cabinetry job file. It needs at least a "cabinets" list.');
  }
  const p = migrateProject(JSON.parse(JSON.stringify(parsed)));
  if (p.cabinets.length > LIMITS.maxCabinets) throw new SpecError(`More than ${LIMITS.maxCabinets} cabinets.`);
  return p;
}
__name(projectFromJob, "projectFromJob");
function safeParse(s) {
  try {
    return JSON.parse(s);
  } catch {
    throw new SpecError("job: the text is not valid JSON.");
  }
}
__name(safeParse, "safeParse");
function resolveProject(args) {
  if (args.run && args.job) throw new SpecError('Give either "run" or "job", not both.');
  if (args.run) return buildRunProject(args.run);
  if (args.job !== void 0) return { project: projectFromJob(args.job) };
  throw new SpecError('Give a "run" (a wall layout) or a "job" (an exported .cabinetry.json).');
}
__name(resolveProject, "resolveProject");

// src/connector/tools.ts
var dimSchema = {
  type: ["number", "string"],
  description: `Inches as a number, or shop text: 36, "34 1/2", "10'", "2' 6"", "760mm".`
};
var itemSchema = {
  type: "object",
  properties: {
    item: {
      type: "string",
      description: 'A cabinet or appliance key from cabinetry_catalog (for example "base-sink", "dw-24", "wall-2door"), or "gap" for open wall such as a window.'
    },
    width: dimSchema,
    height: dimSchema,
    depth: dimSchema,
    name: { type: "string", description: 'Optional label, for example "Sink base".' }
  },
  required: ["item"],
  additionalProperties: false
};
var runSchema = {
  type: "object",
  description: "One wall, laid out left to right. Base items stand on the floor (base cabinets, tall cabinets, ranges, dishwashers, fridges); uppers hang on the wall (wall cabinets, hoods, over-range microwaves). A microwave or hood in uppers gets a cabinet over it automatically, and uppers step past tall units in the base run.",
  properties: {
    name: { type: "string", description: "Job name." },
    client: { type: "string" },
    wall_length: dimSchema,
    ceiling_height: { ...dimSchema, description: "Default 96." },
    construction: { type: "string", enum: ["frameless", "faceFrame"], description: "Default frameless." },
    door_mount: { type: "string", enum: ["fullOverlay", "halfOverlay", "inset"] },
    box_material: { type: "string", description: "Sheet material id for the cabinet boxes." },
    face_material: { type: "string", description: "Material id for doors and face frames." },
    base: { type: "array", items: itemSchema, maxItems: 40 },
    uppers: { type: "array", items: itemSchema, maxItems: 40 },
    fill: {
      type: "string",
      enum: ["filler", "cabinets", "none"],
      description: 'Left-over wall at the end of each run. "filler" (default) closes up to 6" with a scribe filler; "cabinets" adds standard door cabinets to fill it; "none" leaves it open.'
    },
    crown: { type: "boolean", description: "Crown moulding on the uppers." }
  },
  required: ["wall_length"],
  additionalProperties: false
};
var jobSchema = {
  type: ["object", "string"],
  description: 'A job exported from the Cabinetry app (Jobs > Export open job to a file, a .cabinetry.json), as an object or its text. Use instead of "run" for a job already designed in the app.'
};
var sourceProps = { run: runSchema, job: jobSchema };
function sourceArgs(args) {
  return { run: args.run, job: args.job };
}
__name(sourceArgs, "sourceArgs");
var catalogCache;
function catalog() {
  if (catalogCache) return catalogCache;
  const p = makeProject("catalog");
  catalogCache = {
    units: "inches",
    cabinets: CABINET_PRESETS.map((preset) => {
      const c = preset.build(makeCabinet(preset.type, p), p.defaults);
      return {
        key: preset.key,
        label: preset.label,
        type: preset.type,
        lane: preset.type === "wall" ? "uppers" : "base",
        width: formatFrac(c.width),
        height: formatFrac(c.height),
        depth: formatFrac(c.depth),
        description: preset.description
      };
    }),
    appliances: APPLIANCE_PRESETS.map((a) => ({
      key: a.key,
      label: a.label,
      kind: a.kind,
      lane: a.mountHeight >= 48 ? "uppers" : "base",
      width: formatFrac(a.width),
      height: formatFrac(a.height),
      depth: formatFrac(a.depth),
      ...a.panelReady ? { panel_ready: true } : {}
    })),
    materials: DEFAULT_MATERIALS.map(
      (m) => m.kind === "sheet" ? { id: m.id, kind: m.kind, name: m.name, thickness: formatFrac(m.thickness), price_per_sheet: m.costPerSheet } : m.kind === "lumber" ? { id: m.id, kind: m.kind, name: m.name, price_per_board_foot: m.costPerBoardFoot } : { id: m.id, kind: m.kind, name: m.name, price_per_foot: m.costPerLinearFoot }
    ),
    defaults: {
      construction: DEFAULT_CONSTRUCTION.construction,
      door_mount: DEFAULT_CONSTRUCTION.doorMount,
      box_material: p.defaultBoxMaterialId,
      face_material: p.defaultFaceMaterialId,
      kerf: formatFrac(DEFAULT_CONSTRUCTION.kerf),
      toe_kick_height: formatFrac(DEFAULT_CONSTRUCTION.toeKickHeight)
    },
    tips: [
      'Standard base cabinets are 34 1/2" tall and 24" deep; widths usually step by 3" from 9" to 36".',
      'A 36" range or 24" dishwasher takes its own width in the base run.',
      'Put "gap" in uppers for a window or open wall, with its width.',
      'Uppers skip past a tall pantry or an 84" fridge on their own. Over a shorter fridge, add a "gap" or a short wall cabinet (set its height) in uppers.'
    ]
  };
  return catalogCache;
}
__name(catalog, "catalog");
var TOOLS = [
  {
    name: "cabinetry_catalog",
    title: "Cabinet styles, appliances and materials",
    description: "List the cabinet styles (preset keys), appliances, materials and default construction Cabinetry knows. Call this first to pick the item keys for a run.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    run: /* @__PURE__ */ __name(() => catalog(), "run")
  },
  {
    name: "cabinetry_plan_run",
    title: "Lay out a run of cabinets",
    description: 'Lay out one wall of cabinets and get back where each cabinet lands, any problems (overlaps, a run past the wall), the parts count, sheets of plywood to buy and the price. Use this for requests like "lay out a 10-foot run with a sink base and a dishwasher". Pass the same run to cabinetry_cut_list, cabinetry_sheet_layouts or cabinetry_estimate for the detail.',
    inputSchema: { type: "object", properties: { run: runSchema }, required: ["run"], additionalProperties: false },
    run: /* @__PURE__ */ __name((args) => {
      const { project, layout } = resolveProject({ run: args.run });
      return planReport(project, layout);
    }, "run")
  },
  {
    name: "cabinetry_cut_list",
    title: "Cut list",
    description: "The full cut list for a run or an exported job: every part by material with finished length, width and thickness, grain, edge banding and machining notes. Identical parts are merged with a quantity.",
    inputSchema: { type: "object", properties: sourceProps, additionalProperties: false },
    run: /* @__PURE__ */ __name((args) => cutListReport(resolveProject(sourceArgs(args)).project), "run")
  },
  {
    name: "cabinetry_sheet_layouts",
    title: "Sheet layouts (nesting)",
    description: "How the sheet parts nest onto full sheets, using guillotine cuts a panel saw can make: sheets per material, yield, lumber board feet and edge banding feet. Set include_placements for each part's position on each sheet, or dxf to get one sheet as a DXF file for a CNC.",
    inputSchema: {
      type: "object",
      properties: {
        ...sourceProps,
        include_placements: { type: "boolean", description: "List every part's x, y, width and height on each sheet." },
        dxf: {
          type: "object",
          description: "Return one sheet as DXF text.",
          properties: {
            material: { type: "string", description: "Material id or name." },
            sheet: { type: "integer", minimum: 1, description: "Sheet number, from 1." }
          },
          required: ["material", "sheet"],
          additionalProperties: false
        }
      },
      additionalProperties: false
    },
    run: /* @__PURE__ */ __name((args) => {
      const { project } = resolveProject(sourceArgs(args));
      const dxf = args.dxf;
      if (dxf && (typeof dxf.material !== "string" || !Number.isInteger(dxf.sheet))) {
        throw new SpecError("dxf needs a material (id or name) and a whole sheet number.");
      }
      return sheetReport(project, {
        include_placements: !!args.include_placements,
        dxf
      });
    }, "run")
  },
  {
    name: "cabinetry_estimate",
    title: "Estimate",
    description: "The priced estimate for a run or an exported job: sheet goods, lumber, edge banding, hardware, finish, labour hours, overhead, margin, tax and the client total, plus cost and price per cabinet.",
    inputSchema: { type: "object", properties: sourceProps, additionalProperties: false },
    run: /* @__PURE__ */ __name((args) => estimateReport(resolveProject(sourceArgs(args)).project), "run")
  },
  {
    name: "cabinetry_export_job",
    title: "Job file for the Cabinetry app",
    description: "Turn a run into a .cabinetry.json job file. The user saves it and opens it in the Cabinetry app (Settings > Room > Save & Load > Import project file) to see it in 3D and keep designing.",
    inputSchema: { type: "object", properties: { run: runSchema }, required: ["run"], additionalProperties: false },
    run: /* @__PURE__ */ __name((args) => {
      const { project } = resolveProject({ run: args.run });
      const e = computeEstimate(project);
      return {
        file_name: `${project.name.replace(/\W+/g, "-")}.cabinetry.json`,
        client_total: round2(e.clientTotal),
        content: JSON.stringify(project)
      };
    }, "run")
  }
];

// src/connector/mcp.ts
var SERVER_INFO = { name: "cabinetry", title: "Cabinetry", version: "0.1.0" };
var PROTOCOL_VERSIONS = ["2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05"];
var PREFERRED_VERSION = "2025-06-18";
var MAX_BODY_BYTES = 1e6;
var INSTRUCTIONS = "Cabinetry designs custom cabinet runs and works out the cut list, sheet nesting and price with the same code as the Cabinetry app (https://cabinetry.tallystickstudios.com). Start with cabinetry_catalog for item keys, then cabinetry_plan_run with a run spec. Sizes are inches. Pass the same run to the cut list, sheet layout and estimate tools for detail, and cabinetry_export_job to open the design in the app.";
var ok = /* @__PURE__ */ __name((id, result) => ({ jsonrpc: "2.0", id, result }), "ok");
var fail = /* @__PURE__ */ __name((id, code, message) => ({ jsonrpc: "2.0", id, error: { code, message } }), "fail");
function handleRpc(msg) {
  if (!msg || typeof msg !== "object" || msg.jsonrpc !== "2.0") {
    return fail(null, -32600, "Invalid Request");
  }
  const req = msg;
  const isNotification = !("id" in req) || req.id === void 0;
  if (typeof req.method !== "string") return isNotification ? null : fail(req.id ?? null, -32600, "Invalid Request");
  if (isNotification) return null;
  const id = req.id;
  switch (req.method) {
    case "initialize": {
      const asked = req.params?.protocolVersion;
      const protocolVersion = typeof asked === "string" && PROTOCOL_VERSIONS.includes(asked) ? asked : PREFERRED_VERSION;
      return ok(id, {
        protocolVersion,
        capabilities: { tools: { listChanged: false } },
        serverInfo: SERVER_INFO,
        instructions: INSTRUCTIONS
      });
    }
    case "ping":
      return ok(id, {});
    case "tools/list":
      return ok(id, {
        tools: TOOLS.map((t) => ({
          name: t.name,
          title: t.title,
          description: t.description,
          inputSchema: t.inputSchema,
          annotations: { title: t.title, readOnlyHint: true, idempotentHint: true, openWorldHint: false }
        }))
      });
    case "tools/call": {
      const name = req.params?.name;
      const tool = TOOLS.find((t) => t.name === name);
      if (!tool) return fail(id, -32602, `Unknown tool: ${String(name)}`);
      const args = req.params?.arguments;
      if (args !== void 0 && (typeof args !== "object" || args === null || Array.isArray(args))) {
        return fail(id, -32602, "arguments must be an object");
      }
      try {
        const data = tool.run(args ?? {});
        return ok(id, {
          content: [{ type: "text", text: JSON.stringify(data) }],
          structuredContent: data
        });
      } catch (e) {
        const message = e instanceof SpecError ? e.message : `Cabinetry could not work that out: ${e.message}`;
        return ok(id, { content: [{ type: "text", text: message }], isError: true });
      }
    }
    case "resources/list":
      return ok(id, { resources: [] });
    case "prompts/list":
      return ok(id, { prompts: [] });
    default:
      return fail(id, -32601, `Method not found: ${req.method}`);
  }
}
__name(handleRpc, "handleRpc");
var CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, GET, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Accept, Mcp-Protocol-Version, Mcp-Session-Id, Authorization"
};
function json(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", ...CORS }
  });
}
__name(json, "json");
async function handleMcpRequest(request) {
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
  if (request.method === "GET") {
    return new Response("This MCP endpoint takes JSON-RPC over POST.", {
      status: 405,
      headers: { Allow: "POST, OPTIONS", ...CORS }
    });
  }
  if (request.method === "DELETE") return new Response(null, { status: 405, headers: { Allow: "POST, OPTIONS", ...CORS } });
  if (request.method !== "POST") return new Response(null, { status: 405, headers: { Allow: "POST, OPTIONS", ...CORS } });
  const declared = Number(request.headers.get("Content-Length") ?? 0);
  if (declared > MAX_BODY_BYTES) return json(fail(null, -32600, "Request too large"), 413);
  const text2 = await request.text();
  if (text2.length > MAX_BODY_BYTES) return json(fail(null, -32600, "Request too large"), 413);
  let msg;
  try {
    msg = JSON.parse(text2);
  } catch {
    return json(fail(null, -32700, "Parse error"), 400);
  }
  if (Array.isArray(msg)) {
    if (msg.length === 0 || msg.length > 20) return json(fail(null, -32600, "Invalid Request"), 400);
    const answers = msg.map(handleRpc).filter((a) => a !== null);
    return answers.length ? json(answers) : new Response(null, { status: 202, headers: CORS });
  }
  const answer = handleRpc(msg);
  return answer ? json(answer) : new Response(null, { status: 202, headers: CORS });
}
__name(handleMcpRequest, "handleMcpRequest");

// src/worker/index.ts
var worker_default = {
  async fetch(request, env) {
    const { pathname } = new URL(request.url);
    if (pathname === "/mcp" || pathname === "/mcp/") return handleMcpRequest(request);
    return env.ASSETS.fetch(request);
  }
};

// ../../../root/.npm/_npx/c943b712072b77c4/node_modules/wrangler/templates/middleware/middleware-ensure-req-body-drained.ts
var drainBody = /* @__PURE__ */ __name(async (request, env, _ctx, middlewareCtx) => {
  try {
    return await middlewareCtx.next(request, env);
  } finally {
    try {
      if (request.body !== null && !request.bodyUsed) {
        const reader = request.body.getReader();
        while (!(await reader.read()).done) {
        }
      }
    } catch (e) {
      console.error("Failed to drain the unused request body.", e);
    }
  }
}, "drainBody");
var middleware_ensure_req_body_drained_default = drainBody;

// ../../../root/.npm/_npx/c943b712072b77c4/node_modules/wrangler/templates/middleware/middleware-miniflare3-json-error.ts
function reduceError(e) {
  return {
    name: e?.name,
    message: e?.message ?? String(e),
    stack: e?.stack,
    cause: e?.cause === void 0 ? void 0 : reduceError(e.cause)
  };
}
__name(reduceError, "reduceError");
var jsonError = /* @__PURE__ */ __name(async (request, env, _ctx, middlewareCtx) => {
  try {
    return await middlewareCtx.next(request, env);
  } catch (e) {
    const error = reduceError(e);
    const body = JSON.stringify(error);
    const headers = {
      "Content-Type": "application/json",
      "MF-Experimental-Error-Stack": "true"
    };
    const encoded = encodeURIComponent(body);
    if (encoded.length <= 8192) {
      headers["MF-Experimental-Error-Stack-Payload"] = encoded;
    }
    return new Response(body, { status: 500, headers });
  }
}, "jsonError");
var middleware_miniflare3_json_error_default = jsonError;

// .wrangler/tmp/bundle-yeQoYO/middleware-insertion-facade.js
var __INTERNAL_WRANGLER_MIDDLEWARE__ = [
  middleware_ensure_req_body_drained_default,
  middleware_miniflare3_json_error_default
];
var middleware_insertion_facade_default = worker_default;

// ../../../root/.npm/_npx/c943b712072b77c4/node_modules/wrangler/templates/middleware/common.ts
var __facade_middleware__ = [];
function __facade_register__(...args) {
  __facade_middleware__.push(...args.flat());
}
__name(__facade_register__, "__facade_register__");
function __facade_invokeChain__(request, env, ctx, dispatch, middlewareChain) {
  const [head, ...tail] = middlewareChain;
  const middlewareCtx = {
    dispatch,
    next(newRequest, newEnv) {
      return __facade_invokeChain__(newRequest, newEnv, ctx, dispatch, tail);
    }
  };
  return head(request, env, ctx, middlewareCtx);
}
__name(__facade_invokeChain__, "__facade_invokeChain__");
function __facade_invoke__(request, env, ctx, dispatch, finalMiddleware) {
  return __facade_invokeChain__(request, env, ctx, dispatch, [
    ...__facade_middleware__,
    finalMiddleware
  ]);
}
__name(__facade_invoke__, "__facade_invoke__");

// .wrangler/tmp/bundle-yeQoYO/middleware-loader.entry.ts
var __Facade_ScheduledController__ = class ___Facade_ScheduledController__ {
  constructor(scheduledTime, cron, noRetry) {
    this.scheduledTime = scheduledTime;
    this.cron = cron;
    this.#noRetry = noRetry;
  }
  scheduledTime;
  cron;
  static {
    __name(this, "__Facade_ScheduledController__");
  }
  #noRetry;
  noRetry() {
    if (!(this instanceof ___Facade_ScheduledController__)) {
      throw new TypeError("Illegal invocation");
    }
    this.#noRetry();
  }
};
function wrapExportedHandler(worker) {
  if (__INTERNAL_WRANGLER_MIDDLEWARE__ === void 0 || __INTERNAL_WRANGLER_MIDDLEWARE__.length === 0) {
    return worker;
  }
  for (const middleware of __INTERNAL_WRANGLER_MIDDLEWARE__) {
    __facade_register__(middleware);
  }
  const fetchDispatcher = /* @__PURE__ */ __name(function(request, env, ctx) {
    if (worker.fetch === void 0) {
      throw new Error("Handler does not export a fetch() function.");
    }
    return worker.fetch(request, env, ctx);
  }, "fetchDispatcher");
  return {
    ...worker,
    fetch(request, env, ctx) {
      const dispatcher = /* @__PURE__ */ __name(function(type, init) {
        if (type === "scheduled" && worker.scheduled !== void 0) {
          const controller = new __Facade_ScheduledController__(
            Date.now(),
            init.cron ?? "",
            () => {
            }
          );
          return worker.scheduled(controller, env, ctx);
        }
      }, "dispatcher");
      return __facade_invoke__(request, env, ctx, dispatcher, fetchDispatcher);
    }
  };
}
__name(wrapExportedHandler, "wrapExportedHandler");
function wrapWorkerEntrypoint(klass) {
  if (__INTERNAL_WRANGLER_MIDDLEWARE__ === void 0 || __INTERNAL_WRANGLER_MIDDLEWARE__.length === 0) {
    return klass;
  }
  for (const middleware of __INTERNAL_WRANGLER_MIDDLEWARE__) {
    __facade_register__(middleware);
  }
  return class extends klass {
    #fetchDispatcher = /* @__PURE__ */ __name((request, env, ctx) => {
      this.env = env;
      this.ctx = ctx;
      if (super.fetch === void 0) {
        throw new Error("Entrypoint class does not define a fetch() function.");
      }
      return super.fetch(request);
    }, "#fetchDispatcher");
    #dispatcher = /* @__PURE__ */ __name((type, init) => {
      if (type === "scheduled" && super.scheduled !== void 0) {
        const controller = new __Facade_ScheduledController__(
          Date.now(),
          init.cron ?? "",
          () => {
          }
        );
        return super.scheduled(controller);
      }
    }, "#dispatcher");
    fetch(request) {
      return __facade_invoke__(
        request,
        this.env,
        this.ctx,
        this.#dispatcher,
        this.#fetchDispatcher
      );
    }
  };
}
__name(wrapWorkerEntrypoint, "wrapWorkerEntrypoint");
var WRAPPED_ENTRY;
if (typeof middleware_insertion_facade_default === "object") {
  WRAPPED_ENTRY = wrapExportedHandler(middleware_insertion_facade_default);
} else if (typeof middleware_insertion_facade_default === "function") {
  WRAPPED_ENTRY = wrapWorkerEntrypoint(middleware_insertion_facade_default);
}
var middleware_loader_entry_default = WRAPPED_ENTRY;
export {
  __INTERNAL_WRANGLER_MIDDLEWARE__,
  middleware_loader_entry_default as default
};
//# sourceMappingURL=index.js.map
