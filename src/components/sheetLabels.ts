/**
 * Label placement for the cut diagrams.
 *
 * Text on a sheet drawing is sized in screen pixels, not sheet inches, so a
 * label reads the same on a 2' shelf as on a 34" side. Each part gets the
 * largest label that fits inside it: name over size, then name and size on
 * one line, turned to run along a tall thin part when that helps. A part too
 * small for any of those gets a number, and the sheet lists the numbers
 * underneath with the part each one stands for.
 */

export type LabelLayout =
  | { kind: 'stack'; size: number; vertical: boolean }
  | { kind: 'line'; size: number; vertical: boolean }
  | { kind: 'number'; size: number; vertical: false };

/** Largest and smallest name sizes tried, in CSS pixels. */
export const LABEL_MAX_PX = 13;
export const LABEL_MIN_PX = 10;
/** Size line sits one pixel under the name. */
export const dimSize = (nameSize: number) => nameSize - 1;
/** Clear space kept between a label and the part's edge, each side. */
const INSET_PX = 3;
const LINE_GAP_PX = 2;
/** Space between name and size on a one-line label, in ems of the name. */
export const WORD_GAP_EM = 0.9;

/**
 * Rough advance width of a string in the app's sans face. jsdom and the
 * print preview cannot measure text, so this errs a little wide: a label
 * that is guessed too long falls back to a smaller layout, never spills.
 */
export function textWidth(text: string, sizePx: number): number {
  let em = 0;
  for (const ch of text) {
    if (ch === ' ') em += 0.28;
    // Figures are tabular on the drawings, so every digit is a full figure wide.
    else if (ch >= '0' && ch <= '9') em += 0.6;
    else if ('il|.,:;!\'"'.includes(ch)) em += 0.3;
    else if ('/()[]-fjrt'.includes(ch)) em += 0.4;
    else if ('mwMW×↻'.includes(ch)) em += 0.86;
    else if (ch >= 'A' && ch <= 'Z') em += 0.68;
    else em += 0.57;
  }
  // Names are set semibold, which runs a little wider than regular.
  return em * sizePx * 1.05;
}

/**
 * Pick how to label a part that is `wPx` by `hPx` on screen.
 * Larger text wins over orientation; at each size a label reads across
 * before it is turned.
 */
export function chooseLayout(name: string, dims: string, wPx: number, hPx: number): LabelLayout {
  for (let size = LABEL_MAX_PX; size >= LABEL_MIN_PX; size--) {
    const d = dimSize(size);
    const nameW = textWidth(name, size);
    const dimW = textWidth(dims, d);
    const stackW = Math.max(nameW, dimW) + INSET_PX * 2;
    const stackH = size + d + LINE_GAP_PX + INSET_PX * 2;
    const lineW = nameW + WORD_GAP_EM * size + dimW + INSET_PX * 2;
    const lineH = size + INSET_PX * 2;

    const fits = (w: number, h: number, needW: number, needH: number) => w >= needW && h >= needH;
    const tall = hPx > wPx;

    if (fits(wPx, hPx, stackW, stackH)) return { kind: 'stack', size, vertical: false };
    if (fits(wPx, hPx, lineW, lineH)) return { kind: 'line', size, vertical: false };
    if (tall && fits(hPx, wPx, stackW, stackH)) return { kind: 'stack', size, vertical: true };
    if (tall && fits(hPx, wPx, lineW, lineH)) return { kind: 'line', size, vertical: true };
  }
  return { kind: 'number', size: LABEL_MIN_PX, vertical: false };
}
